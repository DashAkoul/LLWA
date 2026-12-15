-- ═══════════════════════════════════════════════════════════════════════
--  0025_lesson_metrics.sql
--
--  خروجی ذخیره‌شدهٔ سطح «درس روزانه» (منطق کار اپ، بند ۵):
--  activities[] (همان part_1_data.items + part_2_data.questions) +
--  est_seconds + content_version_refs[]
--
--  چرا؟
--  ─────
--  زمان تخمینی درس فقط سمت کلاینت حساب می‌شد و هیچ ارجاعی به نسخهٔ محتوای
--  مونتاژشده ذخیره نمی‌شد؛ یعنی نمی‌شد پرسید «این درس از کدام نسخهٔ محتوا
--  ساخته شده و چقدر طول می‌کشد؟». این دو ستون آن پاسخ را ماندگار می‌کند.
--
--  افزایشی است؛ هیچ ستون موجودی تغییر نمی‌کند.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.lessons
  add column if not exists est_seconds int;

alter table public.lessons
  add column if not exists content_version_refs jsonb;

alter table public.lessons drop constraint if exists lessons_est_seconds_nonneg;
alter table public.lessons add constraint lessons_est_seconds_nonneg
  check (est_seconds is null or est_seconds >= 0);

comment on column public.lessons.est_seconds is
  'تخمین قطعی زمان درس (ثانیه) — از آیتم‌ها و پرسش‌ها با ثابت‌های موتور';
comment on column public.lessons.content_version_refs is
  '{ contentVersion, itemCodes[] } — ارجاع به نسخهٔ محتوای مونتاژشده';
