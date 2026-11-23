/**
 * main.js – Turbo Rush (neu): Bildschirme, Zeitfahren, Geister, Online-Lobby.
 * Einstieg als ES-Modul (kein Build). THREE r128 liegt global vor.
 *
 * Modi: Time Trial (3 Std / täglich / 7 Tage, gleiche Strecke für alle),
 * Solo (freie Einstellungen), Online (Lobby-Code, andere Fahrer als Geister).
 * Kein Item, kein Bot: es zählt nur die eigene Zeit (Trackmania-Prinzip).
 */
import { buildTrack } from './track/trackModel.js';
import { BIOMES } from './track/venues.js';
import { buildTerrain } from './track/terrain.js';
import { createRace, checkpointsFor, COUNTDOWN } from './race.js';
import { DT } from './physics/vehicle.js';
import { CAR_COLORS } from './physics/cars.js';
import { buildWorld } from './render/world.js';
import { createCarModel } from './render/carModel.js';
import { createFx } from './render/fx.js';
import { createChaseCamera } from './render/camera.js';
import { createHud, drawTrack, colorCss, formatTime, formatDelta } from './hud.js';
import { createInput, ACTIONS, keyLabel } from './input.js';
import { createAudio } from './audio.js';
import { createNet } from './net.js';
import { createRecorder, createPlayer, loadBest, saveBest, trackKey } from './ghost.js';
import { PERIODS, currentPeriod, formatLeft } from './timetrial.js';
import { randomSeed, wrapS, clamp } from './core/util.js';

const THREE = globalThis.THREE;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const params = new URLSearchParams(location.search);

/* ════════════════════════ Einstellungen & Profil ════════════════════════ */
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : { ...d, ...v }; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
const prefs = LS.get('trnextPrefs', { quality: 'auto', camera: 'normal', autoGas: isTouch, ghost: true, names: true });
const profile = LS.get('trnextProfile', { name: '', color: 0 });
const raceCfg = LS.get('trnextRace', { difficulty: 1, length: 1, layout: 'auto', biome: 'auto' });
if (raceCfg.biome !== 'auto' && !BIOMES[raceCfg.biome]) raceCfg.biome = 'auto';
if (params.get('quality')) prefs.quality = params.get('quality');

function qualityLevel() {
  if (prefs.quality !== 'auto') return prefs.quality;
  const mem = navigator.deviceMemory || 4;
  // window.screen ausdrücklich: die Variable `screen` weiter unten existiert hier noch nicht (sonst Absturz auf Touch-Geräten)
  if (isTouch && (mem <= 4 || Math.min(window.screen.width, window.screen.height) < 500)) return 'low';
  if (isTouch) return 'medium';
  return 'high';
}
function displayName() {
  const acc = window.SpioniroAccount;
  const n = acc && acc.getDisplayName && acc.getDisplayName();
  return (n || profile.name || 'Fahrer').slice(0, 16);
}

/* ════════════════════════ Renderer ════════════════════════ */
const canvas = $('#glc');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: qualityLevel() !== 'low', powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const pixelCap = qualityLevel() === 'high' ? 2 : qualityLevel() === 'medium' ? 1.5 : 1;
let pixelRatio = Math.min(window.devicePixelRatio || 1, pixelCap);
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  if (G) { G.cam.camera.aspect = w / h; G.cam.camera.updateProjectionMatrix(); G.fx.resize(h * pixelRatio); G.hud.rebuildMinimap(); }
}
window.addEventListener('resize', resize);

const input = createInput();
input.setAutoGas(prefs.autoGas);
input.setTouchDevice(isTouch);
const audio = createAudio();
const net = createNet({
  onPlayers: renderLobby, onSettings: s => { Object.assign(lobbyCfg, s); renderLobby(); }, onGo: p => startMulti(p),
  onEvent: onNetEvent, onStatus: st => { const el = $('#netStatus'); if (el) el.dataset.state = st; if (st === 'offline') toast('Verbindung unterbrochen – verbinde neu …'); },
  onKicked: () => { toast('Du wurdest aus der Lobby entfernt.'); teardownRace(); show('home'); },
  onHostChange: () => renderLobby(),
});

/* ════════════════════════ Bildschirme ════════════════════════ */
let screen = 'home';
function show(name) {
  screen = name;
  $$('.evo-screen').forEach(s => s.hidden = s.dataset.screen !== name);
  document.body.dataset.screen = name;
  document.body.classList.toggle('in-race', name === 'race');
  if (name === 'setup' || name === 'lobby') ensurePreview(); else stopPreview();
  if (name === 'setup') refreshTrackPreview();
  if (name === 'tt') renderTimeTrial();
}
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('is-on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('is-on'), ms);
}
function loading(on, text = 'Strecke wird gebaut …') {
  $('#loading').hidden = !on;
  $('#loadingText').textContent = text;
}

/* ════════════════════════ Auswahl ════════════════════════ */
let previewSeed = Number(params.get('seed')) || randomSeed();

function renderCarPicker(container) {
  const host = $(container);
  if (!host) return;
  host.querySelector('.car-colors').innerHTML = CAR_COLORS.map((c, i) => `<button type="button" class="swatch${i === profile.color ? ' is-on' : ''}" data-color="${i}" style="--sw:${colorCss(i)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"></button>`).join('');
  host.querySelectorAll('.swatch').forEach(b => b.onclick = () => { profile.color = Number(b.dataset.color); LS.set('trnextProfile', profile); renderCarPicker(container); updatePreviewCar(); identityChanged(); });
  const nameIn = host.querySelector('.car-name');
  if (nameIn) {
    const acc = window.SpioniroAccount && window.SpioniroAccount.getDisplayName && window.SpioniroAccount.getDisplayName();
    nameIn.value = acc || profile.name || '';
    nameIn.disabled = !!acc;
    nameIn.oninput = () => { profile.name = nameIn.value.slice(0, 16); LS.set('trnextProfile', profile); identityChanged(); };
  }
}

