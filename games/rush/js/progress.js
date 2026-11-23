/**
 * progress.js – Langzeitmotivation: Tagesmissionen, Erfolge, Agentenrang, Sparschwein (Münzen),
 * Freischaltungen (Figuren, Outfits, Spuren), persönliche Rekorde und Statistik.
 *
 * Alles ist rein kosmetisch: Münzen kaufen nur Aussehen, nie Vorteile in der Bestenliste.
 * Gespeichert lokal (localStorage) und – angemeldet – zusätzlich am Konto (rush_progress_save).
 * Zusammenführen ohne Datenverlust: Zähler nehmen das Maximum, Sammlungen die Vereinigung,
 * Münzen = verdient − ausgegeben (beide nur wachsend).
 */
import { namespaced, pick, shuffle } from '../../minigolf/js/core/rng.js';
import { fnv1a } from '../../minigolf/js/core/rng.js';
import { CHARS, TRAILS, charById, trailById } from './render/chars.js';
import { MODES, berlinDay } from './core/const.js';

const KEY = 'rushProfile';
const fmt = n => Math.round(Number(n) || 0).toLocaleString('de-DE');

export const RANKS = ['Rekrut', 'Kurier', 'Späher', 'Agent', 'Spezialagent', 'Undercover-Agent', 'Doppelagent', 'Chefagent', 'Meisterspion', 'Legende'];
export function rankOf(xp) {
  // Stufe n braucht 150·n·(n+1)/2 XP
  let lvl = 0;
  while (lvl < 60 && xp >= 150 * (lvl + 1) * (lvl + 2) / 2) lvl++;
  const cur = 150 * lvl * (lvl + 1) / 2, next = 150 * (lvl + 1) * (lvl + 2) / 2;
  return { lvl: lvl + 1, name: RANKS[Math.min(RANKS.length - 1, Math.floor(lvl / 3))], into: xp - cur, need: next - cur };
}

/* ── Missionen ─────────────────────────────────────────────────────────────────── */
// scope: day = Summe über den Tag, run = in einem einzigen Lauf
const MISSIONS = [
  { id: 'coins_day', scope: 'day', stat: 'coins', goals: [150, 300, 500], text: n => `Sammle ${fmt(n)} Münzen`, icon: 'coins' },
  { id: 'dodge_day', scope: 'day', stat: 'dodged', goals: [30, 50, 90], text: n => `Weiche ${n} Hindernissen aus`, icon: 'shield' },
  { id: 'dist_run', scope: 'run', stat: 'dist', goals: [800, 1500, 2000, 3000], text: n => `Laufe ${fmt(n)} m in einem Lauf`, icon: 'flag' },
  { id: 'dist_day', scope: 'day', stat: 'dist', goals: [3000, 5000, 8000], text: n => `Laufe heute insgesamt ${fmt(n)} m`, icon: 'map' },
  { id: 'powers_day', scope: 'day', stat: 'powers', goals: [3, 5, 8], text: n => `Benutze ${n} Power-ups`, icon: 'bolt' },
  { id: 'mult_run', scope: 'run', stat: 'maxMult', goals: [3, 4, 5], text: n => `Erreiche den Multiplikator ×${n}`, icon: 'star' },
  { id: 'jumps_day', scope: 'day', stat: 'jumps', goals: [40, 80], text: n => `Springe ${n}-mal`, icon: 'next' },
  { id: 'slides_day', scope: 'day', stat: 'slides', goals: [30, 60], text: n => `Rutsche ${n}-mal unter etwas durch`, icon: 'wave' },
  { id: 'close_day', scope: 'day', stat: 'close', goals: [5, 10, 20], text: n => `Weiche ${n}-mal knapp an einem Zug vorbei`, icon: 'fire' },
  { id: 'world_run', scope: 'run', stat: 'worlds', goals: [2, 3], text: n => `Erreiche in einem Lauf die ${n}. Welt`, icon: 'globe' },
  { id: 'streak_run', scope: 'run', stat: 'bestStreak', goals: [40, 70, 100], text: n => `Sammle ${n} Münzen am Stück`, icon: 'sparkle' },
  { id: 'roof_run', scope: 'run', stat: 'rooftop', goals: [8, 15], text: n => `Laufe ${n} Sekunden über Dächer`, icon: 'home' },
  { id: 'box_day', scope: 'day', stat: 'boxes', goals: [1, 2], text: n => (n === 1 ? 'Öffne einen Agentenkoffer' : `Öffne ${n} Agentenkoffer`), icon: 'gift' },
  { id: 'jet_day', scope: 'day', stat: 'jetpack', goals: [1, 2], text: n => (n === 1 ? 'Fliege mit dem Jetpack' : `Fliege ${n}-mal mit dem Jetpack`), icon: 'rocket' },
  { id: 'nostumble_run', scope: 'run', stat: 'cleanDist', goals: [800, 1500], text: n => `Laufe ${fmt(n)} m, ohne zu stolpern`, icon: 'target' },
];
const missionDef = id => MISSIONS.find(m => m.id === id);

