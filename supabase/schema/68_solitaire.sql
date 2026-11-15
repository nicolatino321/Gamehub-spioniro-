-- Solitär: dieselben Klondike-Regeln wie games/solitaire/engine.js.
-- Clientwerte für Karten, Punktzahl und Sieg werden niemals übernommen.
create schema if not exists private;

create or replace function private.solitaire_create(p_seed bigint, p_mode integer)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare deck integer[]; rng bigint := p_seed; i integer; j integer; t integer; c integer; n integer := 52; cols jsonb := '[]'; col jsonb;
begin
  if p_seed is null or p_seed < 1 or p_seed >= 2147483647 or p_mode is null or p_mode not in (1,3) then raise exception 'solitaire: seed/mode'; end if;
  select array_agg(x) into deck from generate_series(0,51) x;
  for i in reverse 52..2 loop
    rng := (rng * 48271) % 2147483647;
    j := floor(rng::numeric / 2147483647 * i)::integer + 1;
    t := deck[i]; deck[i] := deck[j]; deck[j] := t;
  end loop;
  for c in 0..6 loop
    col := '[]';
    for i in 0..c loop col := col || jsonb_build_array(jsonb_build_object('id',deck[n],'up',i=c)); n := n-1; end loop;
    cols := cols || jsonb_build_array(col);
  end loop;
  return jsonb_build_object('seed',p_seed,'mode',p_mode,'stock',to_jsonb(deck[1:24]),'waste','[]'::jsonb,'tableau',cols,'foundations','[[],[],[],[]]'::jsonb,'revealed','[]'::jsonb,'moves',0,'passes',0,'won',false);
end $$;

