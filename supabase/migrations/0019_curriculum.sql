-- ═══════════════════════════════════════════════════════════════════════
--  0019_curriculum.sql
--
--  لایهٔ «برنامهٔ درسی»: نقشه → ایستگاه → گام → چرخه
--
--  چرا؟
--  ─────
--  LLWA امروز یک «نقشهٔ یادگیری» دارد (jsonb داخل پروفایل) و چرخه‌هایی که
--  مستقیماً ساخته می‌شوند. هیچ گرهٔ میانی و هیچ معیار خروج ماشین‌خوانی در
--  دیتابیس وجود ندارد؛ یعنی نمی‌توان پرسید «این چرخه بخشی از کدام گام است
--  و چه شرطی باید برآورده شود؟». این مهاجرت همان لایه را اضافه می‌کند تا
--  اعتبارسنج پوشش و قواعد قفل/amendment قابل اجرا و قابل ممیزی باشند.
--
--  ماژول محاسباتی متناظر: `@llwa/shared/curriculum` (کاملاً قطعی، بدون I/O).
--  این مهاجرت **افزایشی** است و هیچ ستون/جدول موجودی را تغییر نمی‌دهد.
-- ═══════════════════════════════════════════════════════════════════════

-- ── ۱. نقشه (roadmap) ────────────────────────────────────────────────
-- وضعیت‌ها: draft (قابل ویرایش) → locked (بعد از بستن چرخهٔ اول) → superseded
-- تغییر نقشهٔ قفل‌شده فقط از مسیر roadmap_amendments مجاز است.
create table if not exists public.roadmaps (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users (id) on delete cascade,
  version      int  not null default 1,

  status       text not null default 'draft',
  -- نتیجهٔ عملی نهایی + مجموعهٔ آیتم‌ها (ساختار در @llwa/shared/curriculum)
  endpoint     jsonb not null default '{}'::jsonb,
  template_id  text,
  -- بازهٔ برآورد: { cyclesMin, cyclesMax, assumptions[] } — هرگز یک عدد قطعی
  estimate     jsonb not null default '{}'::jsonb,

  locked_at    timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint roadmaps_status_valid
    check (status in ('draft', 'locked', 'superseded')),
  constraint roadmaps_version_positive
    check (version > 0),
  constraint roadmaps_endpoint_is_object
    check (jsonb_typeof(endpoint) = 'object'),
  constraint roadmaps_estimate_is_object
    check (jsonb_typeof(estimate) = 'object'),
  constraint roadmaps_locked_has_timestamp
    check ((status = 'locked') = (locked_at is not null)),
  unique (user_id, version)
);

-- هر کاربر حداکثر یک نقشهٔ جاری (غیر از superseded) دارد
create unique index if not exists idx_roadmaps_one_current
  on public.roadmaps (user_id) where status <> 'superseded';

create index if not exists idx_roadmaps_user
  on public.roadmaps (user_id, version desc);

-- ── ۲. گره‌های برنامه (plan_node) ────────────────────────────────────
-- exit_criteria اجباری و ساختاریافته است: گرهٔ بدون معیار ارزیابی‌پذیر
-- نباید اصلاً ذخیره شود (همان invariant 3 پروژهٔ مبدأ).
create table if not exists public.plan_nodes (
  id                uuid primary key default gen_random_uuid(),
  roadmap_id        uuid not null references public.roadmaps (id) on delete cascade,
  parent_id         uuid references public.plan_nodes (id) on delete cascade,

  level             text not null,
  ordinal           int  not null,
  status            text not null default 'planned',

  -- { kind: 'items'|'metrics', ... } — با parseExitCriteria خوانده می‌شود
  exit_criteria     jsonb not null,
  -- { min, max } — بازهٔ برآورد درس، نه عدد قطعی
  est_lessons       jsonb not null default '{"min":1,"max":1}'::jsonb,
  -- { task, model, promptVersion, kind? } برای ممیزی تولید
  generated_by      jsonb,
  validation_report jsonb,
  version           int not null default 1,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint plan_nodes_level_valid
    check (level in ('station', 'step', 'cycle')),
  constraint plan_nodes_status_valid
    check (status in ('planned', 'active', 'completed', 'remediation', 'skipped')),
  constraint plan_nodes_ordinal_positive
    check (ordinal > 0),
  constraint plan_nodes_criteria_is_object
    check (jsonb_typeof(exit_criteria) = 'object'),
  constraint plan_nodes_criteria_has_kind
    check (exit_criteria ? 'kind'),
  constraint plan_nodes_est_lessons_valid
    check (
      jsonb_typeof(est_lessons) = 'object'
      and est_lessons ? 'min'
      and est_lessons ? 'max'
      and (est_lessons ->> 'min')::int >= 0
      and (est_lessons ->> 'max')::int >= (est_lessons ->> 'min')::int
    ),
  -- ریشه (station) والد ندارد؛ بقیه سطوح باید والد داشته باشند.
  -- ریشهٔ کل برنامه، ردیف roadmaps است و در این جدول گره نمی‌گیرد.
  constraint plan_nodes_parent_matches_level
    check ((level = 'station') = (parent_id is null))
);

