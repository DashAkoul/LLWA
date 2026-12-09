import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../types';
import { verifyStorePurchase } from '../store-billing';

const baseEnv = {
  BAZAAR_VERIFY_URL: 'https://verify.example.com/bazaar',
  BAZAAR_API_TOKEN: 'secret',
} as Env;

const input = {
  provider: 'bazaar' as const,
  sku: '1_month',
  purchaseToken: 'token-123',
  orderId: 'order-1',
};

describe('verifyStorePurchase', () => {
  it('returns null when the store is not configured', async () => {
    const fetchMock = vi.fn();
    const result = await verifyStorePurchase({} as Env, input, fetchMock as never);
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts a verified purchase from a nested response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true, sku: '1_month', orderId: 'order-1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const result = await verifyStorePurchase(baseEnv, input, fetchMock as never);
    expect(result).toEqual({ sku: '1_month', orderId: 'order-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a token whose sku does not match the request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, sku: '1_year' }), { status: 200 })
    );
    const result = await verifyStorePurchase(baseEnv, input, fetchMock as never);
    expect(result).toBeNull();
  });

  it('refuses plain http endpoints', async () => {
    const env = { ...baseEnv, BAZAAR_VERIFY_URL: 'http://verify.example.com/bazaar' } as Env;
    const fetchMock = vi.fn();
    const result = await verifyStorePurchase(env, input, fetchMock as never);
    expect(result).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
