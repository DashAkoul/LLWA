import React, { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AGE_GROUPS,
  LEARNING_GOALS,
  SKILL_LEVELS,
  TARGET_LANGUAGES,
  needsPlacementTest,
} from '@llwa/shared/constants';
import { api, ApiError } from '../src/api';
import { useAuth } from '../src/auth/AuthProvider';
import { useTheme } from '../src/theme/ThemeProvider';
import { AppText, Button, MonoText, Pill } from '../src/ui';
import { LanguagePicker, type LanguageOption } from '../src/components/LanguagePicker';
import { uiLanguageOptions } from '../src/i18n/uiLanguages';
import i18n from '../src/i18n';

/**
 * راه‌اندازی — چیدمان `UI/راه‌اندازی.html`.
 *
 * چرا هر قدم یک سؤال؟
 * ─────────────────────
 * یک تصمیم در هر صفحه: نرخ تکمیل بالاتر می‌رود و می‌توانیم قدم آخر را
 * متناسب با انتخاب‌های قبلی شاخه‌بندی کنیم. نشانگر پیشرفت «نوار قطعه‌قطعه»
 * است (یک قطعه برای هر قدم)، نه یک نوار پیوسته — چون تعداد قدم‌ها با
 * انتخاب زبان هدف عوض می‌شود و نوار پیوسته پرش می‌کرد.
 *
 * ترتیب قدم‌ها (مطابق طرح مرجع):
 *   ۱ زبان رابط → ۲ بازهٔ سنی → ۳ زبان هدف → ۴ گویش → ۵ هدف → ۶ زمان
 *   روزانه → ۷ سطح خوداظهاری
 *
 * ⚠️ قدم سطح **آخر** است، چون نتیجه‌اش مسیر را عوض می‌کند:
 *   • «از صفر»  ⇒ راه‌اندازی تمام و مستقیم به خانه
 *   • هر سطح دیگر ⇒ آزمون تعیین سطح، بعد خانه
 */

const MINUTE_OPTIONS = [10, 15, 20, 30, 45, 60];

type Step = 'ui' | 'age' | 'target' | 'dialect' | 'goal' | 'minutes' | 'level';

/**
 * زبان رابط — کل کاتالوگ (مثل زبان هدف)، با نشان `EN` برای زبان‌هایی که
 * بستهٔ ترجمه‌شان کامل نیست. ⚠️ پیش از این
 * `TARGET_LANGUAGES.filter(l => l.uiTranslated)` بود که همیشه فقط ۵ مورد
 * برمی‌گرداند، درحالی‌که کاتالوگ ۹۴ زبان دارد.
 */
const UI_OPTIONS = uiLanguageOptions();

