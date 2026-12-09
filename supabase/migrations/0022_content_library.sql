-- ═══════════════════════════════════════════════════════════════════════
--  0022_content_library.sql — فاز ۱: کتابخانهٔ محتوا
--
--  محتوا از «تولید مدل» جدا میشود: هر آیتم کد پایدار دارد، هر نسخه چرخهٔ
--  عمر خودش را دارد و فقط نسخهٔ `published` به درس میرسد.
--  منبع اولیه lexicon است (Longman) — از پیش بازبینی‌شده، پس نسخهٔ واردشده
--  مستقیماً `published` میشود و تغییرناپذیر است.
-- ═══════════════════════════════════════════════════════════════════════

create table if not exists public.content_items (
  id              uuid primary key default gen_random_uuid(),
  stable_code     text not null unique,
  type            text not null check (type in ('WORD','PATTERN','EXERCISE','DIALOGUE','PLACEMENT_Q')),
  language        text not null default 'en',
  cefr            text,
  frequency_rank  int,
  prerequisites   jsonb not null default '[]'::jsonb,
  tags            text[] not null default '{}',
  lexicon_sense_id uuid references public.lexicon_senses(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists content_items_lang_cefr_idx
  on public.content_items (language, cefr, frequency_rank);

create table if not exists public.content_variants (
  id            uuid primary key default gen_random_uuid(),
  item_id       uuid not null references public.content_items(id) on delete cascade,
  version       int not null check (version > 0),
  status        text not null default 'draft'
    check (status in ('draft','validating','approved','published','deprecated','blocked')),
  payload       jsonb not null,
  fingerprint   text not null,
  audio_url     text,
  reviewed_by   uuid references public.users(id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now(),

  unique (item_id, version),
  unique (item_id, fingerprint)
);

create index if not exists content_variants_servable_idx
  on public.content_variants (item_id) where status = 'published';

create table if not exists public.content_reviews (
  id          uuid primary key default gen_random_uuid(),
  variant_id  uuid not null references public.content_variants(id) on delete cascade,
  reviewer_id uuid not null references public.users(id) on delete restrict,
  decision    text not null check (decision in ('approved','blocked')),
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists content_reviews_variant_idx
  on public.content_reviews (variant_id, created_at desc);

alter table public.content_items    enable row level security;
alter table public.content_variants enable row level security;
alter table public.content_reviews  enable row level security;

drop policy if exists content_items_service on public.content_items;
create policy content_items_service on public.content_items
  for all using (public.is_service_role()) with check (public.is_service_role());
drop policy if exists content_variants_service on public.content_variants;
create policy content_variants_service on public.content_variants
  for all using (public.is_service_role()) with check (public.is_service_role());
drop policy if exists content_reviews_service on public.content_reviews;
create policy content_reviews_service on public.content_reviews
  for all using (public.is_service_role()) with check (public.is_service_role());

-- ── وارد کردن از lexicon ─────────────────────────────────────────────
-- حداقل ۵ مثال لازم است تا `validateItemContent` RTL قبول کند.
create or replace function public.import_lexicon_to_content(p_limit int default 100)
returns table(items_imported int, variants_imported int)
language plpgsql
as $$
declare
  rec record;
  v_item uuid;
  v_payload jsonb;
  v_items int := 0;
  v_variants int := 0;
begin
  for rec in
    select
      w.id as word_id,
      w.language,
      w.word_norm,
      e.id as entry_id,
      e.entry_number,
      e.part_of_speech,
      e.cefr_level,
      s.id as sense_id,
      s.sense_number,
      s.definition_en,
      s.meaning_fa,
      s.examples
    from public.lexicon_senses s
    join public.lexicon_entries e on e.id = s.entry_id
    join public.lexicon_words w on w.id = e.word_id
    where w.language = 'en'
      and s.meaning_fa is not null
      and length(btrim(s.meaning_fa)) > 0
      and jsonb_typeof(s.examples) = 'array'
      and jsonb_array_length(s.examples) >= 5
      -- ⚠️ `validateItemContent` جملههای تکراری را رد میکند. حداقل ۵ جملهٔ
      -- متفاوت و غیرخالی را قبل از درج تضمین میکنیم تا نسخهٔ published
      -- هرگز نامعتبر نباشد.
      and (
        select count(distinct nullif(btrim(ex ->> 'sentence'), ''))
        from jsonb_array_elements(s.examples) ex
      ) >= 5
    order by w.word_norm, e.entry_number, s.sense_number
    limit greatest(1, least(p_limit, 1000))
  loop
    -- ⚠️ PL/pgSQL متغیرها بین تکرارها حفظ میشوند. بدون ریست کردن، وقتی
    -- `on conflict do nothing` رد میشود، v_item از دور قبل استفاده میشود
    -- و نسخه به آیتم اشتباهی وصل میخورد.
    v_item := null;

    insert into public.content_items (
      stable_code, type, language, cefr, lexicon_sense_id, tags
    ) values (
      rec.language || ':' || rec.word_norm || ':' || rec.entry_number || ':' || rec.sense_number,
      'WORD',
      rec.language,
      rec.cefr_level,
      rec.sense_id,
      array_remove(array[rec.part_of_speech], null)
    )
    on conflict (stable_code) do nothing
    returning id into v_item;

    if v_item is null then
      continue;
    end if;

    select jsonb_build_object(
      'explanation', coalesce(nullif(rec.definition_en, ''), rec.meaning_fa),
      'meaningFa', rec.meaning_fa,
      'examples', (
        select jsonb_agg(jsonb_build_object(
          'text', x.ex ->> 'sentence',
          'gloss', x.ex -> 'translation',
          'context', x.ex -> 'audio_url'
        ))
        from (
          select distinct on (ex ->> 'sentence') ex
          from jsonb_array_elements(rec.examples) ex
          where ex ->> 'sentence' is not null
            and length(btrim(ex ->> 'sentence')) > 0
          order by ex ->> 'sentence'
          limit 5
        ) x
      ),
      'exercises', '[]'::jsonb
    ) into v_payload;

    insert into public.content_variants (
      item_id, version, status, payload, fingerprint, reviewed_at
    ) values (
      v_item,
      1,
      'published',
      v_payload,
      md5(v_payload::text),
      now()
    )
    on conflict (item_id, fingerprint) do nothing;

    if found then
      v_variants := v_variants + 1;
    end if;
    v_items := v_items + 1;
  end loop;

  return query select v_items, v_variants;
end $$;
