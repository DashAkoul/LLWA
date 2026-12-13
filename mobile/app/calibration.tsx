import React, { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation } from '@tanstack/react-query';
import { api } from '../src/api';
import type { CalibrationItem } from '../src/api';
import { useAuth } from '../src/auth/AuthProvider';
import { useTheme } from '../src/theme/ThemeProvider';
import { useSpeech } from '../src/hooks/useSpeech';
import { AppText, Button, Card, EmptyState, MonoText, Pill } from '../src/ui';

/**
 * آزمون تعیین سطح — چیدمان `UI/آزمون تعیین سطح.html`.
 *
 * فراخوانی AI #۱ محصول: تولید سؤال بر اساس زبان مبدأ/مقصد، سطح خوداظهاری
 * و هدف کاربر. نتیجه، سطح دقیق در همهٔ مهارت‌های مرتبط با آن هدف است.
 *
 * ⚠️ زمان پاسخ هر سؤال اندازه‌گیری می‌شود؛ سرعت پاسخ یکی از سیگنال‌های
 * تعیین سطح است (حدس زدن تصادفی سریع‌تر از دانستن نیست، ولی تأمل طولانی
 * نشانهٔ عدم تسلط است).
 *
 * چیدمان: یک سؤال در هر صفحه، نوار قطعه‌قطعه به‌جای نوار پیوسته، جملهٔ
 * زبان هدف روی کارت تیره و LTR، گزینه‌ها به‌صورت کارت (انتخاب‌شده = کارت
 * سفید با حاشیهٔ کهربایی).
 */
