/**
 * بازبینی چرخهٔ بعد بر پایهٔ شواهد چرخهٔ قبل (منطق کار اپ — زمان‌بندی تنبل:
 * «ارزیابی روز ۶ → بازبینی درس‌های ۲+ چرخهٔ بعد»).
 *
 * چرا این ماژول؟
 * ─────────────
 * تا امروز این سیگنال فقط به پرامپت AI می‌رفت (`previousCycleSummary`). در
 * مسیر قطعی (کتابخانهٔ محتوا) هیچ مصرف‌کننده‌ای نداشت، یعنی درس‌های چرخهٔ بعد
 * دقیقاً همان چیزی می‌شد که «بدون ارزیابی» می‌شد.
 *
 * قاعده:
 *   - فقط **روزهای ۲..۵** (روزهای آموزشی) بازبینی می‌شوند؛ درس روز ۱ در
 *     onboarding سرو می‌شود و دست نمی‌خورد.
 *   - آیتم‌های اشتباه‌خوردهٔ چرخهٔ قبل به ابتدای `reviewCodes` همان روزها
 *     اضافه می‌شوند (سقف `maxPerDay` در هر روز، گردشی بین روزها).
 *   - هیچ آیتم تازه‌ای به `itemCodes` اضافه نمی‌شود — فقط مرور تقویت می‌شود
 *     (C12: بار درس از سقف بودجه رد نمی‌شود، فقط ترکیب مرور عوض می‌شود).
 *   - کاملاً قطعی: همان ورودی → همان خروجی، بدون Date و بدون تصادف (C13).
 */
import type { CycleSkeleton } from './plan-graph';

export interface WeakItemSignal {
  /** کد آیتم کتابخانه، مثل `en:run:1:1` */
  code: string;
  /** تعداد پاسخ‌های نادرست در چرخهٔ قبل */
  misses: number;
}

export interface RevisionTelemetryRow {
  event_type?: string | null;
  item_id?: string | null;
  is_correct?: boolean | null;
}

/** سقف آیتم‌های تقویتی در هر روز آموزشی (روز ۲..۵) */
export const REVISION_MAX_PER_DAY = 3;

/** سقف آیتم‌های ضعیف که در یک چرخه بازبینی می‌شوند */
export const REVISION_MAX_ITEMS = 8;

/**
 * واژهٔ ضعیف از `item_id` تلمتری.
 * `en:run:1:1` → `run`؛ اگر کد نبود (فقط واژه) خودش.
 */
export function termFromTelemetryItemId(itemId: string): string {
  const raw = itemId.trim();
  if (!raw) return '';
  const parts = raw.split(':');
  return (parts.length > 1 ? (parts[1] ?? raw) : raw).trim();
}

/**
 * از ردیف‌های تلمتری چرخهٔ قبل، واژه‌های اشتباه‌خورده را با شمار تکرار
 * برمی‌گرداند — مرتب بر اساس تعداد خطا (نزولی) و سپس واژه (صعودی).
 */
export function weakTermsFromAnswers(
  rows: readonly RevisionTelemetryRow[],
  limit: number = REVISION_MAX_ITEMS
): { term: string; misses: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.event_type !== 'ANSWER') continue;
    if (row.is_correct !== false) continue;
    const term = termFromTelemetryItemId(String(row.item_id ?? ''));
    if (!term) continue;
    counts.set(term, (counts.get(term) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([term, misses]) => ({ term, misses }))
    .sort((a, b) => b.misses - a.misses || a.term.localeCompare(b.term))
    .slice(0, Math.max(0, limit));
}

/**
 * بازبینی اسکلت: آیتم‌های ضعیف را به `reviewCodes` روزهای آموزشی ۲..۵
 * اضافه می‌کند. اگر کد ضعیف همان روز در `itemCodes` باشد اضافه نمی‌شود
 * (تکرار بی‌فایده). اسکلت جدید برمی‌گرداند؛ ورودی دست نمی‌خورد.
 */
export function reviseSkeletonForWeakItems(
  skeleton: CycleSkeleton,
  weak: readonly WeakItemSignal[],
  opts: { maxPerDay?: number } = {}
): CycleSkeleton {
  const maxPerDay = Math.max(0, opts.maxPerDay ?? REVISION_MAX_PER_DAY);
  if (weak.length === 0 || maxPerDay === 0) return skeleton;

  const ordered = [...weak]
    .filter((w) => Boolean(w.code))
    .sort((a, b) => b.misses - a.misses || a.code.localeCompare(b.code));
  if (ordered.length === 0) return skeleton;

  // روزهای هدف: آموزشی و شماره ≥ ۲ (روز ۱ در onboarding سرو شده)
  const targets = skeleton.days
    .filter((d) => d.kind === 'TEACHING' && d.dayNumber >= 2)
    .map((d) => d.dayNumber);
  if (targets.length === 0) return skeleton;

  const addedByDay = new Map<number, string[]>();
  let cursor = 0;

  for (const item of ordered) {
    // گردشی بین روزها؛ آیتمی که جایی جا نشد در روز بعدی امتحان می‌شود
    let placed = false;
    for (let step = 0; step < targets.length && !placed; step += 1) {
      const dayNumber = targets[(cursor + step) % targets.length]!;
      const day = skeleton.days.find((d) => d.dayNumber === dayNumber)!;
      const added = addedByDay.get(dayNumber) ?? [];
      if (added.length >= maxPerDay) continue;
      if (added.includes(item.code)) {
        placed = true;
        break;
      }
      if (day.itemCodes.includes(item.code) || day.reviewCodes.includes(item.code)) {
        placed = true;
        break;
      }
      added.push(item.code);
      addedByDay.set(dayNumber, added);
      cursor = (cursor + step + 1) % targets.length;
      placed = true;
    }
  }

  if (addedByDay.size === 0) return skeleton;

  return {
    ...skeleton,
    days: skeleton.days.map((day) => {
      const added = addedByDay.get(day.dayNumber);
      if (!added || added.length === 0) return day;
      return { ...day, reviewCodes: [...added, ...day.reviewCodes] };
    }),
  };
}
