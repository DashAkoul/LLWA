import React from 'react';
import { Pressable, View } from 'react-native';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/tabs';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme/ThemeProvider';

/**
 * نوار تب پایین — «داک شناور قرصی‌شکل» با پنج مقصد.
 *
 * ساختار عیناً از `UI/خانه.html` (§ Floating Pill Bottom Navigation Bar):
 *   • سطح همیشه‌تیره با گرادیان `dark-nav-depth` (۲۸،۳۱،۴۱ → ۱۵،۱۷،۲۳)
 *     و حاشیهٔ سفید ۹٪ — روی هر دو تم تیره و روشن یکسان است، چون خودِ
 *     داک یک «شیشهٔ تیره» است، نه بخشی از بوم.
 *   • **بدون برچسب** — فقط آیکون، اندازهٔ ۲۴.
 *   • مورد فعال یک **قرص کهربایی توپر** است با آیکون تیره روی آن
 *     (`gold-pill-depth`)، نه فقط تغییر رنگ آیکون.
 *   • ترتیب از راست: تنظیمات، آموزش، خانه، وضعیت، پروفایل — یعنی
 *     «خانه» دقیقاً وسط.
 *
 * ⚠️ ترتیب آرایه در `DOCK_ORDER` تعریف شده، نه ترتیب `<Tabs.Screen>`ها:
 * expo-router اولین Screen را صفحهٔ آغازین می‌کند و `initialRouteName`
 * پشتیبانی نمی‌شود، پس «خانه» باید اولین Screen بماند ولی وسط داک بنشیند.
 * به همین دلیل `tabBar` را کامل سفارشی کرده‌ایم.
 *
 * ⚠️ چون نوار دیگر ارتفاع صفحه را اشغال نمی‌کند، هر صفحهٔ داخل تب باید
 * `bottomInset={TAB_DOCK_CLEARANCE}` بدهد وگرنه انتهای محتوا زیر داک
 * پنهان می‌شود.
 */

/** ارتفاع داک ۶۶ + فاصلهٔ ۱۶ از پایین + ۱۴ حاشیهٔ امن = ۹۶ */
export const TAB_DOCK_CLEARANCE = 96;

/** ارتفاع هر سلول داخل داک */
const ITEM_HEIGHT = 52;
/** حاشیهٔ داخلی قرص بیرونی (`p-gutter-xs`) */
const DOCK_PADDING = 6;

/**
 * ترتیب بصری داک از راست به چپ (RTL) — با `flexDirection: 'row'`
 * اولین عضو سمت راست می‌نشیند. «خانه» عضو سوم ⇒ وسط.
 */
const DOCK_ORDER = ['settings', 'roadmap', 'index', 'progress', 'profile'] as const;

type DockRouteName = (typeof DOCK_ORDER)[number];

const DOCK_ICONS: Record<
  DockRouteName,
  { active: keyof typeof Ionicons.glyphMap; idle: keyof typeof Ionicons.glyphMap }
> = {
  settings: { active: 'options', idle: 'options-outline' },
  roadmap: { active: 'book', idle: 'book-outline' },
  index: { active: 'home', idle: 'home-outline' },
  progress: { active: 'stats-chart', idle: 'stats-chart-outline' },
  profile: { active: 'person', idle: 'person-outline' },
};

/**
 * رنگ‌های ثابت داک.
 * ⚠️ این‌ها رنگ تم نیستند: «شیشهٔ تیره» بخشی از هویت داک است و در تم
 * روشن هم تیره می‌ماند (مثل iOS). عمداً از پالت تم خوانده نمی‌شوند.
 */
const DOCK_SURFACE = ['#1C1F2A', '#0F1117'] as const;
const DOCK_BORDER = 'rgba(255,255,255,0.09)';
const DOCK_IDLE_ICON = '#A1A7B8';

export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      tabBar={(props) => (
        <Dock
          {...props}
          accent={colors.accent}
          accentText={colors.accentText}
          fallbackInset={insets.bottom}
          labelFor={(name) => t(`mobile.tabs.${tabKey(name)}`)}
        />
      )}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {/* ⚠️ «خانه» باید اولین Screen بماند (صفحهٔ آغازین)، ولی در داک
          وسط می‌نشیند — ترتیب بصری در `DOCK_ORDER` است. */}
      <Tabs.Screen name="index" options={{ title: t('mobile.tabs.home') }} />
      <Tabs.Screen name="roadmap" options={{ title: t('mobile.tabs.learn') }} />
      <Tabs.Screen name="settings" options={{ title: t('mobile.tabs.settings') }} />
      <Tabs.Screen name="progress" options={{ title: t('mobile.tabs.status') }} />
      <Tabs.Screen name="profile" options={{ title: t('mobile.tabs.profile') }} />
    </Tabs>
  );
}

/** نام مسیر → کلید ترجمه (`mobile.tabs.*`) */
function tabKey(routeName: string): string {
  switch (routeName) {
    case 'index':
      return 'home';
    case 'roadmap':
      return 'learn';
    case 'progress':
      return 'status';
    default:
      return routeName;
  }
}

function Dock({
  state,
  navigateToTab,
  accent,
  accentText,
  fallbackInset,
  labelFor,
}: BottomTabBarProps & {
  accent: string;
  accentText: string;
  fallbackInset: number;
  labelFor: (routeName: string) => string;
}) {
  const activeName = state.routes[state.index]?.name ?? 'index';

  /** فقط مسیرهایی که واقعاً در داک هستند، به ترتیب طراحی. */
  const items = DOCK_ORDER.map((name) => state.routes.find((r) => r.name === name)).filter(
    (r): r is NonNullable<typeof r> => Boolean(r)
  );

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 20,
        right: 20,
        bottom: fallbackInset > 0 ? fallbackInset : 16,
      }}
    >
      <LinearGradient
        colors={[...DOCK_SURFACE]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderRadius: 999,
          borderWidth: 1,
          borderColor: DOCK_BORDER,
          padding: DOCK_PADDING,
          // عمق: سایهٔ بیرونی + هایلایت داخلی لبهٔ بالا (`inset 0 1px 0`)
          shadowColor: '#000000',
          shadowOpacity: 0.85,
          shadowRadius: 18,
          shadowOffset: { width: 0, height: 12 },
          elevation: 24,
        }}
      >
        {items.map((route) => {
          const focused = route.name === activeName;
          const icon = DOCK_ICONS[route.name as DockRouteName];
          const label = labelFor(route.name);

          return (
            <Pressable
              key={route.key}
              onPress={() => {
                if (!focused) {
                  Haptics.selectionAsync().catch(() => {});
                }
                navigateToTab(route.key);
              }}
              accessibilityRole="tab"
              accessibilityLabel={label}
              accessibilityState={{ selected: focused }}
              style={{
                flex: 1,
                height: ITEM_HEIGHT,
                borderRadius: 999,
                alignItems: 'center',
                justifyContent: 'center',
                // قرص کهربایی فقط روی مورد فعال
                backgroundColor: focused ? accent : 'transparent',
              }}
            >
              <Ionicons
                name={focused ? icon.active : icon.idle}
                size={24}
                color={focused ? accentText : DOCK_IDLE_ICON}
              />
            </Pressable>
          );
        })}
      </LinearGradient>
    </View>
  );
}