function segOptions(el, opts, value, onPick, disabled = false) {
  el.innerHTML = opts.map(([v, label]) => `<button type="button" class="seg-btn${String(v) === String(value) ? ' is-on' : ''}" data-v="${v}"${disabled ? ' disabled' : ''}>${esc(label)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => onPick(b.dataset.v));
}

const OPT = {
  difficulty: [[0, 'Leicht'], [1, 'Mittel'], [2, 'Schwer'], [3, 'Extrem']],
  length: [[0, 'Kurz'], [1, 'Mittel'], [2, 'Lang'], [3, 'Sehr lang']],
  layout: [['auto', 'Zufall'], ['circuit', 'Rundkurs'], ['eight', 'Achterkurs']],
  biome: [['auto', 'Zufall'], ...Object.values(BIOMES).map(b => [b.id, b.name])],
};

function renderRaceSettings(root, cfg, onChange, editable = true) {
  for (const key of ['difficulty', 'length', 'layout', 'biome']) {
    const el = root.querySelector(`[data-opt="${key}"]`);
    if (!el) continue;
    segOptions(el, OPT[key], cfg[key], v => { cfg[key] = /^\d+$/.test(v) ? Number(v) : v; onChange(key); }, !editable);
  }
}

function setupScreen() {
  renderCarPicker('#setupCar');
  const onChange = () => { LS.set('trnextRace', raceCfg); renderRaceSettings($('#setupRace'), raceCfg, onChange); refreshTrackPreview(); };
  renderRaceSettings($('#setupRace'), raceCfg, onChange);
  show('setup');
}

let previewTrackTimer = 0;
const trackPreviewKey = {};
function refreshTrackPreview(cfg = raceCfg, seed = previewSeed, targetSel = '#setupTrack') {
  // Dieselbe Strecke nicht ständig neu bauen und zeichnen (die Lobby meldet oft „Spieler geändert“)
  const key = JSON.stringify([cfg.difficulty, cfg.length, cfg.biome, cfg.layout, seed]);
  const el = $(targetSel);
  if (el && trackPreviewKey[targetSel] === key && el.dataset.drawn === key) return;
  trackPreviewKey[targetSel] = key;
  clearTimeout(previewTrackTimer);
  previewTrackTimer = setTimeout(() => {
    const box = $(targetSel);
    if (!box) return;
    let track;
    try { track = buildTrack({ seed, difficulty: cfg.difficulty, length: cfg.length, layout: cfg.layout, biome: cfg.biome }); } catch (e) { console.error(e); return; }
    drawPreview(box.querySelector('canvas'), track);
    const best = loadBest(trackKey(seed, cfg));
    box.querySelector('.track-info').innerHTML = trackInfoHtml(track) + (best ? `<div class="ti-best">Deine Bestzeit <b>${formatTime(best.time)}</b></div>` : '');
    box.querySelector('.track-seed').textContent = '#' + seed;
    box.dataset.drawn = key;
  }, 60);
}
function drawPreview(c, track) {
  const dpr = window.devicePixelRatio || 1;
  c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const x = c.getContext('2d');
  x.clearRect(0, 0, c.width, c.height);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) { minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]); minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]); }
  const pad = 18 * dpr, sc = Math.min((c.width - pad * 2) / (maxX - minX), (c.height - pad * 2) / (maxZ - minZ));
  drawTrack(x, track, sc, (c.width - (maxX - minX) * sc) / 2 - minX * sc, (c.height - (maxZ - minZ) * sc) / 2 - minZ * sc, dpr, { width: 10, checkpoints: checkpointsFor(track) });
}

function trackInfoHtml(track) {
  const f = track.features;
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < track.n; i++) { hMin = Math.min(hMin, track.h[i]); hMax = Math.max(hMax, track.h[i]); }
  const items = [
    track.kind === 'eight' ? 'Achterkurs mit Brückenkreuzung' : 'Rundkurs',
    `${(track.L / 1000).toFixed(2).replace('.', ',')} km · ${track.laps} Runden · ${checkpointsFor(track).length} Checkpoints`,
    `${Math.round(hMax - hMin)} m Höhenunterschied`,
  ];
  const cnt = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : null;
  const extra = [cnt(f.banked.length, 'Steilkurve', 'Steilkurven'), cnt(f.crests.length, 'Kuppe', 'Kuppen')].filter(Boolean);
  return `<div class="ti-biome">${esc(track.biome.name)}</div><ul>${items.map(t => `<li>${esc(t)}</li>`).join('')}</ul><div class="ti-tags">${extra.map(t => `<span>${esc(t)}</span>`).join('')}</div>`;
}

/* ── Time Trial ── */
function renderTimeTrial() {
  const host = $('#ttCards');
  host.innerHTML = Object.keys(PERIODS).map(id => {
    const p = currentPeriod(id);
    const cfg = { difficulty: p.difficulty, length: p.length, layout: p.layout, biome: 'auto' };
    const best = loadBest(trackKey(p.seed, cfg));
    return `<section class="panel tt-card" data-tt="${id}">
      <h2>${esc(p.name)} <small>noch ${esc(formatLeft(p.left))}</small></h2>
      <canvas class="tt-canvas"></canvas>
      <div class="tt-info"></div>
      <div class="tt-best">${best ? `Deine Bestzeit <b>${formatTime(best.time)}</b>` : 'Noch keine Zeit gefahren'}</div>
      <button class="c-btn c-btn--primary c-btn--block tt-start" type="button"><i data-ic="flag"></i> Starten</button>
    </section>`;
  }).join('');
  host.querySelectorAll('.tt-card').forEach(card => {
    const p = currentPeriod(card.dataset.tt);
    const cfg = { difficulty: p.difficulty, length: p.length, layout: p.layout, biome: 'auto' };
    let track = null;
    try { track = buildTrack({ seed: p.seed, ...cfg }); } catch (e) { console.error(e); }
    if (track) {
      requestAnimationFrame(() => drawPreview(card.querySelector('.tt-canvas'), track));
      card.querySelector('.tt-info').innerHTML = trackInfoHtml(track);
    }
    card.querySelector('.tt-start').onclick = () => { audio.unlock(); startRun({ seed: p.seed, cfg, mode: 'tt', period: p }); };
  });
  if (window.SpioniroIcons && window.SpioniroIcons.apply) try { window.SpioniroIcons.apply(host); } catch (_) {}
}

/* ── 3D-Vorschau des Autos ── */
let PV = null;
function ensurePreview() {
  const c = $(screen === 'lobby' ? '#lobbyCarCanvas' : '#setupCarCanvas');
  if (!c) return;
  if (PV && PV.canvas !== c) stopPreview(true);
  if (!PV) {
    const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xeaf3ff, 0x6b5a7a, 0.9));
    const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(4, 7, 5); s.add(d);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.25, 8), new THREE.MeshLambertMaterial({ color: 0x3d2f73 }));
    disc.position.y = -0.13; s.add(disc);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    cam.position.set(6.4, 3.0, 7.4); cam.lookAt(0, 0.55, 0);
    PV = { r, s, cam, canvas: c, car: null, ang: 0.6 };
  }
  updatePreviewCar();
  PV.active = true;
}
function updatePreviewCar() {
  if (!PV) return;
  if (PV.car) { PV.s.remove(PV.car.root); PV.car.dispose(); }
  PV.car = createCarModel('racer', CAR_COLORS[profile.color].hex, {});
  PV.s.add(PV.car.root);
}
function stopPreview(destroy = false) {
  if (!PV) return;
  PV.active = false;
  if (destroy) { if (PV.car) PV.car.dispose(); PV.r.dispose(); PV = null; }
}
function renderPreview(dt, t) {
  if (!PV || !PV.active) return;
  const c = PV.canvas, w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;
  if (c.width !== Math.round(w * PV.r.getPixelRatio())) { PV.r.setSize(w, h, false); PV.cam.aspect = w / h; PV.cam.updateProjectionMatrix(); }
  PV.ang += dt * 0.5;
  PV.car.update({ x: 0, y: 0, z: 0, yaw: PV.ang, nx: 0, ny: 1, nz: 0, grounded: true, vF: 3, steer: Math.sin(t * 0.8) * 0.6 }, dt);
  PV.r.render(PV.s, PV.cam);
}

/* ════════════════════════ Rennen ════════════════════════ */
let G = null;
let paused = false;

/**
 * Rennen aufbauen. opts: { seed, cfg, mode:'solo'|'tt'|'multi', period?, roster?, sig? }
 * Welt und Modelle bleiben bei Neustarts erhalten (restartRun).
 */
async function startRun(opts) {
  teardownRace();
  loading(true, 'Strecke wird gebaut …');
  await nextFrame();
  const { seed, cfg, mode } = opts;
  const q = qualityLevel();
  const track = buildTrack({ seed, difficulty: cfg.difficulty, length: cfg.length, layout: cfg.layout, biome: cfg.biome });
  if (opts.sig && opts.sig !== track.signature) toast('Achtung: Diese Strecke weicht von der des Hosts ab (andere Version?).', 5000);
  loading(true, `${track.biome.name} wird aufgebaut …`);
  await nextFrame();
  const terrain = buildTerrain(track, q);
  const world = buildWorld(scene, track, terrain, { quality: q, checkpoints: checkpointsFor(track) });
  renderer.shadowMap.enabled = q === 'high';
  const cam = createChaseCamera(track, window.innerWidth / window.innerHeight);
  cam.setPreset(prefs.camera);
  const fx = createFx(scene, q);
  const hud = createHud($('#hud'), track);
  const key = trackKey(seed, cfg);
  G = {
    track, terrain, world, cam, fx, hud, mode, cfg, seed, key, period: opts.period || null,
    models: new Map(), acc: 0, ended: false, endT: null, sendAcc: 0, remote: new Map(), rclock: new Map(), startAt: opts.startAt || null, q, frameTimes: [], perfT: 0,
    roster: opts.roster || [{ id: 'me', name: displayName(), color: profile.color }], localId: mode === 'multi' ? net.id : 'me',
    best: loadBest(key), fxEvents: [],
  };
  for (const e of G.roster) {
    const me = e.id === G.localId;
    const m = createCarModel('racer', CAR_COLORS[e.color].hex, { shadows: q === 'high', ghost: !me, name: !me && prefs.names ? e.name : '', nameColor: colorCss(e.color) });
    scene.add(m.root); scene.add(m.shadow);
    G.models.set(e.id, m);
  }
  G.fx.resize(window.innerHeight * pixelRatio);
  resize();
  console.info(`[trn] Strecke ${track.signature} (${track.kind}, ${track.biome.id}, ${Math.round(track.L)} m)`);
  $('#introTitle').textContent = mode === 'tt' ? `Time Trial · ${G.period.name}` : track.biome.name;
  $('#introSub').textContent = `${(track.L / 1000).toFixed(2).replace('.', ',')} km · ${track.laps} Runden · ${checkpointsFor(track).length} Checkpoints`;
  $('#intro').classList.add('is-on');
  setTimeout(() => $('#intro').classList.remove('is-on'), 2800);
  $('#touch').hidden = !isTouch;
  $('#touchGas').hidden = prefs.autoGas;
  $('#touchRestart').hidden = mode === 'multi';
  loading(false);
  paused = false;
  show('race');
  newRace();
  window.__trn.G = G;
}
function nextFrame() { return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }

/** Neues Rennobjekt auf derselben Welt (Start und Neustart). */
function newRace() {
  const entrants = G.roster.map(e => ({ ...e, owned: e.id === G.localId }));
  G.race = createRace({ track: G.track, entrants, localId: G.localId, fx: e => G.fxEvents.push(e) });
  G.recorder = createRecorder();
  // Geist der Bestzeit (auch wenn die erste Bestzeit erst in dieser Sitzung entstanden ist)
  if (!G.ghostModel && G.mode !== 'multi' && prefs.ghost && G.best && G.best.ghost) {
    G.ghostModel = createCarModel('racer', 0xffffff, { ghost: true, ghostOpacity: 0.35 });
    scene.add(G.ghostModel.root);
  }
  G.ghost = G.ghostModel && G.best && G.best.ghost ? createPlayer(G.best.ghost) : null;
  G.acc = 0; G.ended = false; G.endT = null; G.lightsGreen = false; G.lastCount = null;
  G.hud.setBest(G.best && G.best.time);
  G.cam.reset();
  $('#results').hidden = true;
  input.clear();
}
function restartRun() {
  if (!G || G.mode === 'multi') return;
  paused = false; $('#pause').hidden = true;
  newRace();
}

function teardownRace() {
  if (!G) return;
  audio.stopAll();
  for (const m of G.models.values()) m.dispose();
  if (G.ghostModel) G.ghostModel.dispose();
  G.world.dispose();
  G.fx.dispose();
  G = null;
  window.__trn.G = null;
  $('#pause').hidden = true;
}

/* ── Ereignisse: Checkpoints, Runden, Ziel ── */
function handleEvents() {
  const local = G.race.local;
  for (const r of G.race.racers) {
    const v = r.v;
    for (const e of v.events) {
      if (r !== local) continue;
      if (e.type === 'wall') { G.fx.burst(v.x, v.y + 0.6, v.z, 0xffd27a, 12, 6, 0.7, 0.35); audio.sfx('wall', e.impact); G.cam.shake(Math.min(0.3, e.impact * 0.02)); }
      else if (e.type === 'land' && e.air > 0.25) { G.fx.puff(v.x, v.y, v.z, G.fx.dustColor(v.surfaceKind), 14, 1.6); audio.sfx('land', e.impact); }
    }
    v.events.length = 0;
  }
  for (const e of G.fxEvents) {
    if (e.racer && e.racer !== local) {
      if (e.type === 'finish' && G.mode === 'multi') net.send('finish', { id: e.racer.id, time: e.time });
      continue;
    }
    switch (e.type) {
      case 'go': audio.sfx('count', 1); G.hud.countdown('LOS!'); setTimeout(() => G && G.hud.countdown(null), 700); break;
      case 'cp': case 'lap': {
        const best = G.best && G.best.splits ? G.best.splits[e.index] : null;
        const perLap = G.race.cps.length + 1;
        const label = e.type === 'lap' ? `Runde ${Math.floor(e.index / perLap) + 1}` : `CP ${(e.index % perLap) + 1}`;
        G.hud.split(e.time, best != null ? e.time - best : null, label);
        audio.sfx(e.type === 'lap' ? 'lap' : 'box');
        if (e.type === 'lap' && e.lap === G.race.laps) { G.hud.message('Letzte Runde!', '', 1.6, 'big'); audio.sfx('final'); }
        const gate = G.world.gates[e.index % perLap];
        if (gate) G.fx.burst(gate.x, gate.y, gate.z, 0x2fd3e0, 24, 9, 1.1, 0.5);
        break;
      }
      case 'finish': {
        audio.sfx('finish');
        const splits = local.times.slice();
        const improved = G.mode !== 'multi' && saveBest(G.key, e.time, splits, G.recorder.finish(e.time));
        const prev = G.best && G.best.time;
        G.finishInfo = { time: e.time, prev, improved };
        G.hud.message('Ziel!', formatTime(e.time) + (prev ? `  (${formatDelta(e.time - prev)})` : ''), 3, 'big good');
        if (improved) { G.best = loadBest(G.key); if (window.SpioniroUI && window.SpioniroUI.confetti) try { window.SpioniroUI.confetti(); } catch (_) {} }
        if (G.mode === 'multi') net.send('finish', { id: local.id, time: e.time });
        break;
      }
      case 'respawn': audio.sfx('respawn'); break;
    }
  }
  G.fxEvents.length = 0;
}

/* ── Online: Positionen senden/empfangen ── */
function sendPositions(dt) {
  G.sendAcc += dt;
  // 15 Hz im Rennen; vor dem Start steht alles still – dann genügt ein seltenes Lebenszeichen
  if (G.sendAcc < (G.race.phase === 'countdown' ? 0.5 : 1 / 15)) return;
  G.sendAcc = 0;
  const r = G.race.local, v = r.v;
  const fl = (v.grounded ? 1 : 0) | (v.sliding ? 2 : 0) | (r.finished ? 128 : 0);
  net.send('pos', { t: performance.now(), from: net.id, c: [[r.id, +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2), +v.yaw.toFixed(3), +v.vF.toFixed(1), +v.dist.toFixed(1), fl, r.finished ? +r.finishT.toFixed(3) : 0]] });
}
function onNetEvent(type, p) {
  if (!G || G.mode !== 'multi') {
    if (type === 'lobby') { teardownRace(); enterLobby(); }
    return;
  }
  if (type === 'pos') {
    const now = performance.now();
    // Zeit des Pakets auf der eigenen Uhr: Absenderzeit + kleinste bisher gesehene Laufzeit (Min-Filter). Ankunftszeiten
    // schwanken durch Netz und Bündelung – damit würde die Bewegung ruckeln.
    const from = p.from || '?', sent = Number(p.t) || now;
    let ck = G.rclock.get(from);
    const d = now - sent;
    if (!ck) G.rclock.set(from, ck = { off: d, last: now, jit: 0 });
    else {
      const gap = Math.max(0, now - ck.last); ck.last = now;
      ck.off = Math.min(ck.off + gap * 0.02, d);               // darf langsam mitwandern (Uhrabweichung, neue Route)
      ck.jit += (Math.min(250, d - ck.off) - ck.jit) * 0.06;   // geglättete Schwankung → Puffergröße
    }
    const tl = sent + ck.off;
    for (const row of p.c || []) {
      const r = G.race.byId.get(row[0]);
      if (!r || r.owned) continue;
      let buf = G.remote.get(r.id);
      if (!buf) G.remote.set(r.id, buf = []);
      buf.ck = ck;
      if (buf.length && tl <= buf[buf.length - 1].t) continue;   // veraltet / doppelt
      buf.push({ t: tl, x: row[1], y: row[2], z: row[3], yaw: row[4], vF: row[5], dist: row[6], fl: row[7] });
      if ((row[7] & 128) && row[8] > 0 && !r.finished) G.race.markFinished(r.id, row[8]);
      if (buf.length > 24) buf.shift();
      r.lastSeen = now;
    }
  } else if (type === 'finish') G.race.markFinished(p.id, p.time);
  else if (type === 'end') endRace();
  else if (type === 'lobby') { teardownRace(); enterLobby(); }
}
function applyRemote() {
  const now = performance.now();
  for (const r of G.race.racers) {
    if (r.owned) continue;
    const buf = G.remote.get(r.id);
    if (!buf || !buf.length) continue;
    // Puffer: 100 ms plus die gemessene Schwankung – bei gutem Netz kurz, bei schlechtem ruhiger
    const delay = clamp(100 + (buf.ck ? buf.ck.jit * 1.5 : 0), 100, 280);
    const renderT = now - delay;
    const last = buf[buf.length - 1];
    const v = r.v;
    let a = buf[0], b = buf[0], t = 1;
    if (renderT >= last.t) {
      // Daten fehlen: kurz in Fahrtrichtung weiterfahren, dann stehen bleiben (kein Wegdriften bei Funkloch)
      const ahead = Math.min(0.25, (renderT - last.t) / 1000);
      v.x = last.x + Math.sin(last.yaw) * last.vF * ahead; v.z = last.z + Math.cos(last.yaw) * last.vF * ahead; v.y = last.y; v.yaw = last.yaw;
      a = b = last; t = 1;
    } else if (renderT <= buf[0].t) {
      a = b = buf[0]; v.x = a.x; v.y = a.y; v.z = a.z; v.yaw = a.yaw;
    } else {
      for (let i = 0; i < buf.length - 1; i++) if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; b = buf[i + 1]; break; }
      const h = Math.max(1, b.t - a.t);
      t = clamp((renderT - a.t) / h, 0, 1);
      const reach = (Math.abs(a.vF) + Math.abs(b.vF)) * 0.5 * h / 1000;
      if (Math.hypot(b.x - a.x, b.z - a.z) > Math.max(6, reach * 1.6 + 2)) {
        // Sprung (Rückholung/Respawn): nicht durch die Strecke gleiten
        const p0 = t < 0.5 ? a : b; v.x = p0.x; v.y = p0.y; v.z = p0.z; v.yaw = p0.yaw;
      } else {
        // kubischer Hermite-Verlauf mit der Fahrtrichtung als Tangente: Kurven werden nicht abgeschnitten
        const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        const la = a.vF * h / 1000, lb = b.vF * h / 1000;
        v.x = h00 * a.x + h10 * Math.sin(a.yaw) * la + h01 * b.x + h11 * Math.sin(b.yaw) * lb;
        v.z = h00 * a.z + h10 * Math.cos(a.yaw) * la + h01 * b.z + h11 * Math.cos(b.yaw) * lb;
        v.y = a.y + (b.y - a.y) * t;
        let dy = b.yaw - a.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        v.yaw = a.yaw + dy * t;
      }
    }
    const s = t < 0.5 ? a : b;
    v.prev.x = v.x; v.prev.y = v.y; v.prev.z = v.z; v.prev.yaw = v.yaw;
    v.vF = s.vF; v.vx = Math.sin(v.yaw) * s.vF; v.vz = Math.cos(v.yaw) * s.vF;
    v.dist = a.dist + (b.dist - a.dist) * t;
    v.s = wrapS(v.dist, G.track.L);
    v.grounded = !!(s.fl & 1); v.sliding = !!(s.fl & 2);
    const loc = G.track.locate(v.x, v.z, v.hint >= 0 ? v.hint : Math.floor(v.s / G.track.ds) % G.track.n, v.loc);
    v.hint = loc.i;
    const sf = G.track.surface(loc, v.surf);
    v.nx = sf.nx; v.ny = sf.ny; v.nz = sf.nz;
    v.lap = Math.max(1, Math.floor(v.dist / G.track.L) + 1);
    r.gone = performance.now() - (r.lastSeen || 0) > 8000;
  }
}

/* ── Rennende ── */
function checkEnd(dt) {
  const race = G.race;
  if (G.ended || race.phase !== 'race') return;
  const local = race.local;
  if (G.mode !== 'multi') {
    if (local.finished) { G.endT = (G.endT ?? 2.6) - dt; if (G.endT <= 0) endRace(); }
    return;
  }
  const active = race.racers.filter(r => !r.gone);
  const first = Math.min(...race.racers.filter(r => r.finished).map(r => r.finishT), Infinity);
  if (active.every(r => r.finished) || (Number.isFinite(first) && race.t - first > 40)) {
    if (net.isHost) net.send('end', {});
    G.endT = (G.endT ?? 2.5) - dt;
    if (G.endT <= 0) endRace();
  }
}
function endRace() {
  if (!G || G.ended) return;
  G.ended = true;
  const local = G.race.local;
  const info = G.finishInfo || {};
  const res = G.race.results();
  const t = local.finished ? local.finishT : null;
  $('#resTitle').textContent = G.mode === 'multi' ? (res[0] && res[0].id === local.id ? 'Sieg!' : `Platz ${res.find(r => r.id === local.id)?.rank}`) : info.improved ? 'Neue Bestzeit!' : 'Ziel';
  $('#resSub').textContent = `${G.mode === 'tt' ? `Time Trial ${G.period.name} · ` : ''}${G.track.biome.name} · ${G.track.kind === 'eight' ? 'Achterkurs' : 'Rundkurs'} · Strecke #${G.seed}`;
  $('#resTime').textContent = t != null ? formatTime(t) : '–';
  $('#resDelta').innerHTML = t != null && info.prev ? `<i class="${t <= info.prev ? 'good' : 'bad'}">${formatDelta(t - info.prev)}</i> zur bisherigen Bestzeit ${formatTime(info.prev)}` : (G.best && G.mode !== 'multi' ? `Bestzeit ${formatTime(G.best.time)}` : '');
  $('#resLaps').innerHTML = local.lapTimes.map((l, i) => `<li><span>Runde ${i + 1}</span><b>${formatTime(l)}</b></li>`).join('');
  $('#resList').innerHTML = G.mode === 'multi' ? res.map(r => `<li class="${r.id === local.id ? 'me' : ''}"><span class="r">${r.rank}</span><span class="d" style="background:${colorCss(r.color)}"></span><span class="n">${esc(r.name)}</span><span class="t">${r.finished ? formatTime(r.time) : 'nicht im Ziel'}</span></li>`).join('') : '';
  $('#resSolo').hidden = G.mode === 'multi';
  $('#resNew').hidden = G.mode !== 'solo';
  $('#resMulti').hidden = G.mode !== 'multi';
  $('#resHostBack').hidden = !(G.mode === 'multi' && net.isHost);
  $('#resWait').hidden = !(G.mode === 'multi' && !net.isHost);
  setTimeout(() => { $('#results').hidden = false; }, 250);
}

/* ════════════════════════ Hauptschleife ════════════════════════ */
let last = performance.now(), clock = 0;
const raceInput = { throttle: 0, steer: 0, respawn: false, analog: false };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now; clock += dt;
  const inp = input.read();
  if (!G) { renderPreview(dt, clock); return; }
  if (inp.pause && !G.ended) togglePause();
  if (inp.restart && G.mode !== 'multi' && !paused) { restartRun(); return; }
  const race = G.race;
  if (!paused) {
    raceInput.throttle = inp.throttle; raceInput.steer = inp.steer; raceInput.analog = inp.analog;
    raceInput.respawn = inp.respawn && race.phase === 'race';
    if (G.mode === 'multi' && G.startAt && race.phase === 'countdown') {
      // alle Geräte zählen gegen dieselbe Uhr (Host-Zeit)
      race.t = Math.max(-COUNTDOWN - 8, (net.hostNow() - G.startAt) / 1000);
    }
    G.acc += dt;
    let steps = 0;
    while (G.acc >= DT && steps < 10) {
      race.step(DT, raceInput);
      raceInput.respawn = false;
      if (race.phase === 'race' && !race.local.finished) G.recorder.push(DT, race.local.v);
      G.acc -= DT; steps++;
    }
    if (steps >= 10) G.acc = 0;
    if (G.mode === 'multi') { applyRemote(); sendPositions(dt); }
    handleEvents();
    checkEnd(dt);
    if (race.phase === 'countdown') {
      const n = Math.ceil(-race.t);
      if (n !== G.lastCount && n <= 3 && n >= 1) { G.lastCount = n; G.hud.countdown(n); audio.sfx('count', 0); }
      const lit = clamp(Math.floor((race.t + COUNTDOWN) / (COUNTDOWN / 5)) + 1, 0, 5);
      G.world.startLights.forEach((l, i) => l.material.color.setHex(i < lit ? 0xff3b3b : 0x2a2238));
    } else if (!G.lightsGreen) { G.lightsGreen = true; G.world.startLights.forEach(l => l.material.color.setHex(0x3ddc84)); }
  }
  render(dt, inp);
}

