import React, { useState } from 'react';
import { Alert, Image, Pressable, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LEARNING_GOALS, TARGET_LANGUAGES } from '@llwa/shared/constants';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme, type ThemeMode } from '../../src/theme/ThemeProvider';
import { AppText, Button, Divider, MonoText, Pill, Screen, Sheet } from '../../src/ui';
import { LanguagePicker } from '../../src/components/LanguagePicker';
import { uiLanguageOptions } from '../../src/i18n/uiLanguages';
import { TAB_DOCK_CLEARANCE } from './_layout';
import i18n, { persistUiLanguage } from '../../src/i18n';

/**
 * تنظیمات — چیدمان `UI/تنظیمات.html`.
 *
 * الگوی طرح: بخش‌های عنوان‌دار که هر کدام یک کارت با ردیف‌های جدا‌شده با
 * خط نازک هستند. هر ردیف = آیکون دایره‌ای + برچسب + مقدار فعلی + فلش.
 * ردیف‌های انتخاب‌دار یک Sheet باز می‌کنند (الگوی وب: منوی کشویی).
 *
 * ⚠️ فقط تنظیماتی که واقعاً در بک‌اند وجود دارند نمایش داده می‌شوند؛
 * کلید جعلی برای اعلان‌هایی که سرور نمی‌فرستد ساخته نشده.
 */

/**
 * ⚠️ فهرست زبان رابط از **کل کاتالوگ** می‌آید، نه پنج زبان دستی.
 *
 * نسخهٔ قبل یک آرایهٔ پنج‌عضوی ثابت داشت؛ کاربری که در صفحهٔ خوش‌آمد
 * «Deutsch» را انتخاب کرده بود، در تنظیمات نمی‌توانست ببیندش و فکر می‌کرد
 * زبانش ذخیره نشده.
 */
const UI_LANGUAGES = uiLanguageOptions();
const RTL_BASES = new Set(['fa', 'ar', 'he', 'ur', 'ps', 'ckb', 'sd', 'yi', 'dv']);
const directionOf = (code: string | undefined) =>
  RTL_BASES.has(String(code ?? '').split('-')[0] ?? '') ? 'RTL' : 'LTR';

const MINUTES = [10, 15, 20, 30, 45, 60];
const REMINDER_TIMES = ['07:00', '12:00', '18:00', '20:00', '21:00', '22:00'];

type SheetKind = 'ui' | 'target' | 'goal' | 'minutes' | 'theme' | 'time' | null;

