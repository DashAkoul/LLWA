import React, { useEffect, useState } from 'react';
import { adminApi, type StoreProviderRow } from '../api';
import { PageHead, useAsync } from '../App';

/**
 * درگاه‌های پرداخت و فروشگاه‌ها — پیکربندی کامل از پنل.
 *
 * ⚠️ توکن‌ها **فقط نوشته می‌شوند**: با `PROVIDER_ENCRYPTION_KEY` رمز می‌شوند
 * و API هیچ‌وقت مقدارشان را برنمی‌گرداند — فقط `hasToken`.
 * برای تعویض، توکن جدید بزنید؛ برای حذف، «حذف توکن».
 *
 * وضعیت هر درگاه سه‌حالته است:
 *   • خاموش            → در اپ نمایش داده نمی‌شود
 *   • روشن ولی ناقص    → `ready=false`، باز هم در اپ نمی‌آید
 *   • روشن و کامل      → `ready=true`، در `plans` به‌عنوان `paymentMethods` می‌آید
 */

export default function Payments() {
  const { data, loading, error, reload } = useAsync(() => adminApi.storeSettings());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [tokens, setTokens] = useState<Record<string, string>>({});

  const rows = (data as { providers?: StoreProviderRow[] } | null)?.providers ?? [];

  useEffect(() => {
    const next: Record<string, Record<string, string>> = {};
    for (const p of rows) {
      next[p.key] = {
        packageName: p.packageName,
        verifyUrl: p.verifyUrl,
        merchantId: p.merchantId,
        note: p.note,
      };
    }
    setDrafts(next);
    setTokens({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const save = async (p: StoreProviderRow, extra?: { enabled?: boolean; clearToken?: boolean }) => {
    setBusy(p.key);
    setNotice(null);
    try {
      const d = drafts[p.key] ?? {};
      await adminApi.storeSettingSet({
        provider: p.key,
        enabled: extra?.enabled ?? p.enabled,
        packageName: d.packageName ?? '',
        verifyUrl: d.verifyUrl ?? '',
        merchantId: d.merchantId ?? '',
        note: d.note ?? '',
        apiToken: tokens[p.key]?.trim() || undefined,
        clearToken: extra?.clearToken,
      });
      setNotice(`${p.label}: ذخیره شد.`);
      reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ذخیره نشد.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHead title="درگاه‌های پرداخت" sub="فروشگاه‌ها، کلیدها و وضعیت آماده‌بودن">
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          به‌روزرسانی
        </button>
      </PageHead>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      <div className="alert alert-info">
        هر درگاهی که خاموش یا ناقص باشد، در پاسخ <span className="mono">plans</span> با
        مقدار <span className="mono">false</span> برمی‌گردد و در اپ نمایش داده نمی‌شود.
        هیچ خرید تأییدنشده‌ای اشتراک نمی‌دهد.
      </div>

      {loading ? (
        <div className="card">
          <div className="empty">در حال بارگذاری…</div>
        </div>
      ) : (
        rows.map((p) => {
          const d = drafts[p.key] ?? {};
          const token = tokens[p.key] ?? '';
          return (
            <div key={p.key} className="card">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong>{p.label}</strong>
                <span className={p.enabled ? 'badge badge-ok' : 'badge'}>
                  {p.enabled ? 'روشن' : 'خاموش'}
                </span>
                <span className={p.ready ? 'badge badge-ok' : 'badge'}>
                  {p.ready ? 'آمادهٔ استفاده' : 'ناقص'}
                </span>
                {!p.implemented ? (
                  <span className="badge" style={{ color: 'var(--warning, #b45309)' }}>
                    بک‌اند آماده نیست
                  </span>
                ) : null}
                {p.hasToken ? <span className="badge">توکن ذخیره شده</span> : null}

                <div className="row" style={{ marginInlineStart: 'auto' }}>
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={busy === p.key}
                    onClick={() => save(p)}
                  >
                    ذخیره
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    disabled={busy === p.key}
                    onClick={() => save(p, { enabled: !p.enabled })}
                  >
                    {p.enabled ? 'خاموش کن' : 'روشن کن'}
                  </button>
                  {p.hasToken ? (
                    <button
                      className="btn btn-sm btn-danger"
                      disabled={busy === p.key}
                      onClick={() => save(p, { clearToken: true })}
                    >
                      حذف توکن
                    </button>
                  ) : null}
                </div>
              </div>

              <p className="hint" style={{ marginTop: 6 }}>
                {p.description}
              </p>

              {!p.implemented ? (
                <div className="alert alert-error" style={{ marginTop: 8 }}>
                  بک‌اند این درگاه پیاده نشده؛ پیکربندی ذخیره می‌شود ولی پرداخت کار نمی‌کند.
                </div>
              ) : null}

              <div className="grid grid-2" style={{ marginTop: 10 }}>
                {p.fields.map((f) => (
                  <div className="field" key={f.key}>
                    <label className="label">{f.label}</label>
                    <input
                      type="text"
                      value={d[f.key] ?? ''}
                      placeholder={f.placeholder}
                      dir={f.key === 'note' ? undefined : 'ltr'}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [p.key]: { ...prev[p.key], [f.key]: e.target.value },
                        }))
                      }
                    />
                  </div>
                ))}

                {/* توکن — فقط نوشتن */}
                {(p.key === 'bazaar' || p.key === 'myket') && (
                  <div className="field">
                    <label className="label">
                      {p.key === 'bazaar' ? 'توکن API' : 'توکن دسترسی'}{' '}
                      {p.hasToken ? '(ذخیره شده — برای تعویض مقدار جدید بزنید)' : ''}
                    </label>
                    <input
                      type="password"
                      value={token}
                      placeholder={p.hasToken ? '•••••••• (بدون تغییر)' : 'توکن را وارد کنید'}
                      autoComplete="off"
                      dir="ltr"
                      onChange={(e) =>
                        setTokens((prev) => ({ ...prev, [p.key]: e.target.value }))
                      }
                    />
                    <span className="hint">
                      رمزنگاری‌شده ذخیره می‌شود و هرگز به مرورگر برنمی‌گردد.
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
