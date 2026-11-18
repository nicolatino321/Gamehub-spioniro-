/* ============================================================================
 * Skyward Defense – Simulation (reine Spiellogik, kein DOM)
 * ----------------------------------------------------------------------------
 * Läuft im Browser (window.SkySim) und in Node (Balancing-Simulationen,
 * scripts/skyward-balance.mjs). Deterministisch über einen Seed, fester
 * Zeitschritt. Der Renderer liest nur Zustände und konsumiert sim.events.
 *
 * Kernregeln:
 *  - Gegner folgen ausschließlich der sichtbaren Strecke (routes).
 *  - Schaden trägt Schichten ab; überschüssiger Schaden geht auf das Innere.
 *  - Schadensarten können an Eisen/Schwarz/Weiß abprallen (towers.js DTYPES).
 *  - Getarnte Gegner können nur mit Tarnsicht anvisiert werden; Flächen-
 *    schaden trifft sie trotzdem.
 * ========================================================================== */
(function (root) {
  'use strict';
  const TW = root.SkyTowers, EN = root.SkyEnemies, MP = root.SkyMaps;
  const TOWERS = TW.TOWERS, ENEMIES = EN.ENEMIES, DTYPES = TW.DTYPES;
  const W = MP.W, H = MP.H, PATH_HALF = MP.PATH_W / 2;
  const FOOT = 17;
  const TAU = Math.PI * 2;
  /* Eigenschaften, die andere Türme in Reichweite verstärken */
  const AURA_KEYS = ['auraRate', 'auraRange', 'auraPierce', 'auraDmg', 'auraCamo', 'auraIron', 'auraDark', 'auraWhite', 'auraDiscount', 'auraCash', 'brew'];
  function hasAura(st) { for (const k of AURA_KEYS) if (st[k]) return true; return false; }

  /* ------------------------------------------------------------ Zufall */
  function makeRng(seed) {
    let s = seed >>> 0;
    const f = () => {
      s = (s + 0x6D2B79F5) >>> 0; let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.get = () => s; f.set = v => { s = v >>> 0; };
    return f;
  }

  /* ------------------------------------------------------------ Geometrie */
  /* Der Weg beginnt am Portal am Spielfeldrand (nicht weit außerhalb): Der Startpunkt wird auf den Rand der Spielfläche gekürzt,
     damit Gegner bei jedem Bildschirmformat dort erscheinen, wo das Portal steht. */
  function trimStart(raw) {
    const ins = 22, inside = q => q[0] >= ins && q[0] <= W - ins && q[1] >= ins && q[1] <= H - ins;
    if (raw.length < 2 || inside(raw[0]) || !inside(raw[1])) return raw;
    const a = raw[0], b = raw[1];
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (inside([a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m])) hi = m; else lo = m; }
    return [[a[0] + (b[0] - a[0]) * hi, a[1] + (b[1] - a[1]) * hi]].concat(raw.slice(1));
  }
  function buildRoute(raw0) {
    const raw = trimStart(raw0);
    const xs = [raw[0][0]], ys = [raw[0][1]];
    const lineTo = (x, y) => {
      const x0 = xs[xs.length - 1], y0 = ys[ys.length - 1];
      const L = Math.hypot(x - x0, y - y0), n = Math.max(1, Math.ceil(L / 7));
      for (let i = 1; i <= n; i++) { xs.push(x0 + (x - x0) * i / n); ys.push(y0 + (y - y0) * i / n); }
    };
    const n = raw.length;
    for (let i = 1; i < n; i++) {
      const B = raw[i];
      if (i === n - 1) { lineTo(B[0], B[1]); break; }
      const A = raw[i - 1], C = raw[i + 1];
      const lab = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, lbc = Math.hypot(C[0] - B[0], C[1] - B[1]) || 1;
      const t = Math.min(70, lab * 0.45, lbc * 0.45);
      const p1x = B[0] + (A[0] - B[0]) / lab * t, p1y = B[1] + (A[1] - B[1]) / lab * t;
      const p2x = B[0] + (C[0] - B[0]) / lbc * t, p2y = B[1] + (C[1] - B[1]) / lbc * t;
      lineTo(p1x, p1y);
      const steps = Math.max(3, Math.ceil(t * 2 / 6));
      for (let k = 1; k <= steps; k++) {
        const u = k / steps, v = 1 - u;
        xs.push(v * v * p1x + 2 * v * u * B[0] + u * u * p2x);
        ys.push(v * v * p1y + 2 * v * u * B[1] + u * u * p2y);
      }
    }
    const cum = new Float64Array(xs.length);
    for (let i = 1; i < xs.length; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    return { xs: Float64Array.from(xs), ys: Float64Array.from(ys), cum, len: cum[cum.length - 1], n: xs.length };
  }
  function routeAt(r, d, out) {
    if (d <= 0) { out.x = r.xs[0]; out.y = r.ys[0]; out.a = Math.atan2(r.ys[1] - r.ys[0], r.xs[1] - r.xs[0]); return out; }
    if (d >= r.len) { const k = r.n - 1; out.x = r.xs[k]; out.y = r.ys[k]; out.a = Math.atan2(r.ys[k] - r.ys[k - 1], r.xs[k] - r.xs[k - 1]); return out; }
    let lo = 0, hi = r.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (r.cum[m] <= d) lo = m; else hi = m; }
    const seg = r.cum[hi] - r.cum[lo] || 1, f = (d - r.cum[lo]) / seg;
    out.x = r.xs[lo] + (r.xs[hi] - r.xs[lo]) * f;
    out.y = r.ys[lo] + (r.ys[hi] - r.ys[lo]) * f;
    out.a = Math.atan2(r.ys[hi] - r.ys[lo], r.xs[hi] - r.xs[lo]);
    return out;
  }
  function islandWobble(isl, ang) {
    const s = isl.seed || 0;
    return 1 + 0.07 * Math.sin(3 * ang + s) + 0.045 * Math.sin(5 * ang + s * 1.7) + 0.03 * Math.sin(9 * ang + s * 0.6);
  }
  function islandDepth(isl, x, y) {
    if (isl.dock) {
      const dx = Math.abs(x - isl.x) - isl.w / 2, dy = Math.abs(y - isl.y) - isl.h / 2;
      return -Math.max(dx, dy);
    }
    const dx = (x - isl.x) / isl.rx, dy = (y - isl.y) / isl.ry;
    const r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    return (islandWobble(isl, ang) - r) * Math.min(isl.rx, isl.ry);
  }
  function distToRoutes(routes, x, y) {
    let best = 1e9;
    for (const r of routes) {
      for (let i = 1; i < r.n; i++) {
        const ax = r.xs[i - 1], ay = r.ys[i - 1], bx = r.xs[i], by = r.ys[i];
        const mx = Math.min(ax, bx) - best, Mx = Math.max(ax, bx) + best;
        if (x < mx || x > Mx) continue;
        const my = Math.min(ay, by) - best, My = Math.max(ay, by) + best;
        if (y < my || y > My) continue;
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1;
        let t = ((x - ax) * vx + (y - ay) * vy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - (ax + vx * t), dy = y - (ay + vy * t);
        const dd = Math.sqrt(dx * dx + dy * dy);
        if (dd < best) best = dd;
      }
    }
    return best;
  }

  /* ------------------------------------------------------------ Turmwerte */
  function applyMods(s, m) {
    for (const k in m) {
      const v = m[k];
      if (typeof v === 'number' && k.length > 1 && k[k.length - 1] === 'X') { const b = k.slice(0, -1); s[b] = (s[b] || 0) * v; }
      else if (typeof v === 'number') s[k] = (s[k] || 0) + v;
      else if (typeof v === 'boolean' || typeof v === 'string') s[k] = v;
      else if (v && typeof v === 'object') s[k] = Object.assign({}, s[k] || {}, v);
    }
  }
  function foldStats(type, paths) {
    const def = TOWERS[type];
    const s = JSON.parse(JSON.stringify(def.base));
    s.ability = null;
    for (const p of ['a', 'b', 'c']) {
      const ups = def.paths[p].ups;
      for (let i = 0; i < (paths[p] || 0); i++) {
        applyMods(s, ups[i].m || {});
        if (ups[i].ab) s.ability = ups[i].ab;
      }
    }
    if (s.spread < 0) s.spread = 0;
    if (s.bossSlow) s.bossSlow = Math.min(0.75, s.bossSlow);
    s.multi = 1 + (s.multi || 0);   // multi in den Daten = zusätzliche Geschosse
    if (s.sacks) s.sacks = Object.assign({}, s.sacks, { n: s.sacks.n + (s.sacksExtra || 0) });
    return s;
  }
  function pathState(paths, p) {
    const lv = paths[p] || 0;
    const others = ['a', 'b', 'c'].filter(k => k !== p);
    const used = others.filter(k => paths[k] > 0);
    if (lv >= 5) return 'max';
    if (lv === 0 && used.length >= TW.PATH_RULES.maxPaths) return 'locked';
    const otherHigh = others.some(k => paths[k] > TW.PATH_RULES.maxSecond);
    if (otherHigh && lv >= TW.PATH_RULES.maxSecond) return 'capped';
    return 'ok';
  }
  /* Grundpreise (Schwierigkeit/Rabatt kommen in der laufenden Mission dazu) */
  function priceRound(v) { return Math.max(5, Math.round(v / 5) * 5); }
  function towerValue(type, paths, costMul) {
    const def = TOWERS[type], k = costMul || 1;
    let v = priceRound(def.cost * k);
    for (const p of ['a', 'b', 'c']) for (let i = 0; i < (paths[p] || 0); i++) v += priceRound(def.paths[p].ups[i].c * k);
    return v;
  }
  /* Theoretische Kennzahl für den Balancing-Bericht (Schichten pro Sekunde, grob) */
  function towerMetrics(type, paths) {
    const s = foldStats(type, paths || { a: 0, b: 0, c: 0 });
    const crit = s.crit ? 1 + s.crit.chance * (s.crit.mult - 1) : 1;
    let dps = (s.dmg || 0) * (s.rate || 0) * (s.multi || 1) * crit;
    if (s.behavior === 'tesla' && s.chain) dps *= 1 + s.chain.n;
    const value = towerValue(type, paths || {});
    return { dps, range: s.range, value, dpsPer100: dps / value * 100 };
  }

  /* ------------------------------------------------------------ Simulation */
  function create(opts) {
    const map = MP.MAPS.find(m => m.id === opts.mapId) || MP.MAPS[0];
    const diff = EN.DIFFICULTIES[opts.difficulty] || EN.DIFFICULTIES.normal;
    const chal = Object.assign({}, opts.challenges || {});
    const rng = makeRng(opts.seed != null ? opts.seed : (Math.random() * 1e9) | 0);
    const routes = map.routes.map(buildRoute);
    const quiet = !!opts.quiet;
    const heroId = opts.hero || (opts.restore && opts.restore.hero && opts.restore.hero.id) || null;

    const sim = {
      map, diff, chal, rng, routes, quiet,
      mode: opts.mode === 'endless' ? 'endless' : 'campaign',
      maxWave: diff.waves,
      t: 0, wave: 0, money: Math.round(diff.cash * (chal.thrift ? 0.6 : 1)), lives: diff.lives, maxLives: diff.lives,
      towers: [], enemies: [], projs: [], units: [], patches: [], strikes: [], zaps: [],
      events: [], over: false, victory: false, autoWave: false, autoTimer: 0,
      waves: [], nextId: 1, cashFrac: 0,
      stats: { kills: 0, leaked: 0, bossKills: 0, camoKills: 0, earned: 0, spent: 0, placed: 0, upgrades: 0, frozen: 0, abilities: 0, maxTowers: 0 },
      introduced: {}, hero: heroId && TOWERS[heroId] && TOWERS[heroId].hero ? { id: heroId, xp: 0, level: 1, tower: null } : null
    };
    const P = { x: 0, y: 0, a: 0 };
    const emit = ev => { if (!quiet) sim.events.push(ev); };
    let cashTowers = [], discountTowers = [];

    /* ---------- Raster für Umgebungsabfragen ---------- */
    const CELL = 64, GX = Math.ceil((W + 200) / CELL), GY = Math.ceil((H + 200) / CELL);
    const grid = new Array(GX * GY);
    for (let i = 0; i < grid.length; i++) grid[i] = [];
    function rebuildGrid() {
      for (let i = 0; i < grid.length; i++) grid[i].length = 0;
      for (const e of sim.enemies) {
        if (!e.alive) continue;
        const cx = Math.min(GX - 1, Math.max(0, ((e.x + 100) / CELL) | 0)), cy = Math.min(GY - 1, Math.max(0, ((e.y + 100) / CELL) | 0));
        grid[cy * GX + cx].push(e);
      }
    }
    function query(x, y, r, out) {
      out.length = 0;
      const pad = 60;
      const x0 = Math.max(0, ((x - r - pad + 100) / CELL) | 0), x1 = Math.min(GX - 1, ((x + r + pad + 100) / CELL) | 0);
      const y0 = Math.max(0, ((y - r - pad + 100) / CELL) | 0), y1 = Math.min(GY - 1, ((y + r + pad + 100) / CELL) | 0);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        const c = grid[cy * GX + cx];
        for (let i = 0; i < c.length; i++) {
          const e = c[i]; const dx = e.x - x, dy = e.y - y, rr = r + e.r * 0.7;
          if (e.alive && dx * dx + dy * dy <= rr * rr) out.push(e);
        }
      }
      return out;
    }
    const tmpA = [], tmpB = [], tmpC = [], tmpP = [];

    /* ---------- Preise ---------- */
    function discountAt(x, y, self) {
      let best = 0;
      for (const s of discountTowers) if (s !== self && Math.hypot(s.x - x, s.y - y) <= s.stats.range && s.stats.auraDiscount > best) best = s.stats.auraDiscount;
      return Math.min(0.5, best);
    }
    function costAt(type, x, y) { return priceRound(TOWERS[type].cost * diff.cost * (x != null ? 1 - discountAt(x, y, null) : 1)); }
    function upCost(t, up) { return priceRound(up.c * diff.cost * (1 - discountAt(t.x, t.y, t))); }

    /* ---------- Bauplatz ---------- */
    function canPlace(type, x, y, ignore) {
      if (x < 18 || y < 18 || x > W - 18 || y > H - 18) return { ok: false, reason: 'Außerhalb des Feldes' };
      let depth = -1e9;
      for (const isl of map.islands) depth = Math.max(depth, islandDepth(isl, x, y));
      if (depth < 12) return { ok: false, reason: 'Nur auf Inseln bauen' };
      if (distToRoutes(routes, x, y) < PATH_HALF + FOOT - 2) return { ok: false, reason: 'Nicht auf dem Weg' };
      if (Math.hypot(x - map.core[0], y - map.core[1]) < 58) return { ok: false, reason: 'Zu nah an der Festung' };
      for (const d of map.deco) if (d.block && Math.hypot(x - d.x, y - d.y) < d.block + FOOT - 4) return { ok: false, reason: 'Hindernis im Weg' };
      for (const t of sim.towers) if (t !== ignore && Math.hypot(x - t.x, y - t.y) < FOOT * 2 + 2) return { ok: false, reason: 'Zu nah an einem Turm' };
      if (type && TOWERS[type] && !TOWERS[type].hero && !ignore && chal.garrison && sim.towers.filter(o => !TOWERS[o.type].hero).length >= 10) return { ok: false, reason: 'Garnison voll (10 Türme)' };
      return { ok: true };
    }

    /* ---------- Türme ---------- */
    function padAt(x, y) {
      for (const p of map.pads) if (Math.hypot(x - p.x, y - p.y) < 22) return p.kind;
      return null;
    }
    function newTower(type, x, y) {
      return {
        id: sim.nextId++, type, x, y, paths: { a: 0, b: 0, c: 0 }, invested: 0,
        target: 'first', cd: 0.15, aim: -Math.PI / 2, face: 1, stats: null, eff: null, pad: padAt(x, y),
        kills: 0, dmg: 0, shots: 0, hitCount: 0, abilityCd: 0,
        buffs: { frenzy: 0, frenzyMul: 1, overdrive: 0, overMul: 1, overSrc: null }, brew: null,
        rocketCd: 1, sentryCd: 2, spikeCd: 1, patchCd: 1, brewCd: 1, shrinkCd: 1, tornadoCd: 1, flameCd: 0, blizTick: 0, sackQueue: 0, sackCd: 0,
        recoil: 0, lastFire: -9, placedAt: sim.t, aimAng: null, aimX: 0, aimY: 0, mTarget: null, beamFx: null, fxIn: []
      };
    }
    function place(type, x, y) {
      const def = TOWERS[type];
      if (!def || sim.over) return null;
      if (def.hero && (!sim.hero || sim.hero.id !== type || sim.hero.tower)) return null;
      const cost = costAt(type, x, y);
      if (sim.money < cost) return null;
      if (!canPlace(type, x, y).ok) return null;
      sim.money -= cost; sim.stats.spent += cost;
      const t = newTower(type, x, y);
      t.invested = cost;
      if (def.hero) { sim.hero.tower = t; t.paths.a = Math.max(0, sim.hero.level - 1); }
      sim.towers.push(t);
      sim.stats.placed++; sim.stats.maxTowers = Math.max(sim.stats.maxTowers, sim.towers.length);
      refresh();
      emit({ k: 'place', t });
      return t;
    }
    function upgradeInfo(t, p) {
      const def = TOWERS[t.type];
      const lv = t.paths[p];
      if (def.hero) return { state: 'hero', lv };
      const st = pathState(t.paths, p);
      if (st === 'max') return { state: 'max', lv };
      const up = def.paths[p].ups[lv];
      const cost = upCost(t, up);
      if (st === 'locked' || st === 'capped') return { state: st, lv, up, cost };
      // Stufe 5 gibt es pro Turmtyp und Pfad nur einmal: ist sie bei einer anderen Einheit belegt, bleibt dieser Schritt gesperrt
      if (lv === 4) { const holder = level5Holder(t.type, p, t); if (holder) return { state: 'taken', lv, up, cost, holder }; }
      return { state: sim.money >= cost ? 'ok' : 'money', lv, up, cost };
    }
    /* Welche platzierte Einheit desselben Typs besitzt Stufe 5 auf diesem Pfad? (null = Platz frei) */
    function level5Holder(type, p, except) {
      for (const o of sim.towers) if (o !== except && o.type === type && (o.paths[p] | 0) >= 5) return o;
      return null;
    }
    function upgrade(t, p) {
      if (sim.over) return false;
      const info = upgradeInfo(t, p);
      if (info.state !== 'ok') return false;
      sim.money -= info.cost; sim.stats.spent += info.cost; sim.stats.upgrades++;
      t.paths[p]++; t.invested += info.cost;
      refresh();
      emit({ k: 'upgrade', t, p, lv: t.paths[p] });
      return true;
    }
    function sellValue(t) { return Math.round(t.invested * TW.SELL_REFUND); }
    function sell(t) {
      if (chal.nosell || sim.over || TOWERS[t.type].hero) return false;
      const i = sim.towers.indexOf(t); if (i < 0) return false;
      const v = sellValue(t);
      sim.money += v;
      sim.towers.splice(i, 1);
      for (let k = sim.units.length - 1; k >= 0; k--) if (sim.units[k].owner === t) sim.units.splice(k, 1);
      for (let k = sim.patches.length - 1; k >= 0; k--) if (sim.patches[k].src === t) sim.patches.splice(k, 1);
      refresh();
      emit({ k: 'sell', t, v });
      return true;
    }
    function setTargeting(t, mode) { t.target = mode; }

    /* Schussbahn der Minigun: Richtung (aimAng) und Zielpunkt (nur zur Anzeige) */
    const LANE_W = 18;
    function setAim(t, x, y) {
      if (!t || !t.stats || t.stats.behavior !== 'gatling' || t.stats.autoAim) return false;
      const ox = t.x, oy = t.y - 22;
      if (Math.hypot(x - ox, y - oy) < 14) return false;
      t.aimAng = Math.atan2(y - oy, x - ox); t.aimX = x; t.aimY = y;
      t.aim = t.aimAng; t.face = Math.cos(t.aimAng) < 0 ? -1 : 1;
      emit({ k: 'aim', t });
      return true;
    }
    /* Mörser: fester Zielpunkt irgendwo auf der Karte (unbegrenzte Reichweite). Mit Zielautomatik (Upgrade) entfällt er. */
    function setMortarTarget(t, x, y) {
      if (!t || !t.stats || t.stats.behavior !== 'mortar' || t.stats.autoAim) return false;
      if (x < 0 || y < 0 || x > W || y > H) return false;
      if (Math.hypot(x - t.x, y - (t.y - 30)) < (t.stats.minRange || 0)) return false;
      t.mTarget = { x, y };
      emit({ k: 'aim', t });
      return true;
    }
    /* Anfangsziel: die Stelle des Weges, an der Explosionen die meisten Wegpunkte abdecken (und weit genug entfernt) */
    function setDefaultMortarTarget(t) {
      const minR = (t.stats.minRange || 0) + 10, rad = t.stats.splash || 48;
      let best = -1, bx = t.x + 120, by = t.y;
      for (const r of routes) for (let i = 0; i < r.n; i += 3) {
        const x = r.xs[i], y = r.ys[i];
        if (x < 20 || y < 20 || x > W - 20 || y > H - 20 || Math.hypot(x - t.x, y - t.y) < minR) continue;
        let sc = 0;
        for (let k = Math.max(0, i - 30); k < Math.min(r.n, i + 30); k += 3) if (Math.hypot(r.xs[k] - x, r.ys[k] - y) <= rad) sc++;
        sc += r.cum[i] / r.len;   // bei gleichem Wert lieber spät auf dem Weg
        if (sc > best) { best = sc; bx = x; by = y; }
      }
      t.mTarget = { x: bx, y: by };
    }
    /* Beste Anfangsrichtung: die Bahn, auf der am meisten Weg liegt (spätere Wegstücke zählen mehr) */
    function setDefaultAim(t) {
      const ox = t.x, oy = t.y - 22, range = t.eff ? t.eff.range : t.stats.range;
      let best = -1, bestA = 0;
      for (let a = 0; a < 72; a++) {
        const ang = a / 72 * TAU, cs = Math.cos(ang), sn = Math.sin(ang);
        let sc = 0;
        for (const r of routes) for (let i = 0; i < r.n; i += 3) {
          const dx = r.xs[i] - ox, dy = r.ys[i] - oy, along = dx * cs + dy * sn;
          if (along < 20 || along > range) continue;
          if (Math.abs(-dx * sn + dy * cs) <= LANE_W) sc += 1 + r.cum[i] / r.len;
        }
        if (sc > best) { best = sc; bestA = ang; }
      }
      if (best <= 0) {
        // kein Weg in Reichweite: auf den nächsten Wegpunkt zielen
        let bd = 1e9, bx = ox + 1, by = oy;
        for (const r of routes) for (let i = 0; i < r.n; i += 3) { const d = Math.hypot(r.xs[i] - ox, r.ys[i] - oy); if (d < bd) { bd = d; bx = r.xs[i]; by = r.ys[i]; } }
        bestA = Math.atan2(by - oy, bx - ox);
      }
      t.aimAng = bestA; t.aimX = ox + Math.cos(bestA) * range * 0.8; t.aimY = oy + Math.sin(bestA) * range * 0.8;
      t.aim = bestA; t.face = Math.cos(bestA) < 0 ? -1 : 1;
    }

    /* Welche Türme verstärken die Position (x, y)? (Aura-Quellen in Reichweite) */
    function auraSourcesAt(x, y, exclude) {
      const out = [];
      for (const s of sim.towers) {
        if (s === exclude || !hasAura(s.stats)) continue;
        const range = s.stats.brew ? s.eff.range : s.stats.range;
        if (Math.hypot(s.x - x, s.y - y) <= range) out.push(s);
      }
      return out;
    }

    /* Auren & effektive Werte (nach jeder Turmänderung) */
    function refresh() {
      for (const t of sim.towers) {
        t.stats = foldStats(t.type, t.paths);
        if (t.pad === 'crystal') t.stats.range *= 1.2;
      }
      const NUM = ['auraRate', 'auraRange', 'auraPierce', 'auraDmg'];
      for (const t of sim.towers) {
        const a = { auraRate: 0, auraRange: 0, auraPierce: 0, auraDmg: 0, camo: false, iron: false, dark: false, white: false };
        for (const s of sim.towers) {
          if (s === t) continue;
          const st = s.stats;
          if (Math.hypot(s.x - t.x, s.y - t.y) > st.range) continue;
          for (const k of NUM) if (st[k] && st[k] > a[k]) a[k] = st[k];
          if (st.auraCamo) a.camo = true;
          if (st.auraIron) a.iron = true;
          if (st.auraDark) a.dark = true;
          if (st.auraWhite) a.white = true;
        }
        const s = t.stats;
        t.fxIn = effectSources(t, a);
        t.eff = {
          rate: (s.rate || 0) * (1 + a.auraRate) * (t.pad === 'pylon' ? 1.15 : 1),
          range: s.range * (1 + a.auraRange),
          pierce: (s.pierce || 0) + a.auraPierce,
          dmgAdd: a.auraDmg,
          camo: !!s.camo || a.camo,
          ironPop: !!s.ironPop || a.iron, darkPop: !!s.darkPop || a.dark, whitePop: !!s.whitePop || a.white,
          aura: a
        };
      }
      cashTowers = sim.towers.filter(t => t.stats.auraCash);
      discountTowers = sim.towers.filter(t => t.stats.auraDiscount);
      for (const t of sim.towers) { syncUnits(t); if (t.stats.behavior === 'gatling' && t.aimAng == null) setDefaultAim(t); if (t.stats.behavior === 'mortar' && !t.mTarget) setDefaultMortarTarget(t); }
    }
    /* Welche Türme verstärken t gerade, mit welchen Werten? `on` = der Wert gilt tatsächlich (Auren stapeln nicht, die stärkste zählt). */
    const AURA_NUM = { auraRate: 'rate', auraRange: 'range', auraPierce: 'pierce', auraDmg: 'dmg' };
    function effectSources(t, a) {
      const out = [];
      let bestDisc = 0, bestCash = 0;
      for (const s of sim.towers) {
        if (s === t) continue;
        const st = s.stats;
        if (Math.hypot(s.x - t.x, s.y - t.y) > st.range) continue;
        if (st.auraDiscount > bestDisc) bestDisc = st.auraDiscount;
        if (st.auraCash > bestCash) bestCash = st.auraCash;
      }
      for (const s of sim.towers) {
        if (s === t) continue;
        const st = s.stats;
        if (Math.hypot(s.x - t.x, s.y - t.y) > st.range) continue;
        const parts = [];
        for (const k in AURA_NUM) if (st[k]) parts.push({ k: AURA_NUM[k], v: st[k], on: st[k] >= a[k] - 1e-9 });
        if (st.auraCamo) parts.push({ k: 'camo', v: true, on: true });
        if (st.auraIron) parts.push({ k: 'iron', v: true, on: true });
        if (st.auraDark) parts.push({ k: 'dark', v: true, on: true });
        if (st.auraWhite) parts.push({ k: 'white', v: true, on: true });
        if (st.auraDiscount) parts.push({ k: 'discount', v: st.auraDiscount, on: st.auraDiscount >= bestDisc - 1e-9 });
        if (st.auraCash) parts.push({ k: 'cash', v: st.auraCash, on: st.auraCash >= bestCash - 1e-9 });
        if (parts.length) out.push({ src: s, kind: 'aura', parts });
      }
      return out;
    }
    /* Alle aktiven Effekte auf t inkl. zeitlich begrenzter (Elixier, Überladung) für Anzeige und Erklärung */
    function effectsOn(t) {
      const out = t.fxIn.filter(f => sim.towers.includes(f.src));
      if (t.brew && t.brew.until > sim.t && t.brew.src && sim.towers.includes(t.brew.src)) {
        const b = t.brew, parts = [];
        if (b.rate) parts.push({ k: 'rate', v: b.rate, on: true });
        if (b.dmg) parts.push({ k: 'dmg', v: b.dmg, on: true });
        if (b.pierce) parts.push({ k: 'pierce', v: b.pierce, on: true });
        out.push({ src: b.src, kind: 'brew', parts, remain: b.until - sim.t });
      }
      if (t.buffs.overdrive > 0 && t.buffs.overSrc && sim.towers.includes(t.buffs.overSrc))
        out.push({ src: t.buffs.overSrc, kind: 'overdrive', parts: [{ k: 'rateMul', v: t.buffs.overMul, on: true }], remain: t.buffs.overdrive });
      return out;
    }
    function syncUnits(t) {
      const s = t.stats;
      if (s.phoenix && !sim.units.some(u => u.owner === t && u.kind === 'phoenix')) {
        sim.units.push({ kind: 'phoenix', owner: t, x: t.x, y: t.y - 40, ang: 0, cd: 0.5, life: Infinity });
      }
    }

    /* ---------- Gegner ---------- */
    function fortApplies(def, type) { return !!(def.iron || type === 'stein' || def.boss); }
    function layerHp(type, fort, w) {
      const def = ENEMIES[type];
      let hp = def.hp;
      if (fort && fortApplies(def, type)) hp *= 2;
      if (def.boss || type === 'stein') hp *= EN.endlessHp(w);
      return hp;
    }
    function setType(e, type) {
      const def = ENEMIES[type];
      e.type = type; e.def = def; e.boss = !!def.boss;
      e.fortEff = e.fort && fortApplies(def, type);
      e.hp = layerHp(type, e.fort, e.wave); e.maxHp = e.hp;
      e.r = def.r; e.speedBase = def.speed * EN.endlessSpeed(e.wave);
      if (def.camo) e.camo = true;
    }
    function spawnEnemy(type, routeIdx, opt) {
      const def = ENEMIES[type];
      if (!def) return null;
      opt = opt || {};
      const ri = routeIdx >= 0 ? routeIdx % routes.length : 0;
      const w = Math.max(1, opt.wave || sim.wave);
      const e = {
        id: sim.nextId++, alive: true, route: routes[ri], ri,
        d: opt.d != null ? opt.d : 0, x: 0, y: 0, a: 0,
        camo: !!opt.camo, regen: !!opt.regen, fort: !!(opt.fort || chal.armor), top: opt.top || type,
        wave: w, slowPct: 0, slowT: 0, frozenT: 0, stunT: 0, burnDps: 0, burnT: 0, burnAcc: 0, burnSrc: null,
        brittleAdd: 0, brittleT: 0, lastHit: 9, regenT: 0, invuln: 0, hitFlash: 0, age: 0, phase: 0, immuneT: 0,
        lateral: opt.lat != null ? opt.lat : 0, waveRef: opt.waveRef || null
      };
      setType(e, type);
      routeAt(e.route, e.d, P); e.x = P.x; e.y = P.y; e.a = P.a;
      sim.enemies.push(e);
      if (e.waveRef) e.waveRef.left++;
      if (def.trueBoss && !opt.child) emit({ k: 'boss', e });
      return e;
    }

    function seen(t, e) { return !e.camo || t.eff.camo; }
    function remain(e) { return e.route.len - e.d; }
    function strength(e) { return EN.rbe(e.type, e.fort) + (e.boss ? 1e5 : 0); }

    function pickTargets(t, x, y, range, n, out) {
      query(x, y, range, tmpC);
      out.length = 0;
      const cand = [];
      for (const e of tmpC) if (seen(t, e)) cand.push(e);
      if (!cand.length) return out;
      const mode = t.target;
      const key = mode === 'first' ? e => remain(e) : mode === 'last' ? e => -remain(e)
        : mode === 'strong' ? e => -strength(e) * 1000 + remain(e) * 0.001 : e => Math.hypot(e.x - x, e.y - y);
      cand.sort((a, b) => key(a) - key(b));
      for (let i = 0; i < cand.length && out.length < n; i++) out.push(cand[i]);
      return out;
    }

    /* ---------- Schaden ---------- */
    function blocked(e, dtype, o) {
      const bl = DTYPES[dtype] ? DTYPES[dtype].blocked : [];
      for (const b of bl) {
        if (b === 'iron' && e.def.iron && !o.ironPop) return true;
        if (b === 'dark' && e.def.dark && !o.darkPop) return true;
        if (b === 'white' && e.def.white && !o.whitePop) return true;
      }
      return false;
    }
    function addCash(v, x, y) {
      let mul = 1;
      for (const s of cashTowers) if (Math.hypot(s.x - x, s.y - y) <= s.stats.range && s.stats.auraCash + 1 > mul) mul = 1 + s.stats.auraCash;
      sim.cashFrac += v * mul;
      if (sim.cashFrac >= 1) { const n = Math.floor(sim.cashFrac); sim.cashFrac -= n; sim.money += n; sim.stats.earned += n; }
    }
    /* Schaden nach Multiplikatoren auf eine Kapsel anwenden; liefert abgetragene Schichten. */
    function damage(e, amt, dtype, o) {
      if (!e.alive || amt <= 0 || e.invuln > 0) return 0;
      if (blocked(e, dtype, o)) { if (e.immuneT <= 0) { e.immuneT = 0.35; emit({ k: 'immune', x: e.x, y: e.y - e.r }); } return -1; }
      let d = amt;
      if (e.boss && o.vsBoss) d *= 1 + o.vsBoss;
      if (o.vsStein && (e.type === 'stein' || e.fortEff)) d += o.vsStein;
      if (e.brittleT > 0) d += e.brittleAdd;
      return applyRaw(e, d, dtype, o);
    }
    function applyRaw(e, d, dtype, o) {
      let pops = 0;
      e.hitFlash = 0.08; e.lastHit = 0;
      while (d > 1e-9 && e.alive) {
        const take = Math.min(e.hp, d);
        e.hp -= take; d -= take;
        if (o.src) o.src.dmg += take;
        if (e.hp > 1e-6) break;
        // Schicht zerstört
        pops++;
        popReward(e, o.src);
        if (e.def.final) { e.alive = false; sim.stats.bossKills++; finishEnemy(e, true); emit({ k: 'kill', x: e.x, y: e.y, type: e.type, boss: true, tb: !!e.def.trueBoss, r: e.r }); break; }
        const kids = e.def.children;
        if (!kids.length) { e.alive = false; finishEnemy(e, true); break; }
        if (kids.length === 1 && !ENEMIES[kids[0]].boss) {
          const from = e.type;
          setType(e, kids[0]);
          emit({ k: 'pop', x: e.x, y: e.y, from, to: e.type });
          continue;
        }
        // Mehrere Kinder: Kapsel zerfällt
        e.alive = false;
        if (e.boss) { sim.stats.bossKills++; emit({ k: 'kill', x: e.x, y: e.y, type: e.type, boss: true, tb: !!e.def.trueBoss, r: e.r }); }
        else emit({ k: 'pop', x: e.x, y: e.y, from: e.type, to: null, split: kids.length });
        const n = kids.length;
        // Kinder reihen sich hintereinander auf der Strecke auf (kein Aufeinanderliegen)
        let maxR = 0; for (const k of kids) maxR = Math.max(maxR, ENEMIES[k].r);
        const gap = maxR * 2 + 3, base = Math.max(e.d, (n - 1) / 2 * gap);
        for (let i = 0; i < n; i++) {
          const c = spawnEnemy(kids[i], e.ri, { d: Math.max(0, base - (i - (n - 1) / 2) * gap), wave: e.wave, waveRef: e.waveRef, camo: e.camo, regen: e.regen && !ENEMIES[kids[i]].boss, fort: e.fort, top: ENEMIES[e.top].boss ? kids[i] : e.top, lat: 0, child: true });
          if (c && d > 1e-9 && !blocked(c, dtype, o)) pops += applyRaw(c, d, dtype, o);
        }
        finishEnemy(e, false);
        d = 0;
      }
      return pops;
    }
    /* ---------- Held: Erfahrung & Level ---------- */
    function addXp(n) {
      const h = sim.hero; if (!h || !h.tower || n <= 0) return;
      h.xp += n;
      const XP = TW.HERO_XP;
      let lv = h.level;
      while (lv < XP.length && h.xp >= XP[lv]) lv++;
      if (lv !== h.level) {
        h.level = lv; h.tower.paths.a = lv - 1;
        refresh();
        emit({ k: 'level', t: h.tower, lv });
      }
    }
    function popReward(e, src) {
      if (sim.hero) addXp(0.3);
      sim.stats.kills++;
      if (e.camo) sim.stats.camoKills++;
      if (src) src.kills++;
      let v = EN.popCash(e.wave) * diff.income;
      if (e.boss) v += e.def.cash * diff.income * (e.wave > 60 ? 0.5 : 1);
      if (src && src.stats && src.stats.ironCash && e.def.iron) v += src.stats.ironCash;
      addCash(v, e.x, e.y);
    }
    function finishEnemy(e, final) {
      if (e.waveRef) e.waveRef.left--;
      if (final) emit({ k: 'pop', x: e.x, y: e.y, from: e.type, to: null });
    }

    function applySlow(e, pct, dur) {
      if (!e.alive) return;
      if (e.boss) pct *= 0.5;
      if (pct >= e.slowPct || e.slowT <= 0) e.slowPct = pct;
      e.slowT = Math.max(e.slowT, dur);
    }

    /* Treffer eines Turms (oder seiner Einheit) mit allen Zusatzeffekten */
    function hitOpts(t, s, extra) {
      return Object.assign({
        src: t, ironPop: t.eff.ironPop || !!s.ironPop, darkPop: t.eff.darkPop || !!s.darkPop, whitePop: t.eff.whitePop || !!s.whitePop,
        vsBoss: s.vsBoss || 0, vsStein: s.vsStein || 0
      }, extra || {});
    }
    function hit(t, e, dmg, s, o) {
      o = o || {};
      if (!e.alive) return false;
      let amt = dmg;
      if (s.crit && !o.noCrit && rng() < s.crit.chance) amt *= s.crit.mult;
      const dtype = o.dtype || s.dtype;
      const res = damage(e, amt, dtype, o.opts || hitOpts(t, s));
      if (res < 0) return false;
      t.hitCount++;
      if (o.noFx || !e.alive) return true;
      if (s.stripCamo && e.camo && !e.def.camo) e.camo = false;
      if (s.stripRegen) e.regen = false;
      if (s.slow) applySlow(e, s.slow.pct, s.slow.dur);
      if (s.behavior === 'thrower') {
        if (s.freeze && !e.boss) { e.frozenT = Math.max(e.frozenT, s.freeze.dur); sim.stats.frozen++; }
        if (s.bossSlow && e.boss) applySlow(e, s.bossSlow * 2, 1.5);
      }
      if (s.brittle) { e.brittleAdd = Math.max(e.brittleAdd, s.brittle.add || 1); e.brittleT = Math.max(e.brittleT, s.brittle.dur || 2); }
      if (s.burn && e.alive) {
        if (s.burn.dps >= e.burnDps || e.burnT <= 0) { e.burnDps = s.burn.dps; e.burnSrc = t; }
        e.burnT = Math.max(e.burnT, s.burn.dur);
      }
      if (!e.boss) {
        if (s.stun && rng() < (s.stun.chance == null ? 1 : s.stun.chance)) e.stunT = Math.max(e.stunT, s.stun.dur);
        if (s.knock && rng() < (s.knock.chance || 1)) e.d = Math.max(0, e.d - s.knock.dist);
      }
      return true;
    }

    function explodeAt(t, x, y, radius, dmg, s, o) {
      o = o || {};
      query(x, y, radius, tmpB);
      const list = tmpB.slice();
      list.sort((a, b) => remain(a) - remain(b));
      let n = 0;
      const max = o.max != null ? o.max : 999;
      for (const e of list) {
        if (n >= max) break;
        if (e === o.skip) continue;
        if (hit(t, e, dmg, s, { dtype: o.dtype, noFx: o.noFx, noCrit: true })) n++;
      }
      return n;
    }

    function chainFrom(t, e0, s, dmg, n, range, dtype) {
      const hitSet = new Set([e0]);
      let cur = { x: e0.x, y: e0.y };
      const pts = [[e0.x, e0.y]];
      for (let i = 0; i < n; i++) {
        query(cur.x, cur.y, range, tmpB);
        let best = null, bd = 1e9;
        for (const o of tmpB) { if (hitSet.has(o) || !seen(t, o)) continue; const d = Math.hypot(o.x - cur.x, o.y - cur.y); if (d < bd) { bd = d; best = o; } }
        if (!best) break;
        hitSet.add(best);
        const bx = best.x, by = best.y;
        hit(t, best, dmg, s, { dtype, noFx: false, noCrit: true });
        pts.push([bx, by]); cur = { x: bx, y: by };
      }
      if (pts.length > 1) emit({ k: 'chain', pts, kind: dtype === 'energie' ? 'bolt' : 'light' });
    }

    /* ---------- Geschosse ---------- */
    const projPool = [];
    function predict(e, time) {
      const v = e.alive ? currentSpeed(e) : 0;
      routeAt(e.route, e.d + v * time, P);
      const nx = -Math.sin(P.a), ny = Math.cos(P.a);
      return { x: P.x + nx * e.lateral, y: P.y + ny * e.lateral };
    }
    function spawnProj(t, fx, fy, ang, s, o) {
      const p = projPool.pop() || {};
      p.alive = true; p.t = t; p.x = fx; p.y = fy; p.sx = fx; p.sy = fy;
      p.speed = o.speed || s.projSpeed || 600;
      p.vx = Math.cos(ang) * p.speed; p.vy = Math.sin(ang) * p.speed;
      p.dmg = o.dmg; p.s = s; p.kind = o.kind || s.proj || 'spear';
      p.pierce = o.pierce || 1; p.hits = p.hits || []; p.hits.length = 0;
      p.splash = o.splash || 0; p.max = o.max || 0; p.dtype = o.dtype || s.dtype;
      p.target = o.target || null; p.homing = !!o.homing; p.lob = !!o.lob;
      p.tx = o.tx != null ? o.tx : fx; p.ty = o.ty != null ? o.ty : fy;
      p.maxDist = o.maxDist || 600; p.dist = 0; p.burst = o.burst || null; p.cluster = !!o.cluster; p.vsBoss = o.vsBoss || 0;
      p.opts = o.opts || null; p.boom = null; p.arc = o.arc || 0; p.pierce0 = p.pierce; p.half = 0;
      sim.projs.push(p);
      return p;
    }
    function stepProjs(dt) {
      const list = sim.projs;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (p.alive && !sim.towers.includes(p.t)) p.alive = false;
        if (p.alive) moveProj(p, dt);
        if (!p.alive) { list[i] = list[list.length - 1]; list.pop(); projPool.push(p); }
      }
    }
    function moveProj(p, dt) {
      if (p.boom) { moveBoom(p, dt); return; }
      if (p.lob) {
        if (p.target && p.target.alive) { p.tx = p.target.x; p.ty = p.target.y; }
        const dx = p.tx - p.x, dy = p.ty - p.y, dist = Math.hypot(dx, dy), stepLen = p.speed * dt;
        if (dist <= stepLen + 4) { p.x = p.tx; p.y = p.ty; detonate(p); p.alive = false; return; }
        p.vx = dx / dist * p.speed; p.vy = dy / dist * p.speed;
        p.x += p.vx * dt; p.y += p.vy * dt; p.dist += stepLen;
        if (p.dist > p.maxDist * 1.6) p.alive = false;
        return;
      }
      if (p.homing) {
        if (!p.target || !p.target.alive || (p.hits.includes(p.target))) {
          const ts = pickTargets(p.t, p.x, p.y, 160, 4, tmpB);
          p.target = null;
          for (const c of ts) if (!p.hits.includes(c)) { p.target = c; break; }
        }
        if (p.target) {
          const dx = p.target.x - p.x, dy = p.target.y - p.y, d = Math.hypot(dx, dy) || 1;
          const turn = Math.min(1, dt * 9);
          p.vx += (dx / d * p.speed - p.vx) * turn; p.vy += (dy / d * p.speed - p.vy) * turn;
          const v = Math.hypot(p.vx, p.vy) || 1; p.vx = p.vx / v * p.speed; p.vy = p.vy / v * p.speed;
        }
      }
      // Bewegung in Teilschritten, damit schnelle Geschosse nichts überspringen
      const total = p.speed * dt, steps = Math.max(1, Math.ceil(total / 14));
      for (let k = 0; k < steps && p.alive; k++) {
        p.x += p.vx * dt / steps; p.y += p.vy * dt / steps; p.dist += total / steps;
        query(p.x, p.y, 8, tmpP);
        for (const e of tmpP) {
          if (p.hits.includes(e)) continue;
          if (Math.hypot(e.x - p.x, e.y - p.y) > e.r + 7) continue;
          if (p.splash > 0) { detonate(p); p.alive = false; break; }
          projHit(p, e);
          if (p.pierce <= 0) { p.alive = false; break; }
        }
        if (p.dist > p.maxDist || p.x < -60 || p.y < -60 || p.x > W + 60 || p.y > H + 60) p.alive = false;
      }
    }
    /* Bumerang: Ellipsenbahn hinaus und zurück; jeder halbe Umlauf trifft jeden Gegner neu */
    function moveBoom(p, dt) {
      const b = p.boom;
      b.t += dt / b.T;
      if (b.t >= b.loops) { p.alive = false; return; }
      const half = Math.floor(b.t * 2);
      if (half !== p.half) { p.half = half; p.hits.length = 0; p.pierce = p.pierce0; }
      const ang = (b.t % 1) * TAU, along = b.reach * (1 - Math.cos(ang)) / 2, lat = b.side * b.reach * 0.32 * Math.sin(ang);
      const px = b.ox + b.dx * along - b.dy * lat, py = b.oy + b.dy * along + b.dx * lat;
      const dist = Math.hypot(px - p.x, py - p.y), steps = Math.max(1, Math.ceil(dist / 10));
      p.vx = (px - p.x) / dt; p.vy = (py - p.y) / dt;
      for (let k = 1; k <= steps && p.pierce > 0; k++) {
        const x = p.x + (px - p.x) * k / steps, y = p.y + (py - p.y) * k / steps;
        query(x, y, 8, tmpP);
        for (const e of tmpP) {
          if (p.pierce <= 0) break;
          if (p.hits.includes(e) || Math.hypot(e.x - x, e.y - y) > e.r + 8) continue;
          projHit(p, e);
        }
      }
      p.x = px; p.y = py; p.dist += dist;
    }
    function projHit(p, e) {
      const t = p.t, s = p.s;
      p.hits.push(e);
      const opts = p.vsBoss ? hitOpts(t, s, { vsBoss: (s.vsBoss || 0) + p.vsBoss }) : null;
      const ok = hit(t, e, p.dmg, s, { dtype: p.dtype, opts });
      p.pierce--;
      if (!ok) { if (p.boom) p.pierce++; else p.pierce = 0; return; } // abgeprallt
      emit({ k: 'hit', x: e.x, y: e.y, kind: p.kind });
      if (p.burst) {
        const b = p.burst;
        if (b.splash > 0) { explodeAt(t, e.x, e.y, b.splash, b.dmg, s, { dtype: b.dtype }); emit({ k: 'boom', x: e.x, y: e.y, r: b.splash, kind: b.dtype === 'feuer' ? 'fire' : 'big' }); }
        else if (e.alive) { hit(t, e, b.dmg, s, { dtype: b.dtype, noCrit: true }); emit({ k: 'boom', x: e.x, y: e.y, r: 18, kind: 'sticky' }); }
      }
      if (s.chain && p.kind !== 'chainless') chainFrom(t, e, s, p.dmg, s.chain.n, s.chain.range, s.chain.dtype || p.dtype);
    }
    function detonate(p) {
      const t = p.t, s = p.s;
      const n = explodeAt(t, p.x, p.y, p.splash, p.dmg, s, { dtype: p.dtype, max: p.max || 999, opts: null });
      emit({ k: 'boom', x: p.x, y: p.y, r: p.splash, kind: p.kind });
      if (s.napalm && s.behavior === 'mortar') {
        const nz = s.napalm;
        sim.patches.push({ x: p.x, y: p.y, r: nz.r || 40, t: nz.dur || 4, max: nz.dur || 4, slow: 0, dps: nz.dps || 2, kind: 'fire', src: t, acc: new Map(), dtype: 'feuer', own: 'napalm' });
        let cnt = 0;
        for (const q of sim.patches) if (q.src === t && q.own === 'napalm') cnt++;
        for (let i = 0; cnt > 10 && i < sim.patches.length; i++) if (sim.patches[i].src === t && sim.patches[i].own === 'napalm') { sim.patches.splice(i, 1); cnt--; i--; }
      }
      if (p.cluster && s.cluster) {
        const c = s.cluster;
        for (let i = 0; i < c.n; i++) {
          const a = i / c.n * TAU + rng(), r = p.splash * 0.9 + rng() * 20;
          const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
          sim.strikes.push({ at: 0.12 + i * 0.03, x, y, r: c.r, dmg: c.dmg, max: c.pierce || 8, src: t, dtype: p.dtype, kind: 'cluster' });
        }
      }
      return n;
    }

    /* ---------- Turm-Verhalten ---------- */
    function currentRate(t) {
      let rate = t.eff.rate;
      if (t.buffs.frenzy > 0) rate *= t.buffs.frenzyMul;
      if (t.buffs.overdrive > 0) rate *= t.buffs.overMul;
      if (t.brew && t.brew.until > sim.t) rate *= 1 + t.brew.rate;
      return rate;
    }
    function shotDamage(t) { return (t.stats.dmg || 0) + t.eff.dmgAdd + (t.brew && t.brew.until > sim.t ? t.brew.dmg : 0); }
    function shotPierce(t) { return Math.max(1, t.eff.pierce + (t.brew && t.brew.until > sim.t ? t.brew.pierce : 0)); }

    function fire(t, dt) {
      const s = t.stats, eff = t.eff;
      if (t.abilityCd > 0) t.abilityCd -= dt;
      if (t.buffs.frenzy > 0) t.buffs.frenzy -= dt;
      if (t.buffs.overdrive > 0) t.buffs.overdrive -= dt;
      if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 4);
      const waveOn = sim.waves.length > 0;

      // Nebenwirkungen und Zeitgeber
      if (s.rockets) stepRockets(t, dt);
      if (s.sentry && waveOn) stepSentryBuild(t, dt);
      if (s.spikes && waveOn) stepSpikes(t, dt);
      if (s.patch && waveOn) stepPatch(t, dt);
      if (s.brew) stepBrew(t, dt);
      if (s.shrink) stepShrink(t, dt);
      if (s.tornado) stepTornado(t, dt);
      if (s.flame) stepFlame(t, dt);
      if (s.blizzard) {
        t.blizTick -= dt;
        if (t.blizTick <= 0) {
          t.blizTick = 0.25;
          query(t.x, t.y, eff.range, tmpA);
          for (const e of tmpA) if (!e.def.white || eff.whitePop) applySlow(e, s.blizzard.slow, 0.35);
        }
      }
      if (s.behavior === 'support' || s.behavior === 'merchant') { if (s.sacks) stepSacks(t, dt); return; }

      const rate = currentRate(t);
      t.cd -= dt;
      if (s.behavior === 'gatling') { fireLane(t, rate); return; }   // Dauerfeuer: unabhängig davon, ob Gegner da sind
      if (t.cd > 0 || rate <= 0) return;
      if (s.behavior === 'boomer') { fireBoomer(t, rate); return; }
      if (s.behavior === 'mortar') { fireMortar(t, rate); return; }
      const range = eff.range;
      const multi = s.multi || 1;
      const nT = s.behavior === 'tesla' ? multi : (s.homing ? multi : 1);
      const ts = pickTargets(t, t.x, t.y, range, Math.max(1, nT), tmpA);
      if (s.behavior === 'pulse') { firePulse(t, rate); return; }
      if (!ts.length) { t.cd = 0.05; return; }
      t.cd = Math.max(t.cd, -0.1) + 1 / rate;
      t.shots++;
      const lead = ts[0];
      t.aim = Math.atan2(lead.y - (t.y - 20), lead.x - t.x);
      t.face = lead.x < t.x ? -1 : 1;
      t.recoil = 1; t.lastFire = sim.t;
      const dmg = shotDamage(t), pierce = shotPierce(t);
      const fx = t.x, fy = t.y - 22;
      switch (s.behavior) {
        case 'thrower': {
          if (s.line) { fireBeam(t, Math.atan2(lead.y - (t.y - 22), lead.x - t.x), dmg, pierce); break; }
          const burst = s.burst && t.shots % s.burst.every === 0 ? s.burst : null;
          const speed = s.projSpeed || 600;
          const dist0 = Math.hypot(lead.x - fx, lead.y - fy);
          const aim = predict(lead, dist0 / speed);
          const base = Math.atan2(aim.y - fy, aim.x - fx);
          const jitter = 0;
          const shots = multi;
          for (let i = 0; i < shots; i++) {
            let ang = base + jitter, target = null;
            if (s.homing) target = ts[i % ts.length];
            else if (shots > 1) ang = base + (i - (shots - 1) / 2) * (s.spread || 0.15);
            if (s.homing && target && target !== lead) ang = Math.atan2(target.y - fy, target.x - fx) + (i - (shots - 1) / 2) * 0.12;
            spawnProj(t, fx, fy, ang, s, { dmg, pierce, target, homing: !!s.homing, maxDist: range * 1.35 + 60, burst: i === 0 ? burst : null, splash: s.splash || 0, max: s.splash ? pierce : 0 });
          }
          emit({ k: 'shot', t, kind: s.proj });
          break;
        }
        case 'cannon': {
          for (let i = 0; i < multi; i++) {
            const e = ts[i % ts.length];
            spawnProj(t, fx, fy, 0, s, { dmg, pierce: 1, splash: s.splash, max: pierce, lob: true, target: e, tx: e.x, ty: e.y, maxDist: range + 80, cluster: !!s.cluster });
          }
          emit({ k: 'shot', t, kind: s.proj });
          break;
        }
        case 'sniper': {
          const e = lead;
          hit(t, e, dmg, s, {});
          emit({ k: 'snipe', t, x: e.x, y: e.y });
          {
            if (s.burst) { explodeAt(t, e.x, e.y, s.burst.splash, s.burst.dmg, s, { dtype: s.burst.dtype }); emit({ k: 'boom', x: e.x, y: e.y, r: s.burst.splash, kind: 'big' }); }
            if (s.shards) {
              query(e.x, e.y, s.shards.r || 80, tmpB);
              const near = tmpB.slice(); let n = 0;
              for (const o of near) {
                if (o === e) continue;
                hit(t, o, s.shards.dmg, s, { dtype: 'wucht', noCrit: true });
                emit({ k: 'zap', kind: 'shard', x1: e.x, y1: e.y, x2: o.x, y2: o.y });
                if (++n >= s.shards.n) break;
              }
            }
          }
          break;
        }
        case 'tesla': {
          for (let i = 0; i < multi && i < ts.length; i++) {
            const e = ts[i];
            const pts0 = [t.x, t.y - 46];
            hit(t, e, dmg, s, {});
            emit({ k: 'chain', pts: [pts0, [e.x, e.y]], kind: 'bolt' });
            if (s.chain) chainFrom(t, e, s, dmg, s.chain.n, s.chain.range, 'energie');
          }
          emit({ k: 'shot', t, kind: 'tesla' });
          break;
        }
      }
    }
    /* Minigun: feuert dauerhaft in die eingestellte Richtung (oder mit Zielautomatik auf Gegner). Die Kugeln fliegen unbegrenzt weit;
       ihre Richtung streut innerhalb eines Kegels (spread) – je weiter sie fliegen, desto größer die Fläche, auf die sie sich verteilen. */
    function fireLane(t, rate) {
      const s = t.stats, eff = t.eff;
      const ox = t.x, oy = t.y - 22;
      if (s.autoAim) {
        const ts = pickTargets(t, ox, oy, eff.range, 1, tmpA);
        if (ts.length) {
          const e = ts[0], d = Math.hypot(e.x - ox, e.y - oy), a = predict(e, d / (s.projSpeed || 1000));
          t.aimAng = Math.atan2(a.y - oy, a.x - ox);
        } else if (t.aimAng == null) setDefaultAim(t);
      } else if (t.aimAng == null) setDefaultAim(t);
      const ang = t.aimAng, cs = Math.cos(ang), sn = Math.sin(ang);
      t.aim = ang; t.face = cs < 0 ? -1 : 1;
      if (rate <= 0) return;
      let n = 0;
      while (t.cd <= 0 && n < 4) {
        t.cd += 1 / rate; n++; t.shots++;
        const dmg = shotDamage(t), pierce = shotPierce(t);
        if (s.line) { fireBeam(t, ang, dmg, pierce, 2200); continue; }
        const shots = s.multi || 1, spread = Math.max(0.004, s.spread || 0);
        for (let i = 0; i < shots; i++) {
          const a = ang + (rng() + rng() - 1) * spread;   // Dreiecksverteilung: meist nah an der Mitte, selten am Rand
          spawnProj(t, ox + cs * 26, oy + sn * 26, a, s, { dmg, pierce, maxDist: Infinity });
        }
      }
      if (t.cd < -0.1) t.cd = -0.1;
      if (n) { t.recoil = 1; t.lastFire = sim.t; if (s.line || t.shots % 3 === 0) emit({ k: 'shot', t, kind: s.proj }); }
    }
    /* Bumerang: fliegt in einer Kurve hinaus und zurück (moveBoom) und trifft auf beiden Wegen */
    function fireBoomer(t, rate) {
      const s = t.stats, eff = t.eff, range = eff.range, multi = s.multi || 1;
      const ts = pickTargets(t, t.x, t.y, range, 1, tmpA);
      if (!ts.length) { t.cd = 0.05; return; }
      t.cd = Math.max(t.cd, -0.1) + 1 / rate;
      t.shots++;
      const lead = ts[0], fx = t.x, fy = t.y - 22, dist = Math.hypot(lead.x - fx, lead.y - fy);
      const base = Math.atan2(lead.y - fy, lead.x - fx);
      const reach = Math.max(110, Math.min(range * 1.15, dist * 1.2 + 25));
      t.aim = base; t.face = lead.x < t.x ? -1 : 1; t.recoil = 1; t.lastFire = sim.t;
      const dmg = shotDamage(t), pierce = shotPierce(t), loops = Math.max(1, Math.round(s.loops || 1)), speed = s.projSpeed || 520;
      for (let i = 0; i < multi; i++) {
        const ang = base + (i - (multi - 1) / 2) * (s.spread || 0.4);
        const p = spawnProj(t, fx, fy, ang, s, { dmg, pierce, speed, maxDist: Infinity });
        p.boom = { ox: fx, oy: fy, dx: Math.cos(ang), dy: Math.sin(ang), reach, side: (t.shots + i) % 2 ? -1 : 1, loops, t: 0, T: reach * 2.5 / speed };
      }
      emit({ k: 'shot', t, kind: s.proj });
    }
    /* Mörser: indirektes Feuer in hohem Bogen. Standard: Dauerfeuer auf den festen Zielpunkt (mTarget) über die ganze Karte – kein Umschwenken
       auf andere Gegner. Mit Zielautomatik (Upgrade „Zielradar“) wählt er wieder selbst Ziele in Reichweite (minRange: nahe Ziele sind tabu). */
    function fireMortar(t, rate) {
      const s = t.stats, eff = t.eff, multi = s.multi || 1, minR = s.minRange || 0;
      const dmg = shotDamage(t), pierce = shotPierce(t), fx = t.x, fy = t.y - 30;
      if (s.autoAim) {
        const range = eff.range;
        const ts = pickTargets(t, t.x, t.y, range, 12, tmpA).filter(e => Math.hypot(e.x - t.x, e.y - t.y) >= minR);
        if (!ts.length) { t.cd = 0.1; return; }
        t.cd = Math.max(t.cd, -0.1) + 1 / rate;
        t.shots++; t.recoil = 1; t.lastFire = sim.t;
        const speed = s.projSpeed || 330;
        t.aim = Math.atan2(ts[0].y - fy, ts[0].x - t.x); t.face = ts[0].x < t.x ? -1 : 1;
        for (let i = 0; i < multi; i++) {
          const e = ts[i % ts.length], d = Math.hypot(e.x - fx, e.y - fy), at = predict(e, d / speed);
          const j = i >= ts.length ? 14 : 0;   // mehrere Granaten auf dasselbe Ziel fallen leicht versetzt
          const tx = at.x + (j ? (rng() - 0.5) * j * 2 : 0), ty = at.y + (j ? (rng() - 0.5) * j * 2 : 0);
          spawnProj(t, fx, fy, 0, s, { dmg, pierce: 1, splash: s.splash, max: pierce, lob: true, target: null, tx, ty, maxDist: range * 1.5, cluster: !!s.cluster, arc: Math.min(130, d * 0.5) });
        }
        emit({ k: 'shot', t, kind: s.proj });
        return;
      }
      if (!t.mTarget) setDefaultMortarTarget(t);
      // Nur feuern, solange ein Angriff läuft (Gegner auf dem Feld oder Welle im Gang) – Granaten auf leeren Himmel wären Verschwendung
      if (!sim.waves.length && !sim.enemies.some(e => e.alive)) { t.cd = 0.2; return; }
      t.cd = Math.max(t.cd, -0.1) + 1 / rate;
      t.shots++; t.recoil = 1; t.lastFire = sim.t;
      const T = t.mTarget, d = Math.hypot(T.x - fx, T.y - fy);
      t.aim = Math.atan2(T.y - fy, T.x - t.x); t.face = T.x < t.x ? -1 : 1;
      const speed = Math.max(s.projSpeed || 330, d / 1.9);   // Flugzeit höchstens ~2 s, auch über die ganze Karte
      const scatter = s.scatter == null ? 0 : s.scatter;
      for (let i = 0; i < multi; i++) {
        const a = rng() * TAU, r = Math.sqrt(rng()) * scatter + (i > 0 ? 10 : 0);
        spawnProj(t, fx, fy, 0, s, { dmg, pierce: 1, splash: s.splash, max: pierce, lob: true, target: null, tx: T.x + Math.cos(a) * r, ty: T.y + Math.sin(a) * r, speed, maxDist: 6000, cluster: !!s.cluster, arc: Math.min(190, 40 + d * 0.22) });
      }
      emit({ k: 'shot', t, kind: s.proj });
    }
    function fireBeam(t, ang, dmg, pierce, len) {
      const s = t.stats, L = len || t.eff.range + 40;
      const x1 = t.x, y1 = t.y - 22, x2 = x1 + Math.cos(ang) * L, y2 = y1 + Math.sin(ang) * L;
      query((x1 + x2) / 2, (y1 + y2) / 2, L / 2 + 20, tmpB);
      const list = tmpB.slice();
      const vx = x2 - x1, vy = y2 - y1, l2 = vx * vx + vy * vy;
      const hits = [];
      for (const o of list) {
        let k = ((o.x - x1) * vx + (o.y - y1) * vy) / l2; k = Math.max(0, Math.min(1, k));
        if (Math.hypot(o.x - (x1 + vx * k), o.y - (y1 + vy * k)) < 12 + o.r * 0.7) hits.push({ o, k });
      }
      hits.sort((a, b) => a.k - b.k);
      let n = 0;
      for (const h of hits) {
        if (n >= pierce) break;
        const hx = h.o.x, hy = h.o.y;
        if (hit(t, h.o, dmg, s, {})) { n++; emit({ k: 'hit', x: hx, y: hy, kind: 'beam' }); }
      }
      // Der Strahl bleibt zwischen zwei Treffern sichtbar (beamFx) – der Renderer zeichnet ihn durchgehend, nicht pro Schuss
      const brate = Math.max(0.5, currentRate(t));
      t.beamFx = { x1, y1, x2, y2, until: sim.t + 1 / brate + 0.05, kind: s.vsBoss >= 3 ? 'sun' : 'laser', len: L };
    }
    function firePulse(t, rate) {
      const s = t.stats, eff = t.eff;
      query(t.x, t.y, eff.range, tmpA);
      if (!tmpA.length) { t.cd = 0.05; return; }
      t.cd = Math.max(t.cd, -0.1) + 1 / rate;
      t.shots++; t.recoil = 1; t.lastFire = sim.t;
      const list = tmpA.slice().sort((a, b) => remain(a) - remain(b));
      const dmg = shotDamage(t), pierce = shotPierce(t);
      let n = 0;
      for (const e of list) {
        if (n >= pierce) break;
        if (e.boss) {
          if (s.bossSlow) applySlow(e, s.bossSlow * 2, 1.5);
          hit(t, e, dmg, s, { noCrit: true });
          n++; continue;
        }
        const wasAlive = e.alive;
        const ok = hit(t, e, dmg, s, { noCrit: true });
        n++;
        if (ok && wasAlive && e.alive && s.freeze) {
          e.frozenT = Math.max(e.frozenT, s.freeze.dur);
          sim.stats.frozen++;
          if (s.slow) { e.slowPct = Math.max(e.slowPct, s.slow.pct); e.slowT = Math.max(e.slowT, s.freeze.dur + s.slow.dur); }
          if (s.stripCamo && !e.def.camo) e.camo = false;
        }
      }
      emit({ k: 'pulse', t, r: eff.range });
    }

    function stepRockets(t, dt) {
      const r = t.stats.rockets;
      t.rocketCd -= dt;
      if (t.rocketCd > 0) return;
      const ts = pickTargets(t, t.x, t.y, t.eff.range * 1.1, r.n, tmpA);
      if (!ts.length) { t.rocketCd = 0.2; return; }
      t.rocketCd = r.every / Math.max(0.5, currentRate(t) / Math.max(0.01, t.stats.rate));
      const sr = Object.assign({}, t.stats, { dtype: 'expl', crit: null, burst: null, chain: null, burn: null });
      for (let i = 0; i < r.n; i++) {
        const e = ts[i % ts.length];
        spawnProj(t, t.x, t.y - 30, -Math.PI / 2 + (i - r.n / 2) * 0.25, sr, { dmg: r.dmg, pierce: 1, splash: r.splash, max: r.pierce || 10, homing: true, target: e, speed: 420, kind: 'rocket', vsBoss: r.vsBoss || 0, maxDist: 900 });
      }
      emit({ k: 'shot', t, kind: 'rocket' });
    }

    function pathSpots(t, n, range) {
      const pts = [];
      const R = (range || t.eff.range) * 0.95;
      for (const r of routes) for (let i = 0; i < r.n; i += 4) {
        if (Math.hypot(r.xs[i] - t.x, r.ys[i] - t.y) < R) pts.push({ x: r.xs[i], y: r.ys[i], prog: r.cum[i] / r.len });
      }
      return pts;
    }
    function findSentrySpot(t) {
      const range = t.eff.range;
      for (let k = 0; k < 40; k++) {
        const a = rng() * TAU, r = 34 + rng() * (range - 34);
        const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
        const dp = distToRoutes(routes, x, y);
        if (dp < PATH_HALF + 8 || dp > 95) continue;
        let ok = false;
        for (const isl of map.islands) if (islandDepth(isl, x, y) > 6) { ok = true; break; }
        if (!ok) continue;
        if (sim.towers.some(o => Math.hypot(o.x - x, o.y - y) < 30)) continue;
        if (sim.units.some(u => u.kind === 'sentry' && Math.hypot(u.x - x, u.y - y) < 24)) continue;
        return { x, y };
      }
      return null;
    }
    function stepSentryBuild(t, dt) {
      const sc = t.stats.sentry;
      t.sentryCd -= dt;
      if (t.sentryCd > 0) return;
      t.sentryCd = sc.every;
      const mine = sim.units.filter(u => u.owner === t && u.kind === 'sentry');
      if (mine.length >= sc.max) { const old = mine[0]; sim.units.splice(sim.units.indexOf(old), 1); emit({ k: 'poof', x: old.x, y: old.y }); }
      const spot = findSentrySpot(t);
      if (spot) { sim.units.push({ kind: 'sentry', owner: t, x: spot.x, y: spot.y, cd: 0.3, aim: 0, life: sc.life, max: sc.life }); emit({ k: 'build', x: spot.x, y: spot.y }); }
    }
    function stepSpikes(t, dt) {
      const sp = t.stats.spikes;
      t.spikeCd -= dt;
      if (t.spikeCd > 0) return;
      t.spikeCd = sp.every;
      const pts = pathSpots(t, 0);
      if (!pts.length) return;
      // möglichst weit hinten in der Reichweite (letzte Verteidigungslinie)
      pts.sort((a, b) => b.prog - a.prog);
      const p = pts[Math.floor(rng() * Math.min(6, pts.length))];
      const mine = sim.units.filter(u => u.owner === t && u.kind === 'spikes');
      if (mine.length >= 8) sim.units.splice(sim.units.indexOf(mine[0]), 1);
      sim.units.push({ kind: 'spikes', owner: t, x: p.x + (rng() - 0.5) * 14, y: p.y + (rng() - 0.5) * 14, pierce: sp.pierce, max: sp.pierce, dmg: sp.dmg, life: sp.life || 30, hits: new Set(), sk: sp.kind || 'spikes' });
      emit({ k: 'build', x: p.x, y: p.y });
    }
    function stepPatch(t, dt) {
      const pa = t.stats.patch;
      t.patchCd -= dt;
      if (t.patchCd > 0) return;
      const ts = pickTargets(t, t.x, t.y, t.eff.range, 1, tmpA);
      if (!ts.length) { t.patchCd = 0.3; return; }
      t.patchCd = pa.every;
      const e = ts[0];
      const ahead = predict(e, 0.6);
      sim.patches.push({ x: ahead.x, y: ahead.y, r: pa.r, t: pa.dur, max: pa.dur, slow: pa.slow || 0, dps: pa.dps || 0, kind: pa.kind, src: t, acc: new Map(), root: !!pa.root, dtype: pa.dtype || 'feuer', own: 'patch' });
      const mine = sim.patches.filter(p => p.src === t && p.own === 'patch');
      if (mine.length > 4) sim.patches.splice(sim.patches.indexOf(mine[0]), 1);
    }
    function stepBrew(t, dt) {
      const b = t.stats.brew;
      t.brewCd -= dt;
      if (t.brewCd > 0) return;
      t.brewCd = b.every || 6;
      const cands = sim.towers.filter(o => o !== t && o.stats.behavior !== 'support' && o.stats.behavior !== 'merchant' && Math.hypot(o.x - t.x, o.y - t.y) <= t.eff.range)
        .sort((a, c) => ((a.brew && a.brew.until) || 0) - ((c.brew && c.brew.until) || 0) || c.invested - a.invested);
      for (let i = 0; i < Math.min(b.n || 1, cands.length); i++) {
        const o = cands[i];
        o.brew = { until: sim.t + (b.dur || 8), rate: b.rate || 0, dmg: b.dmg || 0, pierce: b.pierce || 0, src: t };
        emit({ k: 'brew', from: t, to: o });
      }
    }
    function stepShrink(t, dt) {
      t.shrinkCd -= dt;
      if (t.shrinkCd > 0) return;
      query(t.x, t.y, t.eff.range, tmpA);
      let best = null;
      for (const e of tmpA) if (!e.boss && e.type !== 'rot' && seen(t, e) && (!best || EN.rbe(e.type) > EN.rbe(best.type))) best = e;
      if (!best) { t.shrinkCd = 0.3; return; }
      t.shrinkCd = t.stats.shrink.every;
      // eine Kapsel, die in mehrere zerfallen würde, schrumpft mit allem Inhalt
      const lost = EN.rbe(best.type, best.fort) - 1;
      sim.stats.kills += lost;
      setType(best, 'rot'); best.regen = false; best.top = 'rot';
      emit({ k: 'shrink', from: t, x: best.x, y: best.y });
    }
    function stepTornado(t, dt) {
      const tw = t.stats.tornado;
      t.tornadoCd -= dt;
      if (t.tornadoCd > 0) return;
      const ts = pickTargets(t, t.x, t.y, t.eff.range, 99, tmpA);
      if (!ts.length) { t.tornadoCd = 0.3; return; }
      t.tornadoCd = tw.every;
      let n = 0;
      for (const e of ts) {
        if (n >= tw.n) break;
        if (e.boss) { if (tw.boss) applySlow(e, 0.8, 2); continue; }
        e.d = Math.max(0, e.d - tw.dist);
        n++;
      }
      emit({ k: 'tornado', t, x: ts[0].x, y: ts[0].y });
    }
    function stepFlame(t, dt) {
      const f = t.stats.flame;
      t.flameCd -= dt;
      if (t.flameCd > 0) return;
      const ts = pickTargets(t, t.x, t.y, f.range, f.pierce || 4, tmpA);
      if (!ts.length) { t.flameCd = 0.1; return; }
      t.flameCd = 1 / (f.rate * (currentRate(t) / Math.max(0.01, t.eff.rate)));
      for (const e of ts.slice()) hit(t, e, f.dmg + t.eff.dmgAdd, Object.assign({}, t.stats, { burn: { dps: 1, dur: 1.5 } }), { dtype: 'feuer', noCrit: true });
      emit({ k: 'flame', t, x: ts[0].x, y: ts[0].y });
    }
    function stepSacks(t, dt) {
      if (!t.sackQueue) return;
      t.sackCd -= dt;
      if (t.sackCd > 0) return;
      t.sackCd = 2.2;
      t.sackQueue--;
      giveSack(t);
    }
    function giveSack(t) {
      const amt = Math.round(t.stats.sacks.amt * diff.income);
      sim.money += amt; sim.stats.earned += amt;
      emit({ k: 'sack', t, amt });
    }

    function stepUnits(dt) {
      for (let i = sim.units.length - 1; i >= 0; i--) {
        const u = sim.units[i], t = u.owner;
        if (!sim.towers.includes(t)) { sim.units.splice(i, 1); continue; }
        if (u.life !== Infinity) { u.life -= dt; if (u.life <= 0) { sim.units.splice(i, 1); emit({ k: 'poof', x: u.x, y: u.y }); continue; } }
        if (u.kind === 'spikes') {
          query(u.x, u.y, 14, tmpB);
          for (const e of tmpB) {
            if (u.hits.has(e) || u.pierce <= 0) continue;
            u.hits.add(e);
            const ok = hit(t, e, u.dmg, Object.assign({}, t.stats, { crit: null, burn: null, slow: null }), { dtype: 'spitz', noCrit: true, opts: hitOpts(t, t.stats, { ironPop: true }) });
            if (ok) u.pierce--;
          }
          if (u.pierce <= 0) { sim.units.splice(i, 1); emit({ k: 'poof', x: u.x, y: u.y }); }
          continue;
        }
        if (u.kind === 'phoenix') {
          const ph = t.stats.phoenix;
          if (!ph) { sim.units.splice(i, 1); continue; }
          u.ang += dt * 1.1;
          const R = 70;
          u.x = t.x + Math.cos(u.ang) * R; u.y = t.y - 40 + Math.sin(u.ang) * R * 0.55;
          u.cd -= dt;
          if (u.cd > 0) continue;
          const ts = pickTargets(t, u.x, u.y, ph.range || 200, 1, tmpA);
          if (!ts.length) { u.cd = 0.1; continue; }
          u.cd = 1 / (ph.rate * (currentRate(t) / Math.max(0.01, t.eff.rate)));
          const e = ts[0];
          const sp = Object.assign({}, t.stats, { dtype: 'feuer', burn: { dps: 1, dur: 2 }, chain: null, burst: null, crit: null, projSpeed: 700, proj: 'fireball' });
          spawnProj(t, u.x, u.y, Math.atan2(e.y - u.y, e.x - u.x), sp, { dmg: ph.dmg, pierce: ph.pierce || 4, target: e, homing: true, kind: 'fireball', maxDist: 500 });
          continue;
        }
        if (u.kind === 'sentry') {
          const sc = t.stats.sentry;
          if (!sc) { sim.units.splice(i, 1); continue; }
          u.cd -= dt;
          if (u.cd > 0) continue;
          const ts = pickTargets(t, u.x, u.y, sc.range, 1, tmpA);
          if (!ts.length) { u.cd = 0.1; continue; }
          u.cd = 1 / sc.rate;
          const e = ts[0];
          u.aim = Math.atan2(e.y - u.y, e.x - u.x);
          const ss = Object.assign({}, t.stats, { dtype: sc.dtype || 'spitz', burn: null, chain: null, burst: null, crit: null, slow: null, stripRegen: false, splash: sc.splash || 0, projSpeed: sc.splash ? 480 : 760 });
          if (sc.splash) spawnProj(t, u.x, u.y - 8, 0, ss, { dmg: sc.dmg, pierce: 1, splash: sc.splash, max: sc.pierce || 10, lob: true, target: e, tx: e.x, ty: e.y, kind: 'shell', maxDist: sc.range + 60 });
          else spawnProj(t, u.x, u.y - 8, u.aim, ss, { dmg: sc.dmg, pierce: sc.pierce || 1, kind: 'rivet', maxDist: sc.range * 1.3 });
          emit({ k: 'shot', t, kind: 'sentry', x: u.x, y: u.y, unit: true });
        }
      }
    }

    /* ---------- Fähigkeiten ---------- */
    function abilityReady(t) { return !!(t.stats.ability && t.abilityCd <= 0 && !sim.over); }
    function useAbility(t) {
      if (!abilityReady(t)) return false;
      const ab = t.stats.ability, s = t.stats;
      t.abilityCd = ab.cd;
      sim.stats.abilities++;
      switch (ab.id) {
        case 'frenzy': t.buffs.frenzy = ab.dur; t.buffs.frenzyMul = ab.mult || 3; break;
        case 'overdrive':
          for (const o of sim.towers) if (Math.hypot(o.x - t.x, o.y - t.y) <= t.eff.range) { o.buffs.overdrive = ab.dur; o.buffs.overMul = ab.mult || 2; o.buffs.overSrc = t; }
          break;
        case 'freezeAll':
          for (const e of sim.enemies) {
            if (!e.alive) continue;
            if (e.boss) applySlow(e, 1, ab.dur);
            else { e.frozenT = Math.max(e.frozenT, ab.dur); sim.stats.frozen++; }
          }
          break;
        case 'rain': {
          const alive = sim.enemies.filter(e => e.alive);
          for (let i = 0; i < ab.n; i++) {
            const e = alive.length ? alive[Math.floor(rng() * alive.length)] : null;
            const p = e ? { x: e.x, y: e.y } : pathSpots(t, 1)[0];
            if (!p) continue;
            sim.strikes.push({ at: 0.2 + i * (1.6 / ab.n), x: p.x + (rng() - 0.5) * 30, y: p.y + (rng() - 0.5) * 30, r: ab.r || 24, dmg: ab.dmg, max: ab.pierce || 4, src: t, dtype: s.dtype, kind: ab.kind || 'spear' });
          }
          break;
        }
        case 'storm': {
          const list = sim.enemies.filter(e => e.alive).sort((a, b) => strength(b) - strength(a)).slice(0, ab.n);
          list.forEach((e, i) => sim.strikes.push({ at: 0.1 + i * 0.05, target: e, x: e.x, y: e.y, r: 0, dmg: ab.dmg, max: 1, src: t, dtype: 'energie', kind: ab.kind || 'bolt' }));
          break;
        }
        case 'slowAll':
          for (const e of sim.enemies) if (e.alive) applySlow(e, ab.pct || 0.6, ab.dur);
          break;
        case 'freezeArea':
          for (const e of sim.enemies) {
            if (!e.alive || Math.hypot(e.x - t.x, e.y - t.y) > (ab.r || 180)) continue;
            if (e.boss) applySlow(e, 1, ab.dur); else { e.frozenT = Math.max(e.frozenT, ab.dur); sim.stats.frozen++; }
          }
          break;
        case 'timestop':
          for (const e of sim.enemies) {
            if (!e.alive) continue;
            if (e.boss) applySlow(e, 1.8, ab.dur); else { e.frozenT = Math.max(e.frozenT, ab.dur); sim.stats.frozen++; }
          }
          for (const o of sim.towers) { o.buffs.overdrive = Math.max(o.buffs.overdrive, ab.dur); o.buffs.overMul = ab.mult || 1.5; o.buffs.overSrc = t; }
          break;
        case 'rebirth': {
          const list = sim.enemies.filter(e => e.alive);
          for (const e of list) if (e.alive) hit(t, e, ab.dmg, Object.assign({}, s, { burst: null, chain: null, crit: null }), { dtype: 'feuer', noCrit: true });
          sim.lives = Math.min(sim.maxLives, sim.lives + (ab.lives || 0));
          break;
        }
        case 'gold': {
          const amt = Math.round(ab.amt * diff.income);
          sim.money += amt; sim.stats.earned += amt; emit({ k: 'sack', t, amt });
          break;
        }
      }
      emit({ k: 'ability', t, id: ab.id });
      return true;
    }

    function stepStrikes(dt) {
      for (let i = sim.strikes.length - 1; i >= 0; i--) {
        const s = sim.strikes[i];
        s.at -= dt;
        if (s.at > 0) continue;
        sim.strikes.splice(i, 1);
        if (!sim.towers.includes(s.src)) continue;
        const st = Object.assign({}, s.src.stats, { burst: null, chain: null, crit: null });
        if (s.target) {
          if (s.target.alive) { hit(s.src, s.target, s.dmg, st, { dtype: s.dtype, noCrit: true }); s.x = s.target.x; s.y = s.target.y; }
          emit({ k: 'strike', x: s.x, y: s.y, kind: s.kind });
          continue;
        }
        explodeAt(s.src, s.x, s.y, s.r, s.dmg, st, { dtype: s.dtype, max: s.max });
        emit({ k: 'boom', x: s.x, y: s.y, r: s.r, kind: s.kind });
      }
    }

    /* ---------- Wellen ---------- */
    function nextWaveGroups() { return EN.waveGroups(sim.wave + 1); }
    function canStartWave() {
      if (sim.over) return false;
      if (sim.mode === 'campaign' && sim.wave >= sim.maxWave) return false;
      return true;
    }
    function startWave() {
      if (!canStartWave()) return false;
      sim.wave++;
      const w = sim.wave;
      // Schnellste Gegner zuerst: So überholt keine Gruppe die vor ihr laufende, die Kolonne bleibt geordnet.
      const groups = EN.waveGroups(w).map((g, i) => ({ g, i })).sort((a, b) => (ENEMIES[b.g.type].speed - ENEMIES[a.g.type].speed) || (a.i - b.i)).map(o => o.g);
      const ref = { w, left: 0, spawns: [], clock: 0 };
      let gi = 0, cursor = 0;
      for (const g of groups) {
        // Gruppen laufen nacheinander (geordnete Kolonne), nicht gleichzeitig
        for (let i = 0; i < g.n; i++) ref.spawns.push({ at: cursor + i * g.gap, type: g.type, route: (gi + i) % routes.length, camo: g.camo, regen: g.regen, fort: g.fort });
        cursor += Math.max(0, g.n - 1) * g.gap + 0.7;
        gi++;
        const keys = [g.type].concat(g.camo ? ['mod:c'] : [], g.regen ? ['mod:r'] : [], g.fort ? ['mod:f'] : []);
        for (const k of keys) if (!sim.introduced[k]) { sim.introduced[k] = true; emit({ k: 'intro', type: k, w }); }
      }
      for (const t of sim.towers) {
        if (t.stats.sentry) t.sentryCd = Math.min(t.sentryCd, 0.6);
        if (t.stats.sacks) { t.sackQueue += t.stats.sacks.n; t.sackCd = 1.5; }
      }
      sim.waves.push(ref);
      emit({ k: 'waveStart', w });
      return true;
    }
    const front = new Float64Array(8), blockedRoute = new Uint8Array(8);
    function stepWaves(dt) {
      // Vorderste freie Stelle am Streckenanfang: Ein neuer Gegner erscheint erst, wenn der letzte weit genug weg ist.
      if (sim.waves.length) {
        for (let r = 0; r < routes.length; r++) front[r] = Infinity;
        for (const e of sim.enemies) if (e.alive) { const f = e.d - e.r; if (f < front[e.ri]) front[e.ri] = f; }
      }
      for (let i = sim.waves.length - 1; i >= 0; i--) {
        const ref = sim.waves[i];
        ref.clock += dt;
        blockedRoute.fill(0);
        for (let k = 0; k < ref.spawns.length && ref.spawns[k].at <= ref.clock;) {
          const sp = ref.spawns[k], r = ENEMIES[sp.type].r;
          if (blockedRoute[sp.route] || front[sp.route] < r + 4) { blockedRoute[sp.route] = 1; k++; continue; }
          ref.spawns.splice(k, 1);
          spawnEnemy(sp.type, sp.route, { wave: ref.w, waveRef: ref, camo: sp.camo, regen: sp.regen, fort: sp.fort });
          front[sp.route] = -r;
        }
        if (!ref.spawns.length && ref.left <= 0) {
          sim.waves.splice(i, 1);
          completeWave(ref.w);
        }
      }
    }
    function completeWave(w) {
      if (sim.over) return;
      const bonus = Math.round(EN.waveBonus(w) * diff.income);
      let income = 0;
      for (const t of sim.towers) {
        if (t.stats.income) income += t.stats.income;
        while (t.sackQueue > 0) { t.sackQueue--; giveSack(t); }
      }
      let interest = 0;
      for (const t of sim.towers) if (t.stats.interest) interest += Math.min(t.stats.interest.cap, Math.floor(sim.money * t.stats.interest.pct));
      sim.money += bonus + income + interest; sim.stats.earned += bonus + income + interest;
      addXp(20 + 2 * w);
      emit({ k: 'waveEnd', w, bonus, income: income + interest });
      if (sim.mode === 'campaign' && sim.wave >= sim.maxWave && !sim.waves.length && !sim.enemies.some(e => e.alive)) {
        sim.over = true; sim.victory = true;
        emit({ k: 'victory' });
      }
    }

    /* ---------- Gegner-Schritt ---------- */
    function currentSpeed(e) {
      let mv = e.speedBase;
      if (e.frozenT > 0 || e.stunT > 0) return 0;
      if (e.slowT > 0) mv *= 1 - Math.min(0.85, e.slowPct);
      if (e.invuln > 0) mv *= 0.3;
      return mv;
    }
    function stepEnemies(dt) {
      for (let i = sim.enemies.length - 1; i >= 0; i--) {
        const e = sim.enemies[i];
        if (!e.alive) { sim.enemies[i] = sim.enemies[sim.enemies.length - 1]; sim.enemies.pop(); continue; }
        e.age += dt;
        if (e.hitFlash > 0) e.hitFlash -= dt;
        if (e.immuneT > 0) e.immuneT -= dt;
        e.lastHit += dt;
        if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowPct = 0; }
        if (e.brittleT > 0) e.brittleT -= dt;
        if (e.invuln > 0) e.invuln -= dt;
        if (e.burnT > 0) {
          e.burnT -= dt;
          e.burnAcc += e.burnDps * dt;
          if (e.burnAcc >= 1) {
            const n = Math.floor(e.burnAcc); e.burnAcc -= n;
            const src = e.burnSrc && sim.towers.includes(e.burnSrc) ? e.burnSrc : null;
            damage(e, n, 'feuer', { src, vsBoss: 0 });
            if (!e.alive) continue;
          }
        }
        // Nachwachsen
        if (e.regen && e.type !== e.top) {
          e.regenT += dt;
          if (e.regenT > 3 && e.lastHit > 3) {
            const parent = EN.regrowParent(e.top, e.type);
            e.regenT = 0;
            if (parent) {
              if (e.waveRef) { /* gleiche Kapsel, keine neue Zählung */ }
              setType(e, parent);
              emit({ k: 'regrow', x: e.x, y: e.y });
            }
          }
        }
        // Feuer-/Eisfelder
        for (const p of sim.patches) {
          const dx = e.x - p.x, dy = e.y - p.y;
          if (dx * dx + dy * dy < p.r * p.r) {
            if (p.slow) applySlow(e, p.slow, 0.3);
            if (p.root && !e.boss) e.stunT = Math.max(e.stunT, 0.2);
            if (p.dps > 0) {
              const acc = (p.acc.get(e) || 0) + p.dps * dt;
              if (acc >= 1) { p.acc.set(e, acc - 1); hit(p.src, e, 1, p.src.stats, { dtype: p.dtype || 'feuer', noFx: true, noCrit: true }); }
              else p.acc.set(e, acc);
            }
          }
        }
        if (!e.alive) continue;
        if (e.def.phases) bossPhases(e);
        if (e.frozenT > 0) e.frozenT -= dt;
        if (e.stunT > 0) e.stunT -= dt;
        e.d += currentSpeed(e) * dt;
        routeAt(e.route, e.d, P);
        const nx = -Math.sin(P.a), ny = Math.cos(P.a);
        e.x = P.x + nx * e.lateral; e.y = P.y + ny * e.lateral; e.a = P.a;
        if (e.d >= e.route.len) {
          e.alive = false;
          let leak = e.hp;
          for (const c of e.def.children) leak += EN.rbe(c, e.fort);
          leak = Math.max(1, Math.ceil(leak));
          if (e.def.final) leak = 99999;
          sim.lives = Math.max(0, sim.lives - leak);
          sim.stats.leaked += leak;
          if (e.waveRef) e.waveRef.left--;
          emit({ k: 'leak', type: e.type, leak, x: e.x, y: e.y });
          if (sim.lives <= 0 && !sim.over) { sim.over = true; sim.victory = false; emit({ k: 'defeat' }); }
        }
      }
    }
    function bossPhases(e) {
      const b = e.def;
      if (e.phase < b.phases.length && e.hp / e.maxHp < b.phases[e.phase]) {
        e.phase++;
        e.invuln = 2;
        let k = 0;
        for (const type of b.escort) spawnEnemy(type, e.ri, { d: Math.max(0, e.d - 40 - k++ * 30), wave: e.wave, waveRef: e.waveRef, fort: true, child: true });
        for (let i = 0; i < (b.escortStein || 0); i++) spawnEnemy('stein', e.ri, { d: Math.max(0, e.d - 30 - i * 10), wave: e.wave, waveRef: e.waveRef, fort: true, regen: true, child: true });
        emit({ k: 'phase', x: e.x, y: e.y, e });
      }
    }

    function stepPatches(dt) {
      for (let i = sim.patches.length - 1; i >= 0; i--) {
        const p = sim.patches[i];
        p.t -= dt;
        if (p.t <= 0 || !sim.towers.includes(p.src)) sim.patches.splice(i, 1);
      }
    }

    /* ---------- Hauptschritt ---------- */
    function step(dt) {
      if (sim.over) return;
      sim.t += dt;
      stepWaves(dt);
      rebuildGrid();
      stepEnemies(dt);
      if (sim.over) return;
      rebuildGrid();
      for (const t of sim.towers) fire(t, dt);
      stepUnits(dt);
      stepStrikes(dt);
      stepProjs(dt);
      stepPatches(dt);
      // Automatischer Wellenstart – nie für die erste Welle
      if (sim.autoWave && !sim.over && sim.wave >= 1) {
        if (idle()) { sim.autoTimer += dt; if (sim.autoTimer > 1.2) { sim.autoTimer = 0; startWave(); } }
        else sim.autoTimer = 0;
      }
    }

    function idle() { return !sim.waves.length && !sim.enemies.some(e => e.alive) && !sim.strikes.length; }
    function continueEndless() { sim.mode = 'endless'; sim.over = false; sim.victory = false; sim.endlessFromCampaign = true; }

    /* ---------- Speichern (nur zwischen Wellen) ---------- */
    function serialize() {
      if (!idle()) return null;
      return {
        v: 3, mapId: map.id, difficulty: diff.id, mode: sim.mode, chal, wave: sim.wave, money: sim.money, lives: sim.lives,
        rng: rng.get(), t: sim.t, stats: sim.stats, introduced: sim.introduced, endlessFromCampaign: !!sim.endlessFromCampaign,
        hero: sim.hero ? { id: sim.hero.id, xp: Math.round(sim.hero.xp), level: sim.hero.level } : null,
        towers: sim.towers.map(t => ({ type: t.type, x: t.x, y: t.y, paths: t.paths, target: t.target, invested: t.invested, kills: t.kills, dmg: Math.round(t.dmg), abilityCd: Math.max(0, t.abilityCd), aimAng: t.aimAng, mTarget: t.mTarget ? { x: Math.round(t.mTarget.x), y: Math.round(t.mTarget.y) } : null }))
      };
    }

    const api = {
      sim, step, place, canPlace, costAt, upgrade, upgradeInfo, sell, sellValue, setTargeting,
      startWave, canStartWave, nextWaveGroups, useAbility, abilityReady, continueEndless, idle, serialize,
      routeAt: (r, d) => routeAt(r, d, { x: 0, y: 0, a: 0 }), refresh, discountAt, setAim, setMortarTarget, level5Holder, auraSourcesAt, effectsOn, addXp,
      drainEvents() { const ev = sim.events; sim.events = []; return ev; }
    };
    if (opts.restore) {
      const s = opts.restore;
      sim.wave = s.wave; sim.money = s.money; sim.lives = s.lives; rng.set(s.rng); sim.t = s.t || 0; sim.mode = s.mode;
      sim.endlessFromCampaign = !!s.endlessFromCampaign;
      Object.assign(sim.stats, s.stats || {}); sim.introduced = s.introduced || {};
      for (const td of s.towers) {
        if (!TOWERS[td.type]) continue;
        const t = newTower(td.type, td.x, td.y);
        t.paths = { a: td.paths.a | 0, b: td.paths.b | 0, c: td.paths.c | 0 };
        t.invested = td.invested; t.target = td.target || 'first'; t.kills = td.kills || 0; t.dmg = td.dmg || 0; t.abilityCd = td.abilityCd || 0;
        if (typeof td.aimAng === 'number') { t.aimAng = td.aimAng; t.aim = td.aimAng; t.face = Math.cos(td.aimAng) < 0 ? -1 : 1; }
        if (td.mTarget && typeof td.mTarget.x === 'number' && typeof td.mTarget.y === 'number') t.mTarget = { x: td.mTarget.x, y: td.mTarget.y };
        sim.towers.push(t);
      }
      if (s.hero && sim.hero) {
        sim.hero.xp = s.hero.xp || 0; sim.hero.level = Math.max(1, Math.min(TW.HERO_XP.length, s.hero.level | 0 || 1));
        sim.hero.tower = sim.towers.find(t => t.type === sim.hero.id) || null;
        if (sim.hero.tower) sim.hero.tower.paths.a = sim.hero.level - 1;
      }
      refresh();
    }
    return api;
  }

  const api = { create, foldStats, towerMetrics, towerValue, pathState, priceRound, buildRoute, routeAt, islandDepth, islandWobble, distToRoutes, makeRng, FOOT, W, H, PATH_HALF, AURA_KEYS, hasAura };
  root.SkySim = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
