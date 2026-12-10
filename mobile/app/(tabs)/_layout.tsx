import React from 'react';
import { Tabs } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeProvider';

/**
 * نوار تب پایین — «داک شناور قرصی‌شکل».
 *
 * هویت بصری برند (`UI/7.md` §Shapes) صریح است: داک ناوبری با شعاع کامل
 * (`9999px`) و شناور روی بوم، نه یک نوار چسبیده به لبه. برای همین نوار
 * `position: absolute` است با حاشیهٔ ۲۰ از طرفین و گردی کامل.
 *
 * ⚠️ چون نوار دیگر ارتفاع صفحه را اشغال نمی‌کند، هر صفحهٔ داخل تب باید
 * `bottomInset` بدهد وگرنه انتهای محتوا زیر داک پنهان می‌شود.
 * (مقدار `TAB_DOCK_CLEARANCE` را از همین‌جا import کنید.)
 *
 * سه تب کافی است: خانه (اقدام امروز)، مسیر (تصویر بزرگ‌تر)، پروفایل.
 * فروشگاه/پشتیبانی/تنظیمات از داخل پروفایل باز می‌شوند تا نوار شلوغ نشود.
 */

/** ارتفاع داک ۶۴ + فاصلهٔ ۱۶ از پایین + ۱۶ حاشیهٔ امن = ۹۶ */
export const TAB_DOCK_CLEARANCE = 96;

const DOCK_HEIGHT = 64;

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors, shadow } = useTheme();
  const insets = useSafeAreaInsets();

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
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarItemStyle: { borderRadius: 999 },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('mobile.tabs.home'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} size={22} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="roadmap"
        options={{
          title: t('mobile.tabs.roadmap'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'map' : 'map-outline'} size={22} color={String(color)} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('mobile.tabs.profile'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} size={22} color={String(color)} />
          ),
        }}
      />
    </Tabs>
  );
}
