-- Schätzfragen: genau eine Antworteinheit je Frage (keine Tausend/Millionen/Milliarden-Auswahl mehr).
-- Zeit immer in Stunden, nur bei Antworten unter 1 h in Minuten, unter 1 min in Sekunden.
-- Echte Alternativen bleiben nur in Größenfamilien (m/km, g/kg/t, ml/l/m³ …).
-- Ersetzt private.estimation_unit_options (gleiche Signatur); keine Daten werden verändert.

begin;

-- ── Einheiten ────────────────────────────────────────────────────────────────
-- Jede Frage hat eine Basiseinheit (estimation_questions.unit); Antwort und gespeicherte
-- Schätzungen liegen immer in dieser Basiseinheit. Der Client schickt Zahl + Einheiten-
-- Schlüssel, die Umrechnung passiert hier:   Basiswert = Eingabe × mul / div
-- (Brüche statt Dezimalfaktoren → exakt, z. B. 1/60).
--   • Normalfall: genau EINE Einheit (die der Frage) – keine Tausend/Millionen/Milliarden-Auswahl.
--   • Echt andere Einheiten gibt es nur in Größenfamilien (Länge, Gewicht, Volumen, Fläche, Energie).
--   • Zeit (Sekunden/Minuten/Stunden): immer Stunden; nur wenn die Antwort unter einer Stunde
--     liegt, Minuten, und unter einer Minute Sekunden – abhängig von der Frage.
--   • Größenfamilien bieten nur Einheiten an, die zur Größenordnung passen (Faktor höchstens
--     10 × Antwort); ist nichts weiter sinnvoll, bleibt die Einheit fest.
create or replace function private.estimation_unit_options(p_unit text, p_answer numeric) returns jsonb
language sql immutable set search_path='' as $$
  with fam(base_unit, k, label, mul, dv) as (values
    ('Millimeter','mm','Millimeter',1::numeric,1::numeric), ('Millimeter','cm','Zentimeter',10,1), ('Millimeter','m','Meter',1000,1),
    ('Meter','m','Meter',1,1), ('Meter','km','Kilometer',1000,1),
    ('Kilometer','m','Meter',1,1000), ('Kilometer','km','Kilometer',1,1),
    ('Kilogramm','g','Gramm',1,1000), ('Kilogramm','kg','Kilogramm',1,1), ('Kilogramm','t','Tonnen',1000,1),
    ('Tonnen','kg','Kilogramm',1,1000), ('Tonnen','t','Tonnen',1,1),
    ('Milliliter','ml','Milliliter',1,1), ('Milliliter','l','Liter',1000,1),
    ('Liter','ml','Milliliter',1,1000), ('Liter','l','Liter',1,1), ('Liter','m3','Kubikmeter',1000,1),
    ('Kubikmeter','l','Liter',1,1000), ('Kubikmeter','m3','Kubikmeter',1,1), ('Kubikmeter','km3','Kubikkilometer',1000000000,1),
    ('Kubikkilometer','m3','Kubikmeter',1,1000000000), ('Kubikkilometer','km3','Kubikkilometer',1,1),
    ('Quadratmeter','m2','Quadratmeter',1,1), ('Quadratmeter','ha','Hektar',10000,1), ('Quadratmeter','km2','Quadratkilometer',1000000,1),
    ('Hektar','m2','Quadratmeter',1,10000), ('Hektar','ha','Hektar',1,1), ('Hektar','km2','Quadratkilometer',100,1),
    ('Quadratkilometer','ha','Hektar',1,100), ('Quadratkilometer','km2','Quadratkilometer',1,1),
    ('Wattstunden','wh','Wattstunden',1,1), ('Wattstunden','kwh','Kilowattstunden',1000,1),
    ('Kilowattstunden','wh','Wattstunden',1,1000), ('Kilowattstunden','kwh','Kilowattstunden',1,1), ('Kilowattstunden','mwh','Megawattstunden',1000,1)
  ), tm(base_unit, k, label, mul, dv) as (values
    ('Sekunden','s','Sekunden',1::numeric,1::numeric), ('Sekunden','min','Minuten',60,1), ('Sekunden','h','Stunden',3600,1),
    ('Minuten','s','Sekunden',1,60), ('Minuten','min','Minuten',1,1), ('Minuten','h','Stunden',60,1),
    ('Stunden','s','Sekunden',1,3600), ('Stunden','min','Minuten',1,60), ('Stunden','h','Stunden',1,1)
  ), cand as (
    select k, label, mul, dv from fam
      where base_unit = p_unit
        and (mul = dv or (mul / dv <= greatest(1, p_answer * 10) and mul / dv * 1000000000 >= p_answer))
    union all
    select k, label, mul, dv from tm
      where base_unit = p_unit
        and k = (case when p_answer * (case p_unit when 'Sekunden' then 1 when 'Minuten' then 60 else 3600 end) >= 3600 then 'h'
                      when p_answer * (case p_unit when 'Sekunden' then 1 when 'Minuten' then 60 else 3600 end) >= 60 then 'min'
                      else 's' end)
    union all
    select 'x1', p_unit, 1::numeric, 1::numeric
      where not exists (select 1 from fam where base_unit = p_unit) and not exists (select 1 from tm where base_unit = p_unit)
  )
  select coalesce(jsonb_agg(jsonb_build_object('key', k, 'label', label, 'mul', mul, 'div', dv) order by mul / dv), '[]'::jsonb)
  from cand $$;

notify pgrst, 'reload schema';

commit;
