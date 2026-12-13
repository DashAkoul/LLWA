import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  QueryClient,
  QueryClientProvider,
  dehydrate,
  focusManager,
  hydrate,
  type DehydratedState,
} from '@tanstack/react-query';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';
import { AuthProvider } from '../src/auth/AuthProvider';
import { resolveInitialLanguage, setupI18n } from '../src/i18n';
import { useFonts } from 'expo-font';
import { fontAssets } from '../src/theme/fonts';
import { QUERY_CACHE_KEY, getJson, setJson } from '../src/storage/local';

/**
 * پوستهٔ اپ.
 *
 * ترتیب provider ها مهم است:
 *   SafeArea → Theme (رنگ‌ها) → Query (داده) → Auth (نشست) → Stack
 *
 * i18n قبل از هر رندری آماده می‌شود تا هیچ صفحه‌ای با کلید خام دیده نشود.
 *
 * ── آفلاین ────────────────────────────────────────────────────────
 * کش React Query در AsyncStorage ذخیره و در بوت بازگردانده می‌شود. یعنی
 * صفحه‌ها با دادهٔ آخرین اجرا بالا می‌آیند و شبکه فقط «تازه‌سازی» می‌کند،
 * نه «پیش‌نیاز نمایش». بدون این، هر قطعی شبکه = صفحهٔ خالی.
 */

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      /**
       * ⚠️ ۶۰ ثانیه کوتاه بود: با هر جابه‌جایی بین تب‌ها داده «کهنه» شمرده
       * می‌شد و همان لحظه یک درخواست می‌رفت. برای صفحه‌هایی که با تغییر
       * دقیقه عوض نمی‌شوند (نقشه، پیشرفت، فروشگاه) ۵ دقیقه هم تازه است و
       * بار سرور را چند برابر کم می‌کند. صفحه‌هایی که واقعاً زنده‌اند
       * (خانه، درس) staleTime خودشان را دارند.
       */
      staleTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      /**
       * ⚠️ offlineFirst: حتی وقتی سیستم «آفلاین» می‌گوید، درخواست را
       * امتحان کن. با networkMode پیش‌فرض (`online`) کوئری در حالت آفلاین
       * اصلاً اجرا نمی‌شود و صفحه برای همیشه در حالت «در حال بارگذاری»
       * می‌ماند، هرچند دادهٔ کش‌شده موجود است.
       */
      networkMode: 'offlineFirst',
    },
    mutations: { retry: 0 },
  },
});

/** فاصلهٔ نوشتن کش روی دیسک — هر تغییر کوچک یک نوشتن لازم ندارد. */
const PERSIST_DEBOUNCE_MS = 1500;

function ThemedShell() {
  const { colors, scheme } = useTheme();
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ animation: 'none' }} />
        {/* اولین اجرا: انتخاب زبان رابط، پیش از ورود */}
        <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="sign-in" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="lesson/[id]" options={{ gestureEnabled: false }} />
        <Stack.Screen name="calibration" options={{ gestureEnabled: false }} />
        <Stack.Screen name="delayed-check" />
        <Stack.Screen name="roleplay" />
        <Stack.Screen name="review" />
        <Stack.Screen name="store" />
        <Stack.Screen name="support" />
      </Stack>
    </>
  );
}

/**
 * ⚠️ بیلد release هیچ red-box ندارد: یک خطای رندر ساده، اپ را بی‌صدا می‌بندد
 * و هیچ اثری از علت آن باقی نمی‌ماند. این مرز، خطا را روی صفحه نشان می‌دهد
 * تا قابل عکاسی/گزارش باشد. رنگ‌ها عمداً ثابت‌اند چون این مرز بیرون
 * ThemeProvider قرار می‌گیرد.
 */
class CrashBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[LLWA] render crash:', error?.message, error?.stack);
  }

  render() {
    if (this.state.error) {
      const err = this.state.error;
      return (
        <View
          style={{
            flex: 1,
            backgroundColor: '#0B0C10',
            paddingHorizontal: 20,
            justifyContent: 'center',
          }}
        >
          <Text style={{ color: '#FBBF24', fontSize: 20, fontWeight: '700' }}>
            خطای داخلی اپ
          </Text>
          <Text style={{ color: '#F8FAFC', fontSize: 13, marginTop: 14 }}>
            {err?.message ?? 'خطای ناشناخته'}
          </Text>
          <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 14 }}>
            {String(err?.stack ?? '').slice(0, 900)}
          </Text>
        </View>
      );
    }
    return this.props.children;
  }
}