/* ── Erfolge ────────────────────────────────────────────────────────────────────── */
export const ACHIEVEMENTS = [
  { id: 'dist1000', name: 'Warmgelaufen', desc: '1.000 m in einem Lauf', test: (r) => r.dist >= 1000, xp: 100, coins: 50, icon: 'flag' },
  { id: 'dist3000', name: 'Langstrecke', desc: '3.000 m in einem Lauf', test: (r) => r.dist >= 3000, xp: 250, coins: 150, icon: 'flag' },
  { id: 'dist5000', name: 'Nachtfalke', desc: '5.000 m in einem Lauf – schaltet „Nachtfalke“ frei', test: (r) => r.dist >= 5000, xp: 500, coins: 300, icon: 'moon' },
  { id: 'dist10000', name: 'Unaufhaltsam', desc: '10.000 m in einem Lauf', test: (r) => r.dist >= 10000, xp: 1200, coins: 800, icon: 'rocket' },
  { id: 'coins100', name: 'Kleingeld', desc: '100 Münzen in einem Lauf', test: (r) => r.coins >= 100, xp: 80, coins: 40, icon: 'coins' },
  { id: 'coins400', name: 'Goldrausch', desc: '400 Münzen in einem Lauf', test: (r) => r.coins >= 400, xp: 300, coins: 200, icon: 'coins' },
  { id: 'coins10000', name: 'Schatzmeister', desc: '10.000 Münzen insgesamt – schaltet „Goldagent“ frei', test: (r, p) => p.totalCoins >= 10000, xp: 800, coins: 0, icon: 'gem' },
  { id: 'runs10', name: 'Dranbleiben', desc: '10 Läufe', test: (r, p) => p.runs >= 10, xp: 60, coins: 50, icon: 'refresh' },
  { id: 'runs100', name: 'Dauerläufer', desc: '100 Läufe', test: (r, p) => p.runs >= 100, xp: 600, coins: 400, icon: 'refresh' },
  { id: 'worlds5', name: 'Weltenbummler', desc: 'Alle fünf Welten in einem Lauf', test: (r) => r.stats.worlds >= 5, xp: 600, coins: 400, icon: 'globe' },
  { id: 'mult8', name: 'Vollgas', desc: 'Multiplikator ×8 erreichen', test: (r) => r.stats.maxMult >= 8, xp: 400, coins: 250, icon: 'bolt' },
  { id: 'allpowers', name: 'Gadget-Profi', desc: 'Jedes Power-up mindestens einmal benutzt', test: (r, p) => ['magnet', 'shield', 'jetpack', 'boost', 'superjump'].every(k => (p.powers[k] || 0) > 0), xp: 200, coins: 150, icon: 'wand' },
  { id: 'shield10', name: 'Gerade noch', desc: '10-mal vom Schutzschild gerettet', test: (r, p) => p.shieldSaves >= 10, xp: 200, coins: 150, icon: 'shield' },
  { id: 'close50', name: 'Haarscharf', desc: '50-mal knapp an Zügen vorbei', test: (r, p) => p.close >= 50, xp: 250, coins: 150, icon: 'fire' },
  { id: 'clean3000', name: 'Saubere Arbeit', desc: '3.000 m ohne zu stolpern', test: (r) => r.stats.cleanDist >= 3000, xp: 400, coins: 250, icon: 'target' },
  { id: 'score50k', name: 'Fünfstellig', desc: '50.000 Punkte in einem Lauf', test: (r) => r.score >= 50000, xp: 400, coins: 250, icon: 'star' },
  { id: 'score150k', name: 'Highscore-Jäger', desc: '150.000 Punkte in einem Lauf', test: (r) => r.score >= 150000, xp: 900, coins: 600, icon: 'trophy' },
  { id: 'daily7', name: 'Täglich im Einsatz', desc: 'Die Tagesstrecke an 7 Tagen gelaufen', test: (r, p) => (p.dailyDays || []).length >= 7, xp: 400, coins: 300, icon: 'calendar' },
  { id: 'missions30', name: 'Auftrag erfüllt', desc: '30 Missionen erledigt – schaltet die Herzen-Spur frei', test: (r, p) => p.missionsDone >= 30, xp: 500, coins: 0, icon: 'heart' },
  { id: 'boxes10', name: 'Kofferträger', desc: '10 Agentenkoffer geöffnet', test: (r, p) => p.boxes >= 10, xp: 250, coins: 150, icon: 'gift' },
  { id: 'turbo2000', name: 'Turbo-Lizenz', desc: '2.000 m im Modus „Turbo“', test: (r) => r.mode === 'hard' && r.dist >= 2000, xp: 400, coins: 250, icon: 'rocket' },
];

