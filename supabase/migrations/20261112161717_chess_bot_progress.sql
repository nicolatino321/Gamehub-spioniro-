-- Custom account authentication is checked by the only public RPC. No direct table access.
create table if not exists public.chess_bot_legacy_wins (
  user_id uuid not null references public.accounts(id) on delete cascade,
  bot_id text not null check (bot_id in ('willi','sven','mia','otto','lena','kurt','paula','rex')),
  wins integer not null check (wins between 0 and 1000000),
  primary key (user_id,bot_id)
);
create table if not exists public.chess_bot_device_wins (
  user_id uuid not null references public.accounts(id) on delete cascade,
  device_id text not null check (device_id ~ '^[a-zA-Z0-9_-]{8,80}$'),
  bot_id text not null check (bot_id in ('willi','sven','mia','otto','lena','kurt','paula','rex')),
  wins integer not null check (wins between 0 and 1000000),
  primary key (user_id,device_id,bot_id)
);
alter table public.chess_bot_legacy_wins enable row level security;
alter table public.chess_bot_device_wins enable row level security;
revoke all on public.chess_bot_legacy_wins,public.chess_bot_device_wins from public,anon,authenticated;

create or replace function public.chess_bot_progress_sync(
  p_username text,p_code text,p_device_id text,p_counts jsonb default '{}',p_legacy jsonb default '{}'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_me public.accounts%rowtype; v_input jsonb; v_row record;
  v_wins jsonb; v_own jsonb; v_legacy jsonb;
begin
  v_me := public._social_require_account(p_username,p_code);
  if p_device_id is null or p_device_id !~ '^[a-zA-Z0-9_-]{8,80}$' then raise exception 'invalid device'; end if;
  foreach v_input in array array[p_counts,p_legacy] loop
    if v_input is null or pg_catalog.jsonb_typeof(v_input)<>'object' or pg_catalog.octet_length(v_input::text)>1024 then raise exception 'invalid counters'; end if;
    for v_row in select * from pg_catalog.jsonb_each(v_input) loop
      if v_row.key not in ('willi','sven','mia','otto','lena','kurt','paula','rex')
        or pg_catalog.jsonb_typeof(v_row.value)<>'number' or v_row.value::text !~ '^[0-9]{1,7}$' then raise exception 'invalid counter'; end if;
      if (v_row.value::text)::integer>1000000 then raise exception 'invalid counter'; end if;
    end loop;
  end loop;
  -- Historical browser-only counts have no event IDs: import their maximum once,
  -- rather than repeatedly adding them on every device. New wins use per-device counters.
  insert into public.chess_bot_legacy_wins(user_id,bot_id,wins)
    select v_me.id,key,value::integer from pg_catalog.jsonb_each_text(p_legacy)
    on conflict(user_id,bot_id) do update set wins=greatest(chess_bot_legacy_wins.wins,excluded.wins);
  insert into public.chess_bot_device_wins(user_id,device_id,bot_id,wins)
    select v_me.id,p_device_id,key,value::integer from pg_catalog.jsonb_each_text(p_counts)
    on conflict(user_id,device_id,bot_id) do update set wins=greatest(chess_bot_device_wins.wins,excluded.wins);
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,total),'{}'::jsonb) into v_wins from (
    select bot_id,sum(wins)::bigint as total from (
      select bot_id,wins from public.chess_bot_legacy_wins where user_id=v_me.id
      union all select bot_id,wins from public.chess_bot_device_wins where user_id=v_me.id
    ) counters group by bot_id
  ) totals;
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,wins),'{}'::jsonb) into v_own from public.chess_bot_device_wins where user_id=v_me.id and device_id=p_device_id;
  select coalesce(pg_catalog.jsonb_object_agg(bot_id,wins),'{}'::jsonb) into v_legacy from public.chess_bot_legacy_wins where user_id=v_me.id;
  return pg_catalog.jsonb_build_object('wins',v_wins,'own',v_own,'legacy',v_legacy);
end $$;
revoke all on function public.chess_bot_progress_sync(text,text,text,jsonb,jsonb) from public;
grant execute on function public.chess_bot_progress_sync(text,text,text,jsonb,jsonb) to anon,authenticated;
