/**
 * main.js – Spioniro Rush: Bildschirme, Spielschleife, Kamera, HUD, Menüs, Ton, Fortschritt, Server.
 * ES-Modul ohne Build; THREE r128 liegt global vor (wie im Minigolf).
 *
 * Szene: Spieler und Kamera bleiben nahe z = 0; die Welt (Gruppe `world`) wird um die gelaufene
 * Distanz verschoben (Objekt bei Distanz d liegt bei z = −d). Himmel, Silhouetten, Licht und Wetter
 * liegen im Szenenraum. Alles Weitere: siehe docs/RUSH.md.
 */
import { MODES, MODE_IDS, POWER, speedAt, multAt, berlinDay, laneX, LANE_W, WORLD_LEN, TRANS_HALF } from './core/const.js';
import { createRun } from './core/run.js';
import { createBot } from './core/bot.js';
import { floorAt } from './core/sim.js';
import { TRANS_KIND } from './core/generator.js';
import { fnv1a, randomSeed } from '../../minigolf/js/core/rng.js';
import { WORLDS } from './render/worlds.js';
import { createTrack, blendAt } from './render/track.js';
import { createObstacles } from './render/obstacles.js';
import { createScenery } from './render/scenery.js';
import { createPickups, ITEM_COL } from './render/pickups.js';
import { createFx } from './render/fx.js';
import { createHero } from './render/hero.js';
import { createEnv } from './render/env.js';
import { CHARS, TRAILS, charById, trailById } from './render/chars.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createProgress, ACHIEVEMENTS, rankOf } from './progress.js';
import { RushNet, creds } from './net.js';

const THREE = globalThis.THREE;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = n => (window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg(n) : '');
const fmt = n => Math.round(Number(n) || 0).toLocaleString('de-DE');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const MAGNET_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 4v8a6 6 0 0 0 12 0V4"/><path d="M6 4h3v3H6zM15 4h3v3h-3z" fill="currentColor"/></svg>';
const pwIcon = id => (id === 'magnet' ? MAGNET_SVG : icon(POWER[id].icon));
const hex = c => '#' + c.toString(16).padStart(6, '0');

/* ═════════════ Einstellungen ═════════════ */
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : { ...d, ...v }; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
const prefs = LS.get('rushPrefs', { quality: 'auto', music: 55, sfx: 80, shake: true, hints: true, mode: 'normal' });
const tut = LS.get('rushTut', { jump: 0, slide: 0, lane: 0 });
if (params.get('quality')) prefs.quality = params.get('quality');
if (!MODES[prefs.mode]) prefs.mode = 'normal';
function quality() {
  if (prefs.quality !== 'auto') return prefs.quality;
  const mem = navigator.deviceMemory || 4;
  if (isTouch && (mem <= 3 || Math.min(window.screen.width, window.screen.height) < 380)) return 'low';
  if (isTouch) return 'medium';
  return 'high';
}
const Q = quality();

/* ═════════════ Renderer & Szene ═════════════ */
const canvas = $('#glc');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: Q !== 'low', powerPreference: 'high-performance' });
} catch (e) {
  $('#loading').innerHTML = '<p>WebGL ist auf diesem Gerät nicht verfügbar.</p>';
  throw e;
}
renderer.shadowMap.enabled = Q !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const pixelCap = () => (Q === 'high' ? 2 : Q === 'medium' ? 1.5 : 1);
let pixelRatio = Math.min(window.devicePixelRatio || 1, pixelCap());
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 900);
const world = new THREE.Group(); world.name = 'world'; scene.add(world);
const env = createEnv(scene, Q);
const prog = createProgress();
const audio = createAudio();
audio.setSfx(prefs.sfx / 100); audio.setMusic(prefs.music / 100);

let run = null, bot = null;
let mode = prefs.mode;
function seedFor(m) { return m === 'daily' ? fnv1a('rush-daily-' + berlinDay()) : (params.get('seed') ? Number(params.get('seed')) >>> 0 : randomSeed()); }
run = createRun({ seed: seedFor(mode), mode });
const fx = createFx(scene, world, Q);
const track = createTrack(world, run.gen, Q);
const obstacles = createObstacles(world, run.gen, Q, (o, g) => {
  fx.FX.shatter(g.position.x, 0, o.d0 + 0.5, [0xffffff, 0xd94c3d, 0x9aa4b2, 0xffd23f, 0x3fa7ff]);
});
const scenery = createScenery(scene, world, run.gen, Q);
const pickups = createPickups(world, run, Q);
const hero = createHero(scene, Q);
hero.build(prog.P.char, prog.P.outfit);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
addEventListener('orientationchange', () => setTimeout(resize, 200));
resize();
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); pause(true); toast('Grafik neu laden …', 'warning'); }, false);
canvas.addEventListener('webglcontextrestored', () => location.reload(), false);

/* ═════════════ Zustand ═════════════ */
let screen = 'menu';              // menu | play | paused | count | dying | over
let sheet = null;                 // offenes Blatt (chars, missions, board, settings, help)
let T = 0, last = performance.now();
let countT = 0, dyingT = 0, heroYaw = Math.PI, lastX = 0;
let runInfo = null;               // { runId, startP, official, result, server }
let footT = 0, liveRecordShown = false, shownMissions = new Set();
let preview = null;               // Vorschau im Agenten-Blatt { char, outfit, trail }
const input = createInput(canvas, {
  blocked: () => screen !== 'play',
  onTap: () => { if (screen === 'menu' && !sheet) audio.unlock(); },
});
const keysDown = e => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (sheet) { closeSheet(); e.preventDefault(); return; }
    if (screen === 'play') { pause(true); e.preventDefault(); }
    else if (screen === 'paused') { resume(); e.preventDefault(); }
  }
  if ((e.code === 'Enter' || e.code === 'Space') && !sheet) {
    if (screen === 'menu' && document.activeElement === document.body) { e.preventDefault(); startRun(); }
    else if (screen === 'over' && performance.now() - overAt > 700) { e.preventDefault(); startRun(); }
  }
};
addEventListener('keydown', keysDown);
let overAt = 0;

function setScreen(s) {
  screen = s;
  document.body.dataset.screen = s === 'paused' || s === 'count' || s === 'dying' ? 'play' : s;
  $('#scrMenu').hidden = s !== 'menu';
  $('#hud').hidden = s === 'menu';
  $('#pause').hidden = s !== 'paused';
  $('#over').hidden = s !== 'over';
  input.enabled = s === 'play';
  if (s === 'menu') { renderMenu(); audio.setIntensity(0.1, 100); }
}

