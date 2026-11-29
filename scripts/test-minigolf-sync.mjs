/**
 * Regressionstest Minigolf-Synchronisation (ohne Browser, deterministisch).
 *
 *   node scripts/test-minigolf-sync.mjs
 *
 * Simuliert Host + Clients mit match.js (Host-Logik) und sync.js (zuverlässiger Fortschritt) über ein
 * künstliches Netz mit Paketverlust, Duplikaten, Vertauschung (Latenz-Streuung) und Verbindungsabbrüchen.
 * Geprüft wird, was beim 6-Spieler-Test schiefging:
 *  • alle Clients sehen am Ende denselben verbindlichen Stand wie der Host (Schläge, Wertung, Phase),
 *  • jede Bahn wird mit genau den gespielten Schlägen gewertet (nichts geht verloren, nichts doppelt),
 *  • Neuladen mitten in der Bahn und nach dem Einlochen verliert keinen Fortschritt,
 *  • kurzer Verbindungsabbruch führt nicht zum Ausschluss,
 *  • Host-Wechsel (alter Host weg) verliert nichts; veraltete Zustände des alten Hosts werden ignoriert,
 *  • veraltete/doppelte Nachrichten ändern nichts.
 * Dazu Prüfungen des Kamera-Durchblicks (cutaway.js): was verdeckt wird und was sichtbar bleiben muss.
 */
import { createMatch, standings, isNewer, OFFLINE_GRACE } from '../games/minigolf/js/match.js';
import { createProgress } from '../games/minigolf/js/sync.js';
import { cutKeep } from '../games/minigolf/js/render/cutaway.js';

let checks = 0, failures = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const clone = o => JSON.parse(JSON.stringify(o));
const flush = () => new Promise(r => setTimeout(r, 0));
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Simulation einer Lobby. opts: { n, seed, loss, dup, lat:[min,max], holes, maxStrokes, timeLimit, script(sim) }
 */
