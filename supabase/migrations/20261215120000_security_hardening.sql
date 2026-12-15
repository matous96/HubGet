-- Zabezpečení databáze po bezpečnostní kontrole (prosinec 2026). Klíč „anon“ je veřejný, proto
-- pravidla platí i pro toho, kdo databázi volá přímo a ne přes HubGet:
--  1. Recenze – nejde je podepsat cizím jménem ani přesunout k jiné aplikaci, nejvýš 30 nových
--     hodnocení za den a 500 celkem na účet, skrytá recenze se smazáním a novým vložením
--     neobnoví, jména jako „HubGet“ nebo „Admin“ se nezobrazí.
--  2. Nahlášení – jen účet starší než 24 hodin, nejvýš 10 za den.
--  3. Snímky – schválený soubor nejde vyměnit za jiný, záznam jde smazat až po souborech.
--  4. Anonymní hlášení (spolehlivost verzí, žebříček instalací) – limit podle sítě, ne podle id,
--     které si volající vymyslí; id instalace je u každé aplikace jiné; strop velikosti tabulek.
--  5. Přílohy kontaktního formuláře – strop na účet a na den pro všechny.
--
-- Obnovení neprávem nahlášené recenze (správce HubGetu, SQL Editor) – další nahlášení se pak
-- ignorují, dokud autor text nezmění:
--   delete from public.review_reports where review_id = '<id recenze>';
--   update public.ratings set hidden = false, checked = true where id = '<id recenze>';
--
-- Spuštění: Supabase → SQL Editor → vložit celý soubor → Run (jednou). Na pořadí vůči migracím
-- community a review_helpful nezáleží.

-- Pomocné tabulky a funkce, ke kterým se přes API nikdo nedostane
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ── 1. Recenze ──────────────────────────────────────────────────────────

-- Recenzi zkontroloval správce HubGetu – další nahlášení ji neskryjí (do změny textu)
alter table public.ratings add column checked boolean not null default false;

-- Veřejné jméno autora: jako dřív (první slovo jména od poskytovatele, jinak přezdívka), jen
-- zkrácené a bez jmen, která by vypadala jako oficiální účet
create or replace function public.public_author_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select left(n.name, 40)
       from auth.identities i
      cross join lateral (
        select coalesce(
                 nullif(split_part(regexp_replace(btrim(coalesce(
                   nullif(i.identity_data ->> 'full_name', ''),
                   i.identity_data ->> 'name'
                 )), '\s+', ' ', 'g'), ' ', 1), ''),
                 nullif(i.identity_data ->> 'user_name', ''),
                 nullif(i.identity_data ->> 'preferred_username', '')
               ) as name
      ) n
      where i.user_id = p_user_id
        and i.provider in ('github', 'google')
        and n.name is not null
        and lower(regexp_replace(n.name, '[^[:alnum:]]', '', 'g')) !~ '^(hubget|unibox|admin|administrator|moderator|spravce|správce|support|podpora|official|oficialni|oficiální|system|microsoft)'
      order by i.last_sign_in_at desc nulls last
      limit 1),
    'Uživatel'
  );
$$;

-- Autor a aplikace recenze se po vložení nemění: jméno by se jinak vzalo podle podstrčeného účtu

create or replace function public.ratings_review_text()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.app_id := old.app_id;
  end if;
  new.title := nullif(btrim(new.title), '');
  new.body := nullif(btrim(new.body), '');
  if new.title is not null then
    new.author_name := public.public_author_name(new.user_id);
  end if;
  if tg_op = 'INSERT' or new.title is distinct from old.title or new.body is distinct from old.body then
    new.text_updated_at := case when new.title is null then null else now() end;
    new.checked := false;
  end if;
  return new;
end;
$$;

-- Skryté recenze, které autor smazal – nová recenze téže aplikace zůstane skrytá
create table private.hidden_reviews (
  user_id uuid not null references auth.users (id) on delete cascade,
  app_id  text not null,
  primary key (user_id, app_id)
);

create function private.ratings_before_delete()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (old.hidden or (select count(*) from public.review_reports rr where rr.review_id = old.id) >= public.review_report_limit())
     and exists (select 1 from auth.users u where u.id = old.user_id) then
    insert into private.hidden_reviews (user_id, app_id) values (old.user_id, old.app_id) on conflict do nothing;
  end if;
  return old;
end;
$$;
create trigger ratings_before_delete before delete on public.ratings
  for each row execute function private.ratings_before_delete();

