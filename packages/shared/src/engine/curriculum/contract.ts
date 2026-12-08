/**
 * قرارداد سلسله‌مراتب برنامه — **غیرقابل مذاکره**.
 *
 * این فایل تنها مرجع ماشین‌خوان برای ساختار پنج‌سطحی است. سند انسانی:
 * `docs/CONTRACT.md`. اگر روزی لازم شد چیزی اینجا عوض شود، ترتیب کار در
 * همان سند §۰ آمده و بدون آن، تغییر انجام نمی‌شود.
 *
 * ⚠️ چرا کد و نه فقط سند؟ چون سند خوانده نمی‌شود ولی تست اجرا می‌شود.
 * `contract.test.ts` این ماژول را با قید واقعی `0019_curriculum.sql`
 * تطبیق می‌دهد؛ اگر کسی یکی را بدون دیگری عوض کند، تست می‌شکند.
 */

/** نسخهٔ قرارداد. با هر تغییر معنایی یک واحد بالا می‌رود. */
export const CONTRACT_VERSION = 1 as const;

/**
 * سطوحی که در جدول `plan_nodes` ذخیره می‌شوند.
 * باید **دقیقاً** با قید `plan_nodes_level_valid` در `0019` یکی باشد.
 */
export const PLAN_NODE_LEVELS = ['station', 'step', 'cycle'] as const;
export type PlanNodeLevel = (typeof PLAN_NODE_LEVELS)[number];

/**
 * نردبان کامل برنامه. `roadmap` جدول خودش را دارد (`roadmaps`)، پس در
 * `plan_nodes` نیست — ولی سطح برنامه است.
 */
export const PLAN_LEVELS = ['roadmap', 'station', 'step', 'cycle'] as const;
export type PlanLevel = (typeof PLAN_LEVELS)[number];

/**
 * درس روزانه **سطح برنامه نیست**.
 *
 * این مهم‌ترین بند این قرارداد است. درس محصول *مونتاژ* است، نه برنامه:
 * چرخهٔ حیاتش (`planned→generating→ready→in_progress→completed`) با
 * چرخهٔ حیات برنامه یکی نیست، و اگر داخل `plan_nodes` بیاید، هر مونتاژ
 * مجدد یک ردیف «برنامه» را تغییر می‌دهد و قفل‌بودن نقشه بی‌معنا می‌شود.
 *
 * تصمیم C3 در `docs/spec/KICKOFF_REPORT.md`.
 */
export const LESSON_LEVEL = 'lesson' as const;
export type LessonLevel = typeof LESSON_LEVEL;

export type CurriculumEntity = PlanLevel | LessonLevel;

/** والد هر سطح. `null` یعنی ریشه. */
export const LEVEL_PARENT: Record<PlanLevel, PlanLevel | null> = {
  roadmap: null,
  station: 'roadmap',
  step: 'station',
  cycle: 'step',
};

/** فرزند مجاز هر سطح. `null` یعنی برگ. */
export const LEVEL_CHILD: Record<PlanLevel, PlanLevel | null> = {
  roadmap: 'station',
  station: 'step',
  step: 'cycle',
  cycle: null,
};

/** عمق در نردبان — برای بررسی «پریدن از یک سطح ممنوع است». */
export const LEVEL_DEPTH: Record<CurriculumEntity, number> = {
  roadmap: 0,
  station: 1,
  step: 2,
  cycle: 3,
  lesson: 4,
};

/**
 * رویدادی که سطح را می‌سازد. تولید تنبل یعنی هیچ سطحی زودتر از این ساخته
 * نمی‌شود؛ اگر جایی کد این را نقض کند، آن یک نقص است نه یک انتخاب.
 */
export const CREATION_TRIGGER: Record<CurriculumEntity, CreationTrigger> = {
  roadmap: 'onboarding',
  station: 'onboarding',
  step: 'station_entry',
  cycle: 'step_entry',
  lesson: 'rolling_buffer',
};

export type CreationTrigger =
  | 'onboarding'
  | 'station_entry'
  | 'step_entry'
  | 'cycle_entry'
  | 'rolling_buffer';

/** توضیح فارسی هر رویداد — برای پیام خطا و مستندات. */
export const TRIGGER_FA: Record<CreationTrigger, string> = {
  onboarding: 'هنگام ثبت‌نام، یک‌بار',
  station_entry: 'هنگام ورود به ایستگاه',
  step_entry: 'هنگام ورود به گام',
  cycle_entry: 'هنگام ورود به چرخه',
  rolling_buffer: 'با بافر غلتان، ۲ درس جلوتر',
};

export function isPlanLevel(value: string): value is PlanLevel {
  return (PLAN_LEVELS as readonly string[]).includes(value);
}

export function isPlanNodeLevel(value: string): value is PlanNodeLevel {
  return (PLAN_NODE_LEVELS as readonly string[]).includes(value);
}

export function isCurriculumEntity(value: string): value is CurriculumEntity {
  return value === LESSON_LEVEL || isPlanLevel(value);
}

export function parentLevelOf(level: PlanLevel): PlanLevel | null {
  return LEVEL_PARENT[level];
}

export function childLevelOf(level: PlanLevel): PlanLevel | null {
  return LEVEL_CHILD[level];
}

/**
 * آیا `child` می‌تواند مستقیم زیر `parent` بنشیند؟
 *
 * سه شرط: هر دو موجودیت شناخته‌شده باشند، `child` دقیقاً یک سطح پایین‌تر
 * باشد (پریدن ممنوع)، و درس هیچ‌جا فرزند برنامه نباشد.
 */
export function canContain(parent: CurriculumEntity, child: CurriculumEntity): boolean {
  if (!isCurriculumEntity(parent) || !isCurriculumEntity(child)) return false;
  if (child === LESSON_LEVEL) return false;
  if (parent === LESSON_LEVEL) return false;
  return LEVEL_DEPTH[child] === LEVEL_DEPTH[parent] + 1;
}

export class ContractViolation extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContractViolation';
  }
}

/**
 * نگهبان نوشتن: هر جا گره‌ای در برنامه ذخیره می‌شود، قبل از insert صدا
 * زده می‌شود. خطا یعنی درخواست باید رد شود، نه اینکه لاگ شود.
 */
export function assertHierarchy(
  child: CurriculumEntity,
  parent: CurriculumEntity | null
): void {
  if (!isCurriculumEntity(child)) {
    throw new ContractViolation(`سطح ناشناخته: ${String(child)}`);
  }
  if (child === LESSON_LEVEL) {
    throw new ContractViolation(
      'درس روزانه یک plan_node نیست؛ فقط به cycle_id وصل می‌شود.'
    );
  }
  if (child === 'roadmap') {
    if (parent !== null) {
      throw new ContractViolation('نقشه ریشه است و والد ندارد.');
    }
    return;
  }
  if (parent === null) {
    throw new ContractViolation(`سطح ${child} بدون والد مجاز نیست.`);
  }
  if (!canContain(parent, child)) {
    throw new ContractViolation(
      `سطح ${child} نمی‌تواند فرزند ${parent} باشد؛ والد درست: ${
        LEVEL_PARENT[child] ?? '—'
      }.`
    );
  }
}

/**
 * آیا این سطح می‌تواند فعالیت/محتوا داشته باشد؟
 * فقط درس. هر محتوایی روی سطوح بالاتر، نقض «محتوا فقط در سطح درس» است.
 */
export function canHoldContent(level: CurriculumEntity): boolean {
  return level === LESSON_LEVEL;
}
