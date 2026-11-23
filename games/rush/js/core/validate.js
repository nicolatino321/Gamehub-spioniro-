/**
 * validate.js – prüft mit der echten Spielerphysik (sim.js), ob ein Streckenabschnitt lösbar ist.
 *
 * Tiefensuche über Eingaben: alle DEC Sekunden darf der „Spieler“ eine Aktion wählen (nichts, links,
 * rechts, springen, rutschen). Zustände werden je Entscheidungsschritt grob zusammengefasst (Memo),
 * damit die Suche klein bleibt. Ein Abschnitt gilt als fair, wenn er von JEDER Startspur aus (am Boden
 * oder von einem Dach fallend) ohne Stolpern und ohne Schild durchlaufen werden kann – mit normalem
 * Sprung UND mit Super-Sprung. Der gefundene Weg dient außerdem als Münzspur.
 */
import { createPlayer, clonePlayer, step } from './sim.js';
import { laneX, speedAt } from './const.js';

export const DEC = 0.15;          // Reaktionsraster (s): schneller muss niemand drücken
const SUB = 1 / 60;
const TICKS = Math.round(DEC / SUB);
const ACTS = [null, 'L', 'R', 'U', 'D'];

function key(P) {
  return P.lane + '|' + Math.round(P.x * 2) + '|' + Math.round(P.y * 2.5) + '|' + Math.round(P.vy / 3) + '|' + (P.slide > 0 ? Math.ceil(P.slide / 0.2) : 0) + '|' + (P.ground ? 1 : 0);
}

/**
 * Sucht einen Weg von P0 bis dEnd. Liefert { ok, path: [{d, x, y, slide}] } (Abtastung je DEC).
 * rng (optional) mischt die Reihenfolge der Ausweichaktionen → abwechslungsreiche Münzspuren.
 */
export function findPath(T, P0, dEnd, opts = {}) {
  const memo = new Set();
  const budget = { n: opts.budget || 6000 };
  const path = [];
  const order = opts.rng ? orderFor(opts.rng) : ACTS;
  const prefer = opts.prefer;                         // bevorzugte Spur (Münzspur soll nicht immer Mitte sein)
  // Geplant wird immer OHNE Schild: sonst würde die Simulation beim Aufprall Hindernisse der echten Strecke
  // als „zerstört“ markieren (gemeinsame Objekte) – und der Plan wäre leichtsinnig.
  if (P0.shield > 0) { P0 = clonePlayer(P0); P0.shield = 0; }

  function dfs(P, k) {
    if (P.d >= dEnd) return true;
    if (--budget.n <= 0) return false;
    const kk = k + ':' + key(P);
    if (memo.has(kk)) return false;
    memo.add(kk);
    let acts = order;
    if (prefer != null && P.lane !== prefer && k === 0) acts = [prefer < P.lane ? 'L' : 'R', ...order.filter(a => a !== 'L' && a !== 'R'), ...order.filter(a => a === 'L' || a === 'R')];
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i];
      if (a === 'U' && !P.ground) continue;                 // Puffer-Sprünge in der Luft bringen der Suche nichts
      if (a === 'D' && P.slide > 0.2) continue;
      const S = clonePlayer(P);
      let bad = false;
      for (let t = 0; t < TICKS; t++) {
        step(S, T, SUB, t === 0 ? a : null);
        if (S.dead || S.ev.includes('stumble')) { bad = true; break; }
      }
      if (bad) continue;
      path.push({ d: S.d, x: S.x, y: S.y, slide: S.slide > 0, lane: S.lane, a });
      if (dfs(S, k + 1)) return true;
      path.pop();
    }
    return false;
  }
  const ok = dfs(P0, 0);
  return { ok, path: ok ? [{ d: P0.d, x: P0.x, y: P0.y, slide: false, lane: P0.lane }, ...path] : null, spent: (opts.budget || 6000) - budget.n };
}

function orderFor(rng) {
  const rest = ['L', 'R', 'U', 'D'];
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = rest[i]; rest[i] = rest[j]; rest[j] = t; }
  return [null, ...rest];
}

/** Startzustände: jede Spur am Boden + jede Spur fallend von Dachhöhe; optional mit Super-Sprung. */
export function startStates(d, superJump) {
  const out = [];
  for (let l = 0; l < 3; l++) {
    const a = createPlayer(d, l); if (superJump) a.sjump = 99; out.push(a);
    const b = createPlayer(d, l); b.y = 3.1; b.ground = false; b.vy = 0; if (superJump) b.sjump = 99; out.push(b);
  }
  return out;
}

/** Planungshorizont eines Spielers: ~1,8 s voraus, mindestens 30 m. */
export const lookAhead = (mode, d) => Math.max(30, 1.8 * speedAt(mode, d));

/**
 * Schafft es ein Spieler, der immer nur lookAhead() Meter vorausplant? (Keine Sackgassen, die man
 * früher hätte erkennen müssen.) Plant alle DEC Sekunden neu und führt die erste Aktion aus.
 */
export function horizonOK(T, P0, dEnd, opts = {}) {
  let P = clonePlayer(P0); P.shield = 0;
  for (let guard = 0; guard < 400; guard++) {
    if (P.d >= dEnd) return true;
    const res = findPath(T, P, Math.min(dEnd + 8, P.d + lookAhead(T.mode, P.d)), { budget: opts.budget || 1500 });
    if (!res.ok) return false;
    const a = res.path[1] ? res.path[1].a : null;
    const S = clonePlayer(P);
    for (let t = 0; t < TICKS; t++) { step(S, T, SUB, t === 0 ? a : null); if (S.dead || S.ev.includes('stumble')) return false; }
    P = S;
  }
  return P.d >= dEnd;
}

/** Ist [dStart, dEnd] von allen Startzuständen aus schaffbar? */
export function solvable(T, dStart, dEnd, opts = {}) {
  for (const sj of [false, true]) {
    for (const P of startStates(dStart, sj)) {
      if (!findPath(T, P, dEnd, opts).ok) return { ok: false, lane: P.lane, air: !P.ground, superJump: sj };
      // Fairness: auch mit begrenzter Vorausschau schaffbar (nur normaler Sprung – Super-Sprung ist ein Bonus)
      if (!sj && opts.horizon !== false && !horizonOK(T, P, dEnd)) return { ok: false, lane: P.lane, air: !P.ground, horizon: true };
    }
  }
  return { ok: true };
}
export { laneX };
