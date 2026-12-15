/**
 * بافر دروس روزانه — خالص و بدون I/O.
 *
 * قرارداد C10: درس‌ها از پیش آماده و با بافر ۲ درس جلوتر نگه‌داری می‌شوند و
 * در مسیر باز کردن درس هیچ فراخوانی زندهٔ مدل نداریم. پس بعد از تکمیل روز
 * k باید روزهای k+1 و k+2 آماده باشند.
 */

/** تعداد درس‌های جلوتر که باید از پیش آماده باشند */
export const LESSON_BUFFER_AHEAD = 2;

/**
 * روزهایی که پس از تکمیل `completedDay` باید در پس‌زمینه تولید شوند.
 * خروجی همیشه صعودی، بدون تکرار و محدود به `totalDays` است.
 */
export function nextLessonDays(completedDay: number, totalDays = 7): number[] {
  if (!Number.isFinite(completedDay) || completedDay < 1) return [];
  const days: number[] = [];
  const limit = Math.min(completedDay + LESSON_BUFFER_AHEAD, totalDays);
  for (let d = completedDay + 1; d <= limit; d += 1) days.push(d);
  return days;
}
