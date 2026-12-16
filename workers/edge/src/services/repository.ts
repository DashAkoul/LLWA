import type {
  Cycle,
  CycleGenerationInput,
  CycleOutline,
  GeneratedCycle,
  GeneratedLesson,
  Lesson,
  LessonKind,
  Plan,
  PlanType,
  ProgressDashboard,
  SkillDelta,
  SubscriptionInfo,
  SubscriptionSource,
  UserProfile,
  AdminUserSummary,
  QualitativeSkill,
  TermCard,
  LearningMap,
} from '@llwa/shared';
import {
  CYCLE_LENGTH_DAYS,
  PLAN_DURATION_DAYS,
  buildCycleDays,
  dayProfile,
  uiTitleOf,
  daysRemaining,
  evaluateAccess,
  lessonKindForDay,
  shouldGenerateNextCycle,
} from '@llwa/shared';
import { isEvaluable, type ExitCriteria } from '@llwa/shared/curriculum';
import { buildContentVersionRefs, estimateLessonSeconds } from './lesson-metrics';
import { SupabaseClient, SupabaseError } from './supabase';
import type { AiProviderRow } from './ai-engine';
import type { Env } from '../types';

/**
 * Data access layer. Every query the API needs lives here — routes stay
 * thin and the SQL shapes stay in one auditable place.
 */

// ── Row shapes (snake_case, as returned by PostgREST) ────────────────

export interface UserRow {
  id: string;
  /** ⚠️ برای کاربران اپ موبایل (ورود با گوگل) `null` است */
  /** شناسهٔ گوگل (sub) — یکتا */
  google_sub?: string | null;
  email?: string | null;
  auth_provider?: 'GOOGLE' | 'TELEGRAM' | 'EMAIL' | null;
  /** هش PBKDF2 — فقط برای کاربران ایمیل (مهاجرت 0026). هرگز به کلاینت نمی‌رود */
  password_hash?: string | null;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  photo_url: string | null;
  ui_language: string | null;
  language_source: 'TELEGRAM' | 'MANUAL' | 'GOOGLE';
  target_language: string;
  skill_level: string;
  learning_goal: string | null;
  onboarding_done: boolean;
  timezone: string | null;
  streak_count: number;
  longest_streak: number;
  stars_balance: number;
  last_active_date: string | null;
  is_blocked: boolean;
  is_admin: boolean;
  created_at: string;
}

interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_type: PlanType;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  source: SubscriptionSource;
  starts_at: string;
  expires_at: string;
}

/** ماشین ۶ حالتهٔ چرخهٔ یادگیری — مهاجرت 0024 */
export type CycleState = 'planned' | 'active' | 'transfer' | 'evaluated' | 'closing' | 'closed';

interface CycleRow {
  id: string;
  user_id: string;
  cycle_number: number;
  title: string;
  title_fa: string | null;
  focus_summary: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'GENERATING' | 'FAILED';
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  /** فاز ۳ — مهاجرت 0023 */
  plan_node_id?: string | null;
  kind?: 'base' | 'remediation';
  skeleton?: unknown;
  /** مهاجرت 0024 */
  state?: CycleState;
  evaluated_at?: string | null;
  evaluation?: unknown;
}

interface LessonRow {
  id: string;
  cycle_id: string;
  user_id: string;
  day_number: number;
  title: string;
  title_fa: string | null;
  kind: LessonKind;
  /** هدف آموزشی روز (مرحلهٔ ۸) — migration 0010؛ در DB قدیمی ممکن است نباشد */
  objective?: string | null;
  objective_fa?: string | null;
  part_1_data: unknown;
  part_2_data: unknown;
  status: string;
  is_completed: boolean;
  duration_seconds: number | null;
  started_at: string | null;
  completed_at: string | null;
}

/** متادیتای قطعی یک آیتم کتابخانه — بدون محتوا و بدون شناسهٔ کاربر */
export interface ItemMetaShape {
  frequencyRank: number | null;
  prerequisites: string[];
}

/** گرهٔ برنامه (0019) — فقط متادیتا؛ محتوا هرگز اینجا ذخیره نمیشود */
export interface PlanNodeRow {
  id: string;
  roadmap_id: string;
  parent_id: string | null;
  level: 'station' | 'step' | 'cycle';
  ordinal: number;
  status: 'planned' | 'active' | 'completed' | 'remediation' | 'skipped';
  exit_criteria: Record<string, unknown>;
  est_lessons: { min: number; max: number };
  generated_by?: Record<string, unknown> | null;
  validation_report?: Record<string, unknown> | null;
  version: number;
  created_at: string;
}

export interface RoadmapRow {
  id: string;
  user_id: string;
  version: number;
  status: 'draft' | 'locked' | 'superseded';
  endpoint: Record<string, unknown>;
  estimate: Record<string, unknown>;
  locked_at: string | null;
  created_at: string;
}

interface PlanRow {
  id: string;
  plan_type: PlanType;
  title_fa: string;
  title_en: string;
  duration_days: number;
  price_irr: string | number;
  discount_percent: number;
  badge: string | null;
  is_active: boolean;
  sort_order?: number;
}

/** ورودی ساخت/ویرایش پلن از پنل مدیر */
export interface PlanUpsertInput {
  id?: string;
  planType: string;
  titleFa: string;
  titleEn: string;
  durationDays: number;
  priceIrr: number;
  discountPercent: number;
  badge?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

interface LexicalRow {
  term: string;
  box: number;
  meaning_fa?: string | null;
  next_review_at?: string | null;
  ease: number;
  lapses: number;
  repetitions: number;
  success_count: number;
  fail_count: number;
  mastered: boolean;
}

// ═════════════════════════════════════════════════════════════════════
// Repository
// ═════════════════════════════════════════════════════════════════════

export class ContentRepository {
  constructor(
    private db: SupabaseClient,
    private env: Env
  ) {}

  // ── USERS ─────────────────────────────────────────────────────────

