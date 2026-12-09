import type { Env } from '../types';

/**
 * تأیید خرید دروناپ کافهبازار / مایکت.
 *
 * ⚠️ این لایه هیچ تصمیم مالیای نمیگیرد: فقط token خرید را نزد فروشگاه
 * صحتسنجی میکند و `sku` برگشتی را با `sku` درخواستشده مقایسه مینماید.
 * اعطای اشتراک و Iran paymentRef در Worker و جدول
 * `store_purchases` انجام میشود.
 *
 * آدرسها و توکنها از env میآیند و هرگز در مخزن نیستند. اگر تنظیم نشدهاند،
 * تابع `null` برمیگرداند تا روت صریحاً 503 بدهد — هرگز خرید تأییدنشده
 * اعطا نمیشود.
 */

export type StoreProvider = 'bazaar' | 'myket';

export interface StorePurchaseInput {
  provider: StoreProvider;
  sku: string;
  purchaseToken: string;
  orderId?: string;
}

export interface VerifiedStorePurchase {
  sku: string;
  orderId?: string;
}

interface VerifyResponse {
  ok?: boolean;
  valid?: boolean;
  sku?: string;
  orderId?: string;
  data?: VerifyResponse;
}

type FetchLike = typeof fetch;

export async function verifyStorePurchase(
  env: Env,
  input: StorePurchaseInput,
  fetchImpl: FetchLike = fetch
): Promise<VerifiedStorePurchase | null> {
  const config =
    input.provider === 'bazaar'
      ? { url: env.BAZAAR_VERIFY_URL, token: env.BAZAAR_API_TOKEN }
      : { url: env.MYKET_VERIFY_URL, token: env.MYKET_API_TOKEN };

  return verifyStorePurchaseWithConfig(config, input, fetchImpl);
}

/**
 * همان تأیید، ولی با اعتبارنامهٔ صریح.
 *
 * روت `confirm-store-purchase` این را صدا می‌زند چون اعتبارنامه ممکن است از
 * تنظیمات پنل ادمین (DB) بیاید، نه env. اگر `config` ناقص باشد `null`
 * برمی‌گردد و هیچ خریدی تأیید نمی‌شود.
 */
export async function verifyStorePurchaseWithConfig(
  config: { url?: string | null; token?: string | null },
  input: StorePurchaseInput,
  fetchImpl: FetchLike = fetch
): Promise<VerifiedStorePurchase | null> {
  if (!config.url || !config.token) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(config.url);
  } catch {
    return null;
  }
  if (endpoint.protocol !== 'https:') return null;

  let response: Response;
  try {
    response = await fetchImpl(endpoint.toString(), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.token}`,
      },
      body: JSON.stringify({
        sku: input.sku,
        purchaseToken: input.purchaseToken,
        ...(input.orderId ? { orderId: input.orderId } : {}),
      }),
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  let payload: VerifyResponse;
  try {
    payload = (await response.json()) as VerifyResponse;
  } catch {
    return null;
  }

  const result = payload.data ?? payload;
  if (result.ok === false || result.valid === false) return null;
  if (result.sku && result.sku !== input.sku) return null;

  return {
    sku: input.sku,
    ...(result.orderId ?? input.orderId ? { orderId: result.orderId ?? input.orderId } : {}),
  };
}

export function isStoreBillingConfigured(env: Env): Record<StoreProvider, boolean> {
  return {
    bazaar: Boolean(env.BAZAAR_VERIFY_URL && env.BAZAAR_API_TOKEN),
    myket: Boolean(env.MYKET_VERIFY_URL && env.MYKET_API_TOKEN),
  };
}
