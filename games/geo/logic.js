/**
 * logic.js – GeoGuessr: reine Spiellogik ohne DOM (läuft im Browser und in Node für Tests).
 *   Entfernung (Haversine, Erdradius 6371,0088 km), Punkte (5000 · e^(−km/1500), max. 5000 je Runde,
 *   25.000 je Partie), Formatierung, Partie-Datenmodell (Kandidaten → 5 Runden), Auswahl mit Gedächtnis (zuletzt
 *   gesehene Orte kommen nicht wieder), Karten „Welt“ und „EU“.
 * Die Punkteformel ist 1:1 in supabase/schema/73_geoguessr.sql (private.geo_points) gespiegelt.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GeoLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ROUNDS = 5, MAX_ROUND = 5000, SCALE_KM = 1500, EARTH_KM = 6371.0088, CANDIDATES = 20, PANO_TOLERANCE_M = 1500;   // 20 Kandidaten: genug Reserve für Orte ohne Straßenbild
  // Zufallsversatz um den Pool-Ort (wie private.geo_offset in 73_geoguessr.sql): 1–35 km, flächengleich verteilt → die meisten
  // Orte liegen draußen (Vororte, Landstraßen, Dörfer) wie bei GeoGuessr. Kleinstaaten bekommen einen kleineren Radius
  // (sonst landet man im Nachbarland). Die Straßenbildsuche darf bis OFFSET_SEARCH_M vom Punkt abweichen.
  var OFFSET_MIN_KM = 1, OFFSET_MAX_KM = 35, OFFSET_SEARCH_M = 6000, OFFSET_TOLERANCE_M = 6500;
  var OFFSET_CAP_KM = { 'Monaco': 2, 'Macau': 3, 'Andorra': 5, 'Malta': 8, 'Hongkong': 8, 'Singapur': 8, 'Luxemburg': 10, 'Brunei': 10, 'Israel': 15, 'Montenegro': 15, 'Katar': 20, 'Zypern': 20, 'Slowenien': 20, 'Puerto Rico': 25, 'Ruanda': 25, 'Belgien': 25 };
  function maxOffsetKm(country) { return OFFSET_CAP_KM[country] || OFFSET_MAX_KM; }

  // EU-Modus: die 27 Mitgliedstaaten (= private.geo_is_eu in 73_geoguessr.sql)
  var EU_COUNTRIES = ['Belgien', 'Bulgarien', 'Dänemark', 'Deutschland', 'Estland', 'Finnland', 'Frankreich', 'Griechenland', 'Irland', 'Italien', 'Kroatien', 'Lettland', 'Litauen', 'Luxemburg', 'Malta', 'Niederlande', 'Österreich', 'Polen', 'Portugal', 'Rumänien', 'Schweden', 'Slowakei', 'Slowenien', 'Spanien', 'Tschechien', 'Ungarn', 'Zypern'];
  // Gedächtnis der Auswahl: so viele zuletzt gesehene Orte werden gemieden; die letzten RECENT_COUNTRY dämpfen ihr Land
  var SEEN_LIMIT = 200, RECENT_COUNTRY = 10;
  var CITY_RADIUS_M = 250, CITY_SPREAD_KM = 1.2;   // Rückfall um den Pool-Ort: Bild bleibt ≤ 1,5 km entfernt
  function isEu(country) { return EU_COUNTRIES.indexOf(country) >= 0; }
  function normRegion(r) { return r === 'eu' ? 'eu' : 'world'; }
  function regionPool(pool, region) { return normRegion(region) === 'eu' ? pool.filter(function (l) { return isEu(l.country); }) : pool; }
  // Ortsart: 'town' (nahe Städten, locations.js) · 'random' (gewürfelte Stellen, spots.js) · 'mix' (70 % Zufall)
  var SPOT_ID = 100000, MIX_RANDOM = 0.7, ROUND_CHOICES = [3, 5, 10, 0], MOVE_MODES = ['move', 'nomove', 'nmpz'], TIME_CHOICES = [0, 30, 60, 120];
  function isSpot(id) { return Number(id) > SPOT_ID; }
  function normKind(k) { return k === 'random' || k === 'mix' ? k : 'town'; }
  function kindOf(l) { return l.kind === 'random' ? 'random' : 'town'; }
  /** Einstellungen einer Solo-Partie; total 0 = endlos, time 0 = ohne Limit. */
  function normOptions(o) {
    o = o || {};
    var total = o.total == null ? ROUNDS : Number(o.total), time = Number(o.time) || 0;
    return { region: normRegion(o.region), kind: normKind(o.kind), total: ROUND_CHOICES.indexOf(total) >= 0 ? total : ROUNDS,
      mm: MOVE_MODES.indexOf(o.mm) >= 0 ? o.mm : 'move', time: TIME_CHOICES.indexOf(time) >= 0 ? time : 0 };
  }
  /** Start-Blickrichtung (0–359°) aus einem Text: Daily = Tag + Ort (alle sehen dasselbe), sonst Partie + Ort (Neuladen dreht nicht). */
  function viewHeading(seed) {
    var h = 2166136261, s = String(seed);
    for (var i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0) % 360;
  }

  function rad(d) { return d * Math.PI / 180; }
  /** Großkreisdistanz in Metern (Haversine). */
  function distanceM(lat1, lng1, lat2, lng2) {
    var dLat = rad(lat2 - lat1), dLng = rad(lng2 - lng1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * EARTH_KM * 1000 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }
  /** Rundenpunkte 0 … 5000: je näher, desto mehr. Bis 25 m = volle Punktzahl. */
  function points(distM) {
    var m = Math.max(0, Number(distM) || 0);
    if (m <= 25) return MAX_ROUND;
    return Math.max(0, Math.min(MAX_ROUND, Math.round(MAX_ROUND * Math.exp(-(m / 1000) / SCALE_KM))));
  }
  /** Punkt im Abstand 1–maxKm (Standard 35 km) um (lat,lng); u1/u2 ∈ [0,1] bestimmen Abstand (√u1, flächengleich) und Richtung. */
  function offsetPoint(lat, lng, u1, u2, maxKm) {
    var hi = Math.min(OFFSET_MAX_KM, maxKm || OFFSET_MAX_KM), lo = Math.min(OFFSET_MIN_KM, hi / 4);
    var d = (lo + Math.sqrt(u1) * (hi - lo)) / EARTH_KM, b = 2 * Math.PI * u2;
    var la1 = rad(lat), lo1 = rad(lng);
    var la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
    var lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
    var lngDeg = ((lo2 * 180 / Math.PI + 540) % 360) - 180;
    return { lat: la2 * 180 / Math.PI, lng: lngDeg };
  }
  /** Serverformat → intern: Der Server liefert lat/lng = Pool-Ort (für ältere Clients) und olat/olng = Zufallspunkt.
   *  Intern ist lat/lng der Suchpunkt, clat/clng der Pool-Ort (Rückfall). Bereits interne Einträge bleiben unverändert. */
  function normalizePlanItem(p) {
    if (!p || p.olat == null || p.olng == null || !isFinite(Number(p.olat)) || !isFinite(Number(p.olng))) return p;
    return { id: p.id, lat: Number(p.olat), lng: Number(p.olng), clat: Number(p.lat), clng: Number(p.lng), alt: p.alt };
  }
  /** Anzeigename eines Ziels: Der Ort liegt bis 35 km neben der Stadt → „Nähe Lyon“ */
  function placeName(name) { return !name ? '' : /^(Bei |\d+ km von )/.test(name) ? name : 'Nähe ' + name; }
  function formatDistance(distM) {
    var m = Math.max(0, Number(distM) || 0);
    if (m < 1000) return Math.round(m).toLocaleString('de-DE') + ' m';
    var km = m / 1000;
    if (km < 10) return km.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' km';
    return Math.round(km).toLocaleString('de-DE') + ' km';
  }
  /** Einordnung eines Rundenwerts (0–5000) für die Anzeige */
  function pointsLabel(p) {
    p = Number(p) || 0;
    if (p >= 4900) return { text: 'Volltreffer!', cls: 'lvl-5' };
    if (p >= 4000) return { text: 'Super!', cls: 'lvl-4' };
    if (p >= 2500) return { text: 'Gut', cls: 'lvl-3' };
    if (p >= 1000) return { text: 'Geht so', cls: 'lvl-2' };
    if (p >= 250) return { text: 'Weit weg', cls: 'lvl-1' };
    return { text: 'Daneben', cls: 'lvl-0' };
  }
  /** Schaden im Duell (wie GeoGuessr): (bester Wert − eigener Wert) × Multiplikator; Multiplikator ×1, ×1, ×1,5, ×1,5, ×2 … */
  // Schadensmultiplikator je Runde: off ×1 fest, slow (Standard) +0,5 alle 2 Runden, fast +0,5 je Runde, rapid +1 je Runde
  function multiplier(round, mode) {
    var r = Math.max(1, round);
    if (mode === 'off') return 1;
    if (mode === 'fast') return 1 + 0.5 * (r - 1);
    if (mode === 'rapid') return 1 + (r - 1);
    return 1 + 0.5 * Math.floor((r - 1) / 2);
  }
  // Zuwachs des eigenen Multiplikators je gewonnener Runde (individuelle Multiplikatoren)
  function multStep(mode) { return mode === 'off' ? 0 : mode === 'rapid' ? 1 : 0.5; }
  function damage(best, own, mult) { return Math.max(0, Math.round((best - own) * mult)); }
  function hpLevel(hp, max) { var f = max > 0 ? hp / max : 0; return f > 0.5 ? 'hp-ok' : f > 0.25 ? 'hp-mid' : 'hp-low'; }
  function formatMult(m) { return '×' + String(m).replace('.', ','); }
  function formatPoints(p) { return Math.round(Number(p) || 0).toLocaleString('de-DE'); }

  /** Ersatzpunkte nah am Pool-Ort, falls um die Zufallspunkte kein Straßenbild liegt – damit nicht immer genau dieselbe
   *  Stelle in der Ortsmitte erscheint. Deterministisch aus dem Suchpunkt: im Daily für alle gleich, sonst je Partie neu. */
  function cityPoints(loc) {
    if (!loc || !isFinite(loc.clat) || !isFinite(loc.clng)) return [];
    var seed = (Math.abs(Math.round(loc.lat * 1e5) * 31 + Math.round(loc.lng * 1e5) * 17) % 2147483646) + 1;
    var rnd = function () { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
    rnd(); rnd();
    return [0, 1, 2].map(function () { var p = offsetPoint(loc.clat, loc.clng, rnd(), rnd(), CITY_SPREAD_KM); return { lat: p.lat, lng: p.lng }; });
  }
  /** Zuletzt gesehene Orte fortschreiben (neueste am Ende, ohne Dopplungen, begrenzt). */
  function addSeen(list, id) {
    var out = (Array.isArray(list) ? list : []).map(Number).filter(function (x) { return Number.isInteger(x) && x !== Number(id); });
    out.push(Number(id));
    return out.slice(-SEEN_LIMIT);
  }
  /** Zufällige Kandidaten ohne Dopplungen, möglichst aus verschiedenen Ländern.
   *  opts.region: 'world' | 'eu' · opts.seen: zuletzt gesehene Orts-IDs (neueste am Ende).
   *  Je Land ein noch nicht gesehener Ort; Länder mit vielen Orten kommen häufiger dran als solche mit nur einem
   *  (Gewicht √Anzahl), gerade gespielte Länder seltener. (Server: private.geo_pick_plan) */
  function pickCandidates(pool, n, rng, opts) {
    rng = rng || Math.random; n = n || CANDIDATES; opts = opts || {};
    var kind = normKind(opts.kind), skip = {};
    (opts.exclude || []).forEach(function (id) { skip[id] = 1; });
    var arr = regionPool(pool, opts.region).filter(function (l) { return !skip[l.id] && (kind === 'mix' || kindOf(l) === kind); }), out = [];
    for (var i = arr.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
    var seen = (Array.isArray(opts.seen) ? opts.seen : []).slice(-SEEN_LIMIT), seenAt = {}, recent = {};
    seen.forEach(function (id, k) { seenAt[id] = k + 1; });
    seen.slice(-RECENT_COUNTRY).forEach(function (id) { for (var m = 0; m < arr.length; m++) if (arr[m].id === id) { recent[arr[m].country] = (recent[arr[m].country] || 0) + 1; break; } });
    var by = {}, names = [];
    arr.forEach(function (l) { if (!by[l.country]) { by[l.country] = []; names.push(l.country); } by[l.country].push(l); });
    var rank = function (a, b) { return (seenAt[a.id] || 0) - (seenAt[b.id] || 0); };   // nie gesehen zuerst, dann am längsten her
    names.map(function (c) {
      var list = by[c];
      if (kind === 'mix') {       // je Land würfeln, ob die Zufallsstelle oder der Stadtort dran ist
        var want = rng() < MIX_RANDOM ? 'random' : 'town', part = list.filter(function (l) { return kindOf(l) === want; });
        if (part.length) list = part;
      }
      var best = list.slice().sort(rank)[0];
      return { l: best, used: seenAt[best.id] ? 1 : 0, key: -Math.log(1 - rng() * 0.999999) / (Math.sqrt(by[c].length) / (1 + (recent[c] || 0))) };
    }).sort(function (a, b) { return (a.used - b.used) || (a.key - b.key); }).slice(0, n).forEach(function (x) { out.push(x.l); });
    arr.slice().sort(rank).forEach(function (l) { if (out.length < n && out.indexOf(l) < 0) out.push(l); });   // weniger Länder als Kandidaten: auffüllen
    // Jede Partie bekommt eigene Punkte um die Pool-Orte (clat/clng = Pool-Ort als Rückfallebene ohne Abdeckung)
    // alt = zwei Ersatzpunkte näher an der Stadt (60 % / 30 % des Radius), falls am ersten Punkt kein Straßenbild ist
    return out.map(function (l) {
      if (kindOf(l) === 'random') return { id: l.id, lat: l.lat, lng: l.lng, clat: l.lat, clng: l.lng };   // schon zufällig und geprüft
      var mx = maxOffsetKm(l.country), o = offsetPoint(l.lat, l.lng, rng(), rng(), mx);
      var alt = [0.6, 0.3].map(function (f) { var a = offsetPoint(l.lat, l.lng, rng(), rng(), mx * f); return [a.lat, a.lng]; });
      return { id: l.id, lat: o.lat, lng: o.lng, clat: l.lat, clng: l.lng, alt: alt };
    });
  }

  function berlinDay(date) {
    try { return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(date || new Date()); }
    catch (_) { return (date || new Date()).toISOString().slice(0, 10); }
  }

  /** Neue Partie (Client-Datenmodell; der Server liefert dasselbe Format). */
  function newGame(o) {
    var s = normOptions(o);
    return { id: o.id || null, mode: o.mode || 'free', region: s.region, kind: s.kind, total: s.total, mm: s.mm, time: s.time, day: o.day || null, official: !!o.official, plan: o.plan.slice(),
      rounds: [], skipped: [], score: 0, distance_m: 0, status: 'active', started_at: o.started_at || new Date().toISOString(),
      finished_at: null, current: null };
  }
  /** Nächster spielbarer Kandidat: Planposition nach der letzten gespielten/übersprungenen. */
  function nextCandidate(game) {
    var used = {};
    game.rounds.forEach(function (r) { used[r.loc] = 1; });
    (game.skipped || []).forEach(function (id) { used[id] = 1; });
    var minIdx = -1;
    game.plan.forEach(function (p, i) { if (used[p.id] && i > minIdx) minIdx = i; });
    for (var i = minIdx + 1; i < game.plan.length; i++) if (!used[game.plan[i].id]) return game.plan[i];
    return null;
  }
  /** Zielposition: die gefundene Panorama-Position, wenn sie nahe am gespeicherten Ort liegt (sonst der Ort). */
  function target(loc, pano) {
    if (pano && isFinite(pano.lat) && isFinite(pano.lng)) {
      // Zufallspunkt: Bild bis 6 km entfernt (Suchradius); Pool-Ort (Rückfall) bzw. alter Plan ohne clat: 1,5 km
      if (distanceM(loc.lat, loc.lng, pano.lat, pano.lng) <= (isFinite(loc.clat) ? OFFSET_TOLERANCE_M : PANO_TOLERANCE_M)) return { lat: pano.lat, lng: pano.lng };
      if (Array.isArray(loc.alt) && loc.alt.some(function (a) { return distanceM(a[0], a[1], pano.lat, pano.lng) <= OFFSET_TOLERANCE_M; })) return { lat: pano.lat, lng: pano.lng };
      if (isFinite(loc.clat) && isFinite(loc.clng) && distanceM(loc.clat, loc.clng, pano.lat, pano.lng) <= PANO_TOLERANCE_M) return { lat: pano.lat, lng: pano.lng };
    }
    return { lat: loc.lat, lng: loc.lng };
  }
  /** Rundenergebnis lokal berechnen (Gäste / nicht gewertete Partien). */
  function applyGuess(game, loc, guess, pano, at) {
    // Ziel ist der Punkt aus dem Plan (Zufallsversatz bzw. Zufallsstelle) – `loc` aus dem Ortspool liefert nur Name/Land
    var item = (game.plan || []).filter(function (p) { return p.id === loc.id; })[0];
    var t = target(item || loc, pano);
    var d = distanceM(t.lat, t.lng, guess.lat, guess.lng), p = points(d);
    var round = { n: game.rounds.length + 1, loc: loc.id, lat: t.lat, lng: t.lng, glat: guess.lat, glng: guess.lng,
      dist_m: Math.round(d), points: p, at: at || new Date().toISOString(), name: loc.name || '', country: loc.country || '' };
    game.rounds.push(round);
    game.score += p; game.distance_m += round.dist_m;
    var total = totalOf(game);
    if (total && game.rounds.length >= total) { game.status = 'finished'; game.finished_at = round.at; }
    game.current = null;
    return round;
  }
  function totalOf(g) { return !g || g.total == null ? ROUNDS : g.total; }
  /** Endlose Partie: Kandidaten nachlegen, bevor der Plan leer wird. */
  function extendPlan(game, pool, rng, seen) {
    if (totalOf(game) !== 0) return false;
    var used = {}; game.rounds.forEach(function (r) { used[r.loc] = 1; }); (game.skipped || []).forEach(function (id) { used[id] = 1; });
    if (game.plan.filter(function (p) { return !used[p.id]; }).length >= 6) return false;
    var more = pickCandidates(pool, CANDIDATES, rng, { region: game.region, kind: game.kind, seen: seen, exclude: game.plan.map(function (p) { return p.id; }) });
    game.plan = game.plan.concat(more);
    return more.length > 0;
  }
  function sanitizeGame(g) {
    if (!g || typeof g !== 'object' || !Array.isArray(g.plan) || !g.plan.length) return null;
    var plan = g.plan.map(normalizePlanItem).map(function (p) {
      var o = { id: Number(p.id), lat: Number(p.lat), lng: Number(p.lng) };
      if (p.clat != null && p.clng != null && isFinite(Number(p.clat)) && isFinite(Number(p.clng))) { o.clat = Number(p.clat); o.clng = Number(p.clng); }
      if (Array.isArray(p.alt)) { var alt = p.alt.map(function (a) { return [Number(a && a[0]), Number(a && a[1])]; }).filter(function (a) { return isFinite(a[0]) && isFinite(a[1]); }).slice(0, 3); if (alt.length) o.alt = alt; }
      return o;
    })
      .filter(function (p) { return Number.isInteger(p.id) && isFinite(p.lat) && isFinite(p.lng); });
    if (!plan.length) return null;
    var daily = g.mode === 'daily', o = normOptions(daily ? {} : g);
    var rounds = Array.isArray(g.rounds) ? g.rounds.filter(function (r) { return r && Number.isInteger(Number(r.loc)) && isFinite(Number(r.dist_m)); }).slice(0, o.total || 1000).map(function (r, i) {
      return { n: i + 1, loc: Number(r.loc), lat: Number(r.lat), lng: Number(r.lng), glat: Number(r.glat), glng: Number(r.glng),
        dist_m: Math.round(Number(r.dist_m)), points: Math.max(0, Math.min(MAX_ROUND, Math.round(Number(r.points) || 0))), at: String(r.at || ''),
        name: String(r.name || ''), country: String(r.country || '') };
    }) : [];
    var score = rounds.reduce(function (s, r) { return s + r.points; }, 0), dist = rounds.reduce(function (s, r) { return s + r.dist_m; }, 0);
    var status = (o.total && rounds.length >= o.total) || (!o.total && g.status === 'finished' && rounds.length) ? 'finished' : (g.status === 'abandoned' ? 'abandoned' : 'active');
    var cur = g.current && Number.isInteger(Number(g.current.loc)) ? { loc: Number(g.current.loc), pano: String(g.current.pano || ''), lat: Number(g.current.lat), lng: Number(g.current.lng),
      glat: isFinite(Number(g.current.glat)) && g.current.glat !== null ? Number(g.current.glat) : null, glng: isFinite(Number(g.current.glng)) && g.current.glng !== null ? Number(g.current.glng) : null } : null;
    if (cur && Number(g.current.deadline) > 0) cur.deadline = Number(g.current.deadline);
    return { id: g.id ? String(g.id) : null, mode: daily ? 'daily' : 'free', region: o.region, kind: o.kind, total: o.total, mm: o.mm, time: o.time, day: g.day ? String(g.day).slice(0, 10) : null, official: !!g.official,
      plan: plan, rounds: rounds, skipped: Array.isArray(g.skipped) ? g.skipped.map(Number).filter(Number.isInteger) : [],
      score: score, distance_m: dist, status: status, started_at: String(g.started_at || ''), finished_at: g.finished_at ? String(g.finished_at) : null, current: cur };
  }
  /** Serverformat (gleiche Felder) in das Client-Modell übernehmen – Serverpartien sind immer gewertet. */
  function fromServer(g) { return g ? sanitizeGame(Object.assign({}, g, { official: true })) : null; }
  function roundsLeft(game) { return totalOf(game) ? Math.max(0, totalOf(game) - (game ? game.rounds.length : 0)) : Infinity; }

  return { ROUNDS: ROUNDS, MAX_ROUND: MAX_ROUND, MAX_GAME: MAX_ROUND * ROUNDS, SCALE_KM: SCALE_KM, CANDIDATES: CANDIDATES, EARTH_KM: EARTH_KM, PANO_TOLERANCE_M: PANO_TOLERANCE_M,
    distanceM: distanceM, offsetPoint: offsetPoint, normalizePlanItem: normalizePlanItem, maxOffsetKm: maxOffsetKm, placeName: placeName, OFFSET_MIN_KM: OFFSET_MIN_KM, OFFSET_MAX_KM: OFFSET_MAX_KM, OFFSET_SEARCH_M: OFFSET_SEARCH_M, OFFSET_TOLERANCE_M: OFFSET_TOLERANCE_M, points: points, pointsLabel: pointsLabel, multiplier: multiplier, multStep: multStep, damage: damage, hpLevel: hpLevel, formatMult: formatMult, formatDistance: formatDistance, formatPoints: formatPoints, pickCandidates: pickCandidates,
    SPOT_ID: SPOT_ID, isSpot: isSpot, normOptions: normOptions, totalOf: totalOf, extendPlan: extendPlan, viewHeading: viewHeading,
    EU_COUNTRIES: EU_COUNTRIES, SEEN_LIMIT: SEEN_LIMIT, CITY_RADIUS_M: CITY_RADIUS_M, isEu: isEu, regionPool: regionPool, cityPoints: cityPoints, addSeen: addSeen,
    berlinDay: berlinDay, newGame: newGame, nextCandidate: nextCandidate, target: target, applyGuess: applyGuess, sanitizeGame: sanitizeGame, fromServer: fromServer, roundsLeft: roundsLeft };
});
