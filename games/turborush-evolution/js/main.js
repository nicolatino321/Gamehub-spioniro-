/**
 * main.js – Turbo Rush Evolution: Bildschirme, Rennablauf, Darstellung.
 * Einstieg als ES-Modul (kein Build). THREE r128 liegt global vor.
 */
import { buildTrack, FLAG } from './track/trackModel.js';
import { BIOMES } from './track/biomes.js';
import { buildTerrain } from './track/terrain.js';
import { createRace, COUNTDOWN } from './race.js';
import { DT } from './physics/vehicle.js';
import { CAR_TYPES, CAR_COLORS, carType } from './physics/cars.js';
import { ITEMS } from './items/items.js';
import { buildWorld } from './render/world.js';
import { createCarModel } from './render/carModel.js';
import { createFx } from './render/fx.js';
import { createChaseCamera } from './render/camera.js';
import { createHud, drawTrack, itemIcon, colorCss, formatTime } from './hud.js';
import { createInput, ACTIONS, keyLabel } from './input.js';
import { createAudio } from './audio.js';
import { createNet } from './net.js';
import { randomSeed, wrapS, clamp, mulberry32 } from './core/util.js';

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
const prefs = LS.get('trevoPrefs', { quality: 'auto', camera: 'normal', autoGas: isTouch, names: true, touchSize: 1 });
const profile = LS.get('trevoProfile', { name: '', type: 'hatch', color: 5 });
const raceCfg = LS.get('trevoRace', { difficulty: 1, length: 1, layout: 'auto', biome: 'auto', bots: 7, items: 'normal', shortcuts: 0 });
// Entfernte Landschaften (z. B. die frühere Sonnenküste) aus alten Einstellungen auf Zufall setzen
if (raceCfg.biome !== 'auto' && !BIOMES[raceCfg.biome]) raceCfg.biome = 'auto';
// „Sehr lang“ und der Achterkurs als eigene Streckenart sind entfallen (19.11.2026)
if (!(raceCfg.length >= 0 && raceCfg.length <= 2)) raceCfg.length = 2;
raceCfg.layout = 'auto';
/** Strecke aus den Renneinstellungen (ein Ort für alle Aufrufer → Mehrspieler bleibt gleich). */
const trackFor = (seed, cfg) => buildTrack({ seed, difficulty: cfg.difficulty, length: cfg.length, layout: cfg.layout || 'auto', biome: cfg.biome, shortcuts: false });   // Abkürzungen sind vorerst abgeschaltet
if (params.get('quality')) prefs.quality = params.get('quality');

