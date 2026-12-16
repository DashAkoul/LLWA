import React, { useEffect, useState } from 'react';
import { Image, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useAuth } from '../src/auth/AuthProvider';
import { useTheme } from '../src/theme/ThemeProvider';
import { api } from '../src/api';
import { AppText, Divider, MonoText, Pill } from '../src/ui';

/**
 * ورود و ثبت‌نام — چیدمان `UI/ورود و ثبت‌نام.html`.
 *
 * ساختار: سرصفحهٔ برند (نشان + LLWA + نسخه) → عنوان بزرگ در میانهٔ صفحه →
 * فهرست روش‌های ورود به‌صورت قرص‌های تمام‌عرض → پانویس حقوقی.
 *
 * ⚠️ دکمه‌ها از پنل ادمین می‌آیند: `auth-config` فهرست روش‌های فعال را
 * برمی‌گرداند و اپ فقط همان‌ها را می‌سازد. روشی که ادمین خاموش کند، اصلاً
 * رندر نمی‌شود (نه اینکه غیرفعال شود).
 *
 * روش «ایمیل» فرم درون‌صفحه‌ای باز می‌کند (ورود یا ثبت‌نام با ایمیل و رمز).
 */
interface Method {
  key: string;
  label: string;
  settings?: Record<string, string>;
}

/** آیکون هر روش ورود — کلید ناشناخته به آیکون پیش‌فرض می‌افتد. */
const METHOD_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  google: 'logo-google',
  apple: 'logo-apple',
  email: 'mail-outline',
  phone: 'phone-portrait-outline',
  demo: 'flash-outline',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;

