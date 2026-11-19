/**
 * itemSystem.js – Item-Kapseln, Geschosse, Fallen und Effekte (rein).
 *
 * Mehrspieler-Prinzip „Opfer entscheidet“: Jeder Client simuliert alle
 * Geschosse (aus denselben Startdaten), prüft Treffer aber nur für die Autos,
 * die er selbst steuert (eigenes Auto, beim Host auch die Bots). Ein Treffer
 * wird gesendet und entfernt das Geschoss überall. So gibt es nie den Fall
 * „bei mir getroffen, beim Gegner nicht“ für das eigene Auto.
 *
 * emit(type, payload) wird für Netzwerk-Ereignisse aufgerufen:
 *   'box' {i}, 'spawn' {e}, 'hit' {id, victim}
 */
import { ITEMS, rollItem } from './items.js';
import { spinOut, addBoost, launch } from '../physics/vehicle.js';
import { shortcutAt } from '../physics/ai.js';
import { arcDelta, wrapS, clamp } from '../core/util.js';

const BOX_RESPAWN = 4.5;
const ROLL_TIME = 1.2;
/** Tastendruck während der Auswahl stoppt sie nach dieser Restzeit. */
const ROLL_STOP = 0.12;

export function createItemSystem(track, opts = {}) {
  const mode = opts.mode || 'normal';
  const rng = opts.rng || Math.random;
  const emit = opts.emit || (() => {});
  const fx = opts.fx || (() => {});
  const boxes = [];
  if (mode !== 'off') {
    let i = 0;
    for (const row of track.features.itemRows) {
      for (const d of row.ds) {
        const p = track.pointAt(row.s, d);
        boxes.push({ i: i++, s: row.s, d, x: p.x, y: p.y + 1.3, z: p.z, active: true, t: 0 });
      }
    }
  }
  const entities = new Map();
  let counter = 0;
  let beamCooldown = 0;

  const sys = { boxes, entities, mode };

  function newId(owner) { return owner + ':' + (++counter) + ':' + Math.floor(rng() * 1e4); }

  function aheadOf(race, racer) {
    // nächstes Auto VOR racer im Rennen (nach Distanz)
    let best = null, bestD = Infinity;
    for (const o of race.racers) {
      if (o === racer || o.finished || o.v.respawnT > 0) continue;
      const d = o.v.dist - racer.v.dist;
      if (d > 0.5 && d < bestD) { bestD = d; best = o; }
    }
    return best;
  }

  function spawn(e, broadcast = true) {
    entities.set(e.id, e);
    if (broadcast) emit('spawn', { e: serialize(e) });
    fx({ type: 'spawn', e });
  }

  function serialize(e) {
    const o = {};
    for (const k in e) if (typeof e[k] !== 'object' && typeof e[k] !== 'function') o[k] = typeof e[k] === 'number' ? Math.round(e[k] * 1000) / 1000 : e[k];
    return o;
  }

  sys.useItem = function (race, racer, back = false) {
    const it = racer.item;
    if (!it) return false;
    // Während der Auswahl: Tastendruck stoppt sie sofort (das Item erscheint, nächster Druck setzt es ein)
    if (it.rollT > 0) { it.rollT = Math.min(it.rollT, ROLL_STOP); return false; }
    const v = racer.v;
    const type = it.id;
    const fwx = Math.sin(v.yaw), fwz = Math.cos(v.yaw);
    switch (type) {
      case 'nitro': case 'nitro3':
        addBoost(v, 0.42, 1.5, 'nitro');
        break;
      case 'puck': {
        const dir = back ? -1 : 1;
        const sp = 54;
        const base = back ? 0 : Math.max(0, v.vF);
        spawn({ id: newId(racer.id), type: 'puck', owner: racer.id, x: v.x + fwx * 3.2 * dir, y: v.y + 0.4, z: v.z + fwz * 3.2 * dir,
          vx: fwx * (sp + base * 0.3) * dir, vz: fwz * (sp + base * 0.3) * dir, hint: v.hint, life: 0, bounces: 0 });
        break;
      }
      case 'drone': {
        const target = aheadOf(race, racer);
        spawn({ id: newId(racer.id), type: 'drone', owner: racer.id, target: target ? target.id : '', s: v.s, d: v.loc.d || 0,
          dist: v.dist, life: 0, speed: 47 });
        break;
      }
      case 'oil': {
        const bx = v.x - fwx * 3.6, bz = v.z - fwz * 3.6;
        const loc = track.locate(bx, bz, v.hint, {});
        const sf = track.surface(loc, {});
        spawn({ id: newId(racer.id), type: 'oil', owner: racer.id, x: bx, y: sf.y + 0.03, z: bz, s: loc.s, d: loc.d, life: 0, nx: sf.nx, ny: sf.ny, nz: sf.nz });
        break;
      }
      case 'shield':
        v.shieldT = 8;
        break;
      case 'magnet': {
        const target = aheadOf(race, racer);
        v.magnetT = 3.4;
        v.magnetTarget = target && target.v.dist - v.dist < 140 ? target.v : null;
        addBoost(v, 0.3, 3.4, 'magnet');
        break;
      }
      case 'spring':
        launch(v, 12.5, 'spring');
        addBoost(v, 0.22, 1.1, 'spring');
        break;
      case 'beam': {
        let leader = null;
        for (const o of race.racers) if (o !== racer && !o.finished && (!leader || o.v.dist > leader.v.dist)) leader = o;
        if (leader) spawn({ id: newId(racer.id), type: 'beam', owner: racer.id, target: leader.id, life: 0, delay: 1.8 });
        beamCooldown = 12;
        break;
      }
    }
    it.uses--;
    if (it.uses <= 0) racer.item = null;
    racer.itemHeld = 0;
    fx({ type: 'use', racer, item: type });
    return true;
  };

  sys.applyRemote = function (type, p) {
    if (type === 'box') { const b = boxes[p.i]; if (b) { b.active = false; b.t = BOX_RESPAWN; } }
    else if (type === 'spawn' && p.e && !entities.has(p.e.id)) spawn({ ...p.e }, false);
    else if (type === 'hit') { const e = entities.get(p.id); if (e) { entities.delete(p.id); fx({ type: 'hit', e, victim: p.victim }); } }
  };

  function hitRacer(racer, e, kind) {
    const v = racer.v;
    let affected = false;
    if (kind === 'puck') affected = spinOut(v, 1.0, 0.35, 'puck');
    else if (kind === 'drone') affected = spinOut(v, 1.15, 0.3, 'drone');
    else if (kind === 'oil') affected = spinOut(v, 0.85, 0.55, 'oil');
    else if (kind === 'beam') affected = spinOut(v, 1.5, 0.15, 'beam');
    else if (kind === 'magnet') affected = spinOut(v, 0.7, 0.6, 'bump');
    if (e) { entities.delete(e.id); emit('hit', { id: e.id, victim: racer.id }); }
    fx({ type: 'hit', e, victim: racer.id, affected, kind });
  }

  sys.step = function (dt, race) {
    if (beamCooldown > 0) beamCooldown -= dt;
    // Kapseln
    for (const b of boxes) {
      if (!b.active) { b.t -= dt; if (b.t <= 0) b.active = true; continue; }
      for (const r of race.racers) {
        if (!r.owned || r.v.respawnT > 0) continue;
        const v = r.v;
        const dx = v.x - b.x, dz = v.z - b.z, dy = v.y + 0.6 - b.y;
        if (dx * dx + dz * dz < 2.6 * 2.6 && Math.abs(dy) < 2.4) {
          b.active = false; b.t = BOX_RESPAWN;
          emit('box', { i: b.i });
          fx({ type: 'box', b, racer: r });
          if (!r.item && !r.finished) {
            const n = race.racers.length;
            const p = n > 1 ? (r.rank - 1) / (n - 1) : 0;
            let id = rollItem(rng, p, mode, n);
            if (id === 'beam' && beamCooldown > 0) id = 'drone';
            r.item = { id, uses: ITEMS[id].uses, rollT: ROLL_TIME };
            r.itemHeld = 0;
          }
          break;
        }
      }
    }
    // Item-Roulette
    for (const r of race.racers) {
      if (r.item && r.item.rollT > 0) r.item.rollT -= dt;
      if (r.item) r.itemHeld = (r.itemHeld || 0) + dt;
    }
    // Entitäten bewegen
    const loc = sys._loc || (sys._loc = {}), sf = sys._sf || (sys._sf = {});
    for (const e of entities.values()) {
      e.life += dt;
      if (e.type === 'puck') {
        e.x += e.vx * dt; e.z += e.vz * dt;
        track.locate(e.x, e.z, e.hint, loc);
        e.hint = loc.i;
        track.surface(loc, sf);
        e.y = sf.y + 0.35;
        const limL = -(loc.halfW + loc.shL) + 0.5, limR = loc.halfW + loc.shR - 0.5;
        // Über eine offene Seite (keine Bande) fliegt der Puck hinaus
        const openSide = track.ground && (loc.d < 0 ? loc.openL : loc.openR);
        if (openSide && (loc.d < limL - 0.5 || loc.d > limR + 0.5)) e.life = 99;
        else if (loc.d < limL || loc.d > limR) {
          const push = loc.d < limL ? limL - loc.d : limR - loc.d;
          e.x += loc.rx * push; e.z += loc.rz * push;
          const vr = e.vx * loc.rx + e.vz * loc.rz;
          e.vx -= 2 * vr * loc.rx; e.vz -= 2 * vr * loc.rz;
          e.bounces++;
          fx({ type: 'bounce', e });
        }
        if (e.life > 6.5 || e.bounces > 5) entities.delete(e.id);
      } else if (e.type === 'drone') {
        const target = race.byId.get(e.target);
        e.dist += e.speed * dt;
        e.s = wrapS(e.dist, track.L);
        if (target && !target.finished) {
          const gap = target.v.dist - e.dist;
          if (gap < 45) e.d += clamp((target.v.loc.d || 0) - e.d, -12 * dt, 12 * dt);
          if (gap < -6) e.dist = target.v.dist - 1; // nicht vorbeifliegen
        } else if (e.life > 3) {
          // Ziel verloren → nächstes Auto vor der Drohne
          let best = null, bd = Infinity;
          for (const o of race.racers) { const g = o.v.dist - e.dist; if (!o.finished && g > 0 && g < bd) { bd = g; best = o; } }
          e.target = best ? best.id : '';
        }
        const p = track.pointAt(e.s, e.d, loc);
        e.x = p.x; e.z = p.z; e.y = p.y + 1.4 + Math.sin(e.life * 6) * 0.15;
        if (e.life > 15) entities.delete(e.id);
      } else if (e.type === 'oil') {
        if (e.life > 40) entities.delete(e.id);
      } else if (e.type === 'beam') {
        const target = race.byId.get(e.target);
        if (target) { e.x = target.v.x; e.y = target.v.y; e.z = target.v.z; }
        if (e.life > e.delay + 0.6) entities.delete(e.id);
      }
    }
    // Treffer nur für eigene Autos prüfen
    for (const r of race.racers) {
      if (!r.owned || r.v.respawnT > 0) continue;
      const v = r.v;
      for (const e of entities.values()) {
        if (e.type === 'puck') {
          if (e.owner === r.id && e.life < 0.35) continue;
          const dx = v.x - e.x, dz = v.z - e.z, dy = v.y + 0.4 - e.y;
          if (dx * dx + dz * dz < 2.0 * 2.0 && Math.abs(dy) < 1.5) { hitRacer(r, e, 'puck'); break; }
        } else if (e.type === 'drone') {
          if (e.target !== r.id) continue;
          const dx = v.x - e.x, dz = v.z - e.z, dy = v.y + 0.8 - e.y;
          if (dx * dx + dz * dz + dy * dy < 2.8 * 2.8) { hitRacer(r, e, 'drone'); break; }
        } else if (e.type === 'oil') {
          if (e.owner === r.id && e.life < 1.2) continue;
          if (!v.grounded) continue;
          const dx = v.x - e.x, dz = v.z - e.z;
          if (dx * dx + dz * dz < 2.3 * 2.3 && Math.abs(v.y - e.y) < 1.4) { hitRacer(r, e, 'oil'); break; }
        } else if (e.type === 'beam') {
          if (e.target === r.id && e.life >= e.delay && !e.done) { e.done = true; hitRacer(r, e, 'beam'); break; }
        }
      }
      // Windmagnet-Rempler (Opfer prüft)
      if (v.invulnT <= 0) {
        for (const o of race.racers) {
          if (o === r || !(o.v.magnetT > 0)) continue;
          const dx = v.x - o.v.x, dz = v.z - o.v.z;
          if (dx * dx + dz * dz < 3.4 * 3.4 && Math.abs(v.y - o.v.y) < 1.8) { hitRacer(r, null, 'magnet'); o.v.magnetT = 0; break; }
        }
      }
    }
  };

  /** Bot-Entscheidung: wann welches Item eingesetzt wird. */
  sys.botThink = function (race, racer, drv, dt) {
    const it = racer.item;
    if (!it || it.rollT > 0 || racer.finished) return;
    drv.itemDelay -= dt;
    if (drv.itemDelay > 0) return;
    const v = racer.v;
    const t = track;
    let use = false, back = false;
    const near = (minA, maxA, lat) => race.racers.some(o => o !== racer && (() => { const a = o.v.dist - v.dist; return a > minA && a < maxA && Math.abs((o.v.loc.d || 0) - (v.loc.d || 0)) < lat; })());
    let straight = true;
    for (let k = 1; k <= 12; k++) if (Math.abs(t.kappa[(v.hint + k * 3) % t.n]) > 0.012) { straight = false; break; }
    const held = racer.itemHeld || 0;
    switch (it.id) {
      case 'nitro': case 'nitro3': {
        // mutige Fahrer heben sich den Boost für eine Abkürzung auf
        const p = drv.p;
        const sc = p && p.cutter > 0.5 && t.ground ? shortcutAt(t, v.s, 45) : null;
        if (sc && arcDelta(v.s, sc.s0, t.L) > 8) use = arcDelta(v.s, sc.s0, t.L) < 30 && v.grounded;
        else use = straight && v.grounded && !(sc && held < 6);
        break;
      }
      case 'puck': if (near(6, 55, 4)) use = true; else if (near(-18, -3, 4)) { use = true; back = true; } else use = held > 12; break;
      case 'drone': use = racer.rank > 1; break;
      case 'oil': use = near(-28, -4, 6) || held > 9; break;
      case 'shield': use = held > 5 || entityThreat(racer); break;
      case 'magnet': use = near(10, 90, 20); break;
      case 'spring': use = (straight && held > 4) || entityThreat(racer); break;
      case 'beam': use = true; break;
    }
    if (use) { sys.useItem(race, racer, back); drv.itemDelay = 0.6 + rng() * 1.6; }
  };

  function entityThreat(racer) {
    for (const e of entities.values()) {
      if ((e.type === 'drone' || e.type === 'beam') && e.target === racer.id) return true;
      if (e.type === 'puck' && e.owner !== racer.id) {
        const dx = racer.v.x - e.x, dz = racer.v.z - e.z;
        if (dx * dx + dz * dz < 30 * 30) return true;
      }
    }
    return false;
  }

  sys.hazardsFor = function () {
    const out = [];
    for (const e of entities.values()) if (e.type === 'oil') out.push({ s: e.s, d: e.d, x: e.x, z: e.z });
    return out;
  };

  sys.dispose = () => { entities.clear(); };
  void arcDelta;
  return sys;
}
