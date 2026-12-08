/**
 * تست‌های کتابخانهٔ محتوا: چرخهٔ عمر نسخه، نرمال‌سازی/اثر انگشت، حذف تکراری
 * و دروازهٔ اعتبارسنجی محتوای تولیدشده.
 */
import { describe, expect, it } from 'vitest';
import {
  ITEM_CONTENT_TRANSITIONS,
  MAX_CONTEXT_VARIANTS,
  MIN_CONTEXT_VARIANTS,
  TransitionError,
  findDuplicates,
  isServable,
  jaccardSimilarity,
  normalizeText,
  textFingerprint,
  transitionItemContent,
  validateItemContent,
  type ItemContentDraft,
} from '../engine/curriculum/index.js';

function draft(overrides: Partial<ItemContentDraft> = {}): ItemContentDraft {
  return {
    explanation: 'a printed piece of paper that shows you have paid to travel',
    examples: [
      { text: 'I bought a ticket at the station.' },
      { text: 'Show your ticket at the gate.' },
      { text: 'The ticket costs twenty euros.' },
      { text: 'My ticket was for the morning train.' },
      { text: 'She lost her ticket on the way.' },
    ],
    exercises: [{ mode: 'recall_l1_l2', prompt: 'بلیت', answerKey: ['ticket'] }],
    ...overrides,
  };
}

describe('item content lifecycle', () => {
  it('walks draft -> validating -> approved -> published', () => {
    let status = transitionItemContent('draft', 'validating');
    status = transitionItemContent(status, 'approved');
    status = transitionItemContent(status, 'published');
    expect(status).toBe('published');
    expect(isServable(status)).toBe(true);
  });

  it('lets QA block a draft and keeps blocked terminal', () => {
    expect(transitionItemContent('validating', 'blocked')).toBe('blocked');
    expect(() => transitionItemContent('blocked', 'approved')).toThrow(TransitionError);
  });

  it('never goes back from published to approved', () => {
    expect(() => transitionItemContent('published', 'approved')).toThrow(TransitionError);
    expect(transitionItemContent('published', 'deprecated')).toBe('deprecated');
  });

  it('cannot publish without human approval', () => {
    expect(() => transitionItemContent('draft', 'published')).toThrow(TransitionError);
    expect(() => transitionItemContent('validating', 'published')).toThrow(TransitionError);
  });

  it('only published content is servable', () => {
    expect(isServable('approved')).toBe(false);
    expect(isServable('draft')).toBe(false);
    expect(isServable('published')).toBe(true);
    expect(Object.keys(ITEM_CONTENT_TRANSITIONS)).toHaveLength(6);
  });
});

describe('normalization and fingerprints', () => {
  it('ignores case, punctuation and spacing', () => {
    expect(normalizeText('  I bought a TICKET, at the station!  ')).toBe(
      'i bought a ticket at the station'
    );
    expect(textFingerprint('I bought a ticket.')).toBe(textFingerprint('i bought   a ticket'));
  });

  it('separates different sentences', () => {
    expect(textFingerprint('Show your ticket at the gate.')).not.toBe(
      textFingerprint('The ticket costs twenty euros.')
    );
  });

  it('computes lexical overlap', () => {
    expect(jaccardSimilarity.score('a b c', 'a b c')).toBe(1);
    expect(jaccardSimilarity.score('a b', 'c d')).toBe(0);
    expect(jaccardSimilarity.score('', 'c d')).toBe(0);
  });
});

describe('duplicate detection', () => {
  const existing = [
    'I bought a ticket at the station.',
    'Show your ticket at the gate.',
  ];

  it('flags an exact duplicate after normalization', () => {
    const matches = findDuplicates(['i bought a TICKET at the station'], existing, { threshold: 0.8 });
    expect(matches).toHaveLength(1);
    expect(matches[0]?.exact).toBe(true);
    expect(matches[0]?.score).toBe(1);
  });

  it('flags a near duplicate above the threshold', () => {
    const matches = findDuplicates(['I bought a ticket at the station yesterday.'], existing, {
      threshold: 0.6,
    });
    expect(matches[0]?.exact).toBe(false);
    expect(matches[0]?.score).toBeGreaterThanOrEqual(0.6);
  });

  it('leaves genuinely new sentences alone', () => {
    expect(
      findDuplicates(['The restaurant was full that evening.'], existing, { threshold: 0.85 })
    ).toEqual([]);
  });
});

describe('content validation gate', () => {
  it('accepts a well-formed draft', () => {
    expect(validateItemContent(draft())).toEqual([]);
  });

  it('requires 5 to 8 context variants', () => {
    const tooFew = draft({ examples: draft().examples.slice(0, MIN_CONTEXT_VARIANTS - 1) });
    expect(validateItemContent(tooFew).map((issue) => issue.detail)).toContain(
      `need ${MIN_CONTEXT_VARIANTS}-${MAX_CONTEXT_VARIANTS} context variants, got ${
        MIN_CONTEXT_VARIANTS - 1
      }`
    );

    const tooMany = draft({
      examples: Array.from({ length: MAX_CONTEXT_VARIANTS + 1 }, (_, i) => ({
        text: `Sentence number ${i} about a ticket.`,
      })),
    });
    expect(validateItemContent(tooMany).some((issue) => issue.detail.includes('context variants'))).toBe(
      true
    );
  });

  it('rejects an empty explanation and missing answer keys', () => {
    const issues = validateItemContent(
      draft({
        explanation: '   ',
        exercises: [{ mode: 'recall_l1_l2', prompt: 'بلیت', answerKey: [] }],
      })
    );
    expect(issues.some((issue) => issue.detail === 'explanation is empty')).toBe(true);
    expect(issues.some((issue) => issue.detail.includes('answerKey missing'))).toBe(true);
  });

  it('rejects duplicate example texts and empty examples', () => {
    const duplicated = draft({
      examples: [
        { text: 'I bought a ticket.' },
        { text: 'i bought a TICKET' },
        { text: 'Another sentence.' },
        { text: 'One more.' },
        { text: 'And another.' },
      ],
    });
    expect(validateItemContent(duplicated).some((issue) => issue.detail === 'duplicate example texts')).toBe(
      true
    );

    const empty = draft({
      examples: [
        { text: '' },
        { text: 'b' },
        { text: 'c' },
        { text: 'd' },
        { text: 'e' },
      ],
    });
    expect(validateItemContent(empty).some((issue) => issue.detail.includes('text is empty'))).toBe(true);
  });
});
