/**
 * main.js – Minigolf: Bildschirme, Solo/Lobby, Spielschleife, Zielen & Schlagen, Synchronisation.
 * ES-Modul ohne Build; THREE r128 liegt global vor.
 */
import { DIFFS, ARCHETYPES, VMAX, R, PHYS_DT, GEN_VERSION } from './core/const.js';
import { randomSeed } from './core/rng.js';
import { BIOMES, BIOME_IDS } from './course/biomes.js';
import { buildHole, planMatch, generateHole } from './course/index.js';
import { createBall, placeBall, shoot, stepBall, simulate } from './physics/ball.js';
import { buildWorld } from './render/world.js';
import { createBalls, colorCss, BALL_COLORS } from './render/balls.js';
import { createFx } from './render/fx.js';
import { createCamera } from './render/camera.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createNet, createDirectory, netAvailable } from './net.js';
import { createMatch, standings, scoreName, penaltyScore } from './match.js';

const THREE = globalThis.THREE;
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = n => (window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg(n) : '');
const params = new URLSearchParams(location.search);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ═════════════ Einstellungen ═════════════ */
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : { ...d, ...v }; } catch (_) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
};
const prefs = LS.get('mgPrefs', { quality: 'auto', aim: 'normal', names: true, follow: true, volume: 70, aimMode: 'sling', camInvert: false });
const profile = LS.get('mgProfile', { name: '', color: Math.floor(Math.random() * BALL_COLORS.length) });
const CFG0 = { diff: 1, holes: 6, biome: 'random', maxStrokes: 'auto', timeLimit: 0, vis: 'private' };
const soloCfg = LS.get('mgSolo', { ...CFG0 });
const lobbyCfg = LS.get('mgLobby', { ...CFG0, timeLimit: 120 });
if (params.get('quality')) prefs.quality = params.get('quality');

function quality() {
  if (prefs.quality !== 'auto') return prefs.quality;
  const mem = navigator.deviceMemory || 4;
  if (isTouch && (mem <= 3 || Math.min(screen.width, screen.height) < 400)) return 'low';
  if (isTouch) return 'medium';
  return 'high';
}
function displayName() {
  const acc = window.SpioniroAccount;
  const n = acc && acc.getDisplayName && acc.getDisplayName();
  return (n || profile.name || 'Golfer').slice(0, 16);
}
function effCfg(c) {
  const D = DIFFS[c.diff] || DIFFS[1];
  return { diff: D.id, holes: Number(c.holes) || 6, biome: c.biome, maxStrokes: c.maxStrokes === 'auto' ? D.maxStrokes : Number(c.maxStrokes), timeLimit: Number(c.timeLimit) || 0 };
}

/* ═════════════ Renderer ═════════════ */
const canvas = $('#glc');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality() !== 'low', powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const pixelCap = () => (quality() === 'high' ? 2 : quality() === 'medium' ? 1.5 : 1);
let pixelRatio = Math.min(window.devicePixelRatio || 1, pixelCap());
renderer.setPixelRatio(pixelRatio);
const scene = new THREE.Scene();
const cam = createCamera(innerWidth / innerHeight);
const balls = createBalls(scene, $('#labels'));
const fx = createFx(scene);
const audio = createAudio();
audio.setVolume(prefs.volume / 100);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  cam.camera.aspect = innerWidth / innerHeight; cam.camera.updateProjectionMatrix();
  updatePortraitHint();
}
addEventListener('resize', resize);
resize();

/* ═════════════ Bildschirme ═════════════ */
let screen = 'home';
function show(name) {
  screen = name;
  $$('.mg-screen').forEach(s => s.hidden = s.dataset.screen !== name);
  document.body.classList.toggle('in-game', name === 'game');
  if (name === 'home') { dir.start(); }
}
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('is-on'), ms); }
function loading(on, text = 'Bahn wird erzeugt …', sub = '') { $('#loading').hidden = !on; $('#loadingText').textContent = text; $('#loadingSub').textContent = sub; }
function modal(id, on) { $(id).hidden = !on; }

