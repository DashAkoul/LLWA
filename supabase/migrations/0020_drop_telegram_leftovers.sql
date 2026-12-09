-- ═══════════════════════════════════════════════════════════════════════
--  0020_drop_telegram_leftovers.sql
--
--  0018_deprecate_telegram.sql ستون هویت تلگرام را از `users` حذف کرد، ولی
--  سه جا را جا گذاشت:
--    ۱. `admin_messages.telegram_id` و `support_tickets.telegram_id`
--    ۲. policyهای RLS که به `current_telegram_id()` وابستهاند
--    ۳. خودِ تابع `current_telegram_id()`
--  از طرفیWorker کدش را به `userId` (UUID) مهاجرت داده است، پس هر کوئری
--  باقیماندهٔ مبتنی بر `telegram_id` در زمان اجرا 400/404 میدهد.
--
--  چرا مهاجرت تازه و نه ویرایش 0018؟
--  ────────────────────────────────────────────
--  0018 ممکن است روی دیتابیس دیگری اجرا شده باشد. مهاجرتهای اجراشده نباید
--  عوض شوند؛ تصحیح با شمارهٔ بعدی اعمال میشود.
-- ═══════════════════════════════════════════════════════════════════════

-- ── ۱. حذف policyهای وابسته به هویت تلگرام ─────────────────────────
drop policy if exists users_select_self    on public.users;
drop policy if exists users_update_self    on public.users;
drop policy if exists users_delete_self    on public.users;
drop policy if exists subs_select_self     on public.subscriptions;
drop policy if exists cycles_select_self   on public.cycles;
drop policy if exists lessons_select_self  on public.lessons;
drop policy if exists telemetry_insert_self on public.telemetry_events;
drop policy if exists lexical_select_self  on public.lexical_items;
drop policy if exists receipts_select_self on public.payment_receipts;
drop policy if exists receipts_upload_own  on storage.objects;
drop policy if exists receipts_read_own    on storage.objects;

-- ── ۲. جایگزینی تابع هویت ────────────────────────────────────────────
drop function if exists public.current_telegram_id();

create or replace function public.current_user_id()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(
      current_setting('request.jwt.claims', true)::jsonb ->> 'sub',
      current_setting('request.jwt.claims', true)::jsonb ->> 'user_id',
      ''
    ),
    ''
  )::uuid;
$$;

-- ── ۳. بازسازی policyها با UUID ────────────────────────────────────

create policy users_select_self on public.users
  for select using (
    public.is_service_role() or id = public.current_user_id()
  );

create policy users_update_self on public.users
  for update using (
    public.is_service_role() or id = public.current_user_id()
  )
  with check (
    public.is_service_role()
    or (
      id = public.current_user_id()
      and is_admin = (select u.is_admin from public.users u where u.id = users.id)
      and is_blocked = (select u.is_blocked from public.users u where u.id = users.id)
      and stars_balance = (select u.stars_balance from public.users u where u.id = users.id)
    )
  );

create policy users_delete_self on public.users
  for delete using (
    public.is_service_role() or id = public.current_user_id()
  );

create policy subs_select_self on public.subscriptions
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy cycles_select_self on public.cycles
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy lessons_select_self on public.lessons
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy telemetry_insert_self on public.telemetry_events
  for insert with check (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy lexical_select_self on public.lexical_items
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy receipts_select_self on public.payment_receipts
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

create policy receipts_upload_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = public.current_user_id()::text
  );

create policy receipts_read_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'receipts'
    and (storage.foldername(name))[1] = public.current_user_id()::text
  );

-- ── ۴. حذف ستونهای باقیمانده ──────────────────────────────────────
alter table public.admin_messages  drop column if exists telegram_id cascade;
alter table public.support_tickets drop column if exists telegram_id cascade;

-- ── ۵. تأیید ────────────────────────────────────────────────────────
select count(*) as remaining_telegram_columns
from information_schema.columns
where table_schema = 'public' and column_name like '%telegram%';
