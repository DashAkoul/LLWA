/**
 * معیار خروج: تعریف «قابل ارزیابی بودن» و خواندن امن از JSON.
 *
 * قاعدهٔ سخت (invariant 3): گره‌ای که معیار ارزیابی‌پذیر ندارد، هرگز نباید
 * فعال شود. `isEvaluable` همان دروازه است و در coverage هم صدا زده می‌شود.
 */
import type {
  ExitCriteria,
  ItemExitCriteria,
  MetricExitCriteria,
  TransferTask,
  TransferTaskType,
} from './types.js';

const TRANSFER_TYPES: readonly TransferTaskType[] = ['scenario', 'video_clip', 'text'];

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function inRange(value: number, lo: number, hi: number): boolean {
  return value >= lo && value <= hi;
}

/**
 * آیا می‌توان با این معیار «قبول/رد» را ماشینی تعیین کرد؟
 *
 * - معیار آیتمی با evaluator=rule → آستانهٔ ۰..۱ کافی است.
 * - معیار آیتمی با evaluator=rubric → باید تسک انتقال با rubricId داشته باشد.
 * - معیار سنجه‌ای → هر سه سنجه باید عدد معتبر و در دامنهٔ خودشان باشند.
 */
export function isEvaluable(criteria: ExitCriteria): boolean {
  if (criteria.kind === 'metrics') {
    return (
      isFiniteNumber(criteria.minAccuracy) &&
      inRange(criteria.minAccuracy, 0, 100) &&
      isFiniteNumber(criteria.minMasteredTerms) &&
      criteria.minMasteredTerms >= 0 &&
      isFiniteNumber(criteria.maxWeakTerms) &&
      criteria.maxWeakTerms >= 0
    );
  }
  if (criteria.evaluator === 'rule') {
    return isFiniteNumber(criteria.masteryThreshold) && inRange(criteria.masteryThreshold, 0, 1);
  }
  return criteria.transferTask != null && criteria.transferTask.rubricId.length > 0;
}

function parseTransferTask(raw: unknown): TransferTask | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const type = record['type'];
  const rubricId = record['rubricId'];
  const passScore = record['passScore'];
  if (typeof type !== 'string' || !TRANSFER_TYPES.includes(type as TransferTaskType)) return null;
  if (typeof rubricId !== 'string' || rubricId.length === 0) return null;
  if (!isFiniteNumber(passScore) || !inRange(passScore, 0, 1)) return null;
  return { type: type as TransferTaskType, rubricId, passScore };
}

function parseItemCriteria(record: Record<string, unknown>): ItemExitCriteria | null {
  const items = record['items'];
  const threshold = record['masteryThreshold'];
  const evaluator = record['evaluator'];
  if (!Array.isArray(items) || !items.every((i) => typeof i === 'string')) return null;
  if (!isFiniteNumber(threshold)) return null;
  if (evaluator !== 'rule' && evaluator !== 'rubric') return null;
  const transferTask = record['transferTask'];
  return {
    kind: 'items',
    items: items as string[],
    masteryThreshold: threshold,
    evaluator,
    transferTask: transferTask == null ? null : parseTransferTask(transferTask),
  };
}

function parseMetricCriteria(record: Record<string, unknown>): MetricExitCriteria | null {
  const minAccuracy = record['minAccuracy'];
  const minMasteredTerms = record['minMasteredTerms'];
  const maxWeakTerms = record['maxWeakTerms'];
  if (!isFiniteNumber(minAccuracy) || !isFiniteNumber(minMasteredTerms) || !isFiniteNumber(maxWeakTerms)) {
    return null;
  }
  return { kind: 'metrics', minAccuracy, minMasteredTerms, maxWeakTerms };
}

/**
 * خواندن امن معیار از `jsonb` دیتابیس یا خروجی مدل.
 * خروجی `null` یعنی «این معیار قابل اتکا نیست» — نه پرتاب خطا، تا فراخوان
 * بتواند آن را به‌عنوان خطای اعتبارسنجی برگرداند و تولید را دوباره بفرستد.
 */
export function parseExitCriteria(raw: unknown): ExitCriteria | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const kind = record['kind'];
  if (kind === 'items') return parseItemCriteria(record);
  if (kind === 'metrics') return parseMetricCriteria(record);
  return null;
}

/** خلاصهٔ خوانا برای لاگ/پنل ادمین (بدون افشای محتوا) */
export function describeCriteria(criteria: ExitCriteria): string {
  if (criteria.kind === 'metrics') {
    return `metrics(acc≥${criteria.minAccuracy}%, mastered≥${criteria.minMasteredTerms}, weak≤${criteria.maxWeakTerms})`;
  }
  return `items(${criteria.items.length}, mastery≥${criteria.masteryThreshold}, ${criteria.evaluator})`;
}
