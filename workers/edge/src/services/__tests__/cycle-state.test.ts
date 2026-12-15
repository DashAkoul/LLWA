import { describe, expect, it } from 'vitest';
import { CYCLE_STATE_ORDER, canAdvanceCycleState, nextCycleState } from '../cycle-state';

describe('nextCycleState — ماشین ۶ حالتهٔ چرخه', () => {
  it('ترتیب شش حالت مطابق منطق کار اپ است', () => {
    expect(CYCLE_STATE_ORDER).toEqual([
      'planned',
      'active',
      'transfer',
      'evaluated',
      'closing',
      'closed',
    ]);
  });

  it('بدون روز تکمیل‌شده → null (planned می‌ماند)', () => {
    expect(nextCycleState({ completedDays: [], hasEvaluation: false })).toBeNull();
  });

  it('روز ۱ تا ۴ → active', () => {
    for (const d of [1, 2, 3, 4]) {
      expect(nextCycleState({ completedDays: [d], hasEvaluation: false })).toBe('active');
    }
  });

  it('روز ۵ تمام شد → transfer (روز ۶ در راه است)', () => {
    expect(nextCycleState({ completedDays: [1, 2, 3, 4, 5], hasEvaluation: false })).toBe('transfer');
  });

  it('روز ۶ تمام شد ولی ارزیابی نشده → transfer', () => {
    expect(
      nextCycleState({ completedDays: [1, 2, 3, 4, 5, 6], hasEvaluation: false })
    ).toBe('transfer');
  });

  it('روز ۶ تمام شد و ارزیابی ثبت شد → evaluated (بین ۶ و ۷)', () => {
    expect(
      nextCycleState({ completedDays: [1, 2, 3, 4, 5, 6], hasEvaluation: true })
    ).toBe('evaluated');
  });

  it('هر ۷ روز تمام شد → closing (و بستن آن closed می‌کند)', () => {
    expect(
      nextCycleState({
        completedDays: [1, 2, 3, 4, 5, 6, 7],
        hasEvaluation: true,
      })
    ).toBe('closing');
  });

  it('انتقال فقط به جلو مجاز است', () => {
    expect(canAdvanceCycleState('planned', 'active')).toBe(true);
    expect(canAdvanceCycleState('transfer', 'evaluated')).toBe(true);
    expect(canAdvanceCycleState('active', 'active')).toBe(true);
    expect(canAdvanceCycleState('evaluated', 'transfer')).toBe(false);
    expect(canAdvanceCycleState('closed', 'active')).toBe(false);
  });
});
