/**
 * لایهٔ typed روی دروازهٔ API.
 *
 * شکل پاسخ‌ها از `@llwa/shared` گرفته می‌شود (فقط type — در زمان اجرا
 * هیچ کدی از آن پکیج بارگذاری نمی‌شود، پس Metro نیازی به resolve کردنش
 * ندارد).
 */

import type {
  Cycle,
  Lesson,
  PlanType,
  SubscriptionInfo,
  UserProfile,
} from '@llwa/shared';
import { callApi, callApiWithQuery } from './client';

export * from './client';

// ─────────────────────────────────────────────────────────────────────
// اشکال پاسخ که فقط در اپ استفاده می‌شوند
// ─────────────────────────────────────────────────────────────────────

export interface HomeMap {
  version: number;
  outcome: string;
  currentStage: string;
  objective: string;
  stageIndex: number;
  totalStages: number;
  criteria: string[];
  calibrated: boolean;
}

export interface CoinDiscount {
  enabled?: boolean;
  percent?: number;
  coinsUsed?: number;
  rate?: number;
}

// ─────────────────────────────────────────────────────────────────────
// نقشهٔ مسیر — پنج سطح: نقشه → ایستگاه → گام → چرخه → درس
// ─────────────────────────────────────────────────────────────────────

export type PlanNodeStatus =
  | 'planned'
  | 'active'
  | 'completed'
  | 'remediation'
  | 'skipped';

export interface RoadmapCycle {
  ordinal: number;
  title: string;
  focus: string;
  status: PlanNodeStatus;
  isCurrent: boolean;
}

export interface RoadmapStep {
  id: string | null;
  ordinal: number;
  title: string;
  competency: string;
  status: PlanNodeStatus;
  totalCycles: number;
  completedCycles: number;
  isCurrent: boolean;
  cycles: RoadmapCycle[];
}

export interface RoadmapStation {
  id: string | null;
  ordinal: number;
  title: string;
  canDo: string;
  status: PlanNodeStatus;
  totalSteps: number;
  completedSteps: number;
  isCurrent: boolean;
  steps: RoadmapStep[];
}

export interface RoadmapPosition {
  stationOrdinal: number;
  stationTitle: string;
  stepOrdinal: number;
  stepTitle: string;
  competency: string;
  cycleOrdinal: number;
  cycleTitle: string;
  cycleFocus: string;
  dayNumber: number | null;
}

export interface RoadmapDto {
  status: 'draft' | 'locked' | 'superseded';
  locked: boolean;
  outcome: string;
  canDo: string[];
  itemSet: string[];
  taskBattery: { type: string; rubricId: string; passScore: number }[];
  estimate: { cyclesMin: number; cyclesMax: number; assumptions: string[] };
  progressPct: number;
  totalCycles: number;
  completedCycles: number;
  stations: RoadmapStation[];
  current: RoadmapPosition | null;
}