async function simulate(opts) {
  const R = rng(opts.seed || 1);
  let T = 1_000_000;
  const net = { loss: opts.loss ?? 0.2, dup: opts.dup ?? 0.1, lat: opts.lat || [30, 260] };
  const queue = [];                        // { t, fn }
  const at = (t, fn) => { queue.push({ t, fn }); };
  const cfg = { coll: false, mix: false, diff: 1, holes: opts.holes || 3, biome: 'forest', maxStrokes: opts.maxStrokes || 8, timeLimit: opts.timeLimit || 0 };
  const ids = Array.from({ length: opts.n }, (_, i) => 'p' + i);
  const peers = new Map();
  let hostId = ids[0];
  const stats = { sent: 0, lost: 0, dup: 0, stale: 0 };

  // Netz: unzuverlässige Zustellung (Verlust, Duplikat, Latenzstreuung → Vertauschung); getrennte Peers empfangen/senden nichts
  function deliver(from, to, fn) {
    const a = peers.get(from), b = peers.get(to);
    if (!a || !b || a.off || b.off) return;
    stats.sent++;
    if (R() < net.loss) { stats.lost++; return; }
    const copies = R() < net.dup ? 2 : 1;
    if (copies > 1) stats.dup++;
    for (let i = 0; i < copies; i++) {
      const t = T + net.lat[0] + R() * (net.lat[1] - net.lat[0]);
      at(t, () => { const bb = peers.get(to); if (bb && !bb.off && bb.gen === b.gen) fn(bb); });
    }
  }
  function makePeer(id, store) {
    const p = { id, store, gen: (peers.get(id)?.gen || 0) + 1, off: false, S: null, plan: peers.get(id)?.plan || {}, log: [] };
    p.match = createMatch({
      now: () => T, isHost: () => hostId === id, myId: () => id,
      publish(S) { const snap = clone(S); for (const q of peers.values()) if (q.id !== id) deliver(id, q.id, qq => onState(qq, clone(snap))); onState(p, snap, true); },
      generate: (entry, idx) => Promise.resolve({ par: 3, sig: 's' + idx, attempt: 0, seed: idx }),
    });
    p.prog = createProgress({
      store: { get: k => (store.has(k) ? clone(store.get(k)) : null), set: (k, v) => store.set(k, clone(v)), del: k => store.delete(k) },
      now: () => T, clock: () => T,
      send: m => { if (hostId === id) { p.match.handle(id, clone(m)); return true; } if (p.off) return false; deliver(id, hostId, h => { if (hostId === h.id) h.match.handle(id, clone(m)); }); return true; },
    });
    p.prog.bind('LOBBY1');
    return p;
  }
  // Client-Seite wie main.js: Zustand übernehmen, Bahn „laden“, Bestätigung auswerten
  function onState(p, S, own) {
    if (!own && !p.match.apply(S)) { stats.stale++; return; }
    const cur = p.match.S;
    if (!p.S || p.S.id !== cur.id) p.prog.begin(cur.id);
    const me = cur.P[p.id];
    if (me && !me.spec) p.prog.sync(me.q | 0);
    if (cur.info && p.loadedHole !== cur.hole + ':' + cur.id) {
      p.loadedHole = cur.hole + ':' + cur.id;
      const sv = p.prog.saved(cur.id, cur.hole);
      if (sv) p.prog.set({ h: cur.hole, ld: cur.hole, n: sv.n, st: sv.st === 2 ? 2 : 1 });
      else p.prog.set({ h: cur.hole, ld: cur.hole, n: 0, p: null, st: 1, ht: 0 });
    }
    p.S = cur;
  }
  for (const id of ids) peers.set(id, makePeer(id, new Map()));
  const host = () => peers.get(hostId);
  const roster = () => { const h = host(); if (h && !h.off) h.match.roster([...peers.values()].filter(q => !q.off && !q.gone).map(q => ({ id: q.id, name: q.id, color: 0 }))); };

  // Spielverhalten: je Bahn k Schläge (k = maxStrokes → Schlaglimit), Schläge im Abstand von 0,6–1,5 s
  const expected = {};                     // id → [Schläge je Bahn]
  for (const id of ids) { expected[id] = []; for (let h = 0; h < cfg.holes; h++) expected[id][h] = R() < 0.12 ? cfg.maxStrokes : 1 + Math.floor(R() * (cfg.maxStrokes - 2)); }
  function act(p) {
    const S = p.match.S;
    if (!S || S.ph !== 'play' || p.off || p.gone) return;
    const h = S.hole, snap = p.prog.snap;
    if (!snap || snap.h !== h || snap.st === 2) return;
    if (p.busy && p.busy.h === h) return;
    const k = expected[p.id][h];
    if (snap.n >= k) return;               // fertig (Limit erreicht → Host wertet)
    p.busy = { h };
    at(T + 600 + R() * 900, () => {
      if (p.gen !== peers.get(p.id).gen || p.off) { p.busy = null; return; }
      const n = p.prog.snap.n + 1;
      p.prog.set({ h, n, st: 0 });
      at(T + 300 + R() * 500, () => {
        const pp = peers.get(p.id);
        if (pp.gen !== p.gen) return;      // neu geladen, während der Ball rollte: Stand bleibt bei der letzten Ruheposition
        if (n === k && k < cfg.maxStrokes) { const sc = { ...(pp.prog.snap.sc || {}) }; sc[h] = n; pp.prog.set({ h, n, st: 2, ht: T, sc }); }
        else pp.prog.set({ h, n, p: [n, 0, h], st: 1 });
        pp.busy = null;
      });
    });
  }
  const sim = {
    get T() { return T; }, peers, ids, net, stats, expected, cfg,
    get hostId() { return hostId; },
    setHost(id) { hostId = id; },
    async run(ms, until) {
      const end = T + ms;
      while (T < end) {
        T += 50;
        queue.sort((a, b) => a.t - b.t);
        while (queue.length && queue[0].t <= T) { const e = queue.shift(); e.fn(); }
        const h = host(); if (h && !h.off) h.match.tick();
        for (const p of peers.values()) { if (!p.off && !p.gone) { p.prog.tick(); act(p); } }
        await Promise.resolve(); await Promise.resolve();
        if (until && until()) return true;
      }
      return !until;
    },
    disconnect(id) { peers.get(id).off = true; setTimeout0(roster); },
    reconnect(id) { const p = peers.get(id); p.off = false; roster(); p.prog.kick('reconnect'); const h = host(); if (h && h.id !== id) deliver(id, hostId, hh => hh.match.handle(id, { k: 'hello' })); },
    /** Seite neu laden: Speicher bleibt (sessionStorage), alles andere ist neu */
    reload(id) {
      const old = peers.get(id);
      const p = makePeer(id, old.store); peers.set(id, p);
      p.busy = null;
      deliver(id, hostId, hh => hh.match.handle(id, { k: 'hello' }));
      return p;
    },
    roster,
    start() { host().match.start(cfg, ids.map(id => ({ id, name: id, color: 0 })), 1, Array.from({ length: cfg.holes }, (_, i) => ({ i }))); },
    finalSame() {
      const hs = JSON.stringify(host().match.S);
      return [...peers.values()].filter(p => !p.gone).every(p => p.match.S && JSON.stringify(p.match.S) === hs);
    },
  };
  function setTimeout0(fn) { at(T + 1, fn); }
  return sim;
}
const scoresOk = (sim) => {
  const S = sim.peers.get(sim.hostId).match.S;
  const bad = [];
  for (const id of sim.ids) for (let h = 0; h < sim.cfg.holes; h++) {
    const want = sim.expected[id][h] >= sim.cfg.maxStrokes ? sim.cfg.maxStrokes + 1 : sim.expected[id][h];
    if (S.P[id].sc[h] !== want) bad.push(`${id}/Bahn${h + 1}: ${S.P[id].sc[h]} statt ${want}`);
  }
  return bad;
};

