/**
 * Admin API client.
 *
 * همان دروازهٔ Edge که اپ موبایل استفاده می‌کند، فقط با توکن ادمین.
 * ⚠️ قرارداد پاسخ: `{ ok, data }` برای موفق و `{ ok:false, error }` برای خطا.
 */

const DEFAULT_API_BASE = 'https://api.infolange.ir';
const DEFAULT_GATE_PATH = '/llwa74/9xkr2mqv/v1/gate';

/**
 * ⚠️ نگهبان مسیر دروازه.
 *
 * در Git Bash (MSYS) اگر `VITE_GATE_PATH=/llwa74/...` را inline به بیلد بدهید،
 * پوسته مقدار را به مسیر ویندوزی بازنویسی می‌کند:
 *   `/llwa74/...` → `C:/Program Files/.../PortableGit/llwa74/...`
 * نتیجه: باندل به `https://api.infolange.ir/Program%20Files/.../gate` می‌زند و
 * **هر** درخواست پنل شکست می‌خورد — با پیام مبهم «Failed to fetch».
 *
 * به‌جای اعتماد به محیط، مقدار فقط اگر شکل یک مسیر URL ساده را داشت پذیرفته
 * می‌شود؛ وگرنه پیش‌فرض درست برمی‌گردد. (فاصله، `:`، `\` و `..` رد می‌شوند.)
 */
function safeGatePath(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_GATE_PATH;
  const value = raw.trim();
  if (!value.startsWith('/')) return DEFAULT_GATE_PATH;
  if (!/^\/[A-Za-z0-9._~\-/]*$/.test(value)) return DEFAULT_GATE_PATH;
  if (value.includes('..')) return DEFAULT_GATE_PATH;
  return value;
}

function safeApiBase(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_API_BASE;
  const value = raw.trim();
  return /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(value) ? value : DEFAULT_API_BASE;
}

const API_BASE = safeApiBase(import.meta.env.VITE_API_BASE);
const GATE_PATH = safeGatePath(import.meta.env.VITE_GATE_PATH);

const TOKEN_KEY = 'llwa.admin.token';

export function getToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* حالت خصوصی مرورگر */
  }
}

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isAuthError(): boolean {
    return this.code === 'UNAUTHORIZED' || this.code === 'TOKEN_EXPIRED';
  }
}

interface CallOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  anonymous?: boolean;
  query?: Record<string, string>;
}

function buildUrl(action: string, query?: Record<string, string>): string {
  const url = new URL(`${API_BASE}${GATE_PATH}`);
  url.searchParams.set('action', action);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.toString();
}

export async function callApi<T>(action: string, options: CallOptions = {}): Promise<T> {
  const { method = 'GET', body, anonymous, query } = options;

  const headers: Record<string, string> = {
    accept: 'application/json',
    'content-type': 'application/json',
  };

  if (!anonymous) {
    const token = getToken();
    if (token) headers.authorization = `Bearer ${token}`;
  }

  const res = await fetch(buildUrl(action, query), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError('BAD_RESPONSE', `پاسخ سرور قابل خواندن نبود (HTTP ${res.status})`, res.status);
  }

  const env = payload as
    | { ok?: boolean; data?: T; error?: { code?: string; message?: string } }
    | null;

  if (!res.ok || !env || env.ok === false) {
    throw new ApiError(
      env?.error?.code ?? 'INTERNAL_ERROR',
      env?.error?.message ?? `HTTP ${res.status}`,
      res.status
    );
  }

  return (env.data ?? (env as unknown as T)) as T;
}

