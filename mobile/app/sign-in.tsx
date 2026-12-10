import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth/AuthProvider';
import { useTheme } from '../src/theme/ThemeProvider';
import { api } from '../src/api';
import { AppText, Button, Card } from '../src/ui';

/**
 * صفحهٔ ورود.
 *
 * ⚠️ دکمه‌ها از پنل ادمین می‌آیند: `auth-config` فهرست روش‌های فعال را
 * برمی‌گرداند و اپ فقط همان‌ها را می‌سازد. روشی که ادمین خاموش کند، اصلاً
 * رندر نمی‌شود (نه اینکه غیرفعال شود).
 *
 * اگر فراخوانی تنظیمات شکست بخورد، به رفتار قبلی برمی‌گردیم تا کاربر پشت
 * صفحهٔ خالی نماند.
 */
const DEMO_MODE = process.env.EXPO_PUBLIC_DEMO_MODE === 'true';

interface Method {
  key: string;
  label: string;
}

export default function SignInScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { signIn, status, error, configured } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<Method[] | null>(null);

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
        // پشتیبان: همان رفتار قبلی
        const fallback: Method[] = [];
        if (DEMO_MODE) fallback.push({ key: 'demo', label: 'demo' });
        if (configured) fallback.push({ key: 'google', label: 'google' });
        setMethods(fallback);
      });
    return () => {
      alive = false;
    };
  }, [configured]);

  const loading = busy || status === 'loading';

  const handleSignIn = async () => {
    setBusy(true);
    try {
      await signIn();
      // پس از ورود موفق، دروازهٔ index تصمیم می‌گیرد کجا برود
      router.replace('/');
    } finally {
      setBusy(false);
    }
  };

  const errorText = (() => {
    if (!configured) return t('mobile.auth.notConfigured');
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
        paddingHorizontal: 24,
        paddingTop: insets.top + 48,
        paddingBottom: insets.bottom + 24,
      }}
    >
      <View style={{ flex: 1, justifyContent: 'center', gap: 24 }}>
        {/* نشان */}
        <View style={{ alignItems: 'center', gap: 14 }}>
          <View
            style={{
              width: 88,
              height: 88,
              borderRadius: 26,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="chatbubbles" size={44} color={colors.accentText} />
          </View>

          <AppText variant="h1" weight="800" align="center">
            {t('mobile.auth.title')}
          </AppText>
          <AppText variant="body" tone="textHint" align="center" style={{ maxWidth: 320 }}>
            {t('mobile.auth.subtitle')}
          </AppText>
        </View>

        {/* ویژگی‌ها */}
        <Card style={{ gap: 14 }}>
          <Feature icon="sparkles-outline" text={t('mobile.home.objective')} />
          <Feature icon="repeat-outline" text={t('mobile.review.title')} />
          <Feature icon="trending-up-outline" text={t('mobile.progress.title')} />
        </Card>
      </View>

      <View style={{ gap: 12 }}>
        {errorText ? (
          <View
            style={{
              backgroundColor: colors.dangerSoft,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <AppText variant="small" style={{ color: colors.dangerText }}>
              {errorText}
            </AppText>
          </View>
        ) : null}

        {/* دکمه‌ها — فقط روش‌های فعال از پنل ادمین */}
        {methods === null ? (
          <AppText variant="caption" tone="textMuted" align="center">
            {t('mobile.auth.signingIn')}
          </AppText>
        ) : methods.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.dangerSoft,
              borderRadius: 12,
              padding: 14,
            }}
          >
            <AppText variant="small" style={{ color: colors.dangerText }} align="center">
              {t('mobile.auth.noneEnabled')}
            </AppText>
          </View>
        ) : (
          methods.map((m) => {
            const isGoogle = m.key === 'google';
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
                onPress={handleSignIn}
                disabled={loading || (isGoogle && !configured)}
                style={({ pressed }) => ({
                  height: 54,
                  borderRadius: 14,
                  backgroundColor: colors.inverseSurface,
                  borderWidth: 1,
                  borderColor: colors.border,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  opacity: loading || (isGoogle && !configured) ? 0.5 : pressed ? 0.85 : 1,
                })}
              >
                <Ionicons
                  name={isGoogle ? 'logo-google' : 'flash-outline'}
                  size={20}
                  color={isGoogle ? '#4285F4' : colors.onInverseSurface}
                />
                <AppText variant="bodyLg" weight="700" style={{ color: colors.onInverseSurface }}>
                  {loading ? t('mobile.auth.signingIn') : label}
                </AppText>
              </Pressable>
            );
          })
        )}

        <AppText variant="caption" tone="textMuted" align="center">
          {t('mobile.auth.terms')}
        </AppText>
      </View>
    </View>
  );
}

function Feature({
  icon,
  text,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 10,
          backgroundColor: colors.accentSoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={17} color={colors.accent} />
      </View>
      <AppText variant="small" style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}