/* ── 1. Spielerzahlen 2/4/6/8 mit 20 % Verlust, 10 % Duplikaten, Vertauschung ── */
for (const n of [2, 4, 6, 8]) {
  console.log(`\n${n} Spieler · 20 % Paketverlust · 10 % Duplikate · 30–260 ms Latenz`);
  const sim = await simulate({ n, seed: 100 + n, holes: 3 });
  sim.start();
  const done = await sim.run(240000, () => sim.peers.get(sim.hostId).match.S.ph === 'final');
  ok(done, 'Match läuft bis zum Ergebnis durch');
  await sim.run(8000, () => sim.finalSame());
  ok(sim.finalSame(), 'alle Clients sehen denselben verbindlichen Endstand wie der Host');
  const bad = scoresOk(sim);
  ok(bad.length === 0, 'jede Bahn mit genau den gespielten Schlägen gewertet' + (bad.length ? ': ' + bad.slice(0, 4).join(', ') : ''));
  ok(sim.stats.lost > 0 && sim.stats.dup > 0, `Störungen wirklich eingespeist (${sim.stats.lost} verloren, ${sim.stats.dup} doppelt von ${sim.stats.sent})`);
}

/* ── 2. 6 Spieler: Neuladen mitten in der Bahn und nach dem Einlochen, kurzer Abbruch, Host-Wechsel ── */
{
  console.log('\n6 Spieler · Neuladen, Verbindungsabbruch, Host-Wechsel');
  const sim = await simulate({ n: 6, seed: 7, holes: 3, loss: 0.25, dup: 0.15 });
  sim.start();
  await sim.run(60000, () => { const S = sim.peers.get(sim.hostId).match.S; return S.ph === 'play'; });
  // p1 nach 2 Schlägen neu laden
  await sim.run(60000, () => (sim.peers.get('p1').prog.snap?.n || 0) >= 2 && sim.peers.get('p1').prog.snap.st === 1);
  const before = sim.peers.get('p1').prog.snap.n;
  await sim.run(3000, () => !sim.peers.get('p1').prog.pending);
  const p1 = sim.reload('p1');
  ok(p1.prog.snap && p1.prog.snap.n === before, `Neuladen mitten in der Bahn: Schläge aus dem Sitzungsspeicher (${before} → ${p1.prog.snap && p1.prog.snap.n})`);
  // p2 erst einlochen lassen, dann neu laden
  await sim.run(90000, () => sim.peers.get('p2').prog.snap?.st === 2);
  const p2 = sim.reload('p2');
  await sim.run(6000, () => p2.match.S && p2.match.S.P.p2.done);
  ok(p2.prog.snap.st === 2 && p2.match.S && p2.match.S.P.p2.why === 'holed', 'Neuladen nach dem Einlochen: bleibt „eingelocht“, kein Zurücksetzen');
  // p3 trennt sich 12 s (kürzer als die Frist) → nicht ausgeschlossen
  sim.disconnect('p3');
  await sim.run(12000);
  sim.reconnect('p3');
  await sim.run(4000);
  const S3 = sim.peers.get(sim.hostId).match.S;
  ok(!(S3.P.p3.done && S3.P.p3.why === 'left'), `kurzer Abbruch (12 s < ${OFFLINE_GRACE / 1000} s) führt nicht zum Ausschluss`);
  // Host fällt dauerhaft aus → p1 übernimmt (wie net.js nach der Gnadenfrist)
  const oldHost = sim.peers.get('p0');
  const oldS = clone(oldHost.match.S);
  oldHost.off = true; oldHost.gone = true;
  for (const id of sim.ids) if (id !== 'p0') sim.expected.p0 = sim.expected.p0;   // p0 spielt nicht weiter
  sim.setHost('p1');
  sim.peers.get('p1').match.adopt();
  sim.roster();
  ok(sim.peers.get('p1').match.S.ep === (oldS.ep | 0) + 1, 'neuer Host erhöht die Host-Epoche');
  // veralteter Zustand des alten Hosts (gleiche Version, alte Epoche) wird von Clients ignoriert
  const stale = clone(oldS); stale.v += 50;
  ok(!isNewer(stale, sim.peers.get('p1').match.S), 'Zustand des alten Hosts (alte Epoche, höhere Version) gilt als veraltet');
  const done = await sim.run(300000, () => sim.peers.get('p1').match.S.ph === 'final');
  ok(done, 'Match endet nach Host-Wechsel regulär');
  await sim.run(8000, () => sim.finalSame());
  ok(sim.finalSame(), 'alle verbliebenen Clients sehen denselben Endstand');
  const S = sim.peers.get('p1').match.S;
  const bad = [];
  for (const id of sim.ids) {
    if (id === 'p0') continue;
    for (let h = 0; h < 3; h++) {
      const want = sim.expected[id][h] >= 8 ? 9 : sim.expected[id][h];
      if (S.P[id].sc[h] !== want) bad.push(`${id}/Bahn${h + 1}: ${S.P[id].sc[h]} statt ${want}`);
    }
  }
  ok(bad.length === 0, 'kein Fortschritt verloren (Neuladen, Abbruch, Host-Wechsel)' + (bad.length ? ': ' + bad.join(', ') : ''));
  ok(Array.from({ length: 3 }, (_, h) => S.P.p0.sc[h]).every(v => v != null), 'ausgefallener alter Host bekommt Wertung „Verbindung weg“ statt das Match zu blockieren');
}

