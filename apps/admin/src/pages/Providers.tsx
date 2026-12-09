import React, { useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from '../api';
import { PageHead, useAsync } from '../App';

/**
 * ارائه‌دهندگان AI — مدیریت چند کلید و ترتیب تلاش، **به تفکیک دسته**.
 *
 * چرا دسته‌ها جدا شده‌اند؟
 * ────────────────────────
 * زنجیرهٔ failover در موتور با `(kind, priority)` خوانده می‌شود
 * (مهاجرت `0011`). اگر مدل‌های متنی و صوتی در یک لیست قاطی شوند، موتور
 * ممکن است برای تولید درس یک مدل TTS را امتحان کند و شکست بخورد. پس پنل هم
 * سه **تب** مستقل دارد و جابه‌جایی (↑↓) فقط داخل همان دسته اثر می‌کند.
 *
 * ⚠️ کلید API هرگز به کلاینت برنمی‌گردد (رمزنگاری‌شده در دیتابیس)؛
 * فیلد کلید در ویرایش خالی است و فقط اگر پر شود جایگزین می‌شود.
 */

type Kind = 'TEXT' | 'TTS' | 'STT';
type Protocol = 'gemini' | 'openai_compatible' | 'anthropic';

interface Provider {
  id: string;
  label: string;
  protocol: string;
  kind?: Kind;
  vendor: string;
  model: string;
  baseUrl?: string | null;
  keyHint?: string;
  fromEnv?: boolean;
  priority: number;
  isActive: boolean;
  supportsJsonSchema?: boolean;
  usable?: boolean;
  healthStatus?: string;
  lastError?: string | null;
  lastOkAt?: string | null;
}

const KIND_TABS: { key: Kind; title: string; hint: string; empty: string }[] = [
  {
    key: 'TEXT',
    title: 'مدل‌های متنی',
    hint: 'تولید درس، ارزیابی پاسخ، مکالمهٔ نقش‌محور',
    empty: 'هنوز مدل متنی ثبت نشده — تولید محتوا کار نمی‌کند.',
  },
  {
    key: 'TTS',
    title: 'متن به گفتار (TTS)',
    hint: 'ساخت فایل صوتی از متن درس',
    empty: 'مدلی ثبت نشده — اگر TTS_PROVIDER روی سرویس آنلاین است، لازم نیست.',
  },
  {
    key: 'STT',
    title: 'گفتار به متن (STT)',
    hint: 'تبدیل صدای زبان‌آموز به متن برای ارزیابی تلفظ',
    empty: 'مدلی ثبت نشده — ارزیابی گفتار غیرفعال می‌ماند.',
  },
];

/**
 * سرویس‌های آماده.
 *
 * `vendor` فقط یک برچسب نیست: پیش‌فرض `protocol` و `Base URL` را تعیین می‌کند،
 * و برای `openai_compatible` بدون `Base URL`، اسکیمای سرور تنها `deepseek` را
 * می‌پذیرد. به‌جای تایپ دستی نام سرویس، از همین فهرست انتخاب می‌شود.
 */
const VENDOR_PRESETS: { key: string; label: string; protocol: Protocol; baseUrl: string }[] = [
  { key: 'gemini', label: 'Google Gemini', protocol: 'gemini', baseUrl: '' },
  { key: 'openai', label: 'OpenAI', protocol: 'openai_compatible', baseUrl: 'https://api.openai.com/v1' },
  { key: 'anthropic', label: 'Anthropic (Claude)', protocol: 'anthropic', baseUrl: '' },
  { key: 'deepseek', label: 'DeepSeek', protocol: 'openai_compatible', baseUrl: 'https://api.deepseek.com' },
  { key: 'groq', label: 'Groq', protocol: 'openai_compatible', baseUrl: 'https://api.groq.com/openai/v1' },
  { key: 'openrouter', label: 'OpenRouter', protocol: 'openai_compatible', baseUrl: 'https://openrouter.ai/api/v1' },
  { key: 'together', label: 'Together AI', protocol: 'openai_compatible', baseUrl: 'https://api.together.xyz/v1' },
  { key: 'custom', label: 'سرویس دیگر (آدرس دستی)', protocol: 'openai_compatible', baseUrl: '' },
];

const kindOf = (p: Provider): Kind => p.kind ?? 'TEXT';

export default function Providers() {
  const { data, loading, error, reload } = useAsync(() => adminApi.aiProviders());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Kind>('TEXT');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ label: string; model: string; apiKey: string; kind: Kind }>({
    label: '',
    model: '',
    apiKey: '',
    kind: 'TEXT',
  });

  // ── فرم افزودن ────────────────────────────────────────────────────
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<Kind>('TEXT');
  const [vendor, setVendor] = useState('gemini');
  const [protocol, setProtocol] = useState<Protocol>('gemini');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');

  // ── تست کلید + مدل‌ها ─────────────────────────────────────────────
  const [models, setModels] = useState<string[]>([]);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsLoaded, setModelsLoaded] = useState(false);

  // ── بازخورد داخل فرم (پیام بالای صفحه دیده نمی‌شد) ────────────────
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const formMsgRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (formMsg) formMsgRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [formMsg]);

  const raw = data as { providers?: Provider[] } | null;
  const providers = useMemo(
    () => [...(raw?.providers ?? [])].sort((a, b) => a.priority - b.priority),
    [raw]
  );

  const grouped = useMemo(() => {
    const map: Record<Kind, Provider[]> = { TEXT: [], TTS: [], STT: [] };
    for (const p of providers) map[kindOf(p)].push(p);
    return map;
  }, [providers]);

  const run = async (id: string, fn: () => Promise<unknown>, okMessage?: string) => {
    setBusy(id);
    setNotice(null);
    try {
      await fn();
      if (okMessage) setNotice(okMessage);
      reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'خطا');
    } finally {
      setBusy(null);
    }
  };

  /**
   * جابه‌جایی داخل یک دسته.
   *
   * سرور یک آرایهٔ کامل از شناسه‌ها می‌گیرد و priority را به ترتیب می‌چیند.
   * پس ترتیب جدید دسته را در **جایگاه‌های فعلی همان دسته** در لیست کلی
   * می‌گذاریم تا ترتیب دسته‌های دیگر به‌هم نریزد.
   */
  const move = (kindKey: Kind, index: number, delta: number) => {
    const group = grouped[kindKey];
    const target = index + delta;
    if (target < 0 || target >= group.length) return;

    const nextGroup = [...group];
    const [item] = nextGroup.splice(index, 1);
    if (!item) return;
    nextGroup.splice(target, 0, item);

    let cursor = 0;
    const globalOrder = providers.map((p) =>
      kindOf(p) === kindKey ? nextGroup[cursor++]!.id : p.id
    );
    void run('reorder', () => adminApi.aiProviderReorder(globalOrder), 'ترتیب ذخیره شد.');
  };

  const applyVendor = (key: string) => {
    setVendor(key);
    const preset = VENDOR_PRESETS.find((v) => v.key === key);
    if (!preset) return;
    setProtocol(preset.protocol);
    setBaseUrl(preset.baseUrl);
    // با تغییر سرویس، فهرست مدل‌های قبلی بی‌اعتبار است
    setModels([]);
    setModelsError(null);
    setModelsLoaded(false);
  };

  /** تست کلید و گرفتن فهرست مدل‌ها — با مقادیر فعلی فرم */
  const fetchModels = async () => {
    setModelsBusy(true);
    setModelsError(null);
    setModels([]);
    setModelsLoaded(false);
    setFormMsg(null);
    try {
      const res = await adminApi.aiProviderModels({
        protocol,
        vendor: vendor || 'custom',
        baseUrl: baseUrl.trim() || null,
        apiKey: apiKey.trim(),
      });
      if (!res.ok || res.models.length === 0) {
        setModelsError(res.error ?? 'مدلی برنگشت. کلید یا Base URL را بررسی کنید.');
        setModelsLoaded(true);
        return;
      }
      // مرتب‌سازی بر اساس تناسب با دسته: مدل مرتبط اول می‌آید ولی هیچ مدلی
      // حذف نمی‌شود (ممکن است نام غیرمنتظره باشد).
      const rank = (name: string): number => {
        const tts = /tts|speech|audio/i.test(name);
        const stt = /whisper|transcri|stt|speech-to-text/i.test(name);
        const off = /image|vision|embedding|computer-use|deep-research|veo|imagen/i.test(name);
        if (kind === 'TTS') return tts ? 0 : off ? 2 : 1;
        if (kind === 'STT') return stt ? 0 : tts || off ? 2 : 1;
        return tts || off ? 2 : 1;
      };
      const sorted = [...res.models].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
      setModels(sorted);
      setModelsLoaded(true);
      if (!sorted.includes(model)) setModel(sorted[0] ?? '');
    } catch (err) {
      setModelsError(err instanceof Error ? err.message : 'خطا در دریافت مدل‌ها');
      setModelsLoaded(true);
    } finally {
      setModelsBusy(false);
    }
  };

  const resetForm = () => {
    setLabel('');
    setModel('');
    setApiKey('');
    setModels([]);
    setModelsError(null);
    setModelsLoaded(false);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('create');
    setNotice(null);
    setFormMsg(null);
    try {
      await adminApi.aiProviderCreate({
        label,
        kind,
        protocol,
        vendor,
        model,
        apiKey,
        baseUrl: baseUrl || undefined,
      });
      const where = KIND_TABS.find((t) => t.key === kind)?.title ?? kind;
      setFormMsg({
        type: 'ok',
        text: `«${label}» اضافه شد و در انتهای زنجیرهٔ «${where}» قرار گرفت.`,
      });
      resetForm();
      setTab(kind);
      reload();
    } catch (err) {
      setFormMsg({ type: 'err', text: err instanceof Error ? err.message : 'ذخیره نشد.' });
    } finally {
      setBusy(null);
    }
  };

  const saveEdit = async (id: string) => {
    const patch: Record<string, unknown> = {};
    if (draft.label.trim()) patch.label = draft.label.trim();
    if (draft.model.trim()) patch.model = draft.model.trim();
    if (draft.apiKey.trim()) patch.apiKey = draft.apiKey.trim();
    if (draft.kind) patch.kind = draft.kind;
    if (Object.keys(patch).length === 0) {
      setEditing(null);
      return;
    }
    await run(id, () => adminApi.aiProviderUpdate(id, patch), 'ذخیره شد.');
    setEditing(null);
  };

  const activeTab = KIND_TABS.find((t) => t.key === tab) ?? KIND_TABS[0]!;
  const rows = grouped[tab];
  const requiresBaseUrl = protocol === 'openai_compatible' && vendor === 'custom';

  const renderRow = (p: Provider, index: number, group: Provider[]) => (
    <tr key={p.id}>
      <td>
        <div className="row">
          <span className="mono">{index + 1}</span>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => move(kindOf(p), index, -1)}
            disabled={index === 0 || busy === 'reorder'}
            title="بالا"
          >
            ↑
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => move(kindOf(p), index, 1)}
            disabled={index === group.length - 1 || busy === 'reorder'}
            title="پایین"
          >
            ↓
          </button>
        </div>
      </td>
      <td>
        {editing === p.id ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input
              type="text"
              value={draft.label}
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              placeholder="برچسب"
              style={{ padding: '5px 8px' }}
            />
            <input
              type="text"
              value={draft.model}
              onChange={(e) => setDraft({ ...draft, model: e.target.value })}
              placeholder="مدل"
              className="mono"
              style={{ padding: '5px 8px' }}
            />
            <select
              value={draft.kind}
              onChange={(e) => setDraft({ ...draft, kind: e.target.value as Kind })}
              style={{ padding: '5px 8px' }}
            >
              <option value="TEXT">مدل متنی</option>
              <option value="TTS">متن به گفتار</option>
              <option value="STT">گفتار به متن</option>
            </select>
            <input
              type="password"
              value={draft.apiKey}
              onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
              placeholder="کلید جدید (خالی = بدون تغییر)"
              style={{ padding: '5px 8px' }}
              autoComplete="off"
            />
            <div className="row">
              <button className="btn btn-sm btn-primary" onClick={() => saveEdit(p.id)}>
                ذخیره
              </button>
              <button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>
                انصراف
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div style={{ fontWeight: 600 }}>{p.label}</div>
            <div className="hint mono">
              {p.vendor} · {p.model}
            </div>
          </div>
        )}
      </td>
      <td>
        <span className={p.isActive ? 'badge badge-ok' : 'badge'}>
          {p.isActive ? 'فعال' : 'غیرفعال'}
        </span>
        {p.lastError ? (
          <div className="hint" style={{ color: 'var(--danger)', marginTop: 4 }}>
            {p.lastError.slice(0, 60)}
          </div>
        ) : null}
      </td>
      <td>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button
            className="btn btn-sm btn-ghost"
            disabled={busy === p.id}
            onClick={() => {
              setEditing(p.id);
              setDraft({ label: p.label, model: p.model, apiKey: '', kind: kindOf(p) });
            }}
          >
            ویرایش
          </button>
          <button
            className="btn btn-sm btn-ghost"
            disabled={busy === p.id}
            onClick={() =>
              run(
                p.id,
                () => adminApi.aiProviderUpdate(p.id, { isActive: !p.isActive }),
                p.isActive ? 'غیرفعال شد.' : 'فعال شد.'
              )
            }
          >
            {p.isActive ? 'خاموش' : 'روشن'}
          </button>
          <button
            className="btn btn-sm btn-ghost"
            disabled={busy === p.id}
            onClick={() =>
              run(p.id, async () => {
                const res = await adminApi.aiProviderTest(p.id);
                setNotice(`نتیجهٔ تست: ${JSON.stringify(res).slice(0, 240)}`);
              })
            }
          >
            تست
          </button>
          <button
            className="btn btn-sm btn-danger"
            disabled={busy === p.id}
            onClick={() => run(p.id, () => adminApi.aiProviderDelete(p.id), 'حذف شد.')}
          >
            حذف
          </button>
        </div>
      </td>
    </tr>
  );

  return (
    <>
      <PageHead title="ارائه‌دهندگان AI" sub="سه دستهٔ مستقل: متن، متن به گفتار، گفتار به متن">
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          به‌روزرسانی
        </button>
      </PageHead>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      {/* ── تب‌ها ─────────────────────────────────────────────────── */}
      <div role="tablist" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {KIND_TABS.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={active}
              className={active ? 'btn btn-primary' : 'btn btn-ghost'}
              onClick={() => setTab(t.key)}
            >
              {t.title}
              <span className="badge" style={{ marginInlineStart: 8 }}>
                {grouped[t.key].length}
              </span>
            </button>
          );
        })}
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 10,
            flexWrap: 'wrap',
            padding: '12px 16px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <strong>{activeTab.title}</strong>
          <span className="hint" style={{ margin: 0 }}>
            {activeTab.hint}
          </span>
        </div>

        {loading ? (
          <div className="empty">در حال بارگذاری…</div>
        ) : rows.length === 0 ? (
          <div className="empty">{activeTab.empty}</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>برچسب</th>
                <th>وضعیت</th>
                <th>عملیات</th>
              </tr>
            </thead>
            <tbody>{rows.map((p, i) => renderRow(p, i, rows))}</tbody>
          </table>
        )}
      </div>

      <div className="alert alert-info">
        ترتیب ردیف‌ها = ترتیب تلاش در همین دسته. اگر اولین مدل خطا بدهد، مدل بعدی امتحان
        می‌شود.
      </div>

      <form className="card" onSubmit={create}>
        <strong>افزودن کلید / ارائه‌دهنده</strong>
        <p className="hint" style={{ marginTop: 4 }}>
          سرویس را انتخاب کنید تا پروتکل و آدرس خودکار پر شوند؛ بعد کلید را بزنید تا فهرست
          مدل‌های همان کلید بیاید.
        </p>

        <div className="grid grid-2" style={{ marginTop: 12 }}>
          <div className="field">
            <label className="label">دسته</label>
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              <option value="TEXT">مدل متنی (تولید محتوا)</option>
              <option value="TTS">متن به گفتار (TTS)</option>
              <option value="STT">گفتار به متن (STT)</option>
            </select>
          </div>
          <div className="field">
            <label className="label">برچسب</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Gemini Flash"
              required
            />
          </div>
          <div className="field">
            <label className="label">سرویس (vendor)</label>
            <select value={vendor} onChange={(e) => applyVendor(e.target.value)}>
              {VENDOR_PRESETS.map((v) => (
                <option key={v.key} value={v.key}>
                  {v.label}
                </option>
              ))}
            </select>
            <span className="hint">
              فقط پیش‌فرض پروتکل و آدرس را تعیین می‌کند؛ در زنجیرهٔ تلاش نقشی ندارد.
            </span>
          </div>
          <div className="field">
            <label className="label">پروتکل</label>
            <select value={protocol} onChange={(e) => setProtocol(e.target.value as Protocol)}>
              <option value="gemini">gemini</option>
              <option value="openai_compatible">openai_compatible</option>
              <option value="anthropic">anthropic</option>
            </select>
            <span className="hint">از سرویس انتخاب‌شده خودکار پر می‌شود.</span>
          </div>
          <div className="field">
            <label className="label">
              Base URL {requiresBaseUrl ? '(الزامی)' : '(اختیاری)'}
            </label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder={
                requiresBaseUrl ? 'https://your-gateway/v1' : 'خالی = آدرس پیش‌فرض سرویس'
              }
              required={requiresBaseUrl}
              dir="ltr"
            />
          </div>
          <div className="field">
            <label className="label">کلید API</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              required
              autoComplete="off"
              dir="ltr"
            />
          </div>
        </div>

        {/* ── تست کلید و دریافت مدل‌ها ───────────────────────────── */}
        <div style={{ marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={fetchModels}
            disabled={modelsBusy || !apiKey.trim() || !protocol}
          >
            {modelsBusy ? 'در حال تست و دریافت…' : 'تست کلید و دریافت مدل‌ها'}
          </button>

          {modelsError ? (
            <div className="alert alert-error" style={{ marginTop: 10 }}>
              {modelsError}
            </div>
          ) : null}

          {models.length > 0 ? (
            <div className="alert alert-info" style={{ marginTop: 10 }}>
              کلید سالم است — {models.length} مدل پیدا شد.
            </div>
          ) : null}
        </div>

        <div className="field" style={{ marginTop: 12 }}>
          <label className="label">مدل</label>
          {models.length > 0 ? (
            <>
              <select value={model} onChange={(e) => setModel(e.target.value)} required>
                <option value="">— انتخاب از {models.length} مدل —</option>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ marginTop: 6, alignSelf: 'flex-start' }}
                onClick={() => {
                  setModels([]);
                  setModelsError(null);
                }}
              >
                ورود دستی نام مدل
              </button>
            </>
          ) : (
            <>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="gemini-2.5-flash"
                required
                dir="ltr"
              />
              <span className="hint">
                می‌توانید نام مدل را دستی بنویسید یا با دکمهٔ بالا فهرست را بگیرید.
              </span>
            </>
          )}
        </div>

        {/* ── بازخورد ذخیره — کنار خود دکمه، نه بالای صفحه ────────── */}
        <div ref={formMsgRef}>
          {formMsg ? (
            <div
              className={formMsg.type === 'ok' ? 'alert alert-info' : 'alert alert-error'}
              style={{ marginTop: 12 }}
            >
              {formMsg.text}
            </div>
          ) : null}
        </div>

        <button
          className="btn btn-primary"
          type="submit"
          disabled={busy === 'create'}
          style={{ marginTop: 12 }}
        >
          {busy === 'create' ? 'در حال ذخیره…' : 'افزودن'}
        </button>
      </form>
    </>
  );
}
