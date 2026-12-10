import React, { useMemo } from 'react';
import { ActivityIndicator, Image, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useSpeech } from '../../src/hooks/useSpeech';
import {
  AppText,
  Button,
  EmptyState,
  GoldCard,
  IconCircle,
  MonoText,
  Pill,
  Screen,
  WhiteCard,
} from '../../src/ui';
import { TAB_DOCK_CLEARANCE } from './_layout';

/**
 * آموزش (مسیر) — چیدمان `UI/آموزش.html`.
 *
 * چرا این تب لازم است؟ «خانه» فقط اقدام امروز را می‌گوید، ولی یادگیرنده
 * باید ببیند کجای مسیر است و چه چیزی در پیش دارد. این صفحه همان نقشه است:
 *   • کارت کهربایی = درس فعال امروز (تنها اقدام اصلی صفحه)
 *   • کارت سفید = عبارت کلیدی درس با تلفظ (لمس‌کردنی، پخش صوت)
 *   • فهرست روزها = بقیهٔ فصل با وضعیت هر روز
 */
export default function RoadmapScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const { speak, isLoading: speechLoading } = useSpeech();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['home'],
    queryFn: () => api.home(),
  });

  const lesson = data?.lesson ?? null;
  const cycle = data?.cycle ?? null;
  const days = cycle?.days ?? [];

  /** سطح — مثل «EN · B1» */
  const levelLabel = useMemo(() => {
    const lang = (user?.targetLanguage ?? 'en').toUpperCase();
    const stage = data?.map?.currentStage?.trim();
    return stage ? `${lang} · ${stage}` : lang;
  }, [user?.targetLanguage, data?.map?.currentStage]);

  /** عبارت کلیدی — اولین آیتم درس امروز (واژه + تلفظ + مثال). */
  const keyItem = lesson?.part1?.items?.[0] ?? null;
  const speaking = keyItem
    ? speechLoading(keyItem.term, user?.targetLanguage ?? 'en')
    : false;

  if (isLoading) {
    return (
      <View
        style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  if (isError || !data) {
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
              {t('mobile.roadmap.kicker')}
            </AppText>
            <AppText variant="h1" weight="800">
              {t('mobile.roadmap.title')}
            </AppText>
          </View>
          <Pill
            label={`UNIT ${String(cycle?.cycleNumber ?? 1).padStart(2, '0')}`}
            tone="bgSecondary"
            color="accent"
          />
        </View>

        {/* ── قهرمان: درس فعال ────────────────────────────────────── */}
        {lesson ? (
          <GoldCard onPress={() => router.push(`/lesson/${lesson.id}`)} style={{ gap: 16 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <AppText
                  variant="caption"
                  weight="600"
                  style={{ color: colors.onInverseSurface, opacity: 0.75 }}
                >
                  {t('mobile.roadmap.unitLabel', {
                    cycle: cycle?.cycleNumber ?? 1,
                    day: lesson.dayNumber,
                    total: cycle?.progress.totalDays ?? days.length,
                  })}
                </AppText>
                <AppText
                  variant="title"
                  weight="800"
                  numberOfLines={2}
                  style={{ color: colors.onInverseSurface }}
                >
                  {lesson.titleFa?.trim() || lesson.title}
                </AppText>
              </View>
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: colors.onInverseSurface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons
                  name={lesson.isCompleted ? 'refresh' : 'play'}
                  size={18}
                  color={colors.accent}
                />
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <MonoText size={11} tone="onInverseSurface" style={{ opacity: 0.8 }}>
                {`${lesson.durationSeconds ? Math.round(lesson.durationSeconds / 60) : 0} MIN · ${lesson.kind}`}
              </MonoText>
              <Button
                label={lesson.isCompleted ? t('common.done') : t('mobile.roadmap.resume')}
                size="sm"
                fullWidth={false}
                variant="secondary"
                style={{ backgroundColor: colors.onInverseSurface }}
                onPress={() => router.push(`/lesson/${lesson.id}`)}
              />
            </View>
          </GoldCard>
        ) : (
          <GoldCard style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
            <Ionicons name="map-outline" size={26} color={colors.onInverseSurface} />
            <AppText variant="bodyLg" weight="800" style={{ color: colors.onInverseSurface }}>
              {t('mobile.home.noCycle')}
            </AppText>
            <AppText
              variant="small"
              align="center"
              style={{ color: colors.onInverseSurface, opacity: 0.8 }}
            >
              {t('mobile.home.generatingHint')}
            </AppText>
          </GoldCard>
        )}

        {/* ── کارت سفید: عبارت کلیدی ──────────────────────────────── */}
        {keyItem ? (
          <WhiteCard style={{ padding: 20, gap: 14 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <AppText variant="caption" weight="600" style={{ color: '#475569' }}>
                {t('mobile.roadmap.keyPhrase')}
              </AppText>
              <Pressable
                onPress={() => speak(keyItem.term, user?.targetLanguage ?? 'en')}
                accessibilityLabel={t('mobile.lesson.playAudio')}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {speaking ? (
                  <ActivityIndicator size="small" color={colors.onInverseSurface} />
                ) : (
                  <Ionicons name="volume-high" size={17} color={colors.onInverseSurface} />
                )}
              </Pressable>
            </View>

            <View style={{ gap: 4 }}>
              <AppText
                variant="title"
                weight="800"
                style={{
                  color: colors.onInverseSurface,
                  writingDirection: 'ltr',
                  textAlign: 'left',
                }}
              >
                {keyItem.term}
              </AppText>
              {keyItem.pronunciation ? (
                <AppText
                  variant="small"
                  style={{ color: '#475569', writingDirection: 'ltr', textAlign: 'left' }}
                >
                  {keyItem.pronunciation}
                </AppText>
              ) : null}
            </View>

            {keyItem.exampleTranslation || keyItem.meaning ? (
              <AppText
                variant="body"
                style={{
                  color: '#475569',
                  borderTopWidth: 1,
                  borderTopColor: '#E2E8F0',
                  paddingTop: 12,
                }}
              >
                {keyItem.exampleTranslation || keyItem.meaning}
              </AppText>
            ) : null}
          </WhiteCard>
        ) : null}

        {/* ── فهرست روزهای فصل ────────────────────────────────────── */}
        <View style={{ gap: 10 }}>
          <AppText variant="title" weight="700">
            {t('mobile.roadmap.sections')}
          </AppText>

          {days.length === 0 ? (
            <EmptyState
              icon="map-outline"
              title={t('mobile.home.noCycle')}
              body={t('mobile.home.generatingHint')}
            />
          ) : (
            <View style={{ gap: 8 }}>
              {days.map((d) => {
                const tone = d.isCompleted
                  ? { bg: colors.successSoft, fg: colors.success, icon: 'checkmark' as const }
                  : d.isActive
                    ? { bg: colors.accent, fg: colors.onInverseSurface, icon: 'play' as const }
                    : d.isLocked
                      ? { bg: colors.bgSecondary, fg: colors.textMuted, icon: 'lock-closed' as const }
                      : {
                          bg: colors.bgSecondary,
                          fg: colors.textHint,
                          icon: 'ellipse-outline' as const,
                        };

                return (
                  <Pressable
                    key={d.dayNumber}
                    disabled={d.isLocked}
                    onPress={() => lesson && router.push(`/lesson/${lesson.id}`)}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: 14,
                      borderRadius: 20,
                      backgroundColor: colors.card,
                      borderWidth: d.isActive ? 1.5 : 1,
                      borderColor: d.isActive ? colors.accentRing : colors.border,
                      opacity: d.isLocked ? 0.55 : pressed ? 0.85 : 1,
                    })}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                      <View
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                          backgroundColor: tone.bg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name={tone.icon} size={17} color={tone.fg} />
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="body" weight="700" numberOfLines={1}>
                          {d.title}
                        </AppText>
                        <AppText variant="caption" tone="textHint" numberOfLines={1}>
                          {d.objectiveFa?.trim() || d.objective || d.phase || `D${d.dayNumber}`}
                        </AppText>
                      </View>
                    </View>

                    {d.isCompleted ? (
                      <Pill
                        label={t('mobile.roadmap.done')}
                        tone="successSoft"
                        color="success"
                        style={{ alignSelf: 'center' }}
                      />
                    ) : d.isActive ? (
                      <MonoText size={11} tone="accent">
                        {t('mobile.roadmap.now')}
                      </MonoText>
                    ) : (
                      <Ionicons name="chevron-back" size={16} color={colors.textMuted} />
                    )}
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* ── نقشهٔ کلی ───────────────────────────────────────────── */}
        {data.map ? (
          <View
            style={{
              borderRadius: 24,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 16,
              gap: 10,
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <AppText variant="caption" tone="textHint">
                {t('mobile.home.stage')}
              </AppText>
              <MonoText size={11} tone="accent">
                {`${data.map.stageIndex} / ${data.map.totalStages}`}
              </MonoText>
            </View>
            <AppText variant="bodyLg" weight="700">
              {data.map.currentStage}
            </AppText>
            <AppText variant="small" tone="textHint">
              {data.map.objective}
            </AppText>
            {data.map.criteria?.length ? (
              <View style={{ gap: 6, marginTop: 4 }}>
                {data.map.criteria.slice(0, 4).map((c, i) => (
                  <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                    <IconCircle icon="checkmark" tone="accentSoft" color="accent" size={18} />
                    <AppText variant="caption" tone="textHint" style={{ flex: 1 }}>
                      {c}
                    </AppText>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