/* ── 3. Einzelfälle des Host-Protokolls ── */
{
  console.log('\nHost-Protokoll: Duplikate, Reihenfolge, späte Korrektur, Wiederaufnahme');
  let T = 0;
  const m = createMatch({ now: () => T, isHost: () => true, myId: () => 'h', publish() {}, generate: () => Promise.resolve({ par: 3, sig: 'x', attempt: 0 }) });
  m.start({ maxStrokes: 8, timeLimit: 0, holes: 2 }, [{ id: 'h' }, { id: 'a' }], 1, [{}, {}]);
  await flush();
  const S = m.S;
  m.handle('a', { k: 'prog', m: S.id, q: 1, h: 0, ld: 0, n: 0, st: 1 }); m.handle('h', { k: 'prog', m: S.id, q: 1, h: 0, ld: 0, n: 0, st: 1 });
  T += 10; m.tick(); T += 4000; m.tick();
  ok(m.S.ph === 'play', 'Bahn startet, sobald alle „geladen“ gemeldet haben');
  m.handle('a', { k: 'prog', m: S.id, q: 3, h: 0, n: 2, st: 1, p: [1, 0, 1] });
  m.handle('a', { k: 'prog', m: S.id, q: 2, h: 0, n: 1, st: 0 });           // verspätet
  m.handle('a', { k: 'prog', m: S.id, q: 3, h: 0, n: 2, st: 1, p: [1, 0, 1] });   // doppelt
  ok(m.S.P.a.cur === 2 && m.S.P.a.q === 3, 'verspätete und doppelte Schnappschüsse ändern nichts');
  m.handle('a', { k: 'prog', m: S.id, q: 2, h: 0, n: 1, st: 1, p: [9, 9, 9] });   // älterer Stand mit anderer Ruheposition
  ok(m.S.P.a.q === 3 && m.S.P.a.pos.join() === '1,0,1', 'veralteter Schnappschuss überschreibt weder Position noch Bestätigung');
  m.handle('a', { k: 'prog', m: 'anderes-match', q: 9, h: 0, n: 7, st: 2 });
  ok(m.S.P.a.cur === 2 && !m.S.P.a.done, 'Schnappschuss eines anderen Matches wird ignoriert');
  // a ist weg → nach der Frist „weg“ … kommt zurück, solange die Bahn läuft → spielt weiter
  m.roster([{ id: 'h' }]); T += OFFLINE_GRACE + 1000; m.tick();
  ok(m.S.P.a.done && m.S.P.a.why === 'left', `nach ${OFFLINE_GRACE / 1000} s ohne Verbindung: Bahn als „Verbindung weg“ gewertet`);
  m.roster([{ id: 'h' }, { id: 'a' }]);
  ok(!m.S.P.a.done, 'zurück, solange die Bahn läuft → Bahn wird wieder geöffnet');
  // a locht ein, die Nachricht kommt aber erst nach Ende der Bahn (a wurde inzwischen als „weg“ gewertet)
  m.roster([{ id: 'h' }]); T += OFFLINE_GRACE + 1000; m.tick();
  m.handle('h', { k: 'prog', m: S.id, q: 2, h: 0, n: 3, st: 2, ht: T, sc: { 0: 3 } }); T += 200; m.tick();
  ok(m.S.ph === 'holeEnd' && m.S.P.a.why === 'left', 'Bahn endet mit a als „weg“');
  m.roster([{ id: 'h' }, { id: 'a' }]);
  m.handle('a', { k: 'prog', m: S.id, q: 4, h: 0, n: 4, st: 2, ht: T - 60000, sc: { 0: 4 } });
  ok(m.S.P.a.sc[0] === 4 && m.S.P.a.why === 'holed', 'spät eingetroffenes Einlochen korrigiert die Wertung nachträglich');
  // Zeitlimit: Einlochen kurz vor Ablauf, Nachricht kommt knapp danach
  let T2 = 0;
  const m2 = createMatch({ now: () => T2, isHost: () => true, myId: () => 'h', publish() {}, generate: () => Promise.resolve({ par: 3, sig: 'x', attempt: 0 }) });
  m2.start({ maxStrokes: 8, timeLimit: 30, holes: 1 }, [{ id: 'h' }, { id: 'a' }], 1, [{}]);
  await flush();
  const id2 = m2.S.id;
  m2.handle('a', { k: 'prog', m: id2, q: 1, h: 0, ld: 0, st: 1 }); m2.handle('h', { k: 'prog', m: id2, q: 1, h: 0, ld: 0, st: 1 });
  T2 += 10; m2.tick(); T2 += 4000; m2.tick();
  const endAt = m2.S.endAt;
  T2 = endAt + 1600; m2.tick();
  ok(m2.S.P.a.why === 'time', 'Zeitlimit beendet die Bahn');
  m2.handle('a', { k: 'prog', m: id2, q: 2, h: 0, n: 3, st: 2, ht: endAt - 200, sc: { 0: 3 } });
  ok(m2.S.P.a.why === 'holed' && m2.S.P.a.sc[0] === 3, 'Einlochen vor Zeitablauf zählt, auch wenn die Nachricht danach ankommt');
  // Host-Übernahme während „loading“ ohne Bahn: neuer Host erzeugt sie selbst
  let T3 = 0;
  const m3 = createMatch({ now: () => T3, isHost: () => true, myId: () => 'b', publish() {}, generate: () => Promise.resolve({ par: 4, sig: 'y', attempt: 0 }) });
  m3.apply({ id: 'M', ep: 0, v: 5, ph: 'loading', cfg: { maxStrokes: 8, timeLimit: 0 }, seed: 1, plan: [{}], hole: 0, info: null, pars: [], startAt: 0, endAt: 0, nextAt: 0, loadT: 0, P: { a: { sc: [], cur: 0, q: 0, ld: -1 }, b: { sc: [], cur: 0, q: 0, ld: -1 } } });
  m3.adopt();
  await flush();
  ok(m3.S.info && m3.S.ep === 1, 'neuer Host erzeugt eine beim alten Host hängengebliebene Bahn');
}

