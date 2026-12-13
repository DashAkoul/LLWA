import { LANGUAGE_CATALOG } from '@llwa/shared/constants';
import { localeCodes } from '@llwa/shared/locales';
import type { LanguageOption } from '../components/LanguagePicker';

/**
 * فهرست زبان‌های رابط کاربری.
 *
 * ── چرا این فایل ────────────────────────────────────────────────────
 * پیش از این هم `welcome.tsx` و هم `onboarding.tsx` از
 * `TARGET_LANGUAGES.filter(l => l.uiTranslated)` استفاده می‌کردند. مشکل:
 * فقط **۵** ورودی در کاتالوگ فلگ `uiTranslated` داشتند و ۸۹ ورودی اصلاً
 * این فیلد را نداشتند → فهرست همیشه ۵ مورد بود، درحالی‌که انتخابگر زبان
 * هدف ۹۴ مورد با جست‌وجو نشان می‌داد. کاربر دقیقاً همین را گزارش کرد.
 *
 * ── سیاست فعلی ─────────────────────────────────────────────────────
 * **کل کاتالوگ** نمایش داده می‌شود (مثل انتخابگر زبان هدف، با جست‌وجو).
 * زبان‌هایی که بستهٔ ترجمهٔ واقعی دارند اول می‌آیند و نشان «کامل» می‌گیرند؛
 * بقیه با نشان `EN` می‌آیند یعنی «رابط فعلاً انگلیسی است». این نشان دادنِ
 * صادقانه است — جای اینکه ۸۹ زبان را پنهان کنیم یا کاربر را با رابط
 * انگلیسی غافلگیر کنیم.
 *
 * ⚠️ اگر بستهٔ ترجمهٔ تازه‌ای به `packages/shared/src/locales` اضافه شد،
 * همین‌جا خودکار «کامل» می‌شود — هیچ لیست دستی‌ای نگه نمی‌داریم.
 */
const TRANSLATED = new Set<string>(localeCodes as readonly string[]);

/** آیا رابط کاربری برای این زبان واقعاً ترجمه شده است؟ */
export function hasFullTranslation(code: string): boolean {
  return TRANSLATED.has(String(code).split('-')[0] ?? '');
}

export interface UiLanguageOption extends LanguageOption {
  /** برچسب کوتاه وضعیت ترجمه — فقط برای زبان‌های ناقص */
  badge?: string;
}

/**
 * کل کاتالوگ، مرتب‌شده: زبان‌های کامل اول (پیش‌فرض پروژه اول)، بعد بقیه
 * بر اساس نام انگلیسی تا ترتیب پایدار و قابل‌جست‌وجو بماند.
 */
export function uiLanguageOptions(): UiLanguageOption[] {
  const all = LANGUAGE_CATALOG as unknown as UiLanguageOption[];
  const full: UiLanguageOption[] = [];
  const partial: UiLanguageOption[] = [];

  for (const l of all) {
    if (hasFullTranslation(l.code)) full.push({ ...l, uiTranslated: true });
    else partial.push({ ...l, uiTranslated: false, badge: 'EN' });
  }

  // فارسی اول (پیش‌فرض پروژه)، بعد انگلیسی، بعد بقیهٔ کامل‌ها الفبایی
  const rank = (code: string) => (code === 'fa' ? 0 : code === 'en' ? 1 : 2);
  full.sort((a, b) => rank(a.code) - rank(b.code) || a.labelEn.localeCompare(b.labelEn));
  partial.sort((a, b) => a.labelEn.localeCompare(b.labelEn));

  return [...full, ...partial];
}
