-- ═══════════════════════════════════════════════════════════════════════
--  0021_store_purchases.sql
--
--  پرداخت داخلی کافهبازار / مایکت (فاز ۵).
--  چرا جدول new:
--    • همان purchase token نباید دو بار اشتراک بسازد (idempotency).
--    • `star_transactions` در 0018 حذف شد و ساختارش مبتنی بر Stars بود.
--  تصمیم مالی سمت سرور است؛ کلاینت فقط token خرید را میفرستد.
-- ═══════════════════════════════════════════════════════════════════════

-- منابع اشتراک جدید (COINS همیشه در نوع DB نبود، ولی در کد از آن استفاده میشد)
do $$
begin
  execute 'alter type public.subscription_source add value if not exists ''COINS''';
  execute 'alter type public.subscription_source add value if not exists ''BAZAAR''';
  execute 'alter type public.subscription_source add value if not exists ''MYKET''';
exception
  when duplicate_object then null;
end $$;

create table if not exists public.store_purchases (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  provider        text not null check (provider in ('bazaar', 'myket')),
  sku             text not null,
  purchase_token  text not null,
  order_id        text,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  created_at      timestamptz not null default now(),

  constraint store_purchases_token_uidx unique (provider, purchase_token)
);

create index if not exists store_purchases_user_idx
  on public.store_purchases (user_id, created_at desc);

alter table public.store_purchases enable row level security;

drop policy if exists store_purchases_select_self on public.store_purchases;
create policy store_purchases_select_self on public.store_purchases
  for select using (
    public.is_service_role() or user_id = public.current_user_id()
  );

drop policy if exists store_purchases_write_service on public.store_purchases;
create policy store_purchases_write_service on public.store_purchases
  for all using (public.is_service_role()) with check (public.is_service_role());