/* ── 4. Fortschritt: Wiederholen bis zur Bestätigung, Sprung über fremden Host-Stand ── */
{
  console.log('\nFortschritt: Bestätigung, Wiederholung, Speicher');
  let t = 0; const sent = []; const mem = new Map();
  const pr = createProgress({ store: { get: k => mem.get(k) || null, set: (k, v) => mem.set(k, clone(v)), del: k => mem.delete(k) }, now: () => t, clock: () => t, send: m => { sent.push(m); return true; } });
  pr.bind('X'); pr.begin('M1');
  pr.set({ h: 0, n: 1, st: 0 });
  ok(sent.length === 1 && sent[0].q === 1, 'Änderung wird sofort mit Sequenznummer gesendet');
  t += 500; pr.tick(); ok(sent.length === 1, 'vor Ablauf der Wartezeit keine Wiederholung');
  t += 400; pr.tick(); ok(sent.length === 2 && sent[1].q === 1, 'ohne Bestätigung wird wiederholt');
  pr.sync(1); t += 5000; pr.tick(); ok(sent.length === 2 && !pr.pending, 'nach Bestätigung keine weitere Wiederholung');
  pr.sync(0); ok(pr.pending, 'neuer Host mit älterem Stand → wieder offen (wird nachgeliefert)');
  pr.kick('host'); ok(sent.length === 3, 'Host-Wechsel: sofort nachliefern');
  pr.sync(7); ok(pr.snap.q === 7, 'Host kennt höhere Nummer (anderer Tab) → lokale Nummer springt mit');
  pr.set({ n: 2 }); ok(sent[sent.length - 1].q === 8, 'nächste Änderung liegt über dem Host-Stand');
  const pr2 = createProgress({ store: { get: k => mem.get(k) || null, set: (k, v) => mem.set(k, clone(v)), del: k => mem.delete(k) }, now: () => t, clock: () => t, send: () => true });
  pr2.bind('X');
  ok(pr2.saved('M1', 0) && pr2.saved('M1', 0).n === 2, 'nach Neuladen: gespeicherter Stand dieser Bahn verfügbar');
  pr2.forget(); pr2.bind('X'); ok(!pr2.snap, 'Lobby verlassen löscht den gespeicherten Stand');
}

