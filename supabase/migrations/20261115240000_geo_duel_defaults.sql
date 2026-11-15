-- GeoGuessr: Standard Duell, unbegrenzte Runden, keine Rundenzeit (nur Standardwerte; Teams/Zeit im Duell bleiben möglich).
-- Quelle: supabase/schema/74_geo_rooms.sql
begin;
create or replace function private.geo_settings(p_in jsonb, p_old jsonb default '{}'::jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare t int; hp int; o jsonb := coalesce(p_old, '{}'::jsonb); i jsonb := coalesce(p_in, '{}'::jsonb);
  m text; tm int; rd int; mm text; rs int; mu text;
begin
  -- Standard (ab 15.11.2026): Duell, unbegrenzte Runden, keine Rundenzeit (Eile-Timer nach dem ersten Tipp bleibt)
  m := coalesce(nullif(i->>'mode', ''), o->>'mode', 'duel');
  if m not in ('points', 'duel') then m := coalesce(nullif(o->>'mode', ''), 'duel'); end if;
  if m not in ('points', 'duel') then m := 'duel'; end if;
  t := private.draw_int(i->'time', private.draw_int(o->'time', case when m = 'duel' then 0 else 60 end));
  if t <> 0 and t not between 10 and 600 then t := private.draw_int(o->'time', 60); end if;
  if t <> 0 and t not between 10 and 600 then t := 60; end if;
  hp := private.draw_int(i->'hp', private.draw_int(o->'hp', 6000));
  if hp not between 1000 and 50000 then hp := private.draw_int(o->'hp', 6000); end if;
  if hp not between 1000 and 50000 then hp := 6000; end if;
  tm := private.draw_int(i->'teams', private.draw_int(o->'teams', 0));
  if tm not in (0, 2) then tm := private.draw_int(o->'teams', 0); end if;
  if tm not in (0, 2) then tm := 0; end if;
  -- Runden: 3–10; 0 = unbegrenzt (nur im Duell: gespielt wird, bis eine Seite 0 Leben hat)
  rd := private.draw_int(i->'rounds', private.draw_int(o->'rounds', case when m = 'duel' then 0 else 5 end));
  if rd = 0 and m = 'duel' then rd := 0; else rd := greatest(3, least(10, case when rd = 0 then 5 else rd end)); end if;
  -- Bewegung wie bei GeoGuessr: move (Bewegen, Drehen, Zoomen), nomove (nur Drehen und Zoomen), nmpz (alles gesperrt)
  mm := nullif(i->>'mm', '');
  if mm not in ('move', 'nomove', 'nmpz') then mm := null; end if;
  mm := coalesce(mm,
    case when i ? 'move' then (case when private.draw_bool(i->'move', true) then 'move' else 'nomove' end) end,
    nullif(o->>'mm', ''),
    case when o ? 'move' then (case when private.draw_bool(o->'move', true) then 'move' else 'nomove' end) end, 'move');
  if mm not in ('move', 'nomove', 'nmpz') then mm := 'move'; end if;
  -- Zeit nach dem ersten Tipp in Sekunden (0 = aus)
  rs := case
    when i ? 'rushSec' then private.draw_int(i->'rushSec', 15)
    when i ? 'rush' then (case when private.draw_bool(i->'rush', true) then coalesce(nullif(private.draw_int(o->'rushSec', 15), 0), 15) else 0 end)
    when o ? 'rushSec' then private.draw_int(o->'rushSec', 15)
    when o ? 'rush' then (case when private.draw_bool(o->'rush', true) then 15 else 0 end)
    else 15 end;
  if rs <> 0 and rs not between 5 and 120 then rs := 15; end if;
  -- Schadensmultiplikator: off ×1 fest, slow +0,5 alle 2 Runden, fast +0,5 je Runde, rapid +1 je Runde
  mu := coalesce(nullif(i->>'multMode', ''), o->>'multMode', 'slow');
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := coalesce(nullif(o->>'multMode', ''), 'slow'); end if;
  if mu not in ('off', 'slow', 'fast', 'rapid') then mu := 'slow'; end if;
  return jsonb_build_object(
    'rounds', rd, 'time', t,
    'move', mm = 'move', 'mm', mm,
    'mode', m, 'hp', hp, 'teams', tm,
    'rush', rs > 0, 'rushSec', rs,
    'multMode', mu, 'indiv', private.draw_bool(i->'indiv', private.draw_bool(o->'indiv', false)));
end $$;
commit;