export default function OnboardingScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { refreshUser, user } = useAuth();
  const router = useRouter();

  /** متن دوزبانهٔ داده‌های ثابت (برچسب‌های فارسی/انگلیسی در کاتالوگ) */
  const fa = (i18n.language ?? 'fa').startsWith('fa');
  const pick = (faText: string, enText: string) => (fa ? faText : enText);

  const [step, setStep] = useState<Step>('ui');
  /**
   * ⚠️ `string` است نه `UiLanguage`: کاربر می‌تواند از کل کاتالوگ انتخاب
   * کند، ولی فقط پنج زبان بستهٔ ترجمه دارند. سرور هم همین را می‌پذیرد
   * (`UI_LANGUAGE_CODES` هشتاد و چند کد دارد). نوعِ پنج‌عضوی فقط برای
   * `localeCodes` معنا داشت و این‌جا گمراه‌کننده بود.
   */
  const [uiLanguage, setUiLanguage] = useState<string>(
    user?.uiLanguage ?? i18n.language ?? 'fa'
  );
  const [ageGroup, setAgeGroup] = useState<string | null>(user?.ageGroup ?? null);
  const [targetLanguage, setTargetLanguage] = useState<string | null>(null);
  const [dialect, setDialect] = useState<string | null>(null);
  const [skillLevel, setSkillLevel] = useState<string | null>(null);
  const [learningGoal, setLearningGoal] = useState<string | null>(null);
  const [dailyMinutes, setDailyMinutes] = useState<number>(15);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [uiPickerOpen, setUiPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const selectedLanguage = useMemo<LanguageOption | null>(() => {
    if (!targetLanguage) return null;
    const catalog = TARGET_LANGUAGES as unknown as LanguageOption[];
    return catalog.find((l) => l.code === targetLanguage) ?? null;
  }, [targetLanguage]);

  const hasDialects = Boolean(selectedLanguage?.dialects?.length);

  const steps: Step[] = [
    'ui',
    'age',
    'target',
    ...(hasDialects ? (['dialect'] as Step[]) : []),
    'goal',
    'minutes',
    'level',
  ];
  const stepIndex = steps.indexOf(step);

  const goNext = () => {
    const next = steps[stepIndex + 1];
    if (next) setStep(next);
  };
  const goBack = () => {
    const prev = steps[stepIndex - 1];
    if (prev) setStep(prev);
  };

  /**
   * پایان راه‌اندازی.
   *
   * ⚠️ مسیر بسته به سطح خوداظهاری دو شاخه می‌شود. نسخهٔ قبل همیشه به
   * تب‌ها می‌رفت، پس آزمون تعیین سطح هرگز اجرا نمی‌شد.
   */
  const finish = async () => {
    await refreshUser().catch(() => {});
    await i18n.changeLanguage(uiLanguage).catch(() => {});

    if (needsPlacementTest(skillLevel)) {
      router.replace('/calibration?from=onboarding');
      return;
    }
    router.replace('/(tabs)');
  };

  const submit = async () => {
    if (!targetLanguage || !skillLevel || !learningGoal) return;
    setSaving(true);
    try {
      await api.onboarding({
        uiLanguage,
        targetLanguage,
        skillLevel,
        learningGoal,
        dailyMinutes,
        dialect,
        ageGroup,
        timezone: safeTimezone(),
      });
      await finish();
    } catch (err) {
      // ⚠️ اتصال ممکن است بعد از ذخیره شدن در سرور قطع شده باشد — دفعهٔ دوم
      // نباید آنبوردینگ را تکرار کرد؛ با me() مطمئن شو کار انجام شده است.
      if (err instanceof ApiError && err.code === 'NETWORK_ERROR') {
        try {
          const fresh = await api.me();
          if (fresh.user.onboardingDone) {
            await finish();
            return;
          }
        } catch {
          /* همان خطای شبکه را نشان بده */
        }
      }
      Alert.alert(
        err instanceof ApiError && err.code === 'NETWORK_ERROR'
          ? t('errors.network')
          : t('mobile.auth.failed'),
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSaving(false);
    }
  };

  /** عنوان و توضیح هر قدم — متن‌ها از طرح گرفته شده‌اند. */
  const copy = STEP_COPY[step];
  const isLast = stepIndex === steps.length - 1;
  const canAdvance =
    step === 'target' ? Boolean(targetLanguage) : step === 'level' ? Boolean(skillLevel) : true;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* ── سرصفحه + نوار قطعه‌قطعه ───────────────────────────────── */}
      <View style={{ paddingHorizontal: 20, paddingTop: insets.top + 12, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable
            onPress={goBack}
            disabled={stepIndex === 0}
            hitSlop={10}
            accessibilityLabel={t('common.back')}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: stepIndex === 0 ? 0.35 : 1,
            }}
          >
            {/* در RTL «عقب» یعنی فلش رو به راست */}
            <Ionicons name="arrow-forward" size={20} color={colors.text} />
          </Pressable>

          <Pill
            label={`STEP ${String(stepIndex + 1).padStart(2, '0')} / ${String(steps.length).padStart(2, '0')}`}
            tone="bgSecondary"
            color="accent"
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {steps.map((s, i) => (
            <View
              key={s}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: i <= stepIndex ? colors.accent : colors.cardElevated,
              }}
            />
          ))}
        </View>
      </View>

      {/* ── سؤال ──────────────────────────────────────────────────── */}
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'center',
          paddingHorizontal: 20,
          paddingVertical: 32,
          gap: 22,
        }}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: 8 }}>
          <AppText variant="caption" weight="600" tone="accent">
            {t(copy.kickerKey)}
          </AppText>
          <AppText variant="h1" weight="800">
            {t(copy.titleKey)}
          </AppText>
          <AppText variant="body" tone="textHint">
            {t(copy.subtitleKey)}
          </AppText>
        </View>

        <View style={{ gap: 8 }}>
          {/*
            ── زبان رابط ───────────────────────────────────────────
            مثل زبان هدف: یک ردیف که شیتِ جست‌وجوپذیر را باز می‌کند. با
            ردیف‌های درون‌خطی، ۹۴ زبان داخل ScrollView صفحه رندر می‌شد و
            اسکرول می‌شکست.
          */}
          {step === 'ui'
            ? (() => {
                const current = UI_OPTIONS.find((l) => l.code === uiLanguage);
                return (
                  <OptionCard
                    title={current ? `${current.flag ?? ''} ${current.nativeName}`.trim() : '—'}
                    desc={current?.labelEn}
                    active
                    onPress={() => setUiPickerOpen(true)}
                    trailingIcon="chevron-down"
                  />
                );
              })()
            : null}

          {/* ── بازهٔ سنی ─────────────────────────────────────────── */}
          {step === 'age'
            ? AGE_GROUPS.map((g) => (
                <OptionCard
                  key={g.code}
                  title={t(`mobile.onboarding.age${capitalize(g.code)}`)}
                  desc={t(`mobile.onboarding.age${capitalize(g.code)}Hint`)}
                  active={ageGroup === g.code}
                  onPress={() => {
                    setAgeGroup(g.code);
                    goNext();
                  }}
                />
              ))
            : null}

          {step === 'target' ? (
            <OptionCard
              title={
                selectedLanguage
                  ? `${selectedLanguage.flag ?? ''} ${selectedLanguage.nativeName}`.trim()
                  : t('mobile.settings.targetLanguage')
              }
              desc={selectedLanguage?.labelEn}
              active={Boolean(targetLanguage)}
              onPress={() => setPickerOpen(true)}
              trailingIcon="chevron-down"
            />
          ) : null}

          {step === 'dialect' && selectedLanguage?.dialects
            ? selectedLanguage.dialects.map((d) => (
                <OptionCard
                  key={d.code}
                  title={d.nativeName}
                  desc={d.labelEn}
                  active={dialect === d.code}
                  onPress={() => {
                    setDialect(d.code);
                    goNext();
                  }}
                />
              ))
            : null}

          {step === 'goal'
            ? LEARNING_GOALS.map((g) => (
                <OptionCard
                  key={g.code}
                  title={`${g.icon} ${pick(g.labelFa, g.labelEn)}`}
                  active={learningGoal === g.code}
                  onPress={() => {
                    setLearningGoal(g.code);
                    goNext();
                  }}
                />
              ))
            : null}

          {step === 'minutes'
            ? MINUTE_OPTIONS.map((m) => (
                <OptionCard
                  key={m}
                  title={`${m} ${t('mobile.settings.minutes')}`}
                  active={dailyMinutes === m}
                  onPress={() => setDailyMinutes(m)}
                />
              ))
            : null}

          {/*
            ── سطح خوداظهاری (قدم آخر) ────────────────────────────────
            زیرنویس هر گزینه می‌گوید بعدش چه اتفاقی می‌افتد: «صفر» یعنی
            بدون آزمون، بقیه یعنی آزمون کوتاه تعیین سطح.
          */}
          {step === 'level'
            ? SKILL_LEVELS.map((s) => (
                <OptionCard
                  key={s.code}
                  title={pick(s.labelFa, s.labelEn)}
                  desc={
                    s.code === 'ZERO'
                      ? t('mobile.onboarding.levelZeroHint')
                      : `${pick(s.hintFa, s.hintEn)} · ${t('mobile.onboarding.levelOtherHint')}`
                  }
                  active={skillLevel === s.code}
                  onPress={() => setSkillLevel(s.code)}
                />
              ))
            : null}
        </View>
      </ScrollView>

      {/* ── پانویس: دکمهٔ اصلی ────────────────────────────────────── */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: insets.bottom + 16,
          gap: 10,
        }}
      >
        <Button
          label={isLast ? t('mobile.onboarding.finish') : t('mobile.onboarding.next')}
          onPress={isLast ? submit : goNext}
          disabled={!canAdvance || (isLast && (!skillLevel || !learningGoal))}
          loading={saving}
          size="lg"
        />
        <MonoText size={11} tone="textHint" style={{ textAlign: 'center' }}>
          {`${stepIndex + 1} / ${steps.length}`}
        </MonoText>
      </View>

      <LanguagePicker
        visible={uiPickerOpen}
        onClose={() => setUiPickerOpen(false)}
        title={t('mobile.onboarding.kickerUi')}
        selected={uiLanguage}
        languages={UI_OPTIONS}
        onSelect={(lang) => {
          setUiLanguage(lang.code);
          i18n.changeLanguage(lang.code).catch(() => {});
          goNext();
        }}
      />

      <LanguagePicker
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t('mobile.settings.targetLanguage')}
        selected={targetLanguage}
        onSelect={(lang) => {
          setTargetLanguage(lang.code);
          // گویش قبلی برای زبان دیگر بی‌معنی است
          setDialect(null);
        }}
      />
    </View>
  );
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

