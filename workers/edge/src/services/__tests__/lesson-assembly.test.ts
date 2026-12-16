import { describe, expect, it } from 'vitest';
import {
  assembleLessonFromLibrary,
  termFromStableCode,
  unwrapVariantPayloads,
} from '../lesson-assembly';
import type { SkeletonDay } from '../plan-graph';

const day: SkeletonDay = {
  dayNumber: 1,
  kind: 'TEACHING',
  itemCodes: ['en:run:1:1', 'en:walk:1:1'],
  reviewCodes: [],
  transferPrompt: null,
};

const variants = {
  'en:run:1:1': {
    explanation: 'move fast on foot',
    meaningFa: 'دویدن',
    examples: [{ text: 'I run every morning.', gloss: 'من هر صبح میدوم.' }],
    exercises: [],
  },
  'en:walk:1:1': {
    explanation: 'move on foot',
    meaningFa: 'راه رفتن',
    examples: [{ text: 'We walk to school.', gloss: 'ما پیاده به مدرسه میرویم.' }],
    exercises: [],
  },
};

describe('library lesson assembly (S4)', () => {
  it('derives the term from the stable code', () => {
    expect(termFromStableCode('en:run:1:1')).toBe('run');
  });

  it('assembles a complete lesson without any model or I/O', () => {
    const lesson = assembleLessonFromLibrary(day, variants, 'روز اول');
    expect(lesson).not.toBeNull();
    expect(lesson!.part1.items).toHaveLength(2);
    expect(lesson!.part1.items[0]!.term).toBe('run');
    expect(lesson!.part1.items[0]!.example).toBe('I run every morning.');
    expect(lesson!.part2.questions[0]!.linkedTerm).toBe('run');
  });

  it('skips items without a published variant instead of publishing an empty lesson', () => {
    const lesson = assembleLessonFromLibrary(
      { ...day, itemCodes: ['en:missing:1:1'] },
      variants,
      'روز اول'
    );
    expect(lesson).toBeNull();
  });

  /**
   * رگرسیون: `getPublishedVariantsForItems` ردیف `{itemId, version, payload}`
   * می‌دهد نه خود payload. بدون باز کردن، مونتاژ همیشه null می‌شد و مسیر
   * قطعی در سکوت به AI برمی‌گشت.
   */
  it('unwraps repository variant rows before assembling', () => {
    const wrapped = Object.fromEntries(
      Object.entries(variants).map(([code, payload], i) => [
        code,
        { itemId: `id-${i}`, version: 1, payload },
      ])
    );
    expect(assembleLessonFromLibrary(day, wrapped as never, 'روز اول')).toBeNull();
    const lesson = assembleLessonFromLibrary(day, unwrapVariantPayloads(wrapped), 'روز اول');
    expect(lesson).not.toBeNull();
    expect(lesson!.part1.items).toHaveLength(2);
  });

  it('drops malformed rows while unwrapping', () => {
    expect(
      unwrapVariantPayloads({
        'en:a:1:1': { payload: { meaningFa: 'x' } },
        'en:b:1:1': { payload: null },
        'en:c:1:1': { payload: ['not', 'an', 'object'] as never },
      })
    ).toEqual({ 'en:a:1:1': { meaningFa: 'x' } });
  });
});
