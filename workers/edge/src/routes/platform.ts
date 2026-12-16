import type { RequestContext } from '../types';
import { jsonError, jsonSuccess, readJson } from '../lib/response';
import { ContentRepository } from '../services/repository';
import { SupabaseClient } from '../services/supabase';
import {
  adminAuthMethods,
  adminStoreSettings,
  publicAuthMethods,
  setAuthMethod,
  setStoreProvider,
  AUTH_METHOD_META,
  STORE_META,
  type AuthMethodKey,
  type StoreProviderKey,
} from '../services/platform-settings';

/**
 * تنظیمات پلتفرم که ادمین از پنل کنترل می‌کند:
 *   • روش‌های ورود  → `auth-config` (عمومی) + `admin-auth-methods`/`admin-auth-method-set`
 *   • درگاه‌های پرداخت → `admin-store-settings`/`admin-store-setting-set`
 *
 * قاعدهٔ امنیتی: هیچ‌کدام از این پاسخ‌ها توکن فروشگاه یا راز دیگری را
 * برنمی‌گردانند — فقط `hasToken`.
 */

function repoOf(env: RequestContext['env']): ContentRepository {
  return new ContentRepository(new SupabaseClient(env), env);
}

const AUTH_KEYS = Object.keys(AUTH_METHOD_META) as AuthMethodKey[];
const STORE_KEYS = Object.keys(STORE_META) as StoreProviderKey[];

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=auth-config   (عمومی)
//
// اپ موبایل این را قبل از نمایش صفحهٔ ورود می‌خواند و فقط دکمه‌های
// برگشتی را می‌سازد. روش خاموش‌شده هرگز به اپ نمی‌رسد.
// ═════════════════════════════════════════════════════════════════════

export async function handleAuthConfig(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  try {
    const data = await publicAuthMethods(env, repoOf(env));
    return jsonSuccess(data, requestId, env);
  } catch {
    // اگر DB در دسترس نبود، حداقل ورود ایمیل/گوگل/دمو را نشان بده تا اپ قفل نشود
    const fallback: { key: string; label: string }[] = [
      { key: 'email', label: 'ورود با ایمیل (رمز عبور)' },
    ];
    if (env.GOOGLE_CLIENT_IDS) fallback.push({ key: 'google', label: 'ورود با گوگل' });
    return jsonSuccess(
      {
        methods: fallback,
        demoMode: String(env.DEMO_MODE ?? 'false') === 'true',
      },
      requestId,
      env
    );
  }
}

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=admin-auth-methods
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminAuthMethods(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const methods = await adminAuthMethods(env, repoOf(env));
  return jsonSuccess({ methods }, requestId, env);
}

// ═════════════════════════════════════════════════════════════════════
// POST /gate?action=admin-auth-method-set
// body: { method, enabled, settings? }
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminAuthMethodSet(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId } = context;

  const body = await readJson<{
    method?: string;
    enabled?: boolean;
    settings?: Record<string, unknown>;
  }>(request);

  const method = body?.method as AuthMethodKey | undefined;
  if (!method || !AUTH_KEYS.includes(method)) {
    return jsonError(
      'VALIDATION_ERROR',
      `method must be one of: ${AUTH_KEYS.join(', ')}`,
      requestId,
      env,
      422
    );
  }
  if (typeof body?.enabled !== 'boolean') {
    return jsonError('VALIDATION_ERROR', 'enabled must be boolean', requestId, env, 422);
  }

  const settings: Record<string, string> = {};
  if (body.settings && typeof body.settings === 'object') {
    for (const [k, v] of Object.entries(body.settings)) {
      if (typeof v === 'string' && v.length <= 300) settings[k] = v.trim();
    }
  }

  await setAuthMethod(env, repoOf(env), method, body.enabled, settings);

  return jsonSuccess(
    { ok: true, method, enabled: body.enabled, updatedBy: userId ?? null },
    requestId,
    env
  );
}

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=admin-store-settings
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminStoreSettings(
  _request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const providers = await adminStoreSettings(env, repoOf(env));
  return jsonSuccess({ providers }, requestId, env);
}

// ═════════════════════════════════════════════════════════════════════
// POST /gate?action=admin-store-setting-set
// body: { provider, enabled?, packageName?, verifyUrl?, merchantId?, note?,
//         apiToken?, clearToken? }
//
// `apiToken` فقط نوشته می‌شود: رمز می‌شود و هیچ‌وقت برنمی‌گردد.
// ═════════════════════════════════════════════════════════════════════

export async function handleAdminStoreSettingSet(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;

  const body = await readJson<{
    provider?: string;
    enabled?: boolean;
    packageName?: string;
    verifyUrl?: string;
    merchantId?: string;
    note?: string;
    apiToken?: string;
    clearToken?: boolean;
  }>(request);

  const provider = body?.provider as StoreProviderKey | undefined;
  if (!provider || !STORE_KEYS.includes(provider)) {
    return jsonError(
      'VALIDATION_ERROR',
      `provider must be one of: ${STORE_KEYS.join(', ')}`,
      requestId,
      env,
      422
    );
  }
  // بدنهٔ خالی/غیر-JSON → ۴۲۲، نه ۵۰۰
  if (!body) {
    return jsonError('VALIDATION_ERROR', 'empty body', requestId, env, 422);
  }

  if (body.verifyUrl && !/^https:\/\//i.test(body.verifyUrl)) {
    return jsonError(
      'VALIDATION_ERROR',
      'verifyUrl must start with https://',
      requestId,
      env,
      422
    );
  }

  try {
    await setStoreProvider(env, repoOf(env), provider, {
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      packageName: typeof body.packageName === 'string' ? body.packageName.trim() : undefined,
      verifyUrl: typeof body.verifyUrl === 'string' ? body.verifyUrl.trim() : undefined,
      merchantId: typeof body.merchantId === 'string' ? body.merchantId.trim() : undefined,
      note: typeof body.note === 'string' ? body.note.trim() : undefined,
      apiToken: typeof body.apiToken === 'string' && body.apiToken.trim() ? body.apiToken.trim() : undefined,
      clearToken: body.clearToken === true,
    });
  } catch (err) {
    return jsonError(
      'INTERNAL_ERROR',
      err instanceof Error ? err.message : 'Could not save store settings',
      requestId,
      env,
      500
    );
  }

  return jsonSuccess({ ok: true, provider }, requestId, env);
}
