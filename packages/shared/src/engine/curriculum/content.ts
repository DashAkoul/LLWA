/**
 * محتوای کتابخانه: ماشین حالت نسخه‌ها + اعتبارسنجی + حذف تکراری.
 *
 * چرا این فایل لازم است: محتوا از «تولید مدل» جدا می‌شود. هر نسخهٔ محتوا یک
 * چرخهٔ عمر دارد و فقط نسخهٔ `published` به درس می‌رسد. محتوای منتشرشده
 * تغییرناپذیر است؛ هر اصلاح یک **نسخهٔ جدید** می‌سازد (نه ویرایش در جا).
 *
 * همه‌چیز قطعی و بدون I/O است. اثر انگشت متن عمداً غیررمزنگاری است (FNV-1a)
 * چون فقط برای تشخیص تکرار استفاده می‌شود، نه برای امنیت.
 */
import { TransitionError } from './state-machines.js';
import type { CurriculumIssue } from './types.js';

// ─────────────────────────────────────────────────────────────────────
// ۱. چرخهٔ عمر نسخهٔ محتوا
// ─────────────────────────────────────────────────────────────────────

export type ItemContentStatus =
  | 'draft'
  | 'validating'
  | 'approved'
  | 'published'
  | 'deprecated'
  | 'blocked';

/**
 * draft → validating → approved → published → deprecated | blocked
 * (approved می‌تواند مستقیم blocked شود؛ published هرگز به approved برنمی‌گردد.)
 */
export const ITEM_CONTENT_TRANSITIONS: Readonly<
  Record<ItemContentStatus, readonly ItemContentStatus[]>
> = {
  draft: ['validating'],
  validating: ['approved', 'blocked'],
  approved: ['published', 'blocked'],
  published: ['deprecated', 'blocked'],
  deprecated: [],
  blocked: [],
};

export function transitionItemContent(
  from: ItemContentStatus,
  to: ItemContentStatus
): ItemContentStatus {
  if (!ITEM_CONTENT_TRANSITIONS[from].includes(to)) {
    throw new TransitionError(`invalid item_content transition ${from} -> ${to}`);
  }
  return to;
}

/** آیا این نسخه می‌تواند در یک درس استفاده شود؟ */
export function isServable(status: ItemContentStatus): boolean {
  return status === 'published';
}

// ─────────────────────────────────────────────────────────────────────
// ۲. شکل محتوای یک آیتم
// ─────────────────────────────────────────────────────────────────────

export interface ItemContentExample {
  text: string;
  gloss?: string;
  context?: string;
}

export interface ItemContentExercise {
  mode: string;
  prompt: string;
  answerKey: string[];
  feedbackCorrect?: string;
  feedbackWrong?: string;
}

export interface ItemContentDraft {
  explanation: string;
  examples: ItemContentExample[];
  exercises: ItemContentExercise[];
}

/** حداقل/حداکثر نسخهٔ بافت لازم برای یک آیتم (PRD §8.1) */
export const MIN_CONTEXT_VARIANTS = 5;
export const MAX_CONTEXT_VARIANTS = 8;

// ─────────────────────────────────────────────────────────────────────
// ۳. نرمال‌سازی و اثر انگشت (تشخیص تکرار)
// ─────────────────────────────────────────────────────────────────────

/** کوچک‌کردن، حذف نقطه‌گذاری، جمع‌کردن فاصله‌ها — برای مقایسه، نه نمایش */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * اثر انگشت ۳۲ بیتی (FNV-1a) از متن نرمال‌شده.
 * ⚠️ غیررمزنگاری: برای تشخیص تکرار است، نه امضا/امنیت.
 */
