/**
 * i18n — راه‌اندازی i18next برای اپ موبایل.
 *
 * ترجمه‌ها از `packages/shared/src/locales` می‌آیند (منبع مشترک با وب) تا
 * متن‌ها در دو جا واگرا نشوند.
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { I18nManager } from 'react-native';
import { locales, localeCodes, rtlLocaleCodes } from '@llwa/shared/locales';
import { UI_LANGUAGE_KEY, getString, setString } from '../storage/local';

export type UiLanguage = 'fa' | 'en' | 'ar' | 'tr' | 'ru';

export function isRtlLanguage(language: string): boolean {
  return (rtlLocaleCodes as readonly string[]).includes(language);
}

export function isSupportedUiLanguage(code: string | null | undefined): code is UiLanguage {
  return Boolean(code) && (localeCodes as string[]).includes(String(code));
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
 * ترتیب: ذخیره‌شده → زبان دستگاه (اگر ترجمه داریم) → پیش‌فرض فارسی.
 * بدون این، کاربر انگلیسی‌زبان اپ را با رابط فارسی و چیدمان راست‌به‌چپ
 * می‌دید.
 */
export async function resolveInitialLanguage(): Promise<UiLanguage> {
  const saved = await getString(UI_LANGUAGE_KEY);
  if (isSupportedUiLanguage(saved)) return saved;

  try {
    const device = Intl.DateTimeFormat().resolvedOptions().locale;
    const base = String(device ?? '').split('-')[0];
    if (isSupportedUiLanguage(base)) return base;
  } catch {
    /* ignore */
  }

  return 'fa';
}

/** ذخیرهٔ زبان انتخاب‌شده (برای اجراهای بعدی) */
export async function persistUiLanguage(language: UiLanguage): Promise<void> {
  await setString(UI_LANGUAGE_KEY, language);
}

/** آیا کاربر قبلاً زبان رابط را انتخاب کرده است؟ */
export async function hasChosenUiLanguage(): Promise<boolean> {
  return isSupportedUiLanguage(await getString(UI_LANGUAGE_KEY));
}

let initialized = false;

export async function setupI18n(initialLanguage: UiLanguage = 'fa'): Promise<void> {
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
