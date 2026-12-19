-- Mörderspiel – Datenbank für Supabase.
--
-- Der ganze Spielstand liegt hier: Anmeldung, Mordkette, PINs, Morde.
-- Die Tabellen sind für den Browser komplett gesperrt (RLS an, keine Policies,
-- keine Rechte). Der Browser darf nur die Funktionen unten aufrufen, die
-- jeweils das Token der Spielleitung bzw. des Gastes prüfen.
-- Wichtig, weil die Spielleitung mitspielt: Keine Funktion verrät während des
-- Spiels, wer wen jagt. Die Mordkette gibt es erst nach Spielende.
--
-- Einspielen: Supabase → SQL Editor → diese Datei einfügen → Run.
-- Mehrfaches Einspielen ist möglich (alles mit "if not exists" / "or replace").

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.moerder_runden (
  id          uuid primary key default gen_random_uuid(),
  admin_pw    text not null,
  titel       text not null default '' check (char_length(titel) <= 60),
  phase       text not null default 'anmeldung' check (phase in ('anmeldung', 'laeuft', 'beendet')),
  gestartet   timestamptz,
  beendet     timestamptz,
  erstellt    timestamptz not null default now()
);

create table if not exists public.moerder_admin_sitzungen (
  token_hash  text primary key,
  runde_id    uuid not null references public.moerder_runden(id) on delete cascade,
  erstellt    timestamptz not null default now()
);

create table if not exists public.moerder_gaeste (
  id            uuid primary key default gen_random_uuid(),
  runde_id      uuid not null references public.moerder_runden(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  pw_hash       text not null,
  token_hash    text not null,
  -- dabei: angemeldet, Spiel noch nicht gestartet; lebt; tot; gegangen; sieger
  status        text not null default 'dabei' check (status in ('dabei', 'lebt', 'tot', 'gegangen', 'sieger')),
  ziel_id       uuid references public.moerder_gaeste(id) on delete set null,
  pin           text check (pin ~ '^[0-9]{4}$'),
  kills         integer not null default 0,
  raus_um       timestamptz,
  hinweis       text,
  fehlversuche  integer not null default 0,
  gesperrt_bis  timestamptz,
  erstellt      timestamptz not null default now()
);
create unique index if not exists moerder_gaeste_name_idx on public.moerder_gaeste (runde_id, lower(name));
create index if not exists moerder_gaeste_runde_idx on public.moerder_gaeste (runde_id);

create table if not exists public.moerder_ereignisse (
  id        bigint generated always as identity primary key,
  runde_id  uuid not null references public.moerder_runden(id) on delete cascade,
  zeit      timestamptz not null default now(),
  art       text not null check (art in ('mord', 'gegangen')),
  taeter    text,           -- Name (bei „gegangen“ leer)
  opfer     text not null   -- Name
);
create index if not exists moerder_ereignisse_runde_idx on public.moerder_ereignisse (runde_id, zeit);

alter table public.moerder_runden enable row level security;
alter table public.moerder_admin_sitzungen enable row level security;
alter table public.moerder_gaeste enable row level security;
alter table public.moerder_ereignisse enable row level security;
revoke all on public.moerder_runden, public.moerder_admin_sitzungen, public.moerder_gaeste, public.moerder_ereignisse from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Interne Helfer (nicht für den Browser)
-- ---------------------------------------------------------------------------
create or replace function public.moerder_sha(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(p, ''), 'UTF8')), 'hex')
$$;

create or replace function public.moerder_ist_admin(p_runde uuid, p_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.moerder_admin_sitzungen s
                 where s.runde_id = p_runde and s.token_hash = public.moerder_sha(p_token))
$$;

create or replace function public.moerder_neues_token() returns text
language sql volatile set search_path = '' as $$
  select encode(extensions.gen_random_bytes(18), 'hex')
$$;

