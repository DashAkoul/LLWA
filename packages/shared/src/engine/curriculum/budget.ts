/**
 * بودجهٔ مرور و سقف آیتم تازه — «هرگز زمان درس را بی‌صدا زیاد نکن».
 *
 * قاعده: بودجهٔ مرور سهمی از زمان درس است؛ صف مرور بزرگ‌تر ⇒ آیتم تازهٔ کمتر
 * (فشار عقب‌افتادگی)، نه درس طولانی‌تر. روز ۶ اول تسک انتقال، روز ۷ مرور سبک.
 */
import type { LessonRulesConfig } from './types.js';

/** ثانیهٔ تخمینی هر آیتم تازه (ورودی + تمرین هدایت‌شده) */
export const SECONDS_PER_NEW_ITEM = 60;

export interface DueItem {
  itemId: string;
  dueAt: Date;
  /** «الان» برای محاسبهٔ عقب‌افتادگی */
  now: Date;
  importance?: number;
  pastErrors?: number;
}

/**
 * نسبت عقب‌افتادگی: صفر تا وقتی سررسید نرسیده، و با تأخیر رشد می‌کند.
 * (معادل `DueItem.overdue_ratio` در موتور مبدأ)
 */
export function overdueRatio(item: DueItem): number {
  const latenessDays = (item.now.getTime() - item.dueAt.getTime()) / 86_400_000;
  const intervalDays = Math.max((item.dueAt.getTime() - item.now.getTime()) / 86_400_000, 0);
  return Math.max(latenessDays, 0) / Math.max(intervalDays, 1);
}

/** حداکثر تعداد مروری که در این درس جا می‌شود */
export function reviewBudget(input: {
  lessonMinutes: number;
  reviewShareMax: number;
  secondsPerReviewTrial: number;
}): number {
  const lessonSeconds = input.lessonMinutes * 60;
  return Math.floor((lessonSeconds * input.reviewShareMax) / input.secondsPerReviewTrial);
}

export interface ReviewSelection {
  selected: DueItem[];
  overflow: number;
}

/**
 * انتخاب مرورها به ترتیب اولویت: عقب‌افتادگی ← اهمیت ← خطاهای گذشته ← شناسه.
 * مرتب‌سازی با شناسه، خروجی را قطعی (قابل تست) می‌کند.
 */
export function selectReviews(due: readonly DueItem[], budget: number): ReviewSelection {
  const ordered = [...due].sort((a, b) => {
    const byOverdue = overdueRatio(b) - overdueRatio(a);
    if (byOverdue !== 0) return byOverdue;
    const byImportance = (b.importance ?? 0) - (a.importance ?? 0);
    if (byImportance !== 0) return byImportance;
    const byErrors = (b.pastErrors ?? 0) - (a.pastErrors ?? 0);
    if (byErrors !== 0) return byErrors;
    return a.itemId.localeCompare(b.itemId);
  });
  const limit = Math.max(0, budget);
  return {
    selected: ordered.slice(0, limit),
    overflow: Math.max(0, due.length - limit),
  };
}

/**
 * سقف آیتم تازه تحت فشار عقب‌افتادگی:
 * `baseNew - ceil(overflow / divisor)` با کفِ `minNewItems`.
 */
export function newItemCap(input: {
  baseNew: number;
  overflow: number;
  minNewItems: number;
  overduePressureDivisor: number;
}): number {
  const reduction = Math.ceil(input.overflow / Math.max(1, input.overduePressureDivisor));
  return Math.max(input.minNewItems, input.baseNew - reduction);
}

export interface LessonLoadInput {
  lessonMinutes: number;
  due: readonly DueItem[];
  rules: LessonRulesConfig;
}

export interface LessonLoad {
  reviewBudget: number;
  reviews: string[];
  overflow: number;
  newItemCap: number;
  /** بعد از بریدن به بودجهٔ زمانی */
  newItemCount: number;
  reviewSeconds: number;
  newItemSeconds: number;
  estSeconds: number;
  withinBudget: boolean;
}

/** تعداد آیتم تازه‌ای که با بودجهٔ زمانی جور در می‌آید (بدون دست‌زدن به مرور) */
export function trimNewItemsToBudget(
  newItemCount: number,
  estSeconds: number,
  maxSeconds: number
): number {
  let count = Math.max(0, newItemCount);
  let est = estSeconds;
  while (est > maxSeconds && count > 0) {
    count -= 1;
    est -= SECONDS_PER_NEW_ITEM;
  }
  return count;
}

/**
 * بار کامل یک درس: مرور + آیتم تازه، با تضمین اینکه تخمین زمان از بودجهٔ درس
 * بیشتر نشود. خروجی برای هر دو مسیر (تولید محتوا و بازبینی) قابل استفاده است.
 */
export function planLessonLoad(input: LessonLoadInput): LessonLoad {
  const budget = reviewBudget({
    lessonMinutes: input.lessonMinutes,
    reviewShareMax: input.rules.reviewShareMax,
    secondsPerReviewTrial: input.rules.secondsPerReviewTrial,
  });
  const { selected, overflow } = selectReviews(input.due, budget);

  const baseNew = input.rules.newItemsPerLesson[input.lessonMinutes] ?? 0;
  const cap = newItemCap({
    baseNew,
    overflow,
    minNewItems: input.rules.minNewItems,
    overduePressureDivisor: input.rules.overduePressureDivisor,
  });

  const reviewSeconds = selected.length * input.rules.secondsPerReviewTrial;
  const rawSeconds = reviewSeconds + cap * SECONDS_PER_NEW_ITEM;
  const newItemCount = trimNewItemsToBudget(cap, rawSeconds, input.lessonMinutes * 60);
  const newItemSeconds = newItemCount * SECONDS_PER_NEW_ITEM;
  const estSeconds = reviewSeconds + newItemSeconds;

  return {
    reviewBudget: budget,
    reviews: selected.map((item) => item.itemId),
    overflow,
    newItemCap: cap,
    newItemCount,
    reviewSeconds,
    newItemSeconds,
    estSeconds,
    withinBudget: estSeconds <= input.lessonMinutes * 60,
  };
}
