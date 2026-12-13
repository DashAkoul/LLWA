/**
 * ذخیره‌سازی محلی — پایهٔ کارکرد آفلاین.
 *
 * چرا AsyncStorage و نه SecureStore؟
 * ────────────────────────────────────
 * SecureStore برای رازهاست (توکن) و روی اندروید سقف اندازه و هزینهٔ رمزنگاری
 * دارد. پروفایل و کشِ دادهٔ صفحه‌ها راز نیستند؛ فقط باید بین دو اجرا بمانند.
 *
 * ⚠️ هیچ‌کدام از این توابع نبند: اگر ذخیره‌سازی در دسترس نبود، اپ باید
 * مثل قبل کار کند (فقط هر بار از سرور بخواند)، نه اینکه کرش کند.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

/** آخرین پروفایل شناخته‌شدهٔ کاربر — برای بوت آفلاین */
export const PROFILE_KEY = 'llwa.cache.profile';
/**
 * زمان نوشتن پروفایل (ms).
 *
 * ⚠️ برای «چقدر تازه است؟» لازم است. بدون آن، بوت مجبور بود برای اطمینان از
 * تازگی همیشه `me` را صدا بزند — یک درخواست اضافه در **هر** باز کردن اپ.
 */
export const PROFILE_AT_KEY = 'llwa.cache.profileAt';
/** کش دادهٔ صفحه‌ها (React Query) */
export const QUERY_CACHE_KEY = 'llwa.cache.queries';
/** زبان رابط انتخاب‌شده در اولین اجرا */
export const UI_LANGUAGE_KEY = 'llwa.ui.language';

export async function getJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* فضا تمام شد یا storage در دسترس نیست — بی‌صدا رد شو */
  }
}

export async function getString(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
}

export async function setString(key: string, value: string | null): Promise<void> {
  try {
    if (value === null) await AsyncStorage.removeItem(key);
    else await AsyncStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export async function removeKey(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