/* ── 5. Kamera-Durchblick (cutaway.js) ── */
{
  console.log('\nKamera-Durchblick');
  const ball = { x: 0, y: 0, z: 0 };
  const cam = { x: 0, y: 3, z: 6 };                 // hinter und über dem Ball
  ok(cutKeep({ x: 0, y: 1.6, z: 3 }, cam, ball) < 0.05, 'Brücke/Dach genau auf der Blicklinie wird durchsichtig');
  ok(cutKeep({ x: 0, y: 0.9, z: 0.9 }, cam, ball) < 0.5, 'Windmühlenwand vor dem Ball (über Ballhöhe) wird durchsichtig');
  ok(cutKeep({ x: 0, y: 0.15, z: 1.5 }, cam, ball) === 1, 'Bande auf Ballhöhe bleibt sichtbar');
  ok(cutKeep({ x: 0, y: 0.4, z: 2 }, cam, ball) === 1, 'Bahn hinter dem Ball auf abschüssiger Strecke (unter der Blicklinie) bleibt sichtbar');
  ok(cutKeep({ x: 6, y: 1.6, z: 3 }, cam, ball) === 1, 'Objekte neben der Blicklinie bleiben sichtbar');
  ok(cutKeep({ x: 0, y: 1, z: -2 }, cam, ball) === 1, 'Objekte hinter dem Ball bleiben sichtbar');
  ok(cutKeep({ x: 0, y: 1.6, z: 3 }, cam, ball, 0) === 1, 'Effekt aus (Kartenansicht) → nichts durchsichtig');
  const mid = cutKeep({ x: 0, y: 1.6, z: 3 }, cam, ball, 0.5);
  ok(mid > 0.05 && mid < 1, 'Einblenden ist weich (halbe Stärke → teilweise durchsichtig)');
  const under = { x: 0, y: 0.5, z: -1 }, camLow = { x: 0, y: 2, z: 5 };
  ok(cutKeep({ x: 0, y: 1.2, z: 1.5 }, camLow, under) < 0.5, 'Ball unter einer höheren Bahn: darüberliegender Abschnitt wird durchsichtig');
  // Draufsicht: ein Stein/Hindernis direkt neben dem Ball verdeckt ihn nicht und bleibt sichtbar
  const camTop = { x: 0, y: 6, z: 0.3 }, b0 = { x: 0, y: 0.11, z: 0 };
  ok(cutKeep({ x: 0.5, y: 0.5, z: 0 }, camTop, b0) === 1, 'Draufsicht: Stein 0,5 neben dem Ball bleibt sichtbar');
  ok(cutKeep({ x: 0, y: 0.6, z: -0.6 }, cam, ball) === 1, 'Hindernis neben/hinter dem Ball (nicht davor) bleibt sichtbar');
  ok(cutKeep({ x: 0.05, y: 1.0, z: 0 }, camTop, b0) < 0.5, 'Draufsicht: was hoch über dem Ball liegt (Dach, Brücke), wird durchsichtig');
  ok(cutKeep({ x: 0, y: 0.45, z: 0.7 }, cam, ball) === 1, 'niedriges Hindernis (Stein, Klotz) vor dem Ball bleibt ganz – der Ball scheint durch');
}

