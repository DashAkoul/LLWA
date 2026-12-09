-- ═══════════════════════════════════════════════════════════════════════
--  0023_plan_link.sql — فاز ۳: اتصال چرخه به گرهٔ برنامه
--
--  چرا: جدول `plan_nodes` از ۰۰۱۹ وجود دارد ولی هیچ چرخه‌ای به آن وصل
--  نیست. نتیجه: معیار خروج گام فقط روی کاغذ است و چرخهٔ ترمیمی همواره
--  توسط AI/حساب ساده تعیین می‌شود.
--
--  این مهاجرت کاملاً افزایشی است: نه ستونی حذف می‌شود و نه ردیفی جابهجا.
--  فلگ `curriculum_plan_nodes` (پیشفرض خاموش) تعیین میکند که مسیر محصول
--  از کدام نیمه استفاده کند؛ خاموشکردن فلگ چرخههای موجود را نمیشکند.
-- ═══════════════════════════════════════════════════════════════════════

alter table public.cycles
  add column if not exists plan_node_id uuid
    references public.plan_nodes (id) on delete set null,
  add column if not exists kind text not null default 'base'
    check (kind in ('base', 'remediation')),
  add column if not exists skeleton jsonb;

-- ⚠️ مهم: یک گره چرخه نمیتواند دو ردیف `cycles` بسازد. بدون این ایندکس،
-- دو درخواست همزمان (کرون +lazy) دو چرخه موازی میساختند و پیشرفت کاربر
-- splitting میشد.
create unique index if not exists cycles_plan_node_uidx
  on public.cycles (plan_node_id) where plan_node_id is not null;

create index if not exists cycles_kind_idx
  on public.cycles (user_id, kind, cycle_number desc);

comment on column public.cycles.plan_node_id is
  'گرهٔ چرخه در plan_nodes — متادیتای برنامه؛ مسیر قدیمی آن را خالی میگذارد';
comment on column public.cycles.kind is
  'base یا remediation — remediation معیار گام را عوض نمیکند، فقط زمان را تمدید میکند';
comment on column public.cycles.skeleton is
  'خروجی قطعی buildSkeleton: نقشهٔ آیتم→روز، بدون محتوا و بدون فراخوانی مدل';
