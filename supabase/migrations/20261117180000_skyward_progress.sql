-- Skyward Defense: Fortschritt als Kontodokument (account_game_states, game='skyward').
-- Inhalt identisch mit supabase/schema/71_account_game_state.sql (idempotent; erweitert Check-Constraint, Prüffunktion und RPC).
-- Full Sudoku boards, personal Imposter libraries and Skyward Defense progress. Only the credential-checked RPC is exposed.
create table if not exists public.account_game_states (
  user_id uuid not null references public.accounts(id) on delete cascade,
  game text not null check (game in ('sudoku','spioniro','skyward')),
  revision bigint not null default 0 check (revision>=0),
  state jsonb,
  updated_at timestamptz not null default now(),
  primary key(user_id,game)
);
-- Bestehende Datenbanken: erlaubte Spiele erweitern (idempotent)
do $$ begin
  alter table public.account_game_states drop constraint if exists account_game_states_game_check;
  alter table public.account_game_states add constraint account_game_states_game_check check (game in ('sudoku','spioniro','skyward'));
end $$;
alter table public.account_game_states enable row level security;
revoke all on public.account_game_states from public,anon,authenticated;

create or replace function private.account_game_state_valid(p_game text,p_state jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare s jsonb; r record; a jsonb; n integer; i integer;
begin
  if p_state is null or pg_catalog.jsonb_typeof(p_state)<>'object' or pg_catalog.octet_length(p_state::text)>524288 then return false; end if;
  if p_game='sudoku' then
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('daily','random','prefs','difficulty')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'prefs') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'prefs'->'errors') is distinct from 'boolean' then return false; end if;
    if p_state->>'difficulty' is null or p_state->>'difficulty' not in ('easy','medium','hard','expert') then return false; end if;
    foreach s in array array[p_state->'daily',p_state->'random'] loop
      if s is null or s='null'::jsonb then continue; end if;
      if pg_catalog.jsonb_typeof(s)<>'object' or coalesce(s->>'id','')='' or length(s->>'id')>80
        or coalesce(s->>'seed','') !~ '^[a-zA-Z0-9_-]{1,32}$' or s->>'difficulty' is null or s->>'difficulty' not in ('easy','medium','hard','expert')
        or coalesce(s->>'elapsed','') !~ '^[0-9]{1,8}$' or (s->>'elapsed')::integer>31536000 then return false; end if;
      foreach a in array array[s->'entries',s->'puzzle',s->'solution',s->'notes'] loop
        if pg_catalog.jsonb_typeof(a) is distinct from 'array' then return false; end if;
        if pg_catalog.jsonb_array_length(a)<>81 then return false; end if;
      end loop;
      for i in 0..80 loop
        if coalesce(s->'entries'->>i,'') !~ '^[0-9]$' or coalesce(s->'puzzle'->>i,'') !~ '^[0-9]$'
          or coalesce(s->'solution'->>i,'') !~ '^[1-9]$' or coalesce(s->'notes'->>i,'') !~ '^[0-9]{1,3}$' then return false; end if;
        if (s->'notes'->>i)::integer>511 then return false; end if;
        if s->'puzzle'->>i<>'0' and (s->'entries'->>i is distinct from s->'puzzle'->>i or s->'puzzle'->>i is distinct from s->'solution'->>i) then return false; end if;
      end loop;
      if s->'completed'='true'::jsonb and s->'entries'<>s->'solution' then return false; end if;
      if s ? 'undo' and (pg_catalog.jsonb_typeof(s->'undo')<>'array' or pg_catalog.jsonb_array_length(s->'undo')>40) then return false; end if;
    end loop;
  elsif p_game='spioniro' then
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('categories','selectedCats','players','spyCount','minutes','hint','voting','spyPresets','timePresets')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'categories') is distinct from 'object' then return false; end if;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'categories') loop
      n:=n+1;if n>300 or length(r.key) not between 1 and 100 or pg_catalog.jsonb_typeof(r.value)<>'array' then return false; end if;
      if pg_catalog.jsonb_array_length(r.value)>10000 or exists(select from pg_catalog.jsonb_array_elements(r.value) w where pg_catalog.jsonb_typeof(w)<>'string' or length(w #>> '{}') not between 1 and 160) then return false; end if;
    end loop;
    foreach a in array array[p_state->'selectedCats',p_state->'players',p_state->'spyPresets',p_state->'timePresets'] loop
      if pg_catalog.jsonb_typeof(a) is distinct from 'array' then return false; end if;
      if pg_catalog.jsonb_array_length(a)>300 then return false; end if;
    end loop;
    if exists(select from pg_catalog.jsonb_array_elements(p_state->'players') w where pg_catalog.jsonb_typeof(w)<>'string' or length(w #>> '{}') not between 1 and 80) then return false; end if;
    if coalesce(p_state->>'spyCount','') !~ '^[0-9]{1,2}$' or (p_state->>'spyCount')::integer not between 1 and 10
      or pg_catalog.jsonb_typeof(p_state->'hint') is distinct from 'boolean' or pg_catalog.jsonb_typeof(p_state->'voting') is distinct from 'boolean' then return false; end if;
    if p_state->>'minutes' is null or not (p_state->>'minutes'='∞' or (p_state->>'minutes' ~ '^[0-9]{1,3}$' and (p_state->>'minutes')::integer between 1 and 120)) then return false; end if;
  elsif p_game='skyward' then
    -- Skyward Defense: Kartenmedaillen, Erfolge, Zähler, Skins, Optionen (games/skyward-defense/js/progress.js)
    if pg_catalog.octet_length(p_state::text)>65536 then return false; end if;
    if exists(select from pg_catalog.jsonb_object_keys(p_state) k where k not in ('v','maps','ach','stats','skins','prefs')) then return false; end if;
    if pg_catalog.jsonb_typeof(p_state->'maps') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'ach') is distinct from 'object'
      or pg_catalog.jsonb_typeof(p_state->'stats') is distinct from 'object' or pg_catalog.jsonb_typeof(p_state->'skins') is distinct from 'object'
      or pg_catalog.jsonb_typeof(p_state->'prefs') is distinct from 'object' then return false; end if;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'maps') loop
      n:=n+1; if n>20 or r.key !~ '^[a-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'object' then return false; end if;
      if exists(select from pg_catalog.jsonb_object_keys(r.value) k where k not in ('easy','normal','hard','extreme','endless','chal')) then return false; end if;
      if exists(select from pg_catalog.jsonb_each(r.value) e where e.key<>'chal' and (pg_catalog.jsonb_typeof(e.value)<>'number' or (e.value)::numeric<0 or (e.value)::numeric>100000)) then return false; end if;
      if r.value ? 'chal' and (pg_catalog.jsonb_typeof(r.value->'chal')<>'array' or pg_catalog.jsonb_array_length(r.value->'chal')>8
        or exists(select from pg_catalog.jsonb_array_elements(r.value->'chal') c where pg_catalog.jsonb_typeof(c)<>'string' or length(c #>> '{}')>16)) then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'ach') loop
      n:=n+1; if n>64 or r.key !~ '^[A-Za-z0-9]{1,24}$' or pg_catalog.jsonb_typeof(r.value)<>'number' then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'stats') loop
      n:=n+1; if n>32 or r.key !~ '^[A-Za-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'number' or (r.value)::numeric<0 or (r.value)::numeric>1000000000000 then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'skins') loop
      n:=n+1; if n>16 or r.key !~ '^[a-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value)<>'string' or length(r.value #>> '{}')>16 then return false; end if;
    end loop;
    n:=0;
    for r in select * from pg_catalog.jsonb_each(p_state->'prefs') loop
      n:=n+1; if n>16 or r.key !~ '^[A-Za-z]{1,16}$' or pg_catalog.jsonb_typeof(r.value) not in ('number','boolean','string')
        or (pg_catalog.jsonb_typeof(r.value)='string' and length(r.value #>> '{}')>12) then return false; end if;
    end loop;
  else return false; end if;
  return true;
exception when others then return false;
end $$;
revoke all on function private.account_game_state_valid(text,jsonb) from public,anon,authenticated;

create or replace function public.account_game_state_sync(p_username text,p_code text,p_game text,p_revision bigint default null,p_state jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_me public.accounts%rowtype; v_row public.account_game_states%rowtype;
begin
  v_me:=public._social_require_account(p_username,p_code);
  if p_game is null or p_game not in ('sudoku','spioniro','skyward') then raise exception 'invalid game'; end if;
  if p_state is null then
    select * into v_row from public.account_game_states where user_id=v_me.id and game=p_game;
    return pg_catalog.jsonb_build_object('state',v_row.state,'revision',coalesce(v_row.revision,0),'conflict',false);
  end if;
  if p_revision is null or p_revision<0 or not private.account_game_state_valid(p_game,p_state) then raise exception 'invalid game state'; end if;
  insert into public.account_game_states(user_id,game) values(v_me.id,p_game) on conflict(user_id,game) do nothing;
  select * into v_row from public.account_game_states where user_id=v_me.id and game=p_game for update;
  if v_row.revision<>p_revision then
    return pg_catalog.jsonb_build_object('state',v_row.state,'revision',v_row.revision,'conflict',true);
  end if;
  update public.account_game_states set state=p_state,revision=revision+1,updated_at=pg_catalog.now() where user_id=v_me.id and game=p_game returning * into v_row;
  return pg_catalog.jsonb_build_object('state',v_row.state,'revision',v_row.revision,'conflict',false);
end $$;
revoke all on function public.account_game_state_sync(text,text,text,bigint,jsonb) from public;
grant execute on function public.account_game_state_sync(text,text,text,bigint,jsonb) to anon,authenticated;