function qualityLevel() {
  if (prefs.quality !== 'auto') return prefs.quality;
  const mem = navigator.deviceMemory || 4;
  // window.screen ausdrücklich: weiter unten gibt es eine Variable `screen` (aktueller Bildschirm), die hier noch nicht existiert –
  // ohne window. brach der Start auf allen Touch-Geräten ab („Cannot access 'screen' before initialization“)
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
let pixelCap = qualityLevel() === 'high' ? 2 : qualityLevel() === 'medium' ? 1.5 : 1;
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
const GO_DELAY = 7000;    // ms zwischen Startsignal und „LOS“ (Aufbau ≈ 3 s + Countdown 3,6 s)
const net = createNet({
  onPlayers: renderLobby, onSettings: s => { Object.assign(lobbyCfg, s); renderLobby(); }, onGo: p => startMulti(p),
  onEvent: onNetEvent, onStatus: st => { if (lobbyUi) lobbyUi.status(st === 'offline' ? 'Verbindung unterbrochen – verbinde neu …' : '', st === 'offline'); if (st === 'offline') toast('Verbindung unterbrochen – verbinde neu …'); },
  onKicked: () => { toast('Du wurdest aus der Lobby entfernt.'); teardownRace(); show('home'); },
  onHostChange: () => renderLobby(),
});

/* ════════════════════════ Bildschirme ════════════════════════ */
let screen = 'home';
function show(name) {
  screen = name;
  $$('.mp-screen').forEach(s => s.hidden = s.dataset.screen !== name);
  document.body.dataset.screen = name;
  document.body.classList.toggle('in-race', name === 'race');
  document.body.classList.toggle('in-game', name === 'race');
  $('#app').dataset.screen = name;
  if (name === 'home' && startMenu) { startMenu.reset(); setupOpen = false; }
  if (name === 'lobby') ensurePreview(); else stopPreview();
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

/* ════════════════════════ Fahrzeug-/Streckenauswahl ════════════════════════ */
const BOT_NAMES = ['Mila', 'Jonas', 'Ava', 'Lenny', 'Kaja', 'Theo', 'Romy', 'Finn', 'Ida', 'Oskar', 'Nele', 'Bruno'];
let previewSeed = Number(params.get('seed')) || randomSeed();

function renderCarPicker(container) {
  const host = $(container);
  if (!host) return;
  host.querySelector('.car-types').innerHTML = CAR_TYPES.map(c => `<button type="button" class="car-type${c.id === profile.type ? ' is-on' : ''}" data-type="${c.id}"><b>${esc(c.name)}</b><small>${esc(c.kind)}</small></button>`).join('');
  host.querySelector('.car-colors').innerHTML = CAR_COLORS.map((c, i) => `<button type="button" class="swatch${i === profile.color ? ' is-on' : ''}" data-color="${i}" style="--sw:${colorCss(i)}" aria-label="${esc(c.name)}" title="${esc(c.name)}"></button>`).join('');
  host.querySelectorAll('.car-type').forEach(b => b.onclick = () => { profile.type = b.dataset.type; LS.set('trevoProfile', profile); renderCarPicker(container); updatePreviewCar(); identityChanged(); });
  host.querySelectorAll('.swatch').forEach(b => b.onclick = () => { profile.color = Number(b.dataset.color); LS.set('trevoProfile', profile); renderCarPicker(container); updatePreviewCar(); identityChanged(); });
}

function segOptions(el, opts, value, onPick, disabled = false) {
  el.innerHTML = opts.map(([v, label]) => `<button type="button" class="seg-btn${String(v) === String(value) ? ' is-on' : ''}" data-v="${v}"${disabled ? ' disabled' : ''}>${esc(label)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => onPick(b.dataset.v));
}

const OPT = {
  difficulty: [[0, 'Leicht'], [1, 'Mittel'], [2, 'Schwer'], [3, 'Extrem']],
  length: [[0, 'Kurz'], [1, 'Mittel'], [2, 'Lang']],
  biome: [['auto', 'Zufall'], ...Object.values(BIOMES).map(b => [b.id, b.name])],
  items: [['normal', 'Normal'], ['chaos', 'Chaos'], ['off', 'Aus']],
  bots: [[0, '0'], [3, '3'], [5, '5'], [7, '7'], [9, '9'], [11, '11']],
};

/* Solo-Einrichtung liegt in der Startkarte (SpioniroStartMenu „setup“), die Lobby ist eine eigene Ansicht */
let setupOpen = false;
function setupScreen() {
  show('home');
  startMenu.showSetup(true);
  openSetup();
}
function openSetup() {
  setupOpen = true;
  renderSolo();
  requestAnimationFrame(() => { ensurePreview(); refreshTrackPreview(); });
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
    try { track = trackFor(seed, cfg); } catch (e) { console.error(e); return; }
    const c = box.querySelector('canvas');
    const dpr = window.devicePixelRatio || 1;
    c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
    const x = c.getContext('2d');
    x.clearRect(0, 0, c.width, c.height);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < track.n; i++) { minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]); minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]); }
    const pad = 18 * dpr, sc = Math.min((c.width - pad * 2) / (maxX - minX), (c.height - pad * 2) / (maxZ - minZ));
    drawTrack(x, track, sc, (c.width - (maxX - minX) * sc) / 2 - minX * sc, (c.height - (maxZ - minZ) * sc) / 2 - minZ * sc, dpr, { features: true, width: 10 });
    box.querySelector('.track-info').innerHTML = trackInfoHtml(track);
    box.querySelector('.track-seed').textContent = '#' + seed;
    box.dataset.drawn = key;
  }, 60);
}

function trackFacts(track) {
  const f = track.features;
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < track.n; i++) { hMin = Math.min(hMin, track.h[i]); hMax = Math.max(hMax, track.h[i]); }
  const items = [
    [track.kind === 'eight' ? 'Achterkurs mit Brückenkreuzung' : f.crossings.length ? `Rundkurs mit ${f.crossings.length === 1 ? 'Kreuzung' : '2 Kreuzungen'}` : 'Rundkurs', 'route'],
    [`${(track.L / 1000).toFixed(2).replace('.', ',')} km · ${track.laps} Runden`, 'flag'],
    [`${Math.round(hMax - hMin)} m Höhenunterschied`, 'mountain'],
  ];
  const cnt = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : null;
  const extra = [cnt(f.jumps.length, 'Sprungschanze', 'Sprungschanzen'), cnt(f.tunnels.length, 'Tunnel', 'Tunnel'),
    cnt(f.bridges.filter(b => !b.overpass).length, 'Talbrücke', 'Talbrücken'), cnt(f.banked.length, 'Steilkurve', 'Steilkurven'),
    cnt(f.crests.length, 'Kuppe', 'Kuppen'), cnt(f.rollers.length, 'Buckelpiste', 'Buckelpisten'), cnt(f.shortcuts.length, 'Abkürzung', 'Abkürzungen'),
    cnt(f.boosts.length, 'Boost-Feld', 'Boost-Felder')].filter(Boolean);
  return { items, extra };
}
function trackInfoHtml(track) {
  const { items, extra } = trackFacts(track);
  return `<div class="ti-biome">${esc(track.biome.name)}</div><ul>${items.map(([t]) => `<li>${esc(t)}</li>`).join('')}</ul><div class="ti-tags">${extra.map(t => `<span>${esc(t)}</span>`).join('')}</div>`;
}

/* ── 3D-Vorschau des Autos ── */
let PV = null;
function ensurePreview() {
  const c = $(screen === 'lobby' ? '#lobbyCarCanvas' : '#setupCarCanvas');
  if (screen !== 'lobby' && !setupOpen) return;
  if (!c) return;
  if (PV && PV.canvas !== c) stopPreview(true);
  if (!PV) {
    const r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const s = new THREE.Scene();
    s.add(new THREE.HemisphereLight(0xeaf3ff, 0x6b5a7a, 0.9));
    const d = new THREE.DirectionalLight(0xffffff, 1.0); d.position.set(4, 7, 5); s.add(d);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.25, 48), new THREE.MeshLambertMaterial({ color: 0x3d2f73 }));
    disc.position.y = -0.13; s.add(disc);
    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    cam.position.set(6.2, 3.1, 7.2); cam.lookAt(0, 0.7, 0);
    PV = { r, s, cam, canvas: c, car: null, ang: 0.6 };
  }
  updatePreviewCar();
  PV.active = true;
}
function updatePreviewCar() {
  if (!PV) return;
  if (PV.car) { PV.s.remove(PV.car.root); PV.car.dispose(); }
  PV.car = createCarModel(profile.type, CAR_COLORS[profile.color].hex, {});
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
  PV.car.root.rotation.y = PV.ang;
  PV.car.update({ x: 0, y: 0, z: 0, yaw: 0, nx: 0, ny: 1, nz: 0, grounded: true, vF: 3, steer: Math.sin(t * 0.8) * 0.6, drift: { on: false } }, dt, t);
  PV.car.root.position.set(0, 0, 0);
  PV.car.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), PV.ang);
  PV.r.render(PV.s, PV.cam);
}


/* ════════════════════════ Rennen ════════════════════════ */
let G = null;          // laufendes Rennen
let paused = false;

function entrantColors(taken, k) {
  for (let i = 0; i < CAR_COLORS.length; i++) {
    const c = (k * 5 + i * 7 + 3) % CAR_COLORS.length;
    if (!taken.has(c)) { taken.add(c); return c; }
  }
  return k % CAR_COLORS.length;
}

function soloEntrants(cfg, seed) {
  const rng = mulberry32(seed ^ 0xa11ce);
  const me = { id: 'me', name: displayName(), type: profile.type, color: profile.color, bot: false, owned: true };
  const taken = new Set([profile.color]);
  const bots = [];
  const names = BOT_NAMES.slice().sort(() => rng() - 0.5);
  for (let k = 0; k < cfg.bots; k++) bots.push({ id: 'bot' + k, name: names[k % names.length], type: CAR_TYPES[Math.floor(rng() * CAR_TYPES.length)].id, color: entrantColors(taken, k), bot: true, owned: true });
  const list = bots.slice();
  const slot = Math.min(list.length, Math.floor((cfg.bots + 1) * 0.6));
  list.splice(slot, 0, me);
  return list;
}

async function startSolo(seed = previewSeed, cfg = raceCfg) {
  audio.unlock();
  await buildRace({ seed, cfg, entrants: soloEntrants(cfg, seed), localId: 'me', mode: 'solo' });
}

function nextFrame() { return new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); }

async function buildRace({ seed, cfg, entrants, localId, mode, sig = null, startAt = null }) {
  teardownRace();
  loading(true, 'Strecke wird generiert …');
  await nextFrame();
  const t0 = performance.now();
  const q = qualityLevel();
  const track = trackFor(seed, cfg);
  if (sig && sig !== track.signature) toast('Achtung: Diese Strecke weicht von der des Hosts ab (andere Version?).', 5000);
  loading(true, `${track.biome.name} wird gestaltet …`);
  await nextFrame();
  const terrain = buildTerrain(track, q);
  // Gelände ist neben offenen Seiten (Auslauf, Abkürzung) Fahrfläche
  track.setGround(terrain);
  loading(true, 'Welt wird aufgebaut …');
  await nextFrame();
  const fxEvents = [];
  const race = createRace({
    track, entrants, itemsMode: cfg.items, seed, localId,
    emit: (type, payload) => { if (mode === 'multi') net.send(type, payload); },
    fx: e => fxEvents.push(e),
  });
  const world = buildWorld(scene, track, terrain, { quality: q, boxes: race.items.boxes });
  renderer.shadowMap.enabled = q === 'high';
  const models = new Map();
  for (const r of race.racers) {
    const m = createCarModel(r.type, CAR_COLORS[r.color].hex, { shadows: q === 'high', name: r.id !== localId && prefs.names ? r.name : '', nameColor: colorCss(r.color) });
    scene.add(m.root); scene.add(m.shadow);
    models.set(r.id, m);
  }
  const cam = createChaseCamera(track, window.innerWidth / window.innerHeight);
  cam.setPreset(prefs.camera);
  const fx = createFx(scene, q);
  const hud = createHud($('#hud'), track);
  G = {
    track, terrain, race, world, models, cam, fx, hud, mode, localId, cfg, seed, fxEvents,
    entities: new Map(), acc: 0, time: 0, lastCount: null, ended: false, endT: null, sendAcc: 0,
    remote: new Map(), rclock: new Map(), startAt, q, frameTimes: [], perfT: 0, resultsShown: false,
  };
  G.fx.resize(window.innerHeight * pixelRatio);
  resize();
  console.info(`[evo] Strecke ${track.signature} (${track.kind}, ${track.biome.id}, ${Math.round(track.L)} m) in ${Math.round(performance.now() - t0)} ms`);
  // Intro-Meldung
  const facts = trackFacts(track);
  $('#introTitle').textContent = track.biome.name;
  $('#introSub').textContent = [facts.items[0][0], facts.items[1][0], ...facts.extra.slice(0, 3)].join(' · ');
  $('#intro').classList.add('is-on');
  setTimeout(() => $('#intro').classList.remove('is-on'), 3200);
  $('#touch').hidden = !isTouch;
  syncRocketGas(true);
  loading(false);
  paused = false;
  show('race');
  input.clear();
  window.__evo.G = G;
}

function teardownRace() {
  if (!G) return;
  audio.stopAll();
  for (const m of G.models.values()) m.dispose();
  for (const e of G.entities.values()) { scene.remove(e.obj); }
  G.world.dispose();
  G.fx.dispose();
  G.race.items.dispose();
  G = null;
  window.__evo.G = null;
  $('#pause').hidden = true;
  $('#hudDanger').classList.remove('is-on');
}

/* ── Ereignisse → Effekte, Ton, Meldungen ── */
function handleVehicleEvents() {
  const local = G.race.local;
  for (const r of G.race.racers) {
    const v = r.v;
    if (!v.events.length) continue;
    const isMe = r === local;
    for (const e of v.events) {
      switch (e.type) {
        case 'land':
          if (e.air > 0.25) G.fx.puff(v.x, v.y, v.z, G.fx.dustColor(v.surfaceKind), isMe ? 18 : 8, 1.8);
          if (isMe) { audio.sfx('land', e.impact); G.cam.shake(Math.min(0.5, e.impact * 0.03)); if (e.air > 0.6) G.hud.message('', `${e.air.toFixed(1).replace('.', ',')} s Flug`, 0.9, 'small'); }
          break;
        case 'launch': if (isMe) audio.sfx('launch'); break;
        case 'wall':
          G.fx.burst(v.x, v.y + 0.6, v.z, 0xffd27a, isMe ? 14 : 6, 6, 0.7, 0.35);
          if (isMe) { audio.sfx('wall', e.impact); G.cam.shake(Math.min(0.35, e.impact * 0.025)); }
          break;
        case 'boost':
          if (isMe) {
            audio.sfx('boost');
            if (e.kind === 'rocket') { G.hud.message('Raketenstart!', '', 1.3, 'good'); audio.sfx('rocket'); }
            else if (e.kind === 'drift3') G.hud.message('', 'Ultra-Turbo', 0.8, 'small good');
          }
          break;
        case 'driftLevel': if (isMe) audio.sfx('drift', e.level); break;
        case 'spin': if (isMe) { audio.sfx('hit'); G.cam.shake(0.45); } G.fx.burst(v.x, v.y + 1, v.z, 0xffffff, 18, 7, 1.0, 0.6); break;
        case 'shieldPop': G.fx.burst(v.x, v.y + 1, v.z, 0x8fe3ff, 30, 9, 1.2, 0.6); if (isMe) audio.sfx('shield'); break;
        case 'respawn': if (isMe) { audio.sfx('respawn'); if (e.reason === 'stuck' || e.reason === 'offtrack') G.hud.message('Zurück auf die Strecke', '', 1.2, 'small'); } break;
        case 'bump': if (isMe) audio.sfx('bump'); break;
      }
    }
    v.events.length = 0;
  }
  for (const e of G.fxEvents) {
    const local2 = G.race.local;
    switch (e.type) {
      case 'box':
        G.fx.burst(e.b.x, e.b.y, e.b.z, 0x8fd8ff, 26, 8, 1.2, 0.5);
        if (e.racer === local2) audio.sfx('box');
        break;
      case 'use':
        if (e.racer === local2) audio.sfx(e.item === 'puck' ? 'puck' : e.item === 'oil' ? 'oil' : e.item === 'spring' ? 'spring' : e.item === 'beam' ? 'beam' : 'item');
        if (e.racer === local2 && (e.item === 'shield' || e.item === 'magnet')) G.hud.message('', ITEMS[e.item].name, 0.9, 'small');
        break;
      case 'spawn':
        if (e.e.type === 'beam' && local2 && e.e.target === local2.id) {
          G.hud.message('Orbitalstrahl!', 'Schutzblase hilft', 1.6, 'bad');
          $('#hudDanger').classList.add('is-on'); setTimeout(() => $('#hudDanger').classList.remove('is-on'), 2000);
        }
        if (e.e.type === 'drone' && local2 && e.e.target === local2.id) G.hud.message('', 'Suchdrohne im Anflug!', 1.4, 'small bad');
        break;
      case 'hit': {
        const victim = G.race.byId.get(e.victim);
        if (e.e) { const ent = G.entities.get(e.e.id); if (ent) { G.fx.burst(ent.obj.position.x, ent.obj.position.y, ent.obj.position.z, e.e.type === 'puck' ? 0x55c4ff : e.e.type === 'beam' ? 0xffd23f : 0xff8f3d, 30, 10, 1.4, 0.6); } }
        if (e.e && e.e.type === 'beam' && victim) G.fx.burst(victim.v.x, victim.v.y + 1, victim.v.z, 0xffd23f, 60, 14, 1.8, 0.8);
        if (victim === local2) {
          const by = e.e && G.race.byId.get(e.e.owner);
          if (e.affected === false) G.hud.message('Abgewehrt!', 'Die Schutzblase hat gehalten', 1.2, 'good');
          else G.hud.message('Getroffen!', by && by !== local2 ? `${ITEMS[e.e.type]?.name || 'Treffer'} von ${by.name}` : e.kind === 'bump' ? 'Vom Windmagnet geschubst' : '', 1.4, 'bad');
        } else if (e.e && local2 && e.e.owner === local2.id && victim) {
          G.hud.message('', `Treffer: ${victim.name}`, 1.0, 'small good');
        }
        break;
      }
      case 'bounce': break;
      case 'lap':
        if (e.racer === local2) {
          if (e.lap === G.race.laps) { G.hud.message('Letzte Runde!', '', 1.8, 'big'); audio.sfx('final'); }
          else { G.hud.message(`Runde ${e.lap}`, '', 1.2); audio.sfx('lap'); }
        }
        break;
      case 'finish':
        if (e.racer === local2) {
          audio.sfx('finish');
          G.hud.message('Ziel!', `Platz ${local2.rank} · ${formatTime(e.time)}`, 3.2, 'big good');
          if (window.SpioniroUI && window.SpioniroUI.confetti && local2.rank <= 3) try { window.SpioniroUI.confetti(); } catch (_) {}
        }
        break;
      case 'go':
        audio.sfx('count', 1); G.hud.countdown('LOS!'); setTimeout(() => G && G.hud.countdown(null), 700);
        syncRocketGas(false);
        if (G.race.rocket.result === 'early') G.hud.message('', 'Etwas zu früh – Gas erst bei „1“', 1.4, 'small');
        else if (G.race.rocket.result === 'late') G.hud.message('', 'Knapp zu spät für den Raketenstart', 1.4, 'small');
        break;
      case 'stall': G.hud.message('Frühstart!', 'Gas erst bei „1“ geben', 1.6, 'bad'); audio.sfx('stall'); break;
    }
  }
  G.fxEvents.length = 0;
}

/* ── Item-Darstellung ── */
const ENT_GEO = {};
function entityObject(e) {
  if (!ENT_GEO.puck) {
    ENT_GEO.puck = new THREE.CylinderGeometry(0.62, 0.62, 0.26, 20);
    ENT_GEO.ring = new THREE.TorusGeometry(0.66, 0.08, 6, 20);
    ENT_GEO.droneBody = new THREE.BoxGeometry(0.9, 0.36, 0.9);
    ENT_GEO.rotor = new THREE.CylinderGeometry(0.42, 0.42, 0.04, 12);
    ENT_GEO.light = new THREE.SphereGeometry(0.16, 8, 6);
    ENT_GEO.oil = new THREE.CircleGeometry(2.3, 24);
    ENT_GEO.beamRing = new THREE.TorusGeometry(3.2, 0.18, 6, 36);
    ENT_GEO.beam = new THREE.CylinderGeometry(1.6, 1.6, 90, 16, 1, true);
    ENT_GEO.mat = {
      puck: new THREE.MeshStandardMaterial({ color: 0x2b2733, roughness: 0.4, metalness: 0.4 }),
      puckGlow: new THREE.MeshBasicMaterial({ color: 0x55c4ff }),
      drone: new THREE.MeshStandardMaterial({ color: 0xe8573f, roughness: 0.4 }),
      rotor: new THREE.MeshBasicMaterial({ color: 0xc9ccd4, transparent: true, opacity: 0.5 }),
      light: new THREE.MeshBasicMaterial({ color: 0xffd23f }),
      oil: new THREE.MeshPhongMaterial({ color: 0x241d33, shininess: 140, specular: 0x9f8cff, transparent: true, opacity: 0.94, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      warn: new THREE.MeshBasicMaterial({ color: 0xff4d5e, transparent: true, opacity: 0.8 }),
      beam: new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    };
  }
  const M = ENT_GEO.mat;
  const g = new THREE.Group();
  if (e.type === 'puck') {
    g.add(new THREE.Mesh(ENT_GEO.puck, M.puck));
    const r = new THREE.Mesh(ENT_GEO.ring, M.puckGlow); r.rotation.x = Math.PI / 2; g.add(r);
  } else if (e.type === 'drone') {
    g.add(new THREE.Mesh(ENT_GEO.droneBody, M.drone));
    for (const [x, z] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { const r = new THREE.Mesh(ENT_GEO.rotor, M.rotor); r.position.set(x, 0.25, z); g.add(r); }
    const l = new THREE.Mesh(ENT_GEO.light, M.light); l.position.set(0, 0.25, 0.5); g.add(l);
  } else if (e.type === 'oil') {
    const m = new THREE.Mesh(ENT_GEO.oil, M.oil); m.rotation.x = -Math.PI / 2; m.renderOrder = 3; g.add(m);
    const up = new THREE.Vector3(e.nx || 0, e.ny || 1, e.nz || 0);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up.normalize());
    g.position.set(e.x, e.y + 0.05, e.z);
  } else if (e.type === 'beam') {
    const ring = new THREE.Mesh(ENT_GEO.beamRing, M.warn); ring.rotation.x = Math.PI / 2; g.add(ring);
    const beam = new THREE.Mesh(ENT_GEO.beam, M.beam.clone()); beam.position.y = 45; g.add(beam);
    g.userData.beam = beam; g.userData.ring = ring;
  }
  scene.add(g);
  return g;
}

function syncEntities(dt) {
  const ents = G.race.items.entities;
  for (const [id, rec] of G.entities) if (!ents.has(id)) { scene.remove(rec.obj); G.entities.delete(id); }
  for (const e of ents.values()) {
    let rec = G.entities.get(e.id);
    if (!rec) { rec = { obj: entityObject(e) }; G.entities.set(e.id, rec); }
    const o = rec.obj;
    if (e.type === 'puck') { o.position.set(e.x, e.y, e.z); o.rotation.y += dt * 12; G.fx.trail(e.x, e.y, e.z, 0x55c4ff, 0.9, 0.3); }
    else if (e.type === 'drone') {
      o.position.set(e.x, e.y, e.z);
      const f = G.track.frameAt(e.s); o.rotation.y = Math.atan2(f.tx, f.tz);
      o.children.forEach((c, i) => { if (i >= 1 && i <= 4) c.rotation.y += dt * 40; });
      G.fx.trail(e.x, e.y - 0.2, e.z, 0xff6a3a, 0.7, 0.3);
    } else if (e.type === 'beam') {
      o.position.set(e.x, e.y + 0.2, e.z);
      const t = e.life / e.delay;
      o.userData.ring.scale.setScalar(Math.max(0.3, 1.4 - t));
      o.userData.ring.material.opacity = 0.5 + Math.sin(e.life * 20) * 0.3;
      o.userData.beam.material.opacity = e.life >= e.delay ? Math.max(0, 0.9 - (e.life - e.delay) * 1.5) : 0.08 * t;
    }
  }
}

/* ── Mehrspieler: Positionen senden/empfangen ── */
function sendPositions(dt) {
  G.sendAcc += dt;
  // 15 Hz im Rennen; vor dem Start steht alles still – dann genügt ein seltenes Lebenszeichen
  if (G.sendAcc < (G.race.phase === 'countdown' ? 0.5 : 1 / 15)) return;
  G.sendAcc = 0;
  const c = [];
  for (const r of G.race.racers) {
    if (!r.owned) continue;
    const v = r.v;
    const fl = (v.grounded ? 1 : 0) | (v.boostT > 0 ? 2 : 0) | (v.shieldT > 0 ? 4 : 0) | (v.drift.on ? 8 : 0) | (v.spinT > 0 ? 16 : 0) | (v.magnetT > 0 ? 32 : 0) | (v.respawnT > 0 ? 64 : 0) | (r.finished ? 128 : 0) | (v.invulnT > 0 ? 256 : 0);
    c.push([r.id, +v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2), +v.yaw.toFixed(3), +v.vF.toFixed(1), +v.dist.toFixed(1), fl, v.drift.dir, v.drift.level, +Math.max(0, v.spinT).toFixed(2), +v.spinDur.toFixed(2), r.finished ? +r.finishT.toFixed(3) : 0]);
  }
  if (c.length) net.send('pos', { t: performance.now(), from: net.id, c });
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
      buf.push({ t: tl, x: row[1], y: row[2], z: row[3], yaw: row[4], vF: row[5], dist: row[6], fl: row[7], dd: row[8], dl: row[9], sp: row[10], sd: row[11] });
      // Zieleinlauf steckt zusätzlich in jedem Positionspaket (falls „finish“ verloren ging)
      if ((row[7] & 128) && row[12] > 0 && !r.finished) G.race.markFinished(r.id, row[12]);
      if (buf.length > 24) buf.shift();
      r.lastSeen = now;
    }
  } else if (type === 'box' || type === 'spawn' || type === 'hit') {
    G.race.items.applyRemote(type, p);
  } else if (type === 'finish') {
    G.race.markFinished(p.id, p.time);
  } else if (type === 'end') {
    endRace();
  } else if (type === 'lobby') {
    teardownRace(); enterLobby();
  }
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
    let a = buf[0], b = buf[0], t = 1;
    let x, y, z, yaw;
    if (renderT >= last.t) {
      // Daten fehlen: kurz in Fahrtrichtung weiterfahren, dann stehen bleiben (kein Wegdriften bei Funkloch)
      const ahead = Math.min(0.25, (renderT - last.t) / 1000);
      x = last.x + Math.sin(last.yaw) * last.vF * ahead; z = last.z + Math.cos(last.yaw) * last.vF * ahead; y = last.y; yaw = last.yaw;
      a = b = last; t = 1;
    } else if (renderT <= buf[0].t) {
      a = b = buf[0]; x = a.x; y = a.y; z = a.z; yaw = a.yaw;
    } else {
      for (let i = 0; i < buf.length - 1; i++) if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; b = buf[i + 1]; break; }
      const h = Math.max(1, b.t - a.t);
      t = clamp((renderT - a.t) / h, 0, 1);
      const reach = (Math.abs(a.vF) + Math.abs(b.vF)) * 0.5 * h / 1000;
      if (Math.hypot(b.x - a.x, b.z - a.z) > Math.max(6, reach * 1.6 + 2)) {
        // Sprung (Rückholung/Respawn): nicht durch die Strecke gleiten
        const p0 = t < 0.5 ? a : b; x = p0.x; y = p0.y; z = p0.z; yaw = p0.yaw;
      } else {
        // kubischer Hermite-Verlauf mit der Fahrtrichtung als Tangente: Kurven werden nicht abgeschnitten
        const t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
        const la = a.vF * h / 1000, lb = b.vF * h / 1000;
        x = h00 * a.x + h10 * Math.sin(a.yaw) * la + h01 * b.x + h11 * Math.sin(b.yaw) * lb;
        z = h00 * a.z + h10 * Math.cos(a.yaw) * la + h01 * b.z + h11 * Math.cos(b.yaw) * lb;
        y = a.y + (b.y - a.y) * t;
        let dy = b.yaw - a.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        yaw = a.yaw + dy * t;
      }
    }
    const v = r.v, s = t < 0.5 ? a : b;
    v.prev.x = v.x; v.prev.y = v.y; v.prev.z = v.z; v.prev.yaw = v.yaw;
    v.x = x; v.y = y; v.z = z; v.yaw = yaw;
    v.vF = s.vF; v.vx = Math.sin(yaw) * s.vF; v.vz = Math.cos(yaw) * s.vF; v.vy = 0;
    v.dist = a.dist + (b.dist - a.dist) * t;
    v.s = wrapS(v.dist, G.track.L);
    v.grounded = !!(s.fl & 1); v.boostT = s.fl & 2 ? 0.1 : 0; v.shieldT = s.fl & 4 ? 1 : 0;
    v.drift.on = !!(s.fl & 8); v.drift.dir = s.dd; v.drift.level = s.dl;
    // Karosseriewinkel entfernter Fahrer aus dem Drift-Flag (weich nachgeführt)
    v.slip += ((v.drift.on ? -v.drift.dir * 0.42 : 0) - (v.slip || 0)) * 0.25;
    v.spinT = s.sp; v.spinDur = s.sd; v.magnetT = s.fl & 32 ? 0.5 : 0; v.respawnT = s.fl & 64 ? 0.5 : 0; v.invulnT = s.fl & 256 ? 0.5 : 0;
    const loc = G.track.locate(x, z, v.hint >= 0 ? v.hint : Math.floor(v.s / G.track.ds) % G.track.n, v.loc);
    v.hint = loc.i;
    const sf = G.track.surface(loc, v.surf);
    v.nx = sf.nx; v.ny = sf.ny; v.nz = sf.nz;
    v.lap = Math.max(1, Math.floor(v.dist / G.track.L) + 1);
    // Verbindungsabbruch: nach 8 s ohne Daten ausblenden
    r.gone = performance.now() - (r.lastSeen || 0) > 8000;
  }
}

/* ── Rennende ── */
function checkEnd(dt) {
  const race = G.race;
  if (G.ended || race.phase !== 'race') return;
  const local = race.local;
  if (G.mode === 'solo') {
    if (local && local.finished) { G.endT = (G.endT ?? 4.2) - dt; if (G.endT <= 0) endRace(); }
  } else {
    const humans = race.racers.filter(r => r.human && !r.gone);
    const allDone = humans.every(r => r.finished);
    const first = race.firstFinishT;
    if (allDone || (first != null && race.t - first > 40)) {
      if (net.isHost) net.send('end', {});
      G.endT = (G.endT ?? 2.5) - dt;
      if (G.endT <= 0) endRace();
    }
  }
}

function endRace() {
  if (!G || G.ended) return;
  G.ended = true;
  const res = G.race.results();
  const local = G.race.local;
  $('#resTitle').textContent = local ? (res.find(x => x.id === local.id)?.rank === 1 ? 'Sieg!' : `Platz ${res.find(x => x.id === local.id)?.rank}`) : 'Ergebnis';
  $('#resSub').textContent = `${G.track.biome.name} · ${G.track.kind === 'eight' ? 'Achterkurs' : 'Rundkurs'} · Strecke #${G.seed}`;
  const best = res[0] ? res[0].time : 0;
  $('#resPodium').innerHTML = res.slice(0, 3).map(r => `<div class="pod pod-${r.rank}"><div class="pod-car" style="--c:${colorCss(r.color)}"></div><b>${esc(r.name)}</b><small>${r.est ? '≈ ' : ''}${formatTime(r.time)}</small><span class="pod-step">${r.rank}</span></div>`).join('');
  $('#resList').innerHTML = res.map(r => `<li class="${local && r.id === local.id ? 'me' : ''}"><span class="r">${r.rank}</span><span class="d" style="background:${colorCss(r.color)}"></span><span class="n">${esc(r.name)}${r.bot ? ' <em>Bot</em>' : ''}</span><span class="c">${esc(carType(r.type).name)}</span><span class="t">${r.rank === 1 ? formatTime(r.time) : '+' + (r.time - best).toFixed(2).replace('.', ',') + ' s'}${r.est ? ' *' : ''}</span></li>`).join('');
  $('#resSolo').hidden = G.mode !== 'solo';
  $('#resMulti').hidden = G.mode !== 'multi';
  $('#resHostBack').hidden = !(G.mode === 'multi' && net.isHost);
  $('#resWait').hidden = !(G.mode === 'multi' && !net.isHost);
  setTimeout(() => { $('#results').hidden = false; }, 300);
}

/** Touch: Im Countdown ist der Gas-Knopf auch mit Auto-Gas sichtbar (pulsiert) – damit klappt der Raketenstart auch am Handy. */
function syncRocketGas(countdown) {
  const b = $('#touchGas'); if (!b) return;
  b.hidden = !countdown && prefs.autoGas;
  b.classList.toggle('is-rocket', !!countdown);
}

/* ════════════════════════ Hauptschleife ════════════════════════ */
let last = performance.now(), clock = 0;
const raceInput = { throttle: 0, steer: 0, drift: false, useItem: false, itemBack: false, reset: false };

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now; clock += dt;
  const inp = input.read();
  if (!G) { renderPreview(dt, clock); return; }
  if (inp.pause && !G.ended) togglePause();
  const race = G.race;
  if (!paused) {
    raceInput.throttle = inp.throttle; raceInput.steer = inp.steer; raceInput.drift = inp.drift; raceInput.analog = inp.analog; raceInput.rocketGas = inp.gasManual;
    // Einmal-Aktionen merken, bis ein Physikschritt sie verarbeitet hat: Bei hoher
    // Bildrate (> 120 Hz) gibt es Bilder ohne Schritt – sonst ginge der Tastendruck verloren.
    if (inp.useItem) raceInput.useItem = true;
    if (inp.reset) raceInput.reset = true;
    raceInput.itemBack = inp.itemBack;
    if (race.local && race.local.finished) { raceInput.useItem = false; }
    if (G.mode === 'multi' && G.startAt && race.phase === 'countdown') {
      // alle Geräte zählen gegen dieselbe Uhr (Host-Zeit); vor dem Countdown wartet das Auto, danach läuft er im Takt
      race.t = Math.max(-COUNTDOWN - 8, (net.hostNow() - G.startAt) / 1000);
    }
    G.acc += dt;
    let steps = 0;
    while (G.acc >= DT && steps < 10) {
      race.step(DT, raceInput);
      raceInput.useItem = false; raceInput.reset = false;
      G.acc -= DT; steps++;
    }
    if (steps >= 10) G.acc = 0;
    if (G.mode === 'multi') { applyRemote(); sendPositions(dt); }
    handleVehicleEvents();
    checkEnd(dt);
    // Countdown
    if (race.phase === 'countdown') {
      const n = Math.ceil(-race.t);
      if (n !== G.lastCount && n <= 3 && n >= 1) { G.lastCount = n; G.hud.countdown(n); audio.sfx('count', 0); }
      const lit = clamp(Math.floor((race.t + 3.0) / 0.6) + 1, 0, 5);
      G.world.startLights.forEach((l, i) => l.material.color.setHex(i < lit ? 0xff3b3b : 0x2a2238));
    } else if (!G.lightsGreen) { G.lightsGreen = true; G.world.startLights.forEach(l => l.material.color.setHex(0x3ddc84)); }
  }
  render(dt, inp);
}

const tmpState = { drift: { on: false, dir: 0, level: 0 } };
function render(dt, inp) {
  const race = G.race, alpha = paused ? 1 : clamp(G.acc / DT, 0, 1);
  const local = race.local;
  for (const r of race.racers) {
    const v = r.v, m = G.models.get(r.id);
    if (!m) continue;
    const lerpOn = r.owned;
    const x = lerpOn ? v.prev.x + (v.x - v.prev.x) * alpha : v.x;
    const y = lerpOn ? v.prev.y + (v.y - v.prev.y) * alpha : v.y;
    const z = lerpOn ? v.prev.z + (v.z - v.prev.z) * alpha : v.z;
    let dy = v.yaw - v.prev.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    const yaw = lerpOn ? v.prev.yaw + dy * alpha : v.yaw;
    const S = tmpState;
    S.x = x; S.y = y; S.z = z; S.yaw = yaw; S.nx = v.nx; S.ny = v.ny; S.nz = v.nz; S.grounded = v.grounded;
    S.vF = v.vF; S.steer = v.steerS || 0; S.accel = v.accelF; S.lat = v.latAcc; S.drift = v.drift; S.spin = v.spinT; S.spinDur = v.spinDur;
    S.boost = v.boostT > 0; S.boostPower = v.boostP; S.shield = v.shieldT; S.invuln = v.invulnT;
    S.slip = v.slip || 0;
    S.visible = v.respawnT <= 0 && !r.gone;
    m.update(S, dt, clock);
    const tag = m.tag;
    if (tag && local && r !== local) { const dx = x - local.v.x, dz = z - local.v.z, d2 = dx * dx + dz * dz; tag.visible = d2 > 49 && d2 < 160 * 160; }
    // Schatten auf der Fahrbahn
    const sf = v.surf;
    if (sf && sf.y != null) { m.placeShadow(x, Math.min(y, sf.y + 0.01), z, sf.nx, sf.ny, sf.nz, yaw, Math.max(0, y - sf.y)); m.shadow.visible = S.visible; }
    if (!paused) G.fx.car(v, dt);
  }
  if (!paused) { syncEntities(dt); G.fx.step(dt); }
  // Kamera
  if (local) {
    const v = local.v;
    const cx = v.prev.x + (v.x - v.prev.x) * alpha, cy = v.prev.y + (v.y - v.prev.y) * alpha, cz = v.prev.z + (v.z - v.prev.z) * alpha;
    const mode = race.phase === 'countdown' ? 'intro' : local.finished ? 'orbit' : 'chase';
    const introT = race.phase === 'countdown' ? Math.max(0, (race.t + COUNTDOWN) / (COUNTDOWN - 0.5)) : 1;
    G.cam.update(dt, { x: cx, y: cy, z: cz, yaw: v.yaw, vx: v.vx, vz: v.vz, grounded: v.grounded, s: v.s, hint: v.hint, boost: v.boostT > 0, reverse: v.vF < -1 }, mode, introT, inp.lookBack && race.phase === 'race');
    G.world.update(dt, clock, { x: cx, y: cy, z: cz }, race.items.boxes);
    audio.update(v, race.phase === 'race' && !paused);
  }
  G.hud.update(dt, race, local, clock);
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
  const minR = 0.6;
  let next = pixelRatio;
  if (avg > 1 / 40 && pixelRatio > minR) next = Math.max(minR, pixelRatio - 0.15);
  else if (avg < 1 / 75 && pixelRatio < Math.min(window.devicePixelRatio || 1, pixelCap)) next = Math.min(Math.min(window.devicePixelRatio || 1, pixelCap), pixelRatio + 0.1);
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

/* ════════════════════════ Mehrspieler-Lobby ════════════════════════ */
const lobbyCfg = { difficulty: 1, length: 1, layout: 'auto', biome: 'auto', bots: 0, items: 'normal', shortcuts: 0, seed: randomSeed() };
function identity() { const a = window.SpioniroAccount; return { name: displayName(), uid: (a && a.isLoggedIn && a.isLoggedIn() && a.getUserId && a.getUserId()) || '', type: profile.type, color: profile.color, avatar: (window.SpioniroAccount && window.SpioniroAccount.getAvatar && window.SpioniroAccount.getAvatar()) || '' }; }
function identityChanged() { if (net.code) net.update(identity()); }

async function createLobby() {
  try {
    loading(true, 'Lobby wird erstellt …');
    Object.assign(lobbyCfg, raceCfg, { bots: Math.min(raceCfg.bots, 5), seed: randomSeed() });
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
  show('lobby');
  renderLobby();
}
function renderLobby() {
  if (screen !== 'lobby') return;
  const host = net.isHost;
  const players = net.players;
  lobbyUi.render({
    code: net.code, isHost: host, cfg: lobbyCfg,
    players: players.map(p => ({ id: p.id, uid: p.uid, name: p.name, avatar: p.avatar, dot: colorCss(p.color), host: p.id === net.hostId, me: p.id === net.id })),
    summary: `${(OPT.difficulty.find(o => o[0] === lobbyCfg.difficulty) || [0, ''])[1]} · ${(OPT.length.find(o => o[0] === lobbyCfg.length) || [0, ''])[1]}`,
    startText: 'Rennen starten',
    startDisabled: players.length + lobbyCfg.bots < 1,
    modeHint: lobbyCfg.bots ? `+ ${lobbyCfg.bots} Computergegner fahren mit.` : '',
  });
  $('#lobbyReroll').hidden = !host;
  refreshTrackPreview(lobbyCfg, lobbyCfg.seed, '#lobbyTrack');
}

function hostStart() {
  if (!net.isHost) return;
  const players = net.players;
  const seed = lobbyCfg.seed || randomSeed();
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const taken = new Set();
  const roster = players.map(p => {
    let color = p.color;
    if (taken.has(color)) color = entrantColors(taken, players.indexOf(p)); else taken.add(color);
    return { id: p.id, name: p.name, type: p.type, color, bot: false };
  });
  const names = BOT_NAMES.slice().sort(() => rng() - 0.5);
  for (let k = 0; k < lobbyCfg.bots && roster.length < 12; k++) roster.push({ id: 'bot' + k, name: names[k], type: CAR_TYPES[Math.floor(rng() * CAR_TYPES.length)].id, color: entrantColors(taken, k + 3), bot: true });
  // Startaufstellung mischen
  for (let i = roster.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [roster[i], roster[j]] = [roster[j], roster[i]]; }
  const settings = { ...lobbyCfg };
  const track = trackFor(seed, settings);
  // Alle starten zur selben Zeit: `at` ist der Moment von „LOS“ auf der Uhr des Hosts. Bis dahin baut jedes Gerät seine
  // Strecke in Ruhe auf (vorher zählte jeder Countdown erst ab dem eigenen Fertigwerden – alle starteten versetzt).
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
  const entrants = p.roster.map(e => ({ ...e, owned: e.id === net.id || (e.bot && p.host === net.id) }));
  // Ohne abgeglichene Uhr oder bei unplausibler Startzeit lokal zählen (Countdown ab Fertigwerden) statt gegen eine falsche Uhr
  const wait = p.at ? p.at - net.hostNow() : NaN;
  const startAt = net.clockReady && wait > -20000 && wait < 20000 ? p.at : null;
  await buildRace({ seed: p.seed, cfg: p.settings, entrants, localId: net.id, mode: 'multi', sig: p.sig, startAt });
}

/* ════════════════════════ Einstellungen-Dialog ════════════════════════ */
function openSettings() {
  const d = $('#settings');
  d.hidden = false;
  const q = d.querySelector('[data-pref="quality"]');
  segOptions(q, [['auto', 'Auto'], ['high', 'Hoch'], ['medium', 'Mittel'], ['low', 'Niedrig']], prefs.quality, v => { prefs.quality = v; LS.set('trevoPrefs', prefs); openSettings(); toast('Gilt ab dem nächsten Rennen.'); });
  segOptions(d.querySelector('[data-pref="camera"]'), [['near', 'Nah'], ['normal', 'Normal'], ['far', 'Weit']], prefs.camera, v => { prefs.camera = v; LS.set('trevoPrefs', prefs); if (G) G.cam.setPreset(v); openSettings(); });
  segOptions(d.querySelector('[data-pref="autoGas"]'), [['1', 'An'], ['0', 'Aus']], prefs.autoGas ? '1' : '0', v => { prefs.autoGas = v === '1'; input.setAutoGas(prefs.autoGas); LS.set('trevoPrefs', prefs); $('#touchGas').hidden = prefs.autoGas; openSettings(); });
  segOptions(d.querySelector('[data-pref="names"]'), [['1', 'An'], ['0', 'Aus']], prefs.names ? '1' : '0', v => { prefs.names = v === '1'; LS.set('trevoPrefs', prefs); openSettings(); });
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
  $('#setupReroll').onclick = () => { previewSeed = randomSeed(); refreshTrackPreview(); };
  $('#lobbyReroll').onclick = () => { lobbyCfg.seed = randomSeed(); net.setSettings({ ...lobbyCfg }); renderLobby(); };
  // Zurück-Pfeil: in der Online-Lobby verlässt er die Lobby statt die Seite
  $('#backLink').addEventListener('click', async e => { if (screen === 'lobby') { e.preventDefault(); await net.leave(); show('home'); } });
  $('#btnSettings').onclick = openSettings;
  $('#settingsClose').onclick = () => { $('#settings').hidden = true; };
  $('#settings').addEventListener('click', e => { if (e.target.id === 'settings') $('#settings').hidden = true; });
  $('#btnPause').onclick = () => togglePause();
  $('#pauseResume').onclick = () => togglePause(false);
  $('#pauseSettings').onclick = openSettings;
  $('#pauseRestart').onclick = () => { if (G && G.mode === 'solo') { const { seed, cfg } = G; paused = false; buildRace({ seed, cfg, entrants: soloEntrants(cfg, seed), localId: 'me', mode: 'solo' }); } };
  $('#pauseLeave').onclick = () => { const mode = G && G.mode; teardownRace(); paused = false; if (mode === 'multi') enterLobby(); else setupScreen(); };
  $('#resAgain').onclick = () => { const { seed, cfg } = G; $('#results').hidden = true; buildRace({ seed, cfg, entrants: soloEntrants(cfg, seed), localId: 'me', mode: 'solo' }); };
  $('#resNew').onclick = () => { const cfg = G.cfg; $('#results').hidden = true; previewSeed = randomSeed(); startSolo(previewSeed, cfg); };
  $('#resMenu').onclick = () => { $('#results').hidden = true; teardownRace(); setupScreen(); };
  $('#resHostBack').onclick = () => { net.send('lobby', {}); $('#results').hidden = true; teardownRace(); enterLobby(); };
  $('#resLeave').onclick = async () => { $('#results').hidden = true; teardownRace(); await net.leave(); show('home'); };
  for (const [id, a] of [['touchGas', 'gas'], ['touchBrake', 'brake'], ['touchDrift', 'drift'], ['touchItem', 'item']]) input.bindTouch($('#' + id), a);
  input.bindStick($('#touchStickZone'), $('#touchStick'), $('#touchKnob'));
  // iOS: Langes Drücken öffnet sonst die Lupe, zwei Daumen (Stick + Gas) lösen Pinch-Zoom aus.
  // Im Rennen alle Touch-Standardgesten auf Steuerung und Spielfläche abfangen (Pointer-Ereignisse kommen trotzdem an).
  const stopGesture = e => { if (document.body.classList.contains('in-race') && e.cancelable && e.target.closest && e.target.closest('#touch, #glc')) e.preventDefault(); };
  for (const ev of ['touchstart', 'touchmove']) document.addEventListener(ev, stopGesture, { passive: false });
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => { if (document.body.classList.contains('in-race')) e.preventDefault(); }, { passive: false });
  document.addEventListener('selectstart', e => { if (document.body.classList.contains('in-race')) e.preventDefault(); });
  $('#hudItem').addEventListener('pointerdown', e => { if (isTouch) { e.preventDefault(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G && G.mode === 'solo' && !G.ended) togglePause(true); });
  window.addEventListener('beforeunload', () => { if (net.code) net.leave(); });
  if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => { if (setupOpen) renderCarPicker('#setupCar'); identityChanged(); });
}

/* ════════════════════════ Startmenü, Solo-Einrichtung, Lobby (gleiches UI wie GeoGuessr: games/shared) ════════════════════════ */
const LABEL = { difficulty: 'Schwierigkeit', length: 'Streckenlänge', biome: 'Landschaft', items: 'Items', bots: 'Computergegner' };
const chipsOf = (k, label) => ({ key: k, label: label || LABEL[k], kind: 'chips', options: OPT[k] });
const raceDefs = trackEl => [chipsOf('difficulty'), chipsOf('length'), chipsOf('biome'), chipsOf('bots'), chipsOf('items'), { kind: 'slot', el: trackEl }];
const soloUi = window.SpioniroMpLobby.create({
  root: $('#soloSetup'), solo: true, twoCol: true, title: 'Solo-Rennen', gameId: 'turborush-evolution', gameName: 'Turbo Rush Evolution',
  settings: raceDefs($('#setupTrack')), extra: [$('#setupCar')],
  onChange(k, v) { raceCfg[k] = v; LS.set('trevoRace', raceCfg); renderSolo(); refreshTrackPreview(); },
  onStart() { startSolo(previewSeed, { ...raceCfg }); },
});
const lobbyUi = window.SpioniroMpLobby.create({
  root: $('#lobby'), gameId: 'turborush-evolution', gameName: 'Turbo Rush Evolution', maxPlayers: 12,
  joinUrl: c => '/games/turborush-evolution/?join=' + encodeURIComponent(c),
  settings: raceDefs($('#lobbyTrack')), extra: [$('#lobbyCar')],
  onChange(k, v) { lobbyCfg[k] = v; net.setSettings({ ...lobbyCfg }); renderLobby(); },
  onStart() { hostStart(); },
  onKick(id) { net.kick(id); },
});
function renderSolo() {
  soloUi.render({ code: '', players: [], cfg: raceCfg, isHost: true, startText: 'Rennen starten', summary: '' });
  renderCarPicker('#setupCar');
}
const MENU_ART = '<svg viewBox="0 0 220 120"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'
  + '<path d="M8 104h204" fill="none" stroke="#4a4b52" stroke-width="12"/><path d="M14 104h192" fill="none" stroke="#f4f1e6" stroke-width="2.5" stroke-dasharray="12 12"/>'
  + '<g class="sm-bob"><path d="M48 90v-14c0-5 3-8 8-8h16l14-16c3-3 7-5 11-5h26c5 0 8 2 11 5l12 16h14c7 0 12 4 12 10v12z" fill="#d9473f"/>'
  + '<path d="M82 68l9-12h18v12zM118 68V56h12l9 12z" fill="#1f2a36" stroke-width="2.5"/>'
  + '<circle cx="76" cy="94" r="11" fill="#1d1d22"/><circle cx="76" cy="94" r="4" fill="#c9ccd4" stroke-width="2"/>'
  + '<circle cx="146" cy="94" r="11" fill="#1d1d22"/><circle cx="146" cy="94" r="4" fill="#c9ccd4" stroke-width="2"/></g></g></svg>';
const startMenu = window.SpioniroStartMenu.mount({
  into: '#menuMount', title: 'Turbo Rush Evolution', sub: 'Arcade-Rennen auf generierten 3D-Strecken – Sprünge, Tunnel, Brücken und Items', art: MENU_ART,
  localFirst: true, localLabel: 'Solo-Rennen', localSub: 'Auto und Strecke wählen', localIcon: 'car',
  createLabel: 'Lobby erstellen', createIcon: 'users', codeNumeric: false, codeMax: 6, codePlaceholder: 'Lobby-Code',
  onLocal: () => { audio.unlock(); openSetup(); }, onBack: () => { setupOpen = false; stopPreview(); }, setup: ['#soloSetup'],
  onCreate: () => { audio.unlock(); createLobby(); }, onJoin: code => { audio.unlock(); joinLobby(code); }, status: ['#homeStatus'],
});

window.__evo = {
  G: null, renderer, startSolo, buildTrack, show, prefs, raceCfg, net,
  quickRace: async (opts = {}) => { Object.assign(raceCfg, opts); await startSolo(opts.seed || previewSeed, { ...raceCfg }); },
};

wire();
show('home');
resize();
requestAnimationFrame(frame);
if (params.get('autostart') === '1') {
  const cfg = { ...raceCfg };
  for (const k of ['difficulty', 'length', 'bots', 'shortcuts']) if (params.get(k) != null) cfg[k] = Number(params.get(k));
  for (const k of ['layout', 'biome', 'items']) if (params.get(k)) cfg[k] = params.get(k);
  startSolo(Number(params.get('seed')) || previewSeed, cfg);
}
