import { describe, expect, it } from 'vitest';
import { normalizeSecret, secretsMatch } from '../secrets';

/**
 * قفل‌کردن رفتار نرمال‌سازی رمز پنل ادمین.
 *
 * ریشهٔ باگ واقعی: کاربر رمز لاتین را از یک پیام RTL کپی می‌کرد و کاراکتر
 * RLM (U+200F) یا فاصلهٔ انتهایی همراه آن می‌آمد؛ صفحه «رمز اشتباه» می‌داد
 * درحالی‌که رمز درست بود.
 */
describe('normalizeSecret', () => {
  it('کاراکترهای نامرئی دوجهته را حذف می‌کند', () => {
    const rlm = '\u200F';
    const lrm = '\u200E';
    const zwsp = '\u200B';
    const bom = '\uFEFF';
    expect(normalizeSecret(`Llwa-${rlm}Y6nS`)).toBe('Llwa-Y6nS');
    expect(normalizeSecret(`${lrm}Llwa-Y6nS${lrm}`)).toBe('Llwa-Y6nS');
    expect(normalizeSecret(`Llwa${zwsp}-Y6nS`)).toBe('Llwa-Y6nS');
    expect(normalizeSecret(`${bom}Llwa-Y6nS`)).toBe('Llwa-Y6nS');
  });

  it('فاصله و تب لبه‌ها را می‌گیرد ولی فاصلهٔ داخلی را نه', () => {
    expect(normalizeSecret('  Llwa-Y6nS \n')).toBe('Llwa-Y6nS');
    expect(normalizeSecret('\tLlwa-Y6nS\t')).toBe('Llwa-Y6nS');
    expect(normalizeSecret('Llwa Y6nS')).toBe('Llwa Y6nS');
  });

  it('رمز سالم را دست‌نخورده برمی‌گرداند', () => {
    const ok = 'Llwa-Y6nS-NqM4-abZR';
    expect(normalizeSecret(ok)).toBe(ok);
  });

  it('حروف بزرگ/کوچک را عوض نمی‌کند', () => {
    expect(normalizeSecret('Llwa')).toBe('Llwa');
    expect(normalizeSecret('llwa')).toBe('llwa');
  });
});

describe('secretsMatch', () => {
  const real = 'Llwa-Y6nS-NqM4-abZR';

  it('با وجود نویز نامرئی و فاصله، رمز درست را می‌پذیرد', () => {
    expect(secretsMatch(`${real}\u200F`, real)).toBe(true);
    expect(secretsMatch(` ${real} `, real)).toBe(true);
    expect(secretsMatch(real, `${real}\u200E`)).toBe(true);
  });

  it('رمز غلط را رد می‌کند', () => {
    expect(secretsMatch('Llwa-Y6nS-NqM4-abZY', real)).toBe(false);
    expect(secretsMatch('llwa-y6ns-nqm4-abzr', real)).toBe(false);
    expect(secretsMatch('', real)).toBe(false);
  });

  it('حذف یک کاراکتر را می‌گیرد', () => {
    expect(secretsMatch('Llwa-Y6nS-NqM4-abZ', real)).toBe(false);
  });

  it('دو رمز نرمال‌شده یکسان با نویز متفاوت برابرند', () => {
    expect(secretsMatch('\u200FLlwa-Y6nS ', ' Llwa-Y6nS\u200E')).toBe(true);
  });
});
