/**
 * مونتاژ قطعی درس از کتابخانهٔ محتوا (S4).
 *
 * ⚠️ قرارداد C10: باز کردن درس هیچ فراخوانی زندهٔ مدل ندارد. شکل پاسخ
 * API عوض نمیشود — فقط منبع محتوا عوض میشود، پس موبایل نیاز به انتشار
 * جدید ندارد. آیتمی که نسخهٔ `published` ندارد از اسکلت حذف میشود و به
 * صف محتوا سپرده میشود (در سطح آیتم، نه درس).
 */
import type { GeneratedLesson, PatternDrillItem } from '@llwa/shared';
import type { SkeletonDay } from './plan-graph';

type Payload = Record<string, unknown>;

export interface LibraryEntry {
  stableCode: string;
  payload: Payload;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** `en:run:1:1` → `run` */
export function termFromStableCode(code: string): string {
  const parts = code.split(':');
  return (parts[1] ?? parts[0] ?? code).trim();
}

function firstExample(payload: Payload): { text: string; gloss: string } {
  const examples = payload['examples'];
  if (!Array.isArray(examples)) return { text: '', gloss: '' };
  for (const raw of examples) {
    if (!raw || typeof raw !== 'object') continue;
    const ex = raw as Record<string, unknown>;
    const sentence = text(ex['text']);
    if (sentence) return { text: sentence, gloss: text(ex['gloss']) };
  }
  return { text: '', gloss: '' };
}

/**
 * تبدیل نسخهٔ کتابخانه به آیتم درس. تمام گزینهها از آیتمهای **همین درس**
 * ساخته میشوند — نه مدل، نه تصادف، نه فراخوانی اضافی.
 */
export function toDrillItem(entry: LibraryEntry, distractors: readonly string[]): PatternDrillItem | null {
  const term = termFromStableCode(entry.stableCode);
  const meaning = text(entry.payload['meaningFa']) || text(entry.payload['explanation']);
  const example = firstExample(entry.payload);
  if (!term || !meaning || !example.text) return null;

  const others = distractors.filter((m) => m && m !== meaning).slice(0, 2);
  const item: PatternDrillItem = {
    term,
    meaning,
    example: example.text,
    exampleTranslation: example.gloss || undefined,
    speakText: term,
  };
  // اسکیمای درس حداقل ۲ گزینه میخواهد — با ۲ آیتم هم میشود پرسید.
  if (others.length >= 1) {
    item.meaningOptions = { options: [meaning, ...others], correctIndex: 0 };
  }
  return item;
}

/**
 * مونتاژ یک روز. `null` یعنی محتوای کافی نیست — فراخواننده نباید درس ناقص
 * منتشر کند؛ آیتم ناقص حذف میشود و تنها اگر هیچ آیتمی نماند کل روز شکست میخورد.
 */
/**
 * ردیف‌های `getPublishedVariantsForItems` (`{itemId, version, payload}`) را به
 * نقشهٔ کد → payload تبدیل می‌کند.
 *
 * ⚠️ چرا لازم است: `assembleLessonFromLibrary` خودِ payload را می‌خواند
 * (`meaningFa`, `examples`). اگر ردیف کامل پاس داده شود، این کلیدها در
 * `row.payload` گم می‌شوند، هر آیتم بی‌معنی می‌ماند و مونتاژ همیشه `null`
 * برمی‌گرداند — مسیر قطعی بی‌صدا به AI برمی‌گشت.
 */
export function unwrapVariantPayloads(
  rows: Readonly<Record<string, { payload?: unknown }>>
): Record<string, Payload> {
  const out: Record<string, Payload> = {};
  for (const [code, row] of Object.entries(rows)) {
    const payload = row?.payload;
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      out[code] = payload as Payload;
    }
  }
  return out;
}

export function assembleLessonFromLibrary(
  day: SkeletonDay,
  variants: Readonly<Record<string, Payload>>,
  titleUi: string
): GeneratedLesson | null {
  const entries: LibraryEntry[] = [];
  for (const code of day.itemCodes) {
    const payload = variants[code];
    if (!payload) continue; // → صف محتوا در سطح آیتم
    entries.push({ stableCode: code, payload });
  }

  // آیتمهای مرور هم باید از کتابخانه بیایند، نه از مدل
  for (const code of day.reviewCodes) {
    const payload = variants[code];
    if (!payload || entries.some((e) => e.stableCode === code)) continue;
    entries.push({ stableCode: code, payload });
  }

  const meanings = entries.map((e) => text(e.payload['meaningFa']) || text(e.payload['explanation']));
  const items: PatternDrillItem[] = [];
  for (const [i, entry] of entries.entries()) {
    const drill = toDrillItem(entry, meanings.filter((_, idx) => idx !== i));
    if (drill) items.push(drill);
  }
  if (items.length === 0) return null;

  const questions = items.slice(0, 3).flatMap((item, index) => {
    if (!item.meaningOptions) return [];
    return [
      {
        id: `lib-${day.dayNumber}-${index}`,
        prompt: `What does "${item.term}" mean?`,
        options: item.meaningOptions.options,
        correctIndex: 0,
        explanation: item.meaning,
        linkedTerm: item.term,
      },
    ];
  });

  return {
    dayNumber: day.dayNumber,
    title: `Day ${day.dayNumber}`,
    titleUi,
    kind: day.kind,
    part1: { type: 'PATTERN_DRILL', items },
    part2: {
      type: 'REAL_APPLICATION',
      scenario:
        day.transferPrompt ??
        `Use the new language in a short, familiar situation: ${items.map((i) => i.term).join(', ')}.`,
      questions,
    },
  };
}