/** متن هر قدم — بیرون از کامپوننت تا در هر رندر بازسازی نشود. */
const STEP_COPY: Record<Step, { kickerKey: string; titleKey: string; subtitleKey: string }> = {
  ui: {
    kickerKey: 'mobile.onboarding.kickerUi',
    titleKey: 'mobile.onboarding.titleUi',
    subtitleKey: 'mobile.onboarding.subtitleUi',
  },
  age: {
    kickerKey: 'mobile.onboarding.kickerAge',
    titleKey: 'mobile.onboarding.titleAge',
    subtitleKey: 'mobile.onboarding.subtitleAge',
  },
  target: {
    kickerKey: 'mobile.onboarding.kickerTarget',
    titleKey: 'mobile.onboarding.titleTarget',
    subtitleKey: 'mobile.onboarding.subtitleTarget',
  },
  dialect: {
    kickerKey: 'mobile.onboarding.kickerDialect',
    titleKey: 'mobile.onboarding.titleDialect',
    subtitleKey: 'mobile.onboarding.subtitleDialect',
  },
  level: {
    kickerKey: 'mobile.onboarding.kickerLevel',
    titleKey: 'mobile.onboarding.titleLevel',
    subtitleKey: 'mobile.onboarding.subtitleLevel',
  },
  goal: {
    kickerKey: 'mobile.onboarding.kickerGoal',
    titleKey: 'mobile.onboarding.titleGoal',
    subtitleKey: 'mobile.onboarding.subtitleGoal',
  },
  minutes: {
    kickerKey: 'mobile.onboarding.kickerMinutes',
    titleKey: 'mobile.onboarding.titleMinutes',
    subtitleKey: 'mobile.onboarding.subtitleMinutes',
  },
};