export const adminApi = {
  /** ورود با رمز پنل (MVP). توکن ذخیره نمی‌شود؛ فراخواننده خودش setToken می‌زند. */
  login: (password: string) =>
    callApi<{ token: string; user: { id: string; email?: string | null; firstName?: string | null } }>(
      'auth-admin',
      { method: 'POST', body: { password }, anonymous: true }
    ),

  me: () => callApi<{ user: Record<string, unknown> }>('me'),

  stats: () => callApi<Record<string, unknown>>('admin-stats'),

  users: (params: { limit?: number; offset?: number; q?: string; provider?: string } = {}) => {
    const q: Record<string, string> = {};
    if (params.limit) q.limit = String(params.limit);
    if (params.offset) q.offset = String(params.offset);
    if (params.q) q.q = params.q;
    if (params.provider) q.provider = params.provider;
    return callApi<{ users: Record<string, unknown>[]; total?: number }>('admin-users', { query: q });
  },

  userDetail: (userId: string) =>
    callApi<Record<string, unknown>>('admin-user-detail', { query: { userId } }),

  gift: (body: { userId: string; planType: string; note?: string }) =>
    callApi<unknown>('admin-gift', { method: 'POST', body }),

  revoke: (body: { userId: string }) =>
    callApi<unknown>('admin-revoke', { method: 'POST', body }),

  // ── پلن‌ها و قیمت‌گذاری ────────────────────────────────────────────
  plans: () => callApi<{ plans: Record<string, unknown>[] }>('admin-plans'),
  planCreate: (body: unknown) => callApi<unknown>('admin-plan-create', { method: 'POST', body }),
  planUpdate: (body: unknown) => callApi<unknown>('admin-plan-update', { method: 'POST', body }),
  planDelete: (id: string) => callApi<unknown>('admin-plan-delete', { method: 'POST', body: { id } }),

  // ── ارائه‌دهندگان AI ─────────────────────────────────────────────
  aiProviders: () => callApi<unknown>('admin-ai-providers'),
  aiProviderCreate: (body: unknown) => callApi<unknown>('admin-ai-provider-create', { method: 'POST', body }),
  aiProviderUpdate: (id: string, body: unknown) =>
    // ⚠️ `id` باید query param باشد — سرور آن را از url.searchParams می‌خواند
    callApi<unknown>('admin-ai-provider-update', { method: 'POST', body, query: { id } }),
  // ⚠️ هر سه اکشن `id` را از **query** می‌خوانند (`url.searchParams`)، نه بدنه.
  // فرستادنش در body خطای «id is required» می‌داد و دکمه‌های تست/حذف کار نمی‌کردند.
  aiProviderDelete: (id: string) =>
    callApi<unknown>('admin-ai-provider-delete', { method: 'POST', query: { id } }),
  aiProviderTest: (id: string) =>
    callApi<unknown>('admin-ai-provider-test', { method: 'POST', query: { id } }),
  /**
   * تست کلید و دریافت فهرست مدل‌ها.
   * • `id`  → با کلید ذخیره‌شدهٔ همان provider
   * • draft → با کلید/آدرس/پروتکلِ فرم، قبل از ذخیره
   */
  aiProviderModels: (input: {
    id?: string;
    protocol?: string;
    vendor?: string;
    baseUrl?: string | null;
    apiKey?: string;
  }) =>
    input.id
      ? callApi<ProviderModelsResult>('admin-ai-provider-models', {
          method: 'POST',
          query: { id: input.id },
        })
      : callApi<ProviderModelsResult>('admin-ai-provider-models', {
          method: 'POST',
          body: input,
        }),
  /** ترتیب زنجیرهٔ failover — شناسه‌ها از اول تا آخر */
  aiProviderReorder: (order: string[]) =>
    callApi<unknown>('admin-ai-provider-reorder', { method: 'POST', body: { order } }),

  // ── پرامپت‌ها (نسخه‌دار) ──────────────────────────────────────────
  prompts: () => callApi<{ prompts: PromptRow[] }>('admin-prompts'),
  promptSave: (body: { taskKey: string; body: string; notes?: string; activate?: boolean }) =>
    callApi<{ prompt: PromptRow }>('admin-prompt-save', { method: 'POST', body }),
  promptActivate: (body: { id: string }) =>
    callApi<{ ok: boolean }>('admin-prompt-activate', { method: 'POST', body }),

  // ── کتابخانهٔ محتوا (فاز ۱) ──────────────────────────────────────
  contentImport: (limit = 100) =>
    callApi<{ imported: { items: number; variants: number } }>('content-import', {
      method: 'POST',
      body: { limit },
    }),
  contentItems: (limit = 100, offset = 0) =>
    callApi<{ items: ContentItemRow[]; publishedVariants: number }>('content-items', {
      query: { limit: String(limit), offset: String(offset) },
    }),
  contentVariants: (status?: string) =>
    callApi<{ variants: ContentVariantRow[] }>('content-variants', {
      query: status ? { status } : {},
    }),
  contentReview: (body: { variantId: string; decision: 'approved' | 'blocked'; note?: string }) =>
    callApi<{ ok: boolean; from: string; to: string }>('content-review', { method: 'POST', body }),

  // ── فلگ‌های قابلیت ───────────────────────────────────────────────
  flags: () => callApi<{ flags: FlagRow[] }>('admin-flags'),
  flagSet: (body: { key: string; enabled: boolean; description?: string }) =>
    callApi<{ flag: FlagRow }>('admin-flag-set', { method: 'POST', body }),

  // ── تنظیمات پلتفرم: روش‌های ورود ─────────────────────────────────
  authMethods: () => callApi<{ methods: AuthMethodRow[] }>('admin-auth-methods'),
  authMethodSet: (body: {
    method: string;
    enabled: boolean;
    settings?: Record<string, string>;
  }) => callApi<{ ok: boolean }>('admin-auth-method-set', { method: 'POST', body }),

  // ── تنظیمات پلتفرم: درگاه‌های پرداخت ─────────────────────────────
  storeSettings: () => callApi<{ providers: StoreProviderRow[] }>('admin-store-settings'),
  storeSettingSet: (body: {
    provider: string;
    enabled?: boolean;
    packageName?: string;
    verifyUrl?: string;
    merchantId?: string;
    note?: string;
    /** فقط نوشته می‌شود؛ در پاسخ‌ها برنمی‌گردد */
    apiToken?: string;
    clearToken?: boolean;
  }) => callApi<{ ok: boolean }>('admin-store-setting-set', { method: 'POST', body }),

  // ── پشتیبانی ─────────────────────────────────────────────────────
  supportList: () => callApi<{ tickets: Record<string, unknown>[] }>('admin-support-list'),
  supportThread: (ticketId: string) =>
    callApi<Record<string, unknown>>('admin-support-thread', { query: { ticketId } }),
  supportReply: (ticketId: string, body: string) =>
    callApi<unknown>('admin-support-reply', { method: 'POST', body: { ticketId, body } }),

  // ── پیام همگانی ──────────────────────────────────────────────────
  messageSend: (body: { title: string; body: string; userId?: string; broadcast?: boolean }) =>
    callApi<unknown>('admin-message-send', { method: 'POST', body }),
  messagesList: () => callApi<{ messages: Record<string, unknown>[] }>('admin-messages-list'),
};

