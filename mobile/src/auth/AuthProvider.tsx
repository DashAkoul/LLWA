/**
 * AuthProvider — مدیریت نشست با ورود گوگل.
 *
 * جریان کار:
 *   ۱. کاربر دکمهٔ «ورود با گوگل» را می‌زند.
 *   ۲. Google Sign-In یک `idToken` می‌دهد (کتابخانهٔ نیتیو).
 *   ۳. ما آن را به `auth-google` می‌فرستیم؛ سرور امضا را با JWKS گوگل
 *      بررسی می‌کند و JWT خودمان را می‌دهد.
 *   ۴. JWT در SecureStore ذخیره می‌شود (Keychain / Keystore).
 *
 * ⚠️ ما هیچ‌وقت به پروفایل برنگشتی از گوگل در سمت کلاینت اعتماد نمی‌کنیم
 * برای ساخت حساب؛ فقط idToken می‌فرستیم و پروفایل را از پاسخ سرور
 * می‌گیریم.
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { api, loadToken, saveToken, setReauthHandler, ApiError } from '../api';
import type { UserProfile } from '../api';
import {
  PROFILE_AT_KEY,
  PROFILE_KEY,
  getJson,
  getString,
  removeKey,
  setJson,
  setString,
} from '../storage/local';

const WEB_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const IOS_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? '';

/**
 * ⚠️ MVP: ورود آزمایشی بدون Google.
 *
 * تا وقتی Google Cloud Console پیکربندی نشده، با `EXPO_PUBLIC_DEMO_MODE=true`
 * دکمهٔ ورود یک کاربر آزمایشی می‌سازد (هر دستگاه یک کاربر جدا). برای انتشار
 * واقعی این پرچم را خاموش کنید.
 */
const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';

const DEVICE_ID_KEY = 'llwa.demo.device';

/**
 * تا این مدت، پروفایلِ کش‌شده «تازه» شمرده می‌شود و بوت **هیچ درخواستی**
 * نمی‌فرستد.
 *
 * ⚠️ چرا لازم است: پیش از این هر باز کردن اپ یک `me` می‌فرستاد، حتی اگر
 * کاربر ۳۰ ثانیه پیش اپ را بسته بود. برای برنامه‌ای که «تا جای امکان آفلاین»
 * کار می‌کند، این یعنی هر اجرا وابسته به شبکه و یک درخواست بی‌مصرف روی
 * سرور. ۳۰ دقیقه هم تازگی را نگه می‌دارد، هم بار سرور را کم می‌کند.
 */
const PROFILE_FRESH_MS = 30 * 60 * 1000;

/** ذخیرهٔ پروفایل + زمان نوشتنش (پایهٔ تصمیم «تازه است یا نه»). */
function cacheProfile(user: UserProfile): void {
  setJson(PROFILE_KEY, user);
  setString(PROFILE_AT_KEY, String(Date.now()));
}

export type AuthStatus =
  | 'loading'
  | 'signed-out'
  | 'signed-in'
  | 'needs-onboarding'
  | 'error';

