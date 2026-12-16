import React, { useEffect, useState } from 'react';
import { adminApi, type AuthMethodRow } from '../api';
import { PageHead, useAsync } from '../App';

/**
 * روش‌های ورود — کنترل کامل از پنل.
 *
 * اپ موبایل قبل از نمایش صفحهٔ ورود `auth-config` را می‌خواند و فقط
 * روش‌هایی را نشان می‌دهد که **هم روشن باشند هم زیرساختشان آماده باشد**.
 * پس خاموش‌کردن هر روش، بلافاصله دکمه‌اش را از اپ حذف می‌کند.
 *
 * ⚠️ تفاوت «روشن» و «در اپ دیده می‌شود»:
 *   • `enabled`   → تصمیم ادمین
 *   • `available` → زیرساخت (کلید گوگل، سرویس پیامک، …)
 *   • `activeInApp` = enabled && available
 * اگر ادمین روشی را روشن کند ولی زیرساختش نباشد، در اپ ظاهر نمی‌شود و
 * همین‌جا هشدار می‌گیرد.
 */

export default function AuthMethods() {
  const { data, loading, error, reload } = useAsync(() => adminApi.authMethods());
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});

  const rows = (data as { methods?: AuthMethodRow[] } | null)?.methods ?? [];

  // پر کردن فرم‌ها از دادهٔ سرور
  useEffect(() => {
    const next: Record<string, Record<string, string>> = {};
    for (const m of rows) next[m.key] = { ...m.settings };
    setDrafts(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const save = async (m: AuthMethodRow, enabled: boolean) => {
    setBusy(m.key);
    setNotice(null);
    try {
      await adminApi.authMethodSet({
        method: m.key,
        enabled,
        settings: drafts[m.key] ?? {},
      });
      setNotice(
        `${m.label}: ${enabled ? 'روشن' : 'خاموش'} شد${
          enabled && !m.available ? ' — ولی تا آماده‌نشدن زیرساخت در اپ دیده نمی‌شود.' : '.'
        }`
      );
      reload();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'ذخیره نشد.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHead title="روش‌های ورود" sub="فعال/غیرفعال کردن و تنظیمات هر روش">
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          به‌روزرسانی
        </button>
      </PageHead>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-info">{notice}</div> : null}

      <div className="alert alert-info">
        هر روشی که خاموش باشد، دکمه‌اش در اپ نمایش داده نمی‌شود. تغییرات بلافاصله
        اعمال می‌شوند (اپ در هر بار بازکردن صفحهٔ ورود، تنظیمات را می‌گیرد).
      </div>

      {rows.length > 0 ? (
        <div className="card" style={{ padding: '10px 14px' }}>
          <strong>روش‌های فعال در اپ:</strong>{' '}
          {rows.filter((r) => r.activeInApp).length === 0
            ? 'هیچ‌کدام — کاربر نمی‌تواند وارد شود!'
            : rows
                .filter((r) => r.activeInApp)
                .map((r) => r.label)
                .join('، ')}
          <div className="hint" style={{ marginTop: 4 }}>
            ورود با ایمیل به سرویس بیرونی وابسته نیست و به‌محض روشن‌بودن در اپ دیده
            می‌شود. ورود با گوگل تا وقتی Web Client ID ذخیره نشده «در اپ دیده نمی‌شود».
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="card">
          <div className="empty">در حال بارگذاری…</div>
        </div>
      ) : (
        rows.map((m) => {
          const draft = drafts[m.key] ?? {};
          const dirty = m.fields.some(
            (f) => (draft[f.key] ?? '') !== (m.settings[f.key] ?? '')
          );
          return (
            <div key={m.key} className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <strong>{m.label}</strong>
                <span className={m.enabled ? 'badge badge-ok' : 'badge'}>
                  {m.enabled ? 'روشن' : 'خاموش'}
                </span>
                {m.enabled && m.available ? (
                  <span className="badge badge-ok">در اپ دیده می‌شود</span>
                ) : null}
                {m.enabled && !m.available ? (
                  <span className="badge" style={{ color: 'var(--danger)' }}>
                    در اپ دیده نمی‌شود
                  </span>
                ) : null}
                {!m.implemented ? (
                  <span className="badge" style={{ color: 'var(--warning, #b45309)' }}>
                    بک‌اند آماده نیست
                  </span>
                ) : null}

                <div className="row" style={{ marginInlineStart: 'auto' }}>
                  <button
                    className="btn btn-sm btn-primary"
                    disabled={busy === m.key || !dirty}
                    onClick={() => save(m, m.enabled)}
                  >
                    ذخیرهٔ تنظیمات
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    disabled={busy === m.key}
                    onClick={() => save(m, !m.enabled)}
                  >
                    {m.enabled ? 'خاموش کن' : 'روشن کن'}
                  </button>
                </div>
              </div>

              <p className="hint" style={{ marginTop: 6 }}>
                {m.description}
              </p>

              {!m.implemented ? (
                <div className="alert alert-error" style={{ marginTop: 8 }}>
                  سرور این روش را هنوز پیاده نکرده است. می‌توانید پیکربندی کنید، ولی تا
                  تکمیل بک‌اند، دکمه‌اش در اپ نمایش داده نمی‌شود.
                </div>
              ) : null}

              {!m.available && m.implemented ? (
                <div className="alert alert-error" style={{ marginTop: 8 }}>
                  زیرساخت این روش روی سرور آماده نیست (کلید/سرویس تنظیم نشده). روشن‌کردن
                  آن به‌تنهایی دکمه‌ای در اپ اضافه نمی‌کند.
                </div>
              ) : null}

              {m.fields.length > 0 ? (
                <div className="grid grid-2" style={{ marginTop: 10 }}>
                  {m.fields.map((f) => (
                    <div className="field" key={f.key}>
                      <label className="label">{f.label}</label>
                      <input
                        type="text"
                        value={draft[f.key] ?? ''}
                        placeholder={f.placeholder}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [m.key]: { ...prev[m.key], [f.key]: e.target.value },
                          }))
                        }
                      />
                      {f.hint ? <span className="hint">{f.hint}</span> : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </>
  );
}
