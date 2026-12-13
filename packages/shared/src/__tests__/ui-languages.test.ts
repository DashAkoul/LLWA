import { describe, it, expect } from 'vitest';
import { LANGUAGE_CATALOG, UI_LANGUAGE_CODES } from '../constants';
import { onboardingRequestSchema, updateProfileSchema } from '../schemas';

/**
 * انتخابگر زبان رابط کاربری **کل** `LANGUAGE_CATALOG` را نشان می‌دهد
 * (۹۴ زبان، ۸۴ کد پایه). اگر یکی از این کدها در `UI_LANGUAGE_CODES`
 * نباشد، کاربر آن زبان را انتخاب می‌کند، صفحهٔ راه‌اندازی با خطای
 * `VALIDATION_ERROR` رد می‌شود و او در حلقهٔ بی‌پایان گیر می‌کند —
 * بدون هیچ پیام قابل‌فهمی.
 *
 * این تست همان ناسازگاری را قبل از انتشار می‌گیرد.
 */

const catalogBaseCodes = Array.from(
  new Set(LANGUAGE_CATALOG.map((l) => String(l.code).split('-')[0]!))
);

describe('UI language catalog ↔ server schema', () => {
  it('every catalog language is accepted by UI_LANGUAGE_CODES', () => {
    const allowed = new Set<string>(UI_LANGUAGE_CODES as readonly string[]);
    const missing = catalogBaseCodes.filter((c) => !allowed.has(c));
    expect(missing).toEqual([]);
  });

  it('onboarding accepts a language that has no translation bundle', () => {
    // `de` هیچ فایل ترجمه‌ای ندارد ولی باید در راه‌اندازی پذیرفته شود؛
    // رابط به انگلیسی برمی‌گردد، ولی ثبت‌نام نباید بشکند.
    const parsed = onboardingRequestSchema.safeParse({
      uiLanguage: 'de',
      targetLanguage: 'en',
      skillLevel: 'ZERO',
      learningGoal: 'TRAVEL',
      dailyMinutes: 20,
    });
    expect(parsed.success).toBe(true);
  });

  it('profile update accepts the same language', () => {
    const parsed = updateProfileSchema.safeParse({ uiLanguage: 'de' });
    expect(parsed.success).toBe(true);
  });

  it('rejects a code that is not a language at all', () => {
    const parsed = onboardingRequestSchema.safeParse({
      uiLanguage: 'xx-not-a-language',
      targetLanguage: 'en',
      skillLevel: 'ZERO',
      learningGoal: 'TRAVEL',
      dailyMinutes: 20,
    });
    expect(parsed.success).toBe(false);
  });

  it('catalog has no duplicate base codes', () => {
    const codes = LANGUAGE_CATALOG.map((l) => String(l.code).split('-')[0]!);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