interface AuthContextValue {
  status: AuthStatus;
  user: UserProfile | null;
  error: string | null;
  /** آیا ورود گوگل روی این بیلد پیکربندی شده است؟ */
  configured: boolean;
  /**
   * true یعنی پروفایل از کش محلی آمده و سرور در دسترس نبوده است.
   * ⚠️ این حالت **نشست را باطل نمی‌کند** — کاربر نباید با یک قطعی شبکه
   * از حساب خارج شود.
   */
  offline: boolean;
  /** true یعنی نشست ساخته شد؛ false یعنی انصراف یا خطا. */
  signIn: (method?: string) => Promise<boolean>;
  /**
   * ورود/ثبت‌نام با ایمیل و رمز عبور.
   * mode='register' حساب می‌سازد، mode='login' وارد حساب موجود می‌شود.
   */
  signInWithEmail: (
    email: string,
    password: string,
    mode: 'login' | 'register'
  ) => Promise<boolean>;
  signOut: () => Promise<void>;
  /** پس از تغییر پروفایل/آنبوردینگ، کاربر را تازه می‌کند */
  refreshUser: () => Promise<void>;
  setUser: (user: UserProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const bootstrapped = useRef(false);
  /**
   * آخرین روشی که کاربر با آن وارد شد — re-auth بیصدا روی 401 باید همان
   * روش را تکرار کند. دمو همیشه همان deviceId را پس میدهد، پس کاربر جدا
   * ساخته نمیشود.
   */
  const lastMethodRef = useRef<string>(DEMO_MODE ? 'demo' : 'google');
  /**
   * تنظیمات گوگل در زمان اجرا.
   *
   * ⚠️ قبلاً `webClientId` فقط از `.env` بیلد می‌آمد؛ APK ساخته‌شده در CI
   * هیچ .env ندارد و ورود گوگل همیشه «پیکربندی نشده» بود. حالا ادمین
   * شناسه‌ها را در پنل وارد می‌کند و اپ از `auth-config` می‌خواند. env فقط
   * پشتیبان است.
   */
  const googleCredsRef = useRef<{ webClientId: string; iosClientId: string }>({
    webClientId: WEB_CLIENT_ID,
    iosClientId: IOS_CLIENT_ID,
  });
  const [googleReady, setGoogleReady] = useState<boolean>(Boolean(WEB_CLIENT_ID));

  const configured = DEMO_MODE || googleReady;

  // ── خواندن تنظیمات ورود از سرور (یک‌بار) ──────────────────────────
  useEffect(() => {
    let alive = true;
    api
      .authConfig()
      .then((res) => {
        if (!alive) return;
        const g = res.methods?.find((m) => m.key === 'google');
        if (!g) return;
        const webClientId = g.settings?.webClientId?.trim() || WEB_CLIENT_ID;
        const iosClientId = g.settings?.iosClientId?.trim() || IOS_CLIENT_ID;
        if (webClientId) {
          googleCredsRef.current = { webClientId, iosClientId };
          setGoogleReady(true);
        }
      })
      .catch(() => {
        /* آفلاین — همان env پشتیبان می‌ماند */
      });
    return () => {
      alive = false;
    };
  }, []);

  /** پیکربندی کتابخانهٔ گوگل با شناسه‌های تازه‌ترین تنظیمات */
  const configureGoogle = useCallback(() => {
    const creds = googleCredsRef.current;
    if (!creds.webClientId) return false;
    GoogleSignin.configure({
      webClientId: creds.webClientId,
      iosClientId: creds.iosClientId || undefined,
      offlineAccess: false,
      // ⚠️ اگر true باشد، کاربر هر بار باید انتخاب کند؛ برای اپ آموزشی
      // تجربهٔ روان‌تر بهتر است
      forceCodeForRefreshToken: false,
    });
    return true;
  }, []);

  /**
   * ورود با روش انتخابشده و تبادل توکن (گوگل یا آزمایشی).
   * هم برای ورود اولیه و هم برای re-auth بیصدا استفاده میشود.
   * ⚠️ دکمهٔ دمو از auth-config سرور میآید، نه پرچم بیلد: APK ساختهشده
   * روی GitHub هیچ .env محلی ندارد، پس EXPO_PUBLIC_DEMO_MODE خاموش است.
   */
  const performSignIn = useCallback(
    async (
      silent: boolean,
      method: string
    ): Promise<{ token: string; user: UserProfile } | null> => {
      // ── مسیر MVP: بدون گوگل ────────────────────────────────────
      if (method === 'demo') {
        const deviceId = await getOrCreateDeviceId();
        const session = await api.authDemo(deviceId);
        await saveToken(session.token);
        setError(null);
        return { token: session.token, user: session.user };
      }

      // کاربر ایمیل/رمز برای re-auth بی‌صدا رمز را ذخیره نمی‌کنیم → null
      if (method === 'email') {
        return null;
      }

      if (!configureGoogle()) {
        setError('GOOGLE_CLIENT_ID_MISSING');
        return null;
      }

      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: !silent });

      // اگر نشست قبلی گوگل هنوز هست، اول پاک کن تا انتخاب حساب بیاید
      if (!silent) {
        try {
          await GoogleSignin.signOut();
        } catch {
          /* نشست نداشت — مهم نیست */
        }
      }

      const response = await GoogleSignin.signIn();
      if (!isSuccessResponse(response)) {
        // کاربر انصراف داد
        return null;
      }

      const idToken =
        response.data.idToken ??
        // برخی نسخه‌ها توکن را در سطح بالا برمی‌گردانند
        (response as unknown as { idToken?: string }).idToken ??
        null;

      if (!idToken) {
        throw new Error('GOOGLE_NO_ID_TOKEN');
      }

      const session = await api.authGoogle(idToken);
      await saveToken(session.token);
      setError(null);
      return { token: session.token, user: session.user };
    },
    [configureGoogle]
  );

  // ── ورود/ثبت‌نام با ایمیل و رمز ─────────────────────────────────
  const signInWithEmail = useCallback(
    async (email: string, password: string, mode: 'login' | 'register'): Promise<boolean> => {
      const normalized = email.trim().toLowerCase();
      lastMethodRef.current = 'email';
      setError(null);
      setStatus('loading');
      try {
        const session =
          mode === 'register'
            ? await api.authEmailRegister(normalized, password)
            : await api.authEmailLogin(normalized, password);
        await saveToken(session.token);
        setUserState(session.user);
        cacheProfile(session.user);
        setOffline(false);
        setStatus(session.user.onboardingDone ? 'signed-in' : 'needs-onboarding');
        return true;
      } catch (err) {
        handleAuthError(err, setError, setStatus);
        return false;
      }
    },
    []
  );

  // ── ورود دستی ───────────────────────────────────────────────────
  const signIn = useCallback(
    async (method = lastMethodRef.current): Promise<boolean> => {
      lastMethodRef.current = method;
      setError(null);
      setStatus('loading');
      try {
        const result = await performSignIn(false, method);
        if (!result) {
          // انصراف کاربر یا نبود کلاینت گوگل — به حالت قبلی برگرد
          setStatus(user ? 'signed-in' : 'signed-out');
          return false;
        }
        setUserState(result.user);
        cacheProfile(result.user);
        setOffline(false);
        setStatus(result.user.onboardingDone ? 'signed-in' : 'needs-onboarding');
        return true;
      } catch (err) {
        handleAuthError(err, setError, setStatus);
        return false;
      }
    },
    [performSignIn, user]
  );

  // ── خروج ────────────────────────────────────────────────────────
  const signOut = useCallback(async () => {
    await saveToken(null);
    await removeKey(PROFILE_KEY);
    await removeKey(PROFILE_AT_KEY);
    try {
      await GoogleSignin.signOut();
    } catch {
      /* ignore */
    }
    setUserState(null);
    setOffline(false);
    setStatus('signed-out');
  }, []);

  // ── تازه‌سازی پروفایل ───────────────────────────────────────────
  /**
   * ⚠️ اگر شبکه نبود، **نشست را نگه دار**: پروفایل قبلی می‌ماند و فقط
   * `offline` روشن می‌شود. پرتاب خطا هم نکن تا فراخوان‌ها (مثلاً پایان
   * آنبوردینگ) به‌خاطر یک قطعی موقت نشکنند.
   */
  const refreshUser = useCallback(async () => {
    try {
      const res = await api.me();
      setUserState(res.user);
      cacheProfile(res.user);
      setOffline(false);
      setStatus(res.user.onboardingDone ? 'signed-in' : 'needs-onboarding');
      return;
    } catch (err) {
      if (err instanceof ApiError && err.isAuthError) throw err;
      setOffline(true);
    }
  }, []);

  const setUser = useCallback((next: UserProfile) => {
    // محافظت در برابر پاسخی که فاقد user است (مثلاً onboarding قدیمی)
    if (!next) return;
    setUserState(next);
    cacheProfile(next);
    setStatus(next.onboardingDone ? 'signed-in' : 'needs-onboarding');
  }, []);

  // ── راه‌اندازی اولیه ────────────────────────────────────────────
  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    (async () => {
      // ۱. توکن ذخیره‌شده داریم؟
      const token = await loadToken();
      if (!token) {
        setStatus('signed-out');
        return;
      }

      /**
       * ⚠️ مسیر سریع: اگر پروفایل کش‌شده داریم، **همان لحظه** تصمیم بگیر و
       * بعد در پس‌زمینه تازه کن.
       *
       * نسخهٔ قبل اول `api.me()` را صدا می‌زد و تا ۳۰ ثانیه (تایم‌اوت) روی
       * اسپینر می‌ماند. کاربر آفلاین یا با اینترنت ضعیف، هر بار باز کردن
       * اپ را با یک صفحهٔ لودینگ طولانی شروع می‌کرد — دقیقاً برخلاف هدف
       * «تا جای امکان آفلاین کار کند».
       *
       * ریسک پذیرفته‌شده: اگر توکن باطل شده باشد، کاربر یک لحظه صفحهٔ اصلی
       * را می‌بیند و بعد به ورود منتقل می‌شود. این بهتر از ۳۰ ثانیه انتظار
       * در حالت عادی است.
       */
      const cached = await getJson<UserProfile>(PROFILE_KEY);
      const cachedAt = Number((await getString(PROFILE_AT_KEY)) ?? 0) || 0;
      if (cached?.id) {
        setUserState(cached);
        setStatus(cached.onboardingDone ? 'signed-in' : 'needs-onboarding');

        /**
         * ⚠️ پروفایلِ تازه = **صفر درخواست**.
         *
         * نسخهٔ قبل همیشه `me` می‌زد؛ نتیجه: هر باز کردن اپ یک درخواست، و
         * اگر شبکه/توکن مشکل داشت، برگشت به صفحهٔ ورود. با TTL سی‌روزه و
         * این مسیر، «ورود یک‌بار» واقعاً یک‌بار است.
         */
        if (cachedAt && Date.now() - cachedAt < PROFILE_FRESH_MS) {
          return;
        }
      }

      try {
        const res = await api.me();
        setUserState(res.user);
        cacheProfile(res.user);
        setOffline(false);
        setStatus(res.user.onboardingDone ? 'signed-in' : 'needs-onboarding');
        return;
      } catch (err) {
        /**
         * ⚠️ تفکیک حیاتی: خطای احراز هویت فقط وقتی نشست را باطل می‌کند که
         * **هیچ** پروفایل کش‌شده‌ای نداشته باشیم.
         *
         * `callApi` پیش از رسیدن خطا به این‌جا یک‌بار re-auth بی‌صدا را
         * امتحان کرده است؛ پس ۴۰۱ در این نقطه یعنی «re-auth هم نشد» —
         * معمولاً شبکه یا Play Services. با کش موجود، بیرون انداختن کاربر
         * اشتباه است: او فقط باید آفلاین بماند.
         */
        const authFailed = err instanceof ApiError && err.isAuthError;
        if (authFailed && !cached?.id) {
          await saveToken(null);
          await removeKey(PROFILE_KEY);
          await removeKey(PROFILE_AT_KEY);
          setUserState(null);
          setStatus('signed-out');
          return;
        }

        // شبکه/سرور/نشستِ کهنه → با آخرین پروفایل شناخته‌شده ادامه بده
        if (cached?.id) {
          setOffline(true);
          return;
        }

        // توکن داریم ولی هیچ کشی نیست → تنها حالت مجازِ برگشت به ورود
        setStatus('signed-out');
      }
    })();
  }, []);

  // ── re-auth بی‌صدا روی 401 ─────────────────────────────────────
  useEffect(() => {
    setReauthHandler(async () => {
      try {
        const result = await performSignIn(true, lastMethodRef.current);
        if (result) {
          setUserState(result.user);
          cacheProfile(result.user);
          setStatus(result.user.onboardingDone ? 'signed-in' : 'needs-onboarding');
        }
        return result?.token ?? null;
      } catch {
        // ⚠️ اگر پروفایل کش‌شده داریم، کاربر را بیرون نینداز
        const cached = await getJson<UserProfile>(PROFILE_KEY);
        if (!cached) setStatus('signed-out');
        setOffline(true);
        return null;
      }
    });
    return () => setReauthHandler(null);
  }, [performSignIn]);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      error,
      configured,
      offline,
      signIn,
      signInWithEmail,
      signOut,
      refreshUser,
      setUser,
    }),
    [status, user, error, configured, offline, signIn, signInWithEmail, signOut, refreshUser, setUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

function handleAuthError(
  err: unknown,
  setError: (v: string | null) => void,
  setStatus: (v: AuthStatus) => void
): void {
  if (isErrorWithCode(err)) {
    switch (err.code) {
      case statusCodes.SIGN_IN_CANCELLED:
        setStatus('signed-out');
        return;
      case statusCodes.IN_PROGRESS:
        setError('IN_PROGRESS');
        setStatus('signed-out');
        return;
      case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
        setError('PLAY_SERVICES');
        setStatus('signed-out');
        return;
      default:
        break;
    }
  }

  if (err instanceof ApiError) {
    setError(err.message);
  } else if (err instanceof Error) {
    setError(err.message);
  } else {
    setError('UNKNOWN');
  }
  setStatus('error');
}

/**
 * شناسهٔ پایدار دستگاه برای حالت آزمایشی.
 *
 * چرا لازم است: در حالت دمو هر دستگاه باید کاربر جدا داشته باشد تا بتوان
 * آنبوردینگ و تولید چرخه را چند بار از صفر تست کرد، بدون اینکه پیشرفت
 * تست‌های قبلی روی تست بعدی اثر بگذارد.
 */
async function getOrCreateDeviceId(): Promise<string> {
  try {
    const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY);
    if (existing) return existing;
  } catch {
    /* Keychain در دسترس نیست → شناسهٔ موقت */
  }
  const created = Crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  try {
    await SecureStore.setItemAsync(DEVICE_ID_KEY, created);
  } catch {
    /* ignore */
  }
  return created;
}
