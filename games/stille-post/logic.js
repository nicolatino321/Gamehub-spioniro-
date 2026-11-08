/**
 * logic.js – reine Funktionen für „Bilderpost“ (Browser: window.TelLogic, Node: require()).
 *
 * Maßgeblich ist immer der Server (supabase/schema/64_stille_post.sql). Die Funktionen hier
 * spiegeln dessen Regeln für Anzeige und Tests:
 *   • kind(), storyFor(), assignee()  ↔ private.tel_kind / tel_story_for / order[(i + k) mod N]
 *   • normalizeSettings(), stepsFor() ↔ private.tel_settings / tel_start
 *   • Zeichnungen: Aktionsliste {ops:[…]} – Striche, Füllungen, Leeren. Undo/Redo passiert lokal,
 *     gespeichert wird die sichtbare Liste. Dieselbe Liste dient der Wiedergabe als Animation.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TelLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Feste interne Auflösung im Breitformat 16:10 – alle Geräte zeichnen pixelgleich, Anzeige skaliert per CSS
  const W = 1000, H = 625, RATIO = W / H;
  const BG = '#ffffff';
  const SIZES = [4, 10, 20, 38];
  const COLORS = [
    '#000000', '#4d4d4d', '#9a9a9a', '#ffffff',
    '#7a1f1f', '#e02424', '#ff6b6b', '#ffb3b3',
    '#a14a00', '#ff8a00', '#ffc04d', '#ffe9a8',
    '#c9a400', '#ffe600', '#7a4b2a', '#d6a77a',
    '#0d6b2f', '#22b14c', '#8be08b', '#00a3a3',
    '#0b3d91', '#2f6dff', '#7ec8ff', '#5b2a86',
    '#a64dff', '#ff4fc1', '#ffc0e6', '#f2c6a0',
  ];
  const TEXT_MAX = 200;
  const TEXT_TIMES = [30, 45, 60, 90];
  const DRAW_TIMES = [60, 90, 120, 180];
  const MIN_PLAYERS = 3, MAX_PLAYERS = 20;
  const MAX_OPS = 4000, MAX_POINTS = 2400, MAX_BYTES = 420000;

  const EXAMPLES = [
    'Ein Pinguin fährt mit einem Motorrad zum Mond.',
    'Oma tanzt mit einem Dinosaurier im Supermarkt.',
    'Ein Hund frisst eine Wolke aus Zuckerwatte.',
    'Sophie springt in eine riesige Ketchupflasche.',
    'Ein Hai macht Urlaub in einer Badewanne.',
    'Ein Igel versucht, einen Luftballon zu umarmen.',
    'Der Mond isst heimlich eine Pizza.',
    'Eine Kuh fährt Achterbahn und hält ein Eis.',
    'Ein Ritter kämpft gegen einen riesigen Toaster.',
    'Ein Frosch wird zum König der Waschmaschinen.',
    'Ein Tintenfisch spielt gleichzeitig acht Gitarren.',
    'Ein Eisbär verkauft Sonnencreme in der Wüste.',
  ];

  // ── Ablauf ──────────────────────────────────────────────────────────
  // Schritt 0 = Startsatz, ungerade = Zeichnen, gerade = Beschreiben
  const kind = step => (step === 0 ? 'write' : step % 2 === 1 ? 'draw' : 'describe');
  const entryKind = step => (step % 2 === 1 ? 'drawing' : 'text');
  const mod = (a, n) => ((a % n) + n) % n;
  // Geschichte, die der Spieler an Position pos in Schritt step bearbeitet
  const storyFor = (pos, step, n) => mod(pos - step, n);
  // Wer bearbeitet Geschichte story in Schritt step?
  const assignee = (order, story, step) => order[mod(story + step, order.length)];
  const stepsFor = (n, steps) => (!steps ? n : Math.min(n, steps));

  // Vollständiger Plan [Schritt][Geschichte] → Spieler (für Tests und Anzeigen)
  function plan(order, steps) {
    const n = order.length, out = [];
    for (let k = 0; k < stepsFor(n, steps); k++) out.push(order.map((_, i) => assignee(order, i, k)));
    return out;
  }

  // ── Einstellungen (identisch zu private.tel_settings) ───────────────
  const int = (v, d) => (typeof v === 'number' && Number.isInteger(v)) || (typeof v === 'string' && /^-?\d{1,6}$/.test(v)) ? Number(v) : d;
  const bool = (v, d) => (typeof v === 'boolean' ? v : d);
  function normalizeSettings(input, old) {
    const i = input || {}, o = old || {};
    let tt = int(i.textTime, int(o.textTime, 60));
    if (!TEXT_TIMES.includes(tt)) tt = int(o.textTime, 60);
    if (!TEXT_TIMES.includes(tt)) tt = 60;
    let dt = int(i.drawTime, int(o.drawTime, 120));
    if (!DRAW_TIMES.includes(dt)) dt = int(o.drawTime, 120);
    if (!DRAW_TIMES.includes(dt)) dt = 120;
    let st = int(i.steps, int(o.steps, 0));
    if (st !== 0) st = Math.max(2, Math.min(20, st));
    return {
      textTime: tt, drawTime: dt, noTimer: bool(i.noTimer, bool(o.noTimer, false)), steps: st,
      voting: bool(i.voting, bool(o.voting, false)),
      present: bool(i.present, bool(o.present, false)),
    };
  }

  // ── Texte ───────────────────────────────────────────────────────────
  const cleanText = t => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);

  // ── Zeichnungen ─────────────────────────────────────────────────────
  //   {k:'s', c, w, p:[x,y,…]}  Strich (ein Punkt = Klecks)
  //   {k:'f', x, y, c}           Fülleimer
  //   {k:'c'}                    Fläche leeren
  const COLOR_RE = /^#[0-9a-f]{6}$/i;
  const cleanColor = c => (COLOR_RE.test(String(c)) ? String(c).toLowerCase() : '#000000');
  const clampN = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  function cleanPoints(p) {
    if (!Array.isArray(p)) return [];
    const out = [];
    for (let i = 0; i + 1 < p.length && out.length < MAX_POINTS * 2; i += 2) out.push(Math.round(clampN(p[i], -40, W + 40, 0)), Math.round(clampN(p[i + 1], -40, H + 40, 0)));
    return out;
  }
  function cleanOp(op) {
    if (!op || typeof op !== 'object') return null;
    if (op.k === 's') { const p = cleanPoints(op.p); return p.length ? { k: 's', c: cleanColor(op.c), w: Math.round(clampN(op.w, 1, 80, 4)), p } : null; }
    if (op.k === 'f') return { k: 'f', x: Math.round(clampN(op.x, 0, W - 1, 0)), y: Math.round(clampN(op.y, 0, H - 1, 0)), c: cleanColor(op.c) };
    if (op.k === 'c') return { k: 'c' };
    return null;
  }
  // Empfangene Zeichnung absichern (fremde Daten nie ungeprüft zeichnen)
  function sanitize(drawing) {
    const ops = drawing && Array.isArray(drawing.ops) ? drawing.ops : [];
    const out = [];
    for (const op of ops) { const c = cleanOp(op); if (c) out.push(c); if (out.length >= MAX_OPS) break; }
    return out;
  }
  // Ab der letzten „Leeren“-Aktion ist alles sichtbar
  function visibleOps(ops) {
    let start = 0;
    for (let i = ops.length - 1; i >= 0; i--) if (ops[i].k === 'c') { start = i + 1; break; }
    return ops.slice(start);
  }
  const isBlank = ops => !visibleOps(ops || []).length;
  // Punkte ausdünnen: Punkte näher als tol am letzten behaltenen fallen weg (Endpunkt bleibt)
  function thin(p, tol) {
    if (p.length <= 4) return p.slice();
    const out = [p[0], p[1]];
    let lx = p[0], ly = p[1];
    for (let i = 2; i < p.length - 2; i += 2) {
      if (Math.hypot(p[i] - lx, p[i + 1] - ly) >= tol) { out.push(p[i], p[i + 1]); lx = p[i]; ly = p[i + 1]; }
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    return out;
  }
  // Zum Speichern: nur Sichtbares, ganzzahlig, notfalls stärker ausgedünnt, bis es unter die Größengrenze passt
  function pack(ops) {
    let vis = visibleOps(ops || []).map(cleanOp).filter(Boolean).slice(-MAX_OPS);
    let json = JSON.stringify({ ops: vis }), tol = 2;
    while (json.length > MAX_BYTES && tol < 40) {
      vis = vis.map(o => (o.k === 's' ? { ...o, p: thin(o.p, tol) } : o));
      json = JSON.stringify({ ops: vis }); tol *= 1.6;
    }
    // Rückfallebene für extreme Zeichnungen: jeden zweiten Punkt weglassen (Endpunkte bleiben) …
    for (let guard = 0; json.length > MAX_BYTES && guard < 12; guard++) {
      vis = vis.map(o => (o.k === 's' && o.p.length > 4 ? { ...o, p: o.p.filter((_, j) => j % 4 < 2 || j >= o.p.length - 2) } : o));
      json = JSON.stringify({ ops: vis });
    }
    // … und notfalls die ältesten Aktionen
    while (json.length > MAX_BYTES && vis.length > 1) { vis = vis.slice(Math.ceil(vis.length * 0.1)); json = JSON.stringify({ ops: vis }); }
    return { ops: vis };
  }

  // ── Anzeige ─────────────────────────────────────────────────────────
  const PHASE_LABEL = { write: 'Startsatz', draw: 'Zeichnen', describe: 'Beschreiben' };
  function stepLabel(step, steps) { return `Schritt ${step + 1} von ${steps}`; }
  function fmtTime(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : String(s);
  }
  // Darf p für Geschichte story stimmen? (nicht die eigene, nur Mitspieler)
  const canVote = (order, me, story) => Array.isArray(order) && order.includes(me) && story >= 0 && story < order.length && order[story] !== me;

  return {
    W, H, RATIO, BG, SIZES, COLORS, TEXT_MAX, TEXT_TIMES, DRAW_TIMES, MIN_PLAYERS, MAX_PLAYERS, MAX_OPS, MAX_BYTES, EXAMPLES, PHASE_LABEL,
    kind, entryKind, storyFor, assignee, stepsFor, plan, normalizeSettings, cleanText,
    cleanColor, cleanOp, sanitize, visibleOps, isBlank, thin, pack, stepLabel, fmtTime, canVote,
  };
});