const S = {};
function render(dt, inp) {
  const race = G.race, alpha = paused ? 1 : clamp(G.acc / DT, 0, 1);
  const local = race.local;
  for (const r of race.racers) {
    const v = r.v, m = G.models.get(r.id);
    if (!m) continue;
    const lerpOn = r.owned;
    S.x = lerpOn ? v.prev.x + (v.x - v.prev.x) * alpha : v.x;
    S.y = lerpOn ? v.prev.y + (v.y - v.prev.y) * alpha : v.y;
    S.z = lerpOn ? v.prev.z + (v.z - v.prev.z) * alpha : v.z;
    let dy = v.yaw - v.prev.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    S.yaw = lerpOn ? v.prev.yaw + dy * alpha : v.yaw;
    S.nx = v.nx; S.ny = v.ny; S.nz = v.nz; S.grounded = v.grounded; S.vF = v.vF; S.steer = v.steerS || 0;
    S.accel = v.accelF; S.lat = v.latAcc; S.slip = 0; S.invuln = v.invulnT; S.time = clock;
    S.visible = !r.gone;
    m.update(S, dt);
    const tag = m.tag;
    if (tag && local && r !== local) { const dx = S.x - local.v.x, dz = S.z - local.v.z, d2 = dx * dx + dz * dz; tag.visible = d2 > 36 && d2 < 160 * 160; }
    const sf = v.surf;
    if (sf && sf.y != null && r === local) { m.placeShadow(S.x, Math.min(S.y, sf.y + 0.01), S.z, sf.nx, sf.ny, sf.nz, S.yaw, Math.max(0, S.y - sf.y)); m.shadow.visible = true; }
    else m.shadow.visible = false;
    if (!paused && r === local) G.fx.car(v, dt, 1.35);
  }
  // Geist der Bestzeit
  let ghostPos = null;
  if (G.ghost && G.ghostModel) {
    const g = G.ghost.sample(Math.max(0, race.t));
    G.ghostModel.root.visible = race.phase === 'race' && !g.done;
    if (G.ghostModel.root.visible) {
      const loc = G.track.locate(g.x, g.z, G.ghostHint ?? -1, G.ghostLoc || (G.ghostLoc = {}));
      G.ghostHint = loc.i;
      const sf = G.track.surface(loc, G.ghostSurf || (G.ghostSurf = {}));
      G.ghostModel.update({ x: g.x, y: g.y, z: g.z, yaw: g.yaw, nx: sf.nx, ny: sf.ny, nz: sf.nz, grounded: true, vF: g.vF, steer: 0 }, dt);
      ghostPos = g;
    }
  }
  if (!paused) G.fx.step(dt);
  const v = local.v;
  const cx = v.prev.x + (v.x - v.prev.x) * alpha, cy = v.prev.y + (v.y - v.prev.y) * alpha, cz = v.prev.z + (v.z - v.prev.z) * alpha;
  const mode = race.phase === 'countdown' ? 'intro' : local.finished ? 'orbit' : 'chase';
  const introT = race.phase === 'countdown' ? Math.max(0, (race.t + COUNTDOWN) / (COUNTDOWN - 0.4)) : 1;
  G.cam.update(dt, { x: cx, y: cy, z: cz, yaw: v.yaw, vx: v.vx, vz: v.vz, grounded: v.grounded, s: v.s, hint: v.hint, boost: false, reverse: v.vF < -1 }, mode, introT, inp.lookBack && race.phase === 'race');
  G.world.update(dt, clock, { x: cx, y: cy, z: cz });
  audio.update(v, race.phase === 'race' && !paused);
  G.hud.update(dt, race, local, ghostPos);
  renderer.render(scene, G.cam.camera);
  adaptResolution(dt);
}

