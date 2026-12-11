import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeProvider';

/**
 * نوار تب پایین — «داک شناور قرصی‌شکل» با پنج مقصد.
 *
 * ساختار از `UI/خانه.html` گرفته شده: پنج آیکون، مورد فعال با آیکون
 * توپر و رنگ کهربایی، و داک شناور با شعاع کامل روی بوم.
 * ⚠️ ترتیب: خانه، آموزش، تنظیمات، وضعیت، پروفایل. «خانه» اول است چون
 * expo-router اولین Screen را صفحهٔ آغازین میکند — هَری صریح `(tabs)/index`
 * در SDK 58 به Unmatched Route میرسد.
 *
 * ⚠️ چون نوار دیگر ارتفاع صفحه را اشغال نمی‌کند، هر صفحهٔ داخل تب باید
 * `bottomInset={TAB_DOCK_CLEARANCE}` بدهد وگرنه انتهای محتوا زیر داک
 * پنهان می‌شود.
 */

/** ارتفاع داک ۶۴ + فاصلهٔ ۱۶ از پایین + ۱۶ حاشیهٔ امن = ۹۶ */
export const TAB_DOCK_CLEARANCE = 96;

const DOCK_HEIGHT = 64;

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors, shadow } = useTheme();
  const insets = useSafeAreaInsets();

  /** مورد فعال: آیکون توپر؛ غیرفعال: آیکون خطی */
  const icon =
    (filled: keyof typeof Ionicons.glyphMap, outline: keyof typeof Ionicons.glyphMap) =>
    ({ color, focused }: { color: unknown; focused: boolean }) => (
      <Ionicons name={focused ? filled : outline} size={22} color={String(color)} />
    );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          position: 'absolute',
          left: 20,
          right: 20,
          bottom: insets.bottom > 0 ? insets.bottom : 16,
          height: DOCK_HEIGHT,
          borderRadius: 999,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: 8,
          paddingBottom: 8,
          elevation: 0,
          ...shadow,
        },
        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
        tabBarItemStyle: { borderRadius: 999 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {/* ⚠️ «خانه» باید اول باشد: expo-router اولین Screen را صفحهٔ آغازین
          میکند. ترتیب بصری داک همین است — هَری جایگزین `(tabs)/index` در
          نسخهٔ v1.0.5 به Unmatched Route میرسید. */}
      <Tabs.Screen
        name="index"
        options={{ title: t('mobile.tabs.home'), tabBarIcon: icon('home', 'home-outline') }}
      />
      <Tabs.Screen
        name="roadmap"
        options={{ title: t('mobile.tabs.learn'), tabBarIcon: icon('book', 'book-outline') }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: t('mobile.tabs.settings'), tabBarIcon: icon('options', 'options-outline') }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: t('mobile.tabs.status'),
          tabBarIcon: icon('stats-chart', 'stats-chart-outline'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: t('mobile.tabs.profile'), tabBarIcon: icon('person', 'person-outline') }}
      />
    </Tabs>
  );
}
