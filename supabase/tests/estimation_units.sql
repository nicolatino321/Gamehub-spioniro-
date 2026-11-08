-- Prüft die Einheiten-Logik der Schätzfragen (nur Lesen/Rechnen, ändert keine Daten).
-- Aufruf: ssh spioniro-pi 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/tests/estimation_units.sql
do $$
declare o jsonb;
begin
  -- Zähleinheiten: genau eine Einheit, keine Tausend/Millionen/Milliarden-Auswahl
  assert jsonb_array_length(private.estimation_unit_options('Menschen', 83000000)) = 1, 'Menschen: genau eine Einheit';
  assert jsonb_array_length(private.estimation_unit_options('Euro', 5e9)) = 1, 'Euro: genau eine Einheit';
  assert jsonb_array_length(private.estimation_unit_options('Mal', 8)) = 1, 'Mal bleibt fest';
  -- Zeit: immer Stunden, nur bei Antworten unter 1 h Minuten, unter 1 min Sekunden
  assert private.estimation_unit_options('Minuten', 3000)->0->>'key' = 'h', 'Minuten-Frage mit großer Antwort → Stunden';
  assert private.estimation_unit_options('Sekunden', 200000)->0->>'key' = 'h', 'Sekunden-Frage mit großer Antwort → Stunden';
  assert private.estimation_unit_options('Stunden', 40)->0->>'key' = 'h', 'Stunden bleiben Stunden';
  assert private.estimation_unit_options('Minuten', 45)->0->>'key' = 'min', 'kleine Antwort → Minuten';
  assert private.estimation_unit_options('Sekunden', 30)->0->>'key' = 's', 'sehr kleine Antwort → Sekunden';
  assert jsonb_array_length(private.estimation_unit_options('Minuten', 3000)) = 1, 'Zeit: genau eine Einheit';
  -- Echt andere Einheiten bleiben wählbar
  assert jsonb_array_length(private.estimation_unit_options('Kilometer', 40075)) = 2, 'Kilometer: Meter + Kilometer';
  assert jsonb_array_length(private.estimation_unit_options('Kilogramm', 70)) = 2, 'Kilogramm: Gramm + Kilogramm';
  -- Umrechnung exakt: 1.000 m = 1 km, 90 min bei Basis Minuten, 3 h bei Basis Sekunden
  assert private.estimation_to_base(1000, 'Kilometer', 40075, 'm') = 1, '1000 m = 1 km';
  assert private.estimation_to_base(3, 'Sekunden', 200000, 'h') = 10800, '3 h = 10800 s';
  assert private.estimation_to_base(2, 'Minuten', 3000, 'h') = 120, '2 h = 120 min';
  assert private.estimation_to_base(5, 'Menschen', 100, null) = 5, 'ohne Schlüssel gilt die Basiseinheit';
  begin
    perform private.estimation_to_base(5, 'Menschen', 100, 'x1e6');
    assert false, 'Millionen dürfen nicht mehr akzeptiert werden';
  exception when others then
    assert sqlerrm = 'Ungültige Einheit', 'falsche Fehlermeldung: ' || sqlerrm;
  end;
  raise notice 'Einheiten-Logik OK';
end $$;
