import type { Env } from '../types';
import type { ContentRepository } from './repository';
import { decryptProviderKey, encryptProviderKey } from '../lib/provider-vault';

/**
 * تنظیمات پلتفرم که از پنل ادمین کنترل می‌شوند.
 *
 * دو خانواده:
 *   • روش‌های ورود (auth methods)
 *   • درگاه‌های پرداخت / فروشگاه‌ها (store providers)
 *
 * چرا در `app_settings` و نه env؟
 * ──────────────────────────────
 * env یعنی «تغییر = دیپلوی مجدد». ادمین باید بتواند بدون دست‌زدن به کد، یک روش
 * ورود را خاموش کند یا کلید فروشگاه را عوض کند. اما دو قاعدهٔ سخت:
 *
 *   ۱. **رازها هرگز برنمی‌گردند.** توکن فروشگاه با همان
 *      `PROVIDER_ENCRYPTION_KEY` رمز می‌شود و API فقط `hasToken` می‌دهد.
 *   ۲. **env پشتیبان است، نه منبع اصلی.** اگر ردیفی در DB نبود، مقدار env
 *      استفاده می‌شود تا نصب‌های فعلی نشکنند.
 */

// ═════════════════════════════════════════════════════════════════════
// روش‌های ورود
// ═════════════════════════════════════════════════════════════════════

export type AuthMethodKey = 'google' | 'apple' | 'email' | 'phone' | 'demo';

export interface AuthMethodConfig {
  enabled: boolean;
  /** فیلدهای غیرراز هر روش (clientId، آدرس فرستنده، ...) */
  settings: Record<string, string>;
}

export type AuthMethodsMap = Record<AuthMethodKey, AuthMethodConfig>;

interface AuthField {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
}

interface AuthMethodMeta {
  label: string;
  description: string;
  fields: AuthField[];
  /**
   * آیا بک‌اند این روش واقعاً پیاده شده است؟
   * `false` یعنی ادمین می‌تواند پیکربندی کند ولی دکمه در اپ **نمایش داده
   * نمی‌شود** — چون فراخوانی‌اش به خطای «پیاده‌نشده» می‌رسد.
   */
  implemented: boolean;
}

export const AUTH_METHOD_META: Record<AuthMethodKey, AuthMethodMeta> = {
  google: {
    label: 'ورود با گوگل',
    description:
      'Google Sign-In روی اپ موبایل؛ سرور امضای ID token را با JWKS گوگل بررسی می‌کند. ' +
      'حداقل «Web Client ID» لازم است (از Google Cloud Console → Credentials → OAuth client).',
    implemented: true,
    fields: [
      {
        key: 'webClientId',
        label: 'Web Client ID',
        placeholder: '1234567890-xxxx.apps.googleusercontent.com',
        hint:
          'شناسهٔ کلاینت وب (نوع Web application). اپ موبایل همین را از auth-config می‌گیرد و ' +
          'سرور هم آن را در فهرست audience های مجاز idToken می‌پذیرد.',
      },
      {
        key: 'androidClientId',
        label: 'Android Client ID (اختیاری)',
        placeholder: '1234567890-yyyy.apps.googleusercontent.com',
        hint: 'کلاینت اندروید با package `ir.infolange.llwa` و اثرانگشت SHA-1 کیستور انتشار.',
      },
      {
        key: 'iosClientId',
        label: 'iOS Client ID (اختیاری)',
        placeholder: '1234567890-zzzz.apps.googleusercontent.com',
        hint: 'کلاینت iOS؛ برای iOS تغییر app.json (iosUrlScheme) و بیلد مجدد لازم است.',
      },
      {
        key: 'note',
        label: 'یادداشت',
        placeholder: 'مثلاً: کلاینت اصلی اندروید',
      },
    ],
  },
  apple: {
    label: 'ورود با Apple',
    description: 'Sign in with Apple — نیازمند Sign in with Apple ID و سرویس شناسهٔ اپل.',
    implemented: false,
    fields: [
      { key: 'serviceId', label: 'Service ID', placeholder: 'ir.infolange.app.web' },
      { key: 'teamId', label: 'Team ID', placeholder: 'ABCDE12345' },
      { key: 'keyId', label: 'Key ID', placeholder: 'XYZ9876543' },
    ],
  },
  email: {
    label: 'ورود با ایمیل (رمز عبور)',
    description:
      'ثبت‌نام و ورود با ایمیل و رمز عبور. رمز با PBKDF2-SHA256 هش می‌شود و هرگز ' +
      'به‌صورت خام ذخیره یا در پاسخ‌ها برگردانده نمی‌شود. حداقل طول رمز ۸ کاراکتر است.',
    implemented: true,
    fields: [
      {
        key: 'note',
        label: 'یادداشت',
        placeholder: 'مثلاً: فعال برای همه کاربران',
      },
    ],
  },
  phone: {
    label: 'ورود با شمارهٔ موبایل (OTP)',
    description: 'ارسال پیامک کد تأیید؛ نیازمند پنل پیامکی و اعتبار.',
    implemented: false,
    fields: [
      { key: 'smsProvider', label: 'سرویس پیامک', placeholder: 'kavenegar / sms.ir' },
      { key: 'senderNumber', label: 'شمارهٔ فرستنده', placeholder: '10008445' },
      { key: 'codeTtlMinutes', label: 'اعتبار کد (دقیقه)', placeholder: '2' },
    ],
  },
  demo: {
    label: 'ورود آزمایشی (Demo)',
    description: 'ساخت کاربر تست بدون گوگل — فقط برای آزمون و انتشارنیافته.',
    implemented: true,
    fields: [],
  },
};