/* ═════════════ Lauf ═════════════ */
function newRun(m, seed) {
  mode = m;
  run = createRun({ seed: seed != null ? seed : seedFor(m), mode: m });
  track.setGen(run.gen); obstacles.setGen(run.gen); scenery.setGen(run.gen); pickups.setRun(run); fx.clear();
  bot = params.get('bot') ? createBot(run) : null;
  lastX = 0; viewFloor = 0; liveRecordShown = false; shownMissions = new Set();
  hudCache = {};
  $('#hudPowers').innerHTML = ''; pwEls = {};
  for (const id of ['#hudToast', '#hudBanner', '#hudHint']) $(id).classList.remove('on');
  hintFor = null; $('#hudCount').innerHTML = '';
}
function startRun() {
  if (sheet) closeSheet();
  audio.unlock(); audio.click();
  if (run.P.d > 0.01 || run.R.over || run.mode !== mode) newRun(mode);      // nur einen benutzten Lauf ersetzen
  hero.build(prog.P.char, prog.P.outfit);
  runInfo = { official: false, startP: null, runId: null, result: null, server: null, startedAt: Date.now() };
  // Gewerteter Lauf: Server vergibt eine Lauf-ID (Zeitmessung beginnt dort)
  if (creds() && navigator.onLine !== false && !params.get('bot')) {
    const info = runInfo;
    info.startP = RushNet.start(run.mode).then(r => { info.runId = r && r.run_id; info.official = !!info.runId; return info.runId; }).catch(e => { info.err = e; return null; });
  }
  setScreen('play');
  input.clear();
  audio.music(true, run.gen.worldAt(0).id); audio.setWorld(run.gen.worldAt(0).id);
  hint(null);
  if (prog.P.tut < 1 && prefs.hints) setTimeout(() => { if (screen === 'play' && run.P.d < 60) banner(isTouch ? 'Wischen zum Ausweichen' : 'Pfeiltasten oder WASD', 'Springen · Rutschen · Spur wechseln'); }, 300);
}
function pause(on) {
  if (on && screen === 'play') {
    setScreen('paused'); audio.duck(true);
    const ms = prog.missions(run.result());
    $('#pauseInfo').textContent = `${fmt(run.dist)} m · ${fmt(run.R.coins)} Münzen · ${MODES[run.mode].name}`;
    $('#pauseMissions').innerHTML = ms.map(m => `<li><span>${esc(m.text)}</span><b>${m.done ? 'erledigt' : fmt(m.prog) + ' / ' + fmt(m.goal)}</b></li>`).join('');
    setTimeout(() => $('#pResume').focus(), 50);
  }
}
function resume() {
  if (screen !== 'paused') return;
  $('#pause').hidden = true;
  screen = 'count'; countT = 1.5; audio.duck(false);
}
function startDying() {
  screen = 'dying'; dyingT = 0;
  input.enabled = false;
  const type = run.R.crash && run.R.crash.type;
  if (type === 'caught') audio.caught(); else audio.crash();
  shake(type === 'fall' ? 0.25 : 0.6);
  fx.FX.crash(run.P.x, run.P.y, run.P.d);
  audio.music(false);
  hint(null);
}
async function showOver() {
  const r = run.result();
  runInfo.result = r;
  const out = prog.finishRun(r);
  setScreen('over'); overAt = performance.now();
  const reasons = { wall: 'Autsch – volle Breitseite!', head: 'Kopf eingezogen? Leider nicht.', trip: 'Gestolpert!', fall: 'Abgestürzt!', caught: 'Von der Drohne erwischt!' };
  $('#overReason').textContent = r.crash ? reasons[r.crash] || 'Erwischt!' : 'Lauf beendet';
  countUp($('#overScore'), r.score, 700);
  const best = prog.best(r.mode === 'daily' ? 'daily' : r.mode);
  const realRecord = out.record && out.prevBest > 0;
  $('#overRecord').hidden = !realRecord;
  $('#overGrid').innerHTML = [['Distanz', fmt(r.dist) + ' m'], ['Münzen', fmt(r.coins)], ['Multipl.', '×' + r.stats.maxMult], ['Rekord', fmt(best ? best.score : r.score)]]
    .map(([a, b]) => `<div><small>${a}</small><b>${b}</b></div>`).join('');
  const items = [];
  for (const m of out.missions) items.push(`<li>${icon('check')}<span>Mission: ${esc(m.text)}</span><em>+${fmt(m.reward.coins)}</em></li>`);
  for (const a of out.achievements) items.push(`<li class="ach">${icon('medal')}<span>Erfolg: <b>${esc(a.name)}</b></span><em>${a.coins ? '+' + fmt(a.coins) : ''}</em></li>`);
  if (r.boxCoins) items.push(`<li class="ach">${icon('gift')}<span>Agentenkoffer</span><em>+${fmt(r.boxCoins)}</em></li>`);
  items.push(`<li>${icon('coins')}<span>Ins Sparschwein</span><em>+${fmt(out.coins)} · ${fmt(prog.wallet)} gesamt</em></li>`);
  $('#overList').innerHTML = items.join('');
  if (realRecord) { audio.record(); setTimeout(() => { if (screen === 'over') heroCheer = true; }, 700); }
  if (out.missions.length || out.achievements.length) setTimeout(() => audio.mission(), 900);
  setTimeout(() => $('#oAgain').focus(), 60);
  renderMenuTop();
  saveProgressSoon();
  // Online-Wertung
  const box = $('#overOnline');
  if (params.get('bot')) { box.textContent = 'Autopilot – nicht gewertet.'; return; }
  if (!creds()) { box.innerHTML = `<button type="button" data-login>Anmelden</button>, damit deine Läufe in die Bestenliste kommen.`; return; }
  box.textContent = 'Wird gewertet …';
  const info = runInfo;
  const id = info.runId || (info.startP ? await info.startP : null);
  if (info !== runInfo) return;
  if (!id) { box.textContent = info.err && info.err.offline ? 'Offline – dieser Lauf zählt nur lokal.' : 'Dieser Lauf konnte nicht gewertet werden.'; return; }
  try {
    const res = await RushNet.finish(id, r);
    if (info !== runInfo) return;
    info.server = res;
    if (res.status === 'ok') {
      box.innerHTML = res.record ? `<b>Neuer Online-Rekord!</b> Platz <b>#${fmt(res.rank)}</b> von ${fmt(res.players)}` : res.rank ? `Online-Rekord ${fmt(res.best)} · Platz <b>#${fmt(res.rank)}</b> von ${fmt(res.players)}` : 'Gewertet.';
    } else box.textContent = 'Nicht gewertet: ' + (res.reason || 'Prüfung fehlgeschlagen');
  } catch (e) {
    box.textContent = e.offline ? 'Offline – dieser Lauf zählt nur lokal.' : 'Wertung fehlgeschlagen.';
  }
}
let heroCheer = false;