-- Gast scheidet aus (Mord oder gegangen). Sein Jäger übernimmt sein Ziel.
-- Bleibt nur noch einer übrig, hat er gewonnen und das Spiel endet.
create or replace function public.moerder_ausscheiden(p_opfer uuid, p_art text, p_taeter uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_opfer public.moerder_gaeste;
  v_jaeger public.moerder_gaeste;
  v_neues_ziel public.moerder_gaeste;
  v_lebend integer;
begin
  select * into v_opfer from public.moerder_gaeste g where g.id = p_opfer for update;
  select * into v_jaeger from public.moerder_gaeste g where g.ziel_id = p_opfer and g.status = 'lebt' for update;
  select * into v_neues_ziel from public.moerder_gaeste g where g.id = v_opfer.ziel_id;

  update public.moerder_gaeste g
  set status = case when p_art = 'mord' then 'tot' else 'gegangen' end,
      ziel_id = null, raus_um = now(), hinweis = null
  where g.id = p_opfer;

  insert into public.moerder_ereignisse (runde_id, art, taeter, opfer)
  values (v_opfer.runde_id, p_art,
          (select g.name from public.moerder_gaeste g where g.id = p_taeter), v_opfer.name);

  if v_jaeger.id is not null then
    if v_neues_ziel.id = v_jaeger.id then
      -- Kreis geschlossen: der Jäger ist der Letzte
      update public.moerder_gaeste g
      set status = 'sieger', ziel_id = null,
          kills = g.kills + case when p_art = 'mord' then 1 else 0 end,
          hinweis = case when p_art = 'gegangen' then v_opfer.name || ' hat die Party verlassen.' end
      where g.id = v_jaeger.id;
    else
      update public.moerder_gaeste g
      set ziel_id = v_neues_ziel.id,
          kills = g.kills + case when p_art = 'mord' then 1 else 0 end,
          hinweis = case when p_art = 'gegangen'
                         then v_opfer.name || ' hat die Party verlassen. Du hast ein neues Ziel.' end
      where g.id = v_jaeger.id;
    end if;
  end if;

  select count(*) into v_lebend from public.moerder_gaeste g
  where g.runde_id = v_opfer.runde_id and g.status in ('lebt', 'sieger');
  if v_lebend <= 1 then
    update public.moerder_gaeste g set status = 'sieger', ziel_id = null
    where g.runde_id = v_opfer.runde_id and g.status = 'lebt';
    update public.moerder_runden r set phase = 'beendet', beendet = now() where r.id = v_opfer.runde_id;
  end if;
end $$;

revoke all on function public.moerder_sha(text) from public, anon, authenticated;
revoke all on function public.moerder_ist_admin(uuid, text) from public, anon, authenticated;
revoke all on function public.moerder_neues_token() from public, anon, authenticated;
revoke all on function public.moerder_ausscheiden(uuid, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Spielleitung
-- ---------------------------------------------------------------------------

-- Neues Spiel mit Admin-Passwort anlegen. Gibt Runden-ID und Sitzungs-Token zurück.
create or replace function public.moerder_runde_anlegen(p_passwort text, p_titel text)
returns table (runde uuid, token text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_token text := public.moerder_neues_token();
begin
  if char_length(coalesce(p_passwort, '')) < 6 or char_length(p_passwort) > 72 then raise exception 'admin_passwort_ungueltig'; end if;
  delete from public.moerder_runden r where r.erstellt < now() - interval '14 days';
  if (select count(*) from public.moerder_runden) >= 200 then raise exception 'zu_viele_runden'; end if;
  insert into public.moerder_runden (admin_pw, titel)
  values (extensions.crypt(p_passwort, extensions.gen_salt('bf', 8)), left(trim(coalesce(p_titel, '')), 60))
  returning id into v_id;
  insert into public.moerder_admin_sitzungen (token_hash, runde_id) values (public.moerder_sha(v_token), v_id);
  return query select v_id, v_token;
end $$;

-- Mit dem Admin-Passwort auf einem (weiteren) Gerät anmelden: neuestes Spiel mit diesem Passwort.
create or replace function public.moerder_admin_login(p_passwort text)
returns table (runde uuid, token text, titel text)
language plpgsql security definer set search_path = '' as $$
declare
  v_runde public.moerder_runden;
  v_token text := public.moerder_neues_token();
begin
  delete from public.moerder_runden r where r.erstellt < now() - interval '14 days';
  select * into v_runde from public.moerder_runden r
  where r.admin_pw = extensions.crypt(coalesce(p_passwort, ''), r.admin_pw)
  order by r.erstellt desc limit 1;
  if not found then raise exception 'admin_falsch'; end if;
  insert into public.moerder_admin_sitzungen (token_hash, runde_id) values (public.moerder_sha(v_token), v_runde.id);
  return query select v_runde.id, v_token, v_runde.titel;
end $$;

-- Cockpit: alles, was die Spielleitung sehen darf, als JSON.
-- Während des Spiels: wer lebt, wer raus ist, Zahlen. Nie, wer wen jagt.
-- Nach dem Spiel zusätzlich: Ranking und Mordkette.
create or replace function public.moerder_cockpit(p_runde uuid, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_runde public.moerder_runden;
  v_out jsonb;
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  select * into v_runde from public.moerder_runden r where r.id = p_runde;
  v_out := jsonb_build_object(
    'jetzt', now(),
    'titel', v_runde.titel,
    'phase', v_runde.phase,
    'gestartet', v_runde.gestartet,
    'beendet', v_runde.beendet,
    'gaeste', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'status', g.status, 'raus_um', g.raus_um)
                       order by g.erstellt)
      from public.moerder_gaeste g where g.runde_id = p_runde), '[]'::jsonb),
    'morde', (select count(*) from public.moerder_ereignisse e where e.runde_id = p_runde and e.art = 'mord'),
    'letzter_mord', (select max(e.zeit) from public.moerder_ereignisse e where e.runde_id = p_runde and e.art = 'mord')
  );
  if v_runde.phase = 'beendet' then
    v_out := v_out || jsonb_build_object(
      'ranking', coalesce((
        select jsonb_agg(jsonb_build_object('name', g.name, 'kills', g.kills, 'status', g.status, 'raus_um', g.raus_um)
                         order by (g.status = 'sieger') desc, g.kills desc, g.raus_um desc nulls first, g.name)
        from public.moerder_gaeste g where g.runde_id = p_runde and g.status <> 'dabei'), '[]'::jsonb),
      'kette', coalesce((
        select jsonb_agg(jsonb_build_object('zeit', e.zeit, 'art', e.art, 'taeter', e.taeter, 'opfer', e.opfer) order by e.zeit, e.id)
        from public.moerder_ereignisse e where e.runde_id = p_runde), '[]'::jsonb));
  end if;
  return v_out;
