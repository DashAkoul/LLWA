import { describe, expect, it } from 'vitest';
import {
  REVISION_MAX_PER_DAY,
  reviseSkeletonForWeakItems,
  termFromTelemetryItemId,
  weakTermsFromAnswers,
} from '../cycle-revision';
import type { CycleSkeleton } from '../plan-graph';

function skeleton(): CycleSkeleton {
  return {
    days: [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      dayNumber: n,
      kind:
        n === 6
          ? ('HIDDEN_ASSESSMENT' as const)
          : n === 7
            ? ('CONSOLIDATION' as const)
            : ('TEACHING' as const),
      itemCodes: n <= 5 ? [`en:new${n}:1:1`] : [],
      reviewCodes: [],
      transferPrompt: null,
    })),
    itemOrder: ['en:new1:1:1', 'en:new2:1:1', 'en:new3:1:1', 'en:new4:1:1', 'en:new5:1:1'],
    missingContent: [],
    load: null,
  };
}

describe('termFromTelemetryItemId', () => {
  it('extracts the term from a stable code', () => {
    expect(termFromTelemetryItemId('en:run:1:1')).toBe('run');
  });
  it('falls back to the raw value when there is no code', () => {
    expect(termFromTelemetryItemId('run')).toBe('run');
    expect(termFromTelemetryItemId('  ')).toBe('');
  });
});

describe('weakTermsFromAnswers', () => {
  it('counts only wrong ANSWER rows and ranks by misses then term', () => {
    const rows = [
      { event_type: 'ANSWER', item_id: 'en:cat:1:1', is_correct: false },
      { event_type: 'ANSWER', item_id: 'en:dog:1:1', is_correct: false },
      { event_type: 'ANSWER', item_id: 'en:cat:1:1', is_correct: false },
      { event_type: 'ANSWER', item_id: 'en:bird:1:1', is_correct: true },
      { event_type: 'LESSON_END', item_id: null, is_correct: null },
      { event_type: 'ANSWER', item_id: null, is_correct: false },
    ];
    expect(weakTermsFromAnswers(rows)).toEqual([
      { term: 'cat', misses: 2 },
      { term: 'dog', misses: 1 },
    ]);
  });

  it('respects the limit', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({
      event_type: 'ANSWER',
      item_id: `en:w${i}:1:1`,
      is_correct: false,
    }));
    expect(weakTermsFromAnswers(rows, 3)).toHaveLength(3);
  });

  it('returns nothing when there are no wrong answers', () => {
    expect(
      weakTermsFromAnswers([{ event_type: 'ANSWER', item_id: 'en:a:1:1', is_correct: true }])
    ).toEqual([]);
  });
});

describe('reviseSkeletonForWeakItems', () => {
  it('returns the same skeleton when there is nothing weak', () => {
    const sk = skeleton();
    expect(reviseSkeletonForWeakItems(sk, [])).toBe(sk);
  });

  it('adds weak items to the reviews of teaching days 2..5 only', () => {
    const revised = reviseSkeletonForWeakItems(skeleton(), [
      { code: 'en:cat:1:1', misses: 2 },
      { code: 'en:dog:1:1', misses: 1 },
    ]);
    expect(revised.days[0]!.reviewCodes).toEqual([]); // روز ۱ دست نمی‌خورد
    const touched = revised.days.filter((d) => d.reviewCodes.length > 0).map((d) => d.dayNumber);
    expect(touched).toEqual([2, 3]);
    expect(revised.days[5]!.reviewCodes).toEqual([]); // روز انتقال
    expect(revised.days[6]!.reviewCodes).toEqual([]); // روز مرور سبک
    // آیتم تازه اضافه نمی‌شود
    expect(revised.days[1]!.itemCodes).toEqual(['en:new2:1:1']);
  });

  it('does not duplicate an item already taught or reviewed that day', () => {
    const revised = reviseSkeletonForWeakItems(skeleton(), [
      { code: 'en:new2:1:1', misses: 3 }, // همان آیتم روز ۲
    ]);
    expect(revised.days[1]!.reviewCodes).toEqual([]);
  });

  it('caps the number of revision items per day and rotates across days', () => {
    const weak = Array.from({ length: 10 }, (_, i) => ({
      code: `en:w${i}:1:1`,
      misses: 10 - i,
    }));
    const revised = reviseSkeletonForWeakItems(skeleton(), weak);
    for (const day of revised.days) {
      expect(day.reviewCodes.length).toBeLessThanOrEqual(REVISION_MAX_PER_DAY);
    }
    const total = revised.days.reduce((n, d) => n + d.reviewCodes.length, 0);
    expect(total).toBe(10);
  });

  it('is deterministic and does not mutate its input', () => {
    const sk = skeleton();
    const weak = [
      { code: 'en:cat:1:1', misses: 1 },
      { code: 'en:dog:1:1', misses: 1 },
    ];
    const a = reviseSkeletonForWeakItems(sk, weak);
    const b = reviseSkeletonForWeakItems(sk, weak);
    expect(a).toEqual(b);
    expect(sk.days[1]!.reviewCodes).toEqual([]);
  });
});