const AUTH_DEFAULTS: AuthMethodsMap = {
  google: { enabled: true, settings: {} },
  apple: { enabled: false, settings: {} },
  email: { enabled: true, settings: {} },
  phone: { enabled: false, settings: {} },
  demo: { enabled: false, settings: {} },
};

const AUTH_KEYS = Object.keys(AUTH_DEFAULTS) as AuthMethodKey[];

/**
 * فهرست clientId های مجاز گوگل.
 *
 * دو منبع دارد: secret محیطی `GOOGLE_CLIENT_IDS` (با کاما جدا) و شناسه‌هایی
 * که ادمین در پنل وارد کرده (`webClientId`/`androidClientId`/`iosClientId`).
 * تکراری‌ها حذف می‌شوند تا idToken یک‌بار بررسی شود.
 */
export function googleClientIdsFrom(
  env: Env,
  settings?: Record<string, string>
): string[] {
  const raw = [
    ...(env.GOOGLE_CLIENT_IDS ?? '').split(','),
    settings?.webClientId ?? '',
    settings?.androidClientId ?? '',
    settings?.iosClientId ?? '',
  ];
  const out: string[] = [];
  for (const part of raw) {
    const id = part.trim();
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** آیا این روش از نظر زیرساخت قابل استفاده است؟ */
export function isAuthMethodAvailable(
  env: Env,
  key: AuthMethodKey,
  settings?: Record<string, string>
): boolean {
  switch (key) {
    case 'google':
      return googleClientIdsFrom(env, settings).length > 0;
    case 'email':
      // بک‌اند ایمیل به سرویس بیرونی وابسته نیست (هش محلی + جدول users)
      return true;
    case 'demo':
      return String(env.DEMO_MODE ?? 'false') === 'true';
    default:
      // Apple / موبایل: بک‌اند پیاده نشده
      return false;
  }
}

/**
 * ردیف ذخیره‌شده را به مدل کامل تبدیل می‌کند.
 *
 * ⚠️ نکتهٔ ظریف: اگر برای یک روش **هیچ ردیفی** در DB نباشد (نصب تازه)،
 * پیش‌فرض از **env** می‌آید، نه `false`. وگرنه روی نصب تازه همهٔ روش‌ها
 * خاموش‌اند و اپ با صفر دکمهٔ ورود باز می‌شود — یعنی کاربر اصلاً نمی‌تواند
 * وارد شود. (این باگ روی نسخهٔ منتشرشده دیده شد.)
 */
function normalizeAuth(raw: unknown, env?: Env): AuthMethodsMap {
  const out: AuthMethodsMap = JSON.parse(JSON.stringify(AUTH_DEFAULTS));
  // پیش‌فرض‌ها را با دسترس‌پذیری env هم‌تراز کن
  if (env) {
    for (const key of AUTH_KEYS) {
      out[key].enabled = isAuthMethodAvailable(env, key);
    }
  }
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const key of AUTH_KEYS) {
    const item = obj[key];
    // ردیف غایب → همان پیش‌فرض env بالا دست‌نخورده می‌ماند
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    out[key].enabled = rec.enabled === true;
    const settings = rec.settings;
    if (settings && typeof settings === 'object') {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(settings as Record<string, unknown>)) {
        if (typeof v === 'string' && v.length <= 300) clean[k] = v;
      }
      out[key].settings = clean;
    }
  }
  return out;
}

