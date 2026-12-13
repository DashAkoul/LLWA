import { describe, it, expect } from 'vitest';
import { resolveProviderChain, type AiProviderRow } from '../ai-engine';
import type { Env } from '../../types';

/**
 * Regression tests for the env-Gemini fallback inside `resolveProviderChain`.
 *
 * ⚠️ زمینه (باگ واقعی روی محیط زنده):
 *   • fallback از `GEMINI_API_KEY` فقط داخل `runCycleGeneration` تزریق
 *     می‌شد. پس آزمون تعیین سطح (`calibration-test`)، مرور و نقش‌آفرینی
 *     هیچ provider سالمی نداشتند و با «calibration generation failed»
 *     می‌مردند، هرچند کلید env سالم بود.
 *   • مدل fallback روی `gemini-3.5-flash` هاردکد شده بود — مدلی که گوگل
 *     مرتب روی آن ۵۰۳ «high demand» می‌دهد. پیش‌فرض پروژه
 *     `gemini-3.8-flash` است.
 *   • dedupe بر اساس `vendor:model` باعث می‌شد `gemini-3.8-flash` حذف شود
 *     (چون migration 0004 همان مدل را seed می‌کند) و بهترین مدل هرگز
 *     امتحان نشود.
 *
 * این تست‌ها هر سه رجعت را قفل می‌کنند.
 */

function envWith(key: string | undefined): Env {
  return { GEMINI_API_KEY: key } as unknown as Env;
}

function row(overrides: Partial<AiProviderRow>): AiProviderRow {
  return {
    id: 'p1',
    label: 'DeepSeek',
    protocol: 'openai',
    vendor: 'deepseek',
    model: 'deepseek-ai/DeepSeek-V4-Flash-0731',
    base_url: 'https://example.invalid/v1',
    api_key_encrypted: '',
    key_hint: 'sk-…',
    priority: 1,
    is_active: true,
    kind: 'TEXT',
    temperature: null,
    max_output_tokens: null,
    supports_json_schema: true,
    note: null,
    health_status: 'OK',
    last_error: null,
    consecutive_failures: 0,
    total_successes: 0,
    total_failures: 0,
    last_success_at: null,
    last_failure_at: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  } as AiProviderRow;
}

describe('resolveProviderChain — env Gemini fallback', () => {
  it('injects the env provider first even when panel rows exist', async () => {
    const chain = await resolveProviderChain([row({})], envWith('test-key'), 'TEXT');
    expect(chain.length).toBeGreaterThan(1);
    expect(chain[0]!.id).toBe('env-gemini');
    expect(chain[0]!.apiKey).toBe('test-key');
  });

  it('uses the project default model, not the overloaded 3.5', async () => {
    const chain = await resolveProviderChain([], envWith('test-key'), 'TEXT');
    expect(chain[0]!.model).toBe('gemini-3.8-flash');
  });

  it('offers several Gemini models so one 404/429 does not kill the chain', async () => {
    const chain = await resolveProviderChain([], envWith('test-key'), 'TEXT');
    const gemini = chain.filter((p) => p.vendor === 'gemini');
    expect(gemini.length).toBeGreaterThanOrEqual(2);
    // شناسه‌ها باید یکتا باشند وگرنه در attempts قابل تفکیک نیستند
    expect(new Set(chain.map((p) => p.id)).size).toBe(chain.length);
    expect(new Set(gemini.map((p) => p.model)).size).toBe(gemini.length);
  });

  it('never offers a model Google has retired', async () => {
    const chain = await resolveProviderChain([], envWith('test-key'), 'TEXT');
    // گوگل برای `gemini-2.5-flash` پاسخ ۴۰۴ «no longer available to new
    // users» می‌دهد؛ چنین مدلی نباید در زنجیره بماند.
    expect(chain.some((p) => p.model === 'gemini-2.5-flash')).toBe(false);
  });

  it('keeps the env provider even when a panel row shares the same model', async () => {
    /**
     * ⚠️ رگرسیون واقعی: dedupe بر اساس `vendor:model` باعث می‌شد
     * `gemini-3.8-flash` از زنجیره حذف شود (چون migration 0004 همان مدل
     * را seed می‌کند) و ردیف پنل با اولویت ۵ بیرون از `maxProviders`
     * بماند — یعنی بهترین مدل هیچ‌وقت امتحان نمی‌شد.
     */
    const chain = await resolveProviderChain(
      [row({ vendor: 'gemini', protocol: 'gemini', model: 'gemini-3.8-flash', base_url: null })],
      envWith('test-key'),
      'TEXT'
    );
    expect(chain[0]!.id).toBe('env-gemini');
    expect(chain[0]!.model).toBe('gemini-3.8-flash');
  });

  it('never injects the env provider into non-TEXT paths', async () => {
    const chain = await resolveProviderChain([], envWith('test-key'), 'TTS');
    expect(chain.some((p) => p.id === 'env-gemini')).toBe(false);
  });

  it('does nothing when the env key is missing', async () => {
    const chain = await resolveProviderChain([row({})], envWith(undefined), 'TEXT');
    expect(chain.some((p) => p.vendor === 'gemini')).toBe(false);
  });
});