-- ترتیب یکتا در هر والد (برای ریشه‌ها، والد NULL است و ایندکس جزئی لازم است)
create unique index if not exists idx_plan_nodes_root_ordinal
  on public.plan_nodes (roadmap_id, ordinal) where parent_id is null;

create unique index if not exists idx_plan_nodes_sibling_ordinal
  on public.plan_nodes (parent_id, ordinal) where parent_id is not null;

create index if not exists idx_plan_nodes_roadmap_level
  on public.plan_nodes (roadmap_id, level, ordinal);

create index if not exists idx_plan_nodes_parent
  on public.plan_nodes (parent_id);

-- ── ۳. اصلاحیهٔ نقشه (amendment) ─────────────────────────────────────
-- تنها راه تغییر نقشهٔ قفل‌شده؛ با before/after و دلیل اجباری.
create table if not exists public.roadmap_amendments (
  id          uuid primary key default gen_random_uuid(),
  roadmap_id  uuid not null references public.roadmaps (id) on delete cascade,
  node_id     uuid references public.plan_nodes (id) on delete set null,

  type        text not null,
  reason      text not null,
  before      jsonb not null default '{}'::jsonb,
  after       jsonb not null default '{}'::jsonb,
  actor       uuid references public.users (id) on delete set null,
  created_at  timestamptz not null default now(),

  constraint roadmap_amendments_type_valid
    check (type in ('test_out', 'remediation', 'prereq_insert', 'goal_change', 'calibration')),
  constraint roadmap_amendments_reason_not_empty
    check (length(btrim(reason)) > 0)
);

create index if not exists idx_roadmap_amendments_roadmap
  on public.roadmap_amendments (roadmap_id, created_at desc);

-- ── ۴. امنیت ─────────────────────────────────────────────────────────
-- همهٔ دسترسی‌ها از Edge Worker با SERVICE_ROLE انجام می‌شود؛ این جداول
-- عمداً هیچ policy کاربری ندارند تا اگر anon key لو رفت، هیچ ردیفی خوانده
-- نشود (default deny). سیاست «کاربر فقط نقشهٔ خودش» نیازمند نگاشت
-- `sub` توکن به `users.id` است که فعلاً وجود ندارد (JWT.sub = google sub).
alter table public.roadmaps            enable row level security;
alter table public.plan_nodes          enable row level security;
alter table public.roadmap_amendments  enable row level security;

drop policy if exists roadmaps_service_only on public.roadmaps;
create policy roadmaps_service_only on public.roadmaps
  for all using (public.is_service_role()) with check (public.is_service_role());

drop policy if exists plan_nodes_service_only on public.plan_nodes;
create policy plan_nodes_service_only on public.plan_nodes
  for all using (public.is_service_role()) with check (public.is_service_role());

drop policy if exists roadmap_amendments_service_only on public.roadmap_amendments;
create policy roadmap_amendments_service_only on public.roadmap_amendments
  for all using (public.is_service_role()) with check (public.is_service_role());

-- ── ۵. مستندسازی ─────────────────────────────────────────────────────
comment on table public.roadmaps is
  'نقشهٔ برنامهٔ درسی یک زبان‌آموز: draft → locked (بعد از چرخهٔ ۱) → superseded';
comment on column public.roadmaps.estimate is
  'بازهٔ برآورد { cyclesMin, cyclesMax, assumptions[] } — هرگز عدد قطعی';
comment on table public.plan_nodes is
  'گره‌های برنامه: station → step → cycle؛ هر گره exit_criteria ماشین‌خوان دارد';
comment on column public.plan_nodes.exit_criteria is
  '{ kind: "items"|"metrics", ... } — با parseExitCriteria در @llwa/shared/curriculum خوانده می‌شود';
comment on table public.roadmap_amendments is
  'تنها مسیر تغییر نقشهٔ قفل‌شده؛ before/after + دلیل اجباری برای ممیزی';

-- ── ۶. تأیید ─────────────────────────────────────────────────────────
select
  (select count(*) from information_schema.tables
    where table_schema = 'public'
      and table_name in ('roadmaps', 'plan_nodes', 'roadmap_amendments')) as curriculum_tables,
  (select count(*) from pg_policies
    where schemaname = 'public'
      and tablename in ('roadmaps', 'plan_nodes', 'roadmap_amendments')) as curriculum_policies;