export async function getAuthMethods(
  r: ContentRepository,
  env?: Env
): Promise<AuthMethodsMap> {
  return normalizeAuth(await r.getSetting<unknown>('auth_methods'), env);
}

/** نسخهٔ مدیریتی: همهٔ روش‌ها + وضعیت دسترس‌پذیری + فیلدها */
export async function adminAuthMethods(
  env: Env,
  r: ContentRepository
): Promise<Record<string, unknown>[]> {
  const current = await getAuthMethods(r, env);
  return AUTH_KEYS.map((key) => {
    const meta = AUTH_METHOD_META[key];
    const available = isAuthMethodAvailable(env, key, current[key].settings);
    return {
      key,
      label: meta.label,
      description: meta.description,
      implemented: meta.implemented,
      available,
      enabled: current[key].enabled,
      settings: current[key].settings,
      fields: meta.fields,
      /** روشن است ولی در اپ دیده نمی‌شود — باید در پنل هشدار بدهیم */
      activeInApp: current[key].enabled && available,
    };
  });
}

/**
 * نسخهٔ عمومی برای اپ: فقط روش‌هایی که هم روشن‌اند هم کار می‌کنند.
 *
 * برای گوگل، `settings.webClientId` و `settings.iosClientId` هم برمی‌گردد تا
 * اپ بدون بیلد مجدد (و بدون .env) بتواند GoogleSignin را در زمان اجرا
 * پیکربندی کند. این مقادیر عمومی‌اند (در باینری اپ هم قرار می‌گیرند) و راز
 * نیستند.
 */
export async function publicAuthMethods(env: Env, r: ContentRepository) {
  const current = await getAuthMethods(r, env);
  const methods = AUTH_KEYS.filter(
    (key) => current[key].enabled && isAuthMethodAvailable(env, key, current[key].settings)
  ).map((key) => {
    const base: { key: AuthMethodKey; label: string; settings?: Record<string, string> } = {
      key,
      label: AUTH_METHOD_META[key].label,
    };
    if (key === 'google') {
      const envFirst = (env.GOOGLE_CLIENT_IDS ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)[0];
      base.settings = {
        webClientId: current.google.settings.webClientId?.trim() || envFirst || '',
        iosClientId: current.google.settings.iosClientId?.trim() || '',
      };
    }
    return base;
  });
  return { methods, demoMode: methods.some((m) => m.key === 'demo') };
}

export async function setAuthMethod(
  env: Env,
  r: ContentRepository,
  method: AuthMethodKey,
  enabled: boolean,
  settings: Record<string, string>
): Promise<AuthMethodsMap> {
  const current = await getAuthMethods(r, env);
  current[method] = { enabled, settings };
  await r.saveSetting('auth_methods', current, 'روش‌های ورود فعال (پنل ادمین)');
  return current;
}

// ═════════════════════════════════════════════════════════════════════
// فروشگاه‌ها و درگاه‌های پرداخت
// ═════════════════════════════════════════════════════════════════════

export type StoreProviderKey = 'bazaar' | 'myket' | 'zarinpal' | 'manualReceipt';

export interface StoreProviderConfig {
  enabled: boolean;
  packageName: string;
  verifyUrl: string;
  /** ciphertext — هرگز به کلاینت نمی‌رود */
  apiTokenEnc: string;
  merchantId: string;
  note: string;
}

export type StoreConfigMap = Record<StoreProviderKey, StoreProviderConfig>;

interface StoreField {
  /** `apiToken` فقط نوشته می‌شود و در پاسخ‌ها بازنمی‌گردد. */
  key: keyof StoreProviderConfig | 'apiToken';
  label: string;
  placeholder?: string;
  secret?: boolean;
  hint?: string;
}

interface StoreMeta {
  label: string;
  description: string;
  fields: StoreField[];
  implemented: boolean;
}

