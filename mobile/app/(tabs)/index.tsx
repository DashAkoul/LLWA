import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, RefreshControl, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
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
 * خانه — «امروز چه کاری باید بکنم؟»
 *
 * چیدمان از `UI/خانه.html`: سرصفحه (لوگو + سطح + استریک) → سلام روز →
 * **کارت کهربایی درس امروز** → کارهای بعدی روی کارت سفید → پشتیبانی.
 *
 * این صفحه فقط یک تصمیم می‌گیرد و همان را در قهرمان صفحه نشان می‌دهد:
 *   • درس امروز آماده → دکمهٔ شروع
 *   • در حال تولید     → اسپینر + polling سبک
 *   • چرخه تمام شده    → پیام و انتظار برای چرخهٔ بعد
 *   • اشتراک لازم      → کارت فروشگاه
 */
export default function HomeScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, refreshUser, offline } = useAuth();
  const [polling, setPolling] = useState(false);

  const homeQuery = useQuery({
    queryKey: ['home'],
    queryFn: () => api.home(),
    /**
     * خانه «امروز» است، پس تازگی‌اش مهم است — ولی نه هر ثانیه. کش ذخیره‌شده
     * بلافاصله نمایش داده می‌شود و شبکه فقط تازه می‌کند.
     */
    staleTime: 60_000,
    /**
     * ⚠️ polling فقط وقتی چرخه در حال تولید است، و با فاصلهٔ ۸ ثانیه (قبلاً
     * ۵). هر تیک یک subrequest روی Workers است؛ ۸ ثانیه همان تجربه را
     * می‌دهد با ۴۰٪ درخواست کمتر. در پس‌زمینه هم متوقف می‌شود
     * (`focusManager` در `_layout.tsx`).
     */
    refetchInterval: (q) => (q.state.data?.generating ? 8000 : false),
    refetchIntervalInBackground: false,
  });

  const reviewsQuery = useQuery({
    queryKey: ['due-reviews'],
    queryFn: () => api.dueReviews(),
    staleTime: 5 * 60_000,
  });

  const data = homeQuery.data;
  const generating = Boolean(data?.generating);
  /**
   * ⚠️ چرخهٔ FAILED نه «در حال تولید» است و نه درس دارد.
   * پیش از این به شاخهٔ پایانی («هنوز چرخه‌ای نساخته‌ایم») می‌افتاد که
   * هیچ دکمه‌ای نداشت — یعنی کاربر با چرخهٔ شکست‌خورده در بن‌بست می‌ماند
   * و «درس ساخته نمی‌شود» را تا ابد می‌دید.
   */
  const failed = !generating && data?.generationStatus === 'FAILED';

  // وقتی تولید تمام شد، پروفایل را هم تازه کن (سکه/اشتراک ممکن است عوض شده باشد)
  useEffect(() => {
    if (polling && !generating && data?.lesson) {
      setPolling(false);
      refreshUser().catch(() => {});
    }
  }, [polling, generating, data?.lesson, refreshUser]);

  const onRefresh = useCallback(async () => {
    await Promise.all([homeQuery.refetch(), reviewsQuery.refetch()]);
  }, [homeQuery, reviewsQuery]);

  /** «تلاش مجدد» برای هر دو حالت «در حال تولید» و «شکست‌خورده». */
  const retry = useCallback(async () => {
    setPolling(true);
    await api.retryCycle().catch(() => null);
    homeQuery.refetch();
  }, [homeQuery]);

  const locked =
    homeQuery.error instanceof ApiError && homeQuery.error.code === 'SUBSCRIPTION_REQUIRED';
  const errorCode = homeQuery.error instanceof ApiError ? homeQuery.error.code : null;

  const greeting = useMemo(() => {
    const name = user?.firstName?.trim();
    return name ? `${t('mobile.home.hello')}، ${name}` : t('mobile.home.hello');
  }, [user?.firstName, t]);

  const map = data?.map;

  const levelLabel = useMemo(() => {
    const lang = (user?.targetLanguage ?? 'en').toUpperCase();
    const stage = map?.currentStage?.trim();
    return stage ? `${lang} · ${stage}` : lang;
  }, [user?.targetLanguage, map?.currentStage]);

  /** تاریخ امروز به تقویم فارسی؛ اگر Intl نبود، خالی می‌ماند. */
  const todayLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('fa-IR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(new Date());
    } catch {
      return '';
    }
  }, []);

  // ── بارگذاری اولیه ───────────────────────────────────────────────
  if (homeQuery.isLoading) {
    return (
      <View
        style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  // ── خطای شبکه ───────────────────────────────────────────────────
  /**
   * ⚠️ فقط وقتی خطا را نشان بده که **هیچ داده‌ای** نداریم.
   * با کش آفلاین، کوئری ممکن است خطا بدهد ولی دادهٔ آخرین اجرا موجود
   * باشد؛ در آن حالت باید همان صفحه بماند، نه صفحهٔ خطا.
   */
  if (homeQuery.isError && !locked && !data) {
    return (
      <Screen bottomInset={TAB_DOCK_CLEARANCE}>
        <View style={{ paddingTop: insets.top + 12 }}>
          <EmptyState
            icon="cloud-offline-outline"
            title={t('common.retry')}
            body={homeQuery.error instanceof Error ? homeQuery.error.message : undefined}
            action={t('common.retry')}
            onAction={() => homeQuery.refetch()}
          />
        </View>
      </Screen>
    );
  }

  const lesson = data?.lesson ?? null;
  const cycle = data?.cycle ?? null;
  const cycleComplete = cycle?.status === 'COMPLETED' && !lesson;
  const reviewsDue = reviewsQuery.data?.count ?? 0;

  /**
   * آفلاین = پروفایل از کش آمده، یا تازه‌سازی شکست خورده ولی دادهٔ قبلی
   * روی صفحه است. در هر دو حالت محتوا نمایش داده می‌شود و فقط یک نشانگر
   * کوچک اضافه می‌شود.
   */
  const showOffline = offline || (homeQuery.isError && Boolean(data));

  /** برچسب سطح — مثل «EN · B1» */
  const progressPct = map?.totalStages
    ? Math.min(100, Math.round((map.stageIndex / Math.max(1, map.totalStages)) * 100))
    : 0;

  return (
    <Screen
      bottomInset={TAB_DOCK_CLEARANCE}
      contentStyle={{ paddingHorizontal: 0 }}
      refreshControl={
        <RefreshControl
          refreshing={homeQuery.isRefetching && !generating}
          onRefresh={onRefresh}
          tintColor={colors.accent}
        />
      }
    >
      {/* ── سرصفحه ───────────────────────────────────────────────── */}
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
          {/* آفلاین: دادهٔ ذخیره‌شده نمایش داده می‌شود، نه صفحهٔ خطا */}
          {showOffline ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: colors.bgSecondary,
              }}
            >
              <Ionicons name="cloud-offline-outline" size={13} color={colors.textHint} />
              <MonoText size={10} tone="textHint">
                {t('mobile.home.offline')}
              </MonoText>
            </View>
          ) : null}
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
            {reviewsDue > 0 ? (
              <View
                style={{
                  position: 'absolute',
                  top: 9,
                  left: 9,
                  width: 7,
                  height: 7,
                  borderRadius: 4,
                  backgroundColor: colors.accent,
                }}
              />
            ) : null}
          </Pressable>
        </View>
      </View>

      <View style={{ paddingHorizontal: 20, gap: 24, paddingTop: 8 }}>
        {/* ── سلام روز ─────────────────────────────────────────────── */}
        <View style={{ gap: 4 }}>
          {todayLabel ? (
            <AppText variant="caption" tone="textHint">
              {todayLabel}
            </AppText>
          ) : null}
          <AppText variant="h1" weight="800">
            {greeting}
          </AppText>
        </View>

        {/**
         * ── جای کاربر در مسیر ─────────────────────────────────────
         * «خانه» می‌گوید امروز چه کاری، ولی کاربر باید بداند این کار در
         * کدام ایستگاه و گام است. یک ردیف کوتاه + لینک به نقشه.
         */}
        {data?.roadmap?.current ? (
          <Pressable
            onPress={() => router.push('/(tabs)/roadmap')}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 14,
              paddingVertical: 12,
              borderRadius: 16,
              backgroundColor: colors.bgSecondary,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Ionicons name="navigate" size={14} color={colors.accent} />
            <View style={{ flex: 1, gap: 1 }}>
              <AppText variant="caption" weight="700" numberOfLines={1}>
                {data.roadmap.current.stepTitle}
              </AppText>
              <AppText variant="tiny" tone="textHint" numberOfLines={1}>
                {t('mobile.roadmap.stationOf', {
                  index: data.roadmap.current.stationOrdinal,
                  total: data.roadmap.stations.length,
                })}
              </AppText>
            </View>
            <MonoText size={10} tone="accent">
              {`${data.roadmap.progressPct}%`}
            </MonoText>
            <Ionicons name="chevron-back" size={15} color={colors.textMuted} />
          </Pressable>
        ) : null}

        {/* ── قهرمان: درس امروز روی کارت کهربایی ───────────────────── */}
        {locked ? (
          <GoldCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="lock-closed" size={17} color={colors.onInverseSurface} />
              <AppText variant="bodyLg" weight="700" style={{ color: colors.onInverseSurface }}>
                {t('mobile.home.lockedTitle')}
              </AppText>
            </View>
            <AppText variant="small" style={{ color: colors.onInverseSurface, opacity: 0.85 }}>
              {t('mobile.home.lockedBody')}
            </AppText>
            <Button
              label={t('mobile.home.subscribe')}
              onPress={() => router.push('/store')}
              icon="cart-outline"
              variant="secondary"
              style={{ backgroundColor: colors.onInverseSurface }}
            />
          </GoldCard>
        ) : generating ||
          errorCode === 'CYCLE_NOT_READY' ||
          data?.generationStatus === 'GENERATING' ? (
          <GoldCard style={{ gap: 12, alignItems: 'center', paddingVertical: 30 }}>
            <ActivityIndicator color={colors.onInverseSurface} />
            <AppText variant="bodyLg" weight="700" style={{ color: colors.onInverseSurface }}>
              {t('mobile.home.generating')}
            </AppText>
            <AppText
              variant="small"
              align="center"
              style={{ color: colors.onInverseSurface, opacity: 0.8 }}
            >
              {t('mobile.home.generatingHint')}
            </AppText>
            <Button
              label={t('common.retry')}
              variant="secondary"
              size="sm"
              fullWidth={false}
              style={{ backgroundColor: colors.onInverseSurface }}
              onPress={retry}
            />
          </GoldCard>
        ) : failed ? (
          <GoldCard style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
            <Ionicons name="alert-circle-outline" size={26} color={colors.onInverseSurface} />
            <AppText variant="bodyLg" weight="800" style={{ color: colors.onInverseSurface }}>
              {t('mobile.home.failed')}
            </AppText>
            <AppText
              variant="small"
              align="center"
              style={{ color: colors.onInverseSurface, opacity: 0.8 }}
            >
              {data?.generationError ?? t('mobile.home.failedHint')}
            </AppText>
            <Button
              label={t('common.retry')}
              variant="secondary"
              size="sm"
              fullWidth={false}
              style={{ backgroundColor: colors.onInverseSurface }}
              onPress={retry}
            />
          </GoldCard>
        ) : cycleComplete ? (
          <GoldCard style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
            <Ionicons name="trophy-outline" size={26} color={colors.onInverseSurface} />
            <AppText variant="bodyLg" weight="800" style={{ color: colors.onInverseSurface }}>
              {t('mobile.home.cycleComplete')}
            </AppText>
            <AppText
              variant="small"
              align="center"
              style={{ color: colors.onInverseSurface, opacity: 0.8 }}
            >
              {t('mobile.home.cycleCompleteHint')}
            </AppText>
          </GoldCard>
        ) : lesson ? (
          <GoldCard onPress={() => router.push(`/lesson/${lesson.id}`)} style={{ gap: 14 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <View style={{ flex: 1, gap: 4 }}>
                <AppText
                  variant="caption"
                  weight="600"
                  style={{ color: colors.onInverseSurface, opacity: 0.75 }}
                >
                  {lesson.kind === 'HIDDEN_ASSESSMENT'
                    ? t('mobile.home.assessment')
                    : lesson.kind === 'CONSOLIDATION'
                      ? t('mobile.home.consolidation')
                      : t('mobile.home.suggested')}
                </AppText>
                <AppText
                  variant="title"
                  weight="800"
                  numberOfLines={2}
                  style={{ color: colors.onInverseSurface }}
                >
                  {lesson.title}
                </AppText>
              </View>
              <Pill
                label={
                  lesson.durationSeconds
                    ? `${Math.round(lesson.durationSeconds / 60)}M`
                    : `D${lesson.dayNumber}`
                }
                tone="onInverseSurface"
                color="accent"
                style={{ alignSelf: 'flex-start' }}
              />
            </View>

            {map ? (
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
                    style={{ color: colors.onInverseSurface, opacity: 0.75, flex: 1 }}
                    numberOfLines={1}
                  >
                    {map.objective}
                  </AppText>
                  <MonoText size={11} tone="onInverseSurface">
                    {`${progressPct}%`}
                  </MonoText>
                </View>
                {/* ریل تیرهٔ نیمه‌شفاف + پرشدگی تیره، چون پس‌زمینه کهرباست */}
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
                      width: `${progressPct}%`,
                      height: '100%',
                      borderRadius: 4,
                      backgroundColor: colors.onInverseSurface,
                    }}
                  />
                </View>
              </View>
            ) : null}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <AppText
                variant="small"
                style={{ color: colors.onInverseSurface, opacity: 0.8, flex: 1 }}
              >
                {lesson.isCompleted ? t('common.done') : t('mobile.home.exercises')}
              </AppText>
              <Button
                label={lesson.isCompleted ? t('common.done') : t('mobile.home.start')}
                size="sm"
                fullWidth={false}
                icon={lesson.isCompleted ? 'refresh' : 'play'}
                variant="secondary"
                style={{ backgroundColor: colors.onInverseSurface }}
                onPress={() => router.push(`/lesson/${lesson.id}`)}
              />
            </View>
          </GoldCard>
        ) : (
          <GoldCard style={{ gap: 10, alignItems: 'center', paddingVertical: 28 }}>
            <Ionicons name="book-outline" size={26} color={colors.onInverseSurface} />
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

        {/* ── کارهای بعدی روی کارت سفید ────────────────────────────── */}
        <View style={{ gap: 10 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <AppText variant="title" weight="700">
              {t('mobile.home.nextUp')}
            </AppText>
            {reviewsDue > 0 ? <MonoText size={11}>{`${reviewsDue} NEW`}</MonoText> : null}
          </View>

          <WhiteCard>
            {reviewsDue > 0 ? (
              <NextRow
                icon="repeat"
                iconTone="warning"
                title={`${reviewsDue} ${t('mobile.home.reviewsDue')}`}
                body={t('mobile.review.subtitle')}
                onPress={() => router.push('/review')}
                divider
              />
            ) : null}

            {lesson?.isCompleted ? (
              <NextRow
                icon="chatbubbles"
                iconTone="accent"
                title={t('mobile.roleplay.title')}
                body={t('mobile.roleplay.subtitle')}
                onPress={() => router.push('/roleplay')}
                divider
              />
            ) : null}

            {!locked ? (
              <NextRow
                icon="storefront"
                iconTone="success"
                title={t('mobile.store.title')}
                body={t('mobile.store.subtitle')}
                onPress={() => router.push('/store')}
              />
            ) : null}
          </WhiteCard>
        </View>

        {/* ── پشتیبانی ─────────────────────────────────────────────── */}
        <View style={{ gap: 10 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <AppText variant="title" weight="700">
              {t('mobile.home.supportTitle')}
            </AppText>
            <AppText variant="caption" tone="textHint">
              {t('mobile.home.supportHours')}
            </AppText>
          </View>

          <View
            style={{
              borderRadius: 24,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 16,
              gap: 14,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <IconCircle icon="headset" tone="bgSecondary" color="accent" />
              <View style={{ flex: 1 }}>
                <AppText variant="body" weight="700">
                  {t('mobile.home.supportCardTitle')}
                </AppText>
                <AppText variant="caption" tone="textHint" numberOfLines={1}>
                  {t('mobile.home.supportCardBody')}
                </AppText>
              </View>
            </View>
            <Button
              label={t('mobile.home.supportAction')}
              size="sm"
              variant="secondary"
              icon="chatbubble-ellipses-outline"
              onPress={() => router.push('/support')}
            />
          </View>
        </View>

        {/* ── اعداد کوتاه ──────────────────────────────────────────── */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <MiniStat label={t('mobile.home.coins')} value={user?.starsBalance ?? 0} icon="ellipse" />
          <MiniStat
            label={t('mobile.home.partsDone')}
            value={data?.partsDone ?? 0}
            icon="checkmark-done"
          />
        </View>
      </View>
    </Screen>
  );
}

// ─────────────────────────────────────────────────────────────────────
// قطعه‌های محلی
// ─────────────────────────────────────────────────────────────────────

/** یک ردیف در کارت سفید — متن روی سطح سفید باید تیره باشد. */
function NextRow({
  icon,
  iconTone,
  title,
  body,
  onPress,
  divider,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconTone: 'accent' | 'warning' | 'success';
  title: string;
  body?: string;
  onPress: () => void;
  divider?: boolean;
}) {
  const { colors } = useTheme();
  const toneBg =
    iconTone === 'warning'
      ? colors.warningSoft
      : iconTone === 'success'
        ? colors.successSoft
        : colors.accentSoft;
  const toneFg =
    iconTone === 'warning' ? colors.warning : iconTone === 'success' ? colors.success : colors.accent;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 14,
        borderBottomWidth: divider ? 1 : 0,
        borderBottomColor: '#E2E8F0',
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          backgroundColor: toneBg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={18} color={toneFg} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="body" weight="700" style={{ color: colors.onInverseSurface }}>
          {title}
        </AppText>
        {body ? (
          <AppText variant="caption" style={{ color: '#475569' }} numberOfLines={2}>
            {body}
          </AppText>
        ) : null}
      </View>
      <Ionicons name="chevron-back" size={16} color="#94A3B8" />
    </Pressable>
  );
}

function MiniStat({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.bgSecondary,
        borderRadius: 16,
        padding: 12,
        gap: 2,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Ionicons name={icon} size={12} color={colors.accent} />
        <AppText variant="tiny" tone="textHint" numberOfLines={1}>
          {label}
        </AppText>
      </View>
      <MonoText size={18} tone="text">
        {value}
      </MonoText>
    </View>
  );
}