export function textFingerprint(text: string): string {
  const normalized = normalizeText(text);
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export interface SimilarityScorer {
  score(a: string, b: string): number;
}

/** شباهت واژگانی (Jaccard) — جانشین قطعیِ embedding تا وقتی تعبیه‌ها نیامده‌اند */
export const jaccardSimilarity: SimilarityScorer = {
  score(a: string, b: string): number {
    const tokensA = new Set(normalizeText(a).split(' ').filter(Boolean));
    const tokensB = new Set(normalizeText(b).split(' ').filter(Boolean));
    if (tokensA.size === 0 || tokensB.size === 0) return 0;
    let intersection = 0;
    for (const token of tokensA) if (tokensB.has(token)) intersection += 1;
    const union = tokensA.size + tokensB.size - intersection;
    return union === 0 ? 0 : intersection / union;
  },
};

export interface DuplicateMatch {
  text: string;
  matchedText: string;
  score: number;
  exact: boolean;
}

/**
 * آیتم‌های تکراری را پیدا می‌کند: اول تطابق دقیق (اثر انگشت)، بعد شباهت
 * بالای آستانه. خروجی خالی = هیچ تکرار معناداری نیست.
 */
export function findDuplicates(
  newTexts: readonly string[],
  existingTexts: readonly string[],
  options: { threshold: number; scorer?: SimilarityScorer }
): DuplicateMatch[] {
  const scorer = options.scorer ?? jaccardSimilarity;
  const exact = new Map<string, string>();
  for (const text of existingTexts) exact.set(textFingerprint(text), text);

  const matches: DuplicateMatch[] = [];
  for (const text of newTexts) {
    const fingerprint = textFingerprint(text);
    const exactMatch = exact.get(fingerprint);
    if (exactMatch !== undefined) {
      matches.push({ text, matchedText: exactMatch, score: 1, exact: true });
      continue;
    }
    let bestText = '';
    let bestScore = 0;
    for (const candidate of existingTexts) {
      const score = scorer.score(text, candidate);
      if (score > bestScore) {
        bestScore = score;
        bestText = candidate;
      }
    }
    if (bestScore >= options.threshold) {
      matches.push({ text, matchedText: bestText, score: bestScore, exact: false });
    }
  }
  return matches;
}

// ─────────────────────────────────────────────────────────────────────
// ۴. اعتبارسنجی محتوای تولیدشده (دروازهٔ قبل از بازبینی انسانی)
// ─────────────────────────────────────────────────────────────────────

/**
 * قواعد قطعی محتوا. خروجی خالی = قابل رفتن به صف بازبینی.
 * (معادل `validate_item_content` در موتور مبدأ)
 */
export function validateItemContent(draft: ItemContentDraft): CurriculumIssue[] {
  const issues: CurriculumIssue[] = [];

  if (draft.explanation.trim().length === 0) {
    issues.push({ code: 'CONTENT_INVALID', detail: 'explanation is empty' });
  }

  const exampleCount = draft.examples.length;
  if (exampleCount < MIN_CONTEXT_VARIANTS || exampleCount > MAX_CONTEXT_VARIANTS) {
    issues.push({
      code: 'CONTENT_INVALID',
      detail: `need ${MIN_CONTEXT_VARIANTS}-${MAX_CONTEXT_VARIANTS} context variants, got ${exampleCount}`,
    });
  }

  draft.exercises.forEach((exercise, index) => {
    if (exercise.answerKey.length === 0) {
      issues.push({
        code: 'CONTENT_INVALID',
        detail: `exercise ${index}: answerKey missing`,
      });
    }
    if (exercise.prompt.trim().length === 0) {
      issues.push({
        code: 'CONTENT_INVALID',
        detail: `exercise ${index}: prompt is empty`,
      });
    }
  });

  const normalized = draft.examples.map((example) => normalizeText(example.text));
  if (new Set(normalized).size !== normalized.length) {
    issues.push({ code: 'CONTENT_INVALID', detail: 'duplicate example texts' });
  }

  const emptyExample = draft.examples.findIndex((example) => example.text.trim().length === 0);
  if (emptyExample >= 0) {
    issues.push({ code: 'CONTENT_INVALID', detail: `example ${emptyExample}: text is empty` });
  }

  return issues;
}