export const STORE_META: Record<StoreProviderKey, StoreMeta> = {
  bazaar: {
    label: 'کافه‌بازار',
    description: 'خرید درون‌برنامه‌ای؛ اعطای اشتراک فقط بعد از تأیید سمت سرور.',
    implemented: true,
    fields: [
      { key: 'packageName', label: 'نام پکیج', placeholder: 'ir.infolange.app' },
      { key: 'verifyUrl', label: 'آدرس تأیید خرید', placeholder: 'https://…' },
      { key: 'apiToken', label: 'توکن API', secret: true },
      { key: 'note', label: 'یادداشت' },
    ],
  },
  myket: {
    label: 'مایکت',
    description: 'خرید درون‌برنامه‌ای مایکت با همان الگوی تأیید سرور.',
    implemented: true,
    fields: [
      { key: 'packageName', label: 'نام پکیج', placeholder: 'ir.infolange.app' },
      { key: 'verifyUrl', label: 'آدرس تأیید خرید', placeholder: 'https://…' },
      { key: 'apiToken', label: 'توکن دسترسی', secret: true },
      { key: 'note', label: 'یادداشت' },
    ],
  },
  zarinpal: {
    label: 'زرین‌پال',
    description: 'درگاه بانکی — پرداخت ریالی مستقیم (بک‌اند پیاده نشده).',
    implemented: false,
    fields: [
      { key: 'merchantId', label: 'Merchant ID', placeholder: 'xxxxxxxx-xxxx-…' },
      { key: 'note', label: 'یادداشت' },
    ],
  },
  manualReceipt: {
    label: 'رسید دستی (کارت به کارت)',
    description: 'کاربر رسید می‌فرستد و ادمین تأیید می‌کند.',
    implemented: true,
    fields: [{ key: 'note', label: 'توضیح برای کاربر', placeholder: 'شماره کارت و شرایط' }],
  },
};

const STORE_DEFAULTS: StoreConfigMap = {
  bazaar: { enabled: false, packageName: '', verifyUrl: '', apiTokenEnc: '', merchantId: '', note: '' },
  myket: { enabled: false, packageName: '', verifyUrl: '', apiTokenEnc: '', merchantId: '', note: '' },
  zarinpal: { enabled: false, packageName: '', verifyUrl: '', apiTokenEnc: '', merchantId: '', note: '' },
  manualReceipt: { enabled: false, packageName: '', verifyUrl: '', apiTokenEnc: '', merchantId: '', note: '' },
};

const STORE_KEYS = Object.keys(STORE_DEFAULTS) as StoreProviderKey[];

function normalizeStore(raw: unknown): StoreConfigMap {
  const out: StoreConfigMap = JSON.parse(JSON.stringify(STORE_DEFAULTS));
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const key of STORE_KEYS) {
    const item = obj[key];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const str = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 2000) : '');
    out[key] = {
      enabled: rec.enabled === true,
      packageName: str(rec.packageName),
      verifyUrl: str(rec.verifyUrl),
      apiTokenEnc: str(rec.apiTokenEnc),
      merchantId: str(rec.merchantId),
      note: str(rec.note),
    };
  }
  return out;
}

export async function getStoreConfig(r: ContentRepository): Promise<StoreConfigMap> {
  return normalizeStore(await r.getSetting<unknown>('store_providers'));
}

/** آیا این درگاه آمادهٔ استفاده است؟ (روشن + داده‌های لازم) */
export function isStoreProviderReady(key: StoreProviderKey, cfg: StoreProviderConfig): boolean {
  if (!cfg.enabled) return false;
  switch (key) {
    case 'bazaar':
    case 'myket':
      return Boolean(cfg.verifyUrl && cfg.apiTokenEnc);
    case 'zarinpal':
      return Boolean(cfg.merchantId);
    case 'manualReceipt':
      return true;
    default:
      return false;
  }
}

/**
 * اعتبارنامهٔ واقعی برای تأیید خرید.
 *
 * اول DB، بعد env. توکن رمزگشایی می‌شود و **فقط داخل Worker** می‌ماند.
 */
