import React, { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/theme/ThemeProvider';
import { AppText, MonoText } from '../src/ui';
import { familyForWeight } from '../src/theme/fonts';
import i18n, {
  directionNeedsRestart,
  persistUiLanguage,
} from '../src/i18n';
import { uiLanguageOptions, type UiLanguageOption } from '../src/i18n/uiLanguages';

/**
 * انتخاب زبان رابط — **اولین صفحهٔ اپ، پیش از ورود**.
 *
 * ── چرا مستقل از زبان است (بند ۴ گزارش) ────────────────────────────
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
 * ── چرا کل کاتالوگ (بند ۳ گزارش) ──────────────────────────────────
 * پیش از این فقط ۵ زبان نشان داده می‌شد، درحالی‌که انتخابگر زبان هدف ۹۴
 * مورد با جست‌وجو دارد. حالا همان کاتالوگ کامل + جست‌وجو، با نشان `EN`
 * برای زبان‌هایی که بستهٔ ترجمه‌شان هنوز کامل نیست. جزئیات در
 * `src/i18n/uiLanguages.ts`.
 *
 * ⚠️ لیست داخل `FlatList` است نه `ScrollView` — درس‌آموختهٔ وب: با
 * ScrollView تودرتو فقط چند ردیف اول رندر می‌شد («فقط ۷ زبان دیده می‌شد»).
 */
const OPTIONS = uiLanguageOptions();

export default function WelcomeScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string | null>(() => i18n.language?.split('-')[0] ?? null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return OPTIONS;
    return OPTIONS.filter(
      (l) =>
        l.nativeName.toLowerCase().includes(needle) ||
        l.labelEn.toLowerCase().includes(needle) ||
        l.code.toLowerCase().includes(needle)
    );
  }, [q]);

  const choose = async (code: string) => {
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
      {/* ── سرصفحهٔ بدون متن ─────────────────────────────────────── */}
      <View
        style={{
          alignItems: 'center',
          gap: 12,
          paddingTop: insets.top + 24,
          paddingHorizontal: 20,
          paddingBottom: 14,
        }}
      >
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 30,
            backgroundColor: colors.accentSoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name="globe-outline" size={30} color={colors.accent} />
        </View>
        <MonoText size={13} tone="accent">
          LLWA
        </MonoText>

        {/*
          ── نقشهٔ راه بدون کلمه ────────────────────────────────────────
          این صفحه **پیش از** انتخاب زبان دیده می‌شود، پس هیچ متنی نمی‌تواند
          مقصودش را برساند. سه آیکون، ترتیب کار را می‌گویند:
          زبان → حساب → درس. مرحلهٔ فعال (زبان) کهربایی و بقیه محو هستند،
          پس کاربر می‌فهمد «اینجا اول زبان را انتخاب می‌کنم».
        */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
          {(
            [
              { icon: 'language-outline', active: true },
              { icon: 'person-outline', active: false },
              { icon: 'book-outline', active: false },
            ] as const
          ).map((s, i) => (
            <View key={s.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {i > 0 ? (
                <Ionicons name="chevron-back" size={12} color={colors.textMuted} />
              ) : null}
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: s.active ? colors.accent : colors.bgSecondary,
                  borderWidth: s.active ? 0 : 1,
                  borderColor: colors.border,
                }}
              >
                <Ionicons
                  name={s.icon}
                  size={17}
                  color={s.active ? colors.onInverseSurface : colors.textMuted}
                />
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* ── جست‌وجو (بدون متن راهنما — فقط آیکون) ─────────────────── */}
      <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: colors.bgSecondary,
            borderRadius: 14,
            paddingHorizontal: 12,
            height: 46,
          }}
        >
          <Ionicons name="search" size={17} color={colors.textHint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="…"
            placeholderTextColor={colors.textMuted}
            style={{
              flex: 1,
              color: colors.text,
              fontSize: 15,
              fontFamily: familyForWeight('400'),
              paddingVertical: 0,
            }}
            autoCorrect={false}
            autoCapitalize="none"
          />
          {q ? (
            <Pressable onPress={() => setQ('')} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* ── فهرست کامل کاتالوگ ──────────────────────────────────── */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.code}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={16}
        windowSize={9}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + 24,
          gap: 8,
        }}
        renderItem={({ item }) => (
          <LanguageRow
            item={item}
            active={picked === item.code}
            colors={colors}
            onPress={() => choose(item.code)}
          />
        )}
        ListEmptyComponent={
          <AppText variant="small" tone="textHint" align="center" style={{ marginTop: 30 }}>
            —
          </AppText>
        }
      />
    </View>
  );
}

function LanguageRow({
  item,
  active,
  colors,
  onPress,
}: {
  item: UiLanguageOption;
  active: boolean;
  colors: ReturnType<typeof useTheme>['colors'];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={`${item.nativeName} — ${item.labelEn}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 13,
        paddingVertical: 13,
        paddingHorizontal: 15,
        borderRadius: 18,
        backgroundColor: active ? colors.inverseSurface : colors.card,
        borderWidth: active ? 2 : 1,
        borderColor: active ? colors.accent : colors.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <AppText style={{ fontSize: 24 }}>{item.flag ?? '🌐'}</AppText>

      <View style={{ flex: 1, gap: 2 }}>
        <AppText
          variant="bodyLg"
          weight="700"
          style={{ color: active ? colors.onInverseSurface : colors.text }}
        >
          {item.nativeName}
        </AppText>
        <AppText variant="small" style={{ color: active ? '#475569' : colors.textHint }}>
          {item.labelEn}
        </AppText>
      </View>

      {/*
        نشان وضعیت: `EN` یعنی بستهٔ ترجمه هنوز کامل نیست و رابط فعلاً
        انگلیسی نمایش داده می‌شود. بدون این نشان، کاربر عربی را انتخاب
        می‌کرد و انتظار رابط عربی داشت.
      */}
      {item.badge ? (
        <View
          style={{
            paddingHorizontal: 7,
            paddingVertical: 3,
            borderRadius: 7,
            backgroundColor: active ? 'rgba(255,255,255,0.16)' : colors.bgSecondary,
          }}
        >
          <MonoText size={9} style={{ color: active ? colors.onInverseSurface : colors.textHint }}>
            {item.badge}
          </MonoText>
        </View>
      ) : null}

      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: active ? colors.accent : colors.bgSecondary,
        }}
      >
        <Ionicons
          name={active ? 'checkmark' : 'ellipse-outline'}
          size={16}
          color={active ? colors.onInverseSurface : colors.textHint}
        />
      </View>
    </Pressable>
  );
}