function adaptResolution(dt) {
  if (paused) return;
  G.frameTimes.push(dt);
  G.perfT += dt;
  if (G.perfT < 2.5) return;
  const avg = G.frameTimes.reduce((a, b) => a + b, 0) / G.frameTimes.length;
  G.frameTimes.length = 0; G.perfT = 0;
  const minR = 0.6, maxR = Math.min(window.devicePixelRatio || 1, pixelCap);
  let next = pixelRatio;
  if (avg > 1 / 40 && pixelRatio > minR) next = Math.max(minR, pixelRatio - 0.15);
  else if (avg < 1 / 75 && pixelRatio < maxR) next = Math.min(maxR, pixelRatio + 0.1);
  if (Math.abs(next - pixelRatio) > 0.01) { pixelRatio = next; renderer.setPixelRatio(pixelRatio); resize(); }
}

function togglePause(force) {
  if (!G) return;
  if (G.mode === 'multi') { $('#pause').hidden = !$('#pause').hidden; paused = false; $('#pauseRestart').hidden = true; return; }
  paused = force != null ? force : !paused;
  $('#pause').hidden = !paused;
  $('#pauseRestart').hidden = false;
  if (paused) audio.stopAll();
}

/* ════════════════════════ Online-Lobby ════════════════════════ */
const lobbyCfg = { difficulty: 1, length: 1, layout: 'auto', biome: 'auto', seed: randomSeed() };
function identity() { return { name: displayName(), color: profile.color, type: 'racer', avatar: (window.SpioniroAccount && window.SpioniroAccount.getAvatar && window.SpioniroAccount.getAvatar()) || '' }; }
function identityChanged() { if (net.code) net.update(identity()); }

