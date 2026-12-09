import React, { useState } from 'react';
import { adminApi, ApiError } from '../api';
import { PageHead, useAsync } from '../App';

/**
 * کتابخانهٔ محتوا (فاز ۱).
 *
 * ⚠️ محتوا در اینجا ساخته/ویرایش نمیشود. هر نسخه یک مرحله جلو میرود:
 * draft → validating → approved → published. نسخهٔ published تغییرناپذیر
 * است و اصلاح آن فقط با نسخهٔ جدید ممکن است.
 */

type Status = '' | 'draft' | 'validating' | 'approved' | 'published' | 'deprecated' | 'blocked';

const NEXT: Record<string, string> = {
  draft: 'validating',
  validating: 'approved',
  approved: 'published',
};

const LABELS: Record<string, string> = {
  draft: 'پیشنویس',
  validating: 'در اعتبارسنجی',
  approved: 'تأییدشده',
  published: 'منتشرشده',
  deprecated: 'منسوخ',
  blocked: 'مسدود',
};

export default function Content() {
  const [status, setStatus] = useState<Status>('draft');
  const [limit, setLimit] = useState(100);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const variantsState = useAsync(() => adminApi.contentVariants(status || undefined), [status]);
  const itemsState = useAsync(() => adminApi.contentItems(200, 0), []);

  const codes = new Map<string, string>(
    (itemsState.data?.items ?? []).map((item) => [item.id, item.stable_code])
  );

  const runImport = async () => {
    setBusy('import');
    setNotice(null);
    try {
      const res = await adminApi.contentImport(limit);
      setNotice(
        `وارد شد: ${res.imported.items} آیتم، ${res.imported.variants} نسخهٔ قابل استفاده`
      );
      itemsState.reload();
      variantsState.reload();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : 'خطا در وارد کردن محتوا');
    } finally {
      setBusy(null);
    }
  };

  const review = async (variantId: string, decision: 'approved' | 'blocked') => {
    setBusy(variantId);
    setNotice(null);
    try {
      const res = await adminApi.contentReview({
        variantId,
        decision,
        note: notes[variantId]?.trim() || undefined,
      });
      setNotice(`${variantId.slice(0, 8)}: ${LABELS[res.from] ?? res.from} → ${LABELS[res.to] ?? res.to}`);
      variantsState.reload();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : 'خطا در بازبینی');
    } finally {
      setBusy(null);
    }
  };

  const variants = variantsState.data?.variants ?? [];

  return (
    <>
      <PageHead
        title="کتابخانهٔ محتوا"
        sub="وارد کردن از لغتنامه و بازبینی نسخهها — فقط نسخهٔ منتشرشده به درس میرسد"
      >
        <button className="btn btn-ghost btn-sm" onClick={() => { variantsState.reload(); itemsState.reload(); }}>
          بهروزرسانی
        </button>
      </PageHead>

      {notice ? <div className="alert alert-info">{notice}</div> : null}
      {variantsState.error || itemsState.error ? (
        <div className="alert alert-error">{variantsState.error ?? itemsState.error}</div>
      ) : null}

      <div className="card">
        <strong>وارد کردن از لغتنامهٔ Longman</strong>
        <p className="hint">
          فقط معنیهایی که حداقل ۵ مثال دارند وارد میشوند و مستقیماً منتشر میشوند.
          تعداد آیتمهای موجود: {itemsState.data ? itemsState.data.items.length : '…'} — نسخههای منتشرشده:{' '}
          {itemsState.data?.publishedVariants ?? '…'}
        </p>
        <div className="row">
          <input
            type="number"
            min={1}
            max={1000}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value) || 1)}
            style={{ width: 120 }}
          />
          <button className="btn btn-primary" disabled={busy === 'import'} onClick={runImport}>
            {busy === 'import' ? 'در حال وارد کردن…' : 'وارد کن'}
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="row" style={{ padding: 12 }}>
          <label className="label" htmlFor="status">وضعیت</label>
          <select
            id="status"
            value={status}
            onChange={(e) => setStatus(e.target.value as Status)}
          >
            <option value="">همه</option>
            {Object.entries(LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
          <span className="hint">{variants.length} نسخه</span>
        </div>

        {variantsState.loading ? (
          <div className="empty">در حال بارگذاری…</div>
        ) : variants.length === 0 ? (
          <div className="empty">نسخهای با این وضعیت وجود ندارد.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>آیتم</th>
                <th>نسخه</th>
                <th>وضعیت</th>
                <th>محتوا</th>
                <th>یادداشت بازبینی</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {variants.map((v) => {
                const payload = v.payload ?? {};
                const examples = Array.isArray(payload.examples) ? payload.examples.length : 0;
                const exercises = Array.isArray(payload.exercises) ? payload.exercises.length : 0;
                const next = NEXT[v.status];
                return (
                  <tr key={v.id}>
                    <td>
                      <div className="mono" style={{ maxWidth: 260, overflowWrap: 'anywhere' }}>
                        {codes.get(v.item_id) ?? v.item_id.slice(0, 8)}
                      </div>
                      <div className="hint">{String(payload.explanation ?? '').slice(0, 80)}</div>
                    </td>
                    <td className="mono">v{v.version}</td>
                    <td>
                      <span className={v.status === 'published' ? 'badge badge-ok' : 'badge'}>
                        {LABELS[v.status] ?? v.status}
                      </span>
                    </td>
                    <td className="hint">{examples} مثال / {exercises} تمرین</td>
                    <td>
                      <input
                        value={notes[v.id] ?? ''}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [v.id]: e.target.value }))}
                        placeholder="اختیاری"
                      />
                    </td>
                    <td>
                      <div className="row">
                        {next ? (
                          <button
                            className="btn btn-sm btn-primary"
                            disabled={busy === v.id}
                            onClick={() => review(v.id, 'approved')}
                          >
                            {LABELS[next]}
                          </button>
                        ) : null}
                        {v.status !== 'blocked' && v.status !== 'deprecated' ? (
                          <button
                            className="btn btn-sm btn-danger"
                            disabled={busy === v.id}
                            onClick={() => review(v.id, 'blocked')}
                          >
                            مسدود
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
