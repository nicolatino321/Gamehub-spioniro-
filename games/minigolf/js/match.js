/**
 * match.js – gemeinsamer Match-Ablauf (Host-autoritativ; im Solo ist man selbst Host).
 *
 * Phasen: loading → countdown → play → holeEnd → (loading … | final)
 *  • loading:   Host verteilt { seed, attempt, … } der Bahn; alle bauen sie und melden „geladen“.
 *               Start, sobald alle verbundenen Spieler geladen haben (spätestens nach 12 s).
 *  • countdown: gemeinsamer Startzeitpunkt startAt (Host-Zeit).
 *  • play:      alle schlagen gleichzeitig. Host zählt Schläge/Strafschläge und beendet die Bahn je Spieler
 *               bei Einlochen, Schlaglimit, Zeitlimit oder längerem Verbindungsabbruch.
 *  • holeEnd:   Zwischenwertung (10 s), danach gemeinsamer Wechsel – niemand kann vorauslaufen. Jeder kann „Weiter“
 *               drücken; sobald alle verbundenen Spieler weiter wollen, geht es sofort weiter.
 *               Nach der letzten Bahn gibt es keine Zwischenwertung: es geht direkt zum Ergebnis.
 * Nicht eingelocht (Schlaglimit, Zeit, Abbruch) = Schlaglimit + 1.
 *
 * Verbindlicher Zustand & Synchronisation (siehe sync.js und MULTIPLAYER_STABILITY_REPORT.md):
 *  • Spieler melden ihren Fortschritt als Schnappschuss mit Sequenznummer q ({k:'prog'}). Der Host übernimmt nur
 *    neuere Schnappschüsse (q größer als bisher) – doppelte oder verspätete Nachrichten ändern nichts.
 *    Das übernommene q steht in S.P[id].q und dient den Spielern als Bestätigung.
 *  • S.ep (Host-Epoche) + S.v (Version): Ein neuer Host erhöht ep. Clients übernehmen nur Zustände mit
 *    (ep, v) größer gleich dem bekannten Stand – veraltete Zustände eines alten Hosts werden ignoriert.
 */
export const PHASE_TEXT = { loading: 'Bahn wird geladen', countdown: 'Gleich geht’s los', play: 'Spiel läuft', holeEnd: 'Zwischenstand', final: 'Ergebnis' };
const LOAD_WAIT = 12000, COUNTDOWN = 3600;
/** Wer länger als 45 s weg ist, bekommt die laufende Bahn als „Verbindung weg“ gewertet (kommt er zurück, spielt er weiter). */
export const OFFLINE_GRACE = 45000;
const TIME_TOL = 1500;                 // Einlochen kurz vor Zeitablauf, das erst danach beim Host ankommt, zählt noch
const PUB_MIN = 250, PUB_HEARTBEAT = 2000;
export const HOLE_END_DELAY = 2300, HOLE_END_SHOW = 10000;    // Ball fällt ins Loch + Meldung, danach 10 s Zwischenwertung

/** Ballspur (Levelsystem): nur kurze Kennungen ins Match übernehmen */
const trailOf = t => (typeof t === 'string' && /^[a-z]{2,12}$/.test(t) ? t : '');
/** Eigener Ball (Secret-Code): nur die bekannten, geprüften Felder der Definition übernehmen */
const hexOk = v => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v) : undefined);
function skinOf(d) {
  if (!d || typeof d !== 'object' || !/^[a-z0-9]{4,24}$/i.test(String(d.id || ''))) return undefined;
  return { id: String(d.id), name: String(d.name || '').slice(0, 24), base: hexOk(d.base), accent: hexOk(d.accent),
    pattern: /^[a-z]{3,12}$/.test(String(d.pattern || '')) ? d.pattern : undefined,
    image_id: /^[0-9a-f-]{36}$/i.test(String(d.image_id || '')) ? d.image_id : undefined };
}
export function penaltyScore(cfg) { return cfg.maxStrokes + 1; }
const okPos = p => Array.isArray(p) && p.length === 3 && p.every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e4);

/** Ist ns mindestens so neu wie S (gleiches Match)? Vergleich über Host-Epoche, dann Version. */
export function isNewer(ns, S) {
  if (!S || !ns || ns.id !== S.id) return true;
  const e1 = ns.ep | 0, e0 = S.ep | 0;
  return e1 > e0 || (e1 === e0 && ns.v >= S.v);
}

