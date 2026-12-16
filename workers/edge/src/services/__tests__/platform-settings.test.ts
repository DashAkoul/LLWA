import { describe, expect, it } from 'vitest';
import type { Env } from '../../types';
import type { ContentRepository } from '../repository';
import {
  adminAuthMethods,
  adminStoreSettings,
  getAuthMethods,
  publicAuthMethods,
  setAuthMethod,
  isStoreProviderReady,
  publicPaymentMethods,
  setStoreProvider,
} from '../platform-settings';

/**
 * یک مخزن ساختگی که `app_settings` را در حافظه نگه می‌دارد.
 * فقط دو متدی که این سرویس استفاده می‌کند پیاده شده‌اند.
 */
function fakeRepo(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial };
  const repo = {
    getSetting: async <T>(key: string): Promise<T | null> =>
      (key in store ? (store[key] as T) : null),
    saveSetting: async (key: string, value: unknown): Promise<void> => {
      store[key] = value;
    },
  } as unknown as ContentRepository;
  return { repo, store };
}

const demoEnv = { DEMO_MODE: 'true' } as Env;
const prodEnv = { DEMO_MODE: 'false' } as Env;

describe('publicAuthMethods', () => {
  it('falls back to env on a fresh install instead of returning zero methods', async () => {
    const { repo } = fakeRepo();
    const result = await publicAuthMethods(demoEnv, repo);
    // ⚠️ رگرسیون: قبلاً این‌جا `[]` برمی‌گشت و اپ بدون هیچ دکمهٔ ورود باز می‌شد.
    // ایمیل از مهاجرت 0026 پیش‌فرض روشن است، پس کنار دمو می‌آید.
    expect(result.methods.map((m) => m.key)).toEqual(['email', 'demo']);
    expect(result.demoMode).toBe(true);
  });

  it('returns email by default when demo mode is off and no provider is configured', async () => {
    const { repo } = fakeRepo();
    const result = await publicAuthMethods(prodEnv, repo);
    // ایمیل به سرویس بیرونی وابسته نیست، پس روی نصب تازه پیش‌فرض روشن است
    expect(result.methods.map((m) => m.key)).toEqual(['email']);
    expect(result.demoMode).toBe(false);
  });

  it('exposes google only when client ids exist', async () => {
    const { repo } = fakeRepo();
    const env = { DEMO_MODE: 'false', GOOGLE_CLIENT_IDS: 'abc.apps.googleusercontent.com' } as Env;
    const result = await publicAuthMethods(env, repo);
    expect(result.methods.map((m) => m.key)).toEqual(['google', 'email']);
    const google = result.methods.find((m) => m.key === 'google')!;
    // اپ موبایل webClientId را از همین پاسخ می‌گیرد
    expect(google.settings?.webClientId).toBe('abc.apps.googleusercontent.com');
  });

  it('exposes google when the admin saved a webClientId in the panel', async () => {
    const { repo } = fakeRepo({
      auth_methods: {
        google: {
          enabled: true,
          settings: { webClientId: 'panel.apps.googleusercontent.com' },
        },
      },
    });
    const result = await publicAuthMethods(prodEnv, repo);
    const google = result.methods.find((m) => m.key === 'google');
    expect(google).toBeTruthy();
    expect(google!.settings?.webClientId).toBe('panel.apps.googleusercontent.com');
  });

  it('respects an explicit disable stored in the database', async () => {
    const { repo } = fakeRepo({
      auth_methods: { demo: { enabled: false, settings: {} }, email: { enabled: false, settings: {} } },
    });
    const result = await publicAuthMethods(demoEnv, repo);
    expect(result.methods).toEqual([]);
  });

  it('hides methods whose backend is not implemented', async () => {
    const { repo } = fakeRepo({
      auth_methods: { apple: { enabled: true, settings: {} } },
    });
    const result = await publicAuthMethods(demoEnv, repo);
    expect(result.methods.map((m) => m.key)).not.toContain('apple');
  });

  it('exposes email with an implemented backend when enabled', async () => {
    const { repo } = fakeRepo();
    const result = await publicAuthMethods(prodEnv, repo);
    expect(result.methods.map((m) => m.key)).toContain('email');
  });
});