async function createLobby() {
  try {
    loading(true, 'Lobby wird erstellt …');
    Object.assign(lobbyCfg, { difficulty: raceCfg.difficulty, length: raceCfg.length, layout: raceCfg.layout, biome: raceCfg.biome, seed: randomSeed() });
    await net.create(identity(), { ...lobbyCfg });
    loading(false);
    enterLobby();
  } catch (e) { loading(false); toast(e.message || 'Lobby konnte nicht erstellt werden.'); }
}
async function joinLobby(code) {
  if (!/^[A-Z2-9]{6}$/i.test(code)) { toast('Bitte einen 6-stelligen Code eingeben.'); return; }
  try {
    loading(true, 'Lobby wird gesucht …');
    await net.join(code, identity());
    loading(false);
    enterLobby();
  } catch (e) { loading(false); toast(e.message || 'Beitritt fehlgeschlagen.'); }
}
function enterLobby() {
  $('#results').hidden = true;
  renderCarPicker('#lobbyCar');
  net.update({ ready: false });
  show('lobby');
  renderLobby();
}
function renderLobby() {
  if (screen !== 'lobby') return;
  $('#lobbyCode').textContent = net.code || '––––––';
  const host = net.isHost;
  const players = net.players;
  $('#lobbyPlayers').innerHTML = players.map(p => `<li class="${p.id === net.id ? 'me' : ''}">
      <span class="d" style="background:${colorCss(p.color)}"></span>
      <span class="n">${esc(p.name)}${p.id === net.hostId ? ' <em class="host">Host</em>' : ''}${p.id === net.id ? ' <em>Du</em>' : ''}</span>
      <span class="st ${p.id === net.hostId ? 'ok' : ''}">${p.id === net.hostId ? 'Host' : ''}</span>
      ${host && p.id !== net.id ? `<button type="button" class="kick" data-id="${esc(p.id)}" aria-label="Entfernen">×</button>` : ''}
    </li>`).join('');
  $$('#lobbyPlayers .kick').forEach(b => b.onclick = () => net.kick(b.dataset.id));
  $('#lobbyCount').textContent = `${players.length} Spieler`;
  renderRaceSettings($('#lobbyRace'), lobbyCfg, () => { net.setSettings({ ...lobbyCfg }); renderLobby(); }, host);
  $('#lobbyHostHint').hidden = host;
  $('#lobbyReroll').hidden = !host;
  $('#lobbyStart').hidden = !host;
  $('#lobbyStart').disabled = !host;
  $('#lobbyStart').textContent = 'Rennen starten';
  refreshTrackPreview(lobbyCfg, lobbyCfg.seed, '#lobbyTrack');
}
const GO_DELAY = 7000;    // ms zwischen Startsignal und „LOS“ (Aufbau ≈ 3 s + Countdown)
function hostStart() {
  if (!net.isHost) return;
  const seed = lobbyCfg.seed || randomSeed();
  const roster = net.players.map(p => ({ id: p.id, name: p.name, color: p.color }));
  const settings = { ...lobbyCfg };
  const track = buildTrack({ seed, difficulty: settings.difficulty, length: settings.length, layout: settings.layout, biome: settings.biome });
  // Alle starten zur selben Zeit: `at` ist der Moment von „LOS“ auf der Uhr des Hosts (jedes Gerät baut die Strecke bis dahin auf)
  const payload = { seed, settings, roster, sig: track.signature, host: net.id, at: net.hostNow() + GO_DELAY };
  net.start(payload);
  // „go“ geht über einen Kanal ohne Quittung: zweimal nachsenden (Empfänger ignorieren Duplikate)
  setTimeout(() => net.start(payload), 450); setTimeout(() => net.start(payload), 1300);
  startMulti(payload);
  lobbyCfg.seed = randomSeed();
  net.setSettings({ ...lobbyCfg });
}
let lastGo = null;
async function startMulti(p) {
  if (!p || !p.roster) return;
  const key = p.seed + ':' + (p.at || 0);
  if (lastGo === key) return;                 // Duplikat des Startsignals
  lastGo = key;
  audio.unlock();
  // Ohne abgeglichene Uhr oder bei unplausibler Startzeit lokal zählen statt gegen eine falsche Uhr
  const wait = p.at ? p.at - net.hostNow() : NaN;
  const startAt = net.clockReady && wait > -20000 && wait < 20000 ? p.at : null;
  await startRun({ seed: p.seed, cfg: p.settings, mode: 'multi', roster: p.roster, sig: p.sig, startAt });
}

