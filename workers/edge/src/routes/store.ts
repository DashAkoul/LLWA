import { purchasePlanSchema, storePurchaseSchema } from '@llwa/shared';
import type { RequestContext } from '../types';
import { jsonError, jsonSuccess, readJson } from '../lib/response';
import { ContentRepository } from '../services/repository';
import { SupabaseClient } from '../services/supabase';
import {
  isStoreBillingConfigured,
  verifyStorePurchase,
} from '../services/store-billing';

/**
 * Store & payments.
 *
 * Telegram Stars removed in 0018. The supported flow is in-app billing:
 *   client buys SKU in Café Bazaar / Myket
 *   → server receives purchase token at `confirm-store-purchase`
 *   → server verifies token with the store
 *   → server grants subscription (idempotent via `store_purchases`).
 * No price or entitlement decision is ever accepted from the client.
 */

function repo(env: RequestContext['env']): ContentRepository {
  return new ContentRepository(new SupabaseClient(env), env);
}

// ═════════════════════════════════════════════════════════════════════
// GET /gate?action=plans
// ═════════════════════════════════════════════════════════════════════

export async function handlePlans(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const r = repo(env);

  const plans = await r.getPlans();
  const features = await r.getSetting<Record<string, boolean>>('features');
  const billing = isStoreBillingConfigured(env);

  return jsonSuccess(
    {
      plans,
      paymentMethods: {
        bazaar: billing.bazaar,
        myket: billing.myket,
        zarinpal: features?.zarinpal === true,
        adminReceipt: features?.adminBotReceipt === true,
        telegramStars: false,
      },
      starsOnly: false,
    },
    requestId,
    env
  );
}

// ═════════════════════════════════════════════════════════════════════
// POST /gate?action=create-invoice  (legacy — kept for a clear error)
// ═════════════════════════════════════════════════════════════════════

export async function handleCreateInvoice(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId } = context;
  const body = await readJson(request);
  const parsed = purchasePlanSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError('VALIDATION_ERROR', 'planId is required', requestId, env, 400);
  }

  return jsonError(
    'PAYMENT_UNAVAILABLE',
    'Use in-app billing and confirm-store-purchase instead',
    requestId,
    env,
    410,
    'errors.payment_unavailable'
  );
}

// ═════════════════════════════════════════════════════════════════════
// POST /gate?action=confirm-store-purchase
//
// A purchase token never grants entitlement until the store verifies it.
// ═════════════════════════════════════════════════════════════════════

export async function handleConfirmStorePurchase(
  request: Request,
  context: RequestContext
): Promise<Response> {
  const { env, requestId, userId } = context;
  if (!userId) {
    return jsonError('UNAUTHORIZED', 'No identity', requestId, env, 401);
  }

  const parsed = storePurchaseSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid purchase payload',
      requestId,
      env,
      400
    );
  }
  const input = parsed.data;

  if (!isStoreBillingConfigured(env)[input.provider]) {
    return jsonError(
      'PAYMENT_UNAVAILABLE',
      `${input.provider} billing is not configured`,
      requestId,
      env,
      503,
      'errors.payment_unavailable'
    );
  }

  const verified = await verifyStorePurchase(env, input);
  if (!verified) {
    return jsonError(
      'PAYMENT_VERIFICATION_FAILED',
      'Store did not verify this purchase',
      requestId,
      env,
      402
    );
  }

  const r = repo(env);
  const existing = await r.findStorePurchase(input.provider, input.purchaseToken);
  if (existing) {
    return jsonSuccess(
      { alreadyGranted: true, subscriptionId: existing.subscription_id },
      requestId,
      env
    );
  }

  const plan = await r.getPlanById(input.sku);
  if (!plan) {
    return jsonError('NOT_FOUND', `Unknown SKU: ${input.sku}`, requestId, env, 404);
  }

  const source = input.provider === 'bazaar' ? 'BAZAAR' : 'MYKET';
  const subscription = await r.createSubscription({
    userId,
    planType: plan.plan_type,
    source,
    paymentRef: input.orderId ?? input.purchaseToken,
  });

  const record = await r.createStorePurchase({
    userId,
    provider: input.provider,
    sku: input.sku,
    purchaseToken: input.purchaseToken,
    orderId: input.orderId,
    subscriptionId: subscription.id,
  });

  if (!record) {
    const duplicate = await r.findStorePurchase(input.provider, input.purchaseToken);
    return jsonSuccess(
      {
        alreadyGranted: true,
        subscriptionId: duplicate?.subscription_id ?? subscription.id,
      },
      requestId,
      env
    );
  }

  return jsonSuccess({ granted: true, subscription }, requestId, env);
}

// ═════════════════════════════════════════════════════════════════════
// Coin discount helpers (also used by `preview-discount` in learn.ts)
// ═════════════════════════════════════════════════════════════════════

/**
 * تخفیف بر اساس سکه — نرخ تبدیل به کاربر نشان داده نمیشود.
 */
export interface CoinDiscountConfig {
  coinsPerStep: number;
  percentPerStep: number;
}

export const DEFAULT_COIN_DISCOUNT: CoinDiscountConfig = {
  coinsPerStep: 1000,
  percentPerStep: 5,
};

const MAX_COIN_DISCOUNT_PCT = 90;

export function coinDiscountFor(
  coins: number,
  planFinalIrr: number,
  monthlyFinalIrr: number,
  cfg: CoinDiscountConfig
): { percent: number; irr: number; steps: number } {
  const step = Math.max(1, cfg.coinsPerStep);
  const steps = Math.floor(Math.max(0, coins) / step);
  if (steps <= 0 || planFinalIrr <= 0) return { percent: 0, irr: 0, steps: 0 };

  const moneyIrr = steps * monthlyFinalIrr * (cfg.percentPerStep / 100);
  const percent = Math.min(
    MAX_COIN_DISCOUNT_PCT,
    Math.floor((moneyIrr / planFinalIrr) * 100)
  );
  return { percent, irr: Math.round((planFinalIrr * percent) / 100), steps };
}
