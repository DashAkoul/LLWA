import React, { useMemo } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type RoadmapStation, type RoadmapStep } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
import {
  AppText,
  Button,
  EmptyState,
  GoldCard,
  MonoText,
  Pill,
  Screen,
  WhiteCard,
} from '../../src/ui';
import { TAB_DOCK_CLEARANCE } from './_layout';

/**
 * مسیر — نقشهٔ پنج‌سطحی: نقشه → ایستگاه → گام → چرخه → درس.
 *
 * چرا این صفحه بازنویسی شد: پیش از این فقط «درس امروز + ۷ روز چرخه» بود،
 * یعنی کاربر هیچ‌وقت نمی‌دید کجای مسیر بزرگ‌تر ایستاده. قاعدهٔ محصول این است
 * که نقشهٔ کلان (مقصد + ایستگاه‌ها) و موقعیت فعلی (ایستگاه/گام/چرخه) همیشه
 * دیده شود — این صفحه همان قرارداد را اجرا می‌کند.
 *
 * ترتیب اطلاعات = ترتیب پرسش‌های ذهن یادگیرنده:
 *   ۱. به کجا می‌روم؟        → کارت مقصد (can-do)
 *   ۲. الان کجایم؟           → کارت موقعیت
 *   ۳. چند قدم مانده؟        → فهرست ایستگاه‌ها، ایستگاه جاری باز است
 */
