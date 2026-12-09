import { describe, expect, it } from 'vitest';
import { nextContentStatus } from '../content';

/**
 * قفل کردن مسیر بازبینی محتوا (فاز ۱).
 *
 * ⚠️ نسخهٔ `published` تغییرناپذیر است: هیچ تصمیمی نباید آن را به حالت
 * قبل برگرداند. باید با ماشین حالت `@llwa/shared/curriculum` هماهنگ بماند.
 */
describe('content review transitions', () => {
  it('advances draft → validating → approved → published', () => {
    expect(nextContentStatus('draft', 'approved')).toBe('validating');
    expect(nextContentStatus('validating', 'approved')).toBe('approved');
    expect(nextContentStatus('approved', 'approved')).toBe('published');
  });

  it('blocks any non-terminal status', () => {
    for (const from of ['draft', 'validating', 'approved', 'published'] as const) {
      expect(nextContentStatus(from, 'blocked')).toBe('blocked');
    }
  });

  it('never moves published, deprecated or blocked backwards', () => {
    expect(nextContentStatus('published', 'approved')).toBeNull();
    expect(nextContentStatus('deprecated', 'approved')).toBeNull();
    expect(nextContentStatus('blocked', 'approved')).toBeNull();
    expect(nextContentStatus('deprecated', 'blocked')).toBeNull();
    expect(nextContentStatus('blocked', 'blocked')).toBeNull();
  });
});
