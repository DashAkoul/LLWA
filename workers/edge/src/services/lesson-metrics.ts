import { DEFAULT_LESSON_RULES, SECONDS_PER_NEW_ITEM } from '@llwa/shared/curriculum';

/**
 * سنجه‌های قطعی درس روزانه — خالص و بدون I/O.
 *
 * خروجی ذخیره‌شدهٔ سطح درس (منطق کار اپ، بند ۵): `activities[]`، `est_seconds`،
 * `content_version_refs[]`. فعالیت‌ها همان `part1.items` و `part2.questions`
 * هستند؛ اینجا فقط تخمین زمان و ارجاع نسخهٔ محتوا ساخته می‌شود.
 *
 * ⚠️ عدد جادویی نداریم (C13): ثانیهٔ هر آیتم تازه و هر پرسش از ثابت‌های
 * موتور (`budget.ts`) می‌آید.
 */

interface PartLike {
  items?: unknown[];
  questions?: unknown[];
}

export function estimateLessonSeconds(part1: unknown, part2: unknown): number {
  const p1 = (part1 ?? {}) as PartLike;
  const p2 = (part2 ?? {}) as PartLike;
  const items = Array.isArray(p1.items) ? p1.items.length : 0;
  const questions = Array.isArray(p2.questions) ? p2.questions.length : 0;
  const perQuestion = DEFAULT_LESSON_RULES.secondsPerReviewTrial;
  return Math.max(0, items * SECONDS_PER_NEW_ITEM + questions * perQuestion);
}

/** شناسهٔ آیتم‌های درس (term) — مبنای `content_version_refs` */
export function lessonItemCodes(part1: unknown): string[] {
  const p1 = (part1 ?? {}) as { items?: { term?: unknown }[] };
  if (!Array.isArray(p1.items)) return [];
  const codes: string[] = [];
  for (const it of p1.items) {
    const term = typeof it?.term === 'string' ? it.term.trim() : '';
    if (term && !codes.includes(term)) codes.push(term);
  }
  return codes;
}

export interface ContentVersionRefs {
  contentVersion: number | null;
  itemCodes: string[];
}

export function buildContentVersionRefs(
  part1: unknown,
  contentVersion: number | null | undefined
): ContentVersionRefs {
  return {
    contentVersion: typeof contentVersion === 'number' ? contentVersion : null,
    itemCodes: lessonItemCodes(part1).slice(0, 50),
  };
}