/* ════════════════════════ Einstellungen ════════════════════════ */
function openSettings() {
  const d = $('#settings');
  d.hidden = false;
  segOptions(d.querySelector('[data-pref="quality"]'), [['auto', 'Auto'], ['high', 'Hoch'], ['medium', 'Mittel'], ['low', 'Niedrig']], prefs.quality, v => { prefs.quality = v; LS.set('trnextPrefs', prefs); openSettings(); toast('Gilt ab dem nächsten Rennen.'); });
  segOptions(d.querySelector('[data-pref="camera"]'), [['near', 'Nah'], ['normal', 'Normal'], ['far', 'Weit']], prefs.camera, v => { prefs.camera = v; LS.set('trnextPrefs', prefs); if (G) G.cam.setPreset(v); openSettings(); });
  segOptions(d.querySelector('[data-pref="ghost"]'), [['1', 'An'], ['0', 'Aus']], prefs.ghost ? '1' : '0', v => { prefs.ghost = v === '1'; LS.set('trnextPrefs', prefs); openSettings(); });
  segOptions(d.querySelector('[data-pref="autoGas"]'), [['1', 'An'], ['0', 'Aus']], prefs.autoGas ? '1' : '0', v => { prefs.autoGas = v === '1'; input.setAutoGas(prefs.autoGas); LS.set('trnextPrefs', prefs); $('#touchGas').hidden = prefs.autoGas; openSettings(); });
  segOptions(d.querySelector('[data-pref="names"]'), [['1', 'An'], ['0', 'Aus']], prefs.names ? '1' : '0', v => { prefs.names = v === '1'; LS.set('trnextPrefs', prefs); openSettings(); });
  const vol = d.querySelector('#prefVolume');
  vol.value = Math.round(audio.getVolume() * 100); const volFill = () => vol.style.setProperty('--val', vol.value + '%'); volFill();
  vol.oninput = () => { volFill(); audio.setVolume(vol.value / 100); };
  const keys = input.keys();
  d.querySelector('#prefKeys').innerHTML = Object.keys(ACTIONS).map(a => `<div class="keyrow"><span>${esc(ACTIONS[a])}</span><button type="button" class="keybtn" data-a="${a}">${(keys[a] || []).map(keyLabel).map(esc).join(' / ') || '–'}</button></div>`).join('');
  d.querySelectorAll('.keybtn').forEach(b => b.onclick = () => {
    b.textContent = 'Taste drücken …'; b.classList.add('is-wait');
    const h = e => { e.preventDefault(); e.stopPropagation(); window.removeEventListener('keydown', h, true); if (e.code !== 'Escape') input.setKey(b.dataset.a, e.code, 0); openSettings(); };
    window.addEventListener('keydown', h, true);
  });
}