/* ═════════════ Ereignisse aus dem Lauf ═════════════ */
function surface() {
  if (run.P.y > 2.4) return 'roof';
  const w = WORLDS[run.gen.worldAt(run.P.d).id];
  return w.track === 'boards' ? 'boards' : w.id === 'snow' ? 'snow' : w.track === 'glass' ? 'glass' : 'gravel';
}
function groundColors() {
  const w = WORLDS[run.gen.worldAt(run.P.d).id];
  return run.P.y > 2.4 ? [0xdfe6ee, 0xffffff] : [w.ground[0], w.ground[2], w.bed];
}
function processEvents() {
  const P = run.P;
  for (const e of run.takeEvents()) {
    if (e === 'jump' || e === 'superjump') { audio.jump(e === 'superjump'); hero.takeoff(); }
    else if (e === 'land' || e === 'landHard') { audio.land(e === 'landHard'); hero.land(e === 'landHard'); fx.FX.land(P.x, P.y, P.d, groundColors()); if (e === 'landHard') shake(0.12); }
    else if (e === 'slide') { audio.slide(); }
    else if (e === 'laneL' || e === 'laneR') audio.lane();
    else if (e === 'edge') { shake(0.08); }
    else if (e === 'stumble') { audio.stumble(); shake(0.3); toast('Gestolpert – die Drohne ist dir auf den Fersen!', 'warning'); }
    else if (e === 'shieldBreak') { audio.shieldBreak(); shake(0.35); fx.ring(0x3fa7ff); toast('Schild hat dich gerettet!', 'shield'); }
    else if (e === 'jetEnd') { toast('Landeanflug – kurz unverwundbar', 'rocket'); }
    else if (e.startsWith('power:')) {
      const id = e.slice(6); audio.power(id); fx.ring(POWER[id].color); fx.FX.power(P.x, P.y, P.d, POWER[id].color);
      toast(POWER[id].name + '!', null, pwIcon(id));
    } else if (e === 'box') { audio.box(); fx.FX.box(P.x, P.y, P.d); }
    else if (e === 'mult') { audio.mult(); const el = $('#hudMult'); el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); pop('×' + multAt(P.d)); }
    else if (e.startsWith('world:')) { const w = e.slice(6); audio.world(); audio.setWorld(w); audio.music(true, w); banner(WORLDS[w].short, 'Welt ' + run.R.stats.worlds); }
    else if (e === 'close') { audio.close(); pop('Knapp!'); }
  }
  for (const pk of run.takePicks()) {
    if (pk.t === 'coin') { audio.coin(); if (pk.mag) pickups.flyCoin(pk.c); else fx.FX.coin(pk.c.x, pk.c.y, pk.c.d); }
    else if (pk.t === 'box') toast(`Agentenkoffer: +${pk.v} Münzen fürs Sparschwein`, 'gift');
  }
}

/* ═════════════ Kamera ═════════════ */
const cam = { p: new THREE.Vector3(1.2, 1.6, 4.6), l: new THREE.Vector3(0, 1.1, 0), fov: 55, shake: 0 };
function shake(a) { if (prefs.shake) cam.shake = Math.max(cam.shake, a); }
const _tp = new THREE.Vector3(), _tl = new THREE.Vector3();
function updateCamera(dt) {
  const P = run.view, portrait = camera.aspect < 0.85, wide = camera.aspect > 1.9;
  const jetOn = run.P.jet > 0, grounded = run.P.ground;
  let fov = portrait ? 68 : wide ? 52 : 58, rate = 6;
  if (screen === 'menu' || (screen === 'over' && false)) {
    // Figur schaut zur Kamera; im Querformat steht sie rechts neben dem Menü
    const side = sheet === 'chars';
    if (portrait) { _tp.set(0.45, side ? 1.45 : 1.6, side ? 6.9 : 6.6); _tl.set(0, side ? -0.75 : 0.55, 0); }
    else { _tp.set(1.4, 1.75, side ? 3.8 : 5.7); _tl.set(side ? -1.25 : -1.7, side ? 1.0 : 1.2, 0); }
    fov = portrait ? 52 : 46; rate = 4.5;
  } else if (screen === 'dying' || screen === 'over') {
    const k = Math.min(1, dyingT / 1.2);
    _tp.set(P.x + 2.4 + Math.sin(T * 0.3) * 0.5, P.y + 2.3 - k * 0.3, 4.2 + (1 - k) * 2);
    _tl.set(P.x, P.y + 0.6, -0.3);
    if (screen === 'over' && camera.aspect > 1.1) _tl.x -= 1.6;
    if (screen === 'over' && portrait) { _tp.y += 0.6; _tp.z += 1.6; _tl.y -= 1.5; }
    rate = 2.2; fov = portrait ? 60 : 50;
  } else {
    const jet = jetOn || (P.y > 5 && !grounded);
    const v = run.speed;
    // Höhe folgt vor allem dem Boden/Dach unter der Figur, bei normalen Sprüngen nur wenig → ruhiges Bild
    const base = viewFloor * 0.85 + Math.max(0, P.y - viewFloor) * 0.4;
    _tp.set(P.x * 0.55, (jet ? P.y + 2.4 : 3.3 + base) + (portrait ? 0.7 : 0), (portrait ? 7.6 : 6.4) + (jet ? 1.2 : 0));
    _tl.set(P.x * 0.78, jet ? P.y - 1.2 : 1.2 + base * 1.05, jet ? -14 : -9);
    fov += clamp((v - 10) * 0.32, 0, 7);
    rate = 7;
  }
  const k = 1 - Math.exp(-rate * dt);
  cam.p.x += (_tp.x - cam.p.x) * Math.min(1, k * 1.6);
  cam.p.y += (_tp.y - cam.p.y) * k;
  cam.p.z += (_tp.z - cam.p.z) * k;
  cam.l.lerp(_tl, Math.min(1, k * 1.3));
  cam.fov += (fov - cam.fov) * (1 - Math.exp(-3 * dt));
  camera.position.copy(cam.p);
  if (cam.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * cam.shake * 0.5; camera.position.y += (Math.random() - 0.5) * cam.shake * 0.4;
    cam.shake = Math.max(0, cam.shake - dt * 1.8);
  }
  camera.lookAt(cam.l);
  if (Math.abs(camera.fov - cam.fov) > 0.01) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }
}

