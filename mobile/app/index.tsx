import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth/AuthProvider';
import { useTheme } from '../src/theme/ThemeProvider';
import { hasChosenUiLanguage } from '../src/i18n';

/**
 * دروازهٔ ورود.
 *
 * هر بار که اپ باز می‌شود اینجا تصمیم گرفته می‌شود کاربر کجا برود:
 *   • زبان رابط انتخاب نشده → /welcome  (اولین اجرا، پیش از هر چیز)
 *   • در حال بررسی نشست     → اسپینر
 *   • وارد نشده            → /sign-in
 *   • وارد شده ولی آنبوردینگ نکرده → /onboarding
 *   • آماده                → /(tabs)
 *
 * ⚠️ ترتیب مهم است: انتخاب زبان **قبل از** ورود می‌آید. صفحهٔ ورود متن
 * دارد و اگر زبان هنوز انتخاب نشده باشد، کاربر با زبان پیش‌فرض روبه‌رو
 * می‌شود.
 */
export default function Gate() {
  const { status } = useAuth();
  const { colors } = useTheme();
  const [langChosen, setLangChosen] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    hasChosenUiLanguage()
      .then((v) => {
        if (alive) setLangChosen(v);
      })
      .catch(() => {
        if (alive) setLangChosen(true); // اگر خواندن نشد، مسیر عادی را قفل نکن
      });
    return () => {
      alive = false;
    };
  }, []);

  if (langChosen === null || status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (!langChosen) {
    return <Redirect href="/welcome" />;
  }

  if (status === 'signed-out' || status === 'error') {
    return <Redirect href="/sign-in" />;
  }

  if (status === 'needs-onboarding') {
    return <Redirect href="/onboarding" />;
  }

  // ⚠️ مسیر گروهی `(tabs)` تنها هَری معتبر برای این ناوبر است.
  // نوشتن `/(tabs)/index` در expo-router به Unmatched Route می‌رسد (v1.0.5).
  // صفحهٔ آغازین با ترتیب `<Tabs.Screen>`ها تعیین می‌شود، نه با هَری.
  return <Redirect href="/(tabs)" />;
}