export default function CalibrationScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  /**
   * `from=onboarding` یعنی این آزمون بخشی از راه‌اندازی است.
   * ⚠️ در آن حالت `router.back()` کاربر را به آنبوردینگ برمی‌گرداند
   * (چون با `replace` آمده‌ایم) و همان‌جا گیر می‌افتد؛ باید صریحاً به
   * تب‌ها برود.
   */
  const { from } = useLocalSearchParams<{ from?: string }>();
  const fromOnboarding = from === 'onboarding';
  const leave = () => {
    if (fromOnboarding) router.replace('/(tabs)');
    else router.back();
  };
  const { refreshUser } = useAuth();
  const { speak } = useSpeech();

  const [items, setItems] = useState<CalibrationItem[] | null>(null);
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answers, setAnswers] = useState<
    { term: string; isCorrect: boolean; responseMs: number }[]
  >([]);
  const [result, setResult] = useState<{ estimated: string; scorePct: number } | null>(null);
  const shownAt = useRef(Date.now());

  const startMut = useMutation({
    mutationFn: () => api.calibrationTest(),
    onSuccess: (res) => {
      if (res.alreadyCalibrated) {
        setResult(res.calibration ?? { estimated: '—', scorePct: 0 });
        return;
      }
      setItems(res.items ?? []);
      shownAt.current = Date.now();
    },
  });

  const submitMut = useMutation({
    mutationFn: () => api.calibrationSubmit({ answers }),
    onSuccess: (res) => {
      setResult({ estimated: res.estimated, scorePct: res.scorePct });
      refreshUser().catch(() => {});
    },
  });

  const current = items?.[index];

  const next = () => {
    if (!current || selected === null) return;
    const isCorrect = selected === current.correctIndex;
    const updated = [
      ...answers,
      { term: current.term, isCorrect, responseMs: Date.now() - shownAt.current },
    ];
    setAnswers(updated);
    setSelected(null);
    shownAt.current = Date.now();

    if (index + 1 < (items?.length ?? 0)) {
      setIndex(index + 1);
    } else {
      // آخرین سؤال — ارسال همهٔ پاسخ‌ها
      submitMut.mutate();
      setAnswers(updated);
    }
  };

  const title = t('calibration.title', { defaultValue: t('mobile.calibration.title') });

  // ── نتیجه ───────────────────────────────────────────────────────
  if (result) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          paddingHorizontal: 20,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 }}>
          <View
            style={{
              width: 104,
              height: 104,
              borderRadius: 52,
              backgroundColor: colors.accent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AppText variant="display" weight="800" style={{ color: colors.onInverseSurface }}>
              {result.estimated}
            </AppText>
          </View>
          <AppText variant="h1" weight="800" align="center">
            {t('mobile.calibration.resultTitle')}
          </AppText>
          <Pill
            label={`${Math.round(result.scorePct)}%`}
            tone="bgSecondary"
            color="accent"
          />
          <AppText variant="body" tone="textHint" align="center" style={{ maxWidth: 300 }}>
            {t('mobile.calibration.resultBody')}
          </AppText>
        </View>
        <Button label={t('common.done')} onPress={leave} size="lg" />
      </View>
    );
  }

  // ── در حال ارسال ────────────────────────────────────────────────
  if (submitMut.isPending) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
        }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
        <AppText variant="small" tone="textHint">
          {t('mobile.calibration.scoring')}
        </AppText>
      </View>
    );
  }

  // ── صفحهٔ شروع ──────────────────────────────────────────────────
  if (!items) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.bg,
          paddingHorizontal: 20,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 16,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable
            onPress={leave}
            hitSlop={10}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="arrow-forward" size={20} color={colors.text} />
          </Pressable>
          <Pill label="PLACEMENT" tone="bgSecondary" color="accent" />
        </View>

        <View style={{ flex: 1, justifyContent: 'center', gap: 22 }}>
          <View style={{ gap: 10 }}>
            <AppText variant="caption" weight="600" tone="accent">
              {t('mobile.calibration.kicker')}
            </AppText>
            <AppText variant="h1" weight="800">
              {title}
            </AppText>
            <AppText variant="body" tone="textHint">
              {t('mobile.calibration.intro')}
            </AppText>
          </View>

          <Card style={{ gap: 12 }}>
            <Bullet text={t('mobile.calibration.bullet1')} />
            <Bullet text={t('mobile.calibration.bullet2')} />
            <Bullet text={t('mobile.calibration.bullet3')} />
          </Card>

          {/*
            ⚠️ شکستِ ساخت آزمون باید **دیده** شود، نه اینکه دکمه ساکت بماند.
            نسخهٔ قبل هیچ شاخهٔ خطایی نداشت: اگر سرویس هوش مصنوعی یا شبکه
            پاسخ نمی‌داد، اسپینر دکمه تمام می‌شد و کاربر روی همان صفحه گیر
            می‌کرد — که از بیرون «آزمون بالا نمی‌آید» دیده می‌شد.
          */}
          {startMut.isError ? (
            <Card style={{ gap: 10, borderColor: colors.warning }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="cloud-offline-outline" size={17} color={colors.warning} />
                <AppText variant="body" weight="700" style={{ color: colors.text }}>
                  {t('mobile.calibration.failed')}
                </AppText>
              </View>
              <Button
                label={t('common.retry')}
                size="sm"
                variant="secondary"
                icon="refresh"
                onPress={() => startMut.mutate()}
              />
            </Card>
          ) : null}
        </View>

        <View style={{ gap: 10 }}>
          <Button
            label={t('mobile.calibration.start')}
            onPress={() => startMut.mutate()}
            loading={startMut.isPending}
            size="lg"
          />
          {/*
            راه خروج همیشه باز است: آزمون بخشی از راه‌اندازی است، پس کاربر
            نباید به‌خاطر یک خطای سرور در آنبوردینگ زندانی شود.
          */}
          {fromOnboarding ? (
            <Pressable onPress={leave} hitSlop={8} style={{ alignSelf: 'center' }}>
              <AppText variant="small" tone="textHint">
                {t('mobile.calibration.skip')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  if (!current) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 40 }}>
        <EmptyState icon="help-circle-outline" title="—" />
      </View>
    );
  }

  // ── سؤال ────────────────────────────────────────────────────────
  const prompt =
    current.kind === 'LISTENING'
      ? t('mobile.lesson.chooseWord')
      : t('mobile.lesson.chooseMeaning');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* سرصفحه + نوار قطعه‌قطعه */}
      <View style={{ paddingHorizontal: 20, paddingTop: insets.top + 12, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable
            onPress={leave}
            hitSlop={10}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: colors.bgSecondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="arrow-forward" size={20} color={colors.text} />
          </Pressable>

          <Pill
            label={`QUESTION ${String(index + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`}
            tone="bgSecondary"
            color="accent"
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {items.map((_, i) => (
            <View
              key={i}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: i <= index ? colors.accent : colors.cardElevated,
              }}
            />
          ))}
        </View>
      </View>

      {/* سؤال */}
      <View style={{ flex: 1, paddingHorizontal: 20, paddingVertical: 24, gap: 20 }}>
        <View style={{ gap: 10 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <AppText variant="caption" weight="600" tone="accent" style={{ flex: 1 }}>
              {t('mobile.calibration.kicker')}
            </AppText>
            <Pill
              label={current.kind === 'LISTENING' ? 'LISTENING' : 'VOCAB'}
              tone="bgSecondary"
              color="textHint"
            />
          </View>

          <AppText variant="title" weight="700">
            {prompt}
          </AppText>

          {/* جملهٔ زبان هدف — همیشه LTR و روی سطح تیره */}
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: colors.border,
              padding: 16,
              gap: 12,
            }}
          >
            <AppText
              variant="bodyLg"
              weight="600"
              style={{ writingDirection: 'ltr', textAlign: 'left' }}
            >
              {current.term}
            </AppText>

            {current.kind === 'LISTENING' ? (
              <Pressable
                onPress={() => speak(current.term, 'en')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  height: 44,
                  borderRadius: 999,
                  backgroundColor: colors.accentSoft,
                }}
              >
                <Ionicons name="volume-high" size={18} color={colors.accent} />
                <AppText variant="small" weight="700" tone="accent">
                  {t('mobile.lesson.playAudio')}
                </AppText>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* گزینه‌ها */}
        <View style={{ gap: 8 }}>
          {current.options.map((opt, i) => {
            const active = selected === i;
            const persian = /[\u0600-\u06FF]/.test(opt);
            return (
              <Pressable
                key={i}
                onPress={() => setSelected(i)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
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
                <AppText
                  variant="bodyLg"
                  weight={active ? '700' : '500'}
                  style={{
                    flex: 1,
                    color: active ? colors.onInverseSurface : colors.text,
                    writingDirection: persian ? 'rtl' : 'ltr',
                    textAlign: persian ? 'right' : 'left',
                  }}
                >
                  {opt}
                </AppText>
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
      </View>

      {/* پانویس */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          paddingBottom: insets.bottom + 16,
          gap: 10,
        }}
      >
        {index === items.length - 1 ? (
          <AppText variant="caption" tone="textHint" align="center">
            {t('mobile.calibration.finishNote')}
          </AppText>
        ) : null}
        <Button
          label={index === items.length - 1 ? t('mobile.calibration.finish') : t('common.next')}
          onPress={next}
          disabled={selected === null}
          size="lg"
        />
        <MonoText size={11} tone="textHint" style={{ textAlign: 'center' }}>
          {`${index + 1} / ${items.length}`}
        </MonoText>
      </View>
    </View>
  );
}

function Bullet({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <Ionicons
        name="checkmark-circle"
        size={17}
        color={colors.accent}
        style={{ marginTop: 2 }}
      />
      <AppText variant="small" style={{ flex: 1 }}>
        {text}
      </AppText>
    </View>
  );
}