/* ═════════════ Darstellung je Bild ═════════════ */
function heroState() {
  const P = run.P;
  if (screen === 'menu') return 'idle';
  if (screen === 'over' && heroCheer) return 'cheer';
  if (P.dead) return { wall: 'crash', head: 'crash', trip: 'trip', fall: 'pit', caught: 'caught' }[P.dead.type] || 'crash';
  if (P.jet > 0) return 'fly';
  if (P.slide > 0) return 'slide';
  if (!P.ground) return 'jump';
  return 'run';
}
let tunnelDark = 0, viewFloor = 0;
function draw(dt) {
  const P = run.P, V = run.view, p = V.d;            // V = zwischen Physikschritten interpoliert (flüssig)
  world.position.z = p;
  const bl = blendAt(run.gen, p + 22);
  env.apply(bl.a, bl.b, bl.t);
  // Tunnel/Unterführung: dunkler
  const B = Math.round(p / WORLD_LEN) * WORLD_LEN;
  let dark = 0;
  if (B > 0) {
    const kind = TRANS_KIND[run.gen.worldAt(B + 1).id];
    if (kind === 'tunnel') { const a = B - TRANS_HALF - 12, b = B + TRANS_HALF - 6; dark = clamp(Math.min(p - a, b - p) / 10, 0, 1); }
    if (kind === 'underpass') { const a = B - 2, b = B + 34; dark = clamp(Math.min(p - a, b - p) / 6, 0, 1) * 0.7; }
  }
  tunnelDark += (dark - tunnelDark) * Math.min(1, dt * 5);
  env.follow(V.x, tunnelDark);
  track.update(p, T);
  obstacles.update(p, T);
  scenery.update(p, T, dt, screen === 'play' ? run.speed : 0, bl.a, bl.b, bl.t);
  pickups.update(T, dt);
  // Figur
  const yawT = screen === 'menu' ? Math.PI : 0;
  heroYaw += (yawT - heroYaw) * Math.min(1, dt * (screen === 'menu' ? 4 : 9));
  hero.root.position.set(V.x, V.y, 0);
  hero.root.rotation.y = heroYaw;
  const lat = dt > 0 ? (V.x - lastX) / dt : 0; lastX = V.x;
  const flip = P.lastJumpSuper && !P.ground && P.jet <= 0 && !P.dead ? clamp(P.airT / 0.9, 0, 1) : null;
  const st = heroState();
  const live = screen === 'play' || screen === 'dying' || screen === 'count' || screen === 'over' || screen === 'menu';
  hero.update(screen === 'paused' ? 0 : dt, {
    state: st, speed: screen === 'menu' ? 0 : run.speed, vy: P.vy, lat: screen === 'play' ? lat : 0,
    flip: flip == null ? null : flip * flip * (3 - 2 * flip), stumble: P.stumble / 0.55, jet: P.jet > 0, magnet: run.R.power.magnet > 0, shield: P.shield > 0 ? P.shield : 0,
  });
  void live;
  // Blob-Schatten
  const fl = floorAt(P, run.gen.track, V.d, V.x, V.y);
  hero.blob.visible = fl !== -Infinity && V.y - fl < 12;
  if (fl !== -Infinity && (V.y - fl < 6 || run.P.ground)) viewFloor = Math.max(0, fl);
  if (hero.blob.visible) { const h = Math.max(0, V.y - fl); hero.blob.position.set(V.x, fl + 0.03, 0.05); hero.blob.scale.setScalar(Math.max(0.35, 1 - h * 0.12)); hero.blob.material.opacity = 0.22 * Math.max(0.3, 1 - h * 0.1); }
  // Effekte
  if (screen === 'play') {
    if (P.jet > 0) fx.FX.jet(P.x, P.y + 0.75, P.d - 0.25);
    const tr = trailById(prog.P.trail);
    if (tr.colors && (P.ground || P.jet > 0)) fx.trail(P.x, P.y, P.d, tr.colors, dt);
    if (P.slide > 0 && P.ground && Math.random() < 0.4) fx.FX.slide(P.x, P.y, P.d, groundColors());
    if (run.R.power.boost > 0 && Math.random() < 0.25) fx.burst(P.x + (Math.random() - 0.5) * 0.8, P.y + 0.4 + Math.random() * 1.3, P.d, 1, [0xffd23f, 0xffe9a6], 0.3, 0.6, 0.5, 0.6, -1);
  }
  fx.update(dt, T, screen === 'play' ? run.speed : 0, P, P.drone > 0 && !P.dead || (P.dead && P.dead.type === 'caught'));
  updateCamera(dt);
  renderer.render(scene, camera);
}

/* ═════════════ HUD ═════════════ */
let hudCache = {}, pwEls = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHud() {
  const P = run.P, R = run.R;
  setText('#hudScore', fmt(run.score));
  setText('#hudCoins', fmt(R.coins));
  setText('#hudDist', fmt(P.d) + ' m');
  const m = '×' + multAt(P.d) * (R.power.boost > 0 ? 2 : 1);
  setText('#hudMult', m);
  $('#hudMult').classList.toggle('boost', R.power.boost > 0);
  const unofficial = !!params.get('bot') || !runInfo || !runInfo.startP || !!runInfo.err;
  if (hudCache.tag !== unofficial) { hudCache.tag = unofficial; $('#hudTag').hidden = !unofficial; $('#hudTag').textContent = creds() ? 'nicht gewertet' : 'Gast · nicht gewertet'; }
  // Power-ups
  const act = { magnet: R.power.magnet, boost: R.power.boost, shield: P.shield, jetpack: P.jet, superjump: P.sjump };
  for (const id in act) {
    const left = act[id];
    let el = pwEls[id];
    if (left > 0 && !el) { el = document.createElement('div'); el.className = 'hud-pw'; el.style.setProperty('--col', hex(POWER[id].color)); el.innerHTML = pwIcon(id); el.title = POWER[id].name; $('#hudPowers').appendChild(el); pwEls[id] = el; }
    if (el) {
      if (left <= 0) { el.remove(); delete pwEls[id]; continue; }
      el.style.setProperty('--p', (left / POWER[id].dur).toFixed(3));
      el.classList.toggle('ending', left < 2);
    }
  }
  // Rekord während des Laufs
  const best = prog.best(run.mode);
  if (!liveRecordShown && best && best.score > 500 && run.score > best.score && (run.mode !== 'daily' || best.day === berlinDay())) { liveRecordShown = true; banner('Neuer Rekord!', 'Weiter so!'); audio.record(); }
  // Missionen live
  if ((T * 2 | 0) !== (hudCache.mt | 0)) {
    hudCache.mt = T * 2 | 0;
    for (const ms of prog.missions(run.result())) if (!ms.done && ms.prog >= ms.goal && !shownMissions.has(ms.id)) { shownMissions.add(ms.id); toast('Mission erfüllt: ' + ms.text, 'check'); audio.mission(); }
  }
}
let toastT = 0, bannerT = 0, popT = 0, hintFor = null;
function toast(text, ic, svg) {
  const el = $('#hudToast');
  el.innerHTML = (svg || (ic ? icon(ic) : '')) + '<span>' + esc(text) + '</span>';
  el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2300);
}
function banner(text, sub) {
  const el = $('#hudBanner');
  el.innerHTML = esc(text) + (sub ? '<small>' + esc(sub) + '</small>' : '');
  el.classList.add('on'); clearTimeout(bannerT); bannerT = setTimeout(() => el.classList.remove('on'), 2200);
}
function pop(text) { const el = $('#hudPop'); el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
function hint(kind) {
  const el = $('#hudHint');
  if (!kind) { el.classList.remove('on'); hintFor = null; return; }
  const H = {
    jump: [isTouch ? 'Nach oben wischen' : '↑ / W / Leertaste', 'Springen', '↑'],
    slide: [isTouch ? 'Nach unten wischen' : '↓ / S', 'Rutschen', '↓'],
    lane: [isTouch ? 'Zur Seite wischen' : '← → / A D', 'Spur wechseln', '↔'],
  }[kind];
  el.innerHTML = `<span class="arrow">${H[2]}</span><span>${esc(H[0])} – <b>${esc(H[1])}</b></span>`;
  el.classList.add('on');
}
function checkHints() {
  if (!prefs.hints) return;
  const P = run.P;
  if (hintFor) {
    if (hintFor.d1 < P.d - 0.5 || P.dead) { hint(null); }
    return;
  }
  for (const o of run.gen.obs) {
    if (o.d0 > P.d + 26) break;
    if (o.d0 < P.d + 9 || o.hinted) continue;
    const inLane = Math.abs(laneX(o.lane) - P.x) < LANE_W / 2;
    if (!inLane || P.y > 2) continue;
    const kind = o.kind === 'low' || o.kind === 'gap' ? 'jump' : o.kind === 'high' ? 'slide' : o.kind === 'block' || o.kind === 'wagon' || o.kind === 'train' ? 'lane' : null;
    if (!kind || tut[kind] >= 2) continue;
    o.hinted = true; tut[kind]++; LS.set('rushTut', tut);
    hint(kind); hintFor = o;
    if (tut.jump >= 2 && tut.slide >= 2 && tut.lane >= 2) prog.tutorialStep(1);
    break;
  }
}
function countUp(el, to, ms) {
  const t0 = performance.now();
  const stepF = () => { const k = Math.min(1, (performance.now() - t0) / ms); el.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(stepF); };
  stepF();
}

/* ═════════════ Schleife ═════════════ */
let fpsAcc = 0, fpsN = 0, fpsT = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = clamp((ts - last) / 1000, 0, 0.05); last = ts;
  if (document.hidden) return;
  T += dt;
  if (screen === 'count') {
    countT -= dt;
    const n = Math.ceil(countT / 0.5);
    const el = $('#hudCount');
    if (el.dataset.n !== String(n)) { el.dataset.n = String(n); el.innerHTML = n > 0 ? `<span>${n}</span>` : ''; if (n > 0) audio.count(n); }
    if (countT <= 0) { el.innerHTML = ''; el.dataset.n = ''; setScreen('play'); audio.count(0); }
  }
  if (screen === 'play') {
    run.update(dt, input.take());
    processEvents();
    checkHints();
    // Schritte
    const P = run.P;
    if (P.ground && P.slide <= 0 && !P.dead) { footT -= dt; if (footT <= 0) { audio.step(surface()); footT = 1 / (2 * (1.55 + 0.07 * run.speed)); } }
    if (P.jet > 0 && Math.random() < dt * 6) audio.jetLoop(true);
    audio.setIntensity(clamp((run.speed - MODES[run.mode].v0) / (MODES[run.mode].vmax - MODES[run.mode].v0) * 1.2, 0.2, 1), 104 + Math.round(run.speed * 1.4));
    if (run.R.over) startDying();
  }
  if (screen === 'dying') { dyingT += dt; run.R.t += 0; if (dyingT > 1.3) showOver(); }
  if (screen === 'over') dyingT += dt;
  draw(dt);
  if (screen !== 'menu') updateHud();
  // Adaptive Auflösung
  fpsAcc += dt; fpsN++;
  if (ts - fpsT > 3000) {
    const fps = fpsN / Math.max(0.001, fpsAcc);
    if (fps < 45 && pixelRatio > 0.75) { pixelRatio = Math.max(0.75, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); resize(); }
    fpsT = ts; fpsAcc = 0; fpsN = 0;
  }
}

