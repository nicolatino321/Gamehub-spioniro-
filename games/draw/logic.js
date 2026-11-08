/**
 * logic.js – reine Funktionen für „Zeichnen & Raten“ (Browser: window.DrawLogic, Node: require()).
 *
 * Maßgeblich ist immer der Server (supabase/schema/62_draw_guess.sql). Die Funktionen hier
 * spiegeln dessen Regeln für Anzeige und Tests:
 *   • norm()        ↔ private.draw_norm      (Vergleich von Antworten)
 *   • guessPoints() ↔ Punkteformel in public.draw_guess
 *   • Zeichen-Ops   Aktionsliste mit Rückgängig/Wiederherstellen, aus der alle Clients
 *                   dieselbe Zeichnung rekonstruieren (auch nach einem Reconnect).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DrawLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Feste interne Auflösung der Zeichenfläche (4:3). Alle Koordinaten liegen in diesem Raum.
  const W = 1000, H = 750;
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

  // ── Antworten vergleichen (identisch zu private.draw_norm) ──────────
  const UML = { 'Ä': 'ae', 'Ö': 'oe', 'Ü': 'ue', 'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss', 'ẞ': 'ss' };
  const ACC_FROM = 'ÀÁÂÃÅàáâãåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕòóôõÙÚÛùúûÇçÑñ';
  const ACC_TO = 'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOooooUUUuuuCcNn';
  function norm(text) {
    let s = String(text == null ? '' : text).replace(/[ÄÖÜäöüßẞ]/g, c => UML[c]);
    s = Array.from(s, c => { const i = ACC_FROM.indexOf(c); return i >= 0 ? ACC_TO[i] : c; }).join('');
    return s.toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function levenshtein(a, b) {
    a = String(a); b = String(b);
    if (!a.length) return b.length; if (!b.length) return a.length;
    if (a.length > 40 || b.length > 40) return 99;
    // Damerau („optimal string alignment“): ein Buchstabendreher zählt als ein Fehler – wie private.draw_lev
    let pp = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);
        cur[j] = v;
      }
      pp = prev; prev = cur;
    }
    return prev[b.length];
  }
  // Toleranz für „Fast richtig!“ (wie im Server): ab 4 Zeichen 1 Fehler, ab 8 Zeichen 2 Fehler
  const closeTolerance = len => (len >= 8 ? 2 : len >= 4 ? 1 : 0);
  function judge(guess, word, alts) {
    const g = norm(guess), targets = [word].concat(alts || []).map(norm).filter(Boolean);
    if (!g) return 'empty';
    if (targets.includes(g)) return 'correct';
    const w = norm(word);
    if (targets.some(t => levenshtein(g, t) <= closeTolerance(t.length)) || (w.length >= 4 && g.includes(w))) return 'close';
    return 'wrong';
  }

  // ── Punkte (identisch zu public.draw_guess) ─────────────────────────
  // Zeitfaktor = Restzeit / Zeichenzeit; Reihenfolgefaktor = max(0,55; 1 − 0,06 × (Platz − 1))
  function guessPoints(remainingSec, totalSec, place) {
    const total = Math.max(1, Number(totalSec) || 1);
    const rem = Math.max(0, Math.min(total, Number(remainingSec) || 0));
    const orderFactor = Math.max(0.55, 1 - 0.06 * (Math.max(1, place) - 1));
    return Math.round((100 + 400 * (rem / total)) * orderFactor);
  }
  const DRAWER_PER_GUESS = 50, DRAWER_ALL_BONUS = 100;
  function drawerPoints(correctCount, allGuessed) {
    return correctCount * DRAWER_PER_GUESS + (allGuessed && correctCount > 0 ? DRAWER_ALL_BONUS : 0);
  }

  // ── Zeichen-Ops ─────────────────────────────────────────────────────
  //   {k:'s', i, g, c, w, p:[x,y,…]}  Strichsegment (Segment g>0 beginnt am letzten Punkt von g−1)
  //   {k:'f', i, x, y, c}              Fülleimer
  //   {k:'c', i}                       Fläche leeren
  //   {k:'u'} / {k:'r'}                Rückgängig / Wiederherstellen (letzte ganze Aktion)
  function newModel() { return { actions: [], redo: [], maxId: 0 }; }
  const clampN = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const COLOR_RE = /^#[0-9a-f]{6}$/i;
  function cleanColor(c) { return COLOR_RE.test(String(c)) ? String(c).toLowerCase() : '#000000'; }
  function cleanPoints(p) {
    if (!Array.isArray(p)) return [];
    const out = [];
    for (let i = 0; i + 1 < p.length && out.length < 1200; i += 2) out.push(clampN(p[i], -50, W + 50, 0), clampN(p[i + 1], -50, H + 50, 0));
    return out;
  }
  /**
   * Wendet eine Op auf das Modell an. Rückgabe, wie neu gezeichnet werden muss:
   *   'seg'  → nur dieses Segment zeichnen · 'fill' → Füllung anwenden · 'clear' → Fläche leeren
   *   'full' → komplett neu aufbauen (Rückgängig/Wiederherstellen) · 'none' → keine Änderung
   */
  function applyOp(model, op) {
    if (!op || typeof op !== 'object') return 'none';
    const id = Number(op.i) || 0;
    if (id > model.maxId) model.maxId = id;
    switch (op.k) {
      case 's': {
        const seg = cleanPoints(op.p); if (!seg.length) return 'none';
        const last = model.actions[model.actions.length - 1];
        if (last && last.t === 's' && last.id === id) { last.segs.push(seg); return 'seg'; }
        model.actions.push({ t: 's', id, c: cleanColor(op.c), w: clampN(op.w, 1, 80, 4), segs: [seg] });
        model.redo = [];
        return 'seg';
      }
      case 'f':
        model.actions.push({ t: 'f', id, x: clampN(op.x, 0, W - 1, 0) | 0, y: clampN(op.y, 0, H - 1, 0) | 0, c: cleanColor(op.c) });
        model.redo = []; return 'fill';
      case 'c':
        model.actions.push({ t: 'c', id }); model.redo = []; return 'clear';
      case 'u':
        if (!model.actions.length) return 'none';
        model.redo.push(model.actions.pop()); return 'full';
      case 'r':
        if (!model.redo.length) return 'none';
        model.actions.push(model.redo.pop()); return 'full';
      default: return 'none';
    }
  }
  function replay(ops) { const m = newModel(); (ops || []).forEach(o => applyOp(m, o)); return m; }
  // Ab der letzten „Leeren“-Aktion muss gezeichnet werden (alles davor ist verdeckt)
  function visibleActions(model) {
    let start = 0;
    for (let i = model.actions.length - 1; i >= 0; i--) if (model.actions[i].t === 'c') { start = i + 1; break; }
    return model.actions.slice(start);
  }

  // ── Anzeige der Wortlücken ──────────────────────────────────────────
  // Server-Maske: '_' = verdeckter Buchstabe, sonst sichtbares Zeichen (aufgedeckter Buchstabe, Leerzeichen, Bindestrich)
  function maskParts(mask) {
    return Array.from(String(mask || '')).map(ch => ({ ch, hidden: ch === '_', gap: ch === ' ' }));
  }
  function letterCount(mask) { return Array.from(String(mask || '')).filter(ch => ch !== ' ' && ch !== '-').length; }

  // ── Statistik (Endauswertung) ───────────────────────────────────────
  function summary(stats) {
    const s = stats || {};
    const guessed = Number(s.guessed) || 0, drew = Number(s.drew) || 0, possible = Number(s.possible) || 0, hits = Number(s.hits) || 0;
    return {
      guessed,
      avgGuessSec: guessed ? Math.round((Number(s.guessMs) || 0) / guessed / 100) / 10 : null,
      drew,
      drawRate: possible ? Math.round(hits / possible * 100) : null,
    };
  }

  return { W, H, BG, SIZES, COLORS, norm, levenshtein, closeTolerance, judge, guessPoints, drawerPoints, DRAWER_PER_GUESS, DRAWER_ALL_BONUS,
    newModel, applyOp, replay, visibleActions, cleanColor, maskParts, letterCount, summary };
});