end $$;

-- Vor dem Start: Gast entfernen
create or replace function public.moerder_gast_entfernen(p_runde uuid, p_token text, p_gast uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  if (select r.phase from public.moerder_runden r where r.id = p_runde) <> 'anmeldung' then raise exception 'spiel_laeuft'; end if;
  delete from public.moerder_gaeste g where g.id = p_gast and g.runde_id = p_runde;
end $$;

-- „Mörder zuteilen“: zufälliger Kreis durch alle Angemeldeten, jeder bekommt eine eigene 4-stellige PIN.
create or replace function public.moerder_spiel_starten(p_runde uuid, p_token text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_n integer;
  v_pins text[] := '{}';
  v_pin text;
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  perform 1 from public.moerder_runden r where r.id = p_runde and r.phase = 'anmeldung' for update;
  if not found then raise exception 'spiel_laeuft'; end if;
  select array_agg(g.id order by pg_catalog.gen_random_uuid()) into v_ids
  from public.moerder_gaeste g where g.runde_id = p_runde;
  v_n := coalesce(array_length(v_ids, 1), 0);
  if v_n < 3 then raise exception 'zu_wenige'; end if;
  for i in 1..v_n loop
    loop
      v_pin := lpad((('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::integer % 10000)::text, 4, '0');
      exit when not (v_pin = any(v_pins));
    end loop;
    v_pins := v_pins || v_pin;
    update public.moerder_gaeste g
    set status = 'lebt', ziel_id = v_ids[(i % v_n) + 1], pin = v_pin, kills = 0, raus_um = null,
        hinweis = null, fehlversuche = 0, gesperrt_bis = null
    where g.id = v_ids[i];
  end loop;
  delete from public.moerder_ereignisse e where e.runde_id = p_runde;
  update public.moerder_runden r set phase = 'laeuft', gestartet = now(), beendet = null where r.id = p_runde;
  return v_n;
end $$;

-- Gast hat die Party verlassen (von der Spielleitung gemeldet)
create or replace function public.moerder_admin_gegangen(p_runde uuid, p_token text, p_gast uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  perform 1 from public.moerder_runden r where r.id = p_runde and r.phase = 'laeuft' for update;
  if not found then raise exception 'spiel_laeuft_nicht'; end if;
  if not exists (select 1 from public.moerder_gaeste g where g.id = p_gast and g.runde_id = p_runde and g.status = 'lebt') then
    raise exception 'gast_nicht_im_spiel';
  end if;
  perform public.moerder_ausscheiden(p_gast, 'gegangen', null);
end $$;

-- Party ist vorbei, bevor einer übrig ist: Spiel beenden (Ranking nach Morden)
create or replace function public.moerder_spiel_beenden(p_runde uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  update public.moerder_runden r set phase = 'beendet', beendet = now() where r.id = p_runde and r.phase = 'laeuft';
end $$;

-- Zurück zur Anmeldung (z. B. Nachzügler, dann neu zuteilen). Alle Aufträge verfallen.
create or replace function public.moerder_zur_anmeldung(p_runde uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  update public.moerder_gaeste g
  set status = 'dabei', ziel_id = null, pin = null, kills = 0, raus_um = null, hinweis = null, fehlversuche = 0, gesperrt_bis = null
  where g.runde_id = p_runde;
  delete from public.moerder_ereignisse e where e.runde_id = p_runde;
  update public.moerder_runden r set phase = 'anmeldung', gestartet = null, beendet = null where r.id = p_runde;
end $$;

-- Datenschutz: das ganze Spiel mit allen Gästen, Passwörtern und Ereignissen löschen
create or replace function public.moerder_runde_loeschen(p_runde uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.moerder_ist_admin(p_runde, p_token) then raise exception 'kein_zugriff'; end if;
  delete from public.moerder_runden r where r.id = p_runde;
end $$;

-- ---------------------------------------------------------------------------
-- Gäste
-- ---------------------------------------------------------------------------

-- Titel und Phase eines Spiels (für die Anmeldeseite)
create or replace function public.moerder_runde_info(p_runde uuid)
returns table (titel text, phase text)
language plpgsql security definer set search_path = '' as $$
begin
  -- Datenschutz: Spiele, die älter als 14 Tage sind, bei jeder Nutzung aufräumen
  delete from public.moerder_runden r where r.erstellt < now() - interval '14 days';
  return query select r.titel, r.phase from public.moerder_runden r where r.id = p_runde;
end $$;

-- Anmelden, oder mit gleichem Namen + Passwort wieder einloggen (auch auf neuem Handy).
create or replace function public.moerder_anmelden(p_runde uuid, p_name text, p_passwort text)
returns table (id uuid, token text, name text)
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_runde public.moerder_runden;
  v_gast public.moerder_gaeste;
  v_token text := public.moerder_neues_token();
begin
  if char_length(v_name) < 1 or char_length(v_name) > 40 then raise exception 'name_ungueltig'; end if;
  if char_length(coalesce(p_passwort, '')) < 4 or char_length(p_passwort) > 72 then raise exception 'passwort_ungueltig'; end if;
  select * into v_runde from public.moerder_runden r where r.id = p_runde;
  if not found then raise exception 'runde_unbekannt'; end if;

  select * into v_gast from public.moerder_gaeste g where g.runde_id = p_runde and lower(g.name) = lower(v_name);
  if found then
    if v_gast.pw_hash <> extensions.crypt(p_passwort, v_gast.pw_hash) then raise exception 'name_vergeben'; end if;
    update public.moerder_gaeste g set token_hash = public.moerder_sha(v_token) where g.id = v_gast.id;
    return query select v_gast.id, v_token, v_gast.name;
    return;
  end if;

  if v_runde.phase <> 'anmeldung' then raise exception 'anmeldung_geschlossen'; end if;
  if (select count(*) from public.moerder_gaeste g where g.runde_id = p_runde) >= 60 then raise exception 'runde_voll'; end if;
  insert into public.moerder_gaeste (runde_id, name, pw_hash, token_hash)
  values (p_runde, v_name, extensions.crypt(p_passwort, extensions.gen_salt('bf', 8)), public.moerder_sha(v_token))
  returning moerder_gaeste.id into v_gast.id;
  return query select v_gast.id, v_token, v_name;
end $$;

-- Eigener Stand: Phase, Status, aktuelles Ziel, eigene PIN, Hinweise.
-- Nach Spielende zusätzlich das Ranking.
create or replace function public.moerder_mein_status(p_gast uuid, p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_gast public.moerder_gaeste;
  v_runde public.moerder_runden;
  v_out jsonb;
begin
  select * into v_gast from public.moerder_gaeste g where g.id = p_gast and g.token_hash = public.moerder_sha(p_token);
  if not found then return null; end if;
  select * into v_runde from public.moerder_runden r where r.id = v_gast.runde_id;
  v_out := jsonb_build_object(
    'name', v_gast.name,
    'titel', v_runde.titel,
    'phase', v_runde.phase,
    'status', v_gast.status,
    'ziel', (select z.name from public.moerder_gaeste z where z.id = v_gast.ziel_id),
    'pin', case when v_gast.status = 'lebt' then v_gast.pin end,
    'kills', v_gast.kills,
    'hinweis', v_gast.hinweis,
    'gesperrt_bis', v_gast.gesperrt_bis,
    'gesamt', (select count(*) from public.moerder_gaeste g where g.runde_id = v_gast.runde_id and g.status <> 'dabei'),
    'lebend', (select count(*) from public.moerder_gaeste g where g.runde_id = v_gast.runde_id and g.status in ('lebt', 'sieger'))
  );
  if v_runde.phase = 'beendet' then
    v_out := v_out || jsonb_build_object(
      'jetzt', now(),
      'gestartet', v_runde.gestartet,
      'beendet', v_runde.beendet,
      'raus_um', v_gast.raus_um,
      'ranking', coalesce((
        select jsonb_agg(jsonb_build_object('name', g.name, 'kills', g.kills, 'status', g.status, 'raus_um', g.raus_um)
                         order by (g.status = 'sieger') desc, g.kills desc, g.raus_um desc nulls first, g.name)
        from public.moerder_gaeste g where g.runde_id = v_gast.runde_id and g.status <> 'dabei'), '[]'::jsonb),
      'kette', coalesce((
        select jsonb_agg(jsonb_build_object('zeit', e.zeit, 'art', e.art, 'taeter', e.taeter, 'opfer', e.opfer) order by e.zeit, e.id)
        from public.moerder_ereignisse e where e.runde_id = v_gast.runde_id), '[]'::jsonb));
  end if;
  return v_out;
end $$;

-- Mord melden: der Mörder tippt die PIN seines Opfers ein.
-- Ergebnis: {ergebnis: 'mord'|'sieg', opfer, neues_ziel}
create or replace function public.moerder_mord(p_gast uuid, p_token text, p_pin text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_gast public.moerder_gaeste;
  v_opfer public.moerder_gaeste;
  v_neu text;
begin
  select * into v_gast from public.moerder_gaeste g where g.id = p_gast and g.token_hash = public.moerder_sha(p_token) for update;
  if not found then raise exception 'nicht_angemeldet'; end if;
  perform 1 from public.moerder_runden r where r.id = v_gast.runde_id and r.phase = 'laeuft' for update;
  if not found then raise exception 'spiel_laeuft_nicht'; end if;
  if v_gast.status <> 'lebt' then raise exception 'nicht_im_spiel'; end if;
  if v_gast.gesperrt_bis is not null and v_gast.gesperrt_bis > now() then raise exception 'gesperrt'; end if;

  select * into v_opfer from public.moerder_gaeste g where g.id = v_gast.ziel_id;
  if v_opfer.pin is distinct from regexp_replace(coalesce(p_pin, ''), '[^0-9]', '', 'g') then
    update public.moerder_gaeste g
    set fehlversuche = case when g.fehlversuche + 1 >= 3 then 0 else g.fehlversuche + 1 end,
        gesperrt_bis = case when g.fehlversuche + 1 >= 3 then now() + interval '1 minute' else g.gesperrt_bis end
    where g.id = v_gast.id;
    -- Fehlversuch speichern, dann Fehler melden (ohne die Änderung zurückzurollen)
    return jsonb_build_object('ergebnis', 'falsch', 'ziel', v_opfer.name,
                              'gesperrt', (select coalesce(g.gesperrt_bis > now(), false) from public.moerder_gaeste g where g.id = v_gast.id));
  end if;

  update public.moerder_gaeste g set fehlversuche = 0, hinweis = null where g.id = v_gast.id;
  perform public.moerder_ausscheiden(v_opfer.id, 'mord', v_gast.id);
  select g.status, (select z.name from public.moerder_gaeste z where z.id = g.ziel_id) into v_gast.status, v_neu
  from public.moerder_gaeste g where g.id = v_gast.id;
  return jsonb_build_object('ergebnis', case when v_gast.status = 'sieger' then 'sieg' else 'mord' end,
                            'opfer', v_opfer.name, 'neues_ziel', v_neu);
end $$;

-- Gast geht nach Hause: scheidet aus, sein Mörder übernimmt sein Ziel
create or replace function public.moerder_ich_gehe(p_gast uuid, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_gast public.moerder_gaeste;
begin
  select * into v_gast from public.moerder_gaeste g where g.id = p_gast and g.token_hash = public.moerder_sha(p_token);
  if not found then raise exception 'nicht_angemeldet'; end if;
  perform 1 from public.moerder_runden r where r.id = v_gast.runde_id and r.phase = 'laeuft' for update;
  if not found then raise exception 'spiel_laeuft_nicht'; end if;
  if v_gast.status <> 'lebt' then raise exception 'nicht_im_spiel'; end if;
  perform public.moerder_ausscheiden(v_gast.id, 'gegangen', null);
end $$;

-- Hinweis („… hat die Party verlassen“) als gelesen markieren
create or replace function public.moerder_hinweis_gelesen(p_gast uuid, p_token text)
returns void language sql security definer set search_path = '' as $$
  update public.moerder_gaeste g set hinweis = null where g.id = p_gast and g.token_hash = public.moerder_sha(p_token)
$$;

-- Raum-Ansicht (Tablet für alle): nur Anzeige, ohne Token.
-- Während des Spiels werden Zähler gesammelt und verzögert gezeigt (10-Minuten-Raster,
-- 5 Minuten zurück), ohne Uhrzeiten, Namen oder Unterschied zwischen Mord und Heimgehen.
create or replace function public.moerder_raum(p_runde uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_runde public.moerder_runden;
  v_stand timestamptz;
  v_gesamt int;
  v_raus int;
  v_morde int;
  v_erster timestamptz;
  v_top int;
  v_out jsonb;
begin
  select * into v_runde from public.moerder_runden r where r.id = p_runde;
  if not found then return null; end if;
  v_out := jsonb_build_object('titel', v_runde.titel, 'phase', v_runde.phase, 'jetzt', now());
  if v_runde.phase = 'anmeldung' then
    return v_out || jsonb_build_object(
      'angemeldet', (select count(*) from public.moerder_gaeste g where g.runde_id = p_runde),
      'namen', coalesce((select jsonb_agg(g.name order by lower(g.name)) from public.moerder_gaeste g where g.runde_id = p_runde), '[]'::jsonb));
  end if;
  v_gesamt := (select count(*) from public.moerder_gaeste g where g.runde_id = p_runde and g.status <> 'dabei');
  if v_runde.phase = 'laeuft' then
    v_stand := pg_catalog.date_bin(interval '10 minutes', now(), v_runde.gestartet) - interval '5 minutes';
    select count(*), count(*) filter (where e.art = 'mord') into v_raus, v_morde
      from public.moerder_ereignisse e where e.runde_id = p_runde and e.zeit <= v_stand;
    -- anonyme Fun-Facts auf demselben verzögerten Stand
    select min(e.zeit) into v_erster from public.moerder_ereignisse e
      where e.runde_id = p_runde and e.art = 'mord' and e.zeit <= v_stand;
    select max(n) into v_top from (select count(*) as n from public.moerder_ereignisse e
      where e.runde_id = p_runde and e.art = 'mord' and e.zeit <= v_stand group by e.taeter) t;
    return v_out || jsonb_build_object(
      'gestartet', v_runde.gestartet,
      'gesamt', v_gesamt,
      'im_spiel', greatest(v_gesamt - v_raus, 1),
      'morde', v_morde,
      -- schnellster Mord: Minuten nach Start, auf 5 Minuten gerundet (mindestens 5)
      'schnellster_min', case when v_erster is not null then
        greatest(5, (round(extract(epoch from (v_erster - v_runde.gestartet)) / 300) * 5)::int) end,
      'top_kills', coalesce(v_top, 0),
      -- Mordrate pro Stunde, erst ab 15 Minuten Spielzeit
      'mordrate', case when v_stand - v_runde.gestartet >= interval '15 minutes' then
        round(v_morde / (extract(epoch from (v_stand - v_runde.gestartet)) / 3600.0), 1) end);
  end if;
  -- beendet: die große Show
  return v_out || jsonb_build_object(
    'gestartet', v_runde.gestartet,
    'beendet', v_runde.beendet,
    'gesamt', v_gesamt,
    'ranking', coalesce((
      select jsonb_agg(jsonb_build_object('name', g.name, 'kills', g.kills, 'status', g.status, 'raus_um', g.raus_um)
                       order by (g.status = 'sieger') desc, g.kills desc, g.raus_um desc nulls first, g.name)
      from public.moerder_gaeste g where g.runde_id = p_runde and g.status <> 'dabei'), '[]'::jsonb),
    'kette', coalesce((
      select jsonb_agg(jsonb_build_object('zeit', e.zeit, 'art', e.art, 'taeter', e.taeter, 'opfer', e.opfer) order by e.zeit, e.id)
      from public.moerder_ereignisse e where e.runde_id = p_runde), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Nur diese Funktionen sind für den Browser freigegeben.
-- ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'moerder_runde_anlegen(text, text)', 'moerder_admin_login(text)', 'moerder_cockpit(uuid, text)',
    'moerder_gast_entfernen(uuid, text, uuid)', 'moerder_spiel_starten(uuid, text)',
    'moerder_admin_gegangen(uuid, text, uuid)', 'moerder_spiel_beenden(uuid, text)', 'moerder_zur_anmeldung(uuid, text)',
    'moerder_runde_loeschen(uuid, text)',
    'moerder_runde_info(uuid)', 'moerder_raum(uuid)', 'moerder_anmelden(uuid, text, text)', 'moerder_mein_status(uuid, text)',
    'moerder_mord(uuid, text, text)', 'moerder_ich_gehe(uuid, text)', 'moerder_hinweis_gelesen(uuid, text)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to anon, authenticated', f);
  end loop;
end $$;
