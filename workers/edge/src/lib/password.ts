/**
 * هش و تأیید رمز عبور — PBKDF2-SHA256 با WebCrypto (بدون وابستگی خارجی).
 *
 * قالب ذخیره‌شده:
 *   `pbkdf2$<iterations>$<salt_base64>$<hash_base64>`
 *
 * چرا PBKDF2 و نه SHA-256 ساده؟
 *   رمز عبور آنتروپی کمی دارد؛ هش ساده با rainbow table/GPU در چند ثانیه
 *   شکسته می‌شود. PBKDF2 عمداً کند است و هر رمز نمک تصادفی جدا دارد.
 *
 * ⚠️ سقف Cloudflare Workers برای PBKDF2 برابر ۱۰۰٬۰۰۰ تکرار است؛ بیشتر از
 * آن خطا می‌دهد. همان عدد را با حاشیهٔ امن (SHA-256) استفاده می‌کنیم.
 */

export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const PREFIX = 'pbkdf2';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}

function fromBase64(input: string): Uint8Array {
  const bin = atob(input);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function derive(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

/** رمز خام → رشتهٔ هش‌شدهٔ قابل ذخیره در `users.password_hash` */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return `${PREFIX}$${PBKDF2_ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

/**
 * مقایسهٔ رمز با هش ذخیره‌شده — مقایسهٔ ثابت‌زمان.
 * هر ورودی نامعتبر/خالی → false (نه استثنا).
 */
export async function verifyPassword(
  password: string,
  stored: string | null | undefined
): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PREFIX) return false;

  const iterations = Number(parts[1]);
  if (!Number.isInteger(iterations) || iterations < 1_000 || iterations > 600_000) {
    return false;
  }

  let salt: Uint8Array;
  let expected: Uint8Array;
  try {
    salt = fromBase64(parts[2]!);
    expected = fromBase64(parts[3]!);
  } catch {
    return false;
  }
  if (salt.length < 8 || expected.length !== KEY_BYTES) return false;

  const actual = await derive(password, salt, iterations);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i]! ^ actual[i]!;
  return diff === 0;
}

/**
 * هش ساختگی برای مسیر «کاربر پیدا نشد» در ورود.
 *
 * ⚠️ بدون این، درخواست برای ایمیل ناموجود فوراً برمی‌گشت و درخواست برای
 * ایمیل موجود ~۱۰۰ms طول می‌کشید → مهاجم از روی زمان پاسخ می‌فهمید کدام
 * ایمیل حساب دارد. با اجرای یک verify روی هش ثابت، زمان هر دو مسیر یکسان است.
 */
export const DUMMY_PASSWORD_HASH =
  'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
