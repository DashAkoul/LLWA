/**
 * قواعد «باز شدن درس روزانه» — خالص و بدون I/O تا قابل تست باشد.
 *
 * قرارداد محصول (سطح ۵ مسیر یادگیری): درس بعدی **ساعت ۵ صبح به وقت محلی
 * گوشی کاربر** باز می‌شود، نه نیمه‌شب. دلیلش در کامنت `nextLocalUnlockMs`
 * آمده است.
 */

/** ساعتی که درس روز بعد در آن باز می‌شود (به وقت محلی کاربر) */
export const LESSON_UNLOCK_HOUR = 5;

/**
 * آفست منطقهٔ زمانی در یک لحظهٔ مشخص (میلی‌ثانیه).
 * ⚠️ از Intl استفاده می‌کنیم چون Worker دسترسی به کتابخانهٔ tz ندارد.
 */
export function tzOffsetMs(timeZone: string, at: Date): number {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = Object.fromEntries(
      fmt.formatToParts(at).map((x) => [x.type, x.value])
    ) as Record<string, string>;
    const asUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
      Number(parts.second)
    );
    return asUtc - at.getTime();
  } catch {
    return 0;
  }
}

/**
 * لحظهٔ باز شدن درس بعدی — **ساعت ۵ صبح به وقت محلی کاربر**.
 *
 * ⚠️ چرا ۵ صبح و نه نیمه‌شب: قاعدهٔ محصول این است که درس فردا از ساعت ۵
 * صبحِ همان روز در دسترس باشد. نیمه‌شب، کاربرِ شب‌زنده را یک روز عقب
 * می‌انداخت و کسی که ۲۳:۵۹ درس را تمام می‌کرد، یک دقیقه بعد درس بعدی را
 * می‌دید — که «یک درس در روز» را بی‌معنا می‌کرد.
 */
export function nextLocalUnlockMs(iso: string, timeZone: string): number {
  const base = new Date(iso);
  if (Number.isNaN(base.getTime())) return Date.now();

  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(base).map((x) => [x.type, x.value])
  ) as Record<string, string>;

  const dayStart = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));

  /** تبدیل «روز محلی + ساعت محلی» به timestamp واقعی */
  const atLocal = (dayOffset: number, hour: number): number => {
    let guess = dayStart + dayOffset * 86_400_000 + hour * 3_600_000;
    // دو بار تنظیم تا DST هم درست بماند
    guess -= tzOffsetMs(timeZone, new Date(guess));
    guess -= tzOffsetMs(timeZone, new Date(guess)) - tzOffsetMs(timeZone, new Date(guess + 3_600_000));
    return guess;
  };

  // اگر قبل از ۵ صبح محلی است، همان ۵ صبح امروز؛ وگرنه ۵ صبح فردا
  const today = atLocal(0, LESSON_UNLOCK_HOUR);
  if (base.getTime() < today) return today;
  return atLocal(1, LESSON_UNLOCK_HOUR);
}
