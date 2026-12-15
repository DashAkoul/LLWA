import { describe, expect, it } from 'vitest';
import {
  CYCLE_ITEM_WINDOW,
  pickCycleItems,
  resolveCycleCriteria,
  toItemCriteria,
} from '../cycle-items';

const pool = Array.from({ length: 60 }, (_, i) => `en:w${i}:1:1`);

describe('pickCycleItems', () => {
  it('returns an empty list for an empty library', () => {
    expect(pickCycleItems([], 1)).toEqual([]);
  });

  it('takes a deterministic window from the head of the pool on cycle 1', () => {
    const items = pickCycleItems(pool, 1);
    expect(items).toHaveLength(CYCLE_ITEM_WINDOW);
    expect(items[0]).toBe('en:w0:1:1');
    expect(pickCycleItems(pool, 1)).toEqual(items);
  });

  it('advances the window each cycle so consecutive cycles do not repeat items', () => {
    // استخر باید بزرگ‌تر از دو پنجره باشد تا برش‌ها روی هم نیفتند
    const big = Array.from({ length: CYCLE_ITEM_WINDOW * 2 }, (_, i) => `en:w${i}:1:1`);
    const first = new Set(pickCycleItems(big, 1));
    const second = pickCycleItems(big, 2);
    expect(second.some((c) => first.has(c))).toBe(false);
    expect(second[0]).toBe(`en:w${CYCLE_ITEM_WINDOW}:1:1`);
  });

  it('wraps around the library instead of running dry', () => {
    const items = pickCycleItems(pool, 10);
    expect(items).toHaveLength(CYCLE_ITEM_WINDOW);
    expect(items.every((c) => pool.includes(c))).toBe(true);
  });

  it('never asks for more items than the library holds', () => {
    const small = pool.slice(0, 5);
    const items = pickCycleItems(small, 3);
    expect(items).toHaveLength(5);
    expect(new Set(items).size).toBe(5);
  });
});

describe('toItemCriteria', () => {
  it('converts a metric threshold from percent to a 0..1 mastery share', () => {
    const criteria = toItemCriteria(
      { kind: 'metrics', minAccuracy: 60, minMasteredTerms: 4, maxWeakTerms: 7 },
      ['en:w0:1:1']
    );
    expect(criteria.kind).toBe('items');
    expect(criteria.masteryThreshold).toBeCloseTo(0.6);
    expect(criteria.evaluator).toBe('rule');
    expect(criteria.transferTask?.passScore).toBeCloseTo(0.6);
    expect(criteria.items).toEqual(['en:w0:1:1']);
  });
});

describe('resolveCycleCriteria', () => {
  it('keeps item criteria untouched when the node already carries them', () => {
    const node = {
      kind: 'items' as const,
      items: ['en:a:1:1', 'en:b:1:1'],
      masteryThreshold: 0.8,
      evaluator: 'rule' as const,
    };
    expect(resolveCycleCriteria(node, pool, 4)).toEqual(node);
  });

  it('derives item criteria from the library for metric-only nodes', () => {
    const resolved = resolveCycleCriteria(
      { kind: 'metrics', minAccuracy: 75, minMasteredTerms: 4, maxWeakTerms: 7 },
      pool,
      2
    );
    expect(resolved?.kind).toBe('items');
    if (resolved?.kind !== 'items') throw new Error('expected item criteria');
    expect(resolved.items.length).toBeGreaterThan(0);
    expect(resolved.items.every((c) => pool.includes(c))).toBe(true);
  });

  it('returns null when the library cannot supply any item (caller falls back to AI)', () => {
    expect(
      resolveCycleCriteria(
        { kind: 'metrics', minAccuracy: 75, minMasteredTerms: 4, maxWeakTerms: 7 },
        [],
        1
      )
    ).toBeNull();
  });
});