/* ═════════════ Menü ═════════════ */
function renderMenuTop() {
  const rk = prog.rank();
  $('#rankName').textContent = rk.name; $('#rankLvl').textContent = rk.lvl;
  $('#walletVal').textContent = fmt(prog.wallet);
}
function renderMenu() {
  renderMenuTop();
  const b = prog.best(mode);
  const bestTxt = mode === 'daily' ? (b && b.day === berlinDay() ? fmt(b.score) : '–') : b ? fmt(b.score) : '–';
  $('#menuBest').innerHTML = `<span>${icon('crown')} Rekord <b>${bestTxt}</b></span>` + (b && b.dist && (mode !== 'daily' || b.day === berlinDay()) ? `<span>${icon('flag')} <b>${fmt(b.dist)} m</b></span>` : '');
  $('#modes').innerHTML = MODE_IDS.map(id => `<button type="button" class="r-chip${id === mode ? ' is-on' : ''}" role="radio" aria-checked="${id === mode}" data-mode="${id}">${esc(MODES[id].name)}</button>`).join('');
  $('#modeDesc').textContent = MODES[mode].desc;
  const ms = prog.missions();
  $('#missionStrip').innerHTML = ms.map(m => `<li class="${m.done ? 'done' : ''}">${icon(m.done ? 'check' : m.icon)}<span>${esc(m.text)}</span><span>${m.done ? '✓' : fmt(m.prog) + '/' + fmt(m.goal)}</span><div class="m-bar"><i style="width:${Math.round(m.prog / m.goal * 100)}%"></i></div></li>`).join('');
  $('#missionDot').hidden = !ms.some(m => m.done) && Object.keys(prog.P.ach).length === 0;
  $('#menuSub').textContent = mode === 'daily' ? 'Tagesstrecke vom ' + new Date().toLocaleDateString('de-DE') : 'Lauf, Agent, lauf!';
}
$('#modes').addEventListener('click', e => {
  const b = e.target.closest('[data-mode]'); if (!b) return;
  audio.unlock(); audio.click();
  mode = b.dataset.mode; prefs.mode = mode; LS.set('rushPrefs', prefs);
  newRun(mode);
  renderMenu();
});
$('#btnPlay').onclick = startRun;
$('#navChars').onclick = () => openSheet('chars');
$('#navMissions').onclick = () => openSheet('missions');
$('#navBoard').onclick = () => openSheet('board');
$('#navHelp').onclick = () => openSheet('help');
$('#btnSettings').onclick = () => openSheet('settings');
$('#pillWallet').onclick = () => openSheet('chars');
$('#pillRank').onclick = () => openSheet('missions');
$('#btnPause').onclick = () => pause(true);
$('#pResume').onclick = resume;
$('#pRestart').onclick = () => { $('#pause').hidden = true; audio.duck(false); mode = run.mode; newRun(run.mode); startRun(); };
$('#pSettings').onclick = () => openSheet('settings');
$('#pQuit').onclick = () => { $('#pause').hidden = true; audio.duck(false); run.R.over = true; run.R.crash = null; screen = 'dying'; dyingT = 1.3; audio.music(false); showOver(); };
$('#oAgain').onclick = () => { heroCheer = false; mode = run.mode; startRun(); };
$('#oMenu').onclick = () => { heroCheer = false; audio.back(); newRun(mode); hero.build(prog.P.char, prog.P.outfit); setScreen('menu'); audio.music(true, 'city'); audio.setWorld('city'); };
$('#overOnline').addEventListener('click', e => { if (e.target.closest('[data-login]')) openLogin(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(true); audio.suspend(); } else audio.resume(); });
addEventListener('pointerdown', () => { audio.unlock(); if (screen === 'menu') audio.music(true, 'city'); }, { once: true });
addEventListener('keydown', () => { audio.unlock(); if (screen === 'menu') audio.music(true, 'city'); }, { once: true });
function openLogin() { const A = window.SpioniroAccountUI; if (A && A.openLogin) A.openLogin(); else if (A && A.open) A.open(); }

