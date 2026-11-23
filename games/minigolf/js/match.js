/**
 * match.js – gemeinsamer Match-Ablauf (Host-autoritativ; im Solo ist man selbst Host).
 *
 * Phasen: loading → countdown → play → holeEnd → (loading … | final)
 *  • loading:   Host verteilt { seed, attempt, … } der Bahn; alle bauen sie und melden „geladen“.
 *               Start, sobald alle verbundenen Spieler geladen haben (spätestens nach 12 s).
 *  • countdown: gemeinsamer Startzeitpunkt startAt (Host-Zeit).
 *  • play:      alle schlagen gleichzeitig. Host zählt Schläge/Strafschläge, prüft Schlagkraft und Reihenfolge,
 *               beendet die Bahn je Spieler bei Einlochen, Schlaglimit, Zeitlimit oder Verbindungsabbruch.
 *  • holeEnd:   Zwischenwertung (10 s), danach gemeinsamer Wechsel – niemand kann vorauslaufen. Jeder kann „Weiter“
 *               drücken; sobald alle verbundenen Spieler weiter wollen, geht es sofort weiter.
 *               Nach der letzten Bahn gibt es keine Zwischenwertung: es geht direkt zum Ergebnis.
 * Nicht eingelocht (Schlaglimit, Zeit, Abbruch) = Schlaglimit + 1.
 */
export const PHASE_TEXT = { loading: 'Bahn wird geladen', countdown: 'Gleich geht’s los', play: 'Spiel läuft', holeEnd: 'Zwischenstand', final: 'Ergebnis' };
const LOAD_WAIT = 12000, COUNTDOWN = 3600, OFFLINE_GRACE = 25000;
export const HOLE_END_DELAY = 2300, HOLE_END_SHOW = 10000;    // Ball fällt ins Loch + Meldung, danach 10 s Zwischenwertung

export function penaltyScore(cfg) { return cfg.maxStrokes + 1; }