/**
 * کارت گزینه.
 *
 * حالت انتخاب‌شده در طرح **کارت سفید** است با حاشیهٔ کهربایی و تیک در دایرهٔ
 * طلایی؛ حالت عادی سطح تونال تیره. همین کنتراست است که «کدام را زده‌ام؟»
 * را بدون خواندن متن جواب می‌دهد.
 */
function OptionCard({
  title,
  desc,
  active,
  onPress,
  trailingIcon,
}: {
  title: string;
  desc?: string;
  active?: boolean;
  onPress: () => void;
  trailingIcon?: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useTheme();
  const fg = active ? colors.onInverseSurface : colors.text;
  const fgSub = active ? '#475569' : colors.textHint;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: Boolean(active) }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        padding: 16,
        borderRadius: 20,
        backgroundColor: active ? colors.inverseSurface : colors.card,
        borderWidth: active ? 2 : 1,
        borderColor: active ? colors.accent : colors.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyLg" weight="700" style={{ color: fg }}>
          {title}
        </AppText>
        {desc ? (
          <AppText variant="small" style={{ color: fgSub }}>
            {desc}
          </AppText>
        ) : null}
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
          name={trailingIcon ?? (active ? 'checkmark' : 'ellipse-outline')}
          size={17}
          color={active ? colors.onInverseSurface : colors.textHint}
        />
      </View>
    </Pressable>
  );
}

function safeTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Tehran';
  } catch {
    return 'Asia/Tehran';
  }
}