export default function RootLayout() {
  const [i18nReady, setI18nReady] = useState(false);
  const [cacheReady, setCacheReady] = useState(false);
  // ⚠️ فونت برند باید **قبل از** اولین رندر آماده باشد؛ وگرنه اپ یک لحظه
  // با فونت سیستم نقاشی می‌شود و بعد پرش می‌کند.
  const [fontsLoaded, fontError] = useFonts(fontAssets);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    (async () => {
      // زبان ذخیره‌شده (یا زبان دستگاه) — نه همیشه فارسی
      const initial = await resolveInitialLanguage().catch(() => 'fa' as const);
      await setupI18n(initial).catch(() => {
        /* اگر ترجمه بارگذاری نشد، کلیدها نمایش داده می‌شوند — بهتر از کرش */
      });
      setI18nReady(true);
    })();
  }, []);

  /**
   * ⚠️ React Query در React Native خودش AppState را نمی‌شناسد. بدون این
   * اتصال، `refetchInterval` وقتی اپ در پس‌زمینه است هم ادامه می‌دهد —
   * یعنی گوشیِ در جیب هم هر ۵ ثانیه از سرور می‌پرسد «درس ساخته شد؟».
   */
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active');
    });
    return () => sub.remove();
  }, []);

  // ── کش دادهٔ صفحه‌ها: بازگردانی در بوت، نوشتن با تأخیر ─────────────
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let alive = true;

    (async () => {
      const cached = await getJson<DehydratedState>(QUERY_CACHE_KEY);
      if (alive && cached?.queries?.length) {
        try {
          hydrate(queryClient, cached);
        } catch {
          /* کش خراب → نادیده بگیر و از شبکه بخوان */
        }
      }
      if (!alive) return;
      setCacheReady(true);

      unsubscribe = queryClient.getQueryCache().subscribe(() => {
        if (persistTimer.current) clearTimeout(persistTimer.current);
        persistTimer.current = setTimeout(() => {
          try {
            const state = dehydrate(queryClient, {
              // فقط دادهٔ موفق ارزش نگه‌داشتن دارد
              shouldDehydrateQuery: (q) => q.state.status === 'success',
            });
            setJson(QUERY_CACHE_KEY, state);
          } catch {
            /* ignore */
          }
        }, PERSIST_DEBOUNCE_MS);
      });
    })();

    return () => {
      alive = false;
      if (persistTimer.current) clearTimeout(persistTimer.current);
      unsubscribe?.();
    };
  }, []);

  // خطای فونت نباید اپ را قفل کند؛ با فونت سیستم ادامه می‌دهیم.
  // خطاهای غیررندری (مثلاً موقع بارگذاری ماژول) هم در logcat بمانند
  useEffect(() => {
    type EU = {
      getGlobalHandler: () => (e: Error, fatal?: boolean) => void;
      setGlobalHandler: (h: (e: Error, fatal?: boolean) => void) => void;
    };
    const eu = (globalThis as unknown as { ErrorUtils?: EU }).ErrorUtils;
    if (!eu) return;
    const previous = eu.getGlobalHandler();
    eu.setGlobalHandler((err, fatal) => {
      console.error('[LLWA] fatal JS error:', err?.message, err?.stack, fatal);
      previous(err, fatal);
    });
    return () => eu.setGlobalHandler(previous);
  }, []);

  const ready = i18nReady && cacheReady && (fontsLoaded || Boolean(fontError));

  if (!ready) {
    // ⚠️ این فریم **قبل از** ThemeProvider رندر می‌شود، پس نمی‌تواند از
    // `useTheme()` بخواند. رنگ‌ها عمداً ثابت و برابر بوم برند هستند تا
    // اولین قابِ اپ سفید نزند (`UI/7.md`: bg #0B0C10، accent #FBBF24).
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B0C10' }}>
        <ActivityIndicator size="large" color="#FBBF24" />
      </View>
    );
  }

  return (
    <CrashBoundary>
      <SafeAreaProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <ThemedShell />
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </CrashBoundary>
  );
}
