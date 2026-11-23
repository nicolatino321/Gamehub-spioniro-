/**
 * sim.js – Spielerphysik von Spioniro Rush (ohne Grafik, auch in Node lauffähig).
 *
 * Dieselbe step()-Funktion bewegt den Spieler im Spiel UND prüft im Generator (validate.js), ob ein
 * Streckenabschnitt lösbar ist. Darum hängt alles nur von Strecke + Eingaben ab (Tempo = f(Distanz)).
 *
 * Strecke T: { mode, near(dA, dB) → Hindernisse, die [dA, dB] überlappen }
 * Hindernis: { kind, lane, d0, d1, y0, y1, top (begehbare Höhe oder null), shift? {a, b, p0, p1}, broken? }
 *   kind: low (überspringen) · high (unterrutschen) · block · wagon · train (Spur wechseln oder obendrauf)
 *         ramp { h } (Auffahrt) · gap (Loch: springen)
 */
import {
  LANE_W, laneX, P_HALF_D, P_HALF_W, P_H, P_H_SLIDE, OBS_HALF_W, LC_TIME, GRAV, JUMP_H, SUPER_H,
  SLIDE_T, JET_Y, STEP_UP, speedAt,
} from './const.js';

const smooth = t => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
export function obsX(o, p) {
  if (!o.shift) return laneX(o.lane);
  const s = o.shift, t = smooth((p - s.p0) / (s.p1 - s.p0));
  return laneX(s.a) + (laneX(s.b) - laneX(s.a)) * t;
}
export const SOLID = { low: 1, high: 1, block: 1, wagon: 1, train: 1 };

export function createPlayer(d = 0, lane = 1) {
  return {
    d, x: laneX(lane), lane, prevLane: lane, y: 0, vy: 0, ground: true, airT: 0, coyote: 0,
    slide: 0, slam: false, jet: 0, sjump: 0, inv: 0, shield: 0, stumble: 0, drone: 0, sideImm: 0,
    buf: null, dead: null, ev: [], jumps: 0, slides: 0, lanes: 0, jumping: false, lastJumpSuper: false,
  };
}
export function clonePlayer(P) {
  const c = { ...P };
  c.ev = []; c.buf = P.buf ? { ...P.buf } : null;
  return c;
}

const laneOverlap = (x, xo, extra = 0) => Math.abs(x - xo) < OBS_HALF_W + P_HALF_W + extra;
const rampH = (r, d) => r.h * Math.max(0, Math.min(1, (d - r.d0) / (r.d1 - r.d0)));

/** Höchste begehbare Fläche unter dem Spieler (−Infinity = Loch). */
export function floorAt(P, T, d = P.d, x = P.x, y = P.y) {
  let fl = 0, overGap = false;
  // Spuren unter den Füßen (beim Spurwechsel evtl. zwei)
  const list = T.near(d - 1, d + 1);
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o.broken) continue;
    if (o.kind === 'gap') {
      if (d > o.d0 + 0.28 && d < o.d1 - 0.28 && Math.abs(x - laneX(o.lane)) <= LANE_W / 2 + 0.02) overGap = true;
      continue;
    }
    if (o.kind === 'ramp') {
      if (d >= o.d0 && d <= o.d1 + 0.05 && laneOverlap(x, laneX(o.lane), -0.3)) {
        const h = rampH(o, d);
        if (y >= h - STEP_UP && h > fl) fl = h;
      }
      continue;
    }
    if (o.top == null) continue;
    if (d + P_HALF_D * 0.4 > o.d0 && d - P_HALF_D * 0.4 < o.d1 && laneOverlap(x, obsX(o, d), -0.3)) {
      if (y >= o.top - STEP_UP && o.top > fl) fl = o.top;
    }
  }
  if (overGap && fl === 0) return -Infinity;
  return fl;
}