export default function SettingsScreen() {
  const { t, i18n: i18nInstance } = useTranslation();
  const { colors, mode, setMode } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signOut, refreshUser } = useAuth();
  const [sheet, setSheet] = useState<SheetKind>(null);
  /**
   * انتخاب زبان رابط شیتِ خودش را دارد (نه `Sheet` عمومی): ۹۴ زبان با
   * جست‌وجو باید داخل FlatList رندر شوند، وگرنه اسکرول شیت می‌شکند.
   */
  const [uiPickerOpen, setUiPickerOpen] = useState(false);

  const patch = async (body: Record<string, unknown>) => {
    await api.updateProfile(body).catch(() => null);
    refreshUser().catch(() => {});
  };

  const changeLanguage = async (code: string) => {
    // ⚠️ اول ذخیرهٔ محلی: بدون این، زبان انتخابی در تنظیمات فقط تا اجرای
    // بعدی زنده می‌ماند و اپ با زبان قدیمی بالا می‌آمد.
    await persistUiLanguage(code);
    await i18nInstance.changeLanguage(code);
    await patch({ uiLanguage: code });
    setSheet(null);
  };

  const deleteAccount = () => {
    Alert.alert(t('mobile.settings.deleteAccount'), t('mobile.settings.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.remove'),
        style: 'destructive',
        onPress: async () => {
          await api.deleteAccount().catch(() => null);
          await signOut();
          router.replace('/sign-in');
        },
      },
    ]);
  };

  const langLabel = (code: string | undefined) => {
    const base = String(code ?? '').split('-')[0];
    return UI_LANGUAGES.find((l) => l.code === base)?.nativeName ?? (code ?? '—');
  };

  const targetLabel = (() => {
    const code = user?.targetLanguage;
    const found = (TARGET_LANGUAGES as unknown as { code: string; nativeName: string; flag?: string }[])
      .find((l) => l.code === code);
    return found ? `${found.flag ?? ''} ${found.nativeName}`.trim() : (code ?? '—');
  })();

  const goalLabel = (() => {
    const found = (LEARNING_GOALS as unknown as { code: string; labelFa: string }[])
      .find((g) => g.code === user?.learningGoal);
    return found?.labelFa ?? t('mobile.settings.goalUnset');
  })();

  const levelLabel = user?.skillLevel
    ? `${(user?.targetLanguage ?? 'en').toUpperCase()} · ${user.skillLevel}`
    : '—';

  const version = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <>
      <Screen bottomInset={TAB_DOCK_CLEARANCE} contentStyle={{ paddingHorizontal: 0 }}>
        {/* ── سرصفحهٔ اپ ──────────────────────────────────────────── */}
        <View
          style={{
            paddingTop: insets.top + 8,
            paddingHorizontal: 20,
            paddingBottom: 8,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Image
              source={require('../../assets/icon.png')}
              style={{ width: 36, height: 36, borderRadius: 8 }}
            />
            <View>
              <MonoText size={13} tone="accent">
                LLWA
              </MonoText>
              <MonoText size={11} tone="textHint">
                {levelLabel}
              </MonoText>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pill
              label={`${user?.streakCount ?? 0}D`}
              tone="bgSecondary"
              color="accent"
              style={{ alignSelf: 'center' }}
            />
            <Pressable
              onPress={() => router.push('/support')}
              hitSlop={8}
              accessibilityLabel={t('mobile.home.supportTitle')}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: colors.bgSecondary,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="notifications-outline" size={19} color={colors.text} />
            </Pressable>
          </View>
        </View>

        <View style={{ paddingHorizontal: 20, gap: 24, paddingTop: 8 }}>
          {/* ── عنوان صفحه ────────────────────────────────────────── */}
          <View style={{ gap: 2 }}>
            <AppText variant="caption" weight="600" tone="accent">
              {t('mobile.settings.kicker')}
            </AppText>
            <AppText variant="h1" weight="800">
              {t('mobile.settings.title')}
            </AppText>
          </View>

          {/* ── زبان و هدف یادگیری ─────────────────────────────────── */}
          <Section title={t('mobile.settings.sectionLanguage')}>
            <SettingRow
              icon="language"
              label={t('mobile.settings.language')}
              value={`${langLabel(i18nInstance.language)} · ${directionOf(i18nInstance.language)}`}
              onPress={() => setUiPickerOpen(true)}
              divider
            />
            <SettingRow
              icon="flag"
              label={t('mobile.settings.targetLanguage')}
              value={targetLabel}
              onPress={() => setSheet('target')}
              divider
            />
            <SettingRow
              icon="compass"
              label={t('mobile.settings.goal')}
              value={`${goalLabel} · ${user?.dailyMinutes ?? 15} ${t('mobile.settings.minutes')}`}
              onPress={() => setSheet('goal')}
              divider
            />
            <SettingRow
              icon="time"
              label={t('mobile.settings.dailyMinutes')}
              value={`${user?.dailyMinutes ?? 15} ${t('mobile.settings.minutes')}`}
              onPress={() => setSheet('minutes')}
              divider
            />
            <SettingRow
              icon="contrast"
              label={t('mobile.settings.theme')}
              value={
                mode === 'system'
                  ? t('mobile.settings.themeSystem')
                  : mode === 'light'
                    ? t('mobile.settings.themeLight')
                    : t('mobile.settings.themeDark')
              }
              onPress={() => setSheet('theme')}
            />
          </Section>

          {/* ── یادآور ─────────────────────────────────────────────── */}
          <Section title={t('mobile.settings.sectionNotifications')}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                paddingVertical: 14,
              }}
            >
              <View style={{ flex: 1 }}>
                <AppText variant="body" weight="600">
                  {t('mobile.settings.reminders')}
                </AppText>
                <AppText variant="caption" tone="textHint">
                  {t('mobile.settings.reminderHint', {
                    time: user?.reminderTime ?? '21:00',
                  })}
                </AppText>
              </View>
              <Switch
                value={Boolean(user?.reminderOn)}
                onValueChange={(v) => patch({ reminderOn: v })}
                trackColor={{ false: colors.cardElevated, true: colors.accentRing }}
                thumbColor={user?.reminderOn ? colors.accent : colors.textMuted}
              />
            </View>
            <Divider />
            <SettingRow
              icon="alarm"
              label={t('mobile.settings.reminderTime')}
              value={user?.reminderTime ?? '21:00'}
              onPress={() => setSheet('time')}
            />
          </Section>

          {/* ── حساب ───────────────────────────────────────────────── */}
          <Section title={t('mobile.settings.about')}>
            <SettingRow
              icon="mail"
              label={t('mobile.settings.accountEmail')}
              value={user?.email ?? user?.username ?? '—'}
              divider
            />
            <SettingRow
              icon="information-circle"
              label={t('mobile.settings.version')}
              value={version}
              divider
            />
            <SettingRow
              icon="help-buoy"
              label={t('mobile.support.title')}
              onPress={() => router.push('/support')}
            />
          </Section>

          <Button
            label={t('mobile.auth.logout')}
            variant="secondary"
            icon="log-out-outline"
            onPress={() =>
              Alert.alert(t('mobile.auth.logout'), undefined, [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('common.confirm'),
                  style: 'destructive',
                  onPress: () => {
                    signOut().then(() => router.replace('/sign-in'));
                  },
                },
              ])
            }
          />

          {/* ── حذف حساب — جدا و در پایین، مثل طرح ────────────────── */}
          <View
            style={{
              borderRadius: 24,
              borderWidth: 1,
              borderColor: colors.danger,
              backgroundColor: colors.dangerSoft,
              padding: 20,
              gap: 14,
            }}
          >
            <View style={{ gap: 4 }}>
              <AppText variant="title" weight="700" style={{ color: colors.dangerText }}>
                {t('mobile.settings.deleteTitle')}
              </AppText>
              <AppText variant="small" style={{ color: colors.dangerText, opacity: 0.9 }}>
                {t('mobile.settings.deleteConfirm')}
              </AppText>
            </View>
            <Button
              label={t('mobile.settings.deleteAccount')}
              variant="danger"
              icon="trash-outline"
              onPress={deleteAccount}
            />
          </View>
        </View>
      </Screen>

      {/* ── انتخاب زبان رابط (کل کاتالوگ، با جست‌وجو) ─────────────── */}
      <LanguagePicker
        visible={uiPickerOpen}
        onClose={() => setUiPickerOpen(false)}
        title={t('mobile.settings.language')}
        selected={i18nInstance.language}
        languages={UI_LANGUAGES}
        onSelect={(lang) => changeLanguage(lang.code)}
      />

      {/* ── شیت‌های انتخاب ────────────────────────────────────────── */}
      <Sheet visible={sheet !== null} onClose={() => setSheet(null)}>
        <View style={{ gap: 14, paddingBottom: 8 }}>
          {sheet === 'target' ? (
            <ChoiceList
              options={(TARGET_LANGUAGES as unknown as {
                code: string;
                nativeName: string;
                flag?: string;
              }[]).map((l) => ({
                key: l.code,
                label: `${l.flag ?? ''} ${l.nativeName}`.trim(),
              }))}
              selected={user?.targetLanguage}
              onSelect={(code) => {
                // ⚠️ گویش با تغییر زبان هدف بی‌معنی می‌شود؛ پاکش می‌کنیم
                patch({ targetLanguage: code, dialect: null });
                setSheet(null);
              }}
            />
          ) : null}

          {sheet === 'goal' ? (
            <ChoiceList
              options={(LEARNING_GOALS as unknown as { code: string; labelFa: string }[]).map((g) => ({
                key: g.code,
                label: g.labelFa,
              }))}
              selected={user?.learningGoal}
              onSelect={(code) => {
                patch({ learningGoal: code });
                setSheet(null);
              }}
            />
          ) : null}

          {sheet === 'minutes' ? (
            <ChoiceList
              options={MINUTES.map((m) => ({
                key: String(m),
                label: `${m} ${t('mobile.settings.minutes')}`,
              }))}
              selected={String(user?.dailyMinutes ?? 15)}
              onSelect={(v) => {
                patch({ dailyMinutes: Number(v) });
                setSheet(null);
              }}
            />
          ) : null}

          {sheet === 'theme' ? (
            <ChoiceList
              options={[
                { key: 'system', label: t('mobile.settings.themeSystem') },
                { key: 'light', label: t('mobile.settings.themeLight') },
                { key: 'dark', label: t('mobile.settings.themeDark') },
              ]}
              selected={mode}
              onSelect={(v) => {
                setMode(v as ThemeMode);
                setSheet(null);
              }}
            />
          ) : null}

          {sheet === 'time' ? (
            <ChoiceList
              options={REMINDER_TIMES.map((v) => ({ key: v, label: v }))}
              selected={user?.reminderTime ?? '21:00'}
              onSelect={(v) => {
                patch({ reminderTime: v, reminderOn: true });
                setSheet(null);
              }}
            />
          ) : null}
        </View>
      </Sheet>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────
