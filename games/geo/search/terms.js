/**
 * terms.js – Geo-Suche: Begriffs-Pool.
 *   Alltagsdinge, die man in Street View gut findet. Stufe 1 = fast überall, 2 = muss man suchen, 3 = etwas Glück/Gegend nötig.
 *   Bewusst nichts sehr Seltenes (kein „Zebra“, kein „Elch“): eine Partie soll in 5–15 Minuten machbar sein.
 *   GeoSearchTerms.pick(n, { level, custom, source, seed }) → [{ id, label, lvl }]
 */
window.GeoSearchTerms = (function () {
  'use strict';
  var L1 = [
    'Rotes Auto', 'Weißes Auto', 'Schwarzes Auto', 'Blaues Auto', 'Bus', 'Lkw', 'Fahrrad', 'Motorrad', 'Ampel', 'Stoppschild',
    'Zebrastreifen', 'Bushaltestelle', 'Brücke', 'Kirche', 'Palme', 'Hund', 'Fußgänger', 'Parkplatz', 'Mülltonne', 'Laterne',
    'Zaun', 'Kreisverkehr', 'Tankstelle', 'Supermarkt', 'Werbeplakat', 'Fahne', 'Strommast', 'Sitzbank', 'Baustelle', 'Hochhaus',
    'Gelbes Schild', 'Briefkasten', 'Restaurant', 'Mehrspurige Straße', 'Feldweg', 'Baum mitten auf dem Platz', 'Garage', 'Balkon mit Pflanzen',
  ];
  var L2 = [
    'Gelbes Auto', 'Grünes Auto', 'Taxi', 'Polizeiauto', 'Krankenwagen', 'Traktor', 'Wohnmobil', 'Roller', 'Kinderwagen', 'Fahrradfahrer',
    'Jogger', 'Person mit Regenschirm', 'Person mit Hut', 'Hund an der Leine', 'Kuh', 'Pferd', 'Schaf', 'Katze', 'Taube', 'Kran',
    'Bahnübergang', 'Zug', 'Straßenbahn', 'Boot', 'Spielplatz', 'Fußballplatz', 'Basketballkorb', 'Tennisplatz', 'Friedhof', 'Brunnen',
    'Statue', 'Graffiti', 'Wandbild', 'Fachwerkhaus', 'Holzhaus', 'Rote Haustür', 'Blaues Haus', 'Marktstand', 'Sonnenschirm', 'Tunnel',
    'Strand', 'See', 'Berg mit Schnee', 'Windrad', 'Kaktus', 'Wasserturm', 'Parkhaus', 'Telefonzelle', 'Geldautomat', 'Apotheke',
    'Schule', 'Hotel', 'Moschee', 'Tempel', 'Burg oder Schloss', 'Feuerwehrhaus', 'Eisdiele', 'Bäckerei', 'Container', 'Leiter',
    'Umzugswagen', 'Lieferwagen', 'Mülllaster', 'Gerüst am Haus', 'Rutsche', 'Schaukel', 'Bahnhof', 'Fähre', 'Hängebrücke', 'Ortsschild',
  ];
  var L3 = [
    'Rollstuhlfahrer', 'Feuerwehrauto', 'Schulbus', 'Tuk-Tuk', 'Cabrio', 'Oldtimer', 'Pickup mit Ladung', 'Pferdekutsche', 'Person auf einer Leiter', 'Bauarbeiter mit Helm',
    'Esel', 'Ziege', 'Kamel', 'Hühner', 'Möwe', 'Leuchtturm', 'Wasserfall', 'Sonnenblumenfeld', 'Weinberg', 'Golfplatz',
    'Freibad', 'Riesenrad', 'Windmühle', 'Seilbahn', 'Gartenzwerg', 'Eiswagen', 'Food-Truck',
    'Kind auf Fahrrad', 'Skateboarder', 'Person mit Einkaufswagen', 'Straßenmusiker', 'Polizist', 'Postbote', 'Gruppe Schulkinder', 'Reiter', 'Paddelboot', 'Wohnwagen am See',
  ];
  var POOL = [];
  [[L1, 1], [L2, 2], [L3, 3]].forEach(function (g) { g[0].forEach(function (label, i) { POOL.push({ id: 'p' + g[1] + '-' + i, label: label, lvl: g[1] }); }); });

  // Mischung je Schwierigkeit (Anteile der Stufen 1/2/3)
  var MIX = { easy: [0.6, 0.4, 0], mixed: [0.3, 0.5, 0.2], hard: [0.1, 0.5, 0.4] };

  function rng(seed) {
    var s = (seed >>> 0) || (Date.now() >>> 0);
    return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(a, r) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

  // Eigene Begriffe: eine Zeile oder Komma = ein Begriff, 2–40 Zeichen, ohne Duplikate
  function parseCustom(text) {
    var seen = {}, out = [];
    String(text || '').split(/[\n,;]+/).forEach(function (raw) {
      var t = raw.replace(/\s+/g, ' ').trim().slice(0, 40);
      var k = t.toLowerCase();
      if (t.length < 2 || seen[k]) return;
      seen[k] = 1; out.push(t);
    });
    return out.slice(0, 30);
  }

  // source: 'pool' | 'mix' (Pool + eigene) | 'custom'
  function pick(n, o) {
    o = o || {};
    var r = rng(o.seed), custom = parseCustom(o.custom).map(function (label, i) { return { id: 'c' + i, label: label, lvl: 0 }; });
    var source = o.source || 'pool';
    if (source === 'custom') return shuffle(custom, r).slice(0, n);
    var out = [];
    if (source === 'mix') out = shuffle(custom, r).slice(0, Math.min(custom.length, Math.ceil(n / 2)));
    var left = n - out.length, mix = MIX[o.level] || MIX.mixed;
    var byLvl = [1, 2, 3].map(function (l) { return shuffle(POOL.filter(function (t) { return t.lvl === l; }), r); });
    var want = mix.map(function (p) { return Math.round(p * left); });
    while (want[0] + want[1] + want[2] > left) want[want.indexOf(Math.max.apply(null, want))]--;
    while (want[0] + want[1] + want[2] < left) want[1]++;
    want.forEach(function (k, i) { out = out.concat(byLvl[i].slice(0, k)); });
    return shuffle(out.filter(function (t, i, a) { return a.findIndex(function (x) { return x.label.toLowerCase() === t.label.toLowerCase(); }) === i; }), r);
  }

  return { POOL: POOL, pick: pick, parseCustom: parseCustom };
})();