-- Nejvýš 30 nových hodnocení za den a 500 celkem na účet (úprava vlastního jde vždycky)
create function private.ratings_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ratings:' || new.user_id, 0));
  if exists (select 1 from public.ratings r where r.user_id = new.user_id and r.app_id = new.app_id) then
    return new;
  end if;
  if (select count(*) from public.ratings r where r.user_id = new.user_id and r.created_at > now() - interval '1 day') >= 30
     or (select count(*) from public.ratings r where r.user_id = new.user_id) >= 500 then
    raise exception 'too many ratings' using errcode = 'P0001';
  end if;
  new.hidden := exists (select 1 from private.hidden_reviews h where h.user_id = new.user_id and h.app_id = new.app_id);
  return new;
end;
$$;
create trigger ratings_before_insert before insert on public.ratings
  for each row execute function private.ratings_before_insert();

-- Souhrny od nejhodnocenějších aplikací: API vrací omezený počet řádků a bez pořadí by
-- mohla skutečná hodnocení vypadnout
create or replace function public.rating_summaries(p_app_id text default null)
returns table (app_id text, average numeric, count integer, stars1 integer, stars2 integer, stars3 integer, stars4 integer, stars5 integer)
language sql stable security definer set search_path = ''
as $$
  select r.app_id, round(avg(r.rating), 2), count(*)::integer,
    (count(*) filter (where r.rating = 1))::integer, (count(*) filter (where r.rating = 2))::integer,
    (count(*) filter (where r.rating = 3))::integer, (count(*) filter (where r.rating = 4))::integer,
    (count(*) filter (where r.rating = 5))::integer
  from public.ratings r
  where p_app_id is null or r.app_id = p_app_id
  group by r.app_id
  order by count(*) desc, r.app_id;
$$;

-- ── 2. Nahlášení recenzí a snímků ───────────────────────────────────────

create function private.report_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if (select u.created_at from auth.users u where u.id = v_user) > now() - interval '24 hours' then
    raise exception 'account too new' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('reports:' || v_user, 0));
  if (select count(*) from public.review_reports r where r.reporter_id = v_user and r.created_at > now() - interval '1 day')
   + (select count(*) from public.app_screenshot_reports r where r.reporter_id = v_user and r.created_at > now() - interval '1 day') >= 10 then
    raise exception 'too many reports' using errcode = 'P0001';
  end if;
  if tg_table_name = 'review_reports' then
    if exists (select 1 from public.ratings r where r.id = new.review_id and r.checked) then
      return null;
    end if;
  end if;
  return new;
end;
$$;
create trigger review_reports_guard before insert on public.review_reports
  for each row execute function private.report_guard();
create trigger app_screenshot_reports_guard before insert on public.app_screenshot_reports
  for each row execute function private.report_guard();

-- ── 3. Snímky obrazovky ─────────────────────────────────────────────────

-- Soubor jde nahrát jen k čerstvému neschválenému záznamu – jinak by šel schválený snímek
-- smazat a na stejné místo nahrát jiný
create or replace function public.app_screenshot_file_owned(p_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_screenshots s
     where s.user_id = auth.uid()
       and (s.path = p_name or s.thumb_path = p_name)
       and (not s.approved or public.app_screenshot_auto_approve())
       and s.created_at > now() - interval '15 minutes'
  );
$$;

-- Záznam jde smazat až po souborech (tak to HubGet dělá) – jinak by soubory zůstaly v úložišti
create function public.app_screenshot_has_files(p_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.app_screenshots s
      join storage.objects o on o.bucket_id = 'app-screenshots' and o.name in (s.path, s.thumb_path)
     where s.id = p_id and s.user_id = auth.uid()
  );
$$;
revoke execute on function public.app_screenshot_has_files(uuid) from public, anon;
grant execute on function public.app_screenshot_has_files(uuid) to authenticated;

drop policy "app_screenshots: vlastní – smazání" on public.app_screenshots;
create policy "app_screenshots: vlastní – smazání" on public.app_screenshots
  for delete to authenticated using (
    (select auth.uid()) = user_id and not public.app_screenshot_has_files(id)
  );

-- ── 4. Anonymní hlášení ─────────────────────────────────────────────────

-- Limit podle sítě: ukládá se jen otisk IP adresy s náhodnou solí, která se další den smaže –
-- z otisku nejde adresa zjistit ani dny spojit. Nejvýš 3 instalace HubGetu a 300 hlášení z jedné
-- sítě za den. Bez adresy v hlavičce (API ji nepředalo) platí společný strop pro všechny.
create table private.report_salt (day date primary key, salt uuid not null default gen_random_uuid());
create table private.report_sources (
  day date not null default current_date,
  source text not null,
  reporter uuid not null,
  hits integer not null default 1,
  primary key (day, source, reporter)
);