export interface PromptRow {
  id: string;
  task_key: string;
  version: number;
  body: string;
  is_active: boolean;
  notes: string | null;
  created_at: string;
}

export interface ContentItemRow {
  id: string;
  stable_code: string;
  type: string;
  language: string;
  cefr: string | null;
  frequency_rank: number | null;
  tags: string[];
  created_at: string;
}

export interface ContentVariantRow {
  id: string;
  item_id: string;
  version: number;
  status: string;
  payload: Record<string, unknown>;
  fingerprint: string;
  reviewed_at: string | null;
  created_at: string;
}

/** پاسخ «تست کلید و دریافت مدل‌ها» — خطا داخل پاسخ موفق می‌آید. */
export interface ProviderModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

// ── تنظیمات پلتفرم: روش‌های ورود ────────────────────────────────────
export interface AuthMethodField {
  key: string;
  label: string;
  placeholder?: string;
  hint?: string;
}

export interface AuthMethodRow {
  key: string;
  label: string;
  description: string;
  /** بک‌اند پیاده شده؟ */
  implemented: boolean;
  /** زیرساخت آماده است؟ (کلید/سرویس) */
  available: boolean;
  enabled: boolean;
  settings: Record<string, string>;
  fields: AuthMethodField[];
  /** روشن است و در اپ هم دیده می‌شود */
  activeInApp: boolean;
}

// ── تنظیمات پلتفرم: درگاه‌های پرداخت ────────────────────────────────
export interface StoreProviderRow {
  key: string;
  label: string;
  description: string;
  implemented: boolean;
  enabled: boolean;
  ready: boolean;
  packageName: string;
  verifyUrl: string;
  merchantId: string;
  note: string;
  /** توکن ذخیره شده — خود توکن هرگز نمی‌آید */
  hasToken: boolean;
  fields: AuthMethodField[];
}

export interface FlagRow {
  key: string;
  enabled: boolean;
  description: string | null;
  updated_at: string;
}
