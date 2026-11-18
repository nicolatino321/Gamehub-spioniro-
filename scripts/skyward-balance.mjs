// Skyward Defense – automatisierte Balancing-Simulation (Node, ohne Browser).
// Spielt Karten × Schwierigkeit mit mehreren KI-Strategien durch und berichtet
// Sieg/Welle/Leben, Schadensanteile je Turm und Kosten-Effizienz.
// Aufruf: node scripts/skyward-balance.mjs [--maps meadow,peaks] [--diff normal,hard] [--strat mix,military] [--seeds 2] [--verbose] [--json out.json]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
for (const f of ['towers.js', 'enemies.js', 'maps.js', 'sim.js']) require(fileURLToPath(new URL('../games/skyward-defense/js/' + f, import.meta.url)));
const { SkySim, SkyTowers, SkyMaps } = globalThis;

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const MAPS = opt('maps', SkyMaps.MAPS.map(m => m.id).join(',')).split(',');
const DIFFS = opt('diff', 'easy,normal,hard').split(',');
const SEEDS = +opt('seeds', 1);
const DT = 1 / 30;

/* Strategien: Turm-Mix mit [Typ, Hauptpfad, Nebenpfad]. */
const STRATS = {
  mix:      { name: 'Ausgewogen', mix: [['speer', 'a', 'c'], ['ninja', 'a', 'c'], ['kanone', 'b', 'c'], ['bogen', 'c', 'b'], ['alchemist', 'a', 'b'], ['sniper', 'a', 'b'], ['frost', 'a', 'b'], ['minigun', 'b', 'c'], ['zelt', 'a', 'b'], ['magier', 'a', 'c']] },
  military: { name: 'Militär', mix: [['speer', 'c', 'a'], ['sniper', 'b', 'a'], ['kanone', 'a', 'c'], ['sniper', 'a', 'b'], ['minigun', 'c', 'b'], ['kanone', 'b', 'c'], ['zelt', 'b', 'a'], ['minigun', 'a', 'c']] },
  magic:    { name: 'Magie', mix: [['speer', 'a', 'c'], ['magier', 'c', 'a'], ['sturm', 'a', 'c'], ['alchemist', 'a', 'b'], ['magier', 'b', 'c'], ['sturm', 'c', 'a'], ['alchemist', 'b', 'c']] },
  basis:    { name: 'Nur Basis', mix: [['speer', 'b', 'c'], ['bogen', 'a', 'c'], ['ninja', 'a', 'c'], ['speer', 'a', 'c'], ['bogen', 'c', 'b'], ['ninja', 'b', 'a']] },
  economy:  { name: 'Wirtschaft', mix: [['speer', 'a', 'c'], ['handel', 'a', 'b'], ['ninja', 'a', 'c'], ['kanone', 'b', 'c'], ['handel', 'b', 'a'], ['sniper', 'a', 'b'], ['minigun', 'a', 'c'], ['zelt', 'a', 'c']] },
  support:  { name: 'Unterstützung', mix: [['speer', 'c', 'a'], ['frost', 'b', 'c'], ['ingenieur', 'a', 'c'], ['bogen', 'c', 'a'], ['ingenieur', 'b', 'c'], ['alchemist', 'b', 'a'], ['zelt', 'c', 'b'], ['kanone', 'a', 'c']] }
};
STRATS.neu = { name: 'Neue Einheiten', mix: [['bumerang', 'a', 'c'], ['druide', 'a', 'b'], ['moerser', 'a', 'b'], ['kleber', 'a', 'b'], ['minigun', 'c', 'a'], ['bumerang', 'c', 'b'], ['moerser', 'c', 'a'], ['druide', 'b', 'a'], ['kleber', 'b', 'c']] };
const STRAT_IDS = opt('strat', Object.keys(STRATS).join(',')).split(',');
const HERO = opt('hero', 'alt');   // alt = abwechselnd Pyra/Tonk je Durchlauf, none = ohne Held, pyra | tonk