/* ════════════════════════ Verkabelung ════════════════════════ */
function wire() {
  document.body.classList.toggle('touch', isTouch);
  $('#btnTT').onclick = () => { audio.unlock(); show('tt'); };
  $('#btnSolo').onclick = () => { audio.unlock(); setupScreen(); };
  $('#btnCreate').onclick = () => { audio.unlock(); createLobby(); };
  const code = $('#joinCode');
  code.oninput = () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); };
  $('#btnJoin').onclick = () => { audio.unlock(); joinLobby(code.value); };
  code.onkeydown = e => { if (e.key === 'Enter') { audio.unlock(); joinLobby(code.value); } };
  $('#ttBack').onclick = () => show('home');
  $('#setupBack').onclick = () => show('home');
  $('#setupReroll').onclick = () => { previewSeed = randomSeed(); refreshTrackPreview(); };
  $('#setupStart').onclick = () => startRun({ seed: previewSeed, cfg: { ...raceCfg }, mode: 'solo' });
  $('#lobbyLeave').onclick = async () => { await net.leave(); show('home'); };
  $('#lobbyStart').onclick = hostStart;
  $('#lobbyReroll').onclick = () => { lobbyCfg.seed = randomSeed(); net.setSettings({ ...lobbyCfg }); renderLobby(); };
  $('#lobbyCode').onclick = () => { try { navigator.clipboard.writeText(net.code); toast('Code kopiert.'); } catch (_) {} };
  $('#btnSettings').onclick = openSettings;
  $('#settingsClose').onclick = () => { $('#settings').hidden = true; };
  $('#settings').addEventListener('click', e => { if (e.target.id === 'settings') $('#settings').hidden = true; });
  $('#btnPause').onclick = () => togglePause();
  $('#pauseResume').onclick = () => togglePause(false);
  $('#pauseSettings').onclick = openSettings;
  $('#pauseRestart').onclick = () => restartRun();
  $('#pauseLeave').onclick = () => { const mode = G && G.mode; teardownRace(); paused = false; if (mode === 'multi') enterLobby(); else show(mode === 'tt' ? 'tt' : 'setup'); };
  $('#resAgain').onclick = () => restartRun();
  $('#resNew').onclick = () => { const cfg = G.cfg; previewSeed = randomSeed(); startRun({ seed: previewSeed, cfg, mode: 'solo' }); };
  $('#resMenu').onclick = () => { const mode = G && G.mode; $('#results').hidden = true; teardownRace(); if (mode === 'tt') show('tt'); else setupScreen(); };
  $('#resHostBack').onclick = () => { net.send('lobby', {}); $('#results').hidden = true; teardownRace(); enterLobby(); };
  $('#resLeave').onclick = async () => { $('#results').hidden = true; teardownRace(); await net.leave(); show('home'); };
  for (const [id, a] of [['touchGas', 'gas'], ['touchBrake', 'brake'], ['touchRespawn', 'respawn'], ['touchRestart', 'restart']]) input.bindTouch($('#' + id), a);
  input.bindStick($('#touchStickZone'), $('#touchStick'), $('#touchKnob'));
  document.addEventListener('visibilitychange', () => { if (document.hidden && G && G.mode !== 'multi' && !G.ended) togglePause(true); });
  window.addEventListener('beforeunload', () => { if (net.code) net.leave(); });
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => { if (screen === 'setup') renderCarPicker('#setupCar'); identityChanged(); });
}

window.__trn = { G: null, renderer, startRun, buildTrack, show, prefs, raceCfg };

wire();
show('home');
resize();
requestAnimationFrame(frame);
if (params.get('autostart') === '1') {
  const cfg = { ...raceCfg };
  for (const k of ['difficulty', 'length']) if (params.get(k) != null) cfg[k] = Number(params.get(k));
  for (const k of ['layout', 'biome']) if (params.get(k)) cfg[k] = params.get(k);
  startRun({ seed: Number(params.get('seed')) || previewSeed, cfg, mode: 'solo' });
}
