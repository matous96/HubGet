-- „Byla tato recenze užitečná?“ (jako Google Play a App Store) a Moje recenze.
--
-- Pravidla:
--  - hlasovat může jen přihlášený uživatel, u cizí viditelné recenze a jen jednou
--    (druhé kliknutí hlas vezme zpět),
--  - kdo hlasoval, není veřejné – funkce vrací jen počty a jestli hlasoval sám uživatel,
--  - změnou nebo smazáním textu recenze se její hlasy smažou – lidé hlasovali o jiném textu
--    (změna samotných hvězdiček hlasy nechá),
--  - řazení „Nejužitečnější“ vrací app_reviews_helpful() – stejné recenze jako
--    app_reviews() (skryté a nahlášené vidí jen autor), jen v pořadí podle hlasů,
--  - my_review_status() vrátí u vlastních recenzí počet hlasů a jestli je recenze pro
--    ostatní skrytá (správcem nebo po nahlášeních) – stránka Moje recenze.
--
-- Zápis jde jen přes funkce níže (security definer); tabulka sama přístupná není.
--
-- Spuštění: Supabase → SQL Editor → vložit celý soubor → Run (jednou, po migraci reviews).

create table public.review_votes (
  review_id  uuid        not null references public.ratings (id) on delete cascade,
  voter_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, voter_id)
);

comment on table public.review_votes is 'Hlasy „Užitečná recenze“: 1 uživatel = 1 hlas u recenze.';

alter table public.review_votes enable row level security;
revoke all on public.review_votes from anon, authenticated;

-- Je recenze viditelná pro ostatní (stejné podmínky jako app_reviews)?
create function public.review_is_public(p_review_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.ratings r
     where r.id = p_review_id
       and r.title is not null
       and not r.hidden
       and (select count(*) from public.review_reports rr where rr.review_id = r.id) < public.review_report_limit()
  );
$$;

revoke execute on function public.review_is_public(uuid) from public, anon, authenticated;

-- Smazaný text recenze = smazané hlasy (jinak by se vrátily u úplně jiné nové recenze)
create function public.review_votes_reset()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.review_votes where review_id = new.id;
  return null;
end;
$$;

revoke execute on function public.review_votes_reset() from public, anon, authenticated;

create trigger ratings_review_votes_reset
  after update on public.ratings
  for each row
  when (old.title is distinct from new.title or old.body is distinct from new.body)
  execute function public.review_votes_reset();

-- Hlas „Užitečná“ / jeho zrušení. Vrátí, jestli uživatel teď hlasuje.
create function public.toggle_review_helpful(p_review_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Hlasovat může jen přihlášený uživatel' using errcode = '42501';
  end if;
  delete from public.review_votes where review_id = p_review_id and voter_id = uid;
  if found then
    return false;
  end if;
  if not public.review_is_public(p_review_id) then
    raise exception 'Recenze neexistuje' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.ratings r where r.id = p_review_id and r.user_id = uid) then
    raise exception 'U vlastní recenze hlasovat nejde' using errcode = '42501';
  end if;
  -- Souběžné kliknutí (dvě okna) – druhý hlas nic nezmění
  insert into public.review_votes (review_id, voter_id) values (p_review_id, uid) on conflict do nothing;
  return true;
end;
$$;

revoke execute on function public.toggle_review_helpful(uuid) from public, anon;
grant execute on function public.toggle_review_helpful(uuid) to authenticated;

-- Hlasy u recenzí aplikace: počet a jestli hlasoval přihlášený uživatel (bez hlasujících).
-- Jen u recenzí, které uživatel vidí (veřejné a vlastní).
create function public.review_helpful_of(p_app_id text)
returns table (review_id uuid, helpful integer, voted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    v.review_id,
    count(*)::integer,
    coalesce(bool_or(v.voter_id = auth.uid()), false)
  from public.review_votes v
  join public.ratings r on r.id = v.review_id
  where r.app_id = p_app_id
    and r.title is not null
    and (r.user_id = auth.uid() or public.review_is_public(r.id))
  group by v.review_id;
$$;

revoke execute on function public.review_helpful_of(text) from public;
grant execute on function public.review_helpful_of(text) to anon, authenticated;

-- Recenze aplikace od nejužitečnější (pak nejnovější). Sloupce a viditelnost jako app_reviews().
create function public.app_reviews_helpful(p_app_id text, p_limit integer default 20, p_offset integer default 0)
returns table (
  id         uuid,
  rating     smallint,
  title      text,
  body       text,
  author     text,
  updated_at timestamptz,
  mine       boolean,
  reported   boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    r.rating,
    r.title,
    r.body,
    coalesce(r.author_name, ''),
    r.text_updated_at,
    r.user_id = auth.uid(),
    exists (select 1 from public.review_reports rr where rr.review_id = r.id and rr.reporter_id = auth.uid())
  from public.ratings r
  where r.app_id = p_app_id
    and r.title is not null
    and (
      r.user_id = auth.uid()
      or (not r.hidden and (select count(*) from public.review_reports rr where rr.review_id = r.id) < public.review_report_limit())
    )
  order by (select count(*) from public.review_votes v where v.review_id = r.id) desc, r.text_updated_at desc
  limit least(greatest(p_limit, 1), 50)
  offset greatest(p_offset, 0);
$$;

revoke execute on function public.app_reviews_helpful(text, integer, integer) from public;
grant execute on function public.app_reviews_helpful(text, integer, integer) to anon, authenticated;

-- Vlastní recenze přihlášeného uživatele (Moje recenze): počet hlasů a jestli ji ostatní
-- nevidí (skrytá správcem nebo po nahlášeních – kolik nahlášení, autor sám nezjistí).
create function public.my_review_status()
returns table (review_id uuid, helpful integer, hidden boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    r.id,
    (select count(*) from public.review_votes v where v.review_id = r.id)::integer,
    not public.review_is_public(r.id)
  from public.ratings r
  where r.user_id = auth.uid()
    and r.title is not null;
$$;

revoke execute on function public.my_review_status() from public, anon;
grant execute on function public.my_review_status() to authenticated;