create function private.accept_report(p_reporter uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_headers json := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json;
  v_ip inet;
  v_source text;
  v_reporters integer := 3;
  v_hits integer := 300;
begin
  begin
    v_ip := (v_headers ->> 'cf-connecting-ip')::inet;
  exception when others then
    v_ip := null;
  end;
  if v_ip is null then
    v_reporters := 200;
    v_hits := 5000;
  end if;
  -- IPv6: celá přidělená síť /64 je jeden zdroj
  if family(v_ip) = 6 then
    v_ip := set_masklen(v_ip, 64);
  end if;
  insert into private.report_salt (day) values (current_date) on conflict do nothing;
  if found then
    delete from private.report_salt s where s.day < current_date;
    delete from private.report_sources s where s.day < current_date;
  end if;
  select encode(sha256(convert_to(coalesce(host(network(v_ip)), 'unknown') || s.salt, 'UTF8')), 'hex')
    into v_source from private.report_salt s where s.day = current_date;
  perform pg_advisory_xact_lock(hashtextextended(v_source, 0));
  if (select count(*) from private.report_sources s where s.day = current_date and s.source = v_source and s.reporter <> p_reporter) >= v_reporters
     or (select coalesce(sum(s.hits), 0) from private.report_sources s where s.day = current_date and s.source = v_source) >= v_hits then
    raise exception 'too many reports' using errcode = 'P0001';
  end if;
  insert into private.report_sources (source, reporter) values (v_source, p_reporter)
  on conflict (day, source, reporter) do update set hits = private.report_sources.hits + 1;
end;
$$;
revoke execute on function private.accept_report(uuid) from public, anon, authenticated;

create or replace function public.report_update_outcome(p_source text, p_package_id text, p_version text, p_outcome text, p_reporter uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if pg_total_relation_size('public.update_reports') > 100 * 1024 * 1024 then
    raise exception 'too many reports' using errcode = 'P0001';
  end if;
  perform private.accept_report(p_reporter);
  insert into public.update_reports (source, package_id, version, outcome, reporter)
  values (p_source, p_package_id, p_version, p_outcome, p_reporter)
  on conflict (source, package_id, version, reporter)
  do update set outcome = excluded.outcome, updated_at = now();
end;
$$;

-- Id instalace HubGetu je v tabulce u každé aplikace jiné – nejde z ní složit seznam aplikací
-- jednoho počítače. Dosavadní záznamy se převedou.
update public.install_reports set reporter = md5(reporter::text || '|' || app_id)::uuid;

create or replace function public.report_install(p_app_id text, p_reporter uuid)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  if pg_total_relation_size('public.install_reports') > 50 * 1024 * 1024 then
    raise exception 'too many reports' using errcode = 'P0001';
  end if;
  perform private.accept_report(p_reporter);
  insert into public.install_reports (app_id, reporter) values (p_app_id, md5(p_reporter::text || '|' || p_app_id)::uuid)
  on conflict (app_id, reporter) do update set day = current_date, updated_at = now();
end;
$$;

-- Stejný výsledek jako dřív, jen přes index (bez procházení celé tabulky)
create or replace function public.update_reliability(p_keys text[])
returns table (source text, package_id text, version text, reports integer, failed integer, rolled_back integer)
language sql stable security definer set search_path = ''
as $$
  select r.source, r.package_id, r.version, count(*)::integer,
    (count(*) filter (where r.outcome = 'failed'))::integer,
    (count(*) filter (where r.outcome = 'rolledBack'))::integer
  from (select distinct k from unnest(p_keys[1:500]) as u (k)) q
  join public.update_reports r
    on r.source = split_part(q.k, '|', 1)
   and r.package_id = split_part(q.k, '|', 2)
   and r.version = split_part(q.k, '|', 3)
  group by r.source, r.package_id, r.version
  having count(*) >= 5;
$$;

-- ── 5. Přílohy kontaktního formuláře ────────────────────────────────────

-- Vedle 15 snímků za den na účet i nejvýš 60 na účet celkem a 150 za den pro všechny
create or replace function public.contact_attachments_before_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.user_id := auth.uid();
  if new.user_id is null then
    raise exception 'Snímek ke zprávě může přiložit jen přihlášený uživatel' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('contact_attachments:' || new.user_id));
  if (select count(*) from public.contact_attachments
       where user_id = new.user_id and created_at > now() - interval '24 hours') >= 15
     or (select count(*) from public.contact_attachments where user_id = new.user_id) >= 60
     or (select count(*) from public.contact_attachments where created_at > now() - interval '24 hours') >= 150 then
    raise exception 'Víc snímků teď přiložit nejde' using errcode = '23514';
  end if;
  new.path := new.id || '.webp';
  new.created_at := now();
  return new;
end;
$$;

-- ── Dosavadní jména autorů podle nových pravidel ────────────────────────

-- Bez spouštěčů, ať se neposune čas změny hlasu (jako v migraci author_first_name)
alter table public.ratings disable trigger user;
update public.ratings
   set author_name = public.public_author_name(user_id)
 where author_name is not null;
alter table public.ratings enable trigger user;

update public.app_screenshots
   set author_name = public.public_author_name(user_id);