export default function RoadmapScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  /** ویرایش فاز draft (C6) — تغییر ایستگاه شروع و رد ایستگاه مسلط‌شده */
  const editMutation = useMutation({
    mutationFn: (body: Parameters<typeof api.editRoadmap>[0]) => api.editRoadmap(body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['home'] }),
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['home'],
    queryFn: () => api.home(),
  });

  const roadmap = data?.roadmap ?? null;
  const current = roadmap?.current ?? null;
  const lesson = data?.lesson ?? null;

  const levelLabel = useMemo(() => {
    const lang = (user?.targetLanguage ?? 'en').toUpperCase();
    const stage = data?.map?.currentStage?.trim();
    return stage ? `${lang} · ${stage}` : lang;
  }, [user?.targetLanguage, data?.map?.currentStage]);

  if (isLoading) {
    return (
      <View
        style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (isError && !data) {
    return (
      <Screen bottomInset={TAB_DOCK_CLEARANCE}>
        <View style={{ paddingTop: insets.top + 12 }}>
          <EmptyState
            icon="cloud-offline-outline"
            title={t('common.retry')}
            body={error instanceof Error ? error.message : undefined}
            action={t('common.retry')}
            onAction={() => refetch()}
          />
        </View>
      </Screen>
    );
  }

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

      <View style={{ paddingHorizontal: 20, gap: 22, paddingTop: 8 }}>
        {/* ── عنوان + وضعیت نقشه ──────────────────────────────────── */}
        <View style={{ gap: 8 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <View style={{ gap: 2, flex: 1 }}>
              <AppText variant="caption" weight="600" tone="accent">
                {t('mobile.roadmap.kicker')}
              </AppText>
              <AppText variant="h1" weight="800">
                {t('mobile.roadmap.title')}
              </AppText>
            </View>
            {roadmap ? (
              <Pill
                label={
                  roadmap.locked ? t('mobile.roadmap.locked') : t('mobile.roadmap.draft')
                }
                tone={roadmap.locked ? 'successSoft' : 'warningSoft'}
                color={roadmap.locked ? 'success' : 'warning'}
                style={{ alignSelf: 'center' }}
              />
            ) : null}
          </View>
          {roadmap ? (
            <AppText variant="caption" tone="textHint">
              {roadmap.locked ? t('mobile.roadmap.lockedHint') : t('mobile.roadmap.draftHint')}
            </AppText>
          ) : null}
        </View>

        {!roadmap ? (
          <EmptyState
            icon="map-outline"
            title={t('mobile.roadmap.empty')}
            body={t('mobile.roadmap.emptyBody')}
            action={t('common.retry')}
            onAction={() => refetch()}
          />
        ) : (
          <>
            {/* ── قهرمان: مقصد و پیشرفت ────────────────────────────── */}
            <GoldCard style={{ gap: 14 }}>
              <View style={{ gap: 4 }}>
                <AppText
                  variant="caption"
                  weight="600"
                  style={{ color: colors.onInverseSurface, opacity: 0.75 }}
                >
                  {t('mobile.roadmap.destination')}
                </AppText>
                <AppText
                  variant="title"
                  weight="800"
                  style={{ color: colors.onInverseSurface }}
                  numberOfLines={3}
                >
                  {roadmap.outcome?.trim() || roadmap.stations.at(-1)?.canDo || '—'}
                </AppText>
              </View>

              <View style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <AppText
                    variant="caption"
                    style={{ color: colors.onInverseSurface, opacity: 0.75 }}
                  >
                    {t('mobile.roadmap.progressLabel')}
                  </AppText>
                  <MonoText size={11} tone="onInverseSurface">
                    {`${roadmap.progressPct}%`}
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
                      width: `${Math.max(2, roadmap.progressPct)}%`,
                      height: '100%',
                      borderRadius: 4,
                      backgroundColor: colors.onInverseSurface,
                    }}
                  />
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <MonoText size={10} tone="onInverseSurface" style={{ opacity: 0.8 }}>
                    {t('mobile.roadmap.cyclesDone', {
                      done: roadmap.completedCycles,
                      total: roadmap.totalCycles,
                    })}
                  </MonoText>
                  {roadmap.estimate.cyclesMax ? (
                    <MonoText size={10} tone="onInverseSurface" style={{ opacity: 0.8 }}>
                      {t('mobile.roadmap.estimateWeeks', {
                        min: roadmap.estimate.cyclesMin,
                        max: roadmap.estimate.cyclesMax,
                      })}
                    </MonoText>
                  ) : null}
                </View>
              </View>
            </GoldCard>

            {/* ── مقصد: توانایی‌های پایانی ─────────────────────────── */}
            {roadmap.canDo.length > 0 ? (
              <WhiteCard style={{ padding: 18, gap: 10 }}>
                <AppText variant="caption" weight="700" style={{ color: '#475569' }}>
                  {t('mobile.roadmap.destinationHint')}
                </AppText>
                <View style={{ gap: 8 }}>
                  {roadmap.canDo.slice(0, 5).map((line, i) => (
                    <View
                      key={`${i}-${line.slice(0, 12)}`}
                      style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}
                    >
                      <Ionicons
                        name="checkmark-circle-outline"
                        size={16}
                        color={colors.accent}
                        style={{ marginTop: 2 }}
                      />
                      <AppText
                        variant="small"
                        style={{ color: '#475569', flex: 1 }}
                        numberOfLines={2}
                      >
                        {line}
                      </AppText>
                    </View>
                  ))}
                </View>
              </WhiteCard>
            ) : null}

            {/* ── موقعیت فعلی ──────────────────────────────────────── */}
            {current ? (
              <View
                style={{
                  borderRadius: 20,
                  borderWidth: 1.5,
                  borderColor: colors.accentRing,
                  backgroundColor: colors.accentSoft,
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
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="navigate" size={14} color={colors.accent} />
                    <AppText variant="caption" weight="700" tone="accent">
                      {t('mobile.roadmap.position')}
                    </AppText>
                  </View>
                  <MonoText size={10} tone="accent">
                    {t('mobile.roadmap.stationOf', {
                      index: current.stationOrdinal,
                      total: roadmap.stations.length,
                    })}
                  </MonoText>
                </View>

                <AppText variant="bodyLg" weight="800" numberOfLines={2}>
                  {current.stepTitle}
                </AppText>
                <AppText variant="small" tone="textHint" numberOfLines={3}>
                  {current.competency}
                </AppText>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                    marginTop: 2,
                  }}
                >
                  <Pill
                    label={t('mobile.roadmap.cycleOf', {
                      index: current.cycleOrdinal,
                      total:
                        roadmap.stations
                          .find((s) => s.ordinal === current.stationOrdinal)
                          ?.steps.find((s) => s.ordinal === current.stepOrdinal)
                          ?.totalCycles ?? current.cycleOrdinal,
                    })}
                    tone="bgSecondary"
                    color="text"
                  />
                  {current.dayNumber ? (
                    <Pill
                      label={t('mobile.roadmap.dayOf', { day: current.dayNumber })}
                      tone="bgSecondary"
                      color="text"
                    />
                  ) : null}
                </View>

                {lesson ? (
                  <Button
                    label={lesson.isCompleted ? t('common.done') : t('mobile.roadmap.resume')}
                    size="sm"
                    icon={lesson.isCompleted ? 'refresh' : 'play'}
                    onPress={() => router.push(`/lesson/${lesson.id}`)}
                    style={{ marginTop: 4 }}
                  />
                ) : null}
              </View>
            ) : null}

            {/* ── ایستگاه‌ها ───────────────────────────────────────── */}
            <View style={{ gap: 10 }}>
              <AppText variant="title" weight="700">
                {t('mobile.roadmap.sections')}
              </AppText>

              <View style={{ gap: 10 }}>
                {roadmap.stations.map((station) => (
                  <StationCard
                    key={station.ordinal}
                    station={station}
                    total={roadmap.stations.length}
                    isDraft={roadmap.status === 'draft'}
                    busy={editMutation.isPending}
                    onStartHere={(id) =>
                      editMutation.mutate({ op: 'set-start-station', stationId: id })
                    }
                    onSkip={(id) =>
                      editMutation.mutate({
                        op: 'drop-station',
                        stationId: id,
                        reason: t('mobile.roadmap.skipReason'),
                      })
                    }
                  />
                ))}
              </View>
            </View>
          </>
        )}
      </View>
    </Screen>
  );
}

