import type { CycleState } from './repository';

/**
 * ماشین حالت ۶ حالتهٔ چرخهٔ یادگیری — خالص و بدون I/O.
 *
 * ترتیب: planned → active (روز ۱..۵) → transfer (روز ۶) → evaluated (بین ۶ و ۷)
 * → closing (روز ۷) → closed
 *
 * ⚠️ `status` چرخه وضعیت تولید محتواست (GENERATING/ACTIVE/…) و این `state`
 * وضعیت یادگیری؛ این دو عمداً جدا هستند.
 */
export const CYCLE_STATE_ORDER: readonly CycleState[] = [
  'planned',
  'active',
  'transfer',
  'evaluated',
  'closing',
  'closed',
];

export interface CycleStateInput {
  completedDays: readonly number[];
  /** آیا نتیجهٔ ارزیابی (بعد از روز ۶) ثبت شده؟ */
  hasEvaluation: boolean;
}

/**
 * حالت مورد انتظار چرخه از روی روزهای تکمیل‌شده.
 * خروجی `null` یعنی هنوز هیچ روزی تمام نشده (planned بماند).
 */
export function nextCycleState(input: CycleStateInput): CycleState | null {
  const done = new Set(input.completedDays);
  if (done.size >= 7) return 'closing';
  if (done.has(6)) return input.hasEvaluation ? 'evaluated' : 'transfer';
  if (done.has(5)) return 'transfer';
  if (done.size > 0) return 'active';
  return null;
}

/** انتقال فقط به جلو مجاز است (یا ماندن در همان حالت) */
export function canAdvanceCycleState(from: CycleState, to: CycleState): boolean {
  return CYCLE_STATE_ORDER.indexOf(to) >= CYCLE_STATE_ORDER.indexOf(from);
}