function fresh() {
  return {
    v: 1, earned: 0, spent: 0, totalCoins: 0, runs: 0, totalDist: 0, playS: 0,
    jumps: 0, slides: 0, dodged: 0, close: 0, shieldSaves: 0, boxes: 0, powers: {}, missionsDone: 0,
    best: {}, bestDist: 0, bestCoins: 0, maxMult: 1, xp: 0, dailyDays: [],
    owned: { niro: [0] }, trails: ['none'], char: 'niro', outfit: 0, trail: 'none',
    ach: {}, daily: null, tut: 0, updated: 0,
  };
}

export function createProgress() {
  let P = fresh();
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.v === 1) P = { ...fresh(), ...s }; } catch (_) {}
  const listeners = [];
  function save() { P.updated = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (_) {} for (const f of listeners) f(P); }

  function ensureDaily() {
    const day = berlinDay();
    if (P.daily && P.daily.day === day) return P.daily;
    const r = namespaced(fnv1a('rush-missions-' + day), 'm');
    const ids = shuffle(r, MISSIONS.map(m => m.id)).filter((id, i, a) => {
      // keine zwei Missionen derselben Art (Tag/Lauf mit gleichem Wert)
      const st = missionDef(id).stat;
      return a.slice(0, i).every(o => missionDef(o).stat !== st);
    }).slice(0, 3);
    P.daily = { day, list: ids.map((id, k) => { const d = missionDef(id); return { id, goal: d.goals[Math.min(d.goals.length - 1, Math.floor(r() * d.goals.length))], prog: 0, done: false }; }), acc: {} };
    save();
    return P.daily;
  }
  ensureDaily();

  const wallet = () => Math.max(0, P.earned - P.spent);
  function reward(coins, xp) { P.earned += coins || 0; P.xp += xp || 0; }

  /** Laufende Missionsstände (für das HUD während des Laufs). */
  function missionView(live) {
    const D = ensureDaily();
    return D.list.map(m => {
      const d = missionDef(m.id);
      let prog = m.prog;
      if (live && !m.done) {
        const v = statOf(d.stat, live);
        prog = d.scope === 'day' ? (D.acc[d.stat] || 0) + v : Math.max(m.prog, v);
      }
      return { ...m, text: d.text(m.goal), icon: d.icon, scope: d.scope, prog: Math.min(m.goal, Math.floor(prog)), reward: rewardOf(m) };
    });
  }
  const rewardOf = m => { const d = missionDef(m.id), i = d.goals.indexOf(m.goal); return { coins: 60 + i * 60, xp: 80 + i * 60 }; };
  function statOf(stat, r) {
    const s = r.stats || {};
    switch (stat) {
      case 'coins': return r.coins; case 'dist': return r.dist; case 'powers': return r.powerCount; case 'boxes': return r.boxes;
      case 'jetpack': return (s.powers && s.powers.jetpack) || 0; default: return s[stat] || 0;
    }
  }

  return {
    get P() { return P; },
    get wallet() { return wallet(); },
    onChange(f) { listeners.push(f); },
    save,
    missions: missionView,
    rank: () => rankOf(P.xp),
    best: mode => P.best[mode] || null,
    /** Lauf abrechnen. Ergebnis: neue Missionen/Erfolge/Rekord für den Ergebnisbildschirm. */
    finishRun(r) {
      const out = { missions: [], achievements: [], record: false, prevBest: 0, xp: 0, coins: 0 };
      const D = ensureDaily();
      // Statistik
      P.runs++; P.totalCoins += r.coins; P.totalDist += r.dist; P.playS += r.time;
      P.jumps += r.stats.jumps; P.slides += r.stats.slides; P.dodged += r.stats.dodged; P.close += r.stats.close;
      P.shieldSaves += r.stats.shieldSaves; P.boxes += r.boxes;
      for (const k in r.stats.powers) P.powers[k] = (P.powers[k] || 0) + r.stats.powers[k];
      P.bestDist = Math.max(P.bestDist, r.dist); P.bestCoins = Math.max(P.bestCoins, r.coins); P.maxMult = Math.max(P.maxMult, r.stats.maxMult);
      if (r.mode === 'daily') { const day = berlinDay(); if (!P.dailyDays.includes(day)) P.dailyDays = [...P.dailyDays.slice(-60), day]; }
      // Rekord je Modus (Tagesstrecke: je Tag)
      const bk = r.mode === 'daily' ? 'daily' : r.mode;
      const prev = P.best[bk];
      const prevScore = prev && (bk !== 'daily' || prev.day === berlinDay()) ? prev.score : 0;
      out.prevBest = prevScore;
      if (r.score > prevScore) { P.best[bk] = { score: r.score, dist: r.dist, coins: r.coins, at: Date.now(), day: berlinDay() }; out.record = prevScore > 0 || r.score > 0; out.firstRecord = prevScore === 0; }
      // Münzen ins Sparschwein + XP
      const xp = Math.floor(r.dist / 10) + r.coins;
      reward(r.coins + r.boxCoins, xp); out.xp += xp; out.coins += r.coins + r.boxCoins;
      // Missionen
      for (const m of D.list) {
        if (m.done) continue;
        const d = missionDef(m.id), v = statOf(d.stat, r);
        if (d.scope === 'day') m.prog = (D.acc[d.stat] || 0) + v; else m.prog = Math.max(m.prog, v);
        if (m.prog >= m.goal) { m.done = true; m.prog = m.goal; const rw = rewardOf(m); reward(rw.coins, rw.xp); P.missionsDone++; out.missions.push({ ...m, text: d.text(m.goal), reward: rw }); out.xp += rw.xp; out.coins += rw.coins; }
      }
      const seen = new Set();
      for (const m of D.list) { const d = missionDef(m.id); if (d.scope === 'day' && !seen.has(d.stat)) { seen.add(d.stat); D.acc[d.stat] = (D.acc[d.stat] || 0) + statOf(d.stat, r); } }
      // Erfolge
      for (const a of ACHIEVEMENTS) {
        if (P.ach[a.id]) continue;
        if (a.test(r, P)) { P.ach[a.id] = Date.now(); reward(a.coins, a.xp); out.achievements.push(a); out.xp += a.xp; out.coins += a.coins; }
      }
      save();
      return out;
    },
    /* Freischaltungen */
    isOwned(kind, id, outfit = 0) {
      if (kind === 'char') { const c = charById(id); if (c.unlock) return !!P.ach[c.unlock] && (outfit === 0 || (P.owned[id] || []).includes(outfit)); return (P.owned[id] || []).includes(outfit) || (c.price === 0 && outfit === 0); }
      if (kind === 'trail') { const t = trailById(id); if (t.unlock) return !!P.ach[t.unlock]; return t.price === 0 || P.trails.includes(id); }
      return false;
    },
    buy(kind, id, outfit = 0) {
      let price = 0;
      if (kind === 'char') { const c = charById(id); price = outfit === 0 ? (c.unlock ? Infinity : c.price) : (c.outfits[outfit].price || 0); if (outfit > 0 && !this.isOwned('char', id, 0)) return false; }
      else { const t = trailById(id); price = t.unlock ? Infinity : t.price; }
      if (!isFinite(price) || wallet() < price) return false;
      P.spent += price;
      if (kind === 'char') { const o = P.owned[id] || []; if (!o.includes(outfit)) o.push(outfit); P.owned[id] = o; }
      else if (!P.trails.includes(id)) P.trails.push(id);
      save();
      return true;
    },
    select(kind, id, outfit = 0) {
      if (!this.isOwned(kind, id, outfit)) return false;
      if (kind === 'char') { P.char = id; P.outfit = outfit; } else P.trail = id;
      save(); return true;
    },
    tutorialStep(n) { if (n > P.tut) { P.tut = n; save(); } },
    /** Stand vom Konto übernehmen (zusammenführen, nichts geht verloren). */
    merge(S) {
      if (!S || typeof S !== 'object' || S.v !== 1) return false;
      const num = ['earned', 'spent', 'totalCoins', 'runs', 'totalDist', 'playS', 'jumps', 'slides', 'dodged', 'close', 'shieldSaves', 'boxes', 'missionsDone', 'bestDist', 'bestCoins', 'maxMult', 'xp', 'tut'];
      for (const k of num) P[k] = Math.max(Number(P[k]) || 0, Number(S[k]) || 0);
      for (const k in S.powers || {}) P.powers[k] = Math.max(P.powers[k] || 0, S.powers[k] || 0);
      for (const k in S.best || {}) { const a = P.best[k], b = S.best[k]; if (!a || (b && b.score > a.score)) P.best[k] = b; }
      for (const k in S.ach || {}) if (!P.ach[k]) P.ach[k] = S.ach[k];
      for (const k in S.owned || {}) P.owned[k] = [...new Set([...(P.owned[k] || []), ...S.owned[k]])];
      P.trails = [...new Set([...P.trails, ...(S.trails || [])])];
      P.dailyDays = [...new Set([...P.dailyDays, ...(S.dailyDays || [])])].sort().slice(-60);
      if (S.daily && P.daily && S.daily.day === P.daily.day) {
        for (const m of P.daily.list) { const o = (S.daily.list || []).find(x => x.id === m.id); if (o) { m.prog = Math.max(m.prog, o.prog); m.done = m.done || o.done; } }
        for (const k in S.daily.acc || {}) P.daily.acc[k] = Math.max(P.daily.acc[k] || 0, S.daily.acc[k]);
      }
      if ((S.updated || 0) > (P.updated || 0)) { P.char = S.char || P.char; P.outfit = S.outfit || 0; P.trail = S.trail || P.trail; }
      if (!this.isOwned('char', P.char, P.outfit)) { P.char = 'niro'; P.outfit = 0; }
      save();
      return true;
    },
    stats() {
      return [
        ['flag', 'Läufe', fmt(P.runs)], ['map', 'Strecke gesamt', fmt(P.totalDist / 1000) + ' km'], ['coins', 'Münzen gesamt', fmt(P.totalCoins)],
        ['trophy', 'Weitester Lauf', fmt(P.bestDist) + ' m'], ['star', 'Höchster Multiplikator', '×' + P.maxMult], ['shield', 'Ausgewichen', fmt(P.dodged)],
        ['next', 'Sprünge', fmt(P.jumps)], ['wave', 'Gerutscht', fmt(P.slides)], ['gift', 'Agentenkoffer', fmt(P.boxes)],
        ['timer', 'Spielzeit', Math.round(P.playS / 60) + ' min'], ['check', 'Missionen', fmt(P.missionsDone)], ['medal', 'Erfolge', Object.keys(P.ach).length + ' / ' + ACHIEVEMENTS.length],
      ];
    },
  };
}
export { CHARS, TRAILS, MODES };
