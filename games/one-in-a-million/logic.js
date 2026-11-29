/**
 * logic.js – One in a Million: reine Spiellogik ohne DOM (Browser: window.OiamLogic, Node: require()).
 *
 *  • TIERS               – Seltenheitsstufen (Punkte/Meter, Namen, Farben). Meter = verbindlicher Wert des Servers
 *                          (private.oiam_config 'meters'); npm run test:oiam-logic prüft die Übereinstimmung.
 *  • norm / normAlt      – Antwort-Normalisierung, 1:1 wie private.oiam_norm / private.oiam_norm_alt in SQL.
 *  • fuzzyMax / dist     – erlaubter Tippfehler-Abstand je Länge, Abstand mit Vertauschungen (= SQL).
 *  • matchAnswer         – Abgleich: exakt → Umlaut-Umschreibung → Vorschlag („Meinst du …?“). Vorschläge werden
 *                          nie automatisch gewertet; erst die Bestätigung zählt (Server: oiam_*_answer mit p_confirm).
 *  • priorTiers / shareTier / blendTier – Seltenheitsmodell (= SQL private.oiam_share_tier / private.oiam_blend_tier).
 *  • LAYERS / FACTS      – Erdschichten und Tiefenmarken der Spielwelt (nur Darstellung); SEA_* = Unterwasser-Design.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OiamLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ── Seltenheitsstufen ──────────────────────────────────────────────────────────
  // Punkteskala wie beim Referenzspiel (10/15/30/60/85/100), Tiefe = Punkte × 10 m. Stufe 1 („Zu clever“) liegt
  // nicht auf der Seltenheitsachse: Sie markiert den bekannten „Geheimtipp“, den in Wahrheit viele nennen.
  const TIERS = [
    { id: 0, key: 'common', name: 'Naheliegend',      m: 100,  color: '#a9b4c2', blurb: 'Darauf kommen fast alle.' },
    { id: 1, key: 'clever', name: 'Zu clever',        m: 150,  color: '#ff8f3d', blurb: 'Der bekannte Geheimtipp – den nennen viele.' },
    { id: 2, key: 'solid',  name: 'Solide',           m: 300,  color: '#2ee6c9', blurb: 'Gute Antwort, aber nicht allein damit.' },
    { id: 3, key: 'rare',   name: 'Selten',           m: 600,  color: '#3fa7ff', blurb: 'Darauf kommen nur wenige.' },
    { id: 4, key: 'deep',   name: 'Tiefgang',         m: 850,  color: '#9b6bff', blurb: 'Eine echte Rarität.' },
    { id: 5, key: 'oiam',   name: 'One in a Million', m: 1000, color: '#ffd23f', blurb: 'Eine Antwort unter einer Million.' },
  ];
  const MISS = { id: -1, key: 'miss', name: 'Nichts gefunden', m: 0, color: '#7d7396', blurb: 'Keine gültige Antwort in der Zeit.' };
  function tier(id) { return id >= 0 && id < TIERS.length ? TIERS[id] : MISS; }

  // Seltenheitsachse (ohne „Zu clever“): Rang 0 … 4 ↔ Stufe 0, 2, 3, 4, 5
  const RANK_TIER = [0, 2, 3, 4, 5];
  const tierRank = t => (t <= 1 ? 0 : t - 1);

  // Vorab-Einstufung (vor Spielerdaten): Antworten nach Bekanntheit ordnen, je Antwort ein Gewicht 10^(K·z)
  // (z = Bekanntheit, auf 0 … 1 normiert). Das Gewicht ist ein geschätzter Antwortanteil; maßgeblich ist der Anteil
  // aller bekannteren Antworten davor („wie viele würden etwas Naheliegenderes nennen“). Spieldesign-Schwellen.
  const PRIOR_CUM = [0.40, 0.70, 0.88, 0.96];            // bis 40 % Naheliegend, bis 70 % Solide, … darüber One in a Million
  const PRIOR_K = { name: 2.5, sache: 2.5, kombi: 2.5, wort: 3.2 };
  // Wortfragen (freq = Treffer im Häufigkeitskorpus): Die lange Liste fast unbelegter Wörter wird nicht automatisch
  // „One in a Million“ – erst Wörter, die im Korpus praktisch nie vorkommen (< 3 Treffer), bekommen die höchste Stufe.
  const WORD_FREQ = { rare: 20, deep: 3 };
  function priorTiers(pops, kind, freq) {                  // pops: Bekanntheit je Antwort (beliebige Skala), Rückgabe: Stufen
    const n = pops.length;
    if (freq) {
      const t = priorTiers(pops, kind, null);
      return t.map((x, i) => (x <= 3 ? x : freq[i] >= WORD_FREQ.rare ? 3 : freq[i] >= WORD_FREQ.deep ? 4 : 5));
    }
    if (!n) return [];
    const lo = Math.min(...pops), hi = Math.max(...pops), span = hi - lo || 1;
    const k = PRIOR_K[kind] || 2.5;
    const order = pops.map((p, i) => i).sort((a, b) => pops[b] - pops[a] || a - b);
    const w = order.map(i => Math.pow(10, k * (pops[i] - lo) / span));
    const total = w.reduce((a, b) => a + b, 0);
    const out = new Array(n);
    let cum = 0;
    order.forEach((i, r) => {
      const c = cum / total;
      let rank = PRIOR_CUM.findIndex(x => c < x);
      if (rank < 0) rank = 4;
      out[i] = RANK_TIER[rank];
      cum += w[r];
    });
    return out;
  }
  // Beobachtete Stufe aus dem Anteil der Spieler, die diese Antwort gegeben haben (Spieldesign-Schwellen, keine Messwerte)
  const SHARE_CUTS = [0.08, 0.025, 0.008, 0.002];         // ≥ 8 % Naheliegend, ≥ 2,5 % Solide, ≥ 0,8 % Selten, ≥ 0,2 % Tiefgang
  const BLEND_K = 150;                                     // ab so vielen gültigen Spielerantworten zählen Statistik und Vorab gleich
  const CLEVER_MIN = 60;                                   // „Zu clever“ erst ab so vielen gültigen Antworten der Frage
  function shareTier(count, total) {
    if (total <= 0) return 5;
    const s = count / total;
    for (let i = 0; i < SHARE_CUTS.length; i++) if (s >= SHARE_CUTS[i]) return RANK_TIER[i];
    return 5;
  }
  function blendTier(prior, count, total) {
    if (total <= 0) return prior;
    const seen = shareTier(count, total);
    // Vorab als selten eingeschätzt, aber tatsächlich häufig genannt → „Zu clever“
    if (total >= CLEVER_MIN && tierRank(prior) >= 2 && tierRank(seen) <= 1) return 1;
    const lambda = total / (total + BLEND_K);
    const v = (1 - lambda) * tierRank(prior) + lambda * tierRank(seen);
    return RANK_TIER[Math.max(0, Math.min(4, Math.round(v + 1e-9)))];
  }

  // ── Normalisierung (identisch zu private.oiam_norm) ──────────────────────────
  // Reihenfolge: ß/Ligaturen → Akzente (inkl. Großbuchstaben) → ASCII-Kleinbuchstaben → Artikel am Anfang → nur a–z0–9.
  const FROM = 'ÄÖÜäöüÀÁÂÃÅĀĂĄàáâãåāăąÇĆČçćčĎĐďđÈÉÊËĒĖĘĚèéêëēėęěĞğÌÍÎÏĪĮİìíîïīįıŁĽĹłľĺÑŃŇñńňÒÓÔÕØŌŐòóôõøōőŔŘŕřŚŠŞȘśšşșŤŢȚťţțÙÚÛŮŪŰŲùúûůūűųÝŸýÿŹŽŻźžż';
  const TO   = 'AOUaouAAAAAAAAaaaaaaaaCCCcccDDddEEEEEEEEeeeeeeeeGgIIIIIIIiiiiiiiLLLlllNNNnnnOOOOOOOoooooooRRrrSSSSssssTTTtttUUUUUUUuuuuuuuYYyyZZZzzz';
  const MAP = {};
  for (let i = 0; i < FROM.length; i++) MAP[FROM[i]] = TO[i];
  const ARTICLE = /^(der|die|das|the|la|le|les|el|il|los|las) +/;

  const WS = /[\t\n\v\f\r   -​  　]+/g;   // = Zeichenklasse in private.oiam_norm
  function norm(input) {
    let s = Array.from(String(input == null ? '' : input)).slice(0, 120).join('');   // Zeichen wie left(…, 120) in SQL
    s = s.replace(/ß|ẞ/g, 'ss').replace(/[Ææ]/g, 'ae').replace(/[Œœ]/g, 'oe');
    let t = '';
    for (const ch of s) t += MAP[ch] || ch;
    t = t.replace(/[A-Z]/g, c => c.toLowerCase());
    t = t.replace(WS, ' ').replace(/^ +| +$/g, '').replace(ARTICLE, '');
    return t.replace(/[^a-z0-9]/g, '');
  }
  // Umlaut-Umschreibung („Muenchen“ = „München“): nur für den exakten Abgleich der Eingabe.
  function normAlt(n) { return String(n).replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'); }

  // Erlaubter Abstand für einen Vorschlag je Länge der normalisierten Eingabe (= private.oiam_fuzzy_max).
  // Kurze Eingaben bekommen keinen Vorschlag; ab Abstand 2 muss zusätzlich der erste Buchstabe stimmen.
  function fuzzyMax(len) { return len <= 3 ? 0 : len <= 6 ? 1 : len <= 10 ? 2 : 3; }

  // Abstand mit Obergrenze (Levenshtein + Vertauschung zweier Nachbarbuchstaben = 1, „Optimal String Alignment“).
  // Liefert max + 1, sobald der Abstand sicher größer ist. = private.oiam_dist in SQL.
  function dist(a, b, max) {
    if (a === b) return 0;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return max + 1;
    if (!la) return Math.min(lb, max + 1);
    if (!lb) return Math.min(la, max + 1);
    let pp = null, prev = new Array(lb + 1), cur = new Array(lb + 1);
    for (let j = 0; j <= lb; j++) prev[j] = j;
    for (let i = 1; i <= la; i++) {
      cur[0] = i; let rowMin = i;
      const ca = a.charCodeAt(i - 1);
      for (let j = 1; j <= lb; j++) {
        const cb = b.charCodeAt(j - 1);
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca === cb ? 0 : 1));
        if (pp && i > 1 && j > 1 && ca === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === cb) v = Math.min(v, pp[j - 2] + 1);
        cur[j] = v; if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
      const t = pp || new Array(lb + 1); pp = prev; prev = cur; cur = t;
    }
    return Math.min(prev[lb], max + 1);
  }

  /**
   * Antwort abgleichen. index = { exact: Map(key → answerId), keys: [[key, answerId], …], pop: Map(answerId → Bekanntheit) }.
   * Ergebnis: { id, how: 'exact'|'alt' } (gewertet), { id, how: 'suggest', dist } (nur Vorschlag) oder
   * { id: null, how: 'none'|'empty' }. Bei mehreren gleich nahen Antworten wird die bekannteste vorgeschlagen.
   */
  function matchAnswer(input, index) {
    const n = norm(input);
    if (!n) return { id: null, how: 'empty', norm: n };
    if (index.exact.has(n)) return { id: index.exact.get(n), how: 'exact', dist: 0, norm: n };
    const alt = normAlt(n);
    if (alt !== n && index.exact.has(alt)) return { id: index.exact.get(alt), how: 'alt', dist: 0, norm: n };
    // Sammelbegriff (passt zu mehreren Antworten): „Zu ungenau“ – nur aus der festen Liste, nie bei falschen Eingaben
    if (index.vague && (index.vague.has(n) || index.vague.has(alt))) return { id: null, how: 'vague', norm: n };
    const max = fuzzyMax(n.length);
    if (!max) return { id: null, how: 'none', norm: n };
    let best = max + 1, cand = [];
    for (const [key, id] of index.keys) {
      if (key.length < 4 || Math.abs(key.length - n.length) > max) continue;
      const d = dist(n, key, Math.min(max, best));
      if (d > max || (d >= 2 && key[0] !== n[0])) continue;
      if (d < best) { best = d; cand = [id]; } else if (d === best) cand.push(id);
    }
    if (!cand.length) return { id: null, how: 'none', norm: n };
    const pop = index.pop || new Map();
    cand.sort((x, y) => (pop.get(y) || 0) - (pop.get(x) || 0) || x - y);
    return { id: cand[0], how: 'suggest', dist: best, norm: n };
  }
  function buildIndex(pairs, pop, vague) {  // pairs: [[key, answerId], …], vague: Sammelbegriffe (normalisiert)
    const exact = new Map();
    for (const [k, id] of pairs) if (!exact.has(k)) exact.set(k, id);
    return { exact, keys: pairs, pop: pop || new Map(), vague: new Set(vague || []) };
  }

  // Sammelbegriffe einer Frage: Wörter, die zu mindestens zwei verschiedenen Antworten passen – Wortanfänge
  // („Spider-Man“ → „Spider-Man: Homecoming“ und „Spider-Man: No Way Home“, „Borussia“, „Bad“) und gemeinsame
  // Schlusswörter ab 4 Zeichen („Retriever“, „Mann“ für Thomas und Heinrich Mann). Mindestens 3 Zeichen und nie eine
  // eigene Schreibweise. forms: [[Schreibweise, Antwort], …]; keys: Set der normalisierten Schreibweisen
  const VAGUE_STOP = new Set(('der die das den dem des ein eine einer eines einem und oder von vom zu zum zur am an im in auf aus bei mit '
    + 'fur uber unter vor nach um bis gegen all alle the a an of and or on in at to for by de del della di du la le les los las el y van von der den ich du er sie es wir '
    + 'mich dich mein dein wer was wie i you me my it is').split(' '));
  function vagueKeys(forms, keys) {
    const by = new Map(), add = (p, ref) => {
      if (p.length < 3 || p.length > 60) return;
      if (!by.has(p)) by.set(p, new Set());
      by.get(p).add(ref);
    };
    for (const [f, ref] of forms) {
      const toks = String(f).replace(/\([^)]*\)/g, ' ').split(/[\s\-–:,.;/&+!?'’„“"]+/).filter(Boolean);
      // nie auf ein Füllwort enden („Schlacht am“, „Der“) und kein Schlusswort nach Präposition („Frankfurt an der Oder“)
      for (let k = 1; k < toks.length; k++) if (!VAGUE_STOP.has(norm(toks[k - 1]))) add(norm(toks.slice(0, k).join(' ')), ref);
      const last = norm(toks[toks.length - 1] || '');
      if (toks.length > 1 && last.length >= 4 && !VAGUE_STOP.has(last) && !VAGUE_STOP.has(norm(toks[toks.length - 2]))) add(last, ref);
    }
    return [...by].filter(([p, refs]) => refs.size >= 2 && !keys.has(p)).map(([p]) => p).sort();
  }

  // ── Spielwelt: Erdschichten und Tiefenmarken (stilisiert, nur Darstellung) ──────
  // top in Metern; Farben gehen fließend ineinander über (Übergang über die obere Hälfte jeder Schicht).
  const LAYERS = [
    { top: 0,    name: 'Mutterboden',   color: '#6e4b31' },
    { top: 60,   name: 'Lehm',          color: '#9a6a43' },
    { top: 400,  name: 'Sand und Kies', color: '#b98f5e' },
    { top: 1100, name: 'Kalkstein',     color: '#b4a88f' },
    { top: 2000, name: 'Sandstein',     color: '#ad6d4e' },
    { top: 3200, name: 'Schiefer',      color: '#5f6672' },
    { top: 4600, name: 'Granit',        color: '#7c6870' },
    { top: 6500, name: 'Tiefengestein', color: '#4c3442' },
    { top: 9000, name: 'Heißes Gestein', color: '#6b2b26' },
  ];
  // Tiefenmarken mit belegbaren Werten (Quellen: ONE_IN_A_MILLION.md, Abschnitt Spielwelt)
  const FACTS = [
    { d: 105,   t: 'Arsenalna (Kyjiw), tiefste U-Bahn-Station der Welt – rund 105 m' },
    { d: 1000,  t: 'Im Mittel wird es pro Kilometer Tiefe etwa 30 °C wärmer' },
    { d: 1100,  t: 'Riesending-Schachthöhle, tiefste Höhle Deutschlands – über 1.100 m' },
    { d: 2200,  t: 'Werjowkina-Höhle, tiefste bekannte Höhle der Welt – über 2.200 m' },
    { d: 2300,  t: 'So viel Fels liegt höchstens über dem Gotthard-Basistunnel' },
    { d: 4000,  t: 'Mponeng (Südafrika), eines der tiefsten Bergwerke – rund 4 km' },
    { d: 5000,  t: 'Fünf Mal „One in a Million“ – die perfekte Runde endet hier' },
    { d: 9101,  t: 'KTB-Bohrung in der Oberpfalz, tiefste Bohrung Deutschlands – 9.101 m' },
    { d: 12262, t: 'Kola-Bohrung, tiefstes Bohrloch der Welt – 12.262 m' },
  ];
  // Unterwasser-Design (Einstellung): Meereszonen und Tiefenmarken des Ozeans statt Erdschichten
  const SEA_LAYERS = [
    { top: 0,    name: 'Sonnenlichtzone',  color: '#3fb3dd' },
    { top: 200,  name: 'Dämmerlichtzone',  color: '#2478b0' },
    { top: 1000, name: 'Mitternachtszone', color: '#164c82' },
    { top: 4000, name: 'Tiefseeebene',     color: '#0e2f5c' },
    { top: 6000, name: 'Tiefseegraben',    color: '#0a1c3c' },
  ];
  const SEA_FACTS = [
    { d: 40,    t: 'Empfohlene Grenze für Sporttaucher – rund 40 m' },
    { d: 200,   t: 'Hier kommt kaum noch Sonnenlicht an – rund 200 m' },
    { d: 332,   t: 'Weltrekord im Gerätetauchen – 332 m (2014)' },
    { d: 1000,  t: 'Ab etwa 1.000 m ist es völlig dunkel' },
    { d: 2000,  t: 'Pottwale tauchen auf Beutejagd bis über 2.000 m' },
    { d: 3800,  t: 'Wrack der Titanic – rund 3.800 m' },
    { d: 5000,  t: 'Fünf Mal „One in a Million“ – die perfekte Runde endet hier' },
    { d: 10900, t: 'Marianengraben, tiefste Stelle der Meere – fast 11.000 m' },
  ];
  const SEA_VERDICTS = [
    [0,   'Noch im flachen Wasser. Da geht noch mehr.'],
    [250, 'Solide getaucht – du kennst dich aus.'],
    [450, 'Tief in der Dämmerzone. Darauf kommen nur wenige.'],
    [650, 'Echte Tiefseeforschung. Respekt.'],
    [850, 'One in a Million. Tiefer taucht kaum jemand.'],
  ];
  const THEMES = {
    earth: { key: 'earth', name: 'Erdinneres', zone: 'Schicht', layers: LAYERS, facts: FACTS },
    sea:   { key: 'sea',   name: 'Unterwasser', zone: 'Zone',   layers: SEA_LAYERS, facts: SEA_FACTS },
  };
  const theme = k => THEMES[k] || THEMES.earth;
  function layerIndex(depth, th) {
    const ls = theme(th).layers;
    let i = 0;
    for (let k = 1; k < ls.length; k++) if (depth >= ls[k].top) i = k;
    return i;
  }
  function layerAt(depth, th) { return theme(th).layers[layerIndex(Math.max(0, depth), th)]; }

  // ── Animation der Antwort (ms) – Server plant die Auflösungsphase im Mehrspieler mit SINK_MAX ─────────
  const SINK_MS = [3200, 3000, 3000, 3400, 4200, 4600];
  const SINK_MAX = 4600;
  function sinkMs(t) { return t >= 0 ? SINK_MS[Math.min(5, t)] : 900; }
  // Easing: weich anfahren, weich abbremsen (kubisch); „Naheliegend“ sinkt träger (Sinus)
  const easeInOutCubic = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const easeInOutSine = x => -(Math.cos(Math.PI * x) - 1) / 2;
  const easeOutCubic = x => 1 - Math.pow(1 - x, 3);

  // ── Formatierung ──────────────────────────────────────────────────────────────
  function fmtDepth(m) { return Math.round(Number(m) || 0).toLocaleString('de-DE') + ' m'; }
  function fmtNum(m) { return Math.round(Number(m) || 0).toLocaleString('de-DE'); }
  // Gesamturteil nach Tiefe je Frage (Durchschnitt in Metern)
  const VERDICTS = [
    [0,   'Knapp unter der Grasnarbe. Da geht noch mehr.'],
    [250, 'Solide gegraben – du kennst dich aus.'],
    [450, 'Tief im Gestein. Darauf kommen nur wenige.'],
    [650, 'Echte Tiefenforschung. Respekt.'],
    [850, 'One in a Million. Tiefer gräbt kaum jemand.'],
  ];
  function verdict(depth, n, th) {
    const avg = n ? depth / n : 0, list = th === 'sea' ? SEA_VERDICTS : VERDICTS;
    let t = list[0][1];
    for (const [min, txt] of list) if (avg >= min) t = txt;
    return t;
  }

  // Teilbares Ergebnis ohne Antworten (kein Spoiler): ein farbiges Quadrat je Frage
  const SHARE_ICON = ['⬜', '🟧', '🟩', '🟦', '🟪', '🟨'];
  function shareText(o) {
    const rows = (o.results || []).map(r => r.tier >= 0 ? SHARE_ICON[r.tier] : '⬛').join('');
    const title = o.daily ? `One in a Million · Daily ${o.day}` : `One in a Million · ${o.total} Fragen`;
    return `${title}\n${rows}\nTiefe: ${fmtDepth(o.depth)}${o.oiam ? ` · ${o.oiam}× One in a Million` : ''}\n${o.url || 'https://spioniro.de/games/one-in-a-million/'}`;
  }

  return {
    vagueKeys, TIERS, MISS, tier, RANK_TIER, tierRank, PRIOR_CUM, PRIOR_K, priorTiers, SHARE_CUTS, BLEND_K, CLEVER_MIN, shareTier, blendTier,
    norm, normAlt, fuzzyMax, dist, matchAnswer, buildIndex,
    LAYERS, FACTS, SEA_LAYERS, SEA_FACTS, THEMES, theme, layerIndex, layerAt, SINK_MS, SINK_MAX, sinkMs, easeInOutCubic, easeInOutSine, easeOutCubic,
    fmtDepth, fmtNum, verdict, shareText,
  };
});
