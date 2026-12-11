import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from '../src/theme/ThemeProvider';
import { AuthProvider } from '../src/auth/AuthProvider';
import { setupI18n } from '../src/i18n';
import { useFonts } from 'expo-font';
import { fontAssets } from '../src/theme/fonts';

/**
 * پوستهٔ اپ.
 *
 * ترتیب provider ها مهم است:
 *   SafeArea → Theme (رنگ‌ها) → Query (داده) → Auth (نشست) → Stack
 *
 * i18n قبل از هر رندری آماده می‌شود تا هیچ صفحه‌ای با کلید خام دیده نشود.
 */

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // در اپ موبایل، بازگشت به اپ باید دادهٔ تازه بدهد ولی نه هر بار
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 0 },
  },
});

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
 * ⚠️ بیلد release هیچ red-box ندارد: یک خطای رندر ساده، اپ را بیصدا میبندد
 * و هیچ اثری از علت آن باقی نمیماند. این مرز، خطا را روی صفحه نشان میدهد
 * تا قابل عکاسی/گزارش باشد. رنگها عمداً ثابتاند چون این مرز بیرون
 * ThemeProvider قرار میگیرد.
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
  // ⚠️ فونت برند باید **قبل از** اولین رندر آماده باشد؛ وگرنه اپ یک لحظه
  // با فونت سیستم نقاشی می‌شود و بعد پرش می‌کند.
  const [fontsLoaded, fontError] = useFonts(fontAssets);

  useEffect(() => {
    setupI18n('fa')
      .catch(() => {
        /* اگر ترجمه بارگذاری نشد، کلیدها نمایش داده می‌شوند — بهتر از کرش */
      })
      .finally(() => setI18nReady(true));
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

  const ready = i18nReady && (fontsLoaded || Boolean(fontError));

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
