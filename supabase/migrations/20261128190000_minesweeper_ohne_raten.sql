-- Migration 2026-11-28 (3): Minesweeper ohne Raten (supabase/schema/78_minesweeper.sql)
-- private.mines_generate legt die Minen jetzt so, dass das Feld vom ersten Klick aus ohne Raten lösbar ist
-- (Logik-Löser private.mines_solve = MinesLogic.solve in games/minesweeper/logic.js). Gilt für gewertete Einzelspiele
-- (mines_act) und Duelle (mines_new_match). Neue Hilfsfunktion private.mines_place = bisherige Zufallsverteilung.
-- Idempotent, keine Tabellen- oder Rechteänderung für Clients (alles im Schema private).
-- Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

create schema if not exists private;

-- Minen zufällig legen: p_safe und (wenn genug Platz) seine Nachbarn bleiben frei → das Startfeld ist eine 0.
create or replace function private.mines_place(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare n integer := p_w * p_h; v_ex integer[]; v_out text;
begin
  if p_m < 1 or p_m >= n then raise exception 'mines: ungültige Minenzahl'; end if;
  v_ex := case when p_safe is null then '{}'::integer[] else array[p_safe] || private.mines_nbrs(p_w, p_h, p_safe) end;
  if n - coalesce(array_length(v_ex, 1), 0) < p_m then v_ex := array[p_safe]; end if;
  select string_agg(case when c.i is null then '0' else '1' end, '' order by g.i) into v_out
  from generate_series(0, n - 1) g(i)
  left join (select s.i from generate_series(0, n - 1) s(i) where not (s.i = any(v_ex)) order by random() limit p_m) c on c.i = g.i;
  return v_out;
end $$;

-- ── Ohne Raten ─────────────────────────────────────────────────────────────────
-- Arrays hier mit Untergrenze 0 (Feldindex = Arrayindex). Nachbartabelle: 8 Einträge je Feld, -1 = keiner (nur am Ende).
create or replace function private.mines_nbtable(p_w integer, p_h integer) returns integer[]
language plpgsql immutable set search_path = '' as $$
declare n integer := p_w * p_h; v integer[] := array_fill(-1, array[n * 8], array[0]); i integer; k integer; x integer; y integer; dx integer; dy integer;
begin
  for i in 0 .. n - 1 loop
    x := i % p_w; y := i / p_w; k := 0;
    for dy in -1 .. 1 loop for dx in -1 .. 1 loop
      if (dx <> 0 or dy <> 0) and x + dx between 0 and p_w - 1 and y + dy between 0 and p_h - 1 then
        v[i * 8 + k] := (y + dy) * p_w + x + dx; k := k + 1;
      end if;
    end loop; end loop;
  end loop;
  return v;
end $$;

-- Logik-Löser, gleiche Regeln wie MinesLogic.solve (games/minesweeper/logic.js):
--   1. Zahl − erkannte Minen = 0 → verdeckte Nachbarn sicher; = Zahl verdeckter Nachbarn → alles Minen
--   2. Paarregel: zwei offene Zahlen (Abstand ≤ 2) mit gemeinsamen verdeckten Feldern → Aussage über die Felder von b außerhalb von a
--   3. Gesamtzahl der Minen
-- p_st: 0 verdeckt, 1 offen, 2 als Mine erkannt (wird fortgeschrieben). p_queue: zu prüfende offene Felder,
-- p_reveal: Feld, das zuerst geöffnet wird (Startfeld) oder null. p_ok: alle sicheren Felder offen (ohne Raten).
create or replace function private.mines_solve(p_w integer, p_h integer, p_m integer, p_mines smallint[], p_cnt smallint[],
  p_nb integer[], p_queue integer[], p_reveal integer, inout p_st smallint[], out p_ok boolean)
language plpgsql immutable set search_path = '' as $$
declare
  n integer := p_w * p_h; q integer[]; qt integer := 0; fl integer[]; ft integer := 0; v_open integer := 0; v_known integer := 0;
  i integer; k integer; c integer; r integer; u integer; f integer; ua integer; fa integer; ub integer; fb integer;
  v_both integer; v_only integer; ra integer; rb integer; ax integer; ay integer; bx integer; b integer;
  v_prog boolean; v_mine boolean; v_safe boolean; v_unk integer;
begin
  q := array_fill(0, array[18 * n + coalesce(array_length(p_queue, 1), 0) + 16], array[0]);
  fl := array_fill(0, array[9 * n + 16], array[0]);
  foreach i in array coalesce(p_queue, '{}') loop q[qt] := i; qt := qt + 1; end loop;
  if p_reveal is not null then fl[0] := p_reveal; ft := 1; end if;
  for i in 0 .. n - 1 loop
    if p_st[i] = 1 then v_open := v_open + 1; elsif p_st[i] = 2 then v_known := v_known + 1; end if;
  end loop;
  loop
    -- Öffnen (Flood-Fill); jede neu offene Zahl und ihre offenen Nachbarn kommen in die Warteschlange
    while ft > 0 loop
      ft := ft - 1; c := fl[ft];
      continue when p_st[c] <> 0;
      if p_mines[c] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
      p_st[c] := 1; v_open := v_open + 1; q[qt] := c; qt := qt + 1;
      for k in 0 .. 7 loop
        r := p_nb[c * 8 + k]; exit when r < 0;
        if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
        elsif p_st[r] = 0 and p_cnt[c] = 0 then fl[ft] := r; ft := ft + 1; end if;
      end loop;
    end loop;
    -- 1. Einzelregel (je Eintrag; sichere Felder werden oben geöffnet)
    if qt > 0 then
      qt := qt - 1; i := q[qt];
      continue when p_st[i] <> 1 or p_cnt[i] = 0;
      u := 0; f := 0;
      for k in 0 .. 7 loop
        c := p_nb[i * 8 + k]; exit when c < 0;
        if p_st[c] = 0 then u := u + 1; elsif p_st[c] = 2 then f := f + 1; end if;
      end loop;
      continue when u = 0;
      if p_cnt[i] - f = 0 then
        for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; if p_st[c] = 0 then fl[ft] := c; ft := ft + 1; end if; end loop;
      elsif p_cnt[i] - f = u then
        for k in 0 .. 7 loop
          c := p_nb[i * 8 + k]; exit when c < 0;
          if p_st[c] = 0 then
            p_st[c] := 2; v_known := v_known + 1;
            for b in 0 .. 7 loop r := p_nb[c * 8 + b]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
          end if;
        end loop;
      end if;
      continue;
    end if;
    if v_open = n - p_m then p_ok := true; return; end if;
    -- 2. Paarregel
    v_prog := false;
    <<la>> for a in 0 .. n - 1 loop
      continue la when p_st[a] <> 1 or p_cnt[a] = 0;
      ax := a % p_w; ay := a / p_w;
      for dy in -2 .. 2 loop
        continue when ay + dy < 0 or ay + dy >= p_h;
        <<lb>> for dx in -2 .. 2 loop
          bx := ax + dx;
          continue lb when (dx = 0 and dy = 0) or bx < 0 or bx >= p_w;
          b := (ay + dy) * p_w + bx;
          continue lb when p_st[b] <> 1 or p_cnt[b] = 0;
          ua := 0; fa := 0;
          for k in 0 .. 7 loop
            c := p_nb[a * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then ua := ua + 1; elsif p_st[c] = 2 then fa := fa + 1; end if;
          end loop;
          continue la when ua = 0;
          ub := 0; fb := 0; v_both := 0;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            if p_st[c] = 0 then
              ub := ub + 1;
              if abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1 then v_both := v_both + 1; end if;
            elsif p_st[c] = 2 then fb := fb + 1; end if;
          end loop;
          v_only := ub - v_both;
          continue lb when v_both = 0 or v_only = 0;
          ra := p_cnt[a] - fa; rb := p_cnt[b] - fb;
          v_mine := rb - least(ra, v_both) = v_only;
          v_safe := rb = greatest(0, ra - (ua - v_both));
          continue lb when not v_mine and not v_safe;
          for k in 0 .. 7 loop
            c := p_nb[b * 8 + k]; exit when c < 0;
            continue when p_st[c] <> 0 or (abs(c % p_w - ax) <= 1 and abs(c / p_w - ay) <= 1);
            if v_mine then
              p_st[c] := 2; v_known := v_known + 1;
              for i in 0 .. 7 loop r := p_nb[c * 8 + i]; exit when r < 0; if p_st[r] = 1 then q[qt] := r; qt := qt + 1; end if; end loop;
            else
              -- sofort öffnen (wie MinesLogic.solve), damit die nächsten Paare den neuen Stand sehen
              fl[ft] := c; ft := ft + 1;
              while ft > 0 loop
                ft := ft - 1; i := fl[ft];
                continue when p_st[i] <> 0;
                if p_mines[i] = 1 then raise exception 'mines: Löser öffnet Mine'; end if;
                p_st[i] := 1; v_open := v_open + 1; q[qt] := i; qt := qt + 1;
                for f in 0 .. 7 loop
                  r := p_nb[i * 8 + f]; exit when r < 0;
                  if p_st[r] = 1 then q[qt] := r; qt := qt + 1;
                  elsif p_st[r] = 0 and p_cnt[i] = 0 then fl[ft] := r; ft := ft + 1; end if;
                end loop;
              end loop;
            end if;
          end loop;
          v_prog := true;
        end loop;
      end loop;
    end loop;
    continue when v_prog;
    -- 3. Gesamtzahl der Minen
    if v_known = p_m then
      for i in 0 .. n - 1 loop if p_st[i] = 0 then fl[ft] := i; ft := ft + 1; end if; end loop;
      continue;
    end if;
    v_unk := 0;
    for i in 0 .. n - 1 loop if p_st[i] = 0 then v_unk := v_unk + 1; end if; end loop;
    p_ok := p_m - v_known = v_unk;
    return;
  end loop;
end $$;

-- Minenkette ('0'/'1') → Array mit Untergrenze 0 und Zahlen
create or replace function private.mines_bits(p_mines text) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := char_length(p_mines); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer;
begin
  for i in 0 .. n - 1 loop if substr(p_mines, i + 1, 1) = '1' then v[i] := 1; end if; end loop;
  return v;
end $$;
create or replace function private.mines_counts(p_mines smallint[], p_nb integer[]) returns smallint[]
language plpgsql immutable set search_path = '' as $$
declare n integer := array_length(p_mines, 1); v smallint[] := array_fill(0::smallint, array[n], array[0]); i integer; k integer; c integer;
begin
  for i in 0 .. n - 1 loop
    continue when p_mines[i] = 0;
    for k in 0 .. 7 loop c := p_nb[i * 8 + k]; exit when c < 0; v[c] := v[c] + 1; end loop;
  end loop;
  return v;
end $$;

-- Ist das Feld vom Startfeld aus ohne Raten lösbar? (= MinesLogic.solvable)
create or replace function private.mines_solvable(p_w integer, p_h integer, p_m integer, p_mines text, p_start integer) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_mines smallint[] := private.mines_bits(p_mines); v_nb integer[] := private.mines_nbtable(p_w, p_h); r record;
begin
  if v_mines[p_start] = 1 then return false; end if;
  select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, private.mines_counts(v_mines, v_nb), v_nb, '{}', p_start,
                                            array_fill(0::smallint, array[p_w * p_h], array[0]));
  return r.p_ok;
end $$;

-- Minen legen, vom Startfeld p_safe aus ohne Raten lösbar (Ablauf wie MinesLogic.generateNoGuess):
-- zufällig legen und lösen; steckt der Löser fest, eine Mine am Rand des offenen Bereichs auf ein verdecktes Innenfeld
-- umlegen und weiterlösen. Gelöst nach Umlegen → frische Prüfung vom Start. Kein Innenfeld frei → neu würfeln.
create or replace function private.mines_generate(p_w integer, p_h integer, p_m integer, p_safe integer) returns text
language plpgsql volatile set search_path = '' as $$
declare
  n integer := p_w * p_h; v_txt text; v_mines smallint[]; v_cnt smallint[]; v_nb integer[]; v_st smallint[]; v_ex boolean[];
  v_queue integer[] := '{}'; v_reveal integer; v_resumed boolean := false; v_front integer[]; v_inner integer[]; nf integer; ni integer;
  v_adj boolean; r record; i integer; k integer; c integer; d integer; q integer; step integer;
begin
  v_txt := private.mines_place(p_w, p_h, p_m, p_safe);
  if p_safe is null then return v_txt; end if;
  v_nb := private.mines_nbtable(p_w, p_h);
  v_mines := private.mines_bits(v_txt);
  v_ex := array_fill(false, array[n], array[0]);
  v_ex[p_safe] := true;
  for k in 0 .. 7 loop c := v_nb[p_safe * 8 + k]; exit when c < 0; if v_mines[c] = 0 then v_ex[c] := true; end if; end loop;
  v_cnt := private.mines_counts(v_mines, v_nb);
  v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe;
  v_front := array_fill(0, array[n], array[0]); v_inner := array_fill(0, array[n], array[0]);
  for step in 1 .. 400 loop
    select * into r from private.mines_solve(p_w, p_h, p_m, v_mines, v_cnt, v_nb, v_queue, v_reveal, v_st);
    v_st := r.p_st; v_queue := '{}'; v_reveal := null;
    if r.p_ok then
      if not v_resumed then
        return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
      end if;
      -- frische Gegenprüfung vom Startfeld
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    nf := 0; ni := 0;
    for i in 0 .. n - 1 loop
      continue when v_st[i] <> 0 or v_ex[i];
      v_adj := false;
      for k in 0 .. 7 loop q := v_nb[i * 8 + k]; exit when q < 0; if v_st[q] = 1 then v_adj := true; exit; end if; end loop;
      if v_adj then
        if v_mines[i] = 1 then v_front[nf] := i; nf := nf + 1; end if;
      elsif v_mines[i] = 0 then v_inner[ni] := i; ni := ni + 1; end if;
    end loop;
    if nf = 0 or ni = 0 then
      v_mines := private.mines_bits(private.mines_place(p_w, p_h, p_m, p_safe));
      v_cnt := private.mines_counts(v_mines, v_nb);
      v_st := array_fill(0::smallint, array[n], array[0]); v_reveal := p_safe; v_resumed := false;
      continue;
    end if;
    c := v_front[floor(random() * nf)::integer]; d := v_inner[floor(random() * ni)::integer];
    v_mines[c] := 0; v_mines[d] := 1;
    for k in 0 .. 7 loop
      q := v_nb[c * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] - 1; if v_st[q] = 1 then v_queue := v_queue || q; end if; end if;
      q := v_nb[d * 8 + k];
      if q >= 0 then v_cnt[q] := v_cnt[q] + 1; end if;
    end loop;
    v_resumed := true;
  end loop;
  -- (nur bei sehr dichten Feldern denkbar) letzter Stand, Startbereich bleibt frei
  return array_to_string(array(select v_mines[g] from generate_series(0, n - 1) g order by g), '');
end $$;

revoke execute on function private.mines_place(integer, integer, integer, integer), private.mines_nbtable(integer, integer),
  private.mines_solve(integer, integer, integer, smallint[], smallint[], integer[], integer[], integer, smallint[]),
  private.mines_bits(text), private.mines_counts(smallint[], integer[]), private.mines_solvable(integer, integer, integer, text, integer),
  private.mines_generate(integer, integer, integer, integer)
  from public, anon, authenticated;