export function createMatch(o) {
  // o: { now(), isHost(), myId(), publish(S), generate(planEntry, idx) → Promise<info>, log?(kind, data) }
  let S = null;
  let dirty = false, lastPub = -1e15, prefetch = null, offlineSince = {}, genKey = '';
  const log = o.log || (() => {});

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
    genKey = myS + ':' + idx;
    let info;
    try {
      info = prefetch && prefetch.idx === idx ? await prefetch.p : await o.generate(S.plan[idx], idx);
    } catch (e) { info = null; }
    prefetch = null;
    if (!S || S.id !== myS || S.hole !== idx || S.info) return;
    if (!info) { S.ph = 'final'; S.err = 'Bahn konnte nicht erzeugt werden.'; publish(true); return; }
    S.info = info; S.pars[idx] = info.par; S.loadT = o.now();
    publish(true);
  }

  /** Bahn für einen Spieler beenden. */
  function finish(p, why, score) {
    p.done = true; p.why = why; p.sc[S.hole] = score;
    if (why === 'left') { p.lv = p.lv || {}; p.lv[S.hole] = 1; } else if (p.lv) delete p.lv[S.hole];
  }
  /** Eine als „weg“ oder „Zeit“ gewertete Bahn wieder öffnen (Spieler ist zurück bzw. hat rechtzeitig eingelocht). */
  function reopen(p) {
    p.done = false; p.why = null; p.sc[S.hole] = null;
    if (p.lv) delete p.lv[S.hole];
  }

  /** Fortschritts-Schnappschuss eines Spielers übernehmen (idempotent, Reihenfolge über q). */
  function applyProg(from, p, m) {
    if (m.m !== S.id) return;
    const q = m.q | 0;
    if (q <= (p.q | 0)) { log('prog-old', { from, q, have: p.q | 0 }); return; }
    p.q = q;
    if (m.ld === S.hole && p.ld !== S.hole) p.ld = S.hole;
    if (m.sk === S.hole && S.ph === 'holeEnd') p.sk = S.hole;
    // Nachträgliche Korrektur (Bahn schon gewertet, Nachricht kam zu spät): eingelocht, aber als „Verbindung weg“
    // gewertet – oder vor Ablauf des Zeitlimits eingelocht, aber erst danach beim Host angekommen (nur laufende Bahn).
    if (m.sc && typeof m.sc === 'object') {
      for (const k of Object.keys(m.sc)) {
        const i = Number(k), v = Number(m.sc[k]);
        if (!(i >= 0) || !(v >= 1)) continue;
        const left = !!(p.lv && p.lv[i]);
        const late = i === S.hole && p.why === 'time' && (m.h | 0) === i && m.ht > 0 && S.endAt > 0 && m.ht <= S.endAt + TIME_TOL;
        if (!left && !late) continue;
        if (i < S.hole || (i === S.hole && S.ph !== 'play')) {
          p.sc[i] = Math.min(Math.round(v), penaltyScore(S.cfg)); if (p.lv) delete p.lv[i];
          if (i === S.hole) { p.why = 'holed'; p.cur = p.sc[i]; }
          log('prog-fix', { from, hole: i, sc: p.sc[i] });
        }
      }
    }
    if ((m.h | 0) === S.hole && S.ph === 'play') {
      const n = Math.max(0, Math.min(99, m.n | 0));
      if (p.done && p.why === 'left') { reopen(p); log('reopen', { from, why: 'left' }); }
      if (p.done && p.why === 'time' && m.st === 2 && S.endAt && m.ht > 0 && m.ht <= S.endAt + TIME_TOL) { reopen(p); log('reopen', { from, why: 'time' }); }
      if (okPos(m.p)) p.pos = m.p.slice();
      if (!p.done) {
        if (n > p.cur) p.cur = n;
        if (m.st === 2) finish(p, 'holed', Math.min(Math.max(1, p.cur), penaltyScore(S.cfg)));
        else if (m.st === 1 && p.cur >= S.cfg.maxStrokes) finish(p, 'limit', penaltyScore(S.cfg));
      }
    }
    mark();
  }

  const api = {
    get S() { return S; },
    /** Host: neues Match. roster: [{id,name,color,avatar}] */
    start(cfg, roster, seed, plan) {
      const P = {};
      for (const r of roster) P[r.id] = { n: r.name, c: r.color, sk: skinOf(r.skin), t: trailOf(r.trail), a: r.avatar || '', sc: [], cur: 0, done: false, why: null, ld: -1, pos: null, q: 0 };
      const ep = S ? S.ep | 0 : 0;
      S = { id: Math.random().toString(36).slice(2, 10), ep, v: 0, ph: 'loading', cfg, seed, plan, hole: 0, info: null, pars: [], startAt: 0, endAt: 0, nextAt: 0, loadT: o.now(), P };
      offlineSince = {}; prefetch = null;
      loadHole(0);
    },
    /** Client: Zustand vom Host übernehmen. Liefert false, wenn er älter ist als der bekannte. */
    apply(ns) {
      if (!ns) return false;
      if (!isNewer(ns, S)) { log('state-old', { ep: ns.ep | 0, v: ns.v, haveEp: S.ep | 0, haveV: S.v }); return false; }
      S = ns; return true;
    },
    clear() { S = null; prefetch = null; genKey = ''; },
    /**
     * Ich bin (neuer) Host geworden und übernehme den zuletzt verteilten Zustand: Epoche erhöhen (damit alle
     * meinen Stand dem des alten Hosts vorziehen) und sofort veröffentlichen. Lief gerade die Erzeugung einer
     * Bahn beim alten Host, wird sie hier neu angestoßen (sonst bliebe das Match in „loading“ hängen).
     */
    adopt() {
      if (!S) return;
      S.ep = (S.ep | 0) + 1;
      offlineSince = {}; prefetch = null; genKey = '';
      log('adopt', { ep: S.ep, v: S.v, ph: S.ph, hole: S.hole });
      if (S.ph === 'loading' && !S.info) { loadHole(S.hole); return; }
      publish(true);
    },
    /** Host: Ereignis eines Spielers. */
    handle(from, m) {
      if (!S || !m) return;
      if (m.k === 'hello') { publish(true); return; }
      const p = S.P[from];
      if (!p || p.spec) return;
      if (m.k === 'prog') applyProg(from, p, m);
    },
    /** Host: neue/abgemeldete Verbindungen. */
    roster(list) {
      if (!S) return;
      const ids = new Set(list.map(x => x.id));
      for (const x of list) if (!S.P[x.id]) { S.P[x.id] = { n: x.name, c: x.color, sk: skinOf(x.skin), t: trailOf(x.trail), a: x.avatar || '', sc: [], cur: 0, done: true, why: 'spec', spec: true, ld: -1, pos: null, q: 0 }; mark(); }
      const t = o.now();
      for (const id in S.P) {
        const p = S.P[id];
        if (ids.has(id)) {
          delete offlineSince[id];
          if (p.off) { p.off = false; mark(); log('back', { id }); }
          // Kurz weg gewesen, aber die Bahn läuft noch: weiterspielen lassen statt endgültig auszuschließen
          if (!p.spec && p.done && p.why === 'left' && S.ph === 'play') { reopen(p); mark(); log('reopen', { from: id, why: 'back' }); }
        } else if (!offlineSince[id]) { offlineSince[id] = t; if (!p.off) { p.off = true; mark(); log('off', { id }); } }
      }
    },
    /** Host: Zeitsteuerung (mehrmals pro Sekunde aufrufen). */
    tick() {
      if (!S) return;
      const t = o.now();
      const active = Object.entries(S.P).filter(([, p]) => !p.spec);
      if (S.ph === 'loading' && !S.info && genKey !== S.id + ':' + S.hole) { loadHole(S.hole); return; }
      if (S.ph === 'loading' && S.info) {
        const ready = active.every(([, p]) => p.ld === S.hole || p.off);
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
          // Zeitlimit: verbundene Spieler bekommen eine kurze Nachfrist, damit ein knappes Einlochen noch ankommt
          if (S.endAt && t >= S.endAt + (p.off ? 0 : TIME_TOL)) { finish(p, 'time', penaltyScore(S.cfg)); mark(); }
          else if (p.off && offlineSince[id] && t - offlineSince[id] > OFFLINE_GRACE) { finish(p, 'left', penaltyScore(S.cfg)); mark(); log('left', { id }); }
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
      // Änderungen gebündelt veröffentlichen (höchstens alle 250 ms, bei Server-Engpass seltener), sonst alle 2 s als Lebenszeichen + Abgleich
      const pubMin = o.pubMin ? o.pubMin() : PUB_MIN;
      if ((dirty && t - lastPub >= pubMin) || t - lastPub > PUB_HEARTBEAT) publish(dirty);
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
