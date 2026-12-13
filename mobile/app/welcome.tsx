import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LANGUAGE_CATALOG } from '@llwa/shared/constants';
import { useTheme } from '../src/theme/ThemeProvider';
import { AppText, MonoText } from '../src/ui';
import i18n, {
  directionNeedsRestart,
  persistUiLanguage,
  type UiLanguage,
} from '../src/i18n';

/**
 * انتخاب زبان رابط — **اولین صفحهٔ اپ، پیش از ورود**.
 *
 * ⚠️ چرا مستقل از زبان است
 * ────────────────────────
 * این صفحه پیش از آن‌که کاربر زبانی را انتخاب کند نمایش داده می‌شود، پس
 * نمی‌تواند به هیچ زبانی وابسته باشد. به همین دلیل:
 *   • هیچ متن راهنمایی ندارد؛ فقط آیکون کره، نام برند و نام زبان‌ها.
 *   • هر زبان با **نام بومی خودش** نوشته شده (فارسی، English، العربية، …)
 *     تا کاربر با هر زبانی آن را بشناسد.
 *   • نام انگلیسی هر زبان به‌عنوان زیرنویس می‌آید (کمک به کسانی که خط بومی
 *     را نمی‌خوانند).
 *   • انتخاب با یک لمس انجام و بلافاصله ادامه داده می‌شود؛ دکمهٔ متنی لازم
 *     نیست.
 *
 * چیدمان از `LanguagePicker` (انتخابگر زبان هدف) الگو گرفته تا کاربر همان
 * زبان بصری را در هر دو جا ببیند.
 */

/** فقط زبان‌هایی که رابط کاربری به آن‌ها ترجمه شده است. */
const UI_OPTIONS = LANGUAGE_CATALOG.filter((l) => l.uiTranslated);

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // اگر کاربر قبلاً زبانی انتخاب کرده، همان را از قبل علامت بزن
  useEffect(() => {
    const current = i18n.language?.split('-')[0];
    if (current) setPicked(current);
  }, []);

  const choose = async (code: UiLanguage) => {
    if (busy) return;
    setBusy(true);
    setPicked(code);

    // ۱. ذخیره برای اجراهای بعدی
    await persistUiLanguage(code);

    // ۲. متن‌ها فوراً عوض می‌شوند
    await i18n.changeLanguage(code).catch(() => {});

    /**
     * ۳. جهت چیدمان از اجرای بعدی اعمال می‌شود (محدودیت خود React Native).
     * به کاربر در زبانِ تازه‌انتخاب‌شده اطلاع بده، وگرنه فکر می‌کند زبان
     * عوض نشده است.
     */
    if (directionNeedsRestart(code)) {
      Alert.alert(i18n.t('mobile.welcome.directionTitle'), i18n.t('mobile.welcome.directionBody'), [
        { text: i18n.t('common.ok'), onPress: () => router.replace('/') },
      ]);
      return;
    }

    router.replace('/');
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + 28,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: 20,
          gap: 22,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── سرصفحهٔ بدون متن ─────────────────────────────────────── */}
        <View style={{ alignItems: 'center', gap: 14, paddingBottom: 4 }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              backgroundColor: colors.accentSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="globe-outline" size={32} color={colors.accent} />
          </View>
          <MonoText size={13} tone="accent">
            LLWA
          </MonoText>
        </View>

        {/* ── فهرست زبان‌ها ────────────────────────────────────────── */}
        <View style={{ gap: 10 }}>
          {UI_OPTIONS.map((lang) => {
            const active = picked === lang.code;
            return (
              <Pressable
                key={lang.code}
                onPress={() => choose(lang.code as UiLanguage)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`${lang.nativeName} — ${lang.labelEn}`}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 14,
                  padding: 16,
                  borderRadius: 20,
                  backgroundColor: active ? colors.inverseSurface : colors.card,
                  borderWidth: active ? 2 : 1,
                  borderColor: active ? colors.accent : colors.border,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <AppText style={{ fontSize: 26 }}>{lang.flag ?? '🌐'}</AppText>

                <View style={{ flex: 1, gap: 2 }}>
                  <AppText
                    variant="bodyLg"
                    weight="700"
                    style={{ color: active ? colors.onInverseSurface : colors.text }}
                  >
                    {lang.nativeName}
                  </AppText>
                  <AppText
                    variant="small"
                    style={{ color: active ? '#475569' : colors.textHint }}
                  >
                    {lang.labelEn}
                  </AppText>
                </View>

                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: active ? colors.accent : colors.bgSecondary,
                  }}
                >
                  <Ionicons
                    name={active ? 'checkmark' : 'ellipse-outline'}
                    size={17}
                    color={active ? colors.onInverseSurface : colors.textHint}
                  />
                </View>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}
