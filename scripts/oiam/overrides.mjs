// One in a Million – redaktionelle Korrekturen der Vorab-Stufe (0 = gewöhnlich … 5 = One in a Million).
//
// Nur für offensichtliche Fehleinschätzungen des Bekanntheitsmaßes bei deutschsprachigen Spielern
// (Sitelinks/Aufrufe messen weltweite Bekanntheit, nicht „was Spieler hier zuerst nennen“).
// Es sind Schätzungen, keine Messwerte: Sie wirken wie die automatische Vorab-Stufe und werden mit wachsender
// Spielerzahl durch die echten Antwortstatistiken ersetzt (private.oiam_blend_tier). Schlüssel = Anzeigename.
export const OVERRIDES = {
  'land-eu': { Deutschland: 0, Frankreich: 0, Italien: 0, Spanien: 0, 'Vereinigtes Königreich': 0, Österreich: 1, Schweiz: 1, Niederlande: 1,
    Polen: 1, Griechenland: 1, Dänemark: 2, Schweden: 1, Norwegen: 1, Portugal: 1, Türkei: 1, Russland: 1, Belgien: 2 },
  'land-welt': { Deutschland: 0, USA: 0, Frankreich: 0, Italien: 0, Spanien: 0, China: 0, Japan: 0, Russland: 0, Brasilien: 1, Kanada: 1,
    Australien: 1, Indien: 1, Mexiko: 1, Österreich: 1, Schweiz: 1, 'Vereinigtes Königreich': 0 },
  'hauptstadt-eu': { Berlin: 0, Paris: 0, Rom: 0, London: 0, Madrid: 0, Wien: 1, Amsterdam: 1, Prag: 1, Warschau: 1, Bern: 2 },
  'hauptstadt-welt': { Berlin: 0, Paris: 0, Rom: 0, London: 0, Madrid: 0, Washington: 0, Tokio: 0, Peking: 0, Moskau: 1, Wien: 1 },
};
