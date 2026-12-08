/**
 * تست‌های موتور برنامهٔ درسی (پورت‌شده از pytest پروژهٔ ai-lang-app).
 *
 * تست‌های طلایی موتور مبدأ عیناً حفظ شده‌اند تا معنای «درست» بین دو پروژه
 * جابه‌جا نشود:
 *   golden 1 — حذف یک آیتم از فرزند ⇒ MISSING_COVERAGE
 *   golden 3 — ۴۰ مرور با بودجهٔ ۱۵ ⇒ آیتم تازه کم می‌شود، زمان درس نه
 *   golden 7 — تشخیص دقیقاً یک‌بار، در آستانهٔ دو remediation پشت‌سرهم
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CYCLE_RULES,
  DEFAULT_LESSON_RULES,
  DEFAULT_MASTERY,
  DIAG_FLAG_CONTENT,
  DIAG_PREREQ_CYCLE,
  DIAG_RETEST,
  DIAG_SPLIT_LESSONS,
  NEXT_ACTION_NEXT_BASE,
  NEXT_ACTION_REMEDIATION,
  NEXT_ACTION_STEP_COMPLETE,
  TransitionError,
  advanceCycleState,
  applyAmendment,
  assertRoadmapEditable,
  closeCycle,
  composeRemediation,
  estimateCycles,
  evaluateCycle,
  isEvaluable,
  itemMastered,
  masteredShare,
  newItemCap,
  nodePassed,
  parseExitCriteria,
  planLessonLoad,
  reviewBudget,
  runDiagnostics,
  selectReviews,
  transitionCycle,
  transitionPlanNode,
  transitionRoadmap,
  validateChildren,
  validateLearningMap,
  type DueItem,
  type ExitCriteria,
  type ItemStateView,
  type NodeSpec,
} from '../engine/curriculum/index.js';
import type { LearningMap } from '../types/index.js';

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

const CAPS = { station: [3, 6], step: [1, 3] } as const;

function ruleCriteria(items: string[], threshold = 0.85): ExitCriteria {
  return { kind: 'items', items, masteryThreshold: threshold, evaluator: 'rule', transferTask: null };
}

function stationNode(
  items: string[],
  est: { min: number; max: number } = { min: 10, max: 20 },
  id = 'station-1'
): NodeSpec {
  return { id, level: 'station', criteria: ruleCriteria(items), estLessons: est };
}

function stepNode(
  id: string,
  items: string[],
  est: { min: number; max: number } = { min: 3, max: 6 },
  prerequisites: string[] = []
): NodeSpec {
  return { id, level: 'step', criteria: ruleCriteria(items), estLessons: est, prerequisites };
}

const NOW = new Date('2026-11-10T12:00:00.000Z');

function dueItem(
  index: number,
  options: { overdueDays?: number; importance?: number; errors?: number } = {}
): DueItem {
  const overdueDays = options.overdueDays ?? 0;
  return {
    itemId: `i${index}`,
    dueAt: overdueDays
      ? new Date(NOW.getTime() - overdueDays * 86_400_000)
      : new Date(NOW.getTime() + 3_600_000),
    now: NOW,
    importance: options.importance ?? 0,
    pastErrors: options.errors ?? 0,
  };
}

function itemView(
  itemId: string,
  options: { box: number; days: string[]; production: number }
): ItemStateView {
  return {
    itemId,
    box: options.box,
    productionSuccesses: options.production,
    successDays: options.days,
  };
}

// ─────────────────────────────────────────────────────────────────────
// Coverage
// ─────────────────────────────────────────────────────────────────────

describe('coverage validator', () => {
  it('accepts children that cover the parent and respect caps', () => {
    const parent = stationNode(['w1', 'w2', 'w3', 'w4']);
    const children = [
      stepNode('s1', ['w1', 'w2'], { min: 2, max: 3 }),
      stepNode('s2', ['w3'], { min: 2, max: 3 }, ['s1']),
      stepNode('s3', ['w4'], { min: 2, max: 3 }, ['s1']),
    ];
    expect(
      validateChildren(parent, children, { knownItems: new Set(['w1', 'w2', 'w3', 'w4']), caps: CAPS })
    ).toEqual([]);
  });

  it('golden 1: dropping one item from the children breaks coverage', () => {
    const parent = stationNode(['w1', 'w2', 'w3', 'w4']);
    const broken = [stepNode('s1', ['w1', 'w2']), stepNode('s2', ['w3'])];
    const issues = validateChildren(parent, broken, {
      knownItems: new Set(['w1', 'w2', 'w3', 'w4']),
      caps: CAPS,
    });
    expect(issues.map((issue) => issue.code)).toContain('MISSING_COVERAGE');
    expect(issues.find((issue) => issue.code === 'MISSING_COVERAGE')?.detail).toContain('w4');
  });

  it('rejects a rubric child without a transfer task', () => {
    const parent = stationNode(['w1']);
    const child: NodeSpec = {
      id: 's1',
      level: 'step',
      criteria: { kind: 'items', items: ['w1'], masteryThreshold: 0.85, evaluator: 'rubric', transferTask: null },
      estLessons: { min: 1, max: 2 },
    };
    const issues = validateChildren(parent, [child], { knownItems: new Set(['w1']), caps: CAPS });
    expect(issues.some((issue) => issue.code === 'NOT_EVALUABLE')).toBe(true);
  });

  it('accepts a rubric child that carries a rubric id', () => {
    const parent = stationNode(['w1']);
    const child: NodeSpec = {
      id: 's1',
      level: 'step',
      criteria: {
        kind: 'items',
        items: ['w1'],
        masteryThreshold: 0.85,
        evaluator: 'rubric',
        transferTask: { type: 'scenario', rubricId: 'rub-1', passScore: 0.7 },
      },
      estLessons: { min: 1, max: 2 },
    };
    expect(
      validateChildren(parent, [child], {
        knownItems: new Set(['w1']),
        caps: { station: [1, 6], step: [1, 3] },
      })
    ).toEqual([]);
  });

  it('rejects items that are not in the library', () => {
    const parent = stationNode(['w1']);
    const issues = validateChildren(parent, [stepNode('s1', ['w1', 'w99'])], {
      knownItems: new Set(['w1']),
      caps: CAPS,
    });
    const unknown = issues.find((issue) => issue.code === 'UNKNOWN_ITEM');
    expect(unknown?.detail).toContain('w99');
  });

  it('rejects a prerequisite that points at a later sibling', () => {
    const parent = stationNode(['w1', 'w2']);
    const children = [stepNode('s1', ['w1'], undefined, ['s2']), stepNode('s2', ['w2'])];
    const issues = validateChildren(parent, children, {
      knownItems: new Set(['w1', 'w2']),
      caps: CAPS,
    });
    expect(issues.some((issue) => issue.code === 'PREREQ_ORDER')).toBe(true);
  });

  it('rejects too many children for the level cap', () => {
    const items = Array.from({ length: 7 }, (_, i) => `w${i + 1}`);
    const parent = stationNode(items);
    const children = items.map((item, i) => stepNode(`s${i + 1}`, [item]));
    const issues = validateChildren(parent, children, {
      knownItems: new Set(items),
      caps: CAPS,
    });
    expect(issues.some((issue) => issue.code === 'SIZE_CAP')).toBe(true);
  });

  it('rejects children whose lesson budget exceeds the parent', () => {
    const parent = stationNode(['w1', 'w2'], { min: 2, max: 3 });
    const children = [
      stepNode('s1', ['w1'], { min: 2, max: 2 }),
      stepNode('s2', ['w2'], { min: 2, max: 2 }),
    ];
    const issues = validateChildren(parent, children, {
      knownItems: new Set(['w1', 'w2']),
      caps: CAPS,
    });
    const budget = issues.find((issue) => issue.code === 'TIME_BUDGET');
    expect(budget?.detail).toContain('4 lessons');
  });

  it('metrics criteria are evaluable and cover no items', () => {
    const metrics: ExitCriteria = { kind: 'metrics', minAccuracy: 80, minMasteredTerms: 30, maxWeakTerms: 4 };
    expect(isEvaluable(metrics)).toBe(true);
    expect(isEvaluable({ ...metrics, minAccuracy: 140 })).toBe(false);

    const parent = stationNode(['w1']);
    const child: NodeSpec = { id: 'c1', level: 'step', criteria: metrics, estLessons: { min: 1, max: 2 } };
    const issues = validateChildren(parent, [child], { knownItems: new Set(['w1']), caps: CAPS });
    expect(issues.some((issue) => issue.code === 'MISSING_COVERAGE')).toBe(true);
  });

  it('parses stored criteria safely instead of throwing', () => {
    expect(parseExitCriteria({ kind: 'metrics', minAccuracy: 80, minMasteredTerms: 3, maxWeakTerms: 1 })).not.toBeNull();
    expect(parseExitCriteria({ kind: 'items', items: ['w1'], masteryThreshold: 0.9, evaluator: 'rule' })).not.toBeNull();
    expect(parseExitCriteria({ kind: 'items', items: 'w1' })).toBeNull();
    expect(parseExitCriteria(null)).toBeNull();
    expect(parseExitCriteria({ kind: 'nope' })).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────────────
// State machines
// ─────────────────────────────────────────────────────────────────────

describe('plan node machine', () => {
  it('walks planned -> active -> completed', () => {
    let status = transitionPlanNode('planned', 'active');
    status = transitionPlanNode(status, 'completed');
    expect(status).toBe('completed');
  });

  it('lets a remediation node return to active', () => {
    expect(transitionPlanNode('remediation', 'active')).toBe('active');
  });

  it('allows skipping only through test_out', () => {
    expect(() => transitionPlanNode('planned', 'skipped')).toThrow(TransitionError);
    expect(transitionPlanNode('planned', 'skipped', { via: 'test_out' })).toBe('skipped');
  });

  it('rejects jumping from skipped back to active', () => {
    expect(() => transitionPlanNode('skipped', 'active')).toThrow(TransitionError);
    expect(() => transitionPlanNode('completed', 'active')).toThrow(TransitionError);
  });
});

describe('cycle machine', () => {
  it('walks the full legal path', () => {
    let state = transitionCycle('planned', 'active');
    state = transitionCycle(state, 'transfer');
    state = transitionCycle(state, 'evaluated', { day6Completed: true });
    state = transitionCycle(state, 'closing');
    state = transitionCycle(state, 'closed', { day6Completed: true, day7Completed: true });
    expect(state).toBe('closed');
  });

  it('cannot be evaluated before day 6 is completed', () => {
    expect(() => transitionCycle('transfer', 'evaluated')).toThrow(/day 6/);
  });

  it('cannot close without day 6 and day 7', () => {
    expect(() => closeCycle({ day6Completed: true, day7Completed: false })).toThrow(/day 6 and day 7/);
    expect(closeCycle({ day6Completed: true, day7Completed: true })).toBe('closed');
  });

  it('rejects skipping states', () => {
    expect(() => transitionCycle('active', 'evaluated', { day6Completed: true })).toThrow(/invalid cycle/);
  });

  it('advances hop by hop to a target state', () => {
    expect(advanceCycleState('active', 'evaluated', { day6Completed: true })).toBe('evaluated');
    expect(advanceCycleState('active', 'closed', { day6Completed: true, day7Completed: true })).toBe('closed');
    expect(() => advanceCycleState('closed', 'active')).toThrow(/backwards/);
  });
});

describe('roadmap machine', () => {
  it('locks only after cycle 1 closes', () => {
    expect(() => transitionRoadmap('draft', 'locked')).toThrow(/cycle 1/);
    expect(transitionRoadmap('draft', 'locked', { cycle1Closed: true })).toBe('locked');
  });

  it('blocks direct edits once locked', () => {
    expect(() => assertRoadmapEditable('locked')).toThrow(/amendment/);
    expect(assertRoadmapEditable('draft')).toBeUndefined();
  });

  it('accepts a recorded amendment on a locked roadmap', () => {
    const record = applyAmendment('locked', 'remediation', {
      reason: 'cycle failed',
      before: { cycles: 1 },
      after: { cycles: 2 },
    });
    expect(record.type).toBe('remediation');
    expect(record.roadmapStatusBefore).toBe('locked');
  });

  it('rejects amendments on a draft, unknown types and empty reasons', () => {
    expect(() =>
      applyAmendment('draft', 'remediation', { reason: 'x', before: {}, after: {} })
    ).toThrow(/locked roadmaps/);
    expect(() =>
      applyAmendment('locked', 'calibration', { reason: '  ', before: {}, after: {} })
    ).toThrow(/reason/);
  });

  it('treats superseded as terminal', () => {
    expect(transitionRoadmap('locked', 'superseded')).toBe('superseded');
    expect(() => transitionRoadmap('superseded', 'locked', { cycle1Closed: true })).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────
// Mastery / cycle decision / remediation / diagnostics
// ─────────────────────────────────────────────────────────────────────

describe('mastery', () => {
  it('requires box, production successes and distinct days', () => {
    const good = itemView('i1', { box: 3, days: ['2026-11-01', '2026-11-02'], production: 2 });
    expect(itemMastered(good, DEFAULT_MASTERY)).toBe(true);
    expect(itemMastered({ ...good, box: 2 }, DEFAULT_MASTERY)).toBe(false);
    expect(itemMastered({ ...good, successDays: ['2026-11-01'] }, DEFAULT_MASTERY)).toBe(false);
    expect(itemMastered({ ...good, productionSuccesses: 1 }, DEFAULT_MASTERY)).toBe(false);
  });

  it('counts distinct days, not entries', () => {
    const repeated = itemView('i1', {
      box: 4,
      days: ['2026-11-01', '2026-11-01', '2026-11-01'],
      production: 3,
    });
    expect(itemMastered(repeated, DEFAULT_MASTERY)).toBe(false);
  });

  it('computes the mastered share and node pass', () => {
    const states = {
      a: itemView('a', { box: 4, days: ['2026-11-01', '2026-11-02'], production: 2 }),
      b: itemView('b', { box: 1, days: [], production: 0 }),
    };
    expect(masteredShare(['a', 'b'], states, DEFAULT_MASTERY)).toBe(0.5);
    expect(masteredShare([], states, DEFAULT_MASTERY)).toBe(0);
    expect(nodePassed(['a'], states, DEFAULT_MASTERY, 0.8)).toBe(true);
    expect(nodePassed(['a'], states, DEFAULT_MASTERY, 0.5)).toBe(false);
  });
});

describe('cycle decision', () => {
  const base = {
    consecutiveRemediations: 0,
    cyclesUsed: 1,
    estimateCyclesMin: 1,
    cfg: DEFAULT_MASTERY,
    cycleCfg: DEFAULT_CYCLE_RULES,
  };

  it('moves to the next base cycle when the cycle passed', () => {
    const decision = evaluateCycle({ ...base, cyclePassed: true, stepComplete: false });
    expect(decision.action).toBe(NEXT_ACTION_NEXT_BASE);
    expect(decision.runDiagnostics).toBe(false);
  });

  it('completes the step when criteria are met', () => {
    expect(evaluateCycle({ ...base, cyclePassed: true, stepComplete: true }).action).toBe(
      NEXT_ACTION_STEP_COMPLETE
    );
  });

  it('never lowers the goal: failure schedules a remediation', () => {
    const decision = evaluateCycle({ ...base, cyclePassed: false, stepComplete: false });
    expect(decision.action).toBe(NEXT_ACTION_REMEDIATION);
    expect(decision.updateEstimate).toBe(true);
  });

  it('golden 7: diagnostics fire exactly once at the threshold', () => {
    const first = evaluateCycle({ ...base, cyclePassed: false, stepComplete: false });
    expect(first.runDiagnostics).toBe(false);
    const second = evaluateCycle({
      ...base,
      cyclePassed: false,
      stepComplete: false,
      consecutiveRemediations: 1,
    });
    expect(second.runDiagnostics).toBe(false);
    const third = evaluateCycle({
      ...base,
      cyclePassed: false,
      stepComplete: false,
      consecutiveRemediations: 2,
    });
    expect(third.runDiagnostics).toBe(true);
    const fourth = evaluateCycle({
      ...base,
      cyclePassed: false,
      stepComplete: false,
      consecutiveRemediations: 3,
    });
    expect(fourth.runDiagnostics).toBe(false);
  });

  it('alerts the admin on overrun', () => {
    const decision = evaluateCycle({
      ...base,
      cyclePassed: false,
      stepComplete: false,
      cyclesUsed: 5,
      estimateCyclesMin: 1,
    });
    expect(decision.adminAlert).toBe(true);
  });
});

describe('remediation composition', () => {
  it('orders failures, picks an unused format and the least seen variant', () => {
    const plan = composeRemediation({
      failedItems: [
        { itemId: 'i2', severity: 1, errorTags: ['lexical'] },
        { itemId: 'i1', severity: 3, errorTags: ['l1_transfer'] },
      ],
      previousFormats: ['recall', 'listening'],
      formatPool: ['recall', 'listening', 'production', 'shadowing'],
      variantSeenCounts: { i1: { 1: 3, 2: 0 }, i2: { 1: 1 } },
      variantsPerItem: 4,
    });
    expect(plan.itemIds).toEqual(['i1', 'i2']);
    expect(plan.activityFormat).toBe('production');
    expect(plan.contextVariantNos).toEqual([2, 2]);
    expect(plan.targetErrorTags[0]).toBe('l1_transfer');
  });

  it('refuses to repeat the previous cycle format', () => {
    expect(() =>
      composeRemediation({
        failedItems: [{ itemId: 'i1', severity: 1 }],
        previousFormats: ['recall'],
        formatPool: ['recall'],
      })
    ).toThrow(/unused/);
  });
});

describe('diagnostics', () => {
  it('returns the four rules in order', () => {
    const actions = runDiagnostics({
      sessionsPerLessonP95: 4,
      maxSessionsBeforeSplitFlag: 3,
      itemFailRate: 0.5,
      itemFailRateThreshold: 0.4,
      prerequisiteGapEvidence: true,
      startingLevelMismatchEvidence: true,
    });
    expect(actions).toEqual([DIAG_SPLIT_LESSONS, DIAG_FLAG_CONTENT, DIAG_PREREQ_CYCLE, DIAG_RETEST]);
  });

  it('returns nothing when all signals are healthy', () => {
    expect(
      runDiagnostics({
        sessionsPerLessonP95: 1,
        maxSessionsBeforeSplitFlag: 3,
        itemFailRate: 0.1,
        itemFailRateThreshold: 0.4,
        prerequisiteGapEvidence: false,
        startingLevelMismatchEvidence: false,
      })
    ).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────
// Review budget
// ─────────────────────────────────────────────────────────────────────

describe('review budget', () => {
  it('is a share of lesson time', () => {
    expect(reviewBudget({ lessonMinutes: 15, reviewShareMax: 0.4, secondsPerReviewTrial: 12 })).toBe(30);
    expect(reviewBudget({ lessonMinutes: 30, reviewShareMax: 0.4, secondsPerReviewTrial: 12 })).toBe(60);
  });

  it('selects the most overdue first and reports overflow', () => {
    const items = [
      dueItem(1, { overdueDays: 1 }),
      dueItem(2, { overdueDays: 5 }),
      dueItem(3),
      dueItem(4, { overdueDays: 3 }),
    ];
    const { selected, overflow } = selectReviews(items, 2);
    expect(selected.map((item) => item.itemId)).toEqual(['i2', 'i4']);
    expect(overflow).toBe(2);
  });

  it('breaks ties by importance, then errors, then id', () => {
    const items = [
      dueItem(1, { importance: 1 }),
      dueItem(2, { importance: 5 }),
      dueItem(3, { importance: 5, errors: 3 }),
    ];
    expect(selectReviews(items, 3).selected.map((item) => item.itemId)).toEqual(['i3', 'i2', 'i1']);
  });

  it('golden 3: a 40-item queue shrinks new items, never the clock', () => {
    const items = Array.from({ length: 40 }, (_, i) => dueItem(i, { overdueDays: 1 }));
    const { selected, overflow } = selectReviews(items, 15);
    expect(selected).toHaveLength(15);
    expect(overflow).toBe(25);

    const cap = newItemCap({
      baseNew: 5,
      overflow,
      minNewItems: 1,
      overduePressureDivisor: 4,
    });
    expect(cap).toBe(1);

    // بودجهٔ صریح ۱۵ مرور (مثل تست طلایی موتور مبدأ)
    const load = planLessonLoad({
      lessonMinutes: 15,
      due: items,
      rules: { ...DEFAULT_LESSON_RULES, reviewShareMax: 0.2 }, // 900s × 0.2 / 12s = 15
    });
    expect(load.reviewBudget).toBe(15);
    expect(load.reviews).toHaveLength(15);
    expect(load.overflow).toBe(25);
    expect(load.newItemCount).toBe(1);
    expect(load.reviewSeconds).toBeLessThanOrEqual(15 * 60 * 0.4);
    expect(load.withinBudget).toBe(true);

    // با پیکربندی پیش‌فرض (سهم ۴۰٪) بودجه ۳۰ مرور است و باز هم از زمان درس
    // بیرون نمی‌زنیم؛ فقط آیتم تازه کم می‌شود.
    const wide = planLessonLoad({ lessonMinutes: 15, due: items, rules: DEFAULT_LESSON_RULES });
    expect(wide.reviewBudget).toBe(30);
    expect(wide.reviews).toHaveLength(30);
    expect(wide.newItemCount).toBeLessThan(5);
    expect(wide.withinBudget).toBe(true);
  });

  it('new item cap formula boundaries', () => {
    expect(newItemCap({ baseNew: 5, overflow: 0, minNewItems: 1, overduePressureDivisor: 4 })).toBe(5);
    expect(newItemCap({ baseNew: 5, overflow: 3, minNewItems: 1, overduePressureDivisor: 4 })).toBe(4);
    expect(newItemCap({ baseNew: 5, overflow: 4, minNewItems: 1, overduePressureDivisor: 4 })).toBe(4);
    expect(newItemCap({ baseNew: 5, overflow: 16, minNewItems: 1, overduePressureDivisor: 4 })).toBe(1);
  });

  it('an empty queue leaves the full new-item budget', () => {
    const load = planLessonLoad({ lessonMinutes: 15, due: [], rules: DEFAULT_LESSON_RULES });
    expect(load.reviews).toEqual([]);
    expect(load.newItemCap).toBe(5);
    expect(load.newItemCount).toBe(5);
    expect(load.withinBudget).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────
// Sizing
// ─────────────────────────────────────────────────────────────────────

describe('endpoint sizing', () => {
  it('matches the PRD example (300 items, 15 min)', () => {
    const est = estimateCycles({ endpointItems: 300, dailyMinutes: 15, lesson: DEFAULT_LESSON_RULES });
    expect(est.newItemsPerCycle).toBe(25);
    expect(est.cyclesMin).toBe(12);
    expect(est.cyclesMax).toBe(18);
  });

  it('halves the time when the daily budget doubles', () => {
    const at15 = estimateCycles({ endpointItems: 1200, dailyMinutes: 15, lesson: DEFAULT_LESSON_RULES });
    const at30 = estimateCycles({ endpointItems: 1200, dailyMinutes: 30, lesson: DEFAULT_LESSON_RULES });
    expect(at15.cyclesMin).toBe(48);
    expect(at30.cyclesMin).toBe(27);
  });

  it('always returns a range with assumptions', () => {
    const est = estimateCycles({ endpointItems: 50, dailyMinutes: 15, lesson: DEFAULT_LESSON_RULES });
    expect(est.assumptions.some((a) => a.includes('daily_minutes=15'))).toBe(true);
    expect(est.assumptions.some((a) => a.includes('range'))).toBe(true);
  });

  it('rejects nonsense input', () => {
    expect(() => estimateCycles({ endpointItems: 0, dailyMinutes: 15, lesson: DEFAULT_LESSON_RULES })).toThrow(
      /positive/
    );
    expect(() => estimateCycles({ endpointItems: 10, dailyMinutes: 20, lesson: DEFAULT_LESSON_RULES })).toThrow(
      /allowedMinutes/
    );
  });
});

// ─────────────────────────────────────────────────────────────────────
// Adapter: LLWA learning map -> curriculum nodes
// ─────────────────────────────────────────────────────────────────────

function stage(id: string, order: number, prerequisites: string[] = []) {
  return {
    id,
    order,
    title: id,
    titleUi: id,
    objective: 'obj',
    objectiveUi: 'obj',
    skills: ['vocabulary'],
    prerequisites,
    criteria: { minAccuracy: 70 + order, minMasteredTerms: 10 * order, maxWeakTerms: 5 },
    status: 'PLANNED' as const,
    estimatedCycles: 2,
  };
}

function learningMap(overrides: Partial<LearningMap> = {}): LearningMap {
  return {
    id: 'map-1',
    version: 1,
    goal: 'TRAVEL',
    targetLanguage: 'en',
    uiLanguage: 'fa',
    outcome: 'Travel independently',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    stages: [stage('foundation', 1), stage('survival', 2, ['foundation']), stage('travel', 3, ['survival'])],
    currentStageId: 'foundation',
    history: [{ at: '2026-11-01T00:00:00.000Z', kind: 'CREATED', reason: 'initial' }],
    violations: [],
    ...overrides,
  };
}

describe('learning map adapter', () => {
  it('accepts a well-formed map', () => {
    expect(validateLearningMap(learningMap())).toEqual([]);
  });

  it('reports duplicate stage ids', () => {
    const issues = validateLearningMap(
      learningMap({ stages: [stage('a', 1), stage('a', 2)] })
    );
    expect(issues.some((issue) => issue.code === 'DUPLICATE_ID')).toBe(true);
  });

  it('reports a prerequisite that points forward', () => {
    const issues = validateLearningMap(
      learningMap({
        stages: [stage('a', 1, ['b']), stage('b', 2)],
      })
    );
    expect(issues.some((issue) => issue.code === 'PREREQ_ORDER')).toBe(true);
  });

  it('reports an unknown prerequisite and a missing current stage', () => {
    const issues = validateLearningMap(
      learningMap({
        stages: [stage('a', 1, ['ghost'])],
        currentStageId: 'nowhere',
      })
    );
    expect(issues.some((issue) => issue.code === 'MISSING_PREREQ')).toBe(true);
    expect(issues.some((issue) => issue.code === 'MISSING_STAGE')).toBe(true);
  });

  it('enforces a stage cap and a total lesson budget', () => {
    const capped = validateLearningMap(learningMap(), { caps: [2, 4] });
    expect(capped).toEqual([]);

    const tight = validateLearningMap(learningMap(), { totalLessonBudget: 10 });
    expect(tight.some((issue) => issue.code === 'TIME_BUDGET')).toBe(true);
  });
});
