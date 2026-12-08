/**
 * ماشین‌های حالت برنامه (invariants 5 و 9 پروژهٔ مبدأ).
 *
 * سه ماشین:
 *   plan_node : planned → active → completed | remediation → active …
 *   cycle     : planned → active → transfer → evaluated → closing → closed
 *   roadmap   : draft → locked → superseded
 *
 * قواعد قفل:
 *   - نقشهٔ قفل‌شده فقط با amendment ثبت‌شده تغییر می‌کند.
 *   - بستن چرخه فقط با تکمیل روز ۶ **و** روز ۷ (تکمیل ≠ قبولی).
 *   - روز ۷ هرگز نمره/شکست ثبت نمی‌کند؛ در امضای توابع هیچ پارامتر نمره‌ای
 *     وجود ندارد تا این قاعده با تست قابل نگهبانی باشد.
 */
import type {
  AmendmentType,
  CycleState,
  PlanNodeStatus,
  RoadmapStatus,
} from './types.js';

export class TransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransitionError';
  }
}

// ─────────────────────────────────────────────────────────────────────
// plan_node
// ─────────────────────────────────────────────────────────────────────

export const PLAN_NODE_TRANSITIONS: Readonly<Record<PlanNodeStatus, readonly PlanNodeStatus[]>> = {
  planned: ['active', 'skipped'],
  active: ['completed', 'remediation', 'skipped'],
  remediation: ['active'],
  completed: [],
  skipped: [],
};

export function transitionPlanNode(
  from: PlanNodeStatus,
  to: PlanNodeStatus,
  options: { via?: 'test_out' } = {}
): PlanNodeStatus {
  if (to === 'skipped' && options.via !== 'test_out') {
    throw new TransitionError('skipped is allowed only via test_out');
  }
  if (!PLAN_NODE_TRANSITIONS[from].includes(to)) {
    throw new TransitionError(`invalid plan_node transition ${from} -> ${to}`);
  }
  return to;
}

// ─────────────────────────────────────────────────────────────────────
// cycle
// ─────────────────────────────────────────────────────────────────────

export const CYCLE_ORDER: readonly CycleState[] = [
  'planned',
  'active',
  'transfer',
  'evaluated',
  'closing',
  'closed',
];

export interface CycleCompletionFlags {
  day6Completed?: boolean;
  day7Completed?: boolean;
}

export function transitionCycle(
  from: CycleState,
  to: CycleState,
  flags: CycleCompletionFlags = {}
): CycleState {
  const current = CYCLE_ORDER.indexOf(from);
  const target = CYCLE_ORDER.indexOf(to);
  if (current < 0 || target < 0) {
    throw new TransitionError(`unknown cycle state ${from} -> ${to}`);
  }
  if (target !== current + 1) {
    throw new TransitionError(`invalid cycle transition ${from} -> ${to}`);
  }
  if (to === 'evaluated' && flags.day6Completed !== true) {
    throw new TransitionError('cycle cannot be evaluated before day 6 is completed');
  }
  if (to === 'closed' && !(flags.day6Completed === true && flags.day7Completed === true)) {
    throw new TransitionError('cycle can close only if day 6 and day 7 are completed');
  }
  return to;
}

/** بستن چرخه از `closing` با فلگ تکمیل — بدون هیچ ورودی نمره */
export function closeCycle(flags: { day6Completed: boolean; day7Completed: boolean }): CycleState {
  return transitionCycle('closing', 'closed', flags);
}

/**
 * یک گام‌به‌گام در ماشین حرکت کن (هیچ حالتی پرش نمی‌شود).
 * لازم است چون وضعیت واقعیِ ذخیره‌شده ممکن است از هدف عقب‌تر باشد
 * (مثلاً روز ۶ نیمه‌کاره مانده) و پرش مستقیم، ماشین را دور می‌زند.
 */
export function advanceCycleState(
  from: CycleState,
  to: CycleState,
  flags: CycleCompletionFlags = {}
): CycleState {
  let current = CYCLE_ORDER.indexOf(from);
  const target = CYCLE_ORDER.indexOf(to);
  if (current < 0 || target < 0) {
    throw new TransitionError(`unknown cycle state ${from} -> ${to}`);
  }
  if (current > target) {
    throw new TransitionError(`cannot move cycle backwards ${from} -> ${to}`);
  }
  let state: CycleState = from;
  while (current < target) {
    const next = CYCLE_ORDER[current + 1];
    if (next === undefined) break;
    state = transitionCycle(state, next, flags);
    current += 1;
  }
  return state;
}

// ─────────────────────────────────────────────────────────────────────
// roadmap
// ─────────────────────────────────────────────────────────────────────

export const ROADMAP_TRANSITIONS: Readonly<Record<RoadmapStatus, readonly RoadmapStatus[]>> = {
  draft: ['locked'],
  locked: ['superseded'],
  superseded: [],
};

export const AMENDMENT_TYPES: readonly AmendmentType[] = [
  'test_out',
  'remediation',
  'prereq_insert',
  'goal_change',
  'calibration',
];

export function transitionRoadmap(
  from: RoadmapStatus,
  to: RoadmapStatus,
  options: { cycle1Closed?: boolean } = {}
): RoadmapStatus {
  if (!ROADMAP_TRANSITIONS[from].includes(to)) {
    throw new TransitionError(`invalid roadmap transition ${from} -> ${to}`);
  }
  if (to === 'locked' && options.cycle1Closed !== true) {
    throw new TransitionError('roadmap can be locked only after cycle 1 closes');
  }
  return to;
}

/** نگهبان تغییر مستقیم: فقط نقشهٔ draft در جا ویرایش می‌شود */
export function assertRoadmapEditable(status: RoadmapStatus): void {
  if (status !== 'draft') {
    throw new TransitionError(
      `roadmap with status ${status} cannot be edited directly; use an amendment`
    );
  }
}

export interface AmendmentInput {
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface AmendmentRecord extends AmendmentInput {
  type: AmendmentType;
  roadmapStatusBefore: RoadmapStatus;
}

/**
 * مسیر رسمی تغییر نقشهٔ قفل‌شده (invariant 5).
 * amendment روی نقشهٔ draft معنا ندارد (آن‌جا ویرایش مستقیم مجاز است).
 */
export function applyAmendment(
  roadmapStatus: RoadmapStatus,
  type: AmendmentType,
  input: AmendmentInput
): AmendmentRecord {
  if (roadmapStatus !== 'locked') {
    throw new TransitionError(
      `amendments apply to locked roadmaps, not ${roadmapStatus} (draft roadmaps are edited directly)`
    );
  }
  if (!AMENDMENT_TYPES.includes(type)) {
    throw new TransitionError(`unknown amendment type ${type}`);
  }
  if (input.reason.trim().length === 0) {
    throw new TransitionError('an amendment requires a reason');
  }
  return {
    type,
    reason: input.reason,
    before: input.before,
    after: input.after,
    roadmapStatusBefore: roadmapStatus,
  };
}
