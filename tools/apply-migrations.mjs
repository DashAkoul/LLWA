#!/usr/bin/env node
/**
 * اعمال مهاجرت‌های Supabase از طریق Management API.
 *
 * چرا؟
 * ─────
 * از شبکهٔ محلی، اتصال مستقیم به Postgres (`db.<ref>.supabase.co` و pooler)
 * برقرار نمی‌شود، پس `supabase db push` کار نمی‌کند. ولی
 * `POST https://api.supabase.com/v1/projects/{ref}/database/query` باز است و
 * همان SQL را اجرا می‌کند.
 *
 * استفاده:
 *   SUPABASE_PAT=sbp_xxx node tools/apply-migrations.mjs            # همهٔ فایل‌ها
 *   SUPABASE_PAT=sbp_xxx node tools/apply-migrations.mjs 0024 0025  # فقط این‌ها
 *
 * ⚠️ توکن را هیچ‌جا ذخیره نکنید — فقط از محیط بخوانید.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF || 'vzavxprltxyiaczucryu';
const PAT = process.env.SUPABASE_PAT || process.env.SUPABASE_ACCESS_TOKEN || '';
const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');

if (!PAT) {
  console.error('SUPABASE_PAT لازم است (Personal Access Token از /dashboard/account/tokens).');
  process.exit(1);
}

const filters = process.argv.slice(2);
const files = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith('.sql'))
  .filter((f) => filters.length === 0 || filters.some((p) => f.startsWith(p)))
  .sort();

if (files.length === 0) {
  console.error('هیچ فایل مهاجرتی مطابق فیلتر پیدا نشد.');
  process.exit(1);
}

async function runSql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${PAT}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  return text;
}

for (const file of files) {
  const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
  process.stdout.write(`→ ${file} … `);
  try {
    await runSql(sql);
    console.log('ok');
  } catch (err) {
    console.log('FAILED');
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

console.log('\nتمام. حالا ستون‌ها را با REST چک کنید و در صورت نیاز دوباره دیپلوی کنید:');
console.log(
  '  curl "$SUPABASE_URL/rest/v1/cycles?select=state&limit=1" -H "apikey: $SUPABASE_SECRET_KEY" -H "authorization: Bearer $SUPABASE_SECRET_KEY"'
);