function solidHit(P, T, h) {
  const list = T.near(P.d - P_HALF_D - 0.6, P.d + P_HALF_D + 0.6);
  for (let i = 0; i < list.length; i++) {
    const o = list[i];
    if (o.broken) continue;
    if (o.kind === 'ramp') {
      // Seitlich gegen eine halbhohe Auffahrt
      if (P.d > o.d0 + 0.6 && P.d < o.d1 && laneOverlap(P.x, laneX(o.lane), -0.25) && P.y + STEP_UP < rampH(o, P.d)) return o;
      continue;
    }
    if (!SOLID[o.kind]) continue;
    if (P.d + P_HALF_D <= o.d0 || P.d - P_HALF_D >= o.d1) continue;
    if (!laneOverlap(P.x, obsX(o, P.d))) continue;
    // Begehbare Oberkante knapp über den Füßen: hochsteigen statt anstoßen (z. B. Rampe → Waggon)
    if (P.y + (o.top != null && P.ground ? STEP_UP * 0.6 : 0.06) >= o.y1 || P.y + h <= o.y0) continue;
    return o;
  }
  return null;
}

/** Versucht eine Aktion auszuführen; false = noch nicht möglich (bleibt im Eingabepuffer). */
function tryAct(P, a) {
  if (a === 'L' || a === 'R') {
    const nl = Math.max(0, Math.min(2, P.lane + (a === 'L' ? -1 : 1)));
    if (nl === P.lane) { P.ev.push('edge'); return true; }
    P.prevLane = P.lane; P.lane = nl; P.lanes++; P.ev.push(a === 'L' ? 'laneL' : 'laneR');
    return true;
  }
  if (a === 'U') {
    if (P.jet > 0) return true;
    if (P.ground || P.coyote > 0) {
      const H = P.sjump > 0 ? SUPER_H : JUMP_H;
      P.vy = Math.sqrt(2 * GRAV * H); P.ground = false; P.coyote = 0; P.slide = 0; P.slam = false;
      P.jumping = true; P.lastJumpSuper = P.sjump > 0; P.jumps++;
      P.ev.push(P.sjump > 0 ? 'superjump' : 'jump');
      return true;
    }
    return false;
  }
  if (a === 'D') {
    if (P.jet > 0) return true;
    if (!P.ground) { P.vy = Math.min(P.vy, -21); P.slam = true; P.ev.push('slam'); return true; }
    if (P.slide <= 0) { P.slides++; P.ev.push('slide'); }
    P.slide = SLIDE_T;
    return true;
  }
  return true;
}

/**
 * Ein Zeitschritt. act: 'L' | 'R' | 'U' | 'D' | null. opts.noPower: Validator (keine Power-ups).
 * Ergebnis in P.dead ({ type, o }) bzw. P.ev (Ereignisse für Ton/Animation).
 */