// ─────────────────────────────────────────────────────────────────────
// کارت ایستگاه
// ─────────────────────────────────────────────────────────────────────

function StationCard({
  station,
  total,
  isDraft,
  busy,
  onStartHere,
  onSkip,
}: {
  station: RoadmapStation;
  total: number;
  isDraft?: boolean;
  busy?: boolean;
  onStartHere?: (stationId: string) => void;
  onSkip?: (stationId: string) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const tone = useMemo(() => {
    switch (station.status) {
      case 'completed':
        return { bg: colors.successSoft, fg: colors.success, icon: 'checkmark' as const };
      case 'active':
      case 'remediation':
        return { bg: colors.accent, fg: colors.onInverseSurface, icon: 'flag' as const };
      case 'skipped':
        return { bg: colors.bgSecondary, fg: colors.textMuted, icon: 'play-skip-forward' as const };
      default:
        return { bg: colors.bgSecondary, fg: colors.textMuted, icon: 'ellipse-outline' as const };
    }
  }, [station.status, colors]);

  const done = station.status === 'completed';

  return (
    <View
      style={{
        borderRadius: 22,
        borderWidth: station.isCurrent ? 1.5 : 1,
        borderColor: station.isCurrent ? colors.accentRing : colors.border,
        backgroundColor: colors.card,
        padding: 16,
        gap: 12,
        opacity: !station.isCurrent && !done ? 0.85 : 1,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View
          style={{
            width: 38,
            height: 38,
            borderRadius: 19,
            backgroundColor: tone.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons name={tone.icon} size={16} color={tone.fg} />
        </View>

        <View style={{ flex: 1, gap: 3 }}>
          <MonoText size={10} tone="textMuted">
            {t('mobile.roadmap.stationOf', { index: station.ordinal, total })}
          </MonoText>
          <AppText variant="body" weight="700" numberOfLines={2}>
            {station.title}
          </AppText>
          {station.canDo ? (
            <AppText variant="caption" tone="textHint" numberOfLines={2}>
              {station.canDo}
            </AppText>
          ) : null}
        </View>

        {done ? (
          <Pill label={t('mobile.roadmap.done')} tone="successSoft" color="success" />
        ) : station.isCurrent ? (
          <MonoText size={10} tone="accent">
            {t('mobile.roadmap.now')}
          </MonoText>
        ) : null}
      </View>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          borderTopWidth: 1,
          borderTopColor: colors.border,
          paddingTop: 10,
        }}
      >
        <MonoText size={10} tone="textHint">
          {t('mobile.roadmap.stepsDone', {
            done: station.completedSteps,
            total: station.totalSteps,
          })}
        </MonoText>
        {station.isCurrent ? (
          <MonoText size={10} tone="accent">
            {t('mobile.roadmap.stepOf', {
              index: station.steps.find((s) => s.isCurrent)?.ordinal ?? 1,
              total: station.totalSteps,
            })}
          </MonoText>
        ) : null}
      </View>

      {/* ویرایش draft (C6): شروع از این ایستگاه / رد ایستگاه مسلط‌شده */}
      {isDraft && station.id && station.status === 'planned' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => onStartHere?.(station.id as string)}
            disabled={busy}
            style={{
              flex: 1,
              paddingVertical: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: colors.accentRing,
              alignItems: 'center',
            }}
          >
            <AppText variant="tiny" weight="700" tone="accent">
              {t('mobile.roadmap.startHere')}
            </AppText>
          </Pressable>
          <Pressable
            onPress={() => onSkip?.(station.id as string)}
            disabled={busy}
            style={{
              paddingVertical: 8,
              paddingHorizontal: 14,
              borderRadius: 12,
              backgroundColor: colors.bgSecondary,
              alignItems: 'center',
            }}
          >
            <AppText variant="tiny" tone="textMuted">
              {t('mobile.roadmap.skipStation')}
            </AppText>
          </Pressable>
        </View>
      ) : null}
      {/* گام‌ها فقط برای ایستگاه جاری باز می‌شوند — نه برای همه */}
      {station.isCurrent ? (
        <View style={{ gap: 8 }}>
          {station.steps.map((step) => (
            <StepRow key={step.ordinal} step={step} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function StepRow({ step }: { step: RoadmapStep }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const done = step.status === 'completed';

  return (
    <View
      style={{
        borderRadius: 16,
        backgroundColor: step.isCurrent ? colors.accentSoft : colors.bgSecondary,
        borderWidth: step.isCurrent ? 1 : 0,
        borderColor: colors.accentRing,
        padding: 12,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: done
              ? colors.successSoft
              : step.isCurrent
                ? colors.accent
                : colors.card,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {done ? (
            <Ionicons name="checkmark" size={12} color={colors.success} />
          ) : (
            <MonoText size={9} tone={step.isCurrent ? 'onInverseSurface' : 'textMuted'}>
              {step.ordinal}
            </MonoText>
          )}
        </View>

        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="small" weight="700" numberOfLines={2}>
            {step.title}
          </AppText>
          {step.competency ? (
            <AppText variant="tiny" tone="textHint" numberOfLines={2}>
              {step.competency}
            </AppText>
          ) : null}
        </View>

        <MonoText size={9} tone="textMuted">
          {t('mobile.roadmap.cyclesDone', {
            done: step.completedCycles,
            total: step.totalCycles,
          })}
        </MonoText>
      </View>

      {/* نوار چرخه‌ها: هر نقطه یک هفته */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {step.cycles.map((cycle) => {
          const cycleDone = cycle.status === 'completed';
          return (
            <View
              key={cycle.ordinal}
              style={{
                flex: 1,
                height: 4,
                borderRadius: 2,
                backgroundColor: cycleDone
                  ? colors.success
                  : cycle.isCurrent
                    ? colors.accent
                    : colors.border,
              }}
            />
          );
        })}
      </View>

      {step.isCurrent ? (
        <View style={{ gap: 6 }}>
          {step.cycles.map((cycle) => (
            <View
              key={`c-${cycle.ordinal}`}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
            >
              <Ionicons
                name={
                  cycle.status === 'completed'
                    ? 'checkmark-circle'
                    : cycle.isCurrent
                      ? 'play-circle'
                      : 'ellipse-outline'
                }
                size={14}
                color={
                  cycle.status === 'completed'
                    ? colors.success
                    : cycle.isCurrent
                      ? colors.accent
                      : colors.textMuted
                }
                style={{ marginTop: 1 }}
              />
              <View style={{ flex: 1, gap: 1 }}>
                <AppText variant="tiny" weight={cycle.isCurrent ? '700' : '400'} numberOfLines={1}>
                  {cycle.title}
                </AppText>
                {cycle.focus ? (
                  <AppText variant="tiny" tone="textMuted" numberOfLines={2}>
                    {cycle.focus}
                  </AppText>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
