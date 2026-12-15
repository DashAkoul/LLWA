-- ═══════════════════════════════════════════════════════════════════════
--  0024_cycle_state.sql
--
--  ماشین حالت ۶ حالتهٔ چرخه (منطق کار اپ، بند ۴):
--  planned → active (روز ۱..۵) → transfer (روز ۶) → evaluated (بین ۶ و ۷)
--  → closing (روز ۷) → closed
--
--  چرا؟
--  ─────
--  جدول cycles فقط status عملیاتی داشت (ACTIVE/COMPLETED/GENERATING/FAILED)
--  و ماشین ۶ حالته فقط در @llwa/shared/curriculum بود و هیچ‌جا ذخیره نمی‌شد.
--  این ستون وضعیت یادگیری چرخه را از وضعیت تولید جدا می‌کند: status می‌گوید
--  «محتوا آماده است؟»، state می‌گوید «در کدام مرحلهٔ چرخه‌ایم؟».
--
--  افزایشی است؛ هیچ ستون موجودی تغییر نمی‌کند.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.cycles
  add column if not exists state text not null default 'planned';

alter table public.cycles
  add column if not exists evaluated_at timestamptz;

alter table public.cycles
  add column if not exists evaluation jsonb;

-- backfill چرخه‌های موجود از روی status عملیاتی
update public.cycles set state = 'active' where state = 'planned' and status = 'ACTIVE';
update public.cycles set state = 'closed' where state = 'planned' and status = 'COMPLETED';

alter table public.cycles drop constraint if exists cycles_state_valid;
alter table public.cycles add constraint cycles_state_valid
  check (state in ('planned', 'active', 'transfer', 'evaluated', 'closing', 'closed'));

comment on column public.cycles.state is
  'ماشین حالت ۶ حالتهٔ چرخه: planned → active → transfer → evaluated → closing → closed';
comment on column public.cycles.evaluation is
  'نتیجهٔ ارزیابی بعد از روز ۶: { accuracyPct, answers, threshold, cyclePassed, decision }';
comment on column public.cycles.evaluated_at is
  'لحظهٔ ارزیابی بین روز ۶ و ۷ (C9)';
