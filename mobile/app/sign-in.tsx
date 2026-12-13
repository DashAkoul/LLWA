import React, { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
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
 */
interface Method {
  key: string;
  label: string;
}

/** آیکون هر روش ورود — کلید ناشناخته به آیکون پیش‌فرض می‌افتد. */
const METHOD_ICON: Record<string, keyof typeof Ionicons.glyphMap> = {
  google: 'logo-google',
  apple: 'logo-apple',
  email: 'mail-outline',
  phone: 'phone-portrait-outline',
  demo: 'flash-outline',
};

export default function SignInScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, status, error, configured } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<Method[] | null>(null);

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
         * می‌کرد. حالا دمو همیشه پیشنهاد می‌شود؛ اگر سرور خاموشش کرده باشد،
         * خودش خطای روشن می‌دهد — بهتر از صفحهٔ بی‌دکمه.
         */
        const fallback: Method[] = [{ key: 'demo', label: 'demo' }];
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
   * `signIn()` بیپارامتر را صدا میزد که روی بیلد GitHub (بدون .env محلی)
   * همیشه مسیر گوگل را میگرفت و دکمهٔ دمو بیصدا شکست میخورد.
   */
  const handleSignIn = async (method: string) => {
    setBusy(true);
    try {
      const ok = await signIn(method === 'demo' ? 'demo' : 'google');
      // فقط بعد از ساخته شدن نشست برو جلو؛ در غیر اینصورت همانجا بمان
      if (ok) router.replace('/');
    } finally {
      setBusy(false);
    }
  };

  // سرور فقط روشهای موجود را میفرستد، ولی کلاینت گوگل هم باید در بیلد باشد
  const visibleMethods = methods?.filter((m) => m.key !== 'google' || configured) ?? null;

  const errorText = (() => {
    if (!error) return null;
    switch (error) {
      case 'PLAY_SERVICES':
        return t('mobile.auth.playServices');
      case 'IN_PROGRESS':
        return t('mobile.auth.inProgress');
      case 'GOOGLE_CLIENT_ID_MISSING':
        return t('mobile.auth.notConfigured');
      default:
        return t('mobile.auth.failed');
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

          {/* روش‌های ورود — فقط روش‌های فعال از پنل ادمین */}
          {visibleMethods === null ? (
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
            visibleMethods.map((m) => {
              const isGoogle = m.key === 'google';
              const disabled = loading || (isGoogle && !configured);
              // برچسب از سرور می‌آید تا روش‌های آینده (Apple/ایمیل/موبایل) هم
              // درست دیده شوند؛ فقط گوگل و دمو متن ترجمه‌شدهٔ خودشان را دارند.
              const label = isGoogle
                ? t('mobile.auth.google')
                : m.key === 'demo'
                  ? t('mobile.auth.demo')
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