/* ═════════════ Blätter ═════════════ */
const SHEETS = { chars: 'Agenten', missions: 'Missionen & Erfolge', board: 'Bestenliste', settings: 'Einstellungen', help: 'So wird gespielt' };
let sheetTab = { missions: 'missions', board: { mode: 'normal', scope: 'global' } };
function openSheet(name) {
  audio.unlock(); audio.click();
  sheet = name; document.body.dataset.sheet = name;
  const el = $('#sheet');
  el.hidden = false; el.className = 'r-sheet ' + name;
  $('#sheetTitle').textContent = SHEETS[name];
  if (name === 'chars') preview = { char: prog.P.char, outfit: prog.P.outfit, trail: prog.P.trail };
  if (name === 'board') sheetTab.board.mode = mode;
  renderSheet();
  setTimeout(() => $('#sheetClose').focus(), 30);
}
function closeSheet() {
  if (!sheet) return;
  if (sheet === 'chars') hero.build(prog.P.char, prog.P.outfit);
  sheet = null; delete document.body.dataset.sheet; $('#sheet').hidden = true; preview = null;
  if (screen === 'menu') renderMenu();
  audio.back();
}
$('#sheetClose').onclick = closeSheet;
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
function renderSheet() {
  const body = $('#sheetBody');
  if (sheet === 'chars') body.innerHTML = charsHtml();
  else if (sheet === 'missions') body.innerHTML = missionsHtml();
  else if (sheet === 'board') { body.innerHTML = boardShell(); loadBoard(); }
  else if (sheet === 'settings') body.innerHTML = settingsHtml();
  else if (sheet === 'help') body.innerHTML = helpHtml();
  if (sheet === 'settings') bindSettings();
}
// Agenten
function charsHtml() {
  const pv = preview, ch = charById(pv.char);
  const owned0 = prog.isOwned('char', ch.id, 0);
  const cards = CHARS.map(c => {
    const own = prog.isOwned('char', c.id, 0);
    const price = c.unlock ? `${icon('lock')} Erfolg` : own ? (prog.P.char === c.id ? 'Aktiv' : 'Freigeschaltet') : `<span class="r-coin"></span>${fmt(c.price)}`;
    return `<button type="button" class="ch-card${c.id === pv.char ? ' is-on' : ''}" data-char="${c.id}"><b>${esc(c.name)}</b><small>${esc(c.title)}</small><span class="ch-price">${price}</span>${own ? '' : `<i class="ch-lock" data-ic="lock">${icon('lock')}</i>`}</button>`;
  }).join('');
  const outfits = ch.outfits.map((o, i) => {
    const own = prog.isOwned('char', ch.id, i);
    const cols = [o.c.coat, o.c.scarf, o.c.pants].map(c => `<i style="background:${hex(c)}"></i>`).join('');
    return `<button type="button" class="sw${i === pv.outfit ? ' is-on' : ''}" data-outfit="${i}"><span class="dots">${cols}</span><span>${esc(o.name)}</span>${own || i === 0 ? '' : `<span class="tag"><span class="r-coin"></span>${fmt(o.price || 0)}</span>`}</button>`;
  }).join('');
  const trails = TRAILS.map(t => {
    const own = prog.isOwned('trail', t.id);
    const cols = (t.colors || [0x5b4aa0]).slice(0, 3).map(c => `<i style="background:${hex(c)}"></i>`).join('');
    return `<button type="button" class="sw${t.id === pv.trail ? ' is-on' : ''}" data-trail="${t.id}"><span class="dots">${cols}</span><span>${esc(t.name)}</span>${own ? '' : t.unlock ? `<span class="tag">${icon('lock')}</span>` : `<span class="tag"><span class="r-coin"></span>${fmt(t.price)}</span>`}</button>`;
  }).join('');
  // Aktion
  let action = '';
  const charOwn = prog.isOwned('char', pv.char, pv.outfit), trailOwn = prog.isOwned('trail', pv.trail);
  if (!owned0) {
    action = ch.unlock ? `<p class="r-muted">${icon('lock')} ${esc(ACHIEVEMENTS.find(a => a.id === ch.unlock).desc)}</p>`
      : `<button class="r-btn r-btn--gold" data-buy="char" ${prog.wallet < ch.price ? 'disabled' : ''}><span class="r-coin"></span> ${fmt(ch.price)} – freischalten</button>`;
  } else if (!charOwn) {
    const price = ch.outfits[pv.outfit].price || 0;
    action = `<button class="r-btn r-btn--gold" data-buy="outfit" ${prog.wallet < price ? 'disabled' : ''}><span class="r-coin"></span> ${fmt(price)} – Outfit kaufen</button>`;
  } else if (!trailOwn) {
    const t = trailById(pv.trail);
    action = t.unlock ? `<p class="r-muted">${icon('lock')} ${esc(ACHIEVEMENTS.find(a => a.id === t.unlock).desc)}</p>` : `<button class="r-btn r-btn--gold" data-buy="trail" ${prog.wallet < t.price ? 'disabled' : ''}><span class="r-coin"></span> ${fmt(t.price)} – Spur kaufen</button>`;
  } else {
    const same = prog.P.char === pv.char && prog.P.outfit === pv.outfit && prog.P.trail === pv.trail;
    action = `<button class="r-btn r-btn--primary" data-select ${same ? 'disabled' : ''}>${same ? icon('check') + ' Ausgewählt' : 'Auswählen'}</button>`;
  }
  return `<div class="ch-list" role="listbox" aria-label="Figuren">${cards}</div>
    <p class="ch-desc">${esc(ch.desc)}</p>
    <div class="r-sect">Outfit</div><div class="sw-row">${outfits}</div>
    <div class="r-sect">Spur</div><div class="sw-row">${trails}</div>
    <div class="ch-action">${action}</div>
    <p class="r-muted" style="margin-top:10px">Alles hier ist rein kosmetisch. Münzen sammelst du beim Laufen, mit Missionen und Agentenkoffern. Sparschwein: <b>${fmt(prog.wallet)}</b></p>`;
}
$('#sheetBody').addEventListener('click', e => {
  if (sheet === 'chars') {
    const c = e.target.closest('[data-char]'), o = e.target.closest('[data-outfit]'), t = e.target.closest('[data-trail]');
    if (c) { audio.click(); preview.char = c.dataset.char; preview.outfit = 0; hero.build(preview.char, 0); renderSheet(); return; }
    if (o) { audio.click(); preview.outfit = Number(o.dataset.outfit); hero.build(preview.char, preview.outfit); renderSheet(); return; }
    if (t) { audio.click(); preview.trail = t.dataset.trail; renderSheet(); return; }
    const buy = e.target.closest('[data-buy]');
    if (buy) {
      const k = buy.dataset.buy;
      const ok = k === 'trail' ? prog.buy('trail', preview.trail) : prog.buy('char', preview.char, k === 'outfit' ? preview.outfit : 0);
      if (ok) { audio.box(); saveProgressSoon(); if (k !== 'trail' && preview.outfit && !prog.isOwned('char', preview.char, preview.outfit)) { /* Grund-Figur gekauft, Outfit noch nicht */ } }
      renderSheet(); renderMenuTop(); return;
    }
    if (e.target.closest('[data-select]')) {
      prog.select('char', preview.char, preview.outfit); prog.select('trail', preview.trail);
      audio.mission(); saveProgressSoon(); renderSheet(); return;
    }
  }
  if (sheet === 'missions') { const b = e.target.closest('[data-mtab]'); if (b) { audio.click(); sheetTab.missions = b.dataset.mtab; renderSheet(); } }
  if (sheet === 'board') {
    const m = e.target.closest('[data-bmode]'), s = e.target.closest('[data-bscope]');
    if (m) { audio.click(); sheetTab.board.mode = m.dataset.bmode; if (sheetTab.board.mode === 'daily' && sheetTab.board.scope === 'week') sheetTab.board.scope = 'global'; renderSheet(); }
    if (s) { audio.click(); sheetTab.board.scope = s.dataset.bscope; renderSheet(); }
    if (e.target.closest('[data-login]')) openLogin();
    if (e.target.closest('[data-retry]')) loadBoard(true);
  }
  if (sheet === 'settings' && e.target.closest('[data-tutreset]')) { tut.jump = tut.slide = tut.lane = 0; LS.set('rushTut', tut); prog.P.tut = 0; prog.save(); toastMenu('Hinweise werden wieder angezeigt.'); }
});
function toastMenu(t) { const el = document.createElement('p'); el.className = 'r-muted'; el.textContent = t; $('#sheetBody').appendChild(el); }
// Missionen
function missionsHtml() {
  const tab = sheetTab.missions;
  const rk = prog.rank();
  let html = `<div class="rank-box"><div class="lv">${rk.lvl}</div><div><b>${esc(rk.name)}</b><div class="r-muted">${fmt(rk.into)} / ${fmt(rk.need)} XP bis Stufe ${rk.lvl + 1}</div><div class="bar"><i style="width:${Math.round(rk.into / rk.need * 100)}%"></i></div></div></div>`;
  html += `<div class="r-tabs" style="margin-top:12px">${[['missions', 'Tagesmissionen'], ['ach', 'Erfolge'], ['stats', 'Statistik']].map(([k, l]) => `<button type="button" class="r-chip${tab === k ? ' is-on' : ''}" data-mtab="${k}">${l}</button>`).join('')}</div>`;
  if (tab === 'missions') {
    const ms = prog.missions();
    const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
    const h = Math.floor((mid - now) / 3600000), mm = Math.floor((mid - now) / 60000) % 60;
    html += `<ul class="ms-list">${ms.map(m => `<li class="${m.done ? 'done' : ''}"><span class="ic">${icon(m.done ? 'check' : m.icon)}</span><div><b>${esc(m.text)}</b><small>${m.scope === 'run' ? 'in einem Lauf' : 'heute insgesamt'} · ${fmt(m.prog)} / ${fmt(m.goal)}</small><div class="bar"><i style="width:${Math.round(m.prog / m.goal * 100)}%"></i></div></div><span class="rw"><span class="r-coin"></span>${fmt(m.reward.coins)}</span></li>`).join('')}</ul>
      <p class="r-muted">Neue Missionen in ${h} h ${mm} min. Belohnungen landen automatisch im Sparschwein.</p>`;
  } else if (tab === 'ach') {
    html += `<ul class="ms-list">${ACHIEVEMENTS.map(a => { const done = !!prog.P.ach[a.id]; return `<li class="${done ? 'done' : 'locked'}"><span class="ic">${icon(done ? 'check' : a.icon)}</span><div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div><span class="rw">${a.coins ? `<span class="r-coin"></span>${fmt(a.coins)}` : icon('gift')}</span></li>`; }).join('')}</ul>`;
  } else {
    html += `<div class="stat-grid">${prog.stats().map(([ic, l, v]) => `<div>${icon(ic)}<small>${esc(l)}</small><b>${esc(v)}</b></div>`).join('')}</div>`;
    const bests = MODE_IDS.filter(id => id !== 'daily').map(id => { const b = prog.best(id); return `<div>${icon('crown')}<small>Rekord ${esc(MODES[id].name)}</small><b>${b ? fmt(b.score) : '–'}</b></div>`; }).join('');
    html += `<div class="r-sect">Rekorde</div><div class="stat-grid">${bests}</div>`;
  }
  return html;
}
// Bestenliste
const boardCache = {};
function boardShell() {
  const b = sheetTab.board;
  const scopes = b.mode === 'daily' ? [['global', 'Heute'], ['friends', 'Freunde']] : [['global', 'Alle'], ['friends', 'Freunde'], ['week', 'Woche']];
  return `<div class="r-tabs">${MODE_IDS.map(id => `<button type="button" class="r-chip${id === b.mode ? ' is-on' : ''}" data-bmode="${id}">${esc(MODES[id].name)}</button>`).join('')}</div>
    <div class="r-tabs">${scopes.map(([k, l]) => `<button type="button" class="r-chip${k === b.scope ? ' is-on' : ''}" data-bscope="${k}">${l}</button>`).join('')}</div>
    <div id="boardBody"><div class="lb-empty"><div class="r-spin"></div></div></div>`;
}
async function loadBoard(force) {
  const b = { ...sheetTab.board }, key = b.mode + ':' + b.scope;
  const body = () => $('#boardBody');
  if (b.scope === 'friends' && !creds()) { body().innerHTML = `<div class="lb-empty">${icon('users')}<p>Melde dich an, um dich mit deinen Freunden zu vergleichen.</p><button class="r-btn" data-login type="button">Anmelden</button></div>`; return; }
  const c = boardCache[key];
  if (c && !force && Date.now() - c.at < 30000) { renderBoard(c.data); return; }
  try {
    const data = await RushNet.leaderboard(b.mode, b.scope, 0, 50);
    boardCache[key] = { data, at: Date.now() };
    if (sheet === 'board' && sheetTab.board.mode === b.mode && sheetTab.board.scope === b.scope) renderBoard(data);
  } catch (e) {
    if (sheet === 'board' && body()) body().innerHTML = `<div class="lb-empty"><p>${e.offline ? 'Offline – Bestenliste nicht erreichbar.' : 'Bestenliste konnte nicht geladen werden.'}</p><button class="r-btn" data-retry type="button">Erneut versuchen</button></div>`;
  }
}
function identity(r) { const P = window.SpioniroPlayerIdentity; return P && P.render ? P.render(r, { link: true }) : esc(r.display_name || r.username || 'Spieler'); }
function renderBoard(data) {
  const el = $('#boardBody'); if (!el) return;
  const rows = data.rows || [];
  const row = (r) => `<li class="lb-row${r.rank <= 3 ? ' top' + r.rank : ''}${r.me ? ' me' : ''}"><span class="lb-rank">${r.rank <= 3 ? icon('medal') : fmt(r.rank)}</span><span class="lb-who">${identity(r)}</span><span class="lb-score">${fmt(r.score)}<small>${fmt(r.dist)} m</small></span></li>`;
  let html = rows.length ? `<ol class="lb-list">${rows.map(row).join('')}</ol>` : `<div class="lb-empty">${icon('trophy')}<p>Noch keine Einträge – sei die Nummer 1!</p></div>`;
  if (data.me && !rows.some(r => r.me)) html += `<div class="lb-mine"><ol class="lb-list">${row(data.me)}</ol></div>`;
  if (!creds()) html += `<p class="r-muted center"><button class="over-online" style="all:unset;color:var(--r-gold);font-weight:800;text-decoration:underline;cursor:pointer" data-login type="button">Anmelden</button>, damit deine Läufe zählen.</p>`;
  html += `<p class="r-muted">Gewertet wird nur, was der Server nachprüfen konnte: Punkte rechnet er selbst aus Strecke, Münzen und Booster, und die Laufzeit muss zum Tempo passen.</p>`;
  el.innerHTML = html;
}
// Einstellungen
function settingsHtml() {
  const seg = (k, opts) => `<div class="seg" data-pref="${k}">${opts.map(([v, l]) => `<button type="button" class="r-chip${String(prefs[k]) === String(v) ? ' is-on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="set">
    <label class="set-row"><span>Musik</span><input type="range" min="0" max="100" value="${prefs.music}" data-range="music" aria-label="Musiklautstärke"></label>
    <label class="set-row"><span>Effekte</span><input type="range" min="0" max="100" value="${prefs.sfx}" data-range="sfx" aria-label="Effektlautstärke"></label>
    <div class="set-row"><span>Grafik<small>Änderung gilt nach dem Neuladen (aktuell: ${({ low: 'Niedrig', medium: 'Mittel', high: 'Hoch' })[Q]})</small></span>${seg('quality', [['auto', 'Auto'], ['low', 'Niedrig'], ['medium', 'Mittel'], ['high', 'Hoch']])}</div>
    <div class="set-row"><span>Kamerawackeln</span>${seg('shake', [[true, 'An'], [false, 'Aus']])}</div>
    <div class="set-row"><span>Steuerungshinweise</span>${seg('hints', [[true, 'An'], [false, 'Aus']])}</div>
    <button class="r-btn" type="button" data-tutreset>Hinweise wieder anzeigen</button>
  </div>`;
}
function bindSettings() {
  $('#sheetBody').querySelectorAll('[data-pref]').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const k = seg.dataset.pref, v = b.dataset.v;
    prefs[k] = v === 'true' ? true : v === 'false' ? false : v;
    LS.set('rushPrefs', prefs); audio.click(); renderSheet();
  }));
  $('#sheetBody').querySelectorAll('[data-range]').forEach(r => r.addEventListener('input', () => {
    const k = r.dataset.range; prefs[k] = Number(r.value); LS.set('rushPrefs', prefs);
    if (k === 'music') audio.setMusic(prefs.music / 100); else { audio.setSfx(prefs.sfx / 100); audio.coin(); }
  }));
}
function helpHtml() {
  const pw = ['magnet', 'shield', 'jetpack', 'boost', 'superjump'].map(id => {
    const d = { magnet: 'zieht 12 s lang Münzen aus allen Spuren an.', shield: 'fängt einen Zusammenstoß ab (22 s).', jetpack: 'fliegt 7,5 s über alles hinweg – Münzen in der Luft! Danach kurz unverwundbar.', boost: 'verdoppelt 12 s lang die Laufpunkte.', superjump: '12 s lang riesige Sprünge mit Salto – bis auf die Dächer.' }[id];
    return `<li><span class="hud-pw" style="--col:${hex(POWER[id].color)}">${pwIcon(id)}</span><span><b>${POWER[id].name}</b> ${d}</span></li>`;
  }).join('');
  return `<ul class="help">
      <li><b>Steuerung:</b> ${isTouch ? 'Wische nach links/rechts für die Spur, nach oben zum Springen, nach unten zum Rutschen. Du kannst in einem Zug weiterwischen (z. B. links, dann hoch).' : 'Pfeiltasten oder WASD: ←/→ Spur, ↑/W/Leertaste springen, ↓/S rutschen. Esc oder P pausiert.'} Eingaben kurz vor der Landung werden gemerkt.</li>
      <li><b>Hindernisse:</b> Niedrige Sperren überspringen, hohe Schranken unterrutschen, Blöcke, Waggons und Züge umlaufen – oder über eine Rampe auf die Dächer. Lücken und Abgründe überspringen. Gegenzüge kommen dir entgegen!</li>
      <li><b>Stolpern:</b> Wer seitlich gegen etwas läuft, stolpert zurück – dann folgt dir eine Sicherheitsdrohne. Ein zweites Stolpern, solange sie da ist, beendet den Lauf.</li>
      <li><b>Punkte:</b> Jeder Meter zählt so viel wie der Tempo-Multiplikator (alle 500 m +1, bis ×8). Jede Münze bringt 5 Punkte.</li>
      <li><b>Welten:</b> Alle 950 m wechselt die Welt – Stadt, Tropeninsel, Schneeberge, Neon-Stadt, Wüstencanyon. Selten wartet ein „Goldrausch“ voller Münzen.</li>
      <li><b>Fair:</b> Jeder Streckenabschnitt wird vorab mit echter Spielphysik geprüft – es gibt immer einen Weg. Folge den Münzen!</li>
    </ul>
    <div class="r-sect">Power-ups</div><ul class="pw-help">${pw}</ul>
    <div class="r-sect">Agentenkoffer</div><p class="r-muted">Selten auf der Strecke: Er füllt dein Sparschwein für Figuren, Outfits und Spuren – zählt aber nicht zu den Punkten.</p>`;
}

/* ═════════════ Konto & Synchronisierung ═════════════ */
let saveTimer = 0;
function saveProgressSoon() {
  clearTimeout(saveTimer);
  if (!creds()) return;
  saveTimer = setTimeout(() => RushNet.saveProgress(prog.P).catch(() => {}), 1500);
}
let syncedFor = null;
async function syncAccount() {
  const c = creds();
  if (!c || syncedFor === c.u) return;
  syncedFor = c.u;
  try {
    const s = await RushNet.state();
    if (s && s.progress) prog.merge(s.progress);
    if (s && s.best) for (const k in s.best) { const b = s.best[k]; const lb = prog.P.best[k]; if (b && b.score && (!lb || b.score > lb.score)) prog.P.best[k] = { score: b.score, dist: b.dist, coins: b.coins, at: Date.parse(b.at) || Date.now(), day: b.day || berlinDay() }; }
    prog.save();
    hero.build(prog.P.char, prog.P.outfit);
    if (screen === 'menu') renderMenu();
    saveProgressSoon();
  } catch (_) { syncedFor = null; }
}
if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => { syncedFor = null; setTimeout(syncAccount, 200); });
setTimeout(syncAccount, 900);

/* ═════════════ Start ═════════════ */
setScreen('menu');
requestAnimationFrame(ts => { last = ts; requestAnimationFrame(frame); });
setTimeout(() => $('#loading').classList.add('off'), 150);
setTimeout(() => { $('#loading').hidden = true; }, 700);

/* Testzugang (Playwright, Konsole) */
window.__rush = {
  get run() { return run; }, get screen() { return screen; }, get sheet() { return sheet; }, prog, prefs, renderer, scene, camera,
  start(m, seed) { if (m) { mode = m; } newRun(mode, seed); startRun(); },
  act(a) { if (screen === 'play') run.update(0, a); },
  bot(on) { bot = on ? createBot(run) : null; if (!on) run.R.auto = null; },
  /** Lauf ohne Darstellung vorspulen (Sekunden, Autopilot), danach weiter normal. */
  fast(sec) { const had = !!run.R.auto; if (!had) createBot(run); let t = 0; while (t < sec && !run.R.over) { run.update(1 / 60, null); t += 1 / 60; } if (!had && !bot) run.R.auto = null; run.takeEvents(); run.takePicks(); },
  info() { const i = renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, obs: obstacles.count, live: run.gen.obs.length, coins: run.gen.coins.length }; },
  pause: () => pause(true), resume,
};