export function createMatch(o) {
  // o: { now(), isHost(), myId(), publish(S), generate(planEntry, idx) → Promise<info>, online(ids) }
  let S = null;
  let dirty = false, lastPub = 0, prefetch = null, offlineSince = {};

  function publish(force) {
    if (!S) return;
    S.v++;
    dirty = false; lastPub = o.now();
    o.publish(S, force);
  }
  function mark() { dirty = true; }

  async function loadHole(idx) {
    S.ph = 'loading'; S.hole = idx; S.info = null; S.startAt = 0; S.endAt = 0; S.loadT = o.now();
    for (const id in S.P) { const p = S.P[id]; if (p.spec) continue; p.cur = 0; p.done = false; p.why = null; p.pos = null; }
    publish(true);
    const myS = S.id;
    let info;
    try {
      info = prefetch && prefetch.idx === idx ? await prefetch.p : await o.generate(S.plan[idx], idx);
    } catch (e) { info = null; }
    prefetch = null;
    if (!S || S.id !== myS || S.hole !== idx) return;
    if (!info) { S.ph = 'final'; S.err = 'Bahn konnte nicht erzeugt werden.'; publish(true); return; }
    S.info = info; S.pars[idx] = info.par; S.loadT = o.now();
    publish(true);
  }

  const api = {
    get S() { return S; },
    /** Host: neues Match. roster: [{id,name,color,avatar}] */
    start(cfg, roster, seed, plan) {
      const P = {};
      for (const r of roster) P[r.id] = { n: r.name, c: r.color, a: r.avatar || '', sc: [], cur: 0, done: false, why: null, ld: -1, pos: null };
      S = { id: Math.random().toString(36).slice(2, 10), v: 0, ph: 'loading', cfg, seed, plan, hole: 0, info: null, pars: [], startAt: 0, endAt: 0, nextAt: 0, loadT: o.now(), P };
      offlineSince = {};
      loadHole(0);
    },
    /** Client: Zustand vom Host übernehmen. */
    apply(ns) { if (!ns) return; if (S && ns.id === S.id && ns.v < S.v) return; S = ns; },
    clear() { S = null; prefetch = null; },
    /** Host: Ereignis eines Spielers. */
    handle(from, m) {
      if (!S || !m) return;
      const p = S.P[from];
      if (m.k === 'hello') { publish(true); return; }
      if (!p || p.spec) return;
      if (m.k === 'loaded') { if (m.h === S.hole) { p.ld = m.h; mark(); } return; }
      if (m.k === 'skip') { if (m.h === S.hole && S.ph === 'holeEnd' && p.sk !== S.hole) { p.sk = S.hole; mark(); } return; }
      if (m.h !== S.hole || S.ph !== 'play' || p.done) {
        if (m.k === 'rest' && m.h === S.hole && m.p) { p.pos = m.p; }
        return;
      }
      if (m.k === 'shot' || m.k === 'pen') {
        if (m.k === 'shot' && !(m.pw >= 0 && m.pw <= 1.0001)) return;           // ungültige Schlagkraft
        const n = Math.max(1, Math.min(99, m.n | 0));
        if (n > p.cur) p.cur = n;
        mark();
      } else if (m.k === 'rest') {
        if (m.p) p.pos = m.p;
        if ((m.n | 0) > p.cur) p.cur = m.n | 0;
        if (p.cur >= S.cfg.maxStrokes) { p.done = true; p.why = 'limit'; p.sc[S.hole] = penaltyScore(S.cfg); }
        mark();
      } else if (m.k === 'holed') {
        const n = Math.max(1, Math.max(p.cur, m.n | 0));
        p.cur = n; p.done = true; p.why = 'holed'; p.sc[S.hole] = Math.min(n, penaltyScore(S.cfg));
        mark();
      }
    },
    /** Host: neue/abgemeldete Verbindungen. */
    roster(list) {
      if (!S) return;
      const ids = new Set(list.map(x => x.id));
      for (const x of list) if (!S.P[x.id]) { S.P[x.id] = { n: x.name, c: x.color, a: x.avatar || '', sc: [], cur: 0, done: true, why: 'spec', spec: true, ld: -1, pos: null }; mark(); }
      const t = o.now();
      for (const id in S.P) {
        if (ids.has(id)) { delete offlineSince[id]; if (S.P[id].off) { S.P[id].off = false; mark(); } }
        else if (!offlineSince[id]) { offlineSince[id] = t; S.P[id].off = true; mark(); }
      }
    },
    /** Host: Zeitsteuerung (mehrmals pro Sekunde aufrufen). */
    tick() {
      if (!S) return;
      const t = o.now();
      const active = Object.entries(S.P).filter(([, p]) => !p.spec);
      if (S.ph === 'loading' && S.info) {
        const ready = active.every(([id, p]) => p.ld === S.hole || p.off);
        if (ready || t - S.loadT > LOAD_WAIT) {
          S.ph = 'countdown'; S.startAt = t + COUNTDOWN;
          S.endAt = S.cfg.timeLimit ? S.startAt + S.cfg.timeLimit * 1000 : 0;
          mark();
        }
      } else if (S.ph === 'countdown' && t >= S.startAt) {
        S.ph = 'play'; mark();
        // nächste Bahn schon im Hintergrund erzeugen
        if (S.hole + 1 < S.plan.length && !prefetch) prefetch = { idx: S.hole + 1, p: o.generate(S.plan[S.hole + 1], S.hole + 1) };
      } else if (S.ph === 'play') {
        for (const [id, p] of active) {
          if (p.done) continue;
          if (S.endAt && t >= S.endAt) { p.done = true; p.why = 'time'; p.sc[S.hole] = penaltyScore(S.cfg); mark(); }
          else if (p.off && offlineSince[id] && t - offlineSince[id] > OFFLINE_GRACE) { p.done = true; p.why = 'left'; p.sc[S.hole] = penaltyScore(S.cfg); mark(); }
        }
        if (active.length && active.every(([, p]) => p.done)) {
          if (S.hole + 1 < S.plan.length) { S.ph = 'holeEnd'; S.nextAt = t + HOLE_END_DELAY + HOLE_END_SHOW; }
          else S.ph = 'final';                                          // letzte Bahn: kein Zwischenstand, kein Countdown
          mark();
        }
      } else if (S.ph === 'holeEnd') {
        const online = active.filter(([, p]) => !p.off);
        const allSkip = online.length > 0 && online.every(([, p]) => p.sk === S.hole);
        if (t >= S.nextAt || allSkip) {
          if (S.hole + 1 < S.plan.length) { loadHole(S.hole + 1); return; }
          S.ph = 'final'; mark();
        }
      }
      if (dirty || t - lastPub > 2000) publish(dirty);
    },
    /** Solo-Pause: alle Fristen verschieben. */
    shift(ms) { if (!S) return; for (const k of ['startAt', 'endAt', 'nextAt', 'loadT']) if (S[k]) S[k] += ms; },
  };
  return api;
}

/** Rangliste: Summe aller Bahnen (laufende Bahn mit aktuellen Schlägen), gleiche Summe = gleicher Platz. */
export function standings(S, live = true) {
  if (!S) return [];
  const rows = Object.entries(S.P).filter(([, p]) => !p.spec).map(([id, p]) => {
    let total = 0;
    for (let i = 0; i < S.plan.length; i++) if (p.sc[i] != null) total += p.sc[i];
    const curHole = p.sc[S.hole] != null ? p.sc[S.hole] : null;
    if (live && curHole == null && S.ph !== 'final') total += p.cur;
    return { id, ...p, total, holeScore: curHole != null ? curHole : p.cur };
  });
  rows.sort((a, b) => a.total - b.total || a.n.localeCompare(b.n));
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.total !== prev) { rank = i + 1; prev = r.total; } r.rank = rank; });
  return rows;
}

export function scoreName(strokes, par) {
  if (strokes === 1) return 'Hole-in-One!';
  const d = strokes - par;
  return d <= -3 ? 'Albatross' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Doppel-Bogey' : '+' + d;
}