describe('setAuthMethod', () => {
  it('persists a toggle without dropping the other methods', async () => {
    const { repo, store } = fakeRepo();
    await setAuthMethod(demoEnv, repo, 'google', true, { note: 'android' });

    const saved = store.auth_methods as Record<string, { enabled: boolean; settings: object }>;
    expect(saved.google).toEqual({ enabled: true, settings: { note: 'android' } });
    // روش‌های دیگر باید حفظ شوند، نه پاک
    expect(saved.demo).toBeTruthy();
  });

  it('round-trips through getAuthMethods', async () => {
    const { repo } = fakeRepo();
    await setAuthMethod(demoEnv, repo, 'demo', false, {});
    const current = await getAuthMethods(repo, demoEnv);
    expect(current.demo.enabled).toBe(false);
  });
});

describe('adminAuthMethods', () => {
  it('flags methods that are enabled but invisible in the app', async () => {
    const { repo } = fakeRepo({ auth_methods: { apple: { enabled: true, settings: {} } } });
    const rows = await adminAuthMethods(prodEnv, repo);
    const apple = rows.find((r) => r.key === 'apple')!;
    expect(apple.enabled).toBe(true);
    expect(apple.available).toBe(false);
    expect(apple.activeInApp).toBe(false);
  });

  it('never leaks a secret field', async () => {
    const { repo } = fakeRepo();
    const rows = await adminAuthMethods(demoEnv, repo);
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain('apiToken');
  });
});

describe('store providers', () => {
  it('is not ready until the required fields are filled', () => {
    expect(
      isStoreProviderReady('bazaar', {
        enabled: true,
        packageName: 'ir.infolange.app',
        verifyUrl: '',
        apiTokenEnc: '',
        merchantId: '',
        note: '',
      })
    ).toBe(false);
  });

  it('manual receipt needs no credentials', () => {
    expect(
      isStoreProviderReady('manualReceipt', {
        enabled: true,
        packageName: '',
        verifyUrl: '',
        apiTokenEnc: '',
        merchantId: '',
        note: 'card 1234',
      })
    ).toBe(true);
  });

  it('keeps every payment method off by default', async () => {
    const { repo } = fakeRepo();
    const methods = await publicPaymentMethods({} as Env, repo);
    expect(methods).toEqual({
      bazaar: false,
      myket: false,
      zarinpal: false,
      adminReceipt: false,
      telegramStars: false,
    });
  });

  it('stores a token encrypted, never in plaintext', async () => {
    const { repo, store } = fakeRepo();
    const env = { PROVIDER_ENCRYPTION_KEY: 'a'.repeat(64) } as Env;
    await setStoreProvider(env, repo, 'bazaar', {
      enabled: true,
      verifyUrl: 'https://verify.example.com',
      apiToken: 'super-secret-token',
    });

    const saved = (store.store_providers as Record<string, { apiTokenEnc: string }>).bazaar!;
    expect(saved.apiTokenEnc).toBeTruthy();
    expect(saved.apiTokenEnc).not.toContain('super-secret-token');
    expect(saved.apiTokenEnc.startsWith('v1.')).toBe(true);
  });

  it('refuses to store a token without an encryption key', async () => {
    const { repo } = fakeRepo();
    await expect(
      setStoreProvider({} as Env, repo, 'bazaar', { apiToken: 'x' })
    ).rejects.toThrow(/PROVIDER_ENCRYPTION_KEY/);
  });

  it('clears a stored token on request', async () => {
    const { repo, store } = fakeRepo();
    const env = { PROVIDER_ENCRYPTION_KEY: 'a'.repeat(64) } as Env;
    await setStoreProvider(env, repo, 'bazaar', { apiToken: 'tok' });
    await setStoreProvider(env, repo, 'bazaar', { clearToken: true });
    const saved = (store.store_providers as Record<string, { apiTokenEnc: string }>).bazaar!;
    expect(saved.apiTokenEnc).toBe('');
  });

  it('does not expose the token as a generic field (the panel has a dedicated one)', async () => {
    const { repo } = fakeRepo();
    const rows = (await adminStoreSettings({} as Env, repo)) as unknown as {
      key: string;
      fields: { key: string }[];
    }[];
    for (const row of rows) {
      const keys = row.fields.map((f) => f.key);
      expect(keys).not.toContain('apiToken');
      expect(keys).not.toContain('apiTokenEnc');
    }
    // بقیهٔ فیلدها باید بمانند
    const bazaar = rows.find((r) => r.key === 'bazaar')!;
    expect(bazaar.fields.map((f) => f.key)).toEqual(['packageName', 'verifyUrl', 'note']);
  });
});