export async function resolveStoreCredentials(
  env: Env,
  r: ContentRepository,
  provider: 'bazaar' | 'myket'
): Promise<{ url: string; token: string } | null> {
  const cfg = (await getStoreConfig(r))[provider];

  if (cfg.enabled && cfg.verifyUrl && cfg.apiTokenEnc) {
    let token = '';
    try {
      token = env.PROVIDER_ENCRYPTION_KEY
        ? ((await decryptProviderKey(cfg.apiTokenEnc, env.PROVIDER_ENCRYPTION_KEY)) ?? '')
        : '';
    } catch {
      token = '';
    }
    if (token) return { url: cfg.verifyUrl, token };
  }

  // پشتیبان: متغیرهای محیطی
  const envUrl = provider === 'bazaar' ? env.BAZAAR_VERIFY_URL : env.MYKET_VERIFY_URL;
  const envToken = provider === 'bazaar' ? env.BAZAAR_API_TOKEN : env.MYKET_API_TOKEN;
  if (envUrl && envToken) return { url: envUrl, token: envToken };

  return null;
}

/** نسخهٔ عمومی: فقط بولین‌ها — هیچ رازی برنمی‌گردد */
export async function publicPaymentMethods(env: Env, r: ContentRepository) {
  const cfg = await getStoreConfig(r);
  const bazaar = await resolveStoreCredentials(env, r, 'bazaar');
  const myket = await resolveStoreCredentials(env, r, 'myket');
  return {
    bazaar: Boolean(bazaar),
    myket: Boolean(myket),
    zarinpal: isStoreProviderReady('zarinpal', cfg.zarinpal),
    adminReceipt: isStoreProviderReady('manualReceipt', cfg.manualReceipt),
    telegramStars: false,
  };
}

/** نسخهٔ مدیریتی: بدون راز، فقط نشانهٔ وجود توکن */
export async function adminStoreSettings(env: Env, r: ContentRepository) {
  const cfg = await getStoreConfig(r);
  return STORE_KEYS.map((key) => {
    const item = cfg[key];
    const meta = STORE_META[key];
    return {
      key,
      label: meta.label,
      description: meta.description,
      implemented: meta.implemented,
      enabled: item.enabled,
      ready: isStoreProviderReady(key, item),
      packageName: item.packageName,
      verifyUrl: item.verifyUrl,
      merchantId: item.merchantId,
      note: item.note,
      hasToken: Boolean(item.apiTokenEnc),
      /** فقط یک ماسک — طول یا پیشوند توکن لو نمی‌رود */
      tokenHint: item.apiTokenEnc ? '••••••••' : '',
      /**
       * ⚠️ `apiToken` و `apiTokenEnc` عمداً حذف می‌شوند: پنل یک فیلد
       * `type="password"` اختصاصی و فقط-نوشتنی برای توکن رندر می‌کند. اگر
       * این‌جا بماند، یک ورودی متنی دوم هم کنارش ساخته می‌شود که مقدارش
       * هرگز ارسال نمی‌شود — یعنی فیلدی که کار نمی‌کند ولی به نظر می‌رسد کار می‌کند.
       */
      fields: meta.fields.filter((f) => f.key !== 'apiTokenEnc' && f.key !== 'apiToken'),
    };
  });
}

export async function setStoreProvider(
  env: Env,
  r: ContentRepository,
  key: StoreProviderKey,
  patch: {
    enabled?: boolean;
    packageName?: string;
    verifyUrl?: string;
    merchantId?: string;
    note?: string;
    apiToken?: string;
    clearToken?: boolean;
  }
): Promise<void> {
  const cfg = await getStoreConfig(r);
  const current = cfg[key];

  let apiTokenEnc = current.apiTokenEnc;
  if (patch.clearToken) {
    apiTokenEnc = '';
  } else if (patch.apiToken) {
    if (!env.PROVIDER_ENCRYPTION_KEY) {
      throw new Error('PROVIDER_ENCRYPTION_KEY is not configured — cannot store token');
    }
    apiTokenEnc = await encryptProviderKey(patch.apiToken, env.PROVIDER_ENCRYPTION_KEY);
  }

  cfg[key] = {
    ...current,
    enabled: patch.enabled ?? current.enabled,
    packageName: patch.packageName ?? current.packageName,
    verifyUrl: patch.verifyUrl ?? current.verifyUrl,
    merchantId: patch.merchantId ?? current.merchantId,
    note: patch.note ?? current.note,
    apiTokenEnc,
  };

  await r.saveSetting('store_providers', cfg, 'درگاه‌های پرداخت (پنل ادمین)');
}