create or replace function private.solitaire_source(s jsonb, f jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare p text := f->>'pile'; ix integer := (f->>'index')::integer; k integer := (f->>'card')::integer; col jsonb; result jsonb := '[]'; c jsonb; prev integer; id integer;
begin
  if ix is null or jsonb_typeof(f->'index') <> 'number' or (f->>'index') !~ '^[0-9]+$' then return result; end if;
  if p='waste' and ix=0 and jsonb_array_length(s->'waste')>0 then return jsonb_build_array(s->'waste'->-1); end if;
  if p='foundation' and ix between 0 and 3 and jsonb_array_length(s->'foundations'->ix)>0 then return jsonb_build_array(s->'foundations'->ix->-1); end if;
  if p<>'tableau' or ix not between 0 and 6 or k is null or k<0 or jsonb_typeof(f->'card') <> 'number' or (f->>'card') !~ '^[0-9]+$' then return result; end if;
  col := s->'tableau'->ix;
  if k>=jsonb_array_length(col) then return result; end if;
  for c in select value from jsonb_array_elements(col) with ordinality a(value,ord) where ord>k order by ord loop
    id := (c->>'id')::integer;
    if not (c->>'up')::boolean or (prev is not null and (prev%13 <> id%13+1 or (prev/13)%2=(id/13)%2)) then return '[]'::jsonb; end if;
    result := result || jsonb_build_array(id); prev := id;
  end loop;
  return result;
end $$;

create or replace function private.solitaire_apply(s jsonb, a jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare f jsonb := a->'from'; t jsonb := a->'to'; cards jsonb; fp text := f->>'pile'; tp text := t->>'pile'; fi integer := (f->>'index')::integer; ti integer := (t->>'index')::integer; k integer := (f->>'card')::integer;
  stock jsonb := s->'stock'; waste jsonb := s->'waste'; cols jsonb := s->'tableau'; goals jsonb := s->'foundations'; revealed jsonb := s->'revealed'; col jsonb; dst jsonb; id integer; dest integer; i integer; n integer; passes integer := (s->>'passes')::integer;
begin
  if coalesce((s->>'won')::boolean,true) then raise exception 'solitaire: finished'; end if;
  if a->>'type'='draw' then
    if jsonb_array_length(stock)>0 then
      for i in 1..least((s->>'mode')::integer,jsonb_array_length(stock)) loop waste := waste || jsonb_build_array(stock->-1); stock := stock - (jsonb_array_length(stock)-1); end loop;
    elsif jsonb_array_length(waste)>0 then
      select jsonb_agg(value order by ord desc) into stock from jsonb_array_elements(waste) with ordinality a(value,ord); waste := '[]'; passes := passes+1;
    else raise exception 'solitaire: empty stock'; end if;
  elsif a->>'type'='move' then
    cards := private.solitaire_source(s,f); n := jsonb_array_length(cards); id := (cards->>0)::integer;
    if n=0 or ti is null or jsonb_typeof(t->'index') <> 'number' or (t->>'index') !~ '^[0-9]+$' or (fp=tp and fi=ti) then raise exception 'solitaire: source'; end if;
    if tp='foundation' and ti between 0 and 3 then
      if n<>1 or id/13<>ti or id%13<>jsonb_array_length(goals->ti) then raise exception 'solitaire: foundation'; end if;
      goals := jsonb_set(goals,array[ti::text],(goals->ti)||jsonb_build_array(id));
    elsif tp='tableau' and ti between 0 and 6 then
      dst := cols->ti; dest := (dst->-1->>'id')::integer;
      if (jsonb_array_length(dst)=0 and id%13<>12) or (jsonb_array_length(dst)>0 and (not (dst->-1->>'up')::boolean or dest%13<>id%13+1 or (dest/13)%2=(id/13)%2)) then raise exception 'solitaire: tableau'; end if;
      for i in 0..n-1 loop dst := dst || jsonb_build_array(jsonb_build_object('id',(cards->>i)::integer,'up',true)); end loop;
      cols := jsonb_set(cols,array[ti::text],dst);
    else raise exception 'solitaire: destination'; end if;
    if fp='waste' then waste := waste - (jsonb_array_length(waste)-1);
    elsif fp='foundation' then goals := jsonb_set(goals,array[fi::text],(goals->fi) - (jsonb_array_length(goals->fi)-1));
    elsif fp='tableau' then
      select coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into col from jsonb_array_elements(cols->fi) with ordinality x(value,ord) where ord<=k;
      n := jsonb_array_length(col);
      if n>0 and not (col->-1->>'up')::boolean then
        id := (col->-1->>'id')::integer; col := jsonb_set(col,array[(n-1)::text,'up'],'true');
        if not revealed @> jsonb_build_array(id) then revealed := revealed || jsonb_build_array(id); end if;
      end if;
      cols := jsonb_set(cols,array[fi::text],col);
    else raise exception 'solitaire: source pile'; end if;
  else raise exception 'solitaire: action'; end if;
  return s || jsonb_build_object('stock',stock,'waste',waste,'tableau',cols,'foundations',goals,'revealed',revealed,'passes',passes,'moves',(s->>'moves')::integer+1,'won',(select sum(jsonb_array_length(value))=52 from jsonb_array_elements(goals)));
end $$;

create or replace function private.solitaire_run(p_seed bigint, p_mode integer, p_events jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare s jsonb := private.solitaire_create(p_seed,p_mode); history jsonb[] := '{}'; a jsonb; n integer;
begin
  if jsonb_typeof(p_events)<>'array' or jsonb_array_length(p_events)>12000 then raise exception 'solitaire: events'; end if;
  for a in select value from jsonb_array_elements(p_events) loop
    if a->>'type'='undo' then
      n := cardinality(history);
      if n=0 or (s->>'won')::boolean then raise exception 'solitaire: undo'; end if;
      s := history[n]; history := history[1:n-1];
    else history := array_append(history,s); s := private.solitaire_apply(s,a); end if;
  end loop;
  return s;
end $$;

create table if not exists public.solitaire_games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.accounts(id) on delete cascade,
  seed bigint not null check(seed>0 and seed<2147483647), mode integer not null check(mode in (1,3)),
  events jsonb not null default '[]', state jsonb not null,
  elapsed bigint not null default 0 check(elapsed>=0), paused boolean not null default false,
  status text not null default 'active' check(status in ('active','won','abandoned')),
  score integer not null default 0, moves integer not null default 0,
  started_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.solitaire_games enable row level security;
revoke all on public.solitaire_games from public, anon, authenticated;
create index if not exists solitaire_games_user_idx on public.solitaire_games(user_id,updated_at desc);
create index if not exists solitaire_games_score_idx on public.solitaire_games(mode,score desc) where status='won';
create index if not exists solitaire_games_time_idx on public.solitaire_games(mode,elapsed) where status='won';
create index if not exists solitaire_games_moves_idx on public.solitaire_games(mode,moves) where status='won';

create or replace function private.solitaire_json(g public.solitaire_games)
returns jsonb language sql stable set search_path = '' as $$
  select case when g.id is null then null else jsonb_build_object('fmt',1,'id',g.id,'seed',g.seed,'mode',g.mode,'events',g.events,'elapsed',g.elapsed,'paused',g.paused,'official',true,'synced',jsonb_array_length(g.events),'updated',extract(epoch from g.updated_at)*1000) end
$$;

create or replace function public.solitaire_state(p_username text,p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games;
begin
  me := public._social_require_account(p_username,p_code);
  select * into g from public.solitaire_games where user_id=me.id order by (status='active') desc,updated_at desc,id limit 1;
  return jsonb_build_object('game',private.solitaire_json(g));
end $$;

create or replace function public.solitaire_new(p_username text,p_code text,p_mode integer,p_restart uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games; v_seed bigint;
begin
  me := public._social_require_account(p_username,p_code);
  perform 1 from public.accounts where id=me.id for update;
  if p_mode is null or p_mode not in (1,3) then raise exception 'solitaire: mode'; end if;
  if p_restart is not null then select seed into v_seed from public.solitaire_games where id=p_restart and user_id=me.id; if not found then raise exception 'solitaire: restart'; end if;
  else v_seed := 1+floor(random()*2147483646)::bigint; end if;
  update public.solitaire_games set status='abandoned' where user_id=me.id and status='active';
  insert into public.solitaire_games(user_id,seed,mode,state) values(me.id,v_seed,p_mode,private.solitaire_create(v_seed,p_mode)) returning * into g;
  return private.solitaire_json(g);
end $$;

create or replace function public.solitaire_sync(p_username text,p_code text,p_id uuid,p_base integer,p_events jsonb,p_elapsed bigint default 0,p_paused boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; g public.solitaire_games; s jsonb; combined jsonb; i integer; known integer; incoming integer;
begin
  me := public._social_require_account(p_username,p_code);
  perform 1 from public.accounts where id=me.id for update;
  select * into g from public.solitaire_games where id=p_id and user_id=me.id for update;
  if not found then raise exception 'solitaire: game'; end if;
  if p_base is null or p_base<0 or p_events is null or jsonb_typeof(p_events)<>'array' then raise exception 'solitaire: sync'; end if;
  known := jsonb_array_length(g.events); incoming := jsonb_array_length(p_events);
  if incoming>12000 then raise exception 'solitaire: too many events'; end if;
  if g.status='abandoned' then
    select * into g from public.solitaire_games where user_id=me.id order by (status='active') desc,updated_at desc,id limit 1;
    return jsonb_build_object('conflict',true,'game',private.solitaire_json(g));
  end if;
  if p_base>known then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  for i in 0..least(incoming,known-p_base)-1 loop
    if g.events->(p_base+i) <> p_events->i then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  end loop;
  if p_base+incoming<known then return jsonb_build_object('conflict',true,'game',private.solitaire_json(g)); end if;
  if g.status='won' and p_base+incoming=known then return jsonb_build_object('conflict',false,'game',private.solitaire_json(g)); end if;
  select g.events || coalesce(jsonb_agg(value order by ord),'[]'::jsonb) into combined from jsonb_array_elements(p_events) with ordinality x(value,ord) where ord>known-p_base;
  s := private.solitaire_run(g.seed,g.mode,combined);
  -- Die Zeit ist mindestens die bisherige Zeit und die serverseitig beobachtete aktive Zeit.
  -- Offline/Tab-Abwesenheit: maximal 15 s pro unbeobachtetem Intervall anrechnen.
  update public.solitaire_games set events=combined,state=s,
    elapsed=case when g.status='won' then g.elapsed else greatest(g.elapsed,least(coalesce(p_elapsed,0),31536000000),g.elapsed + case when g.paused or known=0 then 0 else least(15000,greatest(0,extract(epoch from (clock_timestamp()-g.updated_at))*1000))::bigint end, jsonb_array_length(combined)*80) end,
    paused=coalesce(p_paused,false),score=jsonb_array_length(s->'revealed')*5+(select sum(jsonb_array_length(value))*10 from jsonb_array_elements(s->'foundations'))+case when (s->>'won')::boolean then 500 else 0 end,
    moves=(s->>'moves')::integer,status=case when (s->>'won')::boolean then 'won' else 'active' end,updated_at=clock_timestamp()
    where id=g.id returning * into g;
  return jsonb_build_object('conflict',false,'game',private.solitaire_json(g));
end $$;

create or replace function public.solitaire_leaderboard(p_mode integer default 1,p_sort text default 'score',p_username text default null,p_code text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(r)-'user_id'),'[]'::jsonb) from (
    select q.username,q.score,q.elapsed,q.moves from (
      select distinct on (g.user_id) g.user_id,a.username,g.score,g.elapsed,g.moves
      from public.solitaire_games g join public.accounts a on a.id=g.user_id where g.mode=p_mode and g.status='won' and not coalesce(a.ban_leaderboard,false) and not coalesce(a.locked,false)
      order by g.user_id,case when p_sort='time' then g.elapsed when p_sort='moves' then g.moves else -g.score end,g.elapsed,g.moves
    ) q order by case when p_sort='time' then q.elapsed when p_sort='moves' then q.moves else -q.score end,q.elapsed,q.username limit 25
  ) r
$$;

create or replace function public.solitaire_stats(p_username text,p_code text,p_mode integer default 1)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.accounts; result jsonb; row record; streak integer:=0; longest integer:=0;
begin
  me := public._social_require_account(p_username,p_code);
  for row in select status from public.solitaire_games where user_id=me.id and mode=p_mode and status<>'active' order by started_at,id loop
    streak := case when row.status='won' then streak+1 else 0 end; longest:=greatest(longest,streak);
  end loop;
  select jsonb_build_object('games',count(*),'wins',count(*) filter(where status='won'),'best',coalesce(max(score) filter(where status='won'),0),'fastest',min(elapsed) filter(where status='won'),'average',coalesce(avg(elapsed),0),'streak',streak,'longest',longest,
    'results',coalesce(jsonb_agg(jsonb_build_object('id',id,'mode',mode,'won',status='won','active',status='active','score',score,'elapsed',elapsed,'ended',extract(epoch from started_at)*1000) order by started_at,id),'[]'::jsonb)) into result from public.solitaire_games where user_id=me.id and mode=p_mode;
  return result;
end $$;

revoke all on function private.solitaire_create(bigint,integer) from public,anon,authenticated;
revoke all on function private.solitaire_source(jsonb,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_apply(jsonb,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_run(bigint,integer,jsonb) from public,anon,authenticated;
revoke all on function private.solitaire_json(public.solitaire_games) from public,anon,authenticated;
revoke all on function public.solitaire_state(text,text) from public;
revoke all on function public.solitaire_new(text,text,integer,uuid) from public;
revoke all on function public.solitaire_sync(text,text,uuid,integer,jsonb,bigint,boolean) from public;
revoke all on function public.solitaire_leaderboard(integer,text,text,text) from public;
revoke all on function public.solitaire_stats(text,text,integer) from public;
grant execute on function public.solitaire_state(text,text), public.solitaire_new(text,text,integer,uuid), public.solitaire_sync(text,text,uuid,integer,jsonb,bigint,boolean), public.solitaire_leaderboard(integer,text,text,text), public.solitaire_stats(text,text,integer) to anon,authenticated;
