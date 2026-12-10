/**
 * Design tokens — LLWA mobile.
 *
 * منبع حقیقت: `UI/7.md` (هویت بصری برند) + صفحات HTML در `UI/`.
 *
 * خلاصهٔ زبان بصری:
 *   • بوم اُبسیدیَن تیره (#0B0C10) با لایه‌های تونال (#161821 → #1C1F2A).
 *   • اکسنت کهربایی گرم (#D97706 در روشن، #FBBF24 در تاریک).
 *   • کارت‌های کنتراست سفید خالص (#FFFFFF) برای برجسته‌سازی ثانویه.
 *   • گوشه‌های ۲۰–۲۴ برای کارت و دکمه‌های قرصی‌شکل (pill).
 *   • ریتم ۴/۸ پیکسلی، حاشیهٔ صفحه ۲۰.
 *
 * ⚠️ هر رنگ در دو نسخه (light/dark) تعریف شده. هیچ‌جا رنگ را هارد‌کد نکن؛
 * از `useTheme()` بگیر تا تم روشن/تاریک خودکار درست بماند.
 */

export type ColorScheme = 'light' | 'dark';

export interface ThemeColors {
  /** پس‌زمینهٔ اصلی صفحه */
  bg: string;
  /** پس‌زمینهٔ ثانویه (کارت‌های کم‌رنگ، ردیف‌های لیست) */
  bgSecondary: string;
  /** کارت روی پس‌زمینه */
  card: string;
  /** کارت یک پله بالاتر از `card` — برای سلسله‌مراتب عمق */
  cardElevated: string;
  /** خط جداکننده */
  border: string;
  /** متن اصلی */
  text: string;
  /** متن کم‌اهمیت */
  textHint: string;
  /** متن خیلی کم‌رنگ */
  textMuted: string;
  /** رنگ برند — دکمهٔ اصلی */
  accent: string;
  /** متن روی رنگ برند */
  accentText: string;
  /** تینت ملایم برند برای آیتم انتخاب‌شده */
  accentSoft: string;
  /** حاشیهٔ آیتم انتخاب‌شده */
  accentRing: string;
  /** سطح کنتراست معکوس (کارت سفید روی بوم تیره) */
  inverseSurface: string;
  /** متن روی `inverseSurface` */
  onInverseSurface: string;
  success: string;
  successSoft: string;
  successText: string;
  warning: string;
  warningSoft: string;
  warningText: string;
  danger: string;
  dangerSoft: string;
  dangerText: string;
  /** پس‌زمینهٔ اورلی مودال */
  overlay: string;
}

/**
 * تم روشن — بوم اسلیت روشن با اکسنت کهربایی.
 * (برند پیش‌فرض تیره است؛ این نسخه برای دستگاه‌هایی است که کاربر
 * صریحاً تم روشن را انتخاب کند.)
 */
const light: ThemeColors = {
  bg: '#F8FAFC',
  bgSecondary: '#F1F5F9',
  card: '#FFFFFF',
  cardElevated: '#FFFFFF',
  border: '#CBD5E1',
  text: '#0B0C10',
  textHint: '#475569',
  textMuted: '#64748B',
  accent: '#D97706',
  accentText: '#FFFFFF',
  accentSoft: 'rgba(217,119,6,0.10)',
  accentRing: 'rgba(217,119,6,0.38)',
  inverseSurface: '#0B0C10',
  onInverseSurface: '#F8FAFC',
  success: '#16A34A',
  successSoft: '#DCFCE7',
  successText: '#052E16',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  warningText: '#451A03',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  dangerText: '#991B1B',
  overlay: 'rgba(11,12,16,0.45)',
};

/**
 * تم تاریک — تم پیش‌فرض برند.
 * مقادیر عیناً از `UI/7.md` §Colors → `dark`.
 */
const dark: ThemeColors = {
  bg: '#0B0C10',
  bgSecondary: '#161821',
  card: '#1C1F2A',
  cardElevated: '#252936',
  border: '#262A36',
  text: '#F4F5F7',
  textHint: '#A1A7B8',
  textMuted: '#7E8596',
  accent: '#FBBF24',
  accentText: '#0B0C10',
  accentSoft: 'rgba(251,191,36,0.14)',
  accentRing: 'rgba(251,191,36,0.45)',
  inverseSurface: '#FFFFFF',
  onInverseSurface: '#0B0C10',
  success: '#22C55E',
  successSoft: 'rgba(34,197,94,0.16)',
  successText: '#DCFCE7',
  warning: '#F59E0B',
  warningSoft: 'rgba(245,158,11,0.16)',
  warningText: '#FEF3C7',
  danger: '#F87171',
  dangerSoft: 'rgba(248,113,113,0.16)',
  dangerText: '#FEE2E2',
  overlay: 'rgba(0,0,0,0.62)',
};

export const palettes: Record<ColorScheme, ThemeColors> = { light, dark };

/** فاصله‌ها — ریتم ۴/۸ پیکسلی برند */
export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  /** فاصلهٔ بین بخش‌های اصلی صفحه */
  section: 40,
} as const;

/** شعاع گوشه‌ها — `UI/7.md` §Shapes */
export const radius = {
  sm: 8,
  /** ورودی‌های فرم */
  md: 14,
  /** کارت‌های اصلی */
  lg: 20,
  /** شیت‌ها و کارت‌های برجسته */
  xl: 24,
  /** دکمه‌ها، بج‌ها و داک ناوبری */
  pill: 999,
} as const;

/** اندازهٔ فونت — مقیاس تایپوگرافی برند (وزیرمتن) */
export const font = {
  /** ۱۱ — برچسب ریز */
  tiny: 11,
  /** ۱۲ — کپشن */
  caption: 12,
  /** ۱۳ — متن کمکی */
  small: 13,
  /** ۱۵ — متن بدنه */
  body: 15,
  /** ۱۷ — متن برجسته */
  bodyLg: 17,
  /** ۲۰ — تیتر کارت */
  title: 20,
  /** ۲۴ — تیتر صفحه */
  h2: 24,
  /** ۲۸ — تیتر اصلی موبایل (display-lg-mobile) */
  h1: 28,
  /** ۳۶ — عدد بزرگ آماری (display-lg) */
  display: 36,
} as const;

/**
 * سایهٔ کارت.
 *
 * در تم تاریک سایه عملاً دیده نمی‌شود؛ برند عمق را با **لایه‌های تونال**
 * می‌سازد، پس آن‌جا حاشیه و `cardElevated` جای سایه را می‌گیرد.
 */
export function cardShadow(scheme: ColorScheme) {
  if (scheme === 'dark') return {};
  return {
    shadowColor: '#0B0C10',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  };
}
