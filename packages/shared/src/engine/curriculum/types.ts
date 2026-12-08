/**
 * موتور برنامهٔ درسی (پورت‌شده از پروژهٔ ai-lang-app).
 *
 * چرا این لایه اضافه شد: LLWA تا امروز «نقشه + اهداف» دارد، ولی هیچ گره‌ای
 * معیار خروجِ ماشین‌خوانِ ساختاریافته ندارد و هیچ اعتبارسنجی‌ای بررسی نمی‌کند
 * که فرزندانِ یک گره، معیارهای والد را می‌پوشانند یا نه. نتیجه: تولیدکنندهٔ
 * محتوا می‌توانست برنامه‌ای بسازد که «درست به نظر می‌رسد» ولی قابل دفاع نیست.
 *
 * این ماژول کاملاً قطعی و بدون I/O است (نه DB، نه HTTP، نه مدل) و همین
 * قرارداد را به لایهٔ برنامه‌ریزی می‌دهد:
 *   ۱. هر گره از لحظهٔ ساخت، `exitCriteria` ماشین‌خوان دارد.
 *   ۲. اتحاد معیارهای فرزندان باید معیار والد را بپوشاند (coverage).
 *   ۳. تغییر نقشهٔ قفل‌شده فقط با amendment ثبت‌شده.
 *   ۴. شکست مکرر ⇒ تمدید زمان (remediation)، هرگز پایین آوردن هدف.
 *
 * Import: `@llwa/shared/curriculum`
 */

// ─────────────────────────────────────────────────────────────────────
// سطوح و وضعیت‌ها
// ─────────────────────────────────────────────────────────────────────

/** سلسله‌مراتب برنامه: نقشه → ایستگاه → گام → چرخه */
export type CurriculumLevel = 'roadmap' | 'station' | 'step' | 'cycle';

export type PlanNodeStatus = 'planned' | 'active' | 'completed' | 'remediation' | 'skipped';

/** وضعیت اجرای یک چرخه (۷ روز) — مستقل از `CycleStatus` چرخهٔ LLWA */
export type CycleState = 'planned' | 'active' | 'transfer' | 'evaluated' | 'closing' | 'closed';

export type RoadmapStatus = 'draft' | 'locked' | 'superseded';

export type AmendmentType =
  | 'test_out'
  | 'remediation'
  | 'prereq_insert'
  | 'goal_change'
  | 'calibration';

export type TransferTaskType = 'scenario' | 'video_clip' | 'text';

// ─────────────────────────────────────────────────────────────────────
// معیار خروج (invariant 3)
// ─────────────────────────────────────────────────────────────────────

export interface TransferTask {
  type: TransferTaskType;
  rubricId: string;
  /** آستانهٔ قبولی، ۰..۱ */
  passScore: number;
}

/**
 * معیار مبتنی بر مجموعهٔ آیتم — دقیق و قابل پوشش‌سنجی.
 * `items` شناسهٔ آیتم‌های کتابخانه است (نه متن آزاد).
 */
export interface ItemExitCriteria {
  kind: 'items';
  items: string[];
  /** سهم آیتم‌هایی که باید تثبیت شده باشند، ۰..۱ */
  masteryThreshold: number;
  evaluator: 'rule' | 'rubric';
  transferTask?: TransferTask | null;
}

/**
 * معیار مبتنی بر سنجه‌های تجمیعی — همان `StageCriteria` فعلی LLWA.
 * برای مرحله‌های نقشه استفاده می‌شود که هنوز به آیتم مشخصی بسته نشده‌اند.
 */
export interface MetricExitCriteria {
  kind: 'metrics';
  /** حداقل دقت پاسخ‌ها، درصد ۰..۱۰۰ */
  minAccuracy: number;
  /** حداقل تعداد واژهٔ تثبیت‌شده */
  minMasteredTerms: number;
  /** حداکثر واژهٔ ضعیف مجاز */
  maxWeakTerms: number;
}

export type ExitCriteria = ItemExitCriteria | MetricExitCriteria;

/** بازهٔ برآورد تعداد درس (هیچ‌وقت یک عدد قطعی، همیشه بازه) */
export interface LessonRange {
  min: number;
  max: number;
}