/* ── 6. Schlag-Nachbildung: frisch hingelegter Ball + Schlagdaten = gleiche Bahn wie beim Schützen ── */
{
  console.log('\nSchlag-Nachbildung (fremde Bälle werden aus den Schlagdaten simuliert)');
  const B = new URL('../games/minigolf/js/', import.meta.url).href;
  const { generateHole, buildHole } = await import(B + 'course/index.js');
  const { createBall, placeBall, shoot, stepBall, safeSpot } = await import(B + 'physics/ball.js');
  const { R, VMAX, PHYS_DT } = await import(B + 'core/const.js');
  const rnd = rng(4711);
  let shots = 0, maxDev = 0, maxRest = 0, exact = 0, holes = 0;
  const run = (b, C, t0, until) => { const tr = []; let t = t0; const ev = []; for (let i = 0; i < 40 / PHYS_DT && !(b.rest || b.holed || b.out); i++) { t += PHYS_DT; ev.length = 0; stepBall(b, C, t, PHYS_DT, ev); if (i % 6 === 0) tr.push([b.x, b.y, b.z]); if (until && t >= until) break; } tr.push([b.x, b.y, b.z]); return { tr, t, state: b.holed ? 'h' : b.out ? 'o' : 'r' }; };
  for (const [seed, diff] of [[11, 0], [23, 1], [37, 1], [41, 2], [59, 2], [73, 3], [88, 3], [97, 1]]) {
    let C;
    try { C = buildHole(generateHole({ seed, diff, biome: ['forest', 'desert', 'snow', 'candy'][seed % 4] }).info).C; } catch (e) { continue; }
    holes++;
    const A = createBall(C.tee.x, C.tee.h + R, C.tee.z);
    let t = 3;
    for (let k = 0; k < 6; k++) {
      if (A.holed) break;
      const ang = rnd() * Math.PI * 2, v = VMAX * (0.15 + 0.8 * rnd());
      const sx = A.x, sy = A.y, sz = A.z, dx = Math.cos(ang), dz = Math.sin(ang);
      // Nachbildung wie remoteBall(): neuer Ball an der Startposition, gleicher Schlag, gleiche Spielzeit
      const Bb = createBall(sx, sy, sz); placeBall(Bb, sx, sy - R, sz);
      shoot(A, dx, dz, v); shoot(Bb, dx, dz, v);
      const ra = run(A, C, t), rb = run(Bb, C, t);
      shots++;
      let dev = 0; for (let i = 0; i < Math.min(ra.tr.length, rb.tr.length); i++) dev = Math.max(dev, Math.hypot(ra.tr[i][0] - rb.tr[i][0], ra.tr[i][1] - rb.tr[i][1], ra.tr[i][2] - rb.tr[i][2]));
      const restDev = Math.hypot(A.x - Bb.x, A.z - Bb.z);
      maxDev = Math.max(maxDev, dev); maxRest = Math.max(maxRest, restDev);
      if (dev === 0 && ra.state === rb.state) exact++;
      t = ra.t + 1;
      if (A.out) { const sp = safeSpot(C, t, sx, sy, sz); placeBall(A, sp.x, sp.y - R, sp.z); A.ghost = true; }   // wie resetBall()
    }
  }
  ok(holes >= 6 && shots >= 30, `${shots} Schläge auf ${holes} Bahnen nachgebildet`);
  ok(exact === shots, `Nachbildung identisch zur Bahn des Schützen (${exact}/${shots} exakt, größte Abweichung ${maxDev.toFixed(6)}, Ruheposition ${maxRest.toFixed(6)})`);
}

console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