const candCache = new Map();
function candidates(api) {
  const id = api.sim.map.id;
  if (candCache.has(id)) return candCache.get(id);
  const out = [];
  for (let y = 24; y < SkyMaps.H - 20; y += 14) for (let x = 24; x < SkyMaps.W - 20; x += 14) if (api.canPlace(null, x, y).ok) out.push({ x, y });
  candCache.set(id, out);
  return out;
}
function routeCoverage(api) {
  return api.sim.routes.map(r => {
    let n = 0;
    for (let i = 0; i < r.n; i += 4) for (const t of api.sim.towers) { if (!t.stats.dmg) continue; const dx = r.xs[i] - t.x, dy = r.ys[i] - t.y; if (dx * dx + dy * dy < t.eff.range * t.eff.range) { n++; break; } }
    return n;
  });
}
function bestSpot(api, type) {
  const def = SkyTowers.TOWERS[type];
  const support = def.base.behavior === 'support' || def.base.behavior === 'merchant';
  const covR = routeCoverage(api);
  let best = null, bs = -1;
  const range = Math.min(def.base.range, 260) * 0.92;
  for (const c of candidates(api)) {
    if (!api.canPlace(type, c.x, c.y).ok) continue;
    let sc = 0;
    if (support) {
      for (const t of api.sim.towers) if (Math.hypot(t.x - c.x, t.y - c.y) < def.base.range * 0.9) sc += t.invested;
      if (def.base.behavior === 'merchant') sc = 1 + Math.random();
    } else {
      api.sim.routes.forEach((r, ri) => {
        let n = 0;
        for (let i = 0; i < r.n; i += 2) { const dx = r.xs[i] - c.x, dy = r.ys[i] - c.y; if (dx * dx + dy * dy < range * range) n += 1 + 0.6 * (r.cum[i] / r.len); }
        sc += n / (1 + covR[ri] / 40);
      });
    }
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}

function runOne(mapId, diff, stratId, seed, opts = {}) {
  const strat = STRATS[stratId];
  const heroId = HERO === 'none' ? null : HERO === 'pyra' ? 'hero_pyra' : HERO === 'tonk' ? 'hero_tonk' : (seed + stratId.length) % 2 ? 'hero_tonk' : 'hero_pyra';
  const api = SkySim.create({ mapId, difficulty: diff, seed, quiet: false, mode: opts.endless ? 'endless' : 'campaign', hero: heroId });
  const sim = api.sim;
  const leaks = {};
  const plan = new Map();
  let mixIdx = 0, think = 0;
  const maxWave = opts.endless ? 999 : sim.maxWave;

  function nextAction() {
    const want = Math.min(18, 2 + Math.floor(sim.wave * 0.28));
    // Tarnsicht ab Welle 21 sicherstellen
    const camoN = sim.towers.filter(t => t.eff.camo || t.stats.auraCamo).length;
    if (sim.wave >= 21 && camoN < 1 + Math.floor((sim.wave - 21) / 12)) {
      for (const t of sim.towers) {
        if (t.eff.camo) continue;
        for (const p of plan.get(t)) {
          const info = api.upgradeInfo(t, p);
          if (info.state === 'ok' || info.state === 'money') {
            const after = SkySim.foldStats(t.type, { ...t.paths, [p]: t.paths[p] + 1 });
            if (after.camo || after.auraCamo) return info.state === 'ok' ? () => api.upgrade(t, p) : null;
          }
        }
      }
    }
    const mainCap = Math.min(5, 2 + Math.floor(sim.wave / 9)), secondCap = Math.min(2, Math.floor(sim.wave / 6));
    let bestUp = null;
    for (const t of sim.towers) {
      const [m, s2] = plan.get(t);
      const cand = [];
      if (t.paths[m] < mainCap) cand.push(m);
      if (t.paths[s2] < secondCap && t.paths[m] >= 2) cand.push(s2);
      for (const p of cand) {
        const info = api.upgradeInfo(t, p);
        if (info.state === 'ok' || info.state === 'money') if (!bestUp || info.cost < bestUp.cost) bestUp = { t, p, cost: info.cost };
      }
    }
    if (sim.hero && !sim.hero.tower && sim.towers.length >= 2) {
      const hc = api.costAt(sim.hero.id);
      if (sim.money >= hc) return () => { const spot = bestSpot(api, sim.hero.id); const t = spot && api.place(sim.hero.id, spot.x, spot.y); if (t) plan.set(t, ['a', 'b']); return !!t; };
      if (sim.money < hc * 0.9) { /* sparen, bis der Held bezahlbar ist */ }
    }
    const [type] = strat.mix[mixIdx % strat.mix.length];
    const cost = api.costAt(type);
    const towersN = sim.towers.length;
    const place = () => {
      const spot = bestSpot(api, type);
      if (!spot) { mixIdx++; return false; }
      const [, m, s2] = strat.mix[mixIdx % strat.mix.length];
      const t = api.place(type, spot.x, spot.y);
      if (t) { plan.set(t, [m, s2]); mixIdx++; }
      return !!t;
    };
    if (towersN < 2 || (towersN < want && (!bestUp || bestUp.cost > cost * 0.8))) return sim.money >= cost ? place : null;
    if (bestUp && sim.money >= bestUp.cost) return () => api.upgrade(bestUp.t, bestUp.p);
    // Upgrade noch zu teuer: lieber einen weiteren Turm bauen, solange das Ziel nicht erreicht ist
    if (towersN < want && sim.money >= cost) return place;
    return null;
  }

  let guard = 0;
  while (!sim.over && guard++ < 600000) {
    think -= DT;
    if (think <= 0) {
      think = 0.4;
      for (let k = 0; k < 6; k++) { const a = nextAction(); if (!a || a() === false) break; }
      const bossNear = sim.enemies.some(e => e.alive && e.boss);
      for (const t of sim.towers) if (['sniper', 'minigun', 'kanone'].includes(t.type)) t.target = bossNear ? 'strong' : 'first';
      for (const t of sim.towers) if (api.abilityReady(t)) {
        const near = sim.enemies.some(e => e.alive && (e.boss || Math.hypot(e.x - t.x, e.y - t.y) < t.eff.range * 1.2));
        if (near && sim.enemies.filter(e => e.alive).length > 8 || sim.enemies.some(e => e.alive && e.boss)) api.useAbility(t);
      }
    }
    if (api.idle()) {
      if (opts.verbose && sim.wave) console.log(`  W${sim.wave} Geld ${sim.money} Leben ${sim.lives} Türme ${sim.towers.map(t => t.type.slice(0, 3) + t.paths.a + t.paths.b + t.paths.c).join(' ')} verdient ${sim.stats.earned}`);
      if (sim.wave >= maxWave) break;
      api.startWave();
    }
    api.step(DT);
    for (const ev of api.drainEvents()) if (ev.k === 'leak') leaks[ev.type + '@' + sim.wave] = (leaks[ev.type + '@' + sim.wave] || 0) + ev.leak;
    if (opts.endless && sim.wave > 140) break;
  }
  const dmgBy = {}, eff = {};
  let total = 0;
  for (const t of sim.towers) {
    dmgBy[t.type] = (dmgBy[t.type] || 0) + t.dmg; total += t.dmg;
    eff[t.type] = eff[t.type] || { dmg: 0, value: 0 }; eff[t.type].dmg += t.dmg; eff[t.type].value += t.invested;
  }
  return {
    map: mapId, diff, strat: stratId, seed, win: sim.victory, wave: sim.wave, lives: sim.lives, maxLives: sim.maxLives,
    towers: sim.towers.length, spent: sim.stats.spent, earned: sim.stats.earned, leaked: sim.stats.leaked,
    share: Object.fromEntries(Object.entries(dmgBy).map(([k, v]) => [k, total ? v / total : 0])),
    dmgPerCoin: Object.fromEntries(Object.entries(eff).map(([k, v]) => [k, v.value ? v.dmg / v.value : 0])),
    time: sim.t, leaks
  };
}

if (args.includes('--verbose')) { const r = runOne(MAPS[0], DIFFS[0], STRAT_IDS[0], 1000, { verbose: true }); console.log(r.win ? 'SIEG' : 'NIEDERLAGE', 'Welle', r.wave, 'Leben', r.lives, r.leaks); process.exit(0); }
const t0 = Date.now();
const results = [];
for (const mapId of MAPS) for (const diff of DIFFS) for (const st of STRAT_IDS) for (let s = 0; s < SEEDS; s++) {
  const r = runOne(mapId, diff, st, 1000 + s);
  results.push(r);
  const share = Object.entries(r.share).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}:${(v * 100) | 0}%`).join(' ');
  console.log(`${mapId.padEnd(9)} ${diff.padEnd(8)} ${st.padEnd(9)} ${r.win ? 'SIEG    ' : 'NIEDERL.'} W${String(r.wave).padStart(2)} Leben ${String(r.lives).padStart(3)}/${r.maxLives} Türme ${String(r.towers).padStart(2)} verdient ${String(r.earned).padStart(6)}  ${share}`);
  if (args.includes('--leaks')) console.log('   Leaks:', Object.entries(r.leaks).map(([k, v]) => k + '=' + v).join(' '));
}
const byDiff = {};
for (const r of results) { const k = r.diff; byDiff[k] = byDiff[k] || { n: 0, w: 0, wave: 0 }; byDiff[k].n++; byDiff[k].w += r.win ? 1 : 0; byDiff[k].wave += r.wave; }
console.log('\nSiegquote je Schwierigkeit:');
for (const [k, v] of Object.entries(byDiff)) console.log(`  ${k.padEnd(8)} ${v.w}/${v.n} (${Math.round(v.w / v.n * 100)} %), Ø Welle ${(v.wave / v.n).toFixed(1)}`);
const byStrat = {};
for (const r of results) { const k = r.strat; byStrat[k] = byStrat[k] || { n: 0, w: 0, wave: 0 }; byStrat[k].n++; byStrat[k].w += r.win ? 1 : 0; byStrat[k].wave += r.wave; }
console.log('Siegquote je Strategie:');
for (const [k, v] of Object.entries(byStrat)) console.log(`  ${k.padEnd(9)} ${v.w}/${v.n}, Ø Welle ${(v.wave / v.n).toFixed(1)}`);
const eff = {};
for (const r of results) for (const [k, v] of Object.entries(r.dmgPerCoin)) { eff[k] = eff[k] || []; eff[k].push(v); }
console.log('Ø abgetragene Schichten je investierter Münze:');
for (const [k, v] of Object.entries(eff).sort((a, b) => b[1].reduce((x, y) => x + y) / b[1].length - a[1].reduce((x, y) => x + y) / a[1].length)) console.log(`  ${k.padEnd(9)} ${(v.reduce((x, y) => x + y) / v.length).toFixed(2)}`);
console.log(`Dauer ${((Date.now() - t0) / 1000).toFixed(1)} s`);
const out = opt('json', null);
if (out) writeFileSync(out, JSON.stringify(results, null, 1));
