import React, { useMemo } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
import {
  AppText,
  EmptyState,
  MonoText,
  Pill,
  ProgressBar,
  Screen,
  WhiteCard,
} from '../../src/ui';
import { TAB_DOCK_CLEARANCE } from './_layout';

/**
 * وضعیت و پیشرفت — چیدمان `UI/وضعیت.html`.
 *
 * اصل محصول: کاربر باید در هر قدم «پیشرفت خودش را ببیند». پس این صفحه
 * اول شاخص‌های مثبت را نشان می‌دهد، بعد نقاط ضعف را به‌عنوان «فرصت» نه
 * «شکست».
 *
 * سه بلوک طرح:
 *   ۱. رادار مهارت‌ها روی کارت سفید (تنها سطح روشن صفحه → بیشترین توجه)
 *   ۲. نقشهٔ مراحل با مرحلهٔ فعلی روی کارت کهربایی
 *   ۳. نمودار ستونی ۷ ستونه — چون API «دقیقهٔ روزانه» نمی‌دهد، همان
 *      قالب را با دادهٔ واقعیِ موجود پر کرده‌ایم: توزیع واژه‌ها در
 *      جعبه‌های لایتنر (۵ جعبه → ۵ ستون). قالب عوض نشده، داده صادق است.
 */
export default function ProgressScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();

  const { data, isLoading } = useQuery({
    queryKey: ['progress'],
    queryFn: () => api.progress(),
  });

  const { data: home } = useQuery({ queryKey: ['home'], queryFn: () => api.home() });

  /**
   * ⚠️ شکل داده `data.dashboard` است، نه `data.metrics`/`data.words`/`data.streak`.
   * خواندن فیلدهای قدیمی همه‌چیز را صفر می‌کرد — همان باگی که رادار را خالی
   * نشان می‌داد.
   */
  const d = data?.dashboard;
  const learning = d?.wordLists?.learning ?? [];
  const consolidated = d?.wordLists?.mastered ?? [];
  const errors = d?.errorProfile ?? [];
  const map = home?.map;
  /** نقشهٔ اجرایی پنج‌سطحی — از `home` می‌آید (همان کش تب خانه) */
  const roadmap = home?.roadmap ?? null;

  /**
   * چهار محور رادار.
   *
   * منبع اصلی `skillBreakdown` است: سرور همیشه **دقیقاً چهار** محور
   * (vocabulary / accuracy / retention / consistency) برمی‌گرداند و برچسب
   * فارسی هر چهار در `skills.*` موجود است. اگر خالی بود، از
   * `skillMastery` (کلیدهای UPPERCASE) و در آخر از شاخص‌های کیفیت
   * استفاده می‌کنیم تا رادار هرگز بی‌محور نماند.
   */
  const radarAxes = useMemo(() => {
    const skillLabel = (key: string) =>
      t(`skills.${key.toLowerCase()}`, { defaultValue: key });

    const fromBreakdown = (d?.skillBreakdown ?? [])
      .filter((s) => typeof s?.area === 'string')
      .map((s) => ({ label: skillLabel(s.area), pct: clamp(s.score) }));
    if (fromBreakdown.length >= 3) return fromBreakdown.slice(0, 4);

    const fromMastery = (d?.skillMastery ?? [])
      .filter((s) => (s?.total ?? 0) > 0)
      .slice(0, 4)
      .map((s) => ({ label: skillLabel(s.skill), pct: clamp(s.pct) }));
    if (fromMastery.length >= 3) return fromMastery;

    return [
      { label: t('mobile.progress.accuracy'), pct: clamp(d?.accuracyPct ?? 0) },
      { label: t('mobile.progress.recall'), pct: clamp(d?.delayedRecallPct ?? 0) },
      { label: t('mobile.progress.transfer'), pct: clamp(d?.transferPct ?? 0) },
      // نرخ کمک پایین خوب است، پس معکوسش را به‌عنوان «استقلال» نشان می‌دهیم
      { label: t('mobile.progress.help'), pct: clamp(100 - (d?.helpRatePct ?? 0)) },
    ];
  }, [
    d?.skillBreakdown,
    d?.skillMastery,
    d?.accuracyPct,
    d?.delayedRecallPct,
    d?.transferPct,
    d?.helpRatePct,
    t,
  ]);

  const avgPct = Math.round(
    radarAxes.reduce((sum, a) => sum + a.pct, 0) / Math.max(1, radarAxes.length)
  );

  /** توزیع واژه‌ها در جعبه‌های لایتنر — منبع نمودار ستونی. */
  const boxDist = useMemo(() => {
    const counts = [0, 0, 0, 0, 0];
    for (const w of [...learning, ...consolidated]) {
      const idx = Math.min(4, Math.max(0, (w.box ?? 1) - 1));
      counts[idx] += 1;
    }
    return counts;
  }, [learning, consolidated]);

  const totalWords = boxDist.reduce((a, b) => a + b, 0);
  const maxBox = Math.max(1, ...boxDist);

  const stagePct = map?.totalStages
    ? clamp((map.stageIndex / Math.max(1, map.totalStages)) * 100)
    : 0;

  const levelLabel = useMemo(() => {
    const lang = (user?.targetLanguage ?? 'en').toUpperCase();
    const stage = map?.currentStage?.trim();
    return stage ? `${lang} · ${stage}` : lang;
  }, [user?.targetLanguage, map?.currentStage]);

  // ⚠️ اگر دادهٔ کش‌شده داریم (آفلاین)، اسپینر نشان نده
  if (isLoading && !d) {
    return (
      <View
        style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  const isEmpty =
    !(d?.lessonsCompleted ?? 0) &&
    !learning.length &&
    !consolidated.length &&
    avgPct === 0 &&
    !roadmap;

  return (
    <Screen bottomInset={TAB_DOCK_CLEARANCE} contentStyle={{ paddingHorizontal: 0 }}>
      {/* ── سرصفحهٔ اپ ────────────────────────────────────────────── */}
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
            label={`${d?.streakCount ?? user?.streakCount ?? 0}D`}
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
        {/* ── عنوان صفحه ──────────────────────────────────────────── */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ gap: 2 }}>
            <AppText variant="caption" weight="600" tone="accent">
              {t('mobile.progress.kicker')}
            </AppText>
            <AppText variant="h1" weight="800">
              {t('mobile.progress.title')}
            </AppText>
          </View>
          <Pill
            label={`STAGE ${map?.stageIndex ?? 0}/${map?.totalStages ?? 0}`}
            tone="bgSecondary"
            color="accent"
          />
        </View>

        {isEmpty ? (
          <EmptyState icon="bar-chart-outline" title={t('mobile.progress.noData')} />
        ) : (
          <>
            {/* ── ۱. رادار مهارت‌ها روی کارت سفید ─────────────────── */}
            <WhiteCard style={{ padding: 20, gap: 14 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <AppText variant="title" weight="700" style={{ color: colors.onInverseSurface }}>
                  {t('mobile.progress.radarTitle')}
                </AppText>
                <Pill
                  label={`AVG ${avgPct}%`}
                  tone="accent"
                  color="onInverseSurface"
                  style={{ alignSelf: 'center' }}
                />
              </View>

              <RadarChart axes={radarAxes} accent={colors.accent} ink={colors.onInverseSurface} />

              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                  borderTopWidth: 1,
                  borderTopColor: '#E2E8F0',
                  paddingTop: 12,
                }}
              >
                <AppText variant="caption" style={{ color: '#475569' }}>
                  {t('mobile.progress.mastered')}
                </AppText>
                {radarAxes
                  .filter((a) => a.pct >= 70)
                  .slice(0, 3)
                  .map((a) => (
                    <View
                      key={a.label}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 3,
                        borderRadius: 999,
                        backgroundColor: '#F1F5F9',
                      }}
                    >
                      <AppText variant="caption" style={{ color: colors.onInverseSurface }}>
                        {a.label}
                      </AppText>
                    </View>
                  ))}
                {radarAxes.filter((a) => a.pct >= 70).length === 0 ? (
                  <AppText variant="caption" style={{ color: '#94A3B8' }}>
                    {t('mobile.progress.noneYet')}
                  </AppText>
                ) : null}
              </View>
            </WhiteCard>

            {/* ── ۲. نقشهٔ مراحل ───────────────────────────────────── */}
            {map ? (
              <View
                style={{
                  borderRadius: 24,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  padding: 20,
                  gap: 16,
                }}
              >
                <View style={{ gap: 4 }}>
                  <AppText variant="caption" weight="600" tone="accent">
                    {`${t('mobile.home.objective')}: ${map.objective}`}
                  </AppText>
                  <AppText variant="title" weight="700">
                    {t('mobile.progress.stageMap')}
                  </AppText>
                </View>

                <View style={{ gap: 12 }}>
                  {/* مرحله‌های کامل‌شده — نوار پر */}
                  {Array.from({ length: Math.max(0, (map.stageIndex ?? 0) - 1) })
                    .slice(0, 2)
                    .map((_, i) => (
                      <MilestoneBar
                        key={`done-${i}`}
                        label={`${i + 1}. ${map.currentStage}`}
                        pct={100}
                        done
                      />
                    ))}

                  {/* مرحلهٔ فعلی — کارت کهربایی */}
                  <View
                    style={{
                      backgroundColor: colors.accent,
                      borderRadius: 20,
                      padding: 16,
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <AppText
                        variant="body"
                        weight="700"
                        numberOfLines={1}
                        style={{ color: colors.onInverseSurface, flex: 1 }}
                      >
                        {`${map.stageIndex}. ${map.currentStage}`}
                      </AppText>
                      <MonoText size={11} tone="onInverseSurface">
                        {`${Math.round(stagePct)}%`}
                      </MonoText>
                    </View>
                    <View
                      style={{
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: colors.onInverseSurface,
                        opacity: 0.25,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          width: `${stagePct}%`,
                          height: '100%',
                          borderRadius: 4,
                          backgroundColor: colors.onInverseSurface,
                        }}
                      />
                    </View>
                    <AppText
                      variant="caption"
                      style={{ color: colors.onInverseSurface, opacity: 0.8 }}
                    >
                      {t('mobile.progress.stageRemaining', {
                        left: Math.max(0, (map.totalStages ?? 0) - (map.stageIndex ?? 0)),
                      })}
                    </AppText>
                  </View>

                  {/* معیارهای عبور از مرحله — همان «خرده‌اهداف» طرح */}
                  {map.criteria?.slice(0, 3).map((c, i) => (
                    <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Ionicons
                        name="ellipse-outline"
                        size={16}
                        color={colors.textMuted}
                      />
                      <AppText variant="caption" tone="textHint" style={{ flex: 1 }}>
                        {c}
                      </AppText>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* ── ۲.۵ نقشهٔ راه پنج‌سطحی ─────────────────────────────── */}
            {roadmap ? (
              <Pressable
                onPress={() => router.push('/(tabs)/roadmap')}
                style={{
                  borderRadius: 24,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  padding: 20,
                  gap: 14,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <View style={{ gap: 2, flex: 1 }}>
                    <AppText variant="title" weight="700">
                      {t('mobile.progress.roadmapTitle')}
                    </AppText>
                    <AppText variant="caption" tone="textHint">
                      {t('mobile.progress.roadmapHint')}
                    </AppText>
                  </View>
                  <Pill
                    label={
                      roadmap.locked ? t('mobile.roadmap.locked') : t('mobile.roadmap.draft')
                    }
                    tone={roadmap.locked ? 'successSoft' : 'warningSoft'}
                    color={roadmap.locked ? 'success' : 'warning'}
                    style={{ alignSelf: 'center' }}
                  />
                </View>

                {roadmap.current ? (
                  <View style={{ gap: 4 }}>
                    <AppText variant="caption" weight="600" tone="accent">
                      {t('mobile.roadmap.position')}
                    </AppText>
                    <AppText variant="small" weight="700" numberOfLines={1}>
                      {roadmap.current.stepTitle}
                    </AppText>
                    <AppText variant="caption" tone="textHint" numberOfLines={1}>
                      {`${t('mobile.roadmap.stationOf', {
                        index: roadmap.current.stationOrdinal,
                        total: roadmap.stations.length,
                      })} · ${t('mobile.roadmap.cycleOf', {
                        index: roadmap.current.cycleOrdinal,
                        total: roadmap.totalCycles,
                      })}`}
                    </AppText>
                  </View>
                ) : null}

                <View style={{ gap: 6 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <AppText variant="caption" tone="textHint">
                      {t('mobile.roadmap.progressLabel')}
                    </AppText>
                    <MonoText size={11} tone="accent">
                      {`${roadmap.completedCycles}/${roadmap.totalCycles} · ${roadmap.progressPct}%`}
                    </MonoText>
                  </View>
                  <ProgressBar value={clamp(roadmap.progressPct) / 100} height={8} />
                </View>

                {/* ایستگاه‌ها — وضعیت هر ایستگاه با شمار گام‌ها */}
                <View style={{ gap: 8 }}>
                  {roadmap.stations.slice(0, 6).map((st) => (
                    <View
                      key={`${st.ordinal}-${st.id ?? 'x'}`}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                    >
                      <Ionicons
                        name={
                          st.status === 'completed'
                            ? 'checkmark-circle'
                            : st.status === 'skipped'
                              ? 'remove-circle-outline'
                              : st.isCurrent
                                ? 'radio-button-on'
                                : 'ellipse-outline'
                        }
                        size={16}
                        color={
                          st.status === 'completed'
                            ? colors.success
                            : st.isCurrent
                              ? colors.accent
                              : colors.textMuted
                        }
                      />
                      <AppText
                        variant="caption"
                        tone={st.status === 'skipped' ? 'textHint' : 'text'}
                        numberOfLines={1}
                        style={{ flex: 1 }}
                      >
                        {`${st.ordinal}. ${st.title}`}
                      </AppText>
                      <MonoText size={10} tone="textHint">
                        {`${st.completedSteps}/${st.totalSteps}`}
                      </MonoText>
                    </View>
                  ))}
                </View>

                {/* مجموعهٔ محتوای مسیر (itemSet) */}
                {roadmap.itemSet.length ? (
                  <View style={{ gap: 8 }}>
                    <AppText variant="caption" weight="600" tone="textHint">
                      {t('mobile.progress.itemSet')}
                    </AppText>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      {roadmap.itemSet.slice(0, 12).map((item, i) => (
                        <View
                          key={`${item}-${i}`}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 999,
                            backgroundColor: colors.bgSecondary,
                          }}
                        >
                          <AppText variant="caption" tone="text">
                            {item}
                          </AppText>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {/* باتری تمرین‌های سنجش (taskBattery) */}
                {roadmap.taskBattery.length ? (
                  <View style={{ gap: 8 }}>
                    <AppText variant="caption" weight="600" tone="textHint">
                      {t('mobile.progress.taskBattery')}
                    </AppText>
                    {roadmap.taskBattery.slice(0, 4).map((task, i) => (
                      <View
                        key={`${task.rubricId}-${i}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                      >
                        <AppText variant="caption" numberOfLines={1} style={{ flex: 1 }}>
                          {task.type}
                        </AppText>
                        <Pill
                          label={`${task.passScore}%`}
                          tone="bgSecondary"
                          color="accent"
                          style={{ alignSelf: 'center' }}
                        />
                      </View>
                    ))}
                  </View>
                ) : null}
              </Pressable>
            ) : null}

            {/* ── ۳. نمودار ستونی ۷/۵ ستونه ───────────────────────── */}
            <View
              style={{
                borderRadius: 24,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
                padding: 20,
                gap: 16,
              }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <AppText variant="title" weight="700">
                  {t('mobile.progress.boxesTitle')}
                </AppText>
                <MonoText size={11} tone="accent">{`${totalWords} WORDS`}</MonoText>
              </View>

              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 112 }}>
                {boxDist.map((count, i) => {
                  const h = Math.max(6, Math.round((count / maxBox) * 92));
                  // جعبهٔ آخر (تثبیت‌شده) برجسته‌ترین است
                  const highlight = i === boxDist.length - 1;
                  return (
                    <View
                      key={i}
                      style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}
                    >
                      <View
                        style={{
                          width: '100%',
                          height: h,
                          borderRadius: 999,
                          backgroundColor: highlight
                            ? colors.inverseSurface
                            : count > 0
                              ? colors.accent
                              : colors.cardElevated,
                        }}
                      />
                      <MonoText size={10} tone={highlight ? 'text' : 'textHint'}>
                        {`B${i + 1}`}
                      </MonoText>
                    </View>
                  );
                })}
              </View>
            </View>

            {/* ── پرتکرارترین خطاها ───────────────────────────────── */}
            {errors.length ? (
              <View style={{ gap: 10 }}>
                <AppText variant="title" weight="700">
                  {t('mobile.progress.errors')}
                </AppText>
                <View
                  style={{
                    borderRadius: 24,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    padding: 8,
                  }}
                >
                  {errors.slice(0, 5).map((e, i) => (
                    <View
                      key={e.type}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingHorizontal: 12,
                        paddingVertical: 12,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: colors.border,
                      }}
                    >
                      <AppText variant="small" style={{ flex: 1 }} numberOfLines={1}>
                        {e.type}
                      </AppText>
                      <Pill
                        label={String(e.count)}
                        tone="warningSoft"
                        color="warning"
                        style={{ alignSelf: 'center' }}
                      />
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* ── واژه‌ها ─────────────────────────────────────────── */}
            <WordList
              title={`${t('mobile.progress.wordsLearning')} (${learning.length})`}
              words={learning}
            />
            <WordList
              title={`${t('mobile.progress.wordsDone')} (${consolidated.length})`}
              words={consolidated}
            />
          </>
        )}
      </View>
    </Screen>
  );
}

// ─────────────────────────────────────────────────────────────────────
// قطعه‌های محلی
// ─────────────────────────────────────────────────────────────────────

function clamp(n: number) {
  return Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0));
}

/**
 * رادار مهارت‌ها با `react-native-svg`.
 *
 * چهار محور، چهار حلقه (متناوب خط‌چین) و چندضلعی مقادیر کاربر. مقادیر از
 * مرکز به بیرون مقیاس می‌شوند؛ برچسب هر محور بیرون از حلقهٔ آخر می‌نشیند.
 */
function RadarChart({
  axes,
  accent,
  ink,
}: {
  axes: { label: string; pct: number }[];
  accent: string;
  ink: string;
}) {
  // ⚠️ عرض viewBox بزرگ‌تر از عرض کارت است تا برچسب‌های چپ/راستِ محورها
  // بیرون نزنند؛ `width="100%"` باعث می‌شود خودکار به عرض کارت مقیاس شود.
  const W = 360;
  const H = 250;
  const cx = W / 2;
  const cy = H / 2;
  const R = 74;
  const n = Math.max(3, axes.length);

  const point = (i: number, ratio: number) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    return [cx + Math.cos(angle) * R * ratio, cy + Math.sin(angle) * R * ratio] as const;
  };

  const ringPoints = (ratio: number) =>
    Array.from({ length: n }, (_, i) => point(i, ratio).join(',')).join(' ');

  const valuePoints = axes
    .map((a, i) => point(i, Math.max(0.04, a.pct / 100)).join(','))
    .join(' ');

  return (
    <Svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
      {[1, 0.75, 0.5, 0.25].map((r, i) => (
        <Polygon
          key={r}
          points={ringPoints(r)}
          fill="none"
          stroke="#CBD5E1"
          strokeWidth={1}
          strokeDasharray={i % 2 === 1 ? '3 3' : undefined}
        />
      ))}

      {axes.map((_, i) => {
        const [x, y] = point(i, 1);
        return <Line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke="#CBD5E1" strokeWidth={1} />;
      })}

      <Polygon
        points={valuePoints}
        fill={accent}
        fillOpacity={0.32}
        stroke={ink}
        strokeWidth={2.5}
      />

      {axes.map((a, i) => {
        const [x, y] = point(i, Math.max(0.04, a.pct / 100));
        return <Circle key={i} cx={x} cy={y} r={4.5} fill={accent} stroke={ink} strokeWidth={2} />;
      })}

      {axes.map((a, i) => {
        const [x, y] = point(i, 1.24);
        // برچسب بالا/پایین باید دقیقاً وسط‌چین شود، چپ/راست کمی جابه‌جا
        const anchor = Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end';
        return (
          <SvgText
            key={i}
            x={x}
            y={y + 4}
            fill={ink}
            fontSize={11}
            fontWeight="700"
            textAnchor={anchor}
          >
            {`${truncate(a.label, 10)} ${Math.round(a.pct)}%`}
          </SvgText>
        );
      })}
    </Svg>
  );
}

function truncate(s: string, max: number) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function MilestoneBar({ label, pct, done }: { label: string; pct: number; done?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <AppText variant="caption" tone={done ? 'text' : 'textHint'} numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </AppText>
        <MonoText size={11} tone="accent">{`${pct}%`}</MonoText>
      </View>
      <ProgressBar value={pct / 100} height={8} />
    </View>
  );
}

function WordList({
  title,
  words,
}: {
  title: string;
  words: { term: string; meaning: string; box: number }[];
}) {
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
          padding: words.length ? 8 : 16,
        }}
      >
        {words.length ? (
          words.slice(0, 8).map((w, i) => (
            <View
              key={w.term}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                paddingHorizontal: 12,
                paddingVertical: 11,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: colors.border,
              }}
            >
              <AppText variant="small" weight="700" style={{ flex: 1 }} numberOfLines={1}>
                {w.term}
              </AppText>
              <AppText variant="caption" tone="textHint" numberOfLines={1} style={{ flex: 1 }}>
                {w.meaning}
              </AppText>
              <Pill label={`B${w.box}`} tone="bgSecondary" color="textHint" />
            </View>
          ))
        ) : (
          <AppText variant="small" tone="textHint">
            —
          </AppText>
        )}
      </View>
    </View>
  );
}