export default function SignInScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, signInWithEmail, status, error, configured } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<Method[] | null>(null);

  // فرم ایمیل: null یعنی بسته؛ در غیر این صورت ورود یا ثبت‌نام
  const [emailMode, setEmailMode] = useState<'login' | 'register' | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const version = Constants.expoConfig?.version ?? '1.0.0';

  // پیش‌فرضِ محلی تا وقتی پاسخ سرور برسد
  useEffect(() => {
    let alive = true;
    api
      .authConfig()
      .then((res) => {
        if (alive) setMethods(res.methods ?? []);
      })
      .catch(() => {
        if (!alive) return;
        /**
         * ⚠️ پشتیبان: وقتی `auth-config` در دسترس نیست (شبکهٔ ضعیف)، فهرست
         * نباید **خالی** بماند.
         *
         * نسخهٔ قبل دکمهٔ دمو را فقط با `EXPO_PUBLIC_DEMO_MODE` اضافه می‌کرد
         * و APK ساخته‌شده در CI هیچ `.env` محلی ندارد → اگر اولین درخواست
         * شکست می‌خورد، صفحهٔ ورود **هیچ دکمه‌ای** نداشت و کاربر گیر
         * می‌کرد. حالا دمو و ایمیل همیشه پیشنهاد می‌شوند؛ اگر سرور خاموششان
         * کرده باشد، خودش خطای روشن می‌دهد — بهتر از صفحهٔ بی‌دکمه.
         */
        const fallback: Method[] = [
          { key: 'email', label: 'email' },
          { key: 'demo', label: 'demo' },
        ];
        if (configured) fallback.push({ key: 'google', label: 'google' });
        setMethods(fallback);
      });
    return () => {
      alive = false;
    };
  }, [configured]);

  const loading = busy || status === 'loading';

  /**
   * ⚠️ هر دکمه باید روش خودش را بفرستد. پیش از این هر دکمه همان
   * `signIn()` بی‌پارامتر را صدا می‌زد که روی بیلد GitHub (بدون .env محلی)
   * همیشه مسیر گوگل را می‌گرفت و دکمهٔ دمو بی‌صدا شکست می‌خورد.
   */
  const handleSignIn = async (method: string) => {
    if (method === 'email') {
      setLocalError(null);
      setEmailMode('login');
      return;
    }
    setBusy(true);
    try {
      const ok = await signIn(method === 'demo' ? 'demo' : 'google');
      // فقط بعد از ساخته شدن نشست برو جلو؛ در غیر این صورت همان‌جا بمان
      if (ok) router.replace('/');
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async () => {
    const normalized = email.trim().toLowerCase();
    if (!EMAIL_RE.test(normalized)) {
      setLocalError(t('mobile.auth.emailInvalid'));
      return;
    }
    if (!password) {
      setLocalError(t('mobile.auth.passwordRequired'));
      return;
    }
    if (emailMode === 'register' && password.length < PASSWORD_MIN) {
      setLocalError(t('mobile.auth.passwordTooShort'));
      return;
    }
    setLocalError(null);
    setBusy(true);
    try {
      const ok = await signInWithEmail(normalized, password, emailMode ?? 'login');
      if (ok) router.replace('/');
    } finally {
      setBusy(false);
    }
  };

  // سرور فقط روش‌های موجود را می‌فرستد، ولی کلاینت گوگل هم باید در بیلد باشد
  const visibleMethods = methods?.filter((m) => m.key !== 'google' || configured) ?? null;

  const errorText = (() => {
    const raw = localError ?? error;
    if (!raw) return null;
    switch (raw) {
      case 'PLAY_SERVICES':
        return t('mobile.auth.playServices');
      case 'IN_PROGRESS':
        return t('mobile.auth.inProgress');
      case 'GOOGLE_CLIENT_ID_MISSING':
        return t('mobile.auth.notConfigured');
      case 'UNKNOWN':
        return t('mobile.auth.failed');
      default:
        // پیام سرور (مثلاً «ایمیل یا رمز عبور نادرست است») عیناً نمایش داده می‌شود
        return /^[A-Z0-9_]+$/.test(raw) ? t('mobile.auth.failed') : raw;
    }
  })();

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bg,
        paddingHorizontal: 20,
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 16,
      }}
    >
      {/* ── سرصفحهٔ برند ──────────────────────────────────────────── */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingBottom: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Image
            source={require('../assets/icon.png')}
            style={{ width: 36, height: 36, borderRadius: 8 }}
          />
          <MonoText size={13} tone="accent">
            LLWA
          </MonoText>
        </View>
        <Pill label={`v${version}`} tone="bgSecondary" color="textHint" />
      </View>

      {/* ── محتوای میانه ──────────────────────────────────────────── */}
      <View style={{ flex: 1, justifyContent: 'center', gap: 28 }}>
        <View style={{ gap: 10 }}>
          <AppText variant="display" weight="800">
            {t('mobile.auth.headline')}
          </AppText>
          <AppText variant="bodyLg" tone="textHint">
            {t('mobile.auth.subtitle')}
          </AppText>
        </View>

        <View style={{ gap: 12 }}>
          {errorText ? (
            <View
              style={{
                backgroundColor: colors.dangerSoft,
                borderRadius: 14,
                padding: 14,
              }}
            >
              <AppText variant="small" style={{ color: colors.dangerText }}>
                {errorText}
              </AppText>
            </View>
          ) : null}

          {emailMode ? (
            /* ── فرم ورود/ثبت‌نام با ایمیل ─────────────────────── */
            <View style={{ gap: 12 }}>
              <Pressable
                onPress={() => {
                  setEmailMode(null);
                  setLocalError(null);
                  setPassword('');
                }}
                hitSlop={10}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Ionicons name="chevron-back" size={18} color={colors.textHint} />
                <AppText variant="caption" tone="textHint">
                  {t('mobile.auth.back')}
                </AppText>
              </Pressable>

              <AppText variant="bodyLg" weight="700">
                {emailMode === 'login'
                  ? t('mobile.auth.emailLoginTitle')
                  : t('mobile.auth.emailRegisterTitle')}
              </AppText>

              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder={t('mobile.auth.emailPlaceholder')}
                placeholderTextColor={colors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                editable={!loading}
                style={{
                  backgroundColor: colors.bgSecondary,
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  color: colors.text,
                  fontSize: 15,
                  textAlign: 'left',
                  writingDirection: 'ltr',
                }}
              />

              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder={t('mobile.auth.passwordPlaceholder')}
                placeholderTextColor={colors.textMuted}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={emailMode === 'register' ? 'new-password' : 'current-password'}
                textContentType={emailMode === 'register' ? 'newPassword' : 'password'}
                editable={!loading}
                onSubmitEditing={submitEmail}
                returnKeyType="go"
                style={{
                  backgroundColor: colors.bgSecondary,
                  borderRadius: 14,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  color: colors.text,
                  fontSize: 15,
                  textAlign: 'left',
                  writingDirection: 'ltr',
                }}
              />

              {emailMode === 'register' ? (
                <AppText variant="caption" tone="textHint">
                  {t('mobile.auth.passwordHint')}
                </AppText>
              ) : null}

              <Pressable
                onPress={submitEmail}
                disabled={loading}
                style={({ pressed }) => ({
                  height: 54,
                  borderRadius: 999,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                  opacity: loading ? 0.5 : pressed ? 0.85 : 1,
                })}
              >
                <AppText
                  variant="bodyLg"
                  weight="700"
                  style={{ color: colors.accentText }}
                >
                  {loading
                    ? t('mobile.auth.signingIn')
                    : emailMode === 'login'
                      ? t('mobile.auth.emailLogin')
                      : t('mobile.auth.emailRegister')}
                </AppText>
              </Pressable>

              <Pressable
                onPress={() => {
                  setLocalError(null);
                  setEmailMode(emailMode === 'login' ? 'register' : 'login');
                }}
                disabled={loading}
                hitSlop={8}
                style={{ alignItems: 'center', paddingVertical: 6 }}
              >
                <AppText variant="small" tone="accent">
                  {emailMode === 'login'
                    ? t('mobile.auth.switchToRegister')
                    : t('mobile.auth.switchToLogin')}
                </AppText>
              </Pressable>
            </View>
          ) : visibleMethods === null ? (
            <AppText variant="caption" tone="textMuted" align="center">
              {t('mobile.auth.signingIn')}
            </AppText>
          ) : visibleMethods.length === 0 ? (
            <View
              style={{
                backgroundColor: colors.dangerSoft,
                borderRadius: 14,
                padding: 14,
              }}
            >
              <AppText variant="small" style={{ color: colors.dangerText }} align="center">
                {t('mobile.auth.noneEnabled')}
              </AppText>
            </View>
          ) : (
            /* روش‌های ورود — فقط روش‌های فعال از پنل ادمین */
            visibleMethods.map((m) => {
              const isGoogle = m.key === 'google';
              const disabled = loading || (isGoogle && !configured);
              // برچسب از سرور می‌آید تا روش‌های آینده (Apple/موبایل) هم درست
              // دیده شوند؛ گوگل/ایمیل/دمو متن ترجمه‌شدهٔ خودشان را دارند.
              const label = isGoogle
                ? t('mobile.auth.google')
                : m.key === 'demo'
                  ? t('mobile.auth.demo')
                  : m.key === 'email'
                    ? t('mobile.auth.email')
                    : m.label;
              return (
                <Pressable
                  key={m.key}
                  onPress={() => handleSignIn(m.key)}
                  disabled={disabled}
                  style={({ pressed }) => ({
                    height: 54,
                    // قرص تمام‌عرض با سطح تونال، مطابق طرح
                    borderRadius: 999,
                    backgroundColor: colors.bgSecondary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    paddingHorizontal: 18,
                    opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
                  })}
                >
                  <Ionicons
                    name={METHOD_ICON[m.key] ?? 'log-in-outline'}
                    size={19}
                    color={isGoogle ? '#4285F4' : colors.accent}
                  />
                  <AppText variant="bodyLg" weight="700">
                    {loading ? t('mobile.auth.signingIn') : label}
                  </AppText>
                </Pressable>
              );
            })
          )}
        </View>
      </View>

      {/* ── پانویس حقوقی ──────────────────────────────────────────── */}
      <View style={{ gap: 12 }}>
        <Divider />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <AppText variant="caption" tone="textHint" style={{ flex: 1 }}>
            {t('mobile.auth.terms')}
          </AppText>
          <MonoText size={11} tone="accent">
            {`v${version}`}
          </MonoText>
        </View>
      </View>
    </View>
  );
}
