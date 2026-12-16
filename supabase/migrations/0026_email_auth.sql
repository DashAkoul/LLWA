-- ═══════════════════════════════════════════════════════════════════════
-- 0026_email_auth.sql
--
-- ورود با ایمیل و رمز عبور (کنار ورود با گوگل و ورود آزمایشی)
--
-- چرا؟
-- ─────
-- تا این‌جا اپ فقط با گوگل یا حالت دمو وارد می‌شد. حالا کاربر می‌تواند با
-- ایمیل و رمز عبور حساب بسازد و وارد شود:
--
--   • `password_hash` هش PBKDF2-SHA256 را نگه می‌دارد
--     (`pbkdf2$<iterations>$<salt_b64>$<hash_b64>`). رمز خام هیچ‌جا ذخیره
--     نمی‌شود و در پاسخ‌های API هم برنمی‌گردد.
--   • `auth_provider = 'EMAIL'` مسیر ورود را مشخص می‌کند.
--   • کاربر ایمیلی `google_sub` ندارد؛ پس قید `users_identity_present_check`
--     باید ایمیل را هم به‌عنوان هویت بپذیرد.
--
-- ⚠️ ایمیلِ ثبت‌شده از مسیر ایمیل **تأیید نشده** است (سرویس ارسال ایمیل
-- پیکربندی نشده). برای جلوگیری از تصاحب حساب:
--   • اگر همان ایمیل قبلاً با گوگل/دمو ساخته شده باشد، ثبت‌نام ایمیلی رد
--     می‌شود («با همان روش وارد شوید»).
--   • اگر کاربر بعداً با گوگل وارد شود، گوگل مالکیت ایمیل را اثبات می‌کند و
--     `password_hash` پاک می‌شود (در `upsertUserByGoogle`).
-- ═══════════════════════════════════════════════════════════════════════

-- ── ۱. ستون‌های رمز عبور ─────────────────────────────────────────────
alter table public.users
  add column if not exists password_hash        text,
  add column if not exists password_updated_at  timestamptz;

comment on column public.users.password_hash is
  'هش PBKDF2-SHA256 با قالب pbkdf2$iterations$salt$hash — رمز خام هرگز ذخیره نمی‌شود';
comment on column public.users.password_updated_at is
  'زمان آخرین تنظیم/تغییر رمز عبور (مسیر ورود با ایمیل)';

-- ── ۲. پذیرش EMAIL به‌عنوان مسیر ورود ────────────────────────────────
alter table public.users drop constraint if exists users_auth_provider_check;
alter table public.users
  add constraint users_auth_provider_check
  check (auth_provider in ('GOOGLE', 'TELEGRAM', 'EMAIL'));

comment on column public.users.auth_provider is
  'مسیر ورود: GOOGLE (اپ موبایل)، EMAIL (ایمیل و رمز) یا TELEGRAM (قدیمی)';

-- ── ۳. ایمیل هم یک هویت معتبر است ────────────────────────────────────
-- ⚠️ روی دیتابیس‌های قدیمی‌تر `telegram_id` وجود داشت و قید شامل آن بود؛
-- در 0020 این ستون حذف شده و قید هم با آن رفته است. پس هر دو حالت را
-- پوشش می‌دهیم تا زنجیرهٔ مهاجرت روی DB خالی و DB فعلی یکسان کار کند.
alter table public.users drop constraint if exists users_identity_present_check;
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'users' and column_name = 'telegram_id'
  ) then
    alter table public.users
      add constraint users_identity_present_check
      check (telegram_id is not null or google_sub is not null or email is not null);
  else
    alter table public.users
      add constraint users_identity_present_check
      check (google_sub is not null or email is not null);
  end if;
end $$;

-- ── ۴. فعال‌سازی روش ورود ایمیل در تنظیمات پلتفرم ────────────────────
-- روی نصب‌های تازه ردیفی وجود ندارد و `normalizeAuth` خودش ایمیل را روشن
-- می‌کند؛ ولی روی نصب فعلی ردیف `auth_methods` با email=false ذخیره شده و
-- بدون این به‌روزرسانی دکمهٔ ورود با ایمیل در اپ دیده نمی‌شود.
update public.app_settings
set value = jsonb_set(value, '{email,enabled}', 'true'::jsonb, true)
where key = 'auth_methods'
  and jsonb_typeof(value) = 'object'
  and value ? 'email'
  and coalesce((value->'email'->>'enabled')::boolean, false) = false;
