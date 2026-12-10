/**
 * فونت برند — وزیرمتن.
 *
 * چرا هر وزن یک «خانواده» جداست؟
 * ──────────────────────────────
 * در React Native روی اندروید، وقتی `fontFamily` یک فونت سفارشی باشد،
 * `fontWeight` نادیده گرفته می‌شود (اندروید وزن‌های یک خانوادهٔ سفارشی را
 * خودکار انتخاب نمی‌کند). پس هر وزن را جداگانه ثبت می‌کنیم و از روی
 * `fontWeight` به خانوادهٔ درست نگاشت می‌کنیم. اگر این کار را نکنیم، همهٔ
 * متن‌ها با وزن Regular رندر می‌شوند و سلسله‌مراتب بصری از بین می‌رود.
 *
 * منبع: بستهٔ npm `vazirmatn` نسخهٔ ۳۳.۰۳ (مجوز SIL OFL 1.1).
 */

export const FONT_FAMILY = {
  regular: 'Vazirmatn-Regular',
  medium: 'Vazirmatn-Medium',
  semibold: 'Vazirmatn-SemiBold',
  bold: 'Vazirmatn-Bold',
  extrabold: 'Vazirmatn-ExtraBold',
} as const;

/** نگاشت‌نامهٔ فونت‌ها برای `useFonts` */
export const fontAssets = {
  'Vazirmatn-Regular': require('../../assets/fonts/Vazirmatn-Regular.ttf'),
  'Vazirmatn-Medium': require('../../assets/fonts/Vazirmatn-Medium.ttf'),
  'Vazirmatn-SemiBold': require('../../assets/fonts/Vazirmatn-SemiBold.ttf'),
  'Vazirmatn-Bold': require('../../assets/fonts/Vazirmatn-Bold.ttf'),
  'Vazirmatn-ExtraBold': require('../../assets/fonts/Vazirmatn-ExtraBold.ttf'),
} as const;

/**
 * وزن عددی/رشته‌ای → خانوادهٔ فونت.
 *
 * مقدار ناشناخته به Regular می‌افتد؛ هیچ‌وقت `undefined` برنمی‌گرداند تا
 * متن به فونت سیستم سقوط نکند.
 */
export function familyForWeight(
  weight?: string | number | null | undefined
): string {
  const w = String(weight ?? '400');
  if (w === '900' || w === '800' || w === 'bold' || w === '800') return FONT_FAMILY.extrabold;
  if (w === '700') return FONT_FAMILY.bold;
  if (w === '600') return FONT_FAMILY.semibold;
  if (w === '500') return FONT_FAMILY.medium;
  return FONT_FAMILY.regular;
}