  /** خواندن کاربر با UUID داخلی — هویت اصلی در اپ موبایل */
  async findUserByGoogleSub(sub: string): Promise<UserRow | null> {
    try {
      const row = await this.db.select<UserRow>(
        'users',
        { google_sub: `eq.${sub}`, select: '*' },
        { single: true }
      );
      return (row as UserRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  /**
   * ساخت/به‌روزرسانی کاربر بر اساس هویت گوگل.
   *
   * منطق تطبیق:
   *  ۱. با `google_sub` بگرد (کاربر بازگشتی).
   *  ۲. اگر نبود، با `email` بگرد و حساب قدیمیِ تلگرامی را به گوگل وصل کن
   *     (تا کاربری که قبلاً از ربات آمده پیشرفت‌اش را از دست ندهد).
   *  ۳. اگر هیچ‌کدام نبود، کاربر جدید بساز.
   */
  async upsertUserByGoogle(input: {
    sub: string;
    email: string;
    firstName: string;
    lastName?: string | null;
    photoUrl?: string | null;
    uiLanguage: string;
  }): Promise<UserRow> {
    const existing =
      (await this.findUserByGoogleSub(input.sub)) ??
      (await this.findUserByEmail(input.email));

    if (existing) {
      const patch: Record<string, unknown> = {
        google_sub: input.sub,
        email: input.email,
        auth_provider: 'GOOGLE',
        /**
         * ⚠️ اگر این ایمیل قبلاً با رمز عبور ثبت شده بود، گوگل مالکیت ایمیل را
         * اثبات کرده است؛ رمز ثبت‌نام‌شده (که ایمیلش هرگز تأیید نشده) پاک
         * می‌شود تا کسی که با ایمیل دیگری ثبت‌نام کرده نتواند وارد حساب شود.
         */
        password_hash: null,
        first_name: input.firstName,
        last_name: input.lastName ?? null,
        photo_url: input.photoUrl ?? null,
      };
      // زبان را فقط اگر کاربر دستی انتخاب نکرده باشد از گوگل می‌گیریم
      if (existing.language_source !== 'MANUAL') {
        patch.ui_language = input.uiLanguage;
        patch.language_source = 'GOOGLE';
      }
      return (await this.db.update<UserRow>(
        'users',
        { id: existing.id },
        patch,
        { single: true }
      ))!;
    }

    const created = await this.db.insert<UserRow>('users', {
      google_sub: input.sub,
      email: input.email,
      auth_provider: 'GOOGLE',
      first_name: input.firstName,
      last_name: input.lastName ?? null,
      photo_url: input.photoUrl ?? null,
      ui_language: input.uiLanguage,
      language_source: 'GOOGLE',
      skill_level: 'ZERO',
      onboarding_done: false,
    });

    return created as UserRow;
  }

  /**
   * ساخت کاربر جدید با ایمیل و رمز عبور (مهاجرت 0026).
   *
   * کاربر ایمیلی `google_sub` ندارد؛ هویتش `email` است. زبان رابط را کاربر
   * (یا کلاینت) انتخاب کرده، پس `language_source = 'MANUAL'` تا ورود بعدی
   * با گوگل آن را بازنویسی نکند.
   */
  async createUserWithEmail(input: {
    email: string;
    passwordHash: string;
    firstName: string;
    uiLanguage: string;
  }): Promise<UserRow> {
    const created = await this.db.insert<UserRow>('users', {
      google_sub: null,
      email: input.email,
      auth_provider: 'EMAIL',
      password_hash: input.passwordHash,
      first_name: input.firstName,
      last_name: null,
      photo_url: null,
      ui_language: input.uiLanguage,
      language_source: 'MANUAL',
      skill_level: 'ZERO',
      onboarding_done: false,
    });
    return created as UserRow;
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    try {
      const row = await this.db.select<UserRow>(
        'users',
        { email: `eq.${email}`, select: '*' },
        { single: true }
      );
      return (row as UserRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  async findUserById(id: string): Promise<UserRow | null> {
    try {
      const row = await this.db.select<UserRow>(
        'users',
        { id: `eq.${id}`, select: '*' },
        { single: true }
      );
      return (row as UserRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  async updateUser(
    userId: string,
    patch: Record<string, unknown>
  ): Promise<UserRow | null> {
    return this.db.update<UserRow>('users', { id: userId }, patch, { single: true });
  }

  async deleteUser(userId: string): Promise<void> {
    await this.db.delete('users', { id: userId });
  }

  // ── SUBSCRIPTIONS ─────────────────────────────────────────────────

  async getActiveSubscription(userId: string): Promise<SubscriptionRow | null> {
    const rows = await this.db.select<SubscriptionRow>('subscriptions', {
      user_id: `eq.${userId}`,
      status: 'eq.ACTIVE',
      expires_at: `gt.${new Date().toISOString()}`,
      order: 'expires_at.desc',
      limit: '1',
      select: '*',
    });
    return (rows as SubscriptionRow[])[0] ?? null;
  }

  async getLatestSubscription(userId: string): Promise<SubscriptionRow | null> {
    const rows = await this.db.select<SubscriptionRow>('subscriptions', {
      user_id: `eq.${userId}`,
      order: 'created_at.desc',
      limit: '1',
      select: '*',
    });
    return (rows as SubscriptionRow[])[0] ?? null;
  }

  async createSubscription(input: {
    userId: string;
    planType: PlanType;
    source: SubscriptionSource;
    startsAt?: Date;
    expiresAt?: Date;
    grantedBy?: string | null;
    grantNote?: string | null;
    paymentRef?: string | null;
    /** اگر true باشد، به انتهای اشتراک فعال فعلی اضافه می‌شود */
    extend?: boolean;
  }): Promise<SubscriptionRow> {
    const now = new Date();
    let startsAt = input.startsAt ?? now;

    if (input.extend) {
      const active = await this.getActiveSubscription(input.userId);
      if (active && new Date(active.expires_at) > startsAt) {
        startsAt = new Date(active.expires_at);
      }
    }

    const expiresAt =
      input.expiresAt ??
      addDays(startsAt, PLAN_DURATION_DAYS[input.planType] ?? 30);

    const created = await this.db.insert<SubscriptionRow>('subscriptions', {
      user_id: input.userId,
      plan_type: input.planType,
      status: 'ACTIVE',
      source: input.source,
      starts_at: startsAt.toISOString(),
      expires_at: expiresAt.toISOString(),
      granted_by: input.grantedBy ?? null,
      grant_note: input.grantNote ?? null,
      payment_ref: input.paymentRef ?? null,
    });

    return created as SubscriptionRow;
  }

  async expireSubscription(subscriptionId: string): Promise<void> {
    await this.db.update('subscriptions', { id: subscriptionId }, { status: 'EXPIRED' });
  }

  // ── کارهای زمان‌بندی‌شده (Cron) ───────────────────────────────────

  /** اشتراک‌های ACTIVE که مهلتشان گذشته — برای انقضای دسته‌ای */
  async listOverdueSubscriptions(limit = 200): Promise<{ id: string; user_id: string }[]> {
    try {
      const rows = await this.db.select<{ id: string; user_id: string }>('subscriptions', {
        select: 'id,user_id',
        status: 'eq.ACTIVE',
        expires_at: `lt.${new Date().toISOString()}`,
        limit: String(limit),
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  /** انقضای دسته‌ای اشتراک‌ها */
  async expireSubscriptions(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.db.update('subscriptions', { id: `in.(${ids.join(',')})` }, {
      status: 'EXPIRED',
    });
  }

  /** چرخه‌های GENERATING که هنوز هیچ درسی ندارند (تولید نیمه‌کاره) */
  async listGeneratingCyclesWithoutLessons(
    limit = 5
  ): Promise<{ id: string; user_id: string; cycle_number: number }[]> {
    try {
      const cycles = await this.db.select<{ id: string; user_id: string; cycle_number: number }>(
        'cycles',
        { select: 'id,user_id,cycle_number', status: 'eq.GENERATING', limit: String(limit * 4) }
      );
      const rows = asRows(cycles);
      const out: { id: string; user_id: string; cycle_number: number }[] = [];
      for (const c of rows) {
        const lessons = await this.db.select<{ id: string }>('lessons', {
          select: 'id',
          cycle_id: `eq.${c.id}`,
          limit: '1',
        });
        if (asRows(lessons).length === 0) out.push(c);
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  /**
   * درس‌هایی که محتوایشان خالی است (`part_1_data = {}`) — یعنی در تولید
   * ماژولار هنوز ساخته نشده‌اند. کرون این‌ها را از قبل می‌سازد تا کاربر
   * انتظار نکشد.
   */
  /**
   * درس‌هایی که محتوا لازم دارند: یا خالی‌اند (`{}`) یا نسخهٔ محتوایشان
   * قدیمی است (`_cv` ≠ نسخهٔ فعلی).
   *
   * ⚠️ باگ رفع‌شده: کوئری قبلی فقط `part_1_data = {}` را می‌گرفت. بعد از
   * بالا رفتن `LESSON_CONTENT_VERSION`، درس‌های روز ۲..۷ محتوای قدیمی
   * داشتند (نه خالی) و **هیچ‌وقت بازتولید نمی‌شدند** → کاربر بعد از تکمیل
   * روز ۱ تا ابد «چرخه بعدی در حال آماده‌سازی» می‌دید.
   */
  async listLessonsNeedingContent(
    version: number,
    limit = 4
  ): Promise<
    { id: string; cycle_id: string; user_id: string; day_number: number; cycle_number: number }[]
  > {
    try {
      const rows = await this.db.select<{
        id: string;
        cycle_id: string;
        user_id: string;
        day_number: number;
        part_1_data: Record<string, unknown> | null;
      }>('lessons', {
        select: 'id,cycle_id,user_id,day_number,part_1_data',
        is_completed: 'eq.false',
        order: 'day_number.asc',
        limit: String(limit * 8),
      });

      const out: {
        id: string;
        cycle_id: string;
        user_id: string;
        day_number: number;
        cycle_number: number;
      }[] = [];

      for (const l of asRows(rows)) {
        const p1 = (l.part_1_data ?? {}) as Record<string, unknown>;
        const empty = Object.keys(p1).length === 0;
        const stale = !empty && p1._cv !== version;
        if (!empty && !stale) continue;

        const cycle = await this.getCycleById(l.cycle_id);
        if (!cycle) continue;
        out.push({ ...l, cycle_number: cycle.cycle_number });
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  async listLessonsMissingContent(
    limit = 4
  ): Promise<
    { id: string; cycle_id: string; user_id: string; day_number: number; cycle_number: number }[]
  > {
    try {
      const rows = await this.db.select<{
        id: string;
        cycle_id: string;
        user_id: string;
        day_number: number;
      }>('lessons', {
        select: 'id,cycle_id,user_id,day_number',
        part_1_data: 'eq.{}',
        order: 'day_number.asc',
        limit: String(limit),
      });
      const out: {
        id: string;
        cycle_id: string;
        user_id: string;
        day_number: number;
        cycle_number: number;
      }[] = [];
      for (const l of asRows(rows)) {
        const cycle = await this.getCycleById(l.cycle_id);
        if (!cycle) continue;
        out.push({ ...l, cycle_number: cycle.cycle_number });
      }
      return out;
    } catch {
      return [];
    }
  }

  /** کاربران فعال برای یادآور روزانه (اشتراک/دورهٔ آزمایشی معتبر) */
  async listReminderTargets(
    limit = 500
  ): Promise<
    {
      id: string;
      first_name: string | null;
      ui_language: string | null;
      timezone: string | null;
    }[]
  > {
    try {
      const rows = await this.db.select<{
        id: string;
        first_name: string | null;
        ui_language: string | null;
        timezone: string | null;
      }>('users', {
        select: 'id,first_name,ui_language,timezone',
        is_blocked: 'eq.false',
        order: 'created_at.desc',
        limit: String(limit),
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  // ── CYCLES ────────────────────────────────────────────────────────

  async getActiveCycle(userId: string): Promise<CycleRow | null> {
    const rows = await this.db.select<CycleRow>('cycles', {
      user_id: `eq.${userId}`,
      status: 'eq.ACTIVE',
      order: 'cycle_number.desc',
      limit: '1',
      select: '*',
    });
    return (rows as CycleRow[])[0] ?? null;
  }

  async getGeneratingCycle(userId: string): Promise<CycleRow | null> {
    const rows = await this.db.select<CycleRow>('cycles', {
      user_id: `eq.${userId}`,
      status: 'in.(GENERATING,FAILED)',
      order: 'cycle_number.desc',
      limit: '1',
      select: '*',
    });
    return (rows as CycleRow[])[0] ?? null;
  }

  /**
   * چرخه‌های FAILED که بیش از `minAgeMs` از شکست آن‌ها گذشته — برای تلاش
   * دوبارهٔ کرون. `updated_at` به‌عنوان زمان آخرین تغییر استفاده می‌شود تا
   * اگر همین حالا هم شکسته باشد، هر ۵ دقیقه دوباره امتحان نشود.
   */
  async listFailedCyclesForRetry(
    minAgeMs: number,
    limit = 1
  ): Promise<
    { id: string; user_id: string; cycle_number: number; focus_summary: string | null }[]
  > {
    const cutoff = new Date(Date.now() - minAgeMs).toISOString();
    try {
      // ⚠️ باگ رفع‌شده: این کوئری قبلاً `updated_at` را انتخاب می‌کرد اما
      // جدول `cycles` چنین ستونی **ندارد** (ستون‌ها: created_at, started_at,
      // completed_at). نتیجه: هر بار خطای 400 می‌داد، catch آن را می‌بلعید و
      // فهرست خالی برمی‌گشت — یعنی **هیچ چرخهٔ FAILED هیچ‌وقت retry نمی‌شد**
      // و کاربر برای همیشه در صفحهٔ خطا می‌ماند.
      // حالا از `created_at` استفاده می‌کنیم (تنها مبنای زمانی موجود).
      const rows = await this.db.select<CycleRow>('cycles', {
        status: 'eq.FAILED',
        order: 'created_at.asc',
        limit: String(limit * 4),
        select: 'id,user_id,cycle_number,focus_summary,created_at,completed_at',
      });
      // ⚠️ `completed_at` در چرخهٔ FAILED = زمان شکست (`markCycleFailed`).
      // اگر موجود نبود، `created_at` مبنا می‌شود. این باعث می‌شود فاصلهٔ
      // ۳۰ دقیقه‌ای بین تلاش‌ها رعایت شود و سهمیهٔ AI هر ۵ دقیقه نسوزد.
      return (rows as unknown as Record<string, unknown>[])
        .filter((c) => String(c.completed_at ?? c.created_at ?? '') < cutoff)
        .slice(0, limit) as never;
    } catch {
      return [];
    }
  }

  async getLatestCycle(userId: string): Promise<CycleRow | null> {
    const rows = await this.db.select<CycleRow>('cycles', {
      user_id: `eq.${userId}`,
      order: 'cycle_number.desc',
      limit: '1',
      select: '*',
    });
    return (rows as CycleRow[])[0] ?? null;
  }

  async getCycleByNumber(userId: string, cycleNumber: number): Promise<CycleRow | null> {
    const rows = await this.db.select<CycleRow>('cycles', {
      user_id: `eq.${userId}`,
      cycle_number: `eq.${cycleNumber}`,
      select: '*',
      limit: '1',
    });
    return (rows as CycleRow[])[0] ?? null;
  }

  async getCycleById(cycleId: string): Promise<CycleRow | null> {
    try {
      const row = await this.db.select<CycleRow>(
        'cycles',
        { id: `eq.${cycleId}`, select: '*' },
        { single: true }
      );
      return (row as CycleRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  async createGeneratingCycle(
    userId: string,
    cycleNumber: number
  ): Promise<CycleRow> {
    const created = await this.db.insert<CycleRow>('cycles', {
      user_id: userId,
      cycle_number: cycleNumber,
      title: `Cycle ${cycleNumber}`,
      status: 'GENERATING',
      state: 'planned',
    });
    return created as CycleRow;
  }

  /**
   * نوشتن چرخه تولیدشده + ۷ درس آن به‌صورت اتمی‌نما.
   * اگر درس‌ها fail شود، چرخه به FAILED می‌رود.
   */
  // ── تولید ماژولار ─────────────────────────────────────────────────
  // outline → روز ۱ → بقیه در پس‌زمینه

  /**
   * نوشتن «نقشهٔ» چرخه + ۷ ردیف درس خالی.
   *
   * محتوای part_1/part_2 عمداً `{}` است تا بعداً `fillLessonContent` پرشان
   * کند (ستون‌ها NOT NULL هستند). چرخه در وضعیت GENERATING می‌ماند تا روز ۱
   * آماده شود.
   */
  async persistCycleOutline(
    cycleId: string,
    outline: CycleOutline,
    meta: { model: string; ms: number; input: CycleGenerationInput }
  ): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, {
      title: outline.title,
      title_fa: uiTitleOf(outline),
      focus_summary: outline.focusSummary,
      status: 'GENERATING',
      started_at: new Date().toISOString(),
      generated_from: meta.input.delta as unknown as Record<string, unknown>,
      generation_model: meta.model,
      generation_ms: meta.ms,
    });

    const cycle = await this.getCycleById(cycleId);
    if (!cycle) throw new Error(`Cycle ${cycleId} vanished after outline update`);

    const rows = outline.days.map((d) => ({
      cycle_id: cycleId,
      user_id: cycle.user_id,
      day_number: d.dayNumber,
      title: d.title,
      title_fa: uiTitleOf(d),
      kind: d.kind,
      // مرحلهٔ ۸ — هدف آموزشی روز (برای تولید پس‌زمینهٔ همان روز)
      objective: d.objective ?? dayProfile(d.dayNumber).objective,
      objective_fa: d.objectiveFa ?? dayProfile(d.dayNumber).objectiveFa,
      part_1_data: {} as Record<string, unknown>,
      part_2_data: {} as Record<string, unknown>,
      status: 'LOCKED',
      is_completed: false,
    }));

    // upsert تا اجرای دوباره (retry) خطای unique ندهد
    await this.db.insert('lessons', rows, { upsertOn: 'cycle_id,day_number' });
  }

  /** پر کردن محتوای یک روز (بعد از تولید) */
  async fillLessonContent(
    cycleId: string,
    dayNumber: number,
    lesson: GeneratedLesson,
    status: 'LOCKED' | 'AVAILABLE',
    /** نسخهٔ محتوای مونتاژشده — برای content_version_refs */
    meta?: { contentVersion?: number }
  ): Promise<void> {
    await this.db.update(
      'lessons',
      { cycle_id: `eq.${cycleId}`, day_number: `eq.${dayNumber}` },
      {
        title: lesson.title,
        title_fa: lesson.titleFa,
        kind: lesson.kind,
        part_1_data: lesson.part1 as unknown as Record<string, unknown>,
        // ⚠️ جدول `lessons` ستون `part_3_data` ندارد؛ بخش ۳ (داستان) داخل
        // `part_2_data.story` ذخیره می‌شود و در `toLessonDto` جدا می‌شود.
        part_2_data: {
          ...(lesson.part2 as unknown as Record<string, unknown>),
          story: lesson.part3 ?? null,
        },
        status,
        // سنجه‌های قطعی درس (منطق کار اپ، بند ۵)
        est_seconds: estimateLessonSeconds(lesson.part1, lesson.part2),
        content_version_refs: buildContentVersionRefs(
          lesson.part1,
          meta?.contentVersion ?? null
        ) as unknown as Record<string, unknown>,
      }
    );
  }

  /** چرخه را فعال کن (بعد از آماده شدن روز ۱) */
  async activateCycle(cycleId: string): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, { status: 'ACTIVE' });
  }

  /**
   * عنوان چرخه از طرح مسیر — «چه چیزی در این ۷ روز؟»
   *
   * ⚠️ بدون این، اپ به کاربر عنوان خنثیِ «Curriculum cycle 4» نشان می‌داد،
   * در حالی که چرخه بخشی از یک گامِ نام‌دار است.
   */
  async setCycleTitle(
    cycleId: string,
    input: { title: string; titleFa: string; focusSummary?: string | null }
  ): Promise<void> {
    const patch: Record<string, unknown> = {
      title: input.title,
      title_fa: input.titleFa,
    };
    if (input.focusSummary != null) patch['focus_summary'] = input.focusSummary;
    await this.db.update('cycles', { id: cycleId }, patch);
  }

  /**
   * فعال‌سازی «ترمیمی» چرخه‌ای که محتوای روز ۱ را دارد ولی در وضعیت
   * GENERATING گیر کرده.
   *
   * ⚠️ چرا لازم است: اگر تولید روز ۱ یک‌بار شکست بخورد و بعد کرون روزها را
   * (با `generateLessonJob` که وضعیت `LOCKED` می‌گذارد) پر کند، چرخه هیچ‌وقت
   * ACTIVE نمی‌شود. `retry-cycle` هم چون وضعیت GENERATING است می‌گوید
   * «همین حالا در جریان است» → کاربر تا ابد اسپینر می‌بیند.
   * این متد هم چرخه را ACTIVE می‌کند و هم روز ۱ را AVAILABLE.
   */
  async activateCycleWithFirstLesson(cycleId: string): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, {
      status: 'ACTIVE',
      state: 'active',
      started_at: new Date().toISOString(),
    });
    await this.db.update(
      'lessons',
      { cycle_id: `eq.${cycleId}`, day_number: 'eq.1' },
      { status: 'AVAILABLE' }
    );
  }

  /**
   * چرخه‌های GENERATING که بیش از `minAgeMs` در این وضعیت مانده‌اند.
   *
   * ⚠️ `listGeneratingCyclesWithoutLessons` فقط چرخه‌های **بدون ردیف درس**
   * را برمی‌گرداند. چرخه‌ای که ردیف درس دارد (ولی محتوایش ناقص یا فعال‌نشده
   * است) هرگز دیده نمی‌شد و برای همیشه گیر می‌کرد.
   */
  async listStaleGeneratingCycles(
    minAgeMs: number,
    limit = 3
  ): Promise<{ id: string; user_id: string; cycle_number: number }[]> {
    const cutoff = new Date(Date.now() - minAgeMs).toISOString();
    try {
      const rows = await this.db.select<CycleRow>('cycles', {
        status: 'eq.GENERATING',
        order: 'created_at.asc',
        limit: String(limit * 4),
        select: 'id,user_id,cycle_number,created_at,started_at',
      });
      return (rows as unknown as Record<string, unknown>[])
        .filter((c) => {
          const ts = String(c.started_at ?? c.created_at ?? '');
          return ts !== '' && ts < cutoff;
        })
        .slice(0, limit)
        .map((c) => ({
          id: String(c.id),
          user_id: String(c.user_id),
          cycle_number: Number(c.cycle_number),
        }));
    } catch {
      return [];
    }
  }

  /** چرخه را FAILED کن (وقتی هیچ روزی تولید نشد) */
  async failCycle(cycleId: string): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, { status: 'FAILED' });
  }

  /**
   * بازگرداندن چرخهٔ شکست‌خورده به GENERATING برای تلاش مجدد.
   *
   * ⚠️ `focus_summary` هم پاک می‌شود: مسیر شکست، **متن خطا** را همان‌جا
   * نوشته بود (`markCycleFailed`). اگر پاک نشود، UI حتی بعد از شروع
   * تولید موفق همچنان «Generation failed: …» نشان می‌دهد.
   */
  async resetCycleForRetry(cycleId: string): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, {
      status: 'GENERATING',
      state: 'planned',
      focus_summary: null,
    });
  }

  async getLessonByCycleDay(cycleId: string, dayNumber: number): Promise<LessonRow | null> {
    const rows = await this.db.select<LessonRow>('lessons', {
      cycle_id: `eq.${cycleId}`,
      day_number: `eq.${dayNumber}`,
      limit: '1',
      select: '*',
    });
    return (rows as LessonRow[])[0] ?? null;
  }

  // ── LESSONS ───────────────────────────────────────────────────────

  async getLessonsForCycle(cycleId: string): Promise<LessonRow[]> {
    const rows = await this.db.select<LessonRow>('lessons', {
      cycle_id: `eq.${cycleId}`,
      order: 'day_number.asc',
      select: '*',
    });
    return (rows as LessonRow[]) ?? [];
  }

  async getLessonById(lessonId: string): Promise<LessonRow | null> {
    try {
      const row = await this.db.select<LessonRow>(
        'lessons',
        { id: `eq.${lessonId}`, select: '*' },
        { single: true }
      );
      return (row as LessonRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  /** درس جاری قابل انجام = اولین درس تکمیل‌نشده */
  async getCurrentLesson(userId: string): Promise<{ cycle: CycleRow; lesson: LessonRow } | null> {
    const cycle = await this.getActiveCycle(userId);
    if (!cycle) return null;

    const lessons = await this.getLessonsForCycle(cycle.id);
    const next = lessons.find((l) => !l.is_completed);
    if (!next) return null;

    return { cycle, lesson: next };
  }

  async completeLesson(
    lessonId: string,
    patch: { durationSeconds: number; status?: string }
  ): Promise<void> {
    await this.db.update('lessons', { id: lessonId }, {
      is_completed: true,
      status: 'COMPLETED',
      completed_at: new Date().toISOString(),
      duration_seconds: patch.durationSeconds,
    });
  }

  /** آزادسازی درس بعدی پس از تکمیل */
  async unlockNextLesson(cycleId: string, completedDay: number): Promise<void> {
    if (completedDay >= CYCLE_LENGTH_DAYS) return;
    const lessons = await this.getLessonsForCycle(cycleId);
    const next = lessons.find((l) => l.day_number === completedDay + 1);
    if (next && !next.is_completed) {
      await this.db.update('lessons', { id: next.id }, { status: 'AVAILABLE' });
    }
  }

  async markCycleCompleted(cycleId: string): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, {
      status: 'COMPLETED',
      state: 'closed',
      completed_at: new Date().toISOString(),
    });
  }

  /** انتقال وضعیت یادگیری چرخه (ماشین ۶ حالته) — مهاجرت 0024 */
  async setCycleState(cycleId: string, state: CycleState): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, { state });
  }

  /**
   * ثبت نتیجهٔ ارزیابی بین روز ۶ و ۷ و انتقال به حالت evaluated.
   * ⚠️ C9: این متد چرخه را نمی‌بندد؛ بستن فقط بعد از روز ۷ است.
   */
  async recordCycleEvaluation(
    cycleId: string,
    evaluation: Record<string, unknown>
  ): Promise<void> {
    await this.db.update('cycles', { id: cycleId }, {
      state: 'evaluated',
      evaluation,
      evaluated_at: new Date().toISOString(),
    });
  }

  // ── TELEMETRY ────────────────────────────────────────────────────

  async insertTelemetry(
    rows: Record<string, unknown>[]
  ): Promise<void> {
    if (rows.length === 0) return;

    /**
     * ⚠️ باگ بزرگ رفع‌شده: PostgREST در درج گروهی نیاز دارد **همهٔ اشیاء
     * دقیقاً همان کلیدها** را داشته باشند، وگرنه با `PGRST102
     * «All object keys must match»` کل درخواست را رد می‌کند.
     *
     * ردیف‌های ما شکل یکسان ندارند (LESSON_START فقط payload دارد، ANSWER
     * هم item_id/is_correct/response_ms دارد). نتیجه: **هیچ تلمتری‌ای
     * ذخیره نمی‌شد** → «دقت یادگیری» همیشه ۰٪ می‌ماند.
     *
     * راه‌حل: اجتماع کلیدها را بساز و هر ردیف را با همان مجموعه (مقدار
     * غایب = null) نرمال کن.
     */
    const keys = new Set<string>();
    for (const row of rows) for (const k of Object.keys(row)) keys.add(k);

    const normalized = rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const k of keys) out[k] = row[k] ?? null;
      return out;
    });

    await this.db.insert('telemetry_events', normalized);
  }

  /**
   * مجموع توکن مصرفی AI یک کاربر از یک زمان مشخص تا حالا.
   *
   * ⚠️ چرا `ai_attempt_log` و نه `cycles.generation_tokens`: مسیر ماژولار
   * هر روز را جدا می‌سازد و repair هم دارد؛ تنها لاگ تلاش‌ها کل مصرف را
   * دارد. `cycles.generation_tokens` فقط خلاصهٔ یک گام است.
   *
   * ⚠️ در خطا `0` برمی‌گرداند: این سنجش یک محافظ است، نه شرط درستی —
   * یک خطای موقت دیتابیس نباید تولید را کامل بخواباند.
   */
  async sumTokensForUserSince(userId: string, sinceIso: string): Promise<number> {
    try {
      const cycles = await this.db.select<{ id: string }>('cycles', {
        user_id: `eq.${userId}`,
        created_at: `gte.${sinceIso}`,
        select: 'id',
        limit: '50',
      });
      const ids = ((cycles as { id: string }[]) ?? []).map((row) => row.id);
      if (ids.length === 0) return 0;

      const rows = await this.db.select<{ tokens_used: number | null }>('ai_attempt_log', {
        cycle_id: `in.(${ids.join(',')})`,
        created_at: `gte.${sinceIso}`,
        select: 'tokens_used',
        limit: '2000',
      });

      return ((rows as { tokens_used: number | null }[]) ?? []).reduce(
        (sum, row) => sum + (row.tokens_used ?? 0),
        0
      );
    } catch {
      return 0;
    }
  }

  async getTelemetryForCycle(cycleId: string): Promise<{
    event_type: string;
    lesson_id: string | null;
    item_id: string | null;
    is_correct: boolean | null;
    response_ms: number | null;
    pause_ms: number | null;
  }[]> {
    // ⚠️ `lesson_id` لازم است: بدون آن نمی‌توان پاسخ‌های یک روز خاص (مثلاً
    // آزمون پنهان روز ۶) را از کل چرخه جدا کرد.
    const rows = await this.db.select<{
      event_type: string;
      lesson_id: string | null;
      item_id: string | null;
      is_correct: boolean | null;
      response_ms: number | null;
      pause_ms: number | null;
    }>('telemetry_events', {
      cycle_id: `eq.${cycleId}`,
      select: 'event_type,lesson_id,item_id,is_correct,response_ms,pause_ms',
      limit: '5000',
    });
    return (rows as never[]) ?? [];
  }

  // ── LEXICAL (Leitner) ────────────────────────────────────────────

  async getLexicalItems(userId: string, targetLanguage: string): Promise<LexicalRow[]> {
    const rows = await this.db.select<LexicalRow>('lexical_items', {
      user_id: `eq.${userId}`,
      target_language: `eq.${targetLanguage}`,
      select: 'term,box,ease,lapses,repetitions,success_count,fail_count,mastered',
      limit: '2000',
    });
    return (rows as LexicalRow[]) ?? [];
  }

  /**
   * واژه‌هایی که زمان مرورشان رسیده (`next_review_at <= now`).
   *
   * ⚠️ این‌ها واژه‌هایی‌اند که در درس‌های قبلی دیده شده‌اند ولی درس امروز
   * به آن‌ها نمی‌پردازد — «مرور آزاد» دقیقاً برای همین‌هاست.
   */
  async listDueLexicalItems(
    userId: string,
    targetLanguage: string,
    limit = 60
  ): Promise<LexicalRow[]> {
    try {
      const rows = await this.db.select<LexicalRow>('lexical_items', {
        user_id: `eq.${userId}`,
        target_language: `eq.${targetLanguage}`,
        next_review_at: `lte.${new Date().toISOString()}`,
        order: 'next_review_at.asc',
        limit: String(limit),
        select: '*',
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  /**
   * ترجیحات کاربر (دقایق روزانه، گویش) — در `app_settings` به‌صورت
   * کلید-مقدار ذخیره می‌شود چون جدول `users` ستون `daily_minutes` ندارد.
   */
  async getUserPrefs(userId: string): Promise<{
    dailyMinutes: number | null;
    dialect: string | null;
    reminderOn: boolean | null;
    reminderTime: string | null;
    ageGroup: string | null;
  }> {
    try {
      const rows = await this.db.select<{ value: Record<string, unknown> }>('app_settings', {
        key: `eq.user:${userId}:prefs`,
        select: 'value',
        limit: '1',
      });
      const v = asRows(rows)[0]?.value ?? {};
      return {
        dailyMinutes:
          typeof v.dailyMinutes === 'number' && Number.isFinite(v.dailyMinutes)
            ? v.dailyMinutes
            : null,
        dialect: typeof v.dialect === 'string' ? v.dialect : null,
        reminderOn: typeof v.reminderOn === 'boolean' ? v.reminderOn : null,
        reminderTime: typeof v.reminderTime === 'string' ? v.reminderTime : null,
        ageGroup: typeof v.ageGroup === 'string' ? v.ageGroup : null,
      };
    } catch {
      return {
        dailyMinutes: null,
        dialect: null,
        reminderOn: null,
        reminderTime: null,
        ageGroup: null,
      };
    }
  }

  async saveUserPrefs(
    userId: string,
    patch: {
      dailyMinutes?: number | null;
      dialect?: string | null;
      reminderOn?: boolean | null;
      reminderTime?: string | null;
      ageGroup?: string | null;
    }
  ): Promise<void> {
    const current = await this.getUserPrefs(userId);
    const value = {
      dailyMinutes: patch.dailyMinutes ?? current.dailyMinutes,
      dialect: patch.dialect ?? current.dialect,
      reminderOn: patch.reminderOn ?? current.reminderOn,
      reminderTime: patch.reminderTime ?? current.reminderTime,
      ageGroup: patch.ageGroup ?? current.ageGroup,
    };
    await this.db
      .insert(
        'app_settings',
        { key: `user:${userId}:prefs`, value, description: 'user preferences' },
        { upsertOn: 'key' }
      )
      .catch(() => undefined);
  }

  /** همهٔ رویدادهای تلمتری کاربر از یک زمان به بعد (همهٔ چرخه‌ها) */
  async getTelemetryForUserSince(
    userId: string,
    sinceIso: string,
    limit = 5000
  ): Promise<
    {
      event_type: string;
      item_id: string | null;
      is_correct: boolean | null;
      response_ms: number | null;
      pause_ms: number | null;
      payload: Record<string, unknown> | null;
    }[]
  > {
    try {
      const rows = await this.db.select<{
        event_type: string;
        item_id: string | null;
        is_correct: boolean | null;
        response_ms: number | null;
        pause_ms: number | null;
        payload: Record<string, unknown> | null;
      }>('telemetry_events', {
        user_id: `eq.${userId}`,
        created_at: `gte.${sinceIso}`,
        select: 'event_type,item_id,is_correct,response_ms,pause_ms,payload',
        limit: String(limit),
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  /** دروس تکمیل‌شدهٔ کاربر (برای دقایق و فعالیت هفتگی) */
  /**
   * یک درس تکمیل‌شده که **حداقل N روز** از اتمامش گذشته — برای سنجش
   * ماندگاری (بازیابی تأخیری). اگر نبود، null.
   */
  async getOlderCompletedLesson(
    userId: string,
    minAgeDays = 2
  ): Promise<{ id: string; day_number: number; part_1_data: Record<string, unknown>; completed_at: string } | null> {
    try {
      const cutoff = new Date(Date.now() - minAgeDays * 86_400_000).toISOString();
      const rows = await this.db.select<{
        id: string;
        day_number: number;
        part_1_data: Record<string, unknown>;
        completed_at: string;
      }>('lessons', {
        user_id: `eq.${userId}`,
        is_completed: 'eq.true',
        completed_at: `lt.${cutoff}`,
        select: 'id,day_number,part_1_data,completed_at',
        order: 'completed_at.desc',
        limit: '1',
      });
      return asRows(rows)[0] ?? null;
    } catch {
      return null;
    }
  }

  /**
   * آیا برای این درس قبلاً LESSON_END ثبت شده؟
   * ⚠️ برای idempotency: اگر دو درخواست هم‌زمان برسند (هر دو `is_completed=false`
   * ببینند)، تلمتری دوبار ثبت می‌شود و آمار دقت خراب می‌شود.
   */
  async hasLessonEndTelemetry(lessonId: string): Promise<boolean> {
    try {
      const rows = await this.db.select<{ id: string }>('telemetry_events', {
        lesson_id: `eq.${lessonId}`,
        event_type: 'eq.LESSON_END',
        select: 'id',
        limit: '1',
      });
      return asRows(rows).length > 0;
    } catch {
      return false;
    }
  }

  /**
   * سیاست نگهداری داده (سند `docs/PRIVACY-AND-RETENTION.md`):
   * متن پاسخ آزاد و متن مکالمه بعد از ۹۰ روز حذف می‌شوند و فقط
   * verdict/score می‌ماند. ردیف‌های خیلی قدیمی‌تر کاملاً حذف می‌شوند.
   */
  async stripOldTelemetryText(
    olderThanIso: string,
    limit = 200
  ): Promise<number> {
    try {
      const rows = await this.db.select<{ id: string; payload: Record<string, unknown> | null }>(
        'telemetry_events',
        {
          created_at: `lt.${olderThanIso}`,
          select: 'id,payload',
          limit: String(limit),
        }
      );

      let stripped = 0;
      for (const row of asRows(rows)) {
        const p = row.payload;
        if (!p || (!('answer' in p) && !('transcript' in p))) continue;

        // فقط فیلدهای مجاز می‌مانند (شاهد بدون متن خام)
        const kept: Record<string, unknown> = {};
        for (const k of ['mode', 'verdict', 'score', 'errorType', 'objectiveId', 'stage', 'day', 'usedHint', 'turns']) {
          if (k in p) kept[k] = p[k];
        }

        await this.db
          .update('telemetry_events', { id: row.id }, { payload: kept })
          .catch(() => undefined);
        stripped += 1;
      }
      return stripped;
    } catch {
      return 0;
    }
  }

  /**
   * لاگ AI هم نگهداری می‌خواهد: با هر فراخوانی یک ردیف اضافه می‌شود و
   * `sumTokensForUserSince` روی همین جدول جمع می‌زند. بدون پاک‌سازی،
   * هم جدول بی‌نهایت رشد می‌کند و هم محاسبهٔ بودجه کند می‌شود.
   */
  /** تعداد تلاش‌های ناموفق AI در بازهٔ اخیر — برای هشدار سلامت */
  async countFailedAiAttempts(sinceIso: string): Promise<number> {
    try {
      const rows = await this.db.select<{ id: number }>('ai_attempt_log', {
        created_at: `gte.${sinceIso}`,
        ok: 'eq.false',
        select: 'id',
        limit: '100',
      });
      return asRows(rows).length;
    } catch {
      return 0;
    }
  }

  async deleteAiAttemptsOlderThan(olderThanIso: string): Promise<boolean> {
    try {
      await this.db.delete('ai_attempt_log', { created_at: `lt.${olderThanIso}` });
      return true;
    } catch {
      return false;
    }
  }

  async deleteTelemetryOlderThan(olderThanIso: string): Promise<boolean> {
    try {
      await this.db.delete('telemetry_events', { created_at: `lt.${olderThanIso}` });
      return true;
    } catch {
      return false;
    }
  }

  async listCompletedLessons(
    userId: string
  ): Promise<{ day_number: number; duration_seconds: number | null; completed_at: string | null }[]> {
    try {
      const rows = await this.db.select<{
        day_number: number;
        duration_seconds: number | null;
        completed_at: string | null;
      }>('lessons', {
        user_id: `eq.${userId}`,
        is_completed: 'eq.true',
        select: 'day_number,duration_seconds,completed_at',
        limit: '2000',
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  /**
   * بخش‌های تکمیل‌شدهٔ یک درس — سمت سرور (نه localStorage) تا با تغییر
   * دستگاه هم باقی بماند.
   * ذخیره در `app_settings` با کلید `user:<id>:parts:<lessonId>`.
   */
  async getLessonParts(userId: string, lessonId: string): Promise<number> {
    try {
      const rows = await this.db.select<{ value: Record<string, unknown> }>('app_settings', {
        key: `eq.user:${userId}:parts:${lessonId}`,
        select: 'value',
        limit: '1',
      });
      const v = asRows(rows)[0]?.value ?? {};
      if (v.p3) return 3;
      if (v.p2) return 2;
      if (v.p1) return 1;
      return 0;
    } catch {
      return 0;
    }
  }

  async markLessonPart(userId: string, lessonId: string, part: 1 | 2 | 3): Promise<void> {
    const current = await this.getLessonParts(userId, lessonId);
    if (part <= current) return;
    await this.db
      .insert(
        'app_settings',
        {
          key: `user:${userId}:parts:${lessonId}`,
          value: { p1: true, ...(part >= 2 ? { p2: true } : {}), ...(part >= 3 ? { p3: true } : {}) },
          description: 'lesson parts progress',
        },
        { upsertOn: 'key' }
      )
      .catch(() => undefined);
  }

  /**
   * همهٔ ترجیحات کاربران در یک کوئری — برای کرون یادآور.
   * کلیدها به شکل `user:<id>:prefs` هستند.
   */
  async listAllUserPrefs(): Promise<
    Map<string, { reminderOn: boolean | null; reminderTime: string | null }>
  > {
    const out = new Map<string, { reminderOn: boolean | null; reminderTime: string | null }>();
    try {
      const rows = await this.db.select<{ key: string; value: Record<string, unknown> }>(
        'app_settings',
        { key: 'like.user:*:prefs', select: 'key,value', limit: '2000' }
      );
      for (const row of asRows(rows)) {
        const userId = row.key.split(':')[1];
        if (!userId) continue;
        const v = row.value ?? {};
        out.set(userId, {
          reminderOn: typeof v.reminderOn === 'boolean' ? v.reminderOn : null,
          reminderTime: typeof v.reminderTime === 'string' ? v.reminderTime : null,
        });
      }
    } catch {
      /* بی‌صدا: پیش‌فرض ۹ صبح */
    }
    return out;
  }

  /**
   * نقشهٔ یادگیری — در `app_settings` با کلید `user:<id>:map` نگه داشته
   * می‌شود (جدول اختصاصی ندارد و مهاجرت DB لازم نیست).
   */
  async getLearningMap(userId: string): Promise<LearningMap | null> {
    try {
      const rows = await this.db.select<{ value: LearningMap }>('app_settings', {
        key: `eq.user:${userId}:map`,
        select: 'value',
        limit: '1',
      });
      return asRows(rows)[0]?.value ?? null;
    } catch {
      return null;
    }
  }

  async saveLearningMap(userId: string, map: LearningMap): Promise<void> {
    await this.db
      .insert(
        'app_settings',
        {
          key: `user:${userId}:map`,
          value: map as unknown as Record<string, unknown>,
          description: 'learning map (fixed path)',
        },
        { upsertOn: 'key' }
      )
      .catch(() => undefined);
  }

  /** تنظیمات اقتصادی سراسری (app_settings key='economy') */
  async getEconomySettings(): Promise<Record<string, unknown>> {
    try {
      const rows = await this.db.select<{ value: Record<string, unknown> }>('app_settings', {
        key: 'eq.economy',
        select: 'value',
        limit: '1',
      });
      return asRows(rows)[0]?.value ?? {};
    } catch {
      return {};
    }
  }

  /** ذخیرهٔ پیکربندی تخفیف سکه (تعداد سکه در هر پله + درصد هر پله) */
  async setCoinDiscountConfig(coinsPerStep: number, percentPerStep: number): Promise<void> {
    const current = await this.getEconomySettings();
    await this.db.insert(
      'app_settings',
      {
        key: 'economy',
        value: { ...current, coinDiscount: { coinsPerStep, percentPerStep } },
        description: 'پارامترهای اقتصاد درون‌برنامه',
      },
      { upsertOn: 'key' }
    );
  }

  async upsertLexicalItem(
    userId: string,
    targetLanguage: string,
    item: {
      term: string;
      meaning?: string;
      example?: string;
      box: number;
      ease: number;
      repetitions: number;
      lapses: number;
      intervalDays: number;
      mastered: boolean;
      successCount: number;
      failCount: number;
      nextReviewAt: string;
    }
  ): Promise<void> {
    await this.db.insert(
      'lexical_items',
      {
        user_id: userId,
        target_language: targetLanguage,
        term: item.term,
        meaning_fa: item.meaning ?? null,
        example: item.example ?? null,
        box: item.box,
        ease: item.ease,
        repetitions: item.repetitions,
        lapses: item.lapses,
        interval_days: item.intervalDays,
        mastered: item.mastered,
        success_count: item.successCount,
        fail_count: item.failCount,
        last_reviewed_at: new Date().toISOString(),
        next_review_at: item.nextReviewAt,
      },
      { upsertOn: 'user_id,target_language,term', returning: false }
    );
  }

  // ── PLANS ────────────────────────────────────────────────────────

  async getPlans(): Promise<Plan[]> {
    const rows = await this.db.select<PlanRow>('plans', {
      is_active: 'eq.true',
      order: 'sort_order.asc',
      select: '*',
    });

    return ((rows as PlanRow[]) ?? []).map(toPlanDto);
  }

  // ── CRUD پلن‌ها (پنل مدیر) ────────────────────────────────────────

  /** همهٔ پلن‌ها — شامل غیرفعال‌ها (فقط برای پنل مدیر) */
  async listAllPlans(): Promise<Plan[]> {
    const rows = await this.db.select<PlanRow>('plans', {
      order: 'sort_order.asc',
      select: '*',
    });
    return ((rows as PlanRow[]) ?? []).map(toPlanDto);
  }

  async createPlan(input: PlanUpsertInput): Promise<Plan> {
    const id = input.id?.trim() || input.planType.toLowerCase();
    const rows = await this.db.insert<PlanRow>('plans', {
      id,
      plan_type: input.planType,
      title_fa: input.titleFa,
      title_en: input.titleEn,
      duration_days: input.durationDays,
      price_irr: input.priceIrr,
      discount_percent: input.discountPercent,
      badge: input.badge ?? null,
      is_active: input.isActive ?? true,
      sort_order: input.sortOrder ?? 100,
    });
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) throw new Error('createPlan returned no row');
    return toPlanDto(row);
  }

  async updatePlan(id: string, input: PlanUpsertInput): Promise<Plan> {
    const patch: Record<string, unknown> = {
      plan_type: input.planType,
      title_fa: input.titleFa,
      title_en: input.titleEn,
      duration_days: input.durationDays,
      price_irr: input.priceIrr,
      discount_percent: input.discountPercent,
      badge: input.badge ?? null,
    };
    if (input.isActive !== undefined) patch.is_active = input.isActive;
    if (input.sortOrder !== undefined) patch.sort_order = input.sortOrder;

    const row = await this.db.update<PlanRow>('plans', { id }, patch, { single: true });
    if (!row) throw new Error('updatePlan found no row');
    return toPlanDto(row);
  }

  async deletePlan(id: string): Promise<void> {
    await this.db.delete('plans', { id });
  }

  async getPlanById(planId: string): Promise<PlanRow | null> {
    try {
      const row = await this.db.select<PlanRow>(
        'plans',
        { id: `eq.${planId}`, select: '*' },
        { single: true }
      );
      return (row as PlanRow | null) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.isNotFound) return null;
      throw err;
    }
  }

  // ── STORE PURCHASES (kafebazaar / myket) ────────────────────────

  async findStorePurchase(
    provider: 'bazaar' | 'myket',
    purchaseToken: string
  ): Promise<{ id: string; subscription_id: string | null } | null> {
    try {
      const rows = await this.db.select<{ id: string; subscription_id: string | null }>(
        'store_purchases',
        {
          provider: `eq.${provider}`,
          purchase_token: `eq.${purchaseToken}`,
          select: 'id,subscription_id',
          limit: '1',
        }
      );
      return (asRows(rows)[0] as { id: string; subscription_id: string | null }) ?? null;
    } catch (err) {
      if (err instanceof SupabaseError && err.status === 404) return null;
      throw err;
    }
  }

  async createStorePurchase(input: {
    userId: string;
    provider: 'bazaar' | 'myket';
    sku: string;
    purchaseToken: string;
    orderId?: string;
    subscriptionId: string;
  }): Promise<{ id: string } | null> {
    try {
      const row = await this.db.insert<{ id: string }>('store_purchases', {
        user_id: input.userId,
        provider: input.provider,
        sku: input.sku,
        purchase_token: input.purchaseToken,
        order_id: input.orderId ?? null,
        subscription_id: input.subscriptionId,
      });
      const created = Array.isArray(row) ? row[0] : row;
      return created as { id: string };
    } catch (err) {
      if (err instanceof SupabaseError && err.isConflict) return null;
      throw err;
    }
  }

  // ── ADMIN ────────────────────────────────────────────────────────

  async listUsersForAdmin(
    limit: number,
    offset: number,
    search?: string,
    provider?: string
  ): Promise<AdminUserSummary[]> {
    const query: Record<string, string> = {
      order: 'created_at.desc',
      limit: String(limit),
      offset: String(offset),
      select:
        'id,email,first_name,last_name,username,ui_language,skill_level,streak_count,created_at,auth_provider',
    };
    if (search) {
      const term = search.replace(/[%,]/g, '');
      query.or = `(email.ilike.*${term}*,username.ilike.*${term}*,first_name.ilike.*${term}*)`;
    }
    if (provider) {
      // فیلتر بر اساس مسیر ورود (GOOGLE / EMAIL / TELEGRAM)
      query.auth_provider = `eq.${provider.toUpperCase()}`;
    }

    const rows = await this.db.select<UserRow>('users', query);
    const users = (rows as UserRow[]) ?? [];

    return Promise.all(
      users.map(async (u) => {
        const sub = await this.getActiveSubscription(u.id);
        const cycle = await this.getActiveCycle(u.id);
        return {
          id: u.id,
          email: u.email,
          authProvider: u.auth_provider ?? 'GOOGLE',
          displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || '—',
          username: u.username,
          uiLanguage: u.ui_language ?? 'fa',
          skillLevel: u.skill_level as AdminUserSummary['skillLevel'],
          planType: sub?.plan_type ?? null,
          daysRemaining: sub ? daysRemaining(new Date(sub.expires_at)) : 0,
          streakCount: u.streak_count,
          cycleNumber: cycle?.cycle_number ?? null,
          createdAt: u.created_at,
        };
      })
    );
  }

  async logAdminGrant(input: {
    adminUserId: string;
    targetUserId: string;
    subscriptionId: string;
    action: 'GIFT' | 'REVOKE' | 'EXTEND' | 'DOWNGRADE';
    planType?: PlanType;
    daysDelta?: number;
    note?: string;
  }): Promise<void> {
    await this.db.insert('admin_grants', {
      admin_user_id: input.adminUserId,
      target_user_id: input.targetUserId,
      subscription_id: input.subscriptionId,
      action: input.action,
      plan_type: input.planType ?? null,
      days_delta: input.daysDelta ?? null,
      note: input.note ?? null,
    });
  }

  async adminStats(): Promise<{
    totalUsers: number;
    activeSubscriptions: number;
    trialsActive: number;
    receiptsPending: number;
  }> {
    const now = new Date().toISOString();
    const [totalUsers, activeSubscriptions, receiptsPending] = await Promise.all([
      this.db.count('users'),
      this.db.count('subscriptions', { status: 'eq.ACTIVE', expires_at: `gt.${now}` }),
      this.db.count('payment_receipts', { status: 'eq.PENDING' }),
    ]);

    return {
      totalUsers,
      activeSubscriptions,
      trialsActive: 0,
      receiptsPending,
    };
  }

  // ── SETTINGS ─────────────────────────────────────────────────────

  async getSetting<T>(key: string): Promise<T | null> {
    try {
      const row = await this.db.select<{ value: T }>(
        'app_settings',
        { key: `eq.${key}`, select: 'value' },
        { single: true }
      );
      return (row as { value: T } | null)?.value ?? null;
    } catch {
      return null;
    }
  }

  /**
   * نوشتن یک تنظیم سراسری (upsert روی کلید).
   *
   * فقط برای تنظیمات پلتفرم استفاده می‌شود (روش‌های ورود، درگاه‌ها) — نه
   * ترجیحات کاربر که کلیدشان `user:<id>:…` است.
   */
  async saveSetting(key: string, value: unknown, description?: string): Promise<void> {
    await this.db.insert(
      'app_settings',
      { key, value, ...(description ? { description } : {}) },
      { upsertOn: 'key' }
    );
  }

  // ── AI PROVIDERS ─────────────────────────────────────────────────
  //
  // The admin panel owns this table. Ordering is applied in the engine
  // (see resolveProviderChain) so a single rule governs both the UI list
  // and the actual failover chain.

  /** Active providers, ordered. Used by the engine on every generation. */
  async listActiveAiProviders(): Promise<AiProviderRow[]> {
    try {
      const rows = await this.db.select<AiProviderRow>('ai_providers', {
        is_active: 'eq.true',
        select: '*',
        order: 'priority.asc,created_at.asc',
      });
      return rows as AiProviderRow[];
    } catch {
      return [];
    }
  }

  /** Every provider regardless of state, for the admin panel. */
  async listAllAiProviders(): Promise<AiProviderRow[]> {
    try {
      const rows = await this.db.select<AiProviderRow>('ai_providers', {
        select: '*',
        order: 'priority.asc,created_at.asc',
      });
      return rows as AiProviderRow[];
    } catch {
      return [];
    }
  }

  async createAiProvider(input: {
    label: string;
    protocol: string;
    /** دستهٔ provider: TEXT | TTS | STT (مِیگرشن ۰۰۱۱) */
    kind?: string;
    vendor: string;
    model: string;
    baseUrl: string | null;
    apiKeyEncrypted: string;
    keyHint: string;
    priority: number;
    isActive: boolean;
    temperature: number | null;
    maxOutputTokens: number | null;
    supportsJsonSchema: boolean;
    note: string | null;
  }): Promise<AiProviderRow | null> {
    // ⚠️ `db.insert` برای یک شیء، خودِ ردیف را برمی‌گرداند (نه آرایه).
    // قبلاً اینجا `[0]` هم می‌گرفتیم → همیشه undefined → null → خطای ۵۰۰
    // «Could not save provider» در حالی که ردیف در DB ساخته شده بود.
    const row = await this.db.insert<AiProviderRow>('ai_providers', {
      label: input.label,
      protocol: input.protocol,
      kind: input.kind ?? 'TEXT',
      vendor: input.vendor,
      model: input.model,
      base_url: input.baseUrl,
      api_key_encrypted: input.apiKeyEncrypted,
      key_hint: input.keyHint,
      priority: input.priority,
      is_active: input.isActive,
      temperature: input.temperature,
      max_output_tokens: input.maxOutputTokens,
      supports_json_schema: input.supportsJsonSchema,
      note: input.note,
    });
    return (row as AiProviderRow | null) ?? null;
  }

  /**
   * Partial update. `apiKeyEncrypted` is only present when the admin pasted a
   * new key — omitting it leaves the stored one untouched, which is what the
   * UI expects when you edit a label without re-entering the secret.
   */
  async updateAiProvider(
    id: string,
    patch: Record<string, unknown>
  ): Promise<AiProviderRow | null> {
    const row = await this.db.update<AiProviderRow>(
      'ai_providers',
      { id: `eq.${id}` },
      patch
    );
    return row ?? null;
  }

  async deleteAiProvider(id: string): Promise<void> {
    await this.db.delete('ai_providers', { id: `eq.${id}` });
  }

  async getAiProviderById(id: string): Promise<AiProviderRow | null> {
    try {
      const row = await this.db.select<AiProviderRow>(
        'ai_providers',
        { id: `eq.${id}`, select: '*' },
        { single: true }
      );
      return (row as AiProviderRow | null) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Record the outcome of one provider attempt and roll the health counters.
   *
   * A success clears the consecutive-failure streak (a provider that recovers
   * should stop looking "failing"); a failure increments it. The status band
   * is derived from that streak so the panel shows at-a-glance state without
   * the engine having to store a separate flag.
   */
  async recordProviderOutcome(input: {
    cycleId: string | null;
    providerId: string | null;
    providerLabel: string;
    model: string;
    attemptNo: number;
    phase: 'initial' | 'repair';
    ok: boolean;
    latencyMs: number;
    error?: string;
    tokensUsed?: number;
    consecutiveFailures?: number;
    totalSuccesses?: number;
    totalFailures?: number;
  }): Promise<void> {
    // Audit row — best effort, never blocks generation.
    try {
      await this.db.insert('ai_attempt_log', {
        cycle_id: input.cycleId,
        provider_id: input.providerId,
        provider_label: input.providerLabel,
        model: input.model,
        attempt_no: input.attemptNo,
        phase: input.phase,
        ok: input.ok,
        latency_ms: input.latencyMs,
        error: input.error ?? null,
        tokens_used: input.tokensUsed ?? null,
      });
    } catch {
      /* audit is advisory */
    }

    if (!input.providerId) return;

    const now = new Date().toISOString();
    const patch: Record<string, unknown> = input.ok
      ? {
          health_status: 'healthy',
          last_success_at: now,
          consecutive_failures: 0,
          total_successes: input.totalSuccesses ?? 0,
          avg_latency_ms: input.latencyMs,
        }
      : {
          last_failure_at: now,
          last_error: input.error ?? 'unknown error',
          consecutive_failures: input.consecutiveFailures ?? 0,
          total_failures: input.totalFailures ?? 0,
        };

    if (!input.ok) {
      const streak = input.consecutiveFailures ?? 0;
      patch.health_status = streak >= 5 ? 'failing' : streak >= 2 ? 'degraded' : 'unknown';
    }

    try {
      await this.db.update('ai_providers', { id: `eq.${input.providerId}` }, patch);
    } catch {
      /* health is advisory */
    }
  }

  /** Recent failover history for the admin panel. */
  async listAiAttempts(limit = 50): Promise<Record<string, unknown>[]> {
    try {
      const rows = await this.db.select<Record<string, unknown>>('ai_attempt_log', {
        select: '*',
        order: 'created_at.desc',
        limit: String(limit),
      });
      return rows as Record<string, unknown>[];
    } catch {
      return [];
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // پشتیبانی (تیکت‌ها)
  // ───────────────────────────────────────────────────────────────────

  async createSupportTicket(input: {
    userId: string;
    subject: string;
    category: string;
    body: string;
  }): Promise<Record<string, unknown>> {
    const ticket = await this.db.insert<Record<string, unknown>>('support_tickets', {
      user_id: input.userId,
      subject: input.subject,
      category: input.category,
      status: 'OPEN',
      last_message: input.body.slice(0, 200),
      last_at: new Date().toISOString(),
      unread_for_user: false,
      unread_for_admin: true,
    });

    const row = Array.isArray(ticket) ? ticket[0] : ticket;
    const ticketId = (row as { id?: string })?.id;
    if (ticketId) {
      await this.db.insert('support_messages', {
        ticket_id: ticketId,
        author: 'USER',
        body: input.body,
      });
    }
    return (row as Record<string, unknown>) ?? {};
  }

  async listSupportTickets(userId: string): Promise<Record<string, unknown>[]> {
    try {
      const rows = await this.db.select<Record<string, unknown>>('support_tickets', {
        select: '*',
        user_id: `eq.${userId}`,
        order: 'last_at.desc',
        limit: '50',
      });
      return asRows(rows);
    } catch {
      return [];
    }
  }

  async getSupportThread(
    ticketId: string,
    userId: string
  ): Promise<{ ticket: Record<string, unknown>; messages: Record<string, unknown>[] } | null> {
    const ticketRows = asRows(
      await this.db.select<Record<string, unknown>>('support_tickets', {
        select: '*',
        id: `eq.${ticketId}`,
        user_id: `eq.${userId}`,
        limit: '1',
      })
    );
    const ticket = ticketRows[0];
    if (!ticket) return null;

    const messages = asRows(
      await this.db.select<Record<string, unknown>>('support_messages', {
        select: '*',
        ticket_id: `eq.${ticketId}`,
        order: 'created_at.asc',
        limit: '200',
      })
    );
    return { ticket, messages };
  }

  async addSupportMessage(input: {
    ticketId: string;
    userId: string;
    author: 'USER' | 'ADMIN';
    authorRole?: string | null;
    body: string;
  }): Promise<boolean> {
    // برای پیام کاربر، مالکیت تیکت بررسی می‌شود
    if (input.author === 'USER') {
      const owned = asRows(
        await this.db.select<Record<string, unknown>>('support_tickets', {
          select: 'id',
          id: `eq.${input.ticketId}`,
          user_id: `eq.${input.userId}`,
          limit: '1',
        })
      );
      if (!owned[0]) return false;
    }

    await this.db.insert('support_messages', {
      ticket_id: input.ticketId,
      author: input.author,
      author_role: input.authorRole ?? null,
      body: input.body,
    });

    await this.db.update(
      'support_tickets',
      { id: `eq.${input.ticketId}` },
      {
        last_message: input.body.slice(0, 200),
        last_at: new Date().toISOString(),
        status: input.author === 'ADMIN' ? 'ANSWERED' : 'OPEN',
        unread_for_user: input.author === 'ADMIN',
        unread_for_admin: input.author === 'USER',
      }
    );
    return true;
  }

  async closeSupportTicket(ticketId: string, userId: string): Promise<void> {
    await this.db.update(
      'support_tickets',
      { id: `eq.${ticketId}`, user_id: `eq.${userId}` },
      { status: 'CLOSED', updated_at: new Date().toISOString() }
    );
  }

  /** برای پنل ادمین — همهٔ تیکت‌ها با فیلتر اختیاری دسته/وضعیت */
  async listAllSupportTickets(filter?: {
    category?: string;
    status?: string;
  }): Promise<Record<string, unknown>[]> {
    try {
      const q: Record<string, string> = { select: '*', order: 'last_at.desc', limit: '100' };
      if (filter?.category) q.category = `eq.${filter.category}`;
      if (filter?.status) q.status = `eq.${filter.status}`;
      const rows = await this.db.select<Record<string, unknown>>('support_tickets', q);
      return asRows(rows);
    } catch {
      return [];
    }
  }

  async getSupportThreadAdmin(
    ticketId: string
  ): Promise<{ ticket: Record<string, unknown>; messages: Record<string, unknown>[] } | null> {
    const ticketRows = asRows(
      await this.db.select<Record<string, unknown>>('support_tickets', {
        select: '*',
        id: `eq.${ticketId}`,
        limit: '1',
      })
    );
    const ticket = ticketRows[0];
    if (!ticket) return null;
    const messages = asRows(
      await this.db.select<Record<string, unknown>>('support_messages', {
        select: '*',
        ticket_id: `eq.${ticketId}`,
        order: 'created_at.asc',
        limit: '200',
      })
    );
    return { ticket, messages };
  }

  // ───────────────────────────────────────────────────────────────────
  // کش محتوا (صرفه‌جویی توکن)
  // ───────────────────────────────────────────────────────────────────

  async getCachedContent(kind: string, cacheKey: string): Promise<unknown | null> {
    try {
      const rows = asRows(
        await this.db.select<Record<string, unknown>>('content_cache', {
          // ⚠️ `hits` هم خوانده می‌شود: ستون از ابتدا وجود داشت ولی هرگز
          // افزایش نمی‌یافت، پس نمی‌شد فهمید کدام محتوا واقعاً استفاده
          // می‌شود (برای تصمیم‌گیری دربارهٔ TTL و کیفیت پرامپت).
          select: 'payload,hits',
          kind: `eq.${kind}`,
          cache_key: `eq.${cacheKey}`,
          limit: '1',
        })
      );
      const row = rows[0];
      if (!row) return null;
      // شمارندهٔ استفاده را بی‌صدا بالا ببر (کش اختیاری است — خطا مهم نیست)
      this.db
        .update(
          'content_cache',
          { kind: `eq.${kind}`, cache_key: `eq.${cacheKey}` },
          {
            hits: (Number(row.hits) || 0) + 1,
            last_used_at: new Date().toISOString(),
          }
        )
        .catch(() => {});
      return row.payload ?? null;
    } catch {
      return null;
    }
  }

  async putCachedContent(
    kind: string,
    cacheKey: string,
    language: string,
    payload: unknown
  ): Promise<void> {
    try {
      await this.db.insert('content_cache', {
        kind,
        cache_key: cacheKey,
        language,
        payload,
      });
    } catch {
      /* کش اختیاری است */
    }
  }

  /**
   * پاکسازی کش کهنه — فقط ردیف‌های **قدیمی و کم‌مصرف**.
   *
   * ⚠️ عمداً محافظه‌کارانه است: هر ردیف حذف‌شده یعنی تولید دوباره و
   * هزینهٔ AI. فقط چیزی می‌رود که مدت‌ها دست‌نخورده مانده و تقریباً هیچ
   * کسی از آن استفاده نکرده (یعنی احتمالاً بی‌کیفیت یا بی‌ربط است).
   */
  async pruneContentCache(olderThanDays: number, maxHits: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
    try {
      const rows = await this.db.select<{ id: string }>('content_cache', {
        last_used_at: `lt.${cutoff}`,
        hits: `lt.${maxHits}`,
        select: 'id',
        limit: '500',
      });
      const ids = ((rows as { id: string }[]) ?? []).map((row) => row.id);
      if (ids.length === 0) return 0;
      await this.db.delete('content_cache', { id: `in.(${ids.join(',')})` });
      return ids.length;
    } catch {
      return 0;
    }
  }

  // ───────────────────────────────────────────────────────────────────
  // مدیریت نقش‌های ادمین (RBAC)
  // ───────────────────────────────────────────────────────────────────

  /** لیست ادمین‌ها (کسی که admin_role دارد) */
  async listAdmins(): Promise<Record<string, unknown>[]> {
    try {
      const rows = await this.db.select<Record<string, unknown>>('users', {
        select:
          'id,email,first_name,last_name,username,admin_role,admin_title,ui_language,created_at',
        admin_role: 'not.is.null',
        order: 'created_at.desc',
        limit: '100',
      });
      return asRows(rows);
    } catch {
      // اگر ستون admin_title هنوز نیست (مهاجرت 0009 اجرا نشده) بدون آن بخوان
      try {
        const rows = await this.db.select<Record<string, unknown>>('users', {
          select:
            'id,email,first_name,last_name,username,admin_role,ui_language,created_at',
          admin_role: 'not.is.null',
          order: 'created_at.desc',
          limit: '100',
        });
        return asRows(rows);
      } catch {
        return [];
      }
    }
  }

  /** اطلاعات چند کاربر با آیدی تلگرام (برای نمایش ادمین‌های env) */
  async findUsersByEmails(emails: string[]): Promise<Record<string, unknown>[]> {
    if (emails.length === 0) return [];
    const clean = emails.map((e) => e.replace(/[%,]/g, '').toLowerCase());
    try {
      const rows = await this.db.select<Record<string, unknown>>('users', {
        select: 'id,email,first_name,last_name,username,admin_role,admin_title,ui_language,created_at',
        or: `email.in.(${clean.join(',')})`,
        limit: String(clean.length),
      });
      return asRows(rows);
    } catch {
      try {
        const rows = await this.db.select<Record<string, unknown>>('users', {
          select: 'id,email,first_name,last_name,username,admin_role,ui_language,created_at',
          or: `email.in.(${clean.join(',')})`,
          limit: String(clean.length),
        });
        return asRows(rows);
      } catch {
        return [];
      }
    }
  }
  async setAdminRoleById(
    userId: string,
    role: string | null,
    title?: string | null
  ): Promise<boolean> {
    const found = asRows(
      await this.db.select<{ id: string }>('users', {
        select: 'id',
        id: `eq.${userId}`,
        limit: '1',
      })
    );
    if (found.length === 0) return false;

    const patch: Record<string, unknown> = { admin_role: role, is_admin: role !== null };
    if (title !== undefined) patch.admin_title = title;

    try {
      await this.db.update('users', { id: `eq.${userId}` }, patch);
    } catch {
      delete patch.admin_title;
      await this.db.update('users', { id: `eq.${userId}` }, patch);
    }
    return true;
  }
  async createAdminMessage(input: {
    userId: string | null;
    title?: string | null;
    body: string;
    kind?: string;
    senderName?: string | null;
  }): Promise<Record<string, unknown>> {
    const base = {
      user_id: input.userId,
      title: input.title ?? null,
      body: input.body,
      kind: input.kind ?? 'INFO',
    };

    try {
      const row = await this.db.insert<Record<string, unknown>>('admin_messages', {
        ...base,
        sender_name: input.senderName ?? null,
      });
      return (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    } catch {
      // ستون‌های فرستنده وجود ندارند (مهاجرت 0008 اجرا نشده) → بدون آن‌ها
      const row = await this.db.insert<Record<string, unknown>>('admin_messages', base);
      return (Array.isArray(row) ? row[0] : row) as Record<string, unknown>;
    }
  }

  /**
   * همهٔ پیام‌های یک کاربر (خوانده و خوانده‌نشده).
   * `read_at === null` یعنی خوانده‌نشده — بنر ورودی همان‌ها را نشان می‌دهد.
   */
  async listUserMessages(userId: string): Promise<Record<string, unknown>[]> {
    const where = { user_id: `eq.${userId}`, order: 'created_at.desc', limit: '100' };
    try {
      const rows = await this.db.select<Record<string, unknown>>('admin_messages', {
        select: 'id,title,body,kind,read_at,created_at,sender_name',
        ...where,
      });
      return asRows(rows);
    } catch {
      // بدون ستون‌های مهاجرت 0008
      try {
        const rows = await this.db.select<Record<string, unknown>>('admin_messages', {
          select: 'id,title,body,kind,read_at,created_at',
          ...where,
        });
        return asRows(rows);
      } catch {
        return [];
      }
    }
  }

  /** تاریخچهٔ همهٔ پیام‌های ارسالی (پنل مدیر) */
  async listAllAdminMessages(limit = 100): Promise<Record<string, unknown>[]> {
    try {
      const rows = await this.db.select<Record<string, unknown>>('admin_messages', {
        select:
          'id,user_id,title,body,kind,read_at,created_at,sender_name',
        order: 'created_at.desc',
        limit: String(limit),
      });
      return asRows(rows);
    } catch {
      try {
        const rows = await this.db.select<Record<string, unknown>>('admin_messages', {
          select: 'id,user_id,title,body,kind,read_at,created_at',
          order: 'created_at.desc',
          limit: String(limit),
        });
        return asRows(rows);
      } catch {
        return [];
      }
    }
  }

  /** علامت‌گذاری پیام‌ها به‌عنوان خوانده‌شده */
  async markMessagesRead(userId: string, ids?: string[]): Promise<void> {
    const filter: Record<string, string> = { user_id: `eq.${userId}`, read_at: 'is.null' };
    if (ids?.length) filter.id = `in.(${ids.join(',')})`;
    try {
      await this.db.update('admin_messages', filter, {
        read_at: new Date().toISOString(),
      });
    } catch {
      /* غیرحیاتی */
    }
  }

  /** همهٔ کاربرانی که می‌توان به آن‌ها پیام همگانی فرستاد */
  // ───────────────────────────────────────────────────────────────────
  // Media files (R2) — مِیگرشن ۰۰۱۲
  // ───────────────────────────────────────────────────────────────────

  /** یافتن فایل با کلید معنوی (جلوگیری از تولید دوبارهٔ صوت) */
  async findMediaByOwnerKey(
    kind: string,
    ownerKey: string
  ): Promise<{
    id: string;
    storage_key: string;
    mime_type: string;
    byte_size: number;
    duration_ms: number | null;
  } | null> {
    try {
      const rows = asRows(
        await this.db.select<Record<string, unknown>>('media_files', {
          kind: `eq.${kind}`,
          owner_key: `eq.${ownerKey}`,
          select: 'id,storage_key,mime_type,byte_size,duration_ms',
          limit: '1',
        })
      );
      const row = rows[0];
      if (!row) return null;
      return {
        id: String(row.id),
        storage_key: String(row.storage_key),
        mime_type: String(row.mime_type ?? 'audio/mpeg'),
        byte_size: Number(row.byte_size ?? 0),
        duration_ms: row.duration_ms === null ? null : Number(row.duration_ms),
      };
    } catch {
      // جدول media_files وجود ندارد (مهاجرت اجرا نشده) → انگار چیزی نیست
      return null;
    }
  }

  /** ثبت/به‌روزرسانی ردیف فایل رسانه */
  async upsertMediaFile(input: {
    kind: string;
    storageKey: string;
    ownerKey: string;
    language: string;
    voice: string;
    mimeType: string;
    byteSize: number;
    source: string;
  }): Promise<void> {
    await this.db.insert(
      'media_files',
      {
        kind: input.kind,
        storage_key: input.storageKey,
        owner_key: input.ownerKey,
        language: input.language,
        voice: input.voice,
        mime_type: input.mimeType,
        byte_size: input.byteSize,
        source: input.source,
      },
      { upsertOn: 'kind,owner_key' }
    );
  }

  // ───────────────────────────────────────────────────────────────────
  // Term cards — مِیگرشن ۰۰۱۳ (صرفه‌جویی توکن + ثبات محتوا)
  // ───────────────────────────────────────────────────────────────────

  /** کارت‌های واژه‌های موجود برای یک زبان — قبل از تولید AI چک می‌شود */
  async findTermCards(
    language: string,
    uiLanguage: string,
    terms: string[]
  ): Promise<Record<string, TermCard>> {
    if (terms.length === 0) return {};
    try {
      // نام‌های کوچک برای تطبیق
      // ⚠️ فیلتر روی خودِ کوئری (نه سمت کلاینت): با ۱۰ واژه درخواستی،
      // کشیدن کل جدول یک زبان هم کند بود هم سهمیهٔ خواندن را می‌سوزاند.
      const lowered = [...new Set(terms.map((t) => t.trim().toLowerCase()))];
      const rows = asRows(
        await this.db.select<Record<string, unknown>>('term_cards', {
          language: `eq.${language}`,
          ui_language: `eq.${uiLanguage}`,
          term: `in.(${lowered.map((t) => `"${t.replace(/"/g, '')}"`).join(',')})`,
          select: 'term,meaning,pronunciation,example,example_translation,audio_key',
          limit: String(Math.max(lowered.length, 1)),
        })
      );
      const wanted = new Set(lowered);
      const out: Record<string, TermCard> = {};
      for (const r of rows) {
        const term = String(r.term ?? '').trim().toLowerCase();
        if (!wanted.has(term)) continue;
        out[term] = {
          term: String(r.term ?? ''),
          meaning: String(r.meaning ?? ''),
          pronunciation: r.pronunciation ? String(r.pronunciation) : undefined,
          example: r.example ? String(r.example) : undefined,
          exampleTranslation: r.example_translation
            ? String(r.example_translation)
            : undefined,
          audioKey: r.audio_key ? String(r.audio_key) : undefined,
        };
      }
      return out;
    } catch {
      return {};
    }
  }

  /**
   * ذخیرهٔ کارت‌های واژه — فقط واژه‌های **جدید**.
   *
   * ⚠️ چرا insert ساده و نه upsert: ایندکس یکتای جدول روی
   * `(language, lower(btrim(term)), ui_language)` است — یک **expression
   * index**. `on_conflict` در PostgREST فقط با unique constraint روی همان
   * ستون‌های خام کار می‌کند، پس `upsertOn: 'language,term,ui_language'`
   * همیشه با خطای «no unique or exclusion constraint matching» رد می‌شد و
   * چون خطا بی‌صدا بلعیده می‌شد، **هیچ کارتی هرگز ذخیره نمی‌شد**.
   *
   * راه‌حل بدون مهاجرت جدید: اول موجودها را بخوان، فقط غایب‌ها را بنویس.
   * ⚠️ «نخستین نوشته برنده است» — کارت موجود هرگز بازنویسی نمی‌شود تا
   * ترجمه/مثال یک واژه برای همیشه ثابت بماند.
   */
  async saveTermCards(language: string, uiLanguage: string, cards: TermCard[]): Promise<void> {
    if (cards.length === 0) return;
    try {
      const existing = await this.findTermCards(
        language,
        uiLanguage,
        cards.map((c) => c.term)
      );
      const fresh = cards.filter((c) => !existing[c.term.trim().toLowerCase()]);
      if (fresh.length === 0) return;

      const rows = fresh.map((c) => ({
        term: c.term,
        language,
        ui_language: uiLanguage,
        meaning: c.meaning,
        pronunciation: c.pronunciation ?? null,
        example: c.example ?? null,
        example_translation: c.exampleTranslation ?? null,
        audio_key: c.audioKey ?? null,
      }));
      await this.db.insert('term_cards', rows);
    } catch {
      // اگر مهاجرت اجرا نشده باشد، بی‌صدا رد شو (کش اختیاری است)
    }
  }

  /** افزایش شمارندهٔ استفادهٔ کارت‌ها (وقتی در یک درس به کار رفتند) */
  async bumpTermCardUse(language: string, uiLanguage: string, terms: string[]): Promise<void> {
    if (terms.length === 0) return;
    // ⚠️ یک فراخوانی برای کل دسته (قبلاً برای هر واژه یک RPC جدا می‌زد
    // که با ۶ واژه در هر درس یعنی ۶ رفت‌وبرگشت اضافه به دیتابیس).
    const lowered = [...new Set(terms.map((t) => t.trim().toLowerCase()))];
    this.db
      .rpc('bump_term_card_use', {
        p_language: language,
        p_ui_language: uiLanguage,
        p_terms: lowered,
      })
      .catch(() => undefined);
  }

  /**
   * آمار مصرف و اثربخشی — تا بتوان بهینه‌سازی هزینه را **اندازه گرفت**.
   *
   * ⚠️ چرا لازم است: بدون این، «صرفه‌جویی توکن» فقط ادعا است. `cacheHits`
   * نشان می‌دهد کش واقعاً کار می‌کند، `tokens24h` مصرف واقعی است، و
   * `failed24h/attempts24h` نرخ شکست providerها را لو می‌دهد (هر شکست =
   * توکن سوخته بدون خروجی).
   *
   * ⚠️ روی خطا صفر برمی‌گرداند — این یک گزارش است، نه شرط درستی.
   */
  async getUsageStats(): Promise<{
    cacheEntries: number;
    cacheHits: number;
    termCards: number;
    tokens24h: number;
    attempts24h: number;
    failed24h: number;
  }> {
    const empty = {
      cacheEntries: 0,
      cacheHits: 0,
      termCards: 0,
      tokens24h: 0,
      attempts24h: 0,
      failed24h: 0,
    };
    const since = new Date(Date.now() - 86_400_000).toISOString();
    try {
      const [cacheRaw, cardsRaw, logsRaw] = await Promise.all([
        this.db.select<{ hits: number | null }>('content_cache', {
          select: 'hits',
          limit: '5000',
        }),
        this.db.select<{ id: string }>('term_cards', { select: 'id', limit: '5000' }),
        this.db.select<{ tokens_used: number | null; ok: boolean | null }>('ai_attempt_log', {
          created_at: `gte.${since}`,
          select: 'tokens_used,ok',
          limit: '5000',
        }),
      ]);

      const cache = asRows(cacheRaw);
      const logs = asRows(logsRaw);

      return {
        cacheEntries: cache.length,
        cacheHits: cache.reduce((sum, row) => sum + Number(row.hits ?? 0), 0),
        termCards: asRows(cardsRaw).length,
        tokens24h: logs.reduce((sum, row) => sum + Number(row.tokens_used ?? 0), 0),
        attempts24h: logs.length,
        failed24h: logs.filter((row) => row.ok === false).length,
      };
    } catch {
      return empty;
    }
  }

  /** آمار کش — چند بار در ماه از کش خوانده شده (معیار صرفه‌جویی توکن) */
  // ── CURRICULUM GRAPH (فاز ۳) ──────────────────────────────────────

  /** تنها نقشهٔ «جاری» کاربر — ایندکس یکتای ۰۰۱۹ تضمین میکند فقط یکی باشد. */
  async getCurrentRoadmap(userId: string): Promise<RoadmapRow | null> {
    const rows = await this.db.select<RoadmapRow>('roadmaps', {
      user_id: `eq.${userId}`,
      status: 'neq.superseded',
      order: 'version.desc',
      limit: '1',
      select: '*',
    });
    return (rows as RoadmapRow[])[0] ?? null;
  }

  async createRoadmap(input: {
    userId: string;
    endpoint: Record<string, unknown>;
    estimate: Record<string, unknown>;
    /** نسخهٔ نقشه — با تغییر هدف باید یکی بالا برود (unique(user_id, version)) */
    version?: number;
    /** قالب مسیر (قالب انسانی) — از هدف یادگیری مشتق می‌شود */
    templateId?: string | null;
  }): Promise<RoadmapRow> {
    const created = await this.db.insert<RoadmapRow>('roadmaps', {
      user_id: input.userId,
      endpoint: input.endpoint,
      estimate: input.estimate,
      status: 'draft',
      version: Math.max(1, input.version ?? 1),
      template_id: input.templateId ?? null,
    });
    return created as RoadmapRow;
  }

  /** نقشه با شناسه — برای توابعی که فقط `roadmapId` دارند (بدون userId). */
  async getCurrentRoadmapById(roadmapId: string): Promise<RoadmapRow | null> {
    const rows = await this.db.select<RoadmapRow>('roadmaps', {
      id: `eq.${roadmapId}`,
      limit: '1',
      select: '*',
    });
    return (asRows(rows) as RoadmapRow[])[0] ?? null;
  }

  /**
   * به‌روزرسانی `endpoint`/`estimate` نقشه — برای ارتقای نقشه‌های قدیمی که
   * هنوز `outline` (گام/چرخه) ندارند. فقط روی نقشهٔ `draft` معنا دارد؛
   * نقشهٔ قفل‌شده فقط با amendment عوض می‌شود (C6).
   */
  async updateRoadmapEndpoint(
    roadmapId: string,
    endpoint: Record<string, unknown>,
    estimate?: Record<string, unknown>
  ): Promise<void> {
    const patch: Record<string, unknown> = { endpoint };
    if (estimate) patch['estimate'] = estimate;
    await this.db.update('roadmaps', { id: `eq.${roadmapId}` }, patch);
  }

  /**
   * تغییر وضعیت نقشه. قید `roadmaps_locked_has_timestamp` در ۰۰۱۹ ایجاب
   * می‌کند `locked_at` **هم‌زمان** با `status='locked'` ست شود، وگرنه
   * نوشتن رد می‌شود — و برعکس، نقشهٔ `superseded`/`draft` نباید
   * `locked_at` داشته باشد (قید دوطرفه است: `(status='locked') = (locked_at is not null)`).
   */
  async updateRoadmapStatus(
    roadmapId: string,
    status: RoadmapRow['status']
  ): Promise<void> {
    const patch: Record<string, unknown> = { status };
    patch['locked_at'] = status === 'locked' ? new Date().toISOString() : null;
    await this.db.update('roadmaps', { id: `eq.${roadmapId}` }, patch);
  }

  async getPlanNodes(
    roadmapId: string,
    level?: PlanNodeRow['level']
  ): Promise<PlanNodeRow[]> {
    const query: Record<string, string> = {
      roadmap_id: `eq.${roadmapId}`,
      order: 'ordinal.asc',
      select: '*',
    };
    if (level) query.level = `eq.${level}`;
    const rows = await this.db.select<PlanNodeRow>('plan_nodes', query);
    return asRows(rows) as PlanNodeRow[];
  }

  async getPlanNode(id: string): Promise<PlanNodeRow | null> {
    const rows = await this.db.select<PlanNodeRow>('plan_nodes', {
      id: `eq.${id}`,
      limit: '1',
      select: '*',
    });
    return (asRows(rows) as PlanNodeRow[])[0] ?? null;
  }

  async insertPlanNode(input: {
    roadmapId: string;
    parentId: string | null;
    level: PlanNodeRow['level'];
    ordinal: number;
    exitCriteria: Record<string, unknown>;
    estLessons: { min: number; max: number };
    status?: PlanNodeRow['status'];
    generatedBy?: Record<string, unknown>;
    /** گزارش اعتبارسنجی — اگر نباشد به‌صورت قطعی ساخته می‌شود (C3/C4) */
    validationReport?: Record<string, unknown>;
  }): Promise<PlanNodeRow> {
    const evaluable = isEvaluable(input.exitCriteria as unknown as ExitCriteria);
    const budgetOk =
      input.estLessons.min >= 0 && input.estLessons.max >= input.estLessons.min;
    const validationReport = input.validationReport ?? {
      ok: evaluable && budgetOk,
      checks: {
        evaluable,
        budgetOk,
        criteriaKind: typeof input.exitCriteria['kind'] === 'string' ? input.exitCriteria['kind'] : null,
      },
      deterministic: true,
      validatedAt: new Date().toISOString(),
    };
    const created = await this.db.insert<PlanNodeRow>('plan_nodes', {
      roadmap_id: input.roadmapId,
      parent_id: input.parentId,
      level: input.level,
      ordinal: input.ordinal,
      status: input.status ?? 'planned',
      exit_criteria: input.exitCriteria,
      est_lessons: input.estLessons,
      generated_by: input.generatedBy ?? null,
      validation_report: validationReport,
    });
    return created as PlanNodeRow;
  }

  async updatePlanNodeStatus(
    id: string,
    status: PlanNodeRow['status']
  ): Promise<void> {
    await this.db.update('plan_nodes', { id: `eq.${id}` }, { status });
  }
  /** جابه‌جایی ordinal یک گره (درج پیش‌نیاز / بازچینش گام‌ها) */
  async updatePlanNodeOrdinal(id: string, ordinal: number): Promise<void> {
    await this.db.update('plan_nodes', { id: `eq.${id}` }, { ordinal });
  }

  /** یکی بالا بردن نسخهٔ گره — هر تغییر ساختاری روی گره (ویرایش/amendment) */
  async bumpPlanNodeVersion(id: string, currentVersion: number): Promise<void> {
    await this.db.update('plan_nodes', { id: `eq.${id}` }, { version: currentVersion + 1 });
  }

  /** گرهٔ چرخهای که هنوز چرخهای نساخته — تنها نقطهٔ انتخاب dual-read. */
  async findUnlinkedCycleNode(stepId: string): Promise<PlanNodeRow | null> {
    const nodes = await this.db.select<PlanNodeRow>('plan_nodes', {
      parent_id: `eq.${stepId}`,
      level: 'eq.cycle',
      status: 'in.(planned,active,remediation)',
      order: 'ordinal.asc',
      select: '*',
    });
    for (const node of asRows(nodes) as PlanNodeRow[]) {
      const cycles = await this.db.select<{ id: string }>('cycles', {
        plan_node_id: `eq.${node.id}`,
        limit: '1',
        select: 'id',
      });
      if (asRows(cycles).length === 0) return node;
    }
    return null;
  }

  async getCycleByPlanNode(nodeId: string): Promise<CycleRow | null> {
    const rows = await this.db.select<CycleRow>('cycles', {
      plan_node_id: `eq.${nodeId}`,
      limit: '1',
      select: '*',
    });
    return (rows as CycleRow[])[0] ?? null;
  }

  /**
   * ⚠️ unique index `cycles_plan_node_uidx` آخرین خط دفاع است: اگر دو
   * درخواست همزمان همان گره را بگیرند، دومی اینجا 409 میخورد و نباید
   * چرخهٔ دوم بسازد. فراخواننده باید خطا را به «چرخهٔ موجود» ترجمه کند.
   */
  async linkCycleToNode(input: {
    cycleId: string;
    nodeId: string;
    kind: 'base' | 'remediation';
    skeleton: Record<string, unknown>;
  }): Promise<void> {
    await this.db.update('cycles', { id: input.cycleId }, {
      plan_node_id: input.nodeId,
      kind: input.kind,
      skeleton: input.skeleton,
    });
  }

  /** تعداد چرخههای remediation پشتسرهم قبل از چرخهٔ جاری (C8). */
  async countConsecutiveRemediations(
    userId: string,
    beforeCycleNumber: number
  ): Promise<number> {
    const rows = await this.db.select<CycleRow & { kind?: string }>('cycles', {
      user_id: `eq.${userId}`,
      cycle_number: `lt.${beforeCycleNumber}`,
      order: 'cycle_number.desc',
      select: 'cycle_number,kind',
      limit: '50',
    });
    let count = 0;
    for (const row of asRows(rows)) {
      if (row.kind !== 'remediation') break;
      count += 1;
    }
    return count;
  }

  async getContentItemMeta(
    stableCodes: readonly string[]
  ): Promise<Record<string, ItemMetaShape>> {
    if (stableCodes.length === 0) return {};
    const codes = [...new Set(stableCodes)].slice(0, 100);
    const rows = await this.db.select<Record<string, unknown>>('content_items', {
      stable_code: `in.(${codes.join(',')})`,
      select: 'stable_code,frequency_rank,prerequisites',
      limit: '100',
    });
    const out: Record<string, ItemMetaShape> = {};
    for (const row of asRows(rows)) {
      const code = String(row.stable_code ?? '');
      if (!code) continue;
      const prereq = row.prerequisites;
      out[code] = {
        frequencyRank: row.frequency_rank == null ? null : Number(row.frequency_rank),
        prerequisites: Array.isArray(prereq)
          ? prereq.filter((p): p is string => typeof p === 'string')
          : [],
      };
    }
    return out;
  }

  async listAmendments(roadmapId: string): Promise<Record<string, unknown>[]> {
    const rows = await this.db.select<Record<string, unknown>>('roadmap_amendments', {
      roadmap_id: `eq.${roadmapId}`,
      order: 'created_at.desc',
      select: 'id,type,reason,before,after,actor,created_at',
    });
    return asRows(rows);
  }

  /**
   * DB هم قید `length(btrim(reason)) > 0` دارد؛ اینجا هم چک میکند تا
   * فراخوان قبل از رفتن به سرور خطای واضح بدهد.
   */
  async insertAmendment(input: {
    roadmapId: string;
    nodeId?: string | null;
    type: string;
    reason: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
    actor?: string | null;
  }): Promise<void> {
    if (input.reason.trim().length === 0) {
      throw new Error('an amendment requires a reason');
    }
    await this.db.insert('roadmap_amendments', {
      roadmap_id: input.roadmapId,
      node_id: input.nodeId ?? null,
      type: input.type,
      reason: input.reason,
      before: input.before,
      after: input.after,
      actor: input.actor ?? null,
    });
  }

  /**
   * نسخهٔ `published` کمتر-دیدهشدهٔ هر آیتم — منبع مونتاژ قطعی درس.
   * ⚠️ شناسهٔ کاربر در کوئری کتابخانه وجود ندارد (قرارداد C15).
   */
  async getPublishedVariantsForItems(
    stableCodes: readonly string[],
    language: string
  ): Promise<Record<string, { itemId: string; version: number; payload: Record<string, unknown> }>> {
    if (stableCodes.length === 0) return {};
    const codes = [...new Set(stableCodes)].slice(0, 100);
    const items = await this.db.select<{ id: string; stable_code: string }>('content_items', {
      stable_code: `in.(${codes.join(',')})`,
      language: `eq.${language}`,
      select: 'id,stable_code',
      limit: '100',
    });
    const itemRows = asRows(items) as { id: string; stable_code: string }[];
    if (itemRows.length === 0) return {};

    const variants = await this.db.select<{
      id: string;
      item_id: string;
      version: number;
      payload: Record<string, unknown>;
    }>('content_variants', {
      item_id: `in.(${itemRows.map((i) => i.id).join(',')})`,
      status: 'eq.published',
      select: 'id,item_id,version,payload',
      limit: '500',
    });

    const byItem = new Map<string, { itemId: string; version: number; payload: Record<string, unknown> }>();
    for (const v of asRows(variants) as {
      id: string;
      item_id: string;
      version: number;
      payload: Record<string, unknown>;
    }[]) {
      const current = byItem.get(v.item_id);
      if (!current || v.version < current.version) {
        byItem.set(v.item_id, {
          itemId: v.item_id,
          version: v.version,
          payload: v.payload,
        });
      }
    }

    const out: Record<string, { itemId: string; version: number; payload: Record<string, unknown> }> = {};
    for (const item of itemRows) {
      const variant = byItem.get(item.id);
      if (variant) out[item.stable_code] = variant;
    }
    return out;
  }

  /**
   * کدهای آیتمی که **دست‌کم یک نسخهٔ منتشرشده** دارند — استخر انتخاب
   * قطعی آیتم‌های چرخه (`services/cycle-items.ts`).
   *
   * ⚠️ ترتیب بر اساس بسامد است (کم‌بسامدترینِ null در آخر) تا آیتم‌های
   * پرکاربردتر زودتر آموزش داده شوند. بدون شناسهٔ کاربر (C15).
   */
  async listLibraryCodes(language: string, limit = 100): Promise<string[]> {
    const cap = Math.max(1, Math.min(100, limit));
    const items = await this.db.select<{ id: string; stable_code: string }>('content_items', {
      language: `eq.${language}`,
      select: 'id,stable_code',
      order: 'frequency_rank.asc.nullslast,stable_code.asc',
      limit: String(cap),
    });
    const itemRows = asRows(items) as { id: string; stable_code: string }[];
    if (itemRows.length === 0) return [];

    const variants = await this.db.select<{ item_id: string }>('content_variants', {
      item_id: `in.(${itemRows.map((i) => i.id).join(',')})`,
      status: 'eq.published',
      select: 'item_id',
      limit: '500',
    });
    const published = new Set(
      (asRows(variants) as { item_id: string }[]).map((v) => String(v.item_id))
    );
    return itemRows.filter((i) => published.has(i.id)).map((i) => i.stable_code);
  }

  // ── CONTENT LIBRARY (فاز ۱) ────────────────────────────────────────

  async importContentLibrary(limit: number): Promise<{ items: number; variants: number }> {
    const rows = await this.db.rpc<{ items_imported: number; variants_imported: number }[]>(
      'import_lexicon_to_content',
      { p_limit: limit }
    );
    const first = Array.isArray(rows) ? rows[0] : rows;
    return {
      items: Number(first?.items_imported ?? 0),
      variants: Number(first?.variants_imported ?? 0),
    };
  }

  async listContentItems(limit = 100, offset = 0): Promise<Record<string, unknown>[]> {
    const rows = await this.db.select<Record<string, unknown>>('content_items', {
      select: 'id,stable_code,type,language,cefr,frequency_rank,tags,created_at',
      order: 'created_at.desc',
      limit: String(limit),
      offset: String(offset),
    });
    return asRows(rows);
  }

  async listContentVariants(
    limit = 100,
    status?: 'draft' | 'validating' | 'approved' | 'published' | 'deprecated' | 'blocked'
  ): Promise<Record<string, unknown>[]> {
    const query: Record<string, string> = {
      select: 'id,item_id,version,status,payload,fingerprint,reviewed_at,created_at',
      order: 'created_at.desc',
      limit: String(limit),
    };
    if (status) query.status = `eq.${status}`;
    const rows = await this.db.select<Record<string, unknown>>('content_variants', query);
    return asRows(rows);
  }

  async getContentVariant(id: string): Promise<Record<string, unknown> | null> {
    const rows = await this.db.select<Record<string, unknown>>('content_variants', {
      id: `eq.${id}`,
      select: 'id,item_id,version,status,payload,fingerprint',
      limit: '1',
    });
    return (asRows(rows)[0] as Record<string, unknown>) ?? null;
  }

  async setContentVariantStatus(id: string, status: string, reviewerId: string): Promise<void> {
    await this.db.update(
      'content_variants',
      { id: `eq.${id}` },
      { status, reviewed_by: reviewerId, reviewed_at: new Date().toISOString() }
    );
  }

  async insertContentReview(input: {
    variantId: string;
    reviewerId: string;
    decision: 'approved' | 'blocked';
    note?: string;
  }): Promise<void> {
    await this.db.insert('content_reviews', {
      variant_id: input.variantId,
      reviewer_id: input.reviewerId,
      decision: input.decision,
      note: input.note ?? null,
    });
  }

  async getCacheStats(): Promise<{ entries: number; totalHits: number }> {
    try {
      const rows = asRows(
        await this.db.select<Record<string, unknown>>('content_cache', {
          select: 'hits',
          limit: '5000',
        })
      );
      const totalHits = rows.reduce((sum, r) => sum + Number(r.hits ?? 0), 0);
      return { entries: rows.length, totalHits };
    } catch {
      return { entries: 0, totalHits: 0 };
    }
  }

  async listAllUserIds(): Promise<{ id: string; ui_language: string }[]> {
    try {
      const rows = await this.db.select<{ id: string; ui_language: string }>(
        'users',
        { select: 'id,ui_language', limit: '5000' }
      );
      return asRows(rows);
    } catch {
      return [];
    }
  }
}


/** نرمال‌سازی خروجی Supabase (که می‌تواند T، T[] یا null باشد) */
function asRows<T>(v: T[] | T | null | undefined): T[] {
  if (Array.isArray(v)) return v;
  return v ? [v] : [];
}

// ═════════════════════════════════════════════════════════════════════
// Mappers: rows → API DTOs
// ═════════════════════════════════════════════════════════════════════

/** نگاشت ردیف پلن به DTO با محاسبهٔ قیمت نهایی (تخفیف‌خورده) */
export function toPlanDto(r: PlanRow): Plan {
  const priceIrr = Number(r.price_irr);
  const discount = r.discount_percent ?? 0;
  return {
    id: r.id,
    planType: r.plan_type,
    titleFa: r.title_fa,
    titleEn: r.title_en,
    durationDays: r.duration_days,
    priceIrr,
    discountPercent: discount,
    finalPriceIrr: Math.round(priceIrr * (1 - discount / 100)),
    badge: r.badge,
    isActive: r.is_active,
  };
}

export function toUserProfile(
  user: UserRow,
  subscription: SubscriptionRow | null,
  opts: { isAdmin: boolean; adminRole?: string | null }
): UserProfile {
  const subInfo: SubscriptionInfo | null = subscription
    ? {
        planType: subscription.plan_type,
        status: subscription.status,
        startsAt: subscription.starts_at,
        expiresAt: subscription.expires_at,
        daysRemaining: daysRemaining(new Date(subscription.expires_at)),
        source: subscription.source,
      }
    : null;

  const access = evaluateAccess({
    hasActiveSubscription: Boolean(subscription),
    trialStartedAt: new Date(user.created_at),
  });

  return {
    id: user.id,
    email: user.email ?? null,
    authProvider: (user.auth_provider ?? 'GOOGLE') as UserProfile['authProvider'],
    firstName: user.first_name,
    lastName: user.last_name,
    username: user.username,
    photoUrl: user.photo_url,
    uiLanguage: (user.ui_language ?? 'fa') as UserProfile['uiLanguage'],
    languageSource: user.language_source as UserProfile['languageSource'],
    targetLanguage: user.target_language as UserProfile['targetLanguage'],
    // گویش و بودجهٔ روزانه — ممکن است ستون‌ها هنوز نباشند (اختیاری)
    dialect: (user as { dialect?: string | null }).dialect ?? null,
    dailyMinutes: (user as { daily_minutes?: number | null }).daily_minutes ?? null,
    skillLevel: user.skill_level as UserProfile['skillLevel'],
    learningGoal: user.learning_goal,
    onboardingDone: user.onboarding_done,
    streakCount: user.streak_count,
    longestStreak: user.longest_streak,
    starsBalance: user.stars_balance,
    isAdmin: opts.isAdmin,
    // نقش از env (SUPER_ADMIN) اولویت دارد؛ وگرنه نقش ذخیره‌شده در DB
    adminRole:
      opts.adminRole ?? (user as { admin_role?: string | null }).admin_role ?? null,
    createdAt: user.created_at,
    subscription: subInfo,
    hasAccess: access.hasAccess,
  };
}

export function toCycleDto(
  cycle: CycleRow,
  lessons: LessonRow[]
): Cycle {
  const completedDays = lessons.filter((l) => l.is_completed).map((l) => l.day_number);
  const titles: Record<number, string> = {};
  const objectives: Record<number, string> = {};
  const objectivesFa: Record<number, string> = {};
  for (const l of lessons) {
    titles[l.day_number] = l.title;
    const obj = l.objective ?? dayProfile(l.day_number).objective;
    if (obj) objectives[l.day_number] = obj;
    const objFa = l.objective_fa ?? dayProfile(l.day_number).objectiveFa;
    if (objFa) objectivesFa[l.day_number] = objFa;
  }

  const days = buildCycleDays({
    cycleStatus: cycle.status,
    completedDays,
    lessonTitles: titles,
    objectives,
    objectivesFa,
  });

  const currentDay = days.find((d) => d.isActive)?.dayNumber ?? null;

  return {
    id: cycle.id,
    cycleNumber: cycle.cycle_number,
    title: cycle.title,
    titleFa: cycle.title_fa,
    focusSummary: cycle.focus_summary,
    status: cycle.status,
    state: cycle.state ?? null,
    progress: {
      completedDays: completedDays.length,
      totalDays: CYCLE_LENGTH_DAYS,
      currentDay,
    },
    days,
    startedAt: cycle.started_at,
    completedAt: cycle.completed_at,
  };
}

export function toLessonDto(row: LessonRow): Lesson {
  // ⚠️ `_cv` نشانهٔ نسخهٔ محتواست (در DB می‌ماند تا محتوای قدیمی تشخیص داده
  // و بازتولید شود) ولی نباید به کلاینت برود.
  const part1 = { ...(row.part_1_data as Record<string, unknown>) };
  delete part1._cv;

  const part2 = { ...(row.part_2_data as Record<string, unknown>) };
  const story = part2.story as Lesson['part3'] | null | undefined;
  delete part2.story;
  return {
    id: row.id,
    cycleId: row.cycle_id,
    dayNumber: row.day_number,
    title: row.title,
    titleFa: row.title_fa,
    kind: row.kind,
    part1: part1 as unknown as Lesson['part1'],
    part2: part2 as unknown as Lesson['part2'],
    ...(story ? { part3: story } : {}),
    status: row.status as Lesson['status'],
    isCompleted: row.is_completed,
    durationSeconds: row.duration_seconds,
  };
}

// ═════════════════════════════════════════════════════════════════════
// Progress dashboard
// ═════════════════════════════════════════════════════════════════════

export function buildProgressDashboard(input: {
  telemetry: { event_type: string; is_correct: boolean | null; response_ms: number | null; pause_ms: number | null }[];
  lessonsCompleted: number;
  lexical: LexicalRow[];
  streakCount: number;
  weeklyMinutes: number[];
  /** مجموع دقایق یادگیری (از duration_seconds دروس تکمیل‌شده) */
  totalMinutes?: number;
}): ProgressDashboard {
  const answers = input.telemetry.filter((t) => t.event_type === 'ANSWER');
  const correct = answers.filter((a) => a.is_correct === true).length;
  const accuracyPct = answers.length
    ? Math.round((correct / answers.length) * 1000) / 10
    : 0;

  const pauses = input.telemetry
    .filter((t) => t.event_type === 'PAUSE' || t.event_type === 'ANSWER')
    .map((t) => t.pause_ms ?? 0);
  const totalPauseMs = pauses.reduce((a, b) => a + b, 0);

  const masteredWords = input.lexical.filter((l) => l.mastered).length;
  const learningWords = input.lexical.filter((l) => !l.mastered).length;

  return {
    accuracyPct,
    lessonsCompleted: input.lessonsCompleted,
    totalMinutes: input.totalMinutes ?? Math.round(totalPauseMs / 60_000),
    masteredWords,
    learningWords,
    streakCount: input.streakCount,
    qualitativeSkills: buildQualitativeSkills({
      lessonsCompleted: input.lessonsCompleted,
      masteredWords,
      accuracyPct,
    }),
    weeklyActivity: input.weeklyMinutes.map((minutes, i) => ({
      day: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'][i] ?? `d${i}`,
      minutes,
      completed: minutes > 0,
    })),
    skillBreakdown: buildSkillBreakdown(input.lexical, accuracyPct),
  };
}

/**
 * «الان می‌تونی در هتل صحبت کنی» — پیام‌های کیفی ملموس به‌جای امتیاز خشک.
 */
function buildQualitativeSkills(input: {
  lessonsCompleted: number;
  masteredWords: number;
  accuracyPct: number;
}): QualitativeSkill[] {
  const { lessonsCompleted, masteredWords, accuracyPct } = input;

  const defs: (QualitativeSkill & { condition: boolean })[] = [
    {
      key: 'greetings', icon: '👋',
      labelFa: 'سلام و احوال‌پرسی و معرفی خودت',
      labelEn: 'Greetings and introducing yourself',
      unlocked: lessonsCompleted >= 7, condition: lessonsCompleted >= 7,
    },
    {
      key: 'hotel', icon: '🏨',
      labelFa: 'رزرو هتل و صحبت در پذیرش',
      labelEn: 'Hotel booking and check-in',
      unlocked: lessonsCompleted >= 14, condition: lessonsCompleted >= 14,
    },
    {
      key: 'directions', icon: '🗺️',
      labelFa: 'پرسیدن آدرس و مسیر',
      labelEn: 'Asking for directions',
      unlocked: lessonsCompleted >= 21, condition: lessonsCompleted >= 21,
    },
    {
      key: 'negotiation', icon: '💼',
      labelFa: 'مذاکره و اعلام قیمت در جلسات کاری',
      labelEn: 'Negotiating and quoting in meetings',
      unlocked: lessonsCompleted >= 28 && accuracyPct >= 70,
      condition: lessonsCompleted >= 28 && accuracyPct >= 70,
    },
    {
      key: 'fluency', icon: '🚀',
      labelFa: 'مکالمه روان بدون مکث طولانی',
      labelEn: 'Fluent conversation without long pauses',
      unlocked: accuracyPct >= 85 && masteredWords >= 60,
      condition: accuracyPct >= 85 && masteredWords >= 60,
    },
  ];

  return defs.map(({ condition, ...skill }) => ({ ...skill, unlocked: condition }));
  }

function buildSkillBreakdown(lexical: LexicalRow[], accuracyPct: number): { area: string; score: number }[] {
  const byBox = [1, 2, 3, 4, 5].map(
    (box) => lexical.filter((l) => l.box === box).length
  );
  const total = lexical.length || 1;

  const vocabulary = lexical.length
    ? Math.round(((byBox[3]! + byBox[4]!) / total) * 100)
    : 0;

  return [
    { area: 'vocabulary', score: vocabulary },
    { area: 'accuracy', score: Math.round(accuracyPct) },
    { area: 'retention', score: Math.round((lexical.filter((l) => l.repetitions > 1).length / total) * 100) },
    { area: 'consistency', score: Math.min(100, Math.round((byBox[4]! / total) * 200)) },
  ];
}

// ── helpers ──────────────────────────────────────────────────────────

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

export { shouldGenerateNextCycle, lessonKindForDay };