export function step(P, T, dt, act) {
  if (P.dead) return;
  // Erst die gepufferte Aktion (z. B. Sprung kurz vor der Landung), dann die neue; was noch nicht geht, wartet 0,2 s
  if (P.buf) {
    if (tryAct(P, P.buf.a)) P.buf = null;
    else if ((P.buf.ttl -= dt) <= 0) P.buf = null;
  }
  if (act && !tryAct(P, act)) P.buf = { a: act, ttl: 0.2 };
  const v = speedAt(T.mode, P.d);
  const pd = P.d, px = P.x;
  P.d += v * dt;

  // Seitwärts: in LC_TIME zur Zielspur
  const tx = laneX(P.lane), sp = LANE_W / LC_TIME * dt;
  P.x = Math.abs(tx - P.x) <= sp ? tx : P.x + Math.sign(tx - P.x) * sp;

  // Timer
  if (P.inv > 0) P.inv = Math.max(0, P.inv - dt);
  if (P.stumble > 0) P.stumble = Math.max(0, P.stumble - dt);
  if (P.drone > 0) P.drone = Math.max(0, P.drone - dt);
  if (P.sideImm > 0) P.sideImm = Math.max(0, P.sideImm - dt);
  if (P.sjump > 0) P.sjump = Math.max(0, P.sjump - dt);
  if (P.coyote > 0) P.coyote = Math.max(0, P.coyote - dt);
  if (P.jet > 0) {
    P.jet -= dt;
    if (P.jet <= 0) { P.jet = 0; P.inv = Math.max(P.inv, 1.3); P.vy = 0; P.ev.push('jetEnd'); }
  }
  if (P.slide > 0) {
    P.slide -= dt;
    if (P.slide <= 0) {
      // Unter einem Hindernis nicht aufstehen
      P.slide = 0;
      if (solidHit(P, T, P_H)) P.slide = 0.06;
    }
  }

  // Senkrecht
  if (P.jet > 0) {
    P.y += (JET_Y - P.y) * Math.min(1, dt * 3.2); P.vy = 0; P.ground = false;
  } else {
    const yBefore = P.y;
    if (!P.ground) { P.y += P.vy * dt - 0.5 * GRAV * dt * dt; P.vy -= GRAV * dt; P.airT += dt; }   // exakt für jede Schrittweite
    const fl = floorAt(P, T);
    if (P.ground) {
      if (fl === -Infinity || P.y - fl > 0.3) { P.ground = false; P.coyote = 0.09; P.vy = Math.min(P.vy, 0); }
      else P.y = fl;                                   // folgt Rampen hoch/runter
    } else if (fl !== -Infinity && P.y <= fl && P.vy <= 0 && (fl > 0 || P.y > -0.3 || yBefore >= fl - 0.05)) {
      // (yBefore: beim schnellen Fall – Rutschen in der Luft, 21 m/s = 0,35 m je Schritt – zählt das Durchqueren des Bodens als Landung)
      const hard = P.vy < -14;
      P.y = fl; P.vy = 0; P.ground = true; P.jumping = false; P.airT = 0;
      P.ev.push(hard ? 'landHard' : 'land');
      if (P.slam) { P.slam = false; P.slide = SLIDE_T; P.slides++; P.ev.push('slide'); }
    }
    if (fl === -Infinity) {
      if (P.y < -1.4) { P.dead = { type: 'fall' }; P.ev.push('crash'); return; }
    } else if (P.y < fl - 0.35 && !P.ground) {
      // im Loch gegen die Kante
      if (P.y < -0.3 && fl >= 0) { P.dead = { type: 'fall' }; P.ev.push('crash'); return; }
    }
  }

  // Kollision
  if (P.jet > 0) return;
  const h = P.slide > 0 ? P_H_SLIDE : P_H;
  const o = solidHit(P, T, h);
  if (!o) return;
  if (P.inv > 0) {
    // Geisterphase (z. B. Jetpack-Landung): auf begehbare Flächen hochsetzen, sonst Schutz verlängern
    if (o.top != null && P.inv < 0.25) { P.y = o.top; P.vy = 0; P.ground = true; }
    else P.inv = Math.max(P.inv, 0.12);
    return;
  }
  const prevD = pd + P_HALF_D > o.d0 && pd - P_HALF_D < o.d1;
  const prevX = o.kind === 'ramp' ? laneOverlap(px, laneX(o.lane), -0.25) : laneOverlap(px, obsX(o, pd));
  if (prevD && !prevX || o.kind === 'ramp') {
    // Seitlich angestoßen → stolpern und zurück in die alte Spur
    if (P.sideImm > 0) return;
    P.lane = P.prevLane === P.lane ? (P.x < laneX(o.lane) ? Math.max(0, o.lane - 1) : Math.min(2, o.lane + 1)) : P.prevLane;
    P.prevLane = P.lane; P.sideImm = 0.35; P.stumble = 0.55;
    if (P.drone > 0) { P.dead = { type: 'caught', o }; P.ev.push('caught'); return; }
    P.drone = 7; P.ev.push('stumble');
    return;
  }
  if (P.shield > 0) {
    P.shield = 0; o.broken = true; P.inv = 0.8; P.ev.push('shieldBreak');
    return;
  }
  P.dead = { type: o.kind === 'low' ? 'trip' : o.kind === 'high' ? 'head' : 'wall', o };
  P.ev.push('crash');
}

/** Hilfsfunktion für Tests/Validator: Strecke aus einer Hindernisliste. */
export function makeTrack(mode, obs) {
  const list = obs.slice().sort((a, b) => a.d0 - b.d0);
  let maxLen = 0;
  for (const o of list) maxLen = Math.max(maxLen, o.d1 - o.d0);
  const out = [];
  return {
    mode, list,
    near(a, b) {
      out.length = 0;
      // binäre Suche: erstes Hindernis mit d0 >= a - maxLen
      let lo = 0, hi = list.length;
      const k = a - maxLen;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].d0 < k) lo = m + 1; else hi = m; }
      for (let i = lo; i < list.length && list[i].d0 <= b; i++) { const o = list[i]; if (o.d1 >= a) out.push(o); }
      return out;
    },
  };
}
export { speedAt };
