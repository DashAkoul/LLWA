import React, { useMemo } from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../src/api';
import { useAuth } from '../../src/auth/AuthProvider';
import { useTheme } from '../../src/theme/ThemeProvider';
import {
  AppText,
  Button,
  Divider,
  GoldCard,
  MonoText,
  Pill,
  Screen,
  WhiteCard,
} from '../../src/ui';
import { TAB_DOCK_CLEARANCE } from './_layout';

/**
 * پروفایل — چیدمان `UI/پروفایل.html`.
 *
 * دو بلوک اصلی:
 *   ۱. کارت هویت: آواتار کهربایی + نام + ایمیل + پلن، و سه عدد خلاصه
 *      (ساعت مطالعه، واژهٔ مسلط، سطح) با جداکنندهٔ عمودی بینشان.
 *   ۲. فروشگاه اشتراک: پلن بلندمدت روی کارت کهربایی (پیشنهاد اصلی) و
 *      پلن کوتاه‌مدت روی کارت سفید.
 *
 * آمار تفصیلی در تب «وضعیت» است؛ اینجا فقط خلاصه می‌آید.
 */
export default function ProfileScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, signOut } = useAuth();

  const progressQuery = useQuery({
    queryKey: ['progress'],
    queryFn: () => api.progress(),
    staleTime: 60_000,
  });

  const plansQuery = useQuery({
    queryKey: ['plans'],
    queryFn: () => api.plans(),
    staleTime: 5 * 60_000,
  });

  /**
   * نقشهٔ مسیر — همان کلید کشِ تب «مسیر» و «خانه»؛ پس درخواست تکراری
   * ساخته نمی‌شود و فقط از کش خوانده می‌شود.
   */
  const homeQuery = useQuery({
    queryKey: ['home'],
    queryFn: () => api.home(),
    staleTime: 60_000,
  });
  const roadmap = homeQuery.data?.roadmap ?? null;
  const position = roadmap?.current ?? null;

  // ⚠️ شکل پاسخ `{ dashboard }` است — نه `totals`/`words` (باگ: همیشه صفر).
  const dash = progressQuery.data?.dashboard;
  const minutes = dash?.totalMinutes ?? 0;
  const studyHours = (minutes / 60).toFixed(1);
  const mastered = dash?.masteredWords ?? dash?.wordLists?.mastered?.length ?? 0;

  /** پلن بلندمدت = پیشنهاد ویژه؛ پلن بعدی = گزینهٔ سبک‌تر. */
  const { featured, secondary } = useMemo(() => {
    const list = (plansQuery.data?.plans ?? [])
      .filter((p) => p.isActive)
      .slice()
      .sort((a, b) => b.durationDays - a.durationDays);
    return { featured: list[0] ?? null, secondary: list[1] ?? null };
  }, [plansQuery.data?.plans]);

  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || '—';
  const initial = (user?.firstName ?? user?.email ?? '?').trim().slice(0, 1).toUpperCase();

  const levelLabel = useMemo(() => {
    const lang = (user?.targetLanguage ?? 'en').toUpperCase();
    return user?.skillLevel ? `${lang} · ${user.skillLevel}` : lang;
  }, [user?.targetLanguage, user?.skillLevel]);

  const confirmSignOut = () => {
    Alert.alert(t('mobile.auth.logout'), undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.confirm'),
        style: 'destructive',
        onPress: () => {
          signOut().then(() => router.replace('/sign-in'));
        },
      },
    ]);
  };

  const planBadge = user?.subscription
    ? t(`mobile.profile.planType.${user.subscription.planType}`, {
        defaultValue: user.subscription.planType,
      })
    : t('mobile.profile.freePlan');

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
        {/* ── کارت هویت ───────────────────────────────────────────── */}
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
              gap: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: colors.accent,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <AppText variant="h2" weight="800" style={{ color: colors.onInverseSurface }}>
                  {initial}
                </AppText>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="title" weight="800" numberOfLines={1}>
                  {fullName}
                </AppText>
                {user?.email || user?.username ? (
                  <AppText
                    variant="caption"
                    tone="textHint"
                    numberOfLines={1}
                    style={{ writingDirection: 'ltr', textAlign: 'right' }}
                  >
                    {user.email ?? user.username ?? ''}
                  </AppText>
                ) : null}
              </View>
            </View>
            <Pill
              label={planBadge}
              tone="bgSecondary"
              color="text"
              style={{ alignSelf: 'center' }}
            />
          </View>

          {/* سه عدد خلاصه با جداکنندهٔ عمودی */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              borderTopWidth: 1,
              borderTopColor: colors.border,
              paddingTop: 14,
            }}
          >
            <ProfileStat value={`${studyHours} H`} label={t('mobile.profile.studyHours')} />
            <VerticalRule />
            <ProfileStat value={String(mastered)} label={t('mobile.profile.wordsMastered')} />
            <VerticalRule />
            <ProfileStat value={user?.skillLevel ?? '—'} label={t('mobile.profile.level')} />
          </View>
        </View>

        {/* ── نقشهٔ مسیر (خلاصه) ──────────────────────────────────── */}
        {roadmap ? (
          <Pressable
            onPress={() => router.push('/(tabs)/roadmap')}
            style={({ pressed }) => ({
              borderRadius: 24,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 18,
              gap: 12,
              opacity: pressed ? 0.85 : 1,
            })}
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
                <Ionicons name="map-outline" size={15} color={colors.accent} />
                <AppText variant="caption" weight="700" tone="accent">
                  {t('mobile.roadmap.title')}
                </AppText>
              </View>
              <Pill
                label={roadmap.locked ? t('mobile.roadmap.locked') : t('mobile.roadmap.draft')}
                tone={roadmap.locked ? 'successSoft' : 'warningSoft'}
                color={roadmap.locked ? 'success' : 'warning'}
              />
            </View>

            <AppText variant="body" weight="700" numberOfLines={2}>
              {roadmap.outcome?.trim() || '—'}
            </AppText>

            {position ? (
              <View style={{ gap: 3 }}>
                <AppText variant="small" tone="textHint" numberOfLines={1}>
                  {position.stationTitle}
                </AppText>
                <AppText variant="caption" tone="textMuted" numberOfLines={1}>
                  {position.stepTitle}
                </AppText>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <MonoText size={10} tone="textHint">
                  {t('mobile.roadmap.cyclesDone', {
                    done: roadmap.completedCycles,
                    total: roadmap.totalCycles,
                  })}
                </MonoText>
                <MonoText size={10} tone="accent">
                  {`${roadmap.progressPct}%`}
                </MonoText>
              </View>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: colors.bgSecondary,
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    width: `${Math.max(2, roadmap.progressPct)}%`,
                    height: '100%',
                    borderRadius: 3,
                    backgroundColor: colors.accent,
                  }}
                />
              </View>
            </View>
          </Pressable>
        ) : null}

        {/* ── فروشگاه اشتراک ──────────────────────────────────────── */}
        <View style={{ gap: 14 }}>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
          >
            <AppText variant="title" weight="700">
              {t('mobile.profile.storeTitle')}
            </AppText>
            <AppText variant="caption" weight="600" tone="accent">
              {t('mobile.profile.unlimited')}
            </AppText>
          </View>

          {featured ? (
            <GoldCard onPress={() => router.push('/store')} style={{ gap: 14 }}>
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
                    {featured.badge?.trim() || t('mobile.profile.featured')}
                  </AppText>
                  <AppText
                    variant="title"
                    weight="800"
                    numberOfLines={2}
                    style={{ color: colors.onInverseSurface }}
                  >
                    {featured.titleFa || featured.titleEn}
                  </AppText>
                </View>
                <Pill
                  label={`${featured.durationDays}D`}
                  tone="onInverseSurface"
                  color="accent"
                  style={{ alignSelf: 'flex-start' }}
                />
              </View>

              <View style={{ gap: 6 }}>
                <FeatureLine text={t('mobile.profile.feature1')} />
                <FeatureLine text={t('mobile.profile.feature2')} />
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <View style={{ flex: 1 }}>
                  <AppText
                    variant="title"
                    weight="800"
                    style={{ color: colors.onInverseSurface }}
                  >
                    {`${(featured.finalPriceIrr ?? featured.priceIrr).toLocaleString('fa-IR')} ${t('common.toman')}`}
                  </AppText>
                  {featured.discountPercent ? (
                    <AppText
                      variant="caption"
                      style={{ color: colors.onInverseSurface, opacity: 0.8 }}
                    >
                      {`${featured.discountPercent}% ${t('mobile.store.off')}`}
                    </AppText>
                  ) : null}
                </View>
                <Button
                  label={t('mobile.home.subscribe')}
                  size="sm"
                  fullWidth={false}
                  variant="secondary"
                  style={{ backgroundColor: colors.onInverseSurface }}
                  onPress={() => router.push('/store')}
                />
              </View>
            </GoldCard>
          ) : null}

          {secondary ? (
            <WhiteCard
              onPress={() => router.push('/store')}
              style={{
                padding: 20,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="title" weight="700" style={{ color: colors.onInverseSurface }}>
                  {secondary.titleFa || secondary.titleEn}
                </AppText>
                <AppText variant="body" style={{ color: '#475569' }}>
                  {`${(secondary.finalPriceIrr ?? secondary.priceIrr).toLocaleString('fa-IR')} ${t('common.toman')} / ${secondary.durationDays} ${t('mobile.store.days')}`}
                </AppText>
              </View>
              <Button
                label={t('mobile.profile.choosePlan')}
                size="sm"
                fullWidth={false}
                onPress={() => router.push('/store')}
              />
            </WhiteCard>
          ) : null}
        </View>

        {/* ── میان‌برها ───────────────────────────────────────────── */}
        <View
          style={{
            borderRadius: 24,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            overflow: 'hidden',
          }}
        >
          <MenuItem
            icon="repeat-outline"
            label={t('mobile.review.title')}
            onPress={() => router.push('/review')}
          />
          <Divider />
          <MenuItem
            icon="chatbubbles-outline"
            label={t('mobile.roleplay.title')}
            onPress={() => router.push('/roleplay')}
          />
          <Divider />
          <MenuItem
            icon="cart-outline"
            label={t('mobile.store.title')}
            onPress={() => router.push('/store')}
          />
          <Divider />
          <MenuItem
            icon="help-buoy-outline"
            label={t('mobile.support.title')}
            onPress={() => router.push('/support')}
          />
          <Divider />
          <MenuItem
            icon="settings-outline"
            label={t('mobile.settings.title')}
            onPress={() => router.push('/settings')}
          />
        </View>

        <Button
          label={t('mobile.auth.logout')}
          variant="danger"
          icon="log-out-outline"
          onPress={confirmSignOut}
        />
      </View>
    </Screen>
  );
}

// ─────────────────────────────────────────────────────────────────────
// قطعه‌های محلی
// ─────────────────────────────────────────────────────────────────────

function ProfileStat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
      <MonoText size={14} tone="accent">
        {value}
      </MonoText>
      <AppText variant="tiny" tone="textHint" numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

function VerticalRule() {
  const { colors } = useTheme();
  return <View style={{ width: 1, height: 32, backgroundColor: colors.border }} />;
}

function FeatureLine({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
      <Ionicons
        name="checkmark-circle"
        size={16}
        color={colors.onInverseSurface}
        style={{ marginTop: 2 }}
      />
      <AppText
        variant="small"
        style={{ color: colors.onInverseSurface, flex: 1 }}
        numberOfLines={2}
      >
        {text}
      </AppText>
    </View>
  );
}

function MenuItem({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 15,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name={icon} size={19} color={colors.textHint} />
      <AppText variant="body" style={{ flex: 1 }}>
        {label}
      </AppText>
      <Ionicons name="chevron-back" size={17} color={colors.textMuted} />
    </Pressable>
  );
}