export interface HomeResponse {
  user: UserProfile;
  map?: HomeMap;
  /** نقشهٔ اجرایی پنج‌سطحی — ممکن است برای کاربران قدیمی خالی باشد */
  roadmap?: RoadmapDto | null;
  cycle: Cycle | null;
  lesson: Lesson | null;
  partsDone: number;
  coinDiscount: CoinDiscount | null;
  generating: boolean;
  generationStatus: string | null;
  generationError?: string | null;
  nextUnlockAt?: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface PlanDto {
  id: string;
  planType: PlanType;
  titleFa: string;
  titleEn: string;
  durationDays: number;
  priceIrr: number;
  discountPercent: number;
  isActive: boolean;
  badge?: string | null;
  /** قیمت نهایی پس از تخفیف سکه */
  finalPriceIrr?: number;
  coinDiscountPercent?: number;
}

export interface DueReviewItem {
  term: string;
  meaning: string;
  example: string;
  exampleTranslation?: string;
  pronunciation?: string;
  box: number;
}

export interface DelayedCheckItem {
  term: string;
  options: string[];
  correctIndex: number;
  fromDay: number;
}

export interface CalibrationItem {
  kind: 'MEANING' | 'LISTENING';
  term: string;
  options: string[];
  correctIndex: number;
}

export interface RoleplayScenario {
  scenario: string;
  aiRole: string;
  userRole: string;
  opening: string;
  goal: string;
}

export interface RoleplayResult {
  verdict: 'PASS' | 'PARTIAL' | 'FAIL';
  score: number;
  strengths: string[];
  corrections: { original: string; fixed: string; note?: string }[];
  summary: string;
}

/**
 * ⚠️ قرارداد واقعی سرور: `{ dashboard: ProgressDashboard }`.
 *
 * پیش از این کلاینت `metrics`/`words`/`streak` را می‌خواند — یعنی هیچ‌کدام
 * وجود نداشتند و رادار مهارت‌ها همیشه صفر می‌شد (باگ «مهارت‌های ۴ گانه
 * خرابه»). منبع حقیقت، `buildProgressDashboard` در repository است.
 */
export interface ProgressWordEntry {
  term: string;
  meaning: string;
  box: number;
  lapses?: number;
  nextReviewAt?: string | null;
}

export interface ProgressDashboard {
  accuracyPct: number;
  lessonsCompleted: number;
  totalMinutes: number;
  masteredWords: number;
  learningWords: number;
  streakCount: number;
  qualitativeSkills: {
    key: string;
    icon: string;
    labelFa: string;
    labelEn: string;
    unlocked: boolean;
  }[];
  weeklyActivity: { day: string; minutes: number; completed: boolean }[];
  /** چهار محور رادار — همیشه ۴ عضو: vocabulary / accuracy / retention / consistency */
  skillBreakdown: { area: string; score: number }[];
  wordLists?: { mastered: ProgressWordEntry[]; learning: ProgressWordEntry[] };
  skillProgress?: { key: string; current: number; target: number }[];
  errorProfile?: { type: string; count: number }[];
  delayedRecallPct?: number | null;
  helpRatePct?: number | null;
  transferPct?: number | null;
  /** تسلط تفکیک‌شده — کلیدها با حروف بزرگ‌اند (VOCABULARY، RETENTION، …) */
  skillMastery?: { skill: string; pct: number; total: number }[];
}

export interface ProgressResponse {
  dashboard: ProgressDashboard;
}

export interface SupportTicket {
  id: string;
  subject: string;
  category: string;
  status: string;
  createdAt: string;
  lastMessageAt?: string | null;
  unread?: number;
}

export interface SupportMessage {
  id: string;
  fromAdmin: boolean;
  body: string;
  createdAt: string;
}

// ─────────────────────────────────────────────────────────────────────
// اکشن‌ها
// ─────────────────────────────────────────────────────────────────────

export const api = {
  // ── ورود ────────────────────────────────────────────────────────
  authGoogle: (idToken: string) =>
    callApi<AuthResponse>('auth-google', {
      method: 'POST',
      body: { idToken },
      anonymous: true,
    }),

  /**
   * ورود آزمایشی MVP — بدون Google.
   * ⚠️ فقط وقتی سرور `DEMO_MODE=true` داشته باشد پاسخ می‌دهد.
   */
  authDemo: (deviceId?: string) =>
    callApi<AuthResponse>('auth-demo', {
      method: 'POST',
      body: deviceId ? { deviceId } : {},
      anonymous: true,
    }),

  /** ثبت‌نام با ایمیل و رمز عبور */
  authEmailRegister: (email: string, password: string, uiLanguage?: string) =>
    callApi<AuthResponse>('auth-email-register', {
      method: 'POST',
      body: uiLanguage ? { email, password, uiLanguage } : { email, password },
      anonymous: true,
    }),

  /** ورود با ایمیل و رمز عبور */
  authEmailLogin: (email: string, password: string) =>
    callApi<AuthResponse>('auth-email-login', {
      method: 'POST',
      body: { email, password },
      anonymous: true,
    }),

  me: () => callApi<{ user: UserProfile }>('me'),

  health: () => callApi<Record<string, unknown>>('health', { anonymous: true }),

  /**
   * روش‌های ورودِ فعال — از پنل ادمین.
   *
   * اپ فقط دکمه‌های همین فهرست را می‌سازد. روش خاموش‌شده اصلاً نمی‌آید، پس
   * نیازی به فیلتر سمت کلاینت نیست. برای گوگل، `settings.webClientId` و
   * `settings.iosClientId` هم برمی‌گردد تا بدون بیلد مجدد پیکربندی شود.
   */
  authConfig: () =>
    callApi<{
      methods: { key: string; label: string; settings?: Record<string, string> }[];
      demoMode: boolean;
    }>('auth-config', {
      anonymous: true,
    }),

  plans: () =>
    callApi<{
      plans: PlanDto[];
      paymentMethods: {
        bazaar: boolean;
        myket: boolean;
        zarinpal: boolean;
        adminReceipt: boolean;
        telegramStars: boolean;
      };
    }>('plans', { anonymous: true }),

  // ── مسیر یادگیری ────────────────────────────────────────────────
  home: () => callApi<HomeResponse>('home'),
  /** ویرایش نقشهٔ درسی (C6): draft مستقیم، locked با amendment */
  editRoadmap: (body: {
    op: 'set-start-station' | 'drop-station' | 'test-out' | 'reestimate' | 'prereq-insert';
    stationId?: string;
    nodeId?: string;
    beforeStepId?: string;
    cyclesMin?: number;
    cyclesMax?: number;
    reason?: string;
  }) => callApi<{ roadmap: RoadmapDto | null }>('roadmap-edit', { method: 'POST', body }),

  progress: () => callApi<ProgressResponse>('progress'),

  retryCycle: () =>
    callApi<{ ok: boolean; via: string; alreadyGenerating?: boolean }>('retry-cycle', {
      method: 'POST',
    }),

  genStatus: () =>
    callApi<{ generating: boolean; ready: boolean; dayNumber: number | null }>(
      'gen-status'
    ),

  completeLesson: (body: {
    lessonId: string;
    durationSeconds: number;
    answers: {
      term: string;
      isCorrect: boolean;
      responseMs: number;
      skill?: string;
      errorType?: string;
      objectiveId?: string;
      stage?: string;
    }[];
  }) => callApi<unknown>('complete-lesson', { method: 'POST', body }),

  telemetry: (body: {
    lessonId?: string;
    events: {
      term: string;
      isCorrect: boolean;
      responseMs?: number;
      skill?: string;
      errorType?: string;
      objectiveId?: string;
      stage?: string;
    }[];
  }) => callApi<{ accepted: number }>('telemetry', { method: 'POST', body }),

  markPart: (body: { lessonId: string; part: 1 | 2 | 3 }) =>
    callApi<{ partsDone: number }>('mark-part', { method: 'POST', body }),

  // ── مرور ────────────────────────────────────────────────────────
  dueReviews: () =>
    callApi<{ items: DueReviewItem[]; count: number; totalDue: number }>('due-reviews'),

  submitReview: (body: {
    answers: { term: string; isCorrect: boolean; responseMs: number }[];
  }) => callApi<{ ok: boolean; updated: number }>('review-submit', { method: 'POST', body }),

  delayedCheck: () =>
    callApi<{ items: DelayedCheckItem[]; fromLessonId?: string }>('delayed-check'),

  delayedSubmit: (body: {
    answers: { term: string; isCorrect: boolean }[];
    lessonId?: string;
  }) => callApi<{ recorded: number }>('delayed-submit', { method: 'POST', body }),

  // ── کالیبراسیون ─────────────────────────────────────────────────
  calibrationTest: (stage?: 'hard') =>
    callApi<{
      alreadyCalibrated: boolean;
      items?: CalibrationItem[];
      calibration?: { estimated: string; scorePct: number } | null;
    }>('calibration-test', { method: 'POST', body: stage ? { stage } : {} }),

  calibrationSubmit: (body: {
    answers: { term: string; isCorrect: boolean; responseMs: number }[];
    hard?: boolean;
  }) =>
    callApi<{
      estimated: string;
      scorePct: number;
      mismatch: boolean;
      stage: string;
    }>('calibration-submit', { method: 'POST', body }),

  // ── نقش‌آفرینی ──────────────────────────────────────────────────
  roleplayStart: () =>
    callApi<RoleplayScenario>('roleplay-start', { method: 'POST', body: {} }),

  roleplayTurn: (body: {
    scenario: string;
    goal: string;
    aiRole: string;
    userRole: string;
    transcript: { role: 'ai' | 'user'; text: string }[];
  }) => callApi<{ reply: string }>('roleplay-turn', { method: 'POST', body }),

  roleplayFinish: (body: {
    scenario: string;
    goal: string;
    aiRole: string;
    userRole: string;
    transcript: { role: 'ai' | 'user'; text: string }[];
  }) => callApi<RoleplayResult>('roleplay-finish', { method: 'POST', body }),

  // ── پروفایل ─────────────────────────────────────────────────────
  onboarding: (body: {
    uiLanguage: string;
    targetLanguage: string;
    skillLevel: string;
    learningGoal: string;
    dailyMinutes: number;
    dialect?: string | null;
    /** بازهٔ سنی — TEEN / YOUNG / ADULT */
    ageGroup?: string | null;
    timezone?: string;
  /**
   * ⚠️ قرارداد واقعی سرور `{ onboardingComplete, ... }` است و `user` ندارد.
   * پیش از این `{ user: UserProfile }` میخواندیم و صفحهٔ آنبوردینگ همان
   * `res.user` را به AuthProvider میداد — نتیجه: خطای
   * `Cannot read property 'onboardingDone' of undefined`.
   */
  }) =>
    callApi<{
      onboardingComplete: boolean;
      firstCycleId?: string;
      generating: boolean;
      generationVia?: 'queue' | 'workflow' | 'inline';
    }>('onboarding', {
      method: 'POST',
      body,
      // ساخت اولین چرخه گاهی از ۳۰ ثانیه پیشی میگیرد
      timeoutMs: 90_000,
    }),

  updateProfile: (body: Record<string, unknown>) =>
    callApi<{ user: UserProfile }>('update-profile', { method: 'POST', body }),

  deleteAccount: () =>
    callApi<{ deleted: boolean }>('delete-account', { method: 'POST', body: {} }),

  // ── فروشگاه ─────────────────────────────────────────────────────
  previewDiscount: (planId: string) =>
    callApiWithQuery<{
      planId: string;
      originalPriceIrr: number;
      finalPriceIrr: number;
      coinDiscountPercent: number;
      coinsUsed: number;
      coinsBalance: number;
    }>('preview-discount', { planId }),

  confirmStorePurchase: (body: {
    provider: 'bazaar' | 'myket';
    sku: string;
    purchaseToken: string;
    orderId?: string;
  }) =>
    callApi<{
      granted?: boolean;
      alreadyGranted?: boolean;
      subscriptionId?: string;
    }>('confirm-store-purchase', { method: 'POST', body }),

  // ── پشتیبانی ────────────────────────────────────────────────────
  supportCreate: (body: { subject: string; body: string; category: string }) =>
    callApi<{ ticket: SupportTicket }>('support-create', { method: 'POST', body }),

  supportList: () => callApi<{ tickets: SupportTicket[] }>('support-list'),

  supportThread: (ticketId: string) =>
    callApi<{ ticket: SupportTicket; messages: SupportMessage[] }>(
      'support-thread',
      { query: { ticketId } }
    ),

  supportReply: (ticketId: string, body: string) =>
    callApi<{ ok: boolean }>('support-reply', {
      method: 'POST',
      body: { ticketId, body },
    }),

  supportClose: (ticketId: string) =>
    callApi<{ ok: boolean }>('support-close', {
      method: 'POST',
      body: { ticketId },
    }),

  // ── پیام‌های ادمین ──────────────────────────────────────────────
  messagesList: () =>
    callApi<{
      messages: { id: string; title: string; body: string; createdAt: string; read: boolean }[];
    }>('messages-list'),

  messagesRead: (ids?: string[]) =>
    callApi<{ ok: boolean }>('messages-read', { method: 'POST', body: { ids } }),
};

export type { Cycle, Lesson, UserProfile, SubscriptionInfo, PlanType };
