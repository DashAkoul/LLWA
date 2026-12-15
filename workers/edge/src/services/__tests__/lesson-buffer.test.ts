import { describe, expect, it } from 'vitest';
import { LESSON_BUFFER_AHEAD, nextLessonDays } from '../lesson-buffer';

describe('nextLessonDays — بافر ۲ درس جلوتر (C10)', () => {
  it('بافر ۲ درس است', () => {
    expect(LESSON_BUFFER_AHEAD).toBe(2);
  });

  it('پس از روز ۱ → روزهای ۲ و ۳', () => {
    expect(nextLessonDays(1)).toEqual([2, 3]);
  });

  it('پس از روز ۵ → روزهای ۶ و ۷', () => {
    expect(nextLessonDays(5)).toEqual([6, 7]);
  });

  it('پس از روز ۶ → فقط روز ۷ (از سقف چرخه رد نمی‌شود)', () => {
    expect(nextLessonDays(6)).toEqual([7]);
  });

  it('پس از روز ۷ → خالی', () => {
    expect(nextLessonDays(7)).toEqual([]);
  });

  it('ورودی نامعتبر → خالی', () => {
    expect(nextLessonDays(0)).toEqual([]);
    expect(nextLessonDays(-3)).toEqual([]);
    expect(nextLessonDays(Number.NaN)).toEqual([]);
  });

  it('سقف چرخهٔ دلخواه رعایت می‌شود', () => {
    expect(nextLessonDays(1, 3)).toEqual([2, 3]);
    expect(nextLessonDays(2, 3)).toEqual([3]);
  });
});
