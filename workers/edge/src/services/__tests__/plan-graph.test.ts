import { describe, expect, it } from 'vitest';
import {
  buildSkeleton,
  decideCycleClosure,
  guardAmendment,
  orderItems,
  parseSkeleton,
} from '../plan-graph';
import type { DueItem, ItemExitCriteria, ItemStateView } from '@llwa/shared/curriculum';

const criteria: ItemExitCriteria = {
  kind: 'items',
  items: ['en:run:1:1', 'en:walk:1:1', 'en:jump:1:1'],
  masteryThreshold: 0.85,
  evaluator: 'rule',
  transferTask: { type: 'scenario', rubricId: 'describe-a-trip', passScore: 0.7 },
};

function itemState(id: string, overrides: Partial<ItemStateView> = {}): ItemStateView {
  return {
    itemId: id,
    box: 1,
    productionSuccesses: 0,
    successDays: [],
    ...overrides,
  };
}

describe('buildSkeleton (S3)', () => {
  it('is deterministic: same input produces the same output', () => {
    const input = { criteria, dailyMinutes: 30 };
    expect(buildSkeleton(input)).toEqual(buildSkeleton(input));
  });

  it('keeps day 6 transfer-only and day 7 light, with no new items', () => {
    const skeleton = buildSkeleton({ criteria, dailyMinutes: 15 });
    expect(skeleton.days).toHaveLength(7);
    expect(skeleton.days.slice(0, 5).every((d) => d.kind === 'TEACHING')).toBe(true);
    expect(skeleton.days[5]!.kind).toBe('HIDDEN_ASSESSMENT');
    expect(skeleton.days[5]!.itemCodes).toEqual([]);
    expect(skeleton.days[5]!.transferPrompt).toBe('scenario:describe-a-trip');
    expect(skeleton.days[6]!.kind).toBe('CONSOLIDATION');
    expect(skeleton.days[6]!.itemCodes).toEqual([]);
  });

  it('gives day 6 and day 7 cycle items to review so every day can be assembled', () => {
    const skeleton = buildSkeleton({ criteria, dailyMinutes: 15 });
    const day6 = skeleton.days[5]!;
    const day7 = skeleton.days[6]!;
    // آیتم تازه ممنوع، ولی هر دو روز باید محتوای قابل مونتاژ داشته باشند
    expect(day6.itemCodes).toEqual([]);
    expect(day7.itemCodes).toEqual([]);
    expect(day6.reviewCodes.length).toBeGreaterThan(0);
    expect(day7.reviewCodes.length).toBeGreaterThan(0);
    for (const d of [day6, day7]) {
      expect(d.reviewCodes.every((c) => skeleton.itemOrder.includes(c))).toBe(true);
    }
  });

  it('excludes already mastered items', () => {
    const states = {
      'en:run:1:1': itemState('en:run:1:1', {
        box: 4,
        productionSuccesses: 3,
        successDays: ['2026-12-01', '2026-12-02'],
      }),
    };
    const skeleton = buildSkeleton({ criteria, itemStates: states, dailyMinutes: 30 });
    expect(skeleton.itemOrder).not.toContain('en:run:1:1');
  });

  it('reduces new items under review pressure instead of lengthening the lesson (C12)', () => {
    const now = new Date('2026-12-09T12:00:00Z');
    const due: DueItem[] = Array.from({ length: 40 }, (_, i) => ({
      itemId: `due-${i}`,
      dueAt: new Date(now.getTime() - 86_400_000),
      now,
    }));
    const calm = buildSkeleton({ criteria, dailyMinutes: 15 });
    const pressed = buildSkeleton({ criteria, dailyMinutes: 15, due });
    expect(pressed.load!.overflow).toBeGreaterThan(0);
    expect(pressed.itemOrder.length).toBeLessThanOrEqual(calm.itemOrder.length);
    expect(pressed.load!.estSeconds).toBeLessThanOrEqual(15 * 60);
  });

  it('round-trips through the stored JSON shape', () => {
    const skeleton = buildSkeleton({ criteria, dailyMinutes: 30 });
    const parsed = parseSkeleton(JSON.parse(JSON.stringify(skeleton)));
    expect(parsed?.days).toEqual(skeleton.days);
  });
});

describe('orderItems', () => {
  it('puts prerequisites first, then frequency, then id', () => {
    const order = orderItems(['c', 'b', 'a'], {
      a: { frequencyRank: 10, prerequisites: ['c'] },
      b: { frequencyRank: 2 },
      c: { frequencyRank: 5 },
    });
    expect(order).toEqual(['b', 'c', 'a']);
  });
});

describe('decideCycleClosure (S5)', () => {
  const base = {
    cyclePassed: false,
    stepComplete: false,
    consecutiveRemediations: 0,
    cyclesUsed: 1,
    estimateCyclesMin: 1,
  };

  it('refuses to close without day 6 and day 7 (C9)', () => {
    expect(decideCycleClosure({ ...base, day6Completed: false, day7Completed: true }).ok).toBe(false);
    expect(decideCycleClosure({ ...base, day6Completed: true, day7Completed: false }).ok).toBe(false);
  });

  it('creates remediation without ever lowering the goal (C7)', () => {
    const res = decideCycleClosure({ ...base, day6Completed: true, day7Completed: true });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.next).toBe('remediation');
  });

  it('runs diagnostics exactly at the consecutive-remediation threshold (C8)', () => {
    const res = decideCycleClosure({
      ...base,
      day6Completed: true,
      day7Completed: true,
      consecutiveRemediations: 2,
    });
    expect(res.ok && res.decision.runDiagnostics).toBe(true);
  });
});

describe('guardAmendment (C6)', () => {
  it('rejects an amendment without a reason', () => {
    expect(() =>
      guardAmendment('locked', 'remediation', {
        reason: '   ',
        before: {},
        after: {},
      })
    ).toThrow();
  });
});