// قطعه‌های محلی
// ─────────────────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 10 }}>
      <AppText variant="title" weight="700">
        {title}
      </AppText>
      <View
        style={{
          borderRadius: 24,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
          overflow: 'hidden',
        }}
      >
        {children}
      </View>
    </View>
  );
}

/** یک ردیف تنظیمات: آیکون دایره‌ای + برچسب + مقدار + فلش. */
function SettingRow({
  icon,
  label,
  value,
  onPress,
  divider,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  onPress?: () => void;
  divider?: boolean;
}) {
  const { colors } = useTheme();
  const content = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 14,
      }}
    >
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: colors.bgSecondary,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={17} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="body" weight="600" numberOfLines={1}>
          {label}
        </AppText>
        {value ? (
          <AppText variant="caption" tone="textHint" numberOfLines={1}>
            {value}
          </AppText>
        ) : null}
      </View>
      {onPress ? <Ionicons name="chevron-back" size={16} color={colors.textMuted} /> : null}
    </View>
  );

  return (
    <>
      {onPress ? (
        <Pressable onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
          {content}
        </Pressable>
      ) : (
        content
      )}
      {divider ? <Divider /> : null}
    </>
  );
}

/** فهرست انتخاب داخل شیت. */
function ChoiceList({
  options,
  selected,
  onSelect,
}: {
  options: { key: string; label: string; hint?: string }[];
  selected?: string | null;
  onSelect: (key: string) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 8 }}>
      {options.map((o) => {
        const active = selected === o.key;
        return (
          <Pressable
            key={o.key}
            onPress={() => onSelect(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderRadius: 18,
              backgroundColor: active ? colors.inverseSurface : colors.card,
              borderWidth: active ? 2 : 1,
              borderColor: active ? colors.accent : colors.border,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <View style={{ flex: 1 }}>
              <AppText
                variant="body"
                weight={active ? '700' : '500'}
                style={{ color: active ? colors.onInverseSurface : colors.text }}
              >
                {o.label}
              </AppText>
              {o.hint ? (
                <AppText
                  variant="caption"
                  style={{ color: active ? '#475569' : colors.textHint }}
                >
                  {o.hint}
                </AppText>
              ) : null}
            </View>
            <View
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: active ? colors.accent : colors.bgSecondary,
              }}
            >
              <Ionicons
                name={active ? 'checkmark' : 'ellipse-outline'}
                size={15}
                color={active ? colors.onInverseSurface : colors.textHint}
              />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