/* ═════════════ Konfiguration (UI) ═════════════ */
const OPT = {
  diff: DIFFS.map(d => [d.id, d.name]),
  holes: [[3, '3'], [6, '6'], [9, '9'], [18, '18']],
  biome: [['random', 'Zufällig'], ['mixed', 'Gemischt'], ...BIOME_IDS.map(id => [id, BIOMES[id].name])],
  maxStrokes: [['auto', 'Auto'], [6, '6'], [8, '8'], [10, '10'], [12, '12']],
  timeLimit: [[0, 'Aus'], [60, '60 s'], [90, '90 s'], [120, '2 min'], [180, '3 min']],
  vis: [['private', 'Privat (Code/Einladung)'], ['public', 'Öffentlich']],
};
const LABEL = { diff: 'Schwierigkeit', holes: 'Bahnen', biome: 'Themenwelt', maxStrokes: 'Max. Schläge', timeLimit: 'Zeit je Bahn', vis: 'Sichtbarkeit' };
const DIFF_DESC = [
  'Kurze, breite Bahnen, wenige Hindernisse, sanfte Kurven.',
  'Längere Bahnen, Höhenunterschiede, gelegentlich bewegliche Hindernisse und Abkürzungen.',
  'Enge Bahnen, Schanzen, offene Kanten, mehrere bewegliche Hindernisse.',
  'Präzisionspassagen, schwierige Sprünge, viele Hindernisse – nur für Profis.',
];
function segOptions(el, opts, value, onPick, disabled) {
  el.innerHTML = opts.map(([v, l]) => `<button type="button" class="seg-btn${String(v) === String(value) ? ' is-on' : ''}" data-v="${esc(v)}"${disabled ? ' disabled' : ''}>${esc(l)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { audio.click(); onPick(b.dataset.v); });
}
function renderCfg(root, cfg, onChange, editable, keys) {
  const box = root.querySelector('.cfg');
  box.innerHTML = keys.map(k => `<div class="opt"><span>${LABEL[k]}</span><div class="seg" data-k="${k}"></div></div>${k === 'diff' ? `<p class="diff-desc">${esc(DIFF_DESC[cfg.diff] || '')}</p>` : ''}`).join('');
  for (const k of keys) segOptions(box.querySelector(`[data-k="${k}"]`), OPT[k], cfg[k], v => { cfg[k] = /^\d+$/.test(v) ? Number(v) : v; onChange(k); }, !editable);
}
function renderColors(sel, taken = []) {
  const host = document.querySelector(`[data-colors="${sel}"]`);
  if (!host) return;
  host.innerHTML = BALL_COLORS.map((c, i) => `<button type="button" class="swatch${i === profile.color ? ' is-on' : ''}" data-c="${i}" style="--sw:${colorCss(i)}" aria-label="Ballfarbe ${i + 1}"${taken.includes(i) && i !== profile.color ? ' disabled' : ''}></button>`).join('');
  host.querySelectorAll('.swatch').forEach(b => b.onclick = () => {
    profile.color = Number(b.dataset.c); LS.set('mgProfile', profile);
    renderColors(sel, taken); $('#setupBall').style.setProperty('--b', colorCss(profile.color));
    if (net.active) net.update({ color: profile.color });
  });
  $('#setupBall').style.setProperty('--b', colorCss(profile.color));
}
function bindName() {
  $$('.mg-name').forEach(inp => {
    const acc = window.SpioniroAccount && window.SpioniroAccount.getDisplayName && window.SpioniroAccount.getDisplayName();
    inp.value = acc || profile.name || '';
    inp.disabled = !!acc;
    inp.oninput = () => { profile.name = inp.value.slice(0, 16); LS.set('mgProfile', profile); if (net.active) net.update({ name: displayName() }); };
  });
}

/* ═════════════ Bahnerzeugung (Hintergrund-Worker) ═════════════ */
const gen = (() => {
  let worker = null, seq = 0;
  const pend = new Map();
  try {
    worker = new Worker(new URL('./gen-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = e => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.error ? p.reject(new Error(e.data.error)) : p.resolve(e.data); };
    worker.onerror = () => { worker = null; for (const [, p] of pend) p.fallback(); pend.clear(); };
  } catch (_) { worker = null; }
  const local = req => new Promise((res, rej) => setTimeout(() => { try { const r = generateHole(req); res({ info: r.info, fp: r.fp }); } catch (e) { rej(e); } }, 20));
  return {
    run(req) {
      if (!worker) return local(req);
      return new Promise((resolve, reject) => {
        const id = ++seq;
        pend.set(id, { resolve, reject, fallback: () => local(req).then(resolve, reject) });
        worker.postMessage({ id, req });
        setTimeout(() => { const p = pend.get(id); if (p) { pend.delete(id); p.fallback(); } }, 20000);
      });
    },
  };
})();
const fingerprints = [];
async function generateFor(entry, idx) {
  const r = await gen.run({ ...entry, prev: fingerprints.slice(Math.max(0, idx - 4), idx) });
  fingerprints[idx] = r.fp;
  return r.info;
}

/* ═════════════ Uhr, Netz, Match ═════════════ */
let mode = 'none';              // 'solo' | 'online'
let paused = false, pauseAt = 0, pauseAcc = 0;
const now = () => mode === 'online' ? net.now() : (paused ? pauseAt : Date.now()) - pauseAcc;
const myId = () => mode === 'online' ? net.id : 'me';
const isHost = () => mode === 'solo' || net.isHost;

const match = createMatch({
  now, isHost, myId,
  publish(S) { if (mode === 'online') net.state(S); onState(S); },
  generate: (entry, idx) => generateFor(entry, idx),
});
function report(m) {
  if (isHost()) match.handle(myId(), m);
  else net.ev(m);
}

const net = createNet({
  onPlayers(list) { if (isHost() && match.S) match.roster(list.map(p => ({ id: p.id, name: p.name, color: p.color, avatar: p.avatar }))); renderLobby(); syncSocial(); announce(); },
  onSettings(s) { Object.assign(lobbyCfg, s); renderLobby(); },
  onState(S) {
    if (S && S.ph === 'lobby') { match.clear(); leaveGame(); show('lobby'); renderLobby(); return; }
    match.apply(S); onState(match.S);
  },
  onEvent(from, m) { match.handle(from, m); },
  onBall(b) { remoteBall(b); },
  onStatus(st) { const el = $('#netStatus'); if (el) el.dataset.state = st; if (st === 'offline') toast('Verbindung unterbrochen – verbinde neu …'); if (st === 'online' && G) toast('Wieder verbunden.'); },
  onKicked() { toast('Du wurdest aus der Lobby entfernt.'); leaveGame(); show('home'); },
  onHostChange(h, prev) {
    renderLobby();
    if (prev && h === net.id && match.S) toast('Du bist jetzt Host.');
  },
});
const dir = createDirectory(list => renderPublic(list));

/* ═════════════ Lobby ═════════════ */
function identity() { return { name: displayName(), color: profile.color, avatar: (window.SpioniroAccount && window.SpioniroAccount.getAvatar && window.SpioniroAccount.getAvatar()) || '' }; }
async function createLobby() {
  if (!netAvailable()) { toast('Online-Modus ist hier nicht verfügbar.'); return; }
  loading(true, 'Lobby wird erstellt …');
  try { mode = 'online'; await net.create(identity(), { ...lobbyCfg }); show('lobby'); renderLobby(); history.replaceState(null, '', '?join=' + net.code + (params.get('mock') ? '&mock=1' : '')); }
  catch (e) { mode = 'none'; toast(e.message || 'Lobby konnte nicht erstellt werden.'); }
  finally { loading(false); }
}
async function joinLobby(code) {
  code = String(code || '').trim().toUpperCase();
  if (code.length !== 6) { toast('Bitte einen 6-stelligen Code eingeben.'); return; }
  if (!netAvailable()) { toast('Online-Modus ist hier nicht verfügbar.'); return; }
  loading(true, 'Lobby wird gesucht …');
  try {
    mode = 'online';
    await net.join(code, identity());
    show('lobby'); renderLobby();
    history.replaceState(null, '', '?join=' + code + (params.get('mock') ? '&mock=1' : ''));
  } catch (e) { mode = 'none'; toast(e.message || 'Beitritt fehlgeschlagen.'); show('home'); }
  finally { loading(false); }
}
async function leaveLobby() {
  dir.announce(null);
  leaveGame();
  match.clear();
  await net.leave();
  mode = 'none';
  try { window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext(); } catch (_) {}
  history.replaceState(null, '', location.pathname + (params.get('mock') ? '?mock=1' : ''));
  show('home');
}
function renderLobby() {
  if (screen !== 'lobby' && screen !== 'game') return;
  const host = net.isHost;
  $('#lobbyCode').textContent = net.code || '––––––';
  const list = net.players;
  $('#lobbyCount').textContent = `${list.length}/8`;
  $('#lobbyPlayers').innerHTML = list.map(p => `<li class="${p.id === net.id ? 'me' : ''}"><span class="d" style="background:${colorCss(p.color || 0)}"></span><span class="n">${esc(p.name)}</span><span class="st${p.ready || p.id === net.hostId ? ' ok' : ''}">${p.id === net.hostId ? 'Host' : p.ready ? 'Bereit' : 'Wartet'}</span>${host && p.id !== net.id ? `<button class="kick" data-kick="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">×</button>` : '<span></span>'}</li>`).join('');
  $$('#lobbyPlayers [data-kick]').forEach(b => b.onclick = () => net.kick(b.dataset.kick));
  renderCfg($('#lobbyCfg'), lobbyCfg, () => { LS.set('mgLobby', lobbyCfg); net.setSettings({ ...lobbyCfg }); renderLobby(); announce(); syncSocial(); }, host, ['diff', 'holes', 'biome', 'maxStrokes', 'timeLimit', 'vis']);
  $('#lobbyHostHint').textContent = host ? 'Du bist Host und legst die Runde fest.' : 'Der Host legt die Runde fest.';
  $('#lobbyStart').hidden = !host;
  $('#lobbyReady').hidden = host;
  const me = list.find(p => p.id === net.id);
  $('#lobbyReady').classList.toggle('is-ready', !!(me && me.ready));
  $('#lobbyReady').textContent = me && me.ready ? 'Bereit ✓' : 'Bereit';
  renderColors('lobby', list.filter(p => p.id !== net.id).map(p => p.color));
  bindName();
}
function announce() {
  if (mode !== 'online' || !net.isHost || lobbyCfg.vis !== 'public') { dir.announce(null); return; }
  dir.announce({ code: net.code, host: displayName(), n: net.players.length, diff: lobbyCfg.diff, holes: lobbyCfg.holes, ph: match.S ? 'play' : 'lobby' });
}
function renderPublic(list) {
  const box = $('#publicBox');
  const open = list.filter(x => x.n < 8);
  box.hidden = !open.length;
  $('#publicList').innerHTML = open.slice(0, 6).map(x => `<li><span>${esc(x.host)} · ${esc(DIFFS[x.diff] ? DIFFS[x.diff].name : '')} · ${x.holes} Bahnen</span><small>${x.n}/8${x.ph === 'play' ? ' · läuft' : ''}</small><button class="c-btn c-btn--sm" data-join="${esc(x.code)}">Beitreten</button></li>`).join('');
  $$('#publicList [data-join]').forEach(b => b.onclick = () => joinLobby(b.dataset.join));
}
function syncSocial() {
  const S = window.SpioniroSocial;
  if (!S || !S.setGameContext || mode !== 'online' || !net.code) return;
  try {
    S.setGameContext({ gameId: 'minigolf', lobbyId: net.code, matchId: match.S ? match.S.id : net.code, joinUrl: S.buildJoinUrl ? S.buildJoinUrl('minigolf', net.code) : '/games/minigolf/?join=' + net.code, joinPermission: lobbyCfg.vis === 'public' ? 'FRIENDS' : 'INVITE_ONLY', status: match.S ? 'IN_GAME' : 'IN_LOBBY', lateJoin: true, capacity: 8, size: net.players.length }).catch(() => {});
  } catch (_) {}
}
function hostStart() {
  if (!net.isHost) return;
  const cfg = effCfg(lobbyCfg);
  const seed = randomSeed();
  const plan = planMatch(seed, cfg);
  fingerprints.length = 0;
  match.start(cfg, net.players.map(p => ({ id: p.id, name: p.name, color: p.color || 0, avatar: p.avatar })), seed, plan);
  announce(); syncSocial();
}

/* ═════════════ Solo ═════════════ */
function startSolo() {
  mode = 'solo'; paused = false; pauseAcc = 0;
  const cfg = effCfg(soloCfg);
  const seedTxt = $('#seedIn').value.trim();
  const seed = /^\d{1,10}$/.test(seedTxt) ? Number(seedTxt) >>> 0 || 1 : randomSeed();
  const plan = planMatch(seed, cfg);
  if (params.get('arch') && ARCHETYPES[params.get('arch')]) plan.forEach(h => { h.arch = params.get('arch'); });   // Testhilfe
  fingerprints.length = 0;
  match.start(cfg, [{ id: 'me', name: displayName(), color: profile.color }], seed, plan);
}

/* ═════════════ Spielzustand ═════════════ */
let G = null;            // aktuelles Match im Client
const UP = new THREE.Vector3(0, 1, 0);

function onState(S) {
  if (!S) return;
  if (!G || G.matchId !== S.id) enterGame(S);
  const me = S.P[myId()];
  G.spectator = !me || !!me.spec;
  // Bahn laden?
  if (S.info && (!G.info || G.hole !== S.hole || G.info.sig !== S.info.sig || G.info.attempt !== S.info.attempt)) loadHole(S);
  else if (!S.info && S.ph === 'loading') { loading(true, 'Bahn ' + (S.hole + 1) + ' wird erzeugt …', 'Jede Bahn wird vor dem Start mit Schuss-Simulationen auf Spielbarkeit geprüft.'); }
  // Phasen-Reaktionen
  if (G.lastPh !== S.ph) {
    const prev = G.lastPh; G.lastPh = S.ph;
    if (S.ph === 'play' && prev === 'countdown') { showMsg('Los!', '', 'big', 900); audio.count(true); }
    if (S.ph === 'holeEnd') { renderHoleEnd(); audio.roundEnd(); }
    if (S.ph === 'final') { renderFinal(); }
    if (S.ph !== 'holeEnd') modal('#holeEnd', false);
    if (S.ph !== 'final') modal('#final', false);
  }
  if (S.ph === 'holeEnd') renderHoleEnd();
  if (S.ph === 'final') renderFinal();
  if (me && G.ball && !me.spec) {
    if (me.cur > G.strokes) G.strokes = me.cur;            // Host-Zählung ist maßgeblich
    if (me.done && !G.done) { G.done = true; if (me.why === 'time') showMsg('Zeit abgelaufen', 'Schlaglimit + 1 gewertet', 'bad', 2200); if (me.why === 'limit' && !G.ball.holed) showMsg('Schlaglimit erreicht', `${penaltyScore(S.cfg)} Schläge gewertet`, 'bad', 2200); startSpectate(); }
  }
  G.dirtyHud = true;
}

function enterGame(S) {
  leaveGame(true);
  G = { matchId: S.id, hole: -1, info: null, C: null, world: null, ball: null, strokes: 0, done: false, lastPh: null, others: new Map(), physT: 0, lastRest: null, aim: null, kb: null, watch: null, dirtyHud: true, sendT: 0, restSendT: 0, holedT: 0, outT: 0, camManual: -10 };
  show('game');
  modal('#holeEnd', false); modal('#final', false);
  syncSocial(); announce();
}
function leaveGame(keepScreen) {
  if (G && G.world) G.world.dispose();
  balls.clear();
  fx.aim(null);
  if (G) G.world = null;
  G = null;
  input.cancel();
  modal('#menu', false); modal('#holeEnd', false); modal('#final', false);
  if (!keepScreen && screen === 'game') show(mode === 'online' ? 'lobby' : 'home');
}

function loadHole(S) {
  const info = S.info;
  loading(true, `Bahn ${S.hole + 1} von ${S.plan.length}`, `${(BIOMES[info.biome] || {}).name || ''} · ${DIFFS[info.diff].name}`);
  // Aufbau im nächsten Frame, damit die Ladeanzeige sichtbar ist
  const myS = S.id, myHole = S.hole;
  setTimeout(() => {
    if (!G || G.matchId !== myS || match.S.hole !== myHole) return;
    let built;
    try { built = buildHole(info); } catch (e) { loading(false); toast('Bahn konnte nicht geladen werden: ' + e.message, 5000); return; }
    if (!built.sigOk) console.warn('[Minigolf] Bahn-Signatur weicht ab – Generatorversion prüfen.', info);
    if (G.world) G.world.dispose();
    balls.clear(); G.others.clear();
    G.C = built.C; G.info = info; G.hole = myHole;
    G.world = buildWorld(scene, G.C, quality());
    G.done = false; G.strokes = 0; G.ball = null; G.watch = null; G.aim = null; G.kb = null; G.holedT = 0; G.outT = 0;
    const me = match.S.P[myId()];
    if (me && !me.spec) {
      const p = me.pos && !me.done ? { x: me.pos[0], y: me.pos[1], z: me.pos[2] } : { x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z };
      G.ball = createBall(p.x, p.y, p.z);
      placeBall(G.ball, p.x, p.y - R, p.z);
      G.lastRest = { x: p.x, y: p.y, z: p.z };
      G.strokes = me.cur || 0;
      G.done = !!me.done;
      balls.add(myId(), me.c, me.n, true);
    } else G.done = true;   // Zuschauer
    for (const [id, p] of Object.entries(match.S.P)) if (id !== myId() && !p.spec) { balls.add(id, p.c, p.n, false); const st = { buf: [], holed: p.done && p.why === 'holed', n: p.n }; if (p.pos) st.buf.push({ t: 0, x: p.pos[0], y: p.pos[1], z: p.pos[2], vx: 0, vz: 0 }); else st.buf.push({ t: 0, x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z, vx: 0, vz: 0 }); G.others.set(id, st); }
    cam.setMode('ball');
    const tgt = G.ball ? G.ball : { x: G.C.tee.x, y: G.C.tee.h, z: G.C.tee.z };
    cam.setTarget(tgt, true);
    const d = aimDirFor(tgt);
    cam.behind(d[0], d[1], true); cam.reset();
    G.physT = gameTime();
    $('#menuSeed').textContent = `Seed ${match.S.seed} · Bahn ${myHole + 1}: ${info.seed}/${info.attempt} · Generator v${GEN_VERSION}`;
    showIntro();
    loading(false);
    report({ k: 'loaded', h: myHole });
    if (G.done) startSpectate();
    G.dirtyHud = true;
  }, 30);
}
function showIntro() {
  const B = BIOMES[G.info.biome] || {};
  showMsg(`Bahn ${G.hole + 1}`, `${B.name || ''} · ${ARCHETYPES[G.C.spec.arch] || ''} · Par ${G.info.par}`, 'big', 2400);
}

/** Spielzeit (s) für bewegliche Hindernisse – bei allen gleich (Host-Uhr). */
function gameTime() {
  const S = match.S;
  if (!S) return 0;
  const base = S.startAt || S.loadT || 0;
  return (now() - base) / 1000;
}
function aimDirFor(p) {
  const C = G.C;
  const f = C.floorAt(p.x, p.z, p.y + 0.2);
  const s = f && f.s >= 0 ? f.s : 0;
  if (C.cup && Math.hypot(C.cup.x - p.x, C.cup.z - p.z) < 3.2) return norm2(C.cup.x - p.x, C.cup.z - p.z);
  const fr = C.frame(Math.min(C.length, s + 3.2));
  const d = norm2(fr.x - p.x, fr.z - p.z);
  return d[0] || d[1] ? d : [fr.tx, fr.tz];
}
function norm2(x, z) { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; }

function canShoot() {
  const S = match.S;
  return !!(G && G.ball && S && S.ph === 'play' && !G.done && G.ball.rest && !G.ball.holed && !G.ball.out && !G.outT && !paused && G.strokes < S.cfg.maxStrokes);
}
function doShoot(dir, power) {
  if (!canShoot()) return;
  const v = VMAX * (0.04 + 0.96 * Math.pow(clamp(power, 0, 1), 1.18));
  G.lastRest = { x: G.ball.x, y: G.ball.y, z: G.ball.z };
  shoot(G.ball, dir[0], dir[1], v);
  G.physT = gameTime();
  G.strokes++;
  report({ k: 'shot', h: G.hole, n: G.strokes, pw: Math.round(power * 1000) / 1000 });
  audio.putt(power);
  bumpStrokes();
  G.aim = null; G.kb = null; fx.aim(null);
  sendBall(true);
}
function bumpStrokes() { const b = $('#hudStrokes'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); G.dirtyHud = true; }
function penalty(text) {
  G.strokes++;
  report({ k: 'pen', h: G.hole, n: G.strokes });
  showMsg(text, '+1 Strafschlag', 'bad', 1700);
  audio.penalty();
  bumpStrokes();
}
function resetBall(withPenalty) {
  if (!G || !G.ball || G.ball.holed || G.done) return;
  const p = G.lastRest || { x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z };
  if (withPenalty) penalty('Ball zurückgesetzt');
  placeBall(G.ball, p.x, p.y - R, p.z);
  G.outT = 0;
  cam.setTarget(G.ball, true);
  afterRest();
}
function afterRest() {
  const b = G.ball;
  G.lastRest = { x: b.x, y: b.y, z: b.z };
  report({ k: 'rest', h: G.hole, n: G.strokes, p: [round(b.x), round(b.y), round(b.z)] });
  sendBall(true);
  if (prefs.follow && performance.now() - cam.st.manualT > 2500) { const d = aimDirFor(b); cam.behind(d[0], d[1]); }
  const S = match.S;
  if (S && G.strokes >= S.cfg.maxStrokes && !b.holed) { G.done = true; showMsg('Schlaglimit erreicht', `${penaltyScore(S.cfg)} Schläge gewertet`, 'bad', 2400); startSpectate(); }
}
const round = v => Math.round(v * 1000) / 1000;

/* Ereignisse aus der Physik → Ton, Effekte, Regeln */
function handleEvents(evs, t) {
  for (const e of evs) {
    if (e.t === 'hit') {
      audio.hit(e.v, e.kind);
      if (e.kind === 'bumper') { fx.FX.bumper(e.x, e.y, e.z); G.world.course.bump(e.ref, t); } else if (e.v > 1.2) fx.FX.hit(e.x, e.y, e.z, e.v);
    } else if (e.t === 'land') { audio.land(e.v); fx.FX.land(e.x, e.y - R, e.z, e.v); if (e.surf === 1) fx.FX.sand(e.x, e.y, e.z); }
    else if (e.t === 'boost') { audio.boost(); fx.FX.boost(e.x, e.y, e.z); }
    else if (e.t === 'tele') { audio.tele(); fx.FX.tele(e.x, e.y, e.z); fx.FX.tele(e.x2, e.y2, e.z2); cam.setTarget({ x: e.x2, y: e.y2, z: e.z2 }, true); }
    else if (e.t === 'lip') audio.hit(1.2, 'post');
    else if (e.t === 'holed') onHoled();
    else if (e.t === 'water') { audio.water(); fx.FX.water(e.x, e.y, e.z); G.outT = performance.now(); penalty('Wasser!'); }
    else if (e.t === 'fall') { audio.fall(); G.outT = performance.now(); penalty('Ins Aus!'); }
    else if (e.t === 'rest') afterRest();
  }
}
function onHoled() {
  const S = match.S, b = G.ball;
  G.holedT = performance.now();
  G.done = true;
  report({ k: 'holed', h: G.hole, n: G.strokes });
  audio.holed();
  fx.FX.holed(G.C.cup.x, G.C.cup.h, G.C.cup.z);
  const name = scoreName(G.strokes, G.info.par);
  showMsg(name, `${G.strokes} ${G.strokes === 1 ? 'Schlag' : 'Schläge'} · Par ${G.info.par}`, G.strokes <= G.info.par ? 'good' : 'big', 2600);
  sendBall(true, 'h');
  setTimeout(() => { if (G && G.done) startSpectate(); }, 1800);
  void S; void b;
}

/* ═════════════ Fremde Bälle ═════════════ */
function sendBall(force, st) {
  if (mode !== 'online' || !G || !G.ball) return;
  const t = performance.now();
  const b = G.ball;
  if (!force && t - G.sendT < (b.rest ? 2500 : 100)) return;
  G.sendT = t;
  net.ball({ id: net.id, h: G.hole, t: net.now(), x: round(b.x), y: round(b.y), z: round(b.z), vx: round(b.vx), vz: round(b.vz), m: b.rest ? 0 : 1, st: st || (b.holed ? 'h' : '') });
}
function remoteBall(p) {
  if (!G || !G.C || p.h !== G.hole || p.id === myId()) return;
  let o = G.others.get(p.id);
  if (!o) { const P = match.S && match.S.P[p.id]; if (!P || P.spec) return; balls.add(p.id, P.c, P.n, false); o = { buf: [], holed: false, n: P.n }; G.others.set(p.id, o); }
  o.buf.push({ t: p.t, x: p.x, y: p.y, z: p.z, vx: p.vx, vz: p.vz, m: p.m });
  if (o.buf.length > 30) o.buf.splice(0, o.buf.length - 30);
  if (p.st === 'h' && !o.holed) { o.holed = true; o.holedT = performance.now(); fx.FX.holed(G.C.cup.x, G.C.cup.h, G.C.cup.z); audio.hit(1, 'post'); }
}
const lastPos = new Map();
function updateOthers(dt) {
  const rt = (mode === 'online' ? net.now() : now()) - 140;
  for (const [id, o] of G.others) {
    const buf = o.buf;
    if (!buf.length) continue;
    let x, y, z, vx = 0, vz = 0;
    let i = buf.length - 1;
    while (i > 0 && buf[i].t > rt) i--;
    const a = buf[i], b = buf[i + 1];
    if (b && b.t > a.t) { const k = clamp((rt - a.t) / (b.t - a.t), 0, 1); x = a.x + (b.x - a.x) * k; y = a.y + (b.y - a.y) * k; z = a.z + (b.z - a.z) * k; vx = a.vx + (b.vx - a.vx) * k; vz = a.vz + (b.vz - a.vz) * k; }
    else { const ex = a.m ? clamp((rt - a.t) / 1000, 0, 0.15) : 0; x = a.x + a.vx * ex; y = a.y; z = a.z + a.vz * ex; vx = a.m ? a.vx : 0; vz = a.m ? a.vz : 0; }
    let hidden = false;
    if (o.holed) { const k = clamp((performance.now() - (o.holedT || 0)) / 500, 0, 1); x = G.C.cup.x; z = G.C.cup.z; y = G.C.cup.h + R - k * 0.3; hidden = k >= 1; }
    // Rollrotation aus der sichtbaren Bewegung
    const lp = lastPos.get(id); const rvx = lp ? (x - lp[0]) / Math.max(dt, 1e-3) : vx, rvz = lp ? (z - lp[1]) / Math.max(dt, 1e-3) : vz; lastPos.set(id, [x, z]);
    balls.set(id, x, y, z, rvx, rvz, dt, hidden);
    o.x = x; o.y = y; o.z = z;
  }
}

/* ═════════════ Zuschauen ═════════════ */
function startSpectate() {
  if (!G) return;
  const ids = [...G.others.keys()].filter(id => { const p = match.S.P[id]; return p && !p.done; });
  G.watch = ids[0] || null;
  if (!G.watch) cam.setMode('overview', G.C.bounds);
  G.dirtyHud = true;
}
function cycleWatch(dirn) {
  const ids = [...G.others.keys()];
  if (!ids.length) return;
  const i = ids.indexOf(G.watch);
  G.watch = ids[(i + dirn + ids.length) % ids.length];
  cam.setMode('ball'); G.dirtyHud = true;
}

/* ═════════════ Zielen ═════════════ */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), hitP = new THREE.Vector3(), proj = new THREE.Vector3();
function ballScreen() {
  proj.set(G.ball.x, G.ball.y, G.ball.z).project(cam.camera);
  return { x: (proj.x + 1) / 2 * innerWidth, y: (1 - proj.y) / 2 * innerHeight, ok: proj.z < 1 };
}
function zoneRadius() { return Math.max(62, Math.min(innerWidth, innerHeight) * 0.14); }
function aimFromPointer(p) {
  const bs = ballScreen();
  const sd = Math.hypot(p.x - bs.x, p.y - bs.y);
  const power = clamp((sd - 14) / (Math.min(innerWidth, innerHeight) * 0.36), 0, 1);
  ndc.set(p.x / innerWidth * 2 - 1, -(p.y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, cam.camera);
  plane.set(UP, -G.ball.y);
  let d;
  // „Direkt“: der Ball fliegt dorthin, wohin man zieht. „Schleuder“: entgegengesetzt (zurückziehen).
  const sg = prefs.aimMode === 'sling' ? 1 : -1;
  if (ray.ray.intersectPlane(plane, hitP) && hitP.distanceTo(cam.camera.position) < 200) d = norm2(sg * (G.ball.x - hitP.x), sg * (G.ball.z - hitP.z));
  else { const yaw = cam.st.yaw; const sx = sg * (bs.x - p.x), sy = sg * (bs.y - p.y); d = norm2(sx * Math.cos(yaw) + sy * Math.sin(yaw), -sx * Math.sin(yaw) + sy * Math.cos(yaw)); }
  return { dir: d, power: sd < 14 ? 0 : power };
}
const AIM_LEN = { off: 0, short: 0.6, normal: 1, long: 2 };
function updateAimFx() {
  const a = G.aim || G.kb;
  if (!a || !canShoot()) { fx.aim(null); $('#power').hidden = true; return; }
  const D = DIFFS[G.info.diff];
  const len = D.aim * (AIM_LEN[prefs.aim] ?? 1);
  let path = null;
  if (len > 0 && a.power > 0.02) {
    const v = VMAX * (0.04 + 0.96 * Math.pow(a.power, 1.18));
    path = simulate(G.C, G.ball, a.dir[0], a.dir[1], v, gameTime(), { path: true, maxDist: len, maxT: 3 }).path;
  }
  fx.aim(G.ball, a.dir, a.power, path);
  $('#power').hidden = false;
  $('#powerFill').style.width = Math.round(a.power * 100) + '%';
  $('#powerPct').textContent = Math.round(a.power * 100) + '%';
}

const input = createInput(canvas, {
  aimZone() { if (!canShoot()) return null; const b = ballScreen(); return b.ok ? { x: b.x, y: b.y, r: zoneRadius() } : null; },
  aimStart(p) { G.kb = null; G.aim = aimFromPointer(p); updateAimFx(); },
  aimMove(p) { if (!G || !G.ball) return; G.aim = aimFromPointer(p); updateAimFx(); },
  aimEnd(cancel) {
    if (!G) return;
    const a = G.aim; G.aim = null; fx.aim(null); $('#power').hidden = true;
    if (!cancel && a && a.power >= 0.03) doShoot(a.dir, a.power);
  },
  aimCancel() { if (G) { G.aim = null; fx.aim(null); $('#power').hidden = true; } },
  orbit(dx, dy) { const k = prefs.camInvert ? -1 : 1; cam.rotate(-dx * 0.0065 * k, dy * 0.0045 * k); },
  zoom(f) { cam.zoom(f); },
});

/* Tastatur */
const keys = new Set();
addEventListener('keydown', e => {
  if (screen !== 'game' || !G) return;
  if (e.target && /input|textarea/i.test(e.target.tagName)) return;
  const k = e.key;
  if (k === 'Escape') { toggleMenu(); e.preventDefault(); return; }
  if (!$('#menu').hidden) return;
  if (k === 'Tab') { e.preventDefault(); $('#board').classList.toggle('closed'); return; }
  if (k === 'c' || k === 'C') { toggleOverview(); return; }
  if (k === 'f' || k === 'F') { focusBall(); return; }
  if (k === 'r' || k === 'R') { cam.reset(); if (G.ball) { const d = aimDirFor(G.ball); cam.behind(d[0], d[1]); } return; }
  if ((k === ' ' || k === 'Enter') && G.kb) { e.preventDefault(); doShoot(G.kb.dir, G.kb.power); return; }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k) && canShoot()) {
    e.preventDefault();
    if (!G.kb) { const d = aimDirFor(G.ball); G.kb = { ang: Math.atan2(d[1], d[0]), power: 0.4, dir: d }; }
    if (k === 'ArrowLeft') G.kb.ang -= e.shiftKey ? 0.006 : 0.03;
    if (k === 'ArrowRight') G.kb.ang += e.shiftKey ? 0.006 : 0.03;
    if (k === 'ArrowUp') G.kb.power = clamp(G.kb.power + 0.02, 0.02, 1);
    if (k === 'ArrowDown') G.kb.power = clamp(G.kb.power - 0.02, 0.02, 1);
    G.kb.dir = [Math.cos(G.kb.ang), Math.sin(G.kb.ang)];
    updateAimFx();
  }
  keys.add(k.toLowerCase());
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());

function toggleOverview() { if (!G) return; const on = cam.st.mode !== 'overview'; cam.setMode(on ? 'overview' : 'ball', G.C.bounds); $('#btnCamView').classList.toggle('is-on', on); }
function focusBall() { if (!G) return; cam.setMode('ball'); $('#btnCamView').classList.remove('is-on'); if (G.ball && !G.done) { G.watch = null; cam.setTarget(G.ball, false); } }

/* ═════════════ HUD ═════════════ */
function showMsg(text, sub = '', cls = '', ms = 1600) {
  const c = $('#hudCenter');
  $('#hudMsg').textContent = text; $('#hudSub').textContent = sub;
  c.className = 'hud-center is-on ' + cls;
  clearTimeout(showMsg._t); showMsg._t = setTimeout(() => c.classList.remove('is-on'), ms);
}
let lastCount = -1;
function updateHud() {
  const S = match.S;
  if (!S || !G) return;
  const t = now();
  // Countdown
  if (S.ph === 'countdown' && S.startAt) {
    const c = Math.ceil((S.startAt - t) / 1000);
    if (c !== lastCount && c > 0 && c <= 3) { lastCount = c; const el = $('#hudCount'); el.textContent = c; el.classList.remove('is-on'); void el.offsetWidth; el.classList.add('is-on'); audio.count(false); }
  } else lastCount = -1;
  // Zeitlimit
  const tm = $('#hudTimer');
  if (S.endAt && S.ph === 'play' && !G.done) {
    const left = Math.max(0, Math.ceil((S.endAt - t) / 1000));
    tm.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    tm.classList.toggle('warn', left <= 10);
    if (left <= 5 && left > 0 && G.tick !== left) { G.tick = left; audio.count(false); }
  } else tm.textContent = '';
  if (!G.dirtyHud && !(performance.now() % 500 < 20)) return;
  G.dirtyHud = false;
  if (G.info) {
    $('#hudHole').textContent = `Bahn ${G.hole + 1}/${S.plan.length}`;
    $('#hudPar').textContent = `Par ${G.info.par} · max. ${S.cfg.maxStrokes}`;
    $('#hudBiome').textContent = `${(BIOMES[G.info.biome] || {}).name || ''} · ${DIFFS[G.info.diff].name}`;
  }
  $('#hudStrokes').textContent = G.spectator ? '–' : G.strokes;
  $('#hudStrokesLbl').textContent = G.spectator ? 'Zuschauer' : G.strokes === 1 ? 'Schlag' : 'Schläge';
  // Rangliste
  const rows = standings(S);
  const mine = rows.find(r => r.id === myId());
  $('#boardMine').textContent = mine ? `Platz ${mine.rank}` : '';
  $('#boardList').innerHTML = rows.map(r => {
    const st = r.done ? (r.why === 'holed' ? `<span class="st ok">✓ ${r.holeScore}</span>` : `<span class="st bad">${r.why === 'time' ? 'Zeit' : r.why === 'left' ? 'weg' : 'Limit'}</span>`) : `<span class="st">${r.off ? 'offline' : r.cur + ' S.'}</span>`;
    return `<li class="${r.id === myId() ? 'me' : ''}${r.id === G.watch ? ' watch' : ''}" data-id="${esc(r.id)}"><span class="r">${r.rank}.</span><span class="d" style="background:${colorCss(r.c)}"></span><span class="n">${esc(r.n)}</span>${st}<span class="t">${r.total}</span></li>`;
  }).join('');
  $$('#boardList li').forEach(li => li.onclick = () => { if (G.done && li.dataset.id !== myId()) { G.watch = li.dataset.id; cam.setMode('ball'); G.dirtyHud = true; } });
  // Hinweise
  let hint = '';
  if (S.ph === 'loading') hint = 'Warte auf alle Spieler …';
  else if (S.ph === 'countdown') hint = 'Gleich geht’s los!';
  else if (G.spectator) hint = 'Du schaust zu – beim nächsten Match spielst du mit.';
  else if (G.done) hint = G.watch ? '' : 'Fertig! Warte auf die anderen …';
  else if (canShoot() && !G.aim && !G.kb) hint = (isTouch ? 'Im Kreis um den Ball aufsetzen und ' : 'Am Ball klicken und ') + (prefs.aimMode === 'sling' ? 'zurückziehen' : 'in Schussrichtung ziehen') + (isTouch ? '' : ' · Pfeiltasten + Leertaste');
  $('#hudHint').textContent = hint;
  const spec = G.done && G.watch && G.others.size > 0;
  $('#spectate').hidden = !spec;
  if (spec) $('#specName').textContent = 'Zuschauen: ' + ((match.S.P[G.watch] || {}).n || '');
}

function renderHoleEnd() {
  const S = match.S; if (!S || !G) return;
  if (!$('#final').hidden) return;
  modal('#holeEnd', true);
  const par = S.pars[S.hole] || (G.info && G.info.par) || 3;
  $('#heTitle').textContent = `Bahn ${S.hole + 1} geschafft`;
  $('#heSub').textContent = `Par ${par} · ${S.hole + 1 < S.plan.length ? 'Nächste Bahn: ' + ((BIOMES[S.plan[S.hole + 1].biome] || {}).name || '') : 'Letzte Bahn – gleich kommt das Ergebnis'}`;
  const rows = standings(S, false);
  $('#heList').innerHTML = rows.map(r => {
    const sc = r.sc[S.hole];
    const tag = r.why === 'holed' ? scoreName(sc, par) : r.why === 'time' ? 'Zeit abgelaufen' : r.why === 'left' ? 'Verbindung weg' : 'Schlaglimit';
    const cls = r.why !== 'holed' ? 'bad' : sc <= par ? 'good' : '';
    return `<li class="${r.id === myId() ? 'me' : ''}"><span>${r.rank}.</span><span class="d" style="background:${colorCss(r.c)}"></span><span class="n">${esc(r.n)} · ${sc ?? '–'}</span><span class="tag ${cls}">${esc(tag)}</span><span class="t">${r.total}</span></li>`;
  }).join('');
  const left = Math.max(0, Math.ceil((S.nextAt - now()) / 1000));
  $('#heNext').textContent = `Weiter in ${left} s`;
  $('#heGo').hidden = !isHost();
}
function renderFinal() {
  const S = match.S; if (!S) return;
  modal('#holeEnd', false); modal('#final', true);
  if (G && !G.finalSound) { G.finalSound = true; audio.win(); }
  const rows = standings(S, false);
  const parTotal = S.pars.reduce((a, b) => a + (b || 0), 0);
  const win = rows.filter(r => r.rank === 1);
  $('#finTitle').innerHTML = S.err ? 'Abgebrochen' : `${icon('trophy')} ${esc(win.map(w => w.n).join(' & '))} ${win.length > 1 ? 'gewinnen' : 'gewinnt'}`;
  $('#finSub').textContent = S.err || `${S.plan.length} Bahnen · Par gesamt ${parTotal} · ${DIFFS[S.cfg.diff].name}`;
  const podRows = [rows[0], rows[1], rows[2]];
  $('#finPodium').innerHTML = podRows.map((r, i) => r ? `<div class="pod pod-${i + 1}"><span class="pod-ball" style="--b:${colorCss(r.c)}"></span><b>${esc(r.n)}</b><small>${r.total} Schläge${parTotal ? ' (' + fmtPar(r.total - parTotal) + ')' : ''}</small><div class="pod-step">${r.rank}</div></div>` : `<div class="pod pod-${i + 1} empty"><div class="pod-step"></div></div>`).join('');
  const H = S.plan.length;
  let html = '<tr><th>Spieler</th>' + Array.from({ length: H }, (_, i) => `<th>${i + 1}</th>`).join('') + '<th>Σ</th></tr>';
  html += '<tr class="par"><td>Par</td>' + Array.from({ length: H }, (_, i) => `<td>${S.pars[i] ?? '–'}</td>`).join('') + `<td>${parTotal}</td></tr>`;
  for (const r of rows) {
    html += `<tr class="${r.id === myId() ? 'me' : ''}"><td>${r.rank}. ${esc(r.n)}</td>` + Array.from({ length: H }, (_, i) => { const v = r.sc[i], p = S.pars[i]; const cls = v === 1 ? 'ace' : v != null && p ? (v < p ? 'u' : v > p ? 'o' : '') : ''; return `<td class="${cls}">${v ?? '–'}</td>`; }).join('') + `<td class="tot">${r.total}</td></tr>`;
  }
  $('#finCard').innerHTML = html;
  // Bestleistungen
  const best = [];
  for (const r of rows) r.sc.forEach((v, i) => { if (v === 1) best.push(`Hole-in-One: ${r.n} (Bahn ${i + 1})`); });
  let bestUnder = null;
  for (const r of rows) r.sc.forEach((v, i) => { const p = S.pars[i]; if (v != null && p && (!bestUnder || p - v > bestUnder.d)) bestUnder = { d: p - v, n: r.n, i }; });
  if (bestUnder && bestUnder.d >= 2) best.push(`Beste Bahn: ${bestUnder.n} mit ${bestUnder.d} unter Par (Bahn ${bestUnder.i + 1})`);
  if (G && !G.bestNote) {
    G.bestNote = '';
    try {
      const key = 'mgBest:' + S.cfg.diff + ':' + H;
      const me = rows.find(r => r.id === myId());
      if (me && !me.spec && !S.err) {
        const old = Number(localStorage.getItem(key) || 0);
        if (!old || me.total < old) { localStorage.setItem(key, String(me.total)); G.bestNote = old ? `Neuer persönlicher Rekord: ${me.total} (vorher ${old})` : `Erster Rekord für ${H} Bahnen · ${DIFFS[S.cfg.diff].name}: ${me.total}`; }
        else G.bestNote = `Dein Rekord: ${old} Schläge`;
      }
    } catch (_) {}
  }
  if (G && G.bestNote) best.push(G.bestNote);
  $('#finBest').innerHTML = best.map(b => `<li>${esc(b)}</li>`).join('');
  const host = isHost();
  $('#finAgain').hidden = !host;
  $('#finLobby').hidden = !(host && mode === 'online');
  $('#finWait').textContent = host ? '' : 'Warte auf den Host …';
}
const fmtPar = d => (d === 0 ? 'Par' : d > 0 ? '+' + d : String(d));

function updatePortraitHint() {
  const on = isTouch && innerHeight > innerWidth * 1.15 && screen === 'game' && !updatePortraitHint.dismissed;
  $('#portraitHint').hidden = !on;
}

/* ═════════════ Hauptschleife ═════════════ */
let lastTs = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0;
const evs = [];
const groundFn = (x, z) => {
  let g = G.world ? G.world.T.height(x, z) : -99;
  const f = G.C.floorAt(x, z, 999);
  if (f) g = Math.max(g, f.h);
  return g;
};
function frame(ts) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (ts - lastTs) / 1000); lastTs = ts;
  if (isHost() && match.S && !paused) match.tick();
  if (!G || !G.world || screen !== 'game') { if (G && screen === 'game') updateHud(); return; }
  const S = match.S;
  const t = gameTime();
  // Physik mit festem Zeitschritt (Hindernisse laufen auf der gemeinsamen Uhr)
  const b = G.ball;
  if (b && !paused) {
    if (b.rest || b.holed) G.physT = t;
    else {
      let n = 0;
      if (t - G.physT > 0.6) G.physT = t - 0.6;
      while (G.physT + PHYS_DT <= t && n++ < 80) {
        G.physT += PHYS_DT;
        evs.length = 0;
        stepBall(b, G.C, G.physT, PHYS_DT, evs);
        if (evs.length) handleEvents(evs, G.physT);
        if (b.out || b.holed || b.rest) break;
      }
      sendBall(false);
    }
    if (b.out && G.outT && performance.now() - G.outT > 950) resetBall(false);
    // Darstellung
    let y = b.y, hide = false;
    if (b.holed) { const k = clamp((performance.now() - G.holedT) / 450, 0, 1); y = G.C.cup.h + R - k * 0.3; hide = k >= 1; }
    balls.set(myId(), b.x, y, b.z, b.vx, b.vz, dt, hide);
    if (b.out === 'fall') balls.setAlpha(myId(), clamp(1 - (performance.now() - G.outT) / 700, 0, 1)); else balls.setAlpha(myId(), 1);
    // Fahne ziehen, wenn der Ball nahe ist
    const near = Math.hypot(b.x - G.C.cup.x, b.z - G.C.cup.z) < 1.8 && !b.holed;
    const fl = G.world.course.flag; fl.position.y += ((G.C.cup.h + (near ? 0.9 : 0)) - fl.position.y) * Math.min(1, dt * 6);
    if (b.rest && !b.holed && canShoot()) sendBall(false);
    audio.rolling(Math.hypot(b.vx, b.vz), b.surf, b.air || b.rest || b.holed);
  } else audio.rolling(0, 0, true);
  updateOthers(dt);
  // Kamera
  let speed = 0, covered = false;
  if (cam.st.mode === 'ball') {
    let tgt = null;
    if (G.watch && G.done) { const o = G.others.get(G.watch); if (o && o.x != null) tgt = { x: o.x, y: o.y, z: o.z }; }
    if (!tgt && b && !(b.holed && performance.now() - G.holedT > 1500)) { tgt = b; speed = Math.hypot(b.vx, b.vz); }
    if (tgt) {
      cam.setTarget(tgt, false);
      const above = G.C.floorAt(tgt.x, tgt.z, 999);
      covered = !!(above && above.h > tgt.y + 0.5);
      if (!covered && G.C.fl) { const f = G.C.floorAt(tgt.x, tgt.z, tgt.y); if (f && f.ival >= 0 && (G.C.fl[f.ival] & 16)) covered = true; }
    }
  }
  // Tastatur-Kamera
  if (keys.has('q')) cam.rotate(dt * 1.6, 0); if (keys.has('e')) cam.rotate(-dt * 1.6, 0);
  if (keys.has('w')) cam.zoom(1 - dt * 1.2); if (keys.has('s')) cam.zoom(1 + dt * 1.2);
  cam.update(dt, speed, groundFn, covered);
  fx.hitZone(b || { x: 0, y: 0, z: 0 }, b ? Math.max(0.3, zoneRadius() * 2 * cam.camera.position.distanceTo(cam.st.target) * Math.tan(cam.camera.fov * Math.PI / 360) / Math.max(1, innerHeight)) : 0, b && canShoot() && !G.aim && !G.kb && isTouch);
  if ((G.aim || G.kb) && canShoot() && G.kb) updateAimFx();
  fx.update(dt);
  G.world.update(t);
  balls.labels(cam.camera, innerWidth, innerHeight, prefs.names);
  updateHud();
  if (S && S.ph === 'holeEnd' && !$('#holeEnd').hidden) { const left = Math.max(0, Math.ceil((S.nextAt - now()) / 1000)); $('#heNext').textContent = `Weiter in ${left} s`; }
  renderer.render(scene, cam.camera);
  // Adaptive Auflösung
  fpsAcc += dt; fpsN++;
  if (ts - fpsT > 3000) {
    const fps = fpsN / Math.max(0.001, fpsAcc);
    if (fps < 38 && pixelRatio > 0.75) { pixelRatio = Math.max(0.75, pixelRatio - 0.25); renderer.setPixelRatio(pixelRatio); resize(); }
    fpsT = ts; fpsAcc = 0; fpsN = 0;
  }
}
requestAnimationFrame(frame);

/* ═════════════ Menüs & Knöpfe ═════════════ */
function toggleMenu(force) {
  const open = force != null ? force : $('#menu').hidden;
  modal('#menu', open);
  if (mode === 'solo') {
    if (open && !paused) { paused = true; pauseAt = Date.now(); }
    if (!open && paused) { paused = false; pauseAcc += Date.now() - pauseAt; }
  }
  $('#menuLeave').textContent = mode === 'online' ? 'Match verlassen' : 'Runde beenden';
}
$('#btnMenu').onclick = () => toggleMenu(true);
$('#menuResume').onclick = () => toggleMenu(false);
$('#menuReset').onclick = () => { toggleMenu(false); if (G && G.ball && G.ball.rest && !G.done && match.S && match.S.ph === 'play') resetBall(true); else toast('Zurücksetzen geht nur, wenn der Ball liegt.'); };
$('#menuCam').onclick = () => { toggleMenu(false); cam.reset(); focusBall(); };
$('#menuSettings').onclick = () => { modal('#settings', true); renderPrefs(); };
$('#menuHelp').onclick = () => modal('#help', true);
$('#helpClose').onclick = () => modal('#help', false);
$('#menuLeave').onclick = async () => {
  toggleMenu(false);
  if (mode === 'online') { await leaveLobby(); }
  else { match.clear(); leaveGame(); mode = 'none'; show('home'); }
};
$('#btnCamView').onclick = toggleOverview;
$('#btnCamBall').onclick = focusBall;
$('#boardToggle').onclick = () => { const b = $('#board'); b.classList.toggle('closed'); $('#boardToggle').setAttribute('aria-expanded', String(!b.classList.contains('closed'))); };
$('#specPrev').onclick = () => cycleWatch(-1);
$('#specNext').onclick = () => cycleWatch(1);
$('#portraitOk').onclick = () => { updatePortraitHint.dismissed = true; updatePortraitHint(); };
$('#heGo').onclick = () => { if (isHost()) match.next(); };
$('#finAgain').onclick = () => {
  const S = match.S; if (!S || !isHost()) return;
  modal('#final', false);
  const seed = randomSeed();
  fingerprints.length = 0;
  const roster = mode === 'online' ? net.players.map(p => ({ id: p.id, name: p.name, color: p.color || 0, avatar: p.avatar })) : [{ id: 'me', name: displayName(), color: profile.color }];
  match.start(S.cfg, roster, seed, planMatch(seed, S.cfg));
};
$('#finLobby').onclick = () => { if (!net.isHost) return; net.state({ ph: 'lobby', id: 'lobby' }); match.clear(); leaveGame(); show('lobby'); renderLobby(); announce(); syncSocial(); };
$('#finMenu').onclick = async () => { modal('#final', false); if (mode === 'online') await leaveLobby(); else { match.clear(); leaveGame(); mode = 'none'; show('home'); } };

$('#setupBack').onclick = () => show('home');
$('#setupStart').onclick = () => { audio.click(); startSolo(); };
$('#btnCreate').onclick = createLobby;
$('#btnJoin').onclick = () => joinLobby($('#joinCode').value);
$('#joinCode').addEventListener('keydown', e => { if (e.key === 'Enter') joinLobby($('#joinCode').value); });
$('#lobbyLeave').onclick = leaveLobby;
$('#lobbyReady').onclick = () => { const me = net.players.find(p => p.id === net.id); net.update({ ready: !(me && me.ready) }); };
$('#lobbyStart').onclick = () => { audio.click(); hostStart(); };
$('#lobbyCode').onclick = () => { try { navigator.clipboard.writeText(net.code); toast('Code kopiert.'); } catch (_) {} };
$('#btnSettings').onclick = () => { modal('#settings', true); renderPrefs(); };
$('#settingsClose').onclick = () => modal('#settings', false);

const PREF_OPT = {
  quality: [['auto', 'Auto'], ['low', 'Niedrig'], ['medium', 'Mittel'], ['high', 'Hoch']],
  aim: [['off', 'Aus'], ['short', 'Kurz'], ['normal', 'Normal'], ['long', 'Lang']],
  names: [[true, 'An'], [false, 'Aus']],
  follow: [[true, 'Hinter den Ball'], [false, 'Nicht drehen']],
  aimMode: [['sling', 'Schleuder (zurückziehen)'], ['direct', 'Direkt (Zugrichtung)']],
  camInvert: [[false, 'Normal'], [true, 'Umgekehrt']],
};
function renderPrefs() {
  for (const k of Object.keys(PREF_OPT)) segOptions(document.querySelector(`[data-pref="${k}"]`), PREF_OPT[k], prefs[k], v => { prefs[k] = v === 'true' ? true : v === 'false' ? false : v; LS.set('mgPrefs', prefs); renderPrefs(); });
  const vol = $('#prefVolume'); vol.value = prefs.volume;
  vol.oninput = () => { prefs.volume = Number(vol.value); audio.setVolume(prefs.volume / 100); LS.set('mgPrefs', prefs); };
}

/* Solo-Einrichtung: Konfiguration neu zeichnen */
function renderSolo() { renderCfg($('#setupCfg'), soloCfg, () => { LS.set('mgSolo', soloCfg); renderSolo(); }, true, ['diff', 'holes', 'biome', 'maxStrokes', 'timeLimit']); }
$('#btnSolo').onclick = () => { show('setup'); renderSolo(); renderColors('setup'); bindName(); };

/* Start */
show('home');
bindName();
if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => bindName());
addEventListener('beforeunload', () => { if (mode === 'online') net.leave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'solo' && G && $('#menu').hidden) toggleMenu(true); });
const joinParam = params.get('join');
if (joinParam) setTimeout(() => joinLobby(joinParam), 400);

/* Testzugang */
window.__mg = {
  get G() { return G; }, get S() { return match.S; }, match, net, cam, prefs,
  shoot: (dx, dz, power) => doShoot(norm2(dx, dz), power),
  shootV: (dx, dz, v) => doShoot(norm2(dx, dz), Math.pow(Math.max(0, (v / VMAX - 0.04) / 0.96), 1 / 1.18)),
  canShoot, gameTime, now,
  pause: v => toggleMenu(v),
};
