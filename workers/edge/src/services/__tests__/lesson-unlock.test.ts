import { describe, expect, it } from 'vitest';
import { LESSON_UNLOCK_HOUR, nextLocalUnlockMs } from '../lesson-unlock';

/** برچسب محلی یک لحظه به شکل «YYYY-MM-DD HH:mm» (برای مقایسهٔ خوانا) */
function localLabel(ms: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .formatToParts(new Date(ms))
    .reduce<Record<string, string>>((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

describe('nextLocalUnlockMs — درس بعدی ساعت ۵ صبح محلی', () => {
  it('ساعت قفل ۵ صبح است (قاعدهٔ سطح ۵)', () => {
    expect(LESSON_UNLOCK_HOUR).toBe(5);
  });

  it('تکمیل در بعدازظهر → ۵ صبح فردا به وقت تهران', () => {
    // 2026-12-14T10:00Z = 13:30 تهران
    const at = nextLocalUnlockMs('2026-12-14T10:00:00.000Z', 'Asia/Tehran');
    expect(localLabel(at, 'Asia/Tehran')).toBe('2026-12-15 05:00');
  });

  it('تکمیل بعد از نیمه‌شب و قبل از ۵ صبح → همان ۵ صبح امروز (نه یک روز عقب‌تر)', () => {
    // 2026-12-14T22:00Z = 01:30 تهرانِ ۱۵ دسامبر
    const at = nextLocalUnlockMs('2026-12-14T22:00:00.000Z', 'Asia/Tehran');
    expect(localLabel(at, 'Asia/Tehran')).toBe('2026-12-15 05:00');
  });

  it('تکمیل دقیقاً رأس ۵ صبح → ۵ صبح فردا', () => {
    // 2026-12-15T01:30Z = 05:00 تهران
    const at = nextLocalUnlockMs('2026-12-15T01:30:00.000Z', 'Asia/Tehran');
    expect(localLabel(at, 'Asia/Tehran')).toBe('2026-12-16 05:00');
  });

  it('تکمیل در ۲۳:۵۹ محلی → فردا ۵ صبح (نه یک دقیقه بعد)', () => {
    // 2026-12-14T20:29Z = 23:59 تهران
    const at = nextLocalUnlockMs('2026-12-14T20:29:00.000Z', 'Asia/Tehran');
    expect(localLabel(at, 'Asia/Tehran')).toBe('2026-12-15 05:00');
  });

  it('تغییر ساعت تابستانی (DST) اروپا: ۲۹ مارس ۲۰۲۶ → ۵ صبح به وقت CEST', () => {
    // 2026-03-28T12:00Z = 13:00 CET (UTC+1)
    const at = nextLocalUnlockMs('2026-03-28T12:00:00.000Z', 'Europe/Berlin');
    expect(localLabel(at, 'Europe/Berlin')).toBe('2026-03-29 05:00');
    // 05:00 CEST = 03:00Z
    expect(new Date(at).toISOString()).toBe('2026-03-29T03:00:00.000Z');
  });

  it('DST پاییز اروپا: ۲۵ اکتبر ۲۰۲۶ → ۵ صبح به وقت CET', () => {
    // 2026-10-24T12:00Z = 14:00 CEST
    const at = nextLocalUnlockMs('2026-10-24T12:00:00.000Z', 'Europe/Berlin');
    expect(localLabel(at, 'Europe/Berlin')).toBe('2026-10-25 05:00');
    // 05:00 CET = 04:00Z
    expect(new Date(at).toISOString()).toBe('2026-10-25T04:00:00.000Z');
  });

  it('آفست نیم‌ساعتی (Asia/Kolkata) درست حساب می‌شود', () => {
    // 2026-12-14T12:00Z = 17:30 IST
    const at = nextLocalUnlockMs('2026-12-14T12:00:00.000Z', 'Asia/Kolkata');
    expect(localLabel(at, 'Asia/Kolkata')).toBe('2026-12-15 05:00');
    expect(new Date(at).toISOString()).toBe('2026-12-14T23:30:00.000Z');
  });

  it('فاصلهٔ باز شدن همیشه بین ۰ و ۲۴ ساعت است', () => {
    const zones = ['Asia/Tehran', 'Europe/Berlin', 'America/New_York', 'Asia/Tokyo'];
    for (const tz of zones) {
      for (let h = 0; h < 24; h++) {
        const iso = new Date(Date.UTC(2026, 11, 14, h, 15)).toISOString();
        const delta = nextLocalUnlockMs(iso, tz) - new Date(iso).getTime();
        expect(delta).toBeGreaterThan(0);
        expect(delta).toBeLessThanOrEqual(24 * 3_600_000);
      }
    }
  });

  it('ورودی نامعتبر می‌ترکد → زمان حال برگردانده می‌شود', () => {
    const before = Date.now();
    const at = nextLocalUnlockMs('not-a-date', 'Asia/Tehran');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now() + 50);
  });
});
