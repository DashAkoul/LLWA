/**
 * i18n — راه‌اندازی i18next برای اپ موبایل.
 *
 * ترجمه‌ها از `packages/shared/src/locales` می‌آیند (منبع مشترک با وب) تا
 * متن‌ها در دو جا واگرا نشوند.
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { I18nManager } from 'react-native';
import { LANGUAGE_CATALOG } from '@llwa/shared/constants';
import { locales, localeCodes, rtlLocaleCodes } from '@llwa/shared/locales';
import { UI_LANGUAGE_KEY, getString, setString } from '../storage/local';

/**
 * ⚠️ دو مفهوم که نباید قاطی شوند:
 *
 *   • `UiLanguage` — زبان‌هایی که **بستهٔ ترجمهٔ واقعی** دارند (fa/en/ar/tr/ru).
 *     فقط این‌ها کلید معتبر برای `localeCodes` و فایل‌های ترجمه‌اند.
 *   • زبانِ انتخاب‌شده — کاربر می‌تواند از **کل کاتالوگ** (۹۴ زبان) انتخاب
 *     کند؛ بقیه به انگلیسی fallback می‌شوند.
 *
 * نسخهٔ قبل فقط اولی را می‌شناخت، پس اگر کاربر «Deutsch» را انتخاب می‌کرد
 * `hasChosenUiLanguage()` مقدار false برمی‌گرداند و دروازهٔ اپ او را **دوباره**
 * به صفحهٔ انتخاب زبان می‌فرستاد — حلقهٔ بی‌پایان.
 */
export type UiLanguage = 'fa' | 'en' | 'ar' | 'tr' | 'ru';

const RTL_CODES = new Set<string>([...(rtlLocaleCodes as readonly string[]), 'he', 'ur', 'ps', 'ckb', 'sd', 'yi', 'dv']);

export function isRtlLanguage(language: string): boolean {
  return RTL_CODES.has(String(language).split('-')[0] ?? '');
}

/** آیا این زبان بستهٔ ترجمهٔ واقعی دارد؟ (نوع را به `UiLanguage` باریک می‌کند) */
export function isSupportedUiLanguage(code: string | null | undefined): code is UiLanguage {
  return Boolean(code) && (localeCodes as string[]).includes(String(code));
}

/** آیا این کد در کاتالوگ زبان‌ها وجود دارد؟ (مستقل از داشتن ترجمه) */
export function isKnownUiLanguage(code: string | null | undefined): boolean {
  if (!code) return false;
  const base = String(code).split('-')[0];
  return LANGUAGE_CATALOG.some((l) => l.code === base);
}


/**
 * ⚠️ نکتهٔ مهم React Native:
 * برخلاف وب، جهت چیدمان را نمی‌توان در زمان اجرا با `document.dir` عوض
 * کرد. `I18nManager.forceRTL` فقط پس از ری‌استارت اپ اثر می‌کند.
 *
 * پس زبانِ **متن‌ها** فوراً عوض می‌شود، ولی جهت چیدمان از اجرای بعدی.
 * `directionNeedsRestart()` این اختلاف را به UI گزارش می‌دهد.
 */
export function applyDirection(language: string): void {
  const rtl = isRtlLanguage(language);
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
  }
}

/** آیا جهتِ درخواستی با جهتِ فعال فعلی فرق دارد؟ (یعنی ری‌استارت لازم است) */
export function directionNeedsRestart(language: string): boolean {
  return I18nManager.isRTL !== isRtlLanguage(language);
}

/**
 * زبان اولیهٔ اپ.
 *
 * ترتیب: ذخیره‌شده → زبان دستگاه (اگر در کاتالوگ باشد) → پیش‌فرض فارسی.
 * ⚠️ این‌جا `isKnownUiLanguage` چک می‌شود نه `isSupportedUiLanguage`؛
 * وگرنه انتخاب‌های خارج از پنج زبان ترجمه‌شده نادیده گرفته می‌شدند و هر
 * بار از نو صفحهٔ انتخاب زبان می‌آمد.
 */
export async function resolveInitialLanguage(): Promise<string> {
  const saved = await getString(UI_LANGUAGE_KEY);
  if (isKnownUiLanguage(saved)) return String(saved).split('-')[0]!;

  try {
    const device = Intl.DateTimeFormat().resolvedOptions().locale;
    const base = String(device ?? '').split('-')[0];
    if (isKnownUiLanguage(base)) return base;
  } catch {
    /* ignore */
  }

  return 'fa';
}

/** ذخیرهٔ زبان انتخاب‌شده (برای اجراهای بعدی) */
export async function persistUiLanguage(language: string): Promise<void> {
  await setString(UI_LANGUAGE_KEY, language);
}

/** آیا کاربر قبلاً زبان رابط را انتخاب کرده است؟ */
export async function hasChosenUiLanguage(): Promise<boolean> {
  return isKnownUiLanguage(await getString(UI_LANGUAGE_KEY));
}

let initialized = false;

export async function setupI18n(initialLanguage: string = 'fa'): Promise<void> {
  if (initialized) {
    await i18n.changeLanguage(initialLanguage);
    return;
  }
  initialized = true;

  await i18n.use(initReactI18next).init({
    resources: locales,
    lng: initialLanguage,
    fallbackLng: 'en',
    defaultNS: 'translation',
    interpolation: { escapeValue: false },
    returnNull: false,
    compatibilityJSON: 'v4',
  });

  applyDirection(initialLanguage);
  i18n.on('languageChanged', (lng) => applyDirection(lng));
}

export default i18n;