export interface NodeSpec {
  id: string;
  level: CurriculumLevel;
  criteria: ExitCriteria;
  estLessons: LessonRange;
  /** شناسهٔ خواهر/برادرهای قبلی که باید قبل از این گره تمام شوند */
  prerequisites?: string[];
}

// ─────────────────────────────────────────────────────────────────────
// وضعیت آیتم زبان‌آموز (خروجی موتور مرور)
// ─────────────────────────────────────────────────────────────────────

/**
 * نمای فقط‌خواندنی از وضعیت یک آیتم برای سنجش تثبیت.
 * تاریخ‌ها به شکل `YYYY-MM-DD` نگه داشته می‌شوند تا «تعداد روزهای متمایز»
 * به منطقهٔ زمانی و نوع Date وابسته نباشد.
 */
export interface ItemStateView {
  itemId: string;
  box: number;
  /** تعداد موفقیت‌های تولیدی (production) — نه تشخیصی */
  productionSuccesses: number;
  /** روزهایی که موفقیت تولیدی ثبت شده (حداقل یکی) */
  successDays: readonly string[];
  errorTags?: readonly string[];
}

// ─────────────────────────────────────────────────────────────────────
// پیکربندی موتور (مقادیر پیش‌فرض = config/parameters.yaml پروژهٔ مبدأ)
// ─────────────────────────────────────────────────────────────────────

export interface ItemMasteryConfig {
  minProductionSuccesses: number;
  minDistinctCalendarDays: number;
  minBox: number;
}

export interface MasteryConfig {
  item: ItemMasteryConfig;
  /** سهم آیتم‌های تثبیت‌شده برای عبور از گره، ۰..۱ */
  nodeExitThreshold: number;
  /** آستانهٔ قبولی تسک انتقال (روز ۶)، ۰..۱ */
  transferTaskPassScore: number;
}

export interface CycleRulesConfig {
  teachingDays: number;
  transferDay: number;
  lightDay: number;
  /** بعد از چند remediation پشت‌سرهم، تشخیص (diagnostics) اجرا شود */
  remediationDiagnosticAfter: number;
  /** اگر تعداد چرخه‌ها از این ضریب بیشتر شد، به ادمین هشدار بده */
  overrunAlertFactor: number;
  /** سقف برآورد = ceil(حداقل × این ضریب) */
  remediationEstimateFactor: number;
}

export interface LessonRulesConfig {
  allowedMinutes: readonly number[];
  newItemsPerLesson: Readonly<Record<number, number>>;
  /** سهم حداکثری زمان درس برای مرور، ۰..۱ */
  reviewShareMax: number;
  secondsPerReviewTrial: number;
  minNewItems: number;
  /** هر چند مرور اضافه، یک آیتم تازه کم می‌کند */
  overduePressureDivisor: number;
}

export const DEFAULT_MASTERY: MasteryConfig = {
  item: { minProductionSuccesses: 2, minDistinctCalendarDays: 2, minBox: 3 },
  nodeExitThreshold: 0.85,
  transferTaskPassScore: 0.7,
};

export const DEFAULT_CYCLE_RULES: CycleRulesConfig = {
  teachingDays: 5,
  transferDay: 6,
  lightDay: 7,
  remediationDiagnosticAfter: 2,
  overrunAlertFactor: 2,
  remediationEstimateFactor: 1.5,
};

export const DEFAULT_LESSON_RULES: LessonRulesConfig = {
  allowedMinutes: [15, 30],
  newItemsPerLesson: { 15: 5, 30: 9 },
  reviewShareMax: 0.4,
  secondsPerReviewTrial: 12,
  minNewItems: 1,
  overduePressureDivisor: 4,
};

// ─────────────────────────────────────────────────────────────────────
// خطاها/گزارش اعتبارسنجی
// ─────────────────────────────────────────────────────────────────────

export type CoverageCode =
  | 'MISSING_COVERAGE'
  | 'NOT_EVALUABLE'
  | 'UNKNOWN_ITEM'
  | 'PREREQ_ORDER'
  | 'SIZE_CAP'
  | 'TIME_BUDGET';

export type IssueCode =
  | CoverageCode
  | 'DUPLICATE_ID'
  | 'BAD_ORDER'
  | 'BAD_CRITERIA'
  | 'MISSING_PREREQ'
  | 'MISSING_STAGE'
  | 'CONTENT_INVALID';

export interface CurriculumIssue {
  code: IssueCode;
  detail: string;
}
