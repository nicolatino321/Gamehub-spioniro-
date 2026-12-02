/**
 * main.js – Minigolf: Bildschirme, Solo/Lobby, Spielschleife, Zielen & Schlagen, Synchronisation.
 * ES-Modul ohne Build; THREE r128 liegt global vor.
 */
import { DIFFS, ARCHETYPES, VMAX, R, CUP_R, PHYS_DT, GEN_VERSION } from './core/const.js';
import { randomSeed } from './core/rng.js';
import { BIOMES, BIOME_IDS } from './course/biomes.js';
import { buildHole, planMatch, generateHole } from './course/index.js';
import { createBall, placeBall, shoot, stepBall, simulate, nudgeResting, safeSpot } from './physics/ball.js';
import { stepFall, createDrop, stepDrop } from './physics/fall.js';
import { buildWorld } from './render/world.js';
import { createBalls, colorCss, trailId } from './render/balls.js';
import { ballImage, availableIndexes, skinName, SOLID_COUNT, onSkinsChanged, customSkin, customDef, isCustom } from './render/ballskins.js';
import { createFx } from './render/fx.js';
import { createCamera } from './render/camera.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createNet, netAvailable, realtimeClient } from './net.js';
import { createMatch, standings, scoreName, penaltyScore } from './match.js';
import { createProgress, sessionStore } from './sync.js';
/** Diagnose-Protokoll (games/shared/mp-debug.js); ohne das Skript passiert nichts. */
const dbg = (kind, data) => { try { if (window.SpioniroMpDebug) window.SpioniroMpDebug.log('golf', kind, data); } catch (_) {} };
/** Text/HTML nur setzen, wenn er sich ändert (verhindert Flackern und neu startende Animationen). */
const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
const setHtml = (el, h) => { if (el && el.__h !== h) { el.__h = h; el.innerHTML = h; } };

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
const profile = LS.get('mgProfile', { name: '', color: Math.floor(Math.random() * SOLID_COUNT) });
const ALL_DIFFS = DIFFS.map(d => d.id);
const CFG0 = { diff: 1, holes: 6, biome: 'random', maxStrokes: 'auto', timeLimit: 0, vis: 'private', coll: false, mixDiffs: ALL_DIFFS.slice(), mixBiomes: BIOME_IDS.slice() };
const soloCfg = LS.get('mgSolo', { ...CFG0 });
const lobbyCfg = LS.get('mgLobby', { ...CFG0, timeLimit: 120 });
lobbyCfg.vis = 'private';                                 // öffentliche Lobbys gibt es nicht mehr (alte Einstellung überschreiben)
if (params.get('quality')) prefs.quality = params.get('quality');
for (const c of [soloCfg, lobbyCfg]) if (c.biome !== 'random' && c.biome !== 'mixed' && !BIOMES[c.biome]) c.biome = 'random';   // z. B. entfernte Tropeninseln
// Auswahl für „Gemischt“: nur gültige Einträge, nie leer (sonst alles)
const mixDiffsOf = c => { const v = (Array.isArray(c.mixDiffs) ? c.mixDiffs : []).map(Number).filter(x => ALL_DIFFS.includes(x)); return v.length ? [...new Set(v)] : ALL_DIFFS.slice(); };
const mixBiomesOf = c => { const v = (Array.isArray(c.mixBiomes) ? c.mixBiomes : []).filter(x => BIOMES[x]); return v.length ? [...new Set(v)] : BIOME_IDS.slice(); };
for (const c of [soloCfg, lobbyCfg]) { c.mixDiffs = mixDiffsOf(c); c.mixBiomes = mixBiomesOf(c); }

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
  const mix = c.diff === 'mix', mixDiffs = mixDiffsOf(c);
  // Auto-Schläge im Mix: 10 bei allen Stufen, sonst das Maximum der gewählten Stufen
  const autoMix = mixDiffs.length === ALL_DIFFS.length ? 10 : Math.max(...mixDiffs.map(i => DIFFS[i].maxStrokes));
  // Schlaglimit immer automatisch nach Schwierigkeit (7/9/11/13; Mix: 10) – keine Auswahl mehr
  return { coll: !!c.coll, mix, mixDiffs, mixBiomes: c.biome === 'mixed' ? mixBiomesOf(c) : null, diff: D.id, holes: Number(c.holes) || 6, biome: c.biome, maxStrokes: mix ? autoMix : D.maxStrokes, timeLimit: Number(c.timeLimit) || 0 };
}

let screen = 'home';      // vor dem Renderer: resize() liest es beim Start (auf dem Handy sonst Absturz „before initialization“)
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
function show(name) {
  screen = name;
  $$('.mp-screen').forEach(s => s.hidden = s.dataset.screen !== name);
  document.body.classList.toggle('in-game', name === 'game');
  $('#app').dataset.screen = name;
  if (name === 'home') { if (startMenu) startMenu.reset(); }
}
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('is-on'), ms); }
function loading(on, text = 'Bahn wird erzeugt …', sub = '') { $('#loading').hidden = !on; $('#loadingText').textContent = text; $('#loadingSub').textContent = sub; }
function modal(id, on) { $(id).hidden = !on; }

/* ═════════════ Konfiguration (UI) ═════════════ */
const OPT = {
  diff: [...DIFFS.map(d => [d.id, d.name]), ['mix', 'Gemischt']],
  holes: [[3, '3'], [6, '6'], [9, '9'], [18, '18']],
  biome: [['random', 'Zufällig'], ['mixed', 'Gemischt'], ...BIOME_IDS.map(id => [id, BIOMES[id].name])],
  timeLimit: [[0, 'Aus'], [60, '60 s'], [90, '90 s'], [120, '2 min'], [180, '3 min']],
  vis: [['private', 'Privat (Code/Einladung)'], ['public', 'Öffentlich']],
};
const LABEL = { mixDiffs: 'Im Mix', mixBiomes: 'Welten im Mix', diff: 'Schwierigkeit', holes: 'Bahnen', biome: 'Themenwelt', timeLimit: 'Zeit je Bahn', vis: 'Sichtbarkeit' };
const DIFF_DESC = {
  mix: 'Jede Bahn hat eine zufällige Schwierigkeit und Form – tippe unten an, welche Stufen im Mix vorkommen.',
  ...[
  'Kurze, breite Bahnen, wenige Hindernisse, sanfte Kurven.',
  'Längere Bahnen, Höhenunterschiede, gelegentlich bewegliche Hindernisse und Abkürzungen.',
  'Enge Bahnen, Schanzen, offene Kanten, mehrere bewegliche Hindernisse.',
  'Präzisionspassagen, schwierige Sprünge, viele Hindernisse – nur für Profis.',
  ]};
function segOptions(el, opts, value, onPick, disabled) {
  el.innerHTML = opts.map(([v, l]) => `<button type="button" class="seg-btn${String(v) === String(value) ? ' is-on' : ''}" data-v="${esc(v)}"${disabled ? ' disabled' : ''}>${esc(l)}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { audio.click(); onPick(b.dataset.v); });
}
const syncBallPrev = () => {
  $$('.ball-prev').forEach(el => { el.src = ballImage(profile.color, 72); }); $$('[data-ballname]').forEach(el => { el.textContent = skinName(profile.color); });
  // Fortschritt zum nächsten Ball – welcher es ist, bleibt eine Überraschung
  const P = window.SpioniroProgress, acc = window.SpioniroAccount, logged = !!(acc && acc.isLoggedIn && acc.isLoggedIn());
  const hint = logged ? (P && P.nextHint ? P.nextHint('ball') : '') : 'Mit Konto schaltest du in Online-Runden weitere Bälle frei.';
  $$('[data-ballnext]').forEach(el => { el.textContent = hint; el.hidden = !hint; });
};
function renderColors(sel, taken = []) {
  const host = document.querySelector(`[data-colors="${sel}"]`);
  if (!host) return;
  myColor();
  host.innerHTML = availableIndexes().map(i => `<button type="button" class="ball-opt${i === profile.color ? ' is-on' : ''}" data-c="${i}" aria-label="${esc(skinName(i))}" title="${esc(skinName(i))}"${taken.includes(i) && i !== profile.color ? ' disabled' : ''}><img src="${ballImage(i, 44)}" alt="" width="44" height="44" draggable="false"></button>`).join('');
  host.querySelectorAll('.ball-opt').forEach(b => b.onclick = () => {
    audio.click();
    profile.color = isCustom(b.dataset.c) ? b.dataset.c : Number(b.dataset.c); LS.set('mgProfile', profile);
    renderColors(sel, taken);
    if (net.active) net.update({ color: profile.color, skin: customDef(profile.color) });
    if (screen === 'lobby') renderLobby();
  });
  syncBallPrev();
}
function ballPickEl(tag) {
  const d = document.createElement('div'); d.className = 'ball-pick';
  d.innerHTML = `<div class="panel-title">Dein Ball <small class="ball-name" data-ballname></small></div><div class="ball-stage"><img class="ball-prev" alt="" width="72" height="72" draggable="false"></div><div class="ball-colors" data-colors="${tag}"></div><small class="ball-next" data-ballnext hidden></small>`;
  return d;
}
/** Alle Ball-Auswahlen neu zeichnen (z. B. nach Freischaltung oder wenn ein Ball-Bild geladen ist). */
function refreshBallPickers() {
  renderColors('solo');
  if (screen === 'lobby' || net.active) { renderColors('lobby', net.players.filter(p => p.id !== net.id).map(p => p.color)); renderLobby(true); }
}
onSkinsChanged(() => refreshBallPickers());
function bindName() {
  $$('.mg-name').forEach(inp => {
    const acc = window.SpioniroAccount && window.SpioniroAccount.getDisplayName && window.SpioniroAccount.getDisplayName();
    const v = acc || profile.name || '';
    if (inp.value !== v && document.activeElement !== inp) inp.value = v;
    if (inp.disabled !== !!acc) inp.disabled = !!acc;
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

let netEp = 0;
const match = createMatch({
  now, isHost, myId,
  publish(S) {
    if (mode === 'online') {
      net.state(S);
      if (net.isHost && (S.ep | 0) !== netEp) { netEp = S.ep | 0; net.update({ ep: netEp }); }   // Host-Epoche in der Presence: bei zwei Ansprüchen gewinnt die höhere
    }
    onState(S);
  },
  generate: (entry, idx) => generateFor(entry, idx),
  log: (k, d) => dbg('host-' + k, d),
  pubMin: () => (mode !== 'online' ? 250 : net.congested ? 700 : net.players.length >= 6 ? 400 : 250),
});
/**
 * Eigener Fortschritt (Schläge, Ruheposition, eingelocht, geladen, „weiter“) – zuverlässig mit Sequenznummer und
 * Wiederholung bis zur Bestätigung durch den Host; online zusätzlich im sessionStorage (übersteht Neuladen).
 */
const prog = createProgress({
  store: sessionStore(),
  now: () => now(),
  send: m => { if (isHost()) { match.handle(myId(), m); return true; } return net.ev(m); },
  log: (k, d) => dbg(k, d),
});
prog.bind(null);
let pendSince = 0, netSoft = false;

let lastHostToast = -1e9, leftMatchId = null;
const net = createNet({
  onPlayers(list) { list.forEach(p => { if (p.skin) ensureSkin(p.skin, false); }); if (isHost() && match.S) match.roster(list.map(p => ({ id: p.id, name: p.name, color: p.color, skin: p.skin, avatar: p.avatar, trail: p.trail }))); renderLobby(); syncSocial(); announce(); },
  onSettings(s) { Object.assign(lobbyCfg, s); renderLobby(); },
  onState(S) {
    if (S && leftMatchId && S.id === leftMatchId) return;               // ich bin schon in der Lobby; das alte Ergebnis bleibt außen vor
    if (S && S.ph === 'lobby') { match.clear(); leaveGame(); show('lobby'); renderLobby(); return; }
    if (match.apply(S)) onState(match.S);
  },
  onEvent(from, m) { match.handle(from, m); },
  onBall(b) { remoteBall(b); },
  onPush(m) { remotePush(m); },
  onStatus(st) {
    netSoft = st === 'reconnecting' || st === 'offline';
    if (lobbyUi) lobbyUi.status(st === 'offline' ? 'Verbindung unterbrochen – verbinde neu …' : '', st === 'offline');
    if (st === 'offline' && !G) toast('Verbindung unterbrochen – verbinde neu …');
    if (st === 'online' && G) toast('Wieder verbunden.');
    updateNetBadge();
  },
  onKicked() { toast('Du wurdest aus der Lobby entfernt.'); prog.forget(); prog.bind(null); leaveGame(); show('home'); },
  onHostChange(h, prev) {
    renderLobby();
    if (prev && h === net.id && match.S) {
      match.adopt();                                                      // Zustand übernehmen, Epoche erhöhen, sofort verteilen
      if (performance.now() - lastHostToast > 30000) { lastHostToast = performance.now(); toast('Du bist jetzt Host.'); }
    }
    prog.kick('host-change');                                             // offenen Fortschritt sofort an den (neuen) Host
  },
  onResync(why) { prog.kick(why); },
});
/** Dezenter Hinweis bei echten Verbindungsproblemen bzw. wenn der eigene Fortschritt länger unbestätigt ist. */
function updateNetBadge() {
  const el = $('#netBadge'); if (!el) return;
  let txt = '';
  if (mode === 'online' && net.active) {
    if (prog.pending) { if (!pendSince) pendSince = performance.now(); } else pendSince = 0;
    if (netSoft) txt = 'Verbindung wird wiederhergestellt …';             // erst nach 2 s ohne Verbindung (net.js)
    else if (pendSince && performance.now() - pendSince > 4000) txt = 'Spielstand wird abgeglichen …';
  } else pendSince = 0;
  if (el.textContent !== txt) el.textContent = txt;
  if (el.hidden !== !txt) el.hidden = !txt;
}
setInterval(() => {
  if (mode === 'online') {
    prog.tick();
    // Host im Hintergrund-Tab: requestAnimationFrame steht still – der Match-Takt läuft hier weiter (Fristen, Veröffentlichen)
    if (document.hidden && isHost() && match.S) match.tick();
  }
  updateNetBadge();
}, 250);

/* ═════════════ Lobby ═════════════ */
/** Ausgerüstete Ballspur aus dem Levelsystem (progress.js) – nur mit Konto */
function myTrail() { const P = window.SpioniroProgress; return (P && P.equipped && trailId(P.equipped('trail'))) || ''; }
/** Gewählter Ball, falls (noch) nicht freigeschaltet: der passende einfarbige */
function myColor() { if (!availableIndexes().includes(profile.color)) profile.color = (Number(profile.color) || 0) % SOLID_COUNT; return profile.color; }
/** Konto-ID für Profil-Link, Freund-Knopf und Profilrahmen in der Lobby (Gäste: keine) */
function myUid() { const a = window.SpioniroAccount; return (a && a.isLoggedIn && a.isLoggedIn() && a.getUserId && a.getUserId()) || ''; }
function identity() { return { name: displayName(), uid: myUid(), color: myColor(), skin: customDef(myColor()), trail: myTrail(), avatar: (window.SpioniroAccount && window.SpioniroAccount.getAvatar && window.SpioniroAccount.getAvatar()) || '' }; }
async function createLobby() {
  if (!netAvailable()) { toast('Online-Modus ist hier nicht verfügbar.'); return; }
  loading(true, 'Lobby wird erstellt …');
  try { mode = 'online'; await net.create(identity(), { ...lobbyCfg }); prog.bind(net.code); show('lobby'); renderLobby(); history.replaceState(null, '', '?join=' + net.code + (params.get('mock') ? '&mock=1' : '')); }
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
    // Gespeicherten Fortschritt VOR dem Verbinden laden: der Match-Zustand des Hosts kann schon eintreffen, während
    // net.join() noch auf die Spielerliste wartet – dann muss die Wiederherstellung (loadHole) ihn bereits kennen.
    prog.bind(code);
    await net.join(code, identity());
    // Läuft schon ein Match (Zustand kam während des Beitritts), NICHT zurück in die Lobby schalten – sonst stünde das
    // Spiel still (frame() rechnet nur im Spielbildschirm) und man bliebe für alle anderen stehen.
    if (!G) show('lobby');
    renderLobby();
    history.replaceState(null, '', '?join=' + code + (params.get('mock') ? '&mock=1' : ''));
  } catch (e) { mode = 'none'; prog.bind(null); toast(e.message || 'Beitritt fehlgeschlagen.'); show('home'); }
  finally { loading(false); }
}
async function leaveLobby() {
  leaveGame();
  match.clear();
  prog.forget(); prog.bind(null);
  await net.leave();
  mode = 'none';
  try { window.SpioniroSocial && window.SpioniroSocial.clearGameContext && window.SpioniroSocial.clearGameContext(); } catch (_) {}
  history.replaceState(null, '', location.pathname + (params.get('mock') ? '?mock=1' : ''));
  show('home');
}
let lobbySig = '';
function renderLobby(force) {
  if (screen !== 'lobby' && screen !== 'game') return;
  const list = net.players;
  // Nichts neu zeichnen, wenn sich nichts geändert hat (Presence-Meldungen kommen sehr oft)
  const sig = screen + '|' + net.code + '|' + net.hostId + '|' + net.id + '|' + JSON.stringify(lobbyCfg) + '|' + list.map(p => [p.id, p.uid, p.name, p.color, p.avatar, p.off].join(',')).join(';') + '|' + profile.color;
  if (!force && sig === lobbySig) return;
  lobbySig = sig;
  const D = DIFFS[lobbyCfg.diff];
  lobbyUi.render({
    code: net.code, isHost: net.isHost, cfg: lobbyCfg,
    players: list.map(p => ({ id: p.id, uid: p.uid, name: p.name, avatar: p.avatar, dot: colorCss(p.color || 0), ball: ballImage(p.color || 0, 34), host: p.id === net.hostId, me: p.id === net.id })),
    summary: `${D ? D.name : 'Gemischt'} · ${lobbyCfg.holes} Bahnen`,
    startText: 'Match starten',
    modeHint: lobbyCfg.coll ? 'Bälle stoßen sich ab: Wer auf einen anderen Ball trifft, schiebt ihn an.' : '',
  });
  renderColors('lobby', list.filter(p => p.id !== net.id).map(p => p.color));
  bindName();
}
function announce() {}                                    // keine öffentlichen Lobbys mehr: Lobbys sind nur per Code/Einladung erreichbar
let socialKey = '';
function syncSocial() {
  const S = window.SpioniroSocial;
  if (!S || !S.setGameContext || mode !== 'online' || !net.code) return;
  const key = [net.code, match.S ? match.S.id : '', lobbyCfg.vis, net.players.length].join('|');
  if (key === socialKey) return;
  socialKey = key;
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
  match.start(cfg, net.players.map(p => ({ id: p.id, name: p.name, color: p.color || 0, skin: p.skin, avatar: p.avatar, trail: p.trail })), seed, plan);
  announce(); syncSocial();
}

/* ═════════════ Solo ═════════════ */
let testSeed = params.get('seed') || '';
function startSolo(override) {
  mode = 'solo'; paused = false; pauseAcc = 0;
  prog.bind(null);                                       // allein: nichts zu speichern, der Host bin ich selbst
  const cfg = effCfg(override || soloCfg);
  const seedTxt = override ? '' : String(testSeed || '').trim();      // nur für Tests (?seed=… oder __mg.seed); im Menü gibt es keine Seed-Eingabe mehr
  const seed = /^\d{1,10}$/.test(seedTxt) ? Number(seedTxt) >>> 0 || 1 : randomSeed();
  const plan = planMatch(seed, cfg);
  if (params.get('arch') && ARCHETYPES[params.get('arch')]) plan.forEach(h => { h.arch = params.get('arch'); });   // Testhilfe
  fingerprints.length = 0;
  match.start(cfg, [{ id: 'me', name: displayName(), color: profile.color, skin: customDef(profile.color), trail: myTrail() }], seed, plan);
}

/* ═════════════ Spielzustand ═════════════ */
let G = null;            // aktuelles Match im Client
const UP = new THREE.Vector3(0, 1, 0);

/* Levelsystem: Online-Runden für neue Bälle melden. Der Server zählt nur, wenn ≥ 2 Konten dieselbe Runde begonnen
 * haben, die Mindestdauer erreicht ist und das Tageslimit nicht voll ist (supabase/schema/88_progression.sql). */
const roundsReported = { start: new Set(), end: new Set() };
function reportRound(S, me) {
  const P = window.SpioniroProgress;
  if (!P || mode !== 'online' || !me || me.spec || !S.id || !net.code) return;
  const key = String(net.code) + ':' + String(S.id), holes = S.plan ? S.plan.length : 0;
  if (!/^[A-Za-z0-9:_-]{6,80}$/.test(key) || ![3, 6, 9, 18].includes(holes)) return;
  if (S.ph !== 'final' && S.hole === 0 && !roundsReported.start.has(key)) { roundsReported.start.add(key); P.minigolfStart(key, holes, { seed: S.seed, settings: S.cfg, players: Object.values(S.P).filter(p => !p.spec).map(p => p.n) }); }
  if (S.ph === 'final' && !S.err && !roundsReported.end.has(key)) {
    roundsReported.end.add(key);
    // regulär: jede Bahn gespielt, keine verlassen
    const full = S.plan.every((_, i) => me.sc[i] != null) && !(me.lv && Object.keys(me.lv).length);
    if (full) P.minigolfFinish(key).then(r => { if (r && r.counted) refreshBallPickers(); });
  }
}

function onState(S) {
  if (!S) return;
  for (const id in S.P) if (S.P[id].sk) ensureSkin(S.P[id].sk, false);
  if (!G || G.matchId !== S.id) enterGame(S);
  const me = S.P[myId()];
  G.spectator = !me || !!me.spec;
  reportRound(S, me);
  if (me && !me.spec) {
    prog.sync(me.q | 0);                                   // Bestätigung: was der Host von mir übernommen hat
    // Abweichung trotz Bestätigung (sollte nie vorkommen) ins Diagnose-Protokoll
    if (!prog.pending && G.ball && S.hole === G.hole && S.ph === 'play' && !me.done && me.cur !== G.strokes) dbg('deviation', { hole: S.hole, host: me.cur, local: G.strokes, q: me.q | 0 });
  }
  reconcileOthers(S);
  // Bahn laden?
  if (S.info && (!G.info || G.hole !== S.hole || G.info.sig !== S.info.sig || G.info.attempt !== S.info.attempt)) loadHole(S);
  else if (!S.info && S.ph === 'loading') { loading(true, 'Bahn ' + (S.hole + 1) + ' wird erzeugt …', 'Jede Bahn wird vor dem Start mit Schuss-Simulationen auf Spielbarkeit geprüft.'); }
  // Phasen-Reaktionen
  if (G.lastPh !== S.ph) {
    const prev = G.lastPh; G.lastPh = S.ph;
    if (S.ph === 'play' && prev === 'countdown') { showMsg('Los!', '', 'big', 900); audio.count(true); }
    if (S.ph !== 'holeEnd') modal('#holeEnd', false);
    if (S.ph !== 'final') modal('#final', false);
  }
  // Zwischenwertung/Endergebnis erst, nachdem der Ball ins Loch gefallen ist und die Meldung zu sehen war
  const wait = G.holedT ? 2300 - (performance.now() - G.holedT) : 0;
  if (wait > 0 && (S.ph === 'holeEnd' || S.ph === 'final')) {
    clearTimeout(G.resT); G.resT = setTimeout(() => { if (G && match.S) onState(match.S); }, wait + 30);
  } else {
    if (S.ph === 'holeEnd') { if (!G.roundSnd) { G.roundSnd = true; audio.roundEnd(); } renderHoleEnd(); }
    if (S.ph === 'final') renderFinal();
  }
  if (me && G.ball && !me.spec) {
    if (me.cur > G.strokes) G.strokes = me.cur;            // Host-Zählung ist maßgeblich
    // „Verbindung weg“ gilt nur, solange ich wirklich weg war – bin ich wieder da, öffnet der Host die Bahn erneut
    if (me.done && !G.done && me.why !== 'left') { G.done = true; if (me.why === 'time') showMsg('Zeit abgelaufen', 'Schlaglimit + 1 gewertet', 'bad', 2200); if (me.why === 'limit' && !G.ball.holed) showMsg('Schlaglimit erreicht', `${penaltyScore(S.cfg)} Schläge gewertet`, 'bad', 2200); startSpectate(); }
  }
  G.dirtyHud = true;
}

function enterGame(S) {
  leaveGame(true);
  G = { matchId: S.id, hole: -1, info: null, C: null, world: null, ball: null, strokes: 0, done: false, lastPh: null, others: new Map(), physT: 0, lastRest: null, aim: null, kb: null, watch: null, dirtyHud: true, sendT: 0, restSendT: 0, holedT: 0, outT: 0, camManual: -10 };
  prog.begin(S.id);
  dbg('enter', { match: S.id, ep: S.ep | 0, v: S.v, hole: S.hole, ph: S.ph });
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
    G.C.terrain = { h: G.world.terrain.heightAt, water: G.world.T.waterY };      // fester Boden außerhalb der Bahn (nur im laufenden Spiel)
    G.done = false; G.strokes = 0; G.ball = null; G.watch = null; G.aim = null; G.kb = null; G.holedT = 0; G.outT = 0; G.roundSnd = false; G.fall = null; G.drop = null; G.lastZt = '';
    const me = match.S.P[myId()];
    if (me && !me.spec) {
      // Eigener gespeicherter Stand dieser Bahn (Neuladen) hat Vorrang vor dem evtl. veralteten Host-Stand:
      // Position, Schläge und „eingelocht“ kommen aus dem eigenen Schnappschuss, der Host bekommt ihn nachgeliefert.
      const sv = mode === 'online' ? prog.saved(match.S.id, myHole) : null;
      let pos = me.pos && !me.done ? me.pos : null, n = me.cur || 0, holed = !!me.done && me.why === 'holed';
      if (sv) { if (sv.p) pos = sv.p; n = Math.max(n, sv.n | 0); holed = holed || sv.st === 2; }
      const done = holed || (!!me.done && me.why !== 'left') || n >= match.S.cfg.maxStrokes;
      const p = pos ? { x: pos[0], y: pos[1], z: pos[2] } : { x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z };
      G.strokes = n;
      G.done = done;
      if (holed) { G.ball = null; dbg('restore', { hole: myHole, n, holed: true }); }       // schon eingelocht: zuschauen, nicht zurück an den Abschlag
      else {
        G.ball = createBall(p.x, p.y, p.z);
        placeBall(G.ball, p.x, p.y - R, p.z);
        G.lastRest = { x: p.x, y: p.y, z: p.z };
        balls.add(myId(), me.c, me.n, true, me.t);
        if (sv) dbg('restore', { hole: myHole, n, x: p.x, z: p.z });
      }
      // Stand erneut melden (falls der Host ihn nicht hat); ein beim Neuladen rollender Ball liegt jetzt wieder an der letzten Ruheposition
      if (sv) prog.set({ h: myHole, ld: myHole, n, st: holed ? 2 : 1 });
      else prog.set({ h: myHole, ld: myHole, n, p: pos ? [round(p.x), round(p.y), round(p.z)] : null, st: holed ? 2 : 1, ht: 0 });
    } else G.done = true;   // Zuschauer
    for (const [id, p] of Object.entries(match.S.P)) if (id !== myId() && !p.spec) { balls.add(id, p.c, p.n, false, p.t); const st = { buf: [], holed: p.done && p.why === 'holed', gone: p.done && p.why === 'holed', n: p.n, str: p.cur | 0 }; if (p.pos) st.buf.push({ t: 0, x: p.pos[0], y: p.pos[1], z: p.pos[2], vx: 0, vz: 0 }); else st.buf.push({ t: 0, x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z, vx: 0, vz: 0 }); G.others.set(id, st); }
    cam.setMode('ball');
    if (!loadHole.boardSet) { loadHole.boardSet = true; if (innerWidth < 640 || innerHeight < 520) { $('#board').classList.add('closed'); $('#boardToggle').setAttribute('aria-expanded', 'false'); } }   // Handy: Wertung erst auf Wunsch aufklappen
    const tgt = G.ball ? G.ball : { x: G.C.tee.x, y: G.C.tee.h, z: G.C.tee.z };
    cam.setTarget(tgt, true);
    const d = aimDirFor(tgt);
    cam.behind(d[0], d[1], true); cam.reset();
    G.physT = gameTime();
    $('#menuSeed').textContent = `Seed ${match.S.seed} · Bahn ${myHole + 1}: ${info.seed}/${info.attempt} · Generator v${GEN_VERSION}`;
    showIntro();
    loading(false);
    if (G.done) startSpectate();
    G.dirtyHud = true;
  }, 30);
}
function showIntro() {
  const B = BIOMES[G.info.biome] || {};
  const ramp = G.C.ramps && G.C.ramps.length;
  showMsg(`Bahn ${G.hole + 1}`, `${B.name || ''} · ${ARCHETYPES[G.C.spec.arch] || ''} · Par ${G.info.par}${ramp ? ' · Abkürzung' : ''}`, 'big', 2400);
  // Beim ersten Mal erklären, was die Rampe neben der Bahn bedeutet
  if (ramp) {
    let seen = 0; try { seen = Number(localStorage.getItem('mgRampSeen') || 0); } catch (_) {}
    if (seen < 2) {
      try { localStorage.setItem('mgRampSeen', String(seen + 1)); } catch (_) {}
      const matchId = G.matchId, hole = G.hole;
      setTimeout(() => { if (G && G.matchId === matchId && G.hole === hole && match.S && match.S.ph === 'play') showMsg('Abkürzung', 'Die Rampe neben der Bahn: kräftig draufschießen und über die Landschaft zur anderen Bahn fliegen', '', 3600); }, 2800);
    }
  }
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
  return !!(G && G.ball && S && S.ph === 'play' && !G.done && G.ball.rest && !G.ball.holed && !G.ball.out && !G.outT && !paused && G.strokes < S.cfg.maxStrokes
    && !(S.endAt && now() >= S.endAt));                                    // nach Zeitablauf kein Schlag mehr (der Host gibt nur eine kurze Nachfrist für Unterwegs-Bälle)
}
function doShoot(dir, power) {
  if (!canShoot()) return;
  const v = VMAX * (0.04 + 0.96 * Math.pow(clamp(power, 0, 1), 1.18));
  G.lastRest = { x: G.ball.x, y: G.ball.y, z: G.ball.z };
  const sx = G.ball.x, sy = G.ball.y, sz = G.ball.z;
  shoot(G.ball, dir[0], dir[1], v);
  G.physT = gameTime();
  G.strokes++;
  prog.set({ h: G.hole, n: G.strokes, st: 0 });
  audio.putt(power);
  bumpStrokes();
  G.aim = null; G.kb = null; fx.aim(null);
  // Andere bilden den Schlag selbst nach (eine Nachricht statt Positionsstrom); mit Ball-Kollision wird gestreamt
  if (sendShot(sx, sy, sz, dir[0], dir[1], v, G.physT)) G.sendT = performance.now(); else sendBall(true);
}
function bumpStrokes() { const b = $('#hudStrokes'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); G.dirtyHud = true; }
function penalty(text) {
  G.strokes++;
  prog.set({ h: G.hole, n: G.strokes });
  showMsg(text, '+1 Strafschlag', 'bad', 1700);
  audio.penalty();
  bumpStrokes();
}
function resetBall(withPenalty) {
  if (!G || !G.ball || G.ball.holed || G.done) return;
  const p = G.lastRest || { x: G.C.tee.x, y: G.C.tee.h + R, z: G.C.tee.z };
  if (withPenalty) penalty('Ball zurückgesetzt');
  const sp = safeSpot(G.C, gameTime(), p.x, p.y, p.z);            // nie mitten in ein bewegliches Hindernis zurücksetzen
  placeBall(G.ball, sp.x, sp.y - R, sp.z);
  G.ball.ghost = true;
  G.outT = 0; G.fall = null; G.drop = null;
  cam.setTarget(G.ball, true);
  afterRest();
}
function afterRest() {
  const b = G.ball;
  G.lastRest = { x: b.x, y: b.y, z: b.z };
  prog.set({ h: G.hole, n: G.strokes, p: [round(b.x), round(b.y), round(b.z)], st: 1 });
  // Ruhebild nur ohne Nachbildung (Ball-Kollision). Mit Nachbildung bleibt die Simulation der anderen an genau derselben
  // Stelle stehen; Abweichungen (z. B. nach Zurücksetzen) zieht der verbindliche Host-Stand nach.
  if (!replayOn()) sendBall(true);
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
      if (e.kind === 'bumper' || e.kind === 'spring') { fx.FX.bumper(e.x, e.y, e.z); G.world.course.bump(e.ref, t); } else if (e.v > 1.2) fx.FX.hit(e.x, e.y, e.z, e.v);
    } else if (e.t === 'land') { audio.land(e.v); fx.FX.land(e.x, e.y - R, e.z, e.v); if (e.surf === 1) fx.FX.sand(e.x, e.y, e.z); }
    else if (e.t === 'boost') { audio.boost(); fx.FX.boost(e.x, e.y, e.z); }
    else if (e.t === 'tele') { audio.tele(); fx.FX.tele(e.x, e.y, e.z); fx.FX.tele(e.x2, e.y2, e.z2); cam.setTarget({ x: e.x2, y: e.y2, z: e.z2 }, true); }
    else if (e.t === 'lip') audio.hit(1.2, 'post');
    else if (e.t === 'holed') onHoled();
    else if (e.t === 'water') { audio.water(); fx.FX.water(e.x, e.y, e.z); G.outT = performance.now(); G.fall = { t: 0, sunk: true, sunkT: 0 }; G.ball.vy = -0.5; penalty('Wasser!'); }
    else if (e.t === 'fall') { audio.fall(); G.outT = performance.now(); G.fall = { t: 0, sunk: false }; penalty('Ins Aus!'); }
    else if (e.t === 'hop') audio.land(1.6);
    else if (e.t === 'rescue') { audio.hit(0.8, 'post'); cam.setTarget(G.ball, true); showMsg('Zurück auf die Bahn', 'Eingeklemmt – kein Strafschlag', '', 1600); }
    else if (e.t === 'rest') afterRest();
  }
}
function onHoled() {
  const S = match.S, b = G.ball;
  G.holedT = performance.now();
  G.done = true;
  G.drop = createDrop(G.C.cup, b.x, b.y, b.z, b.vx, b.vz);
  const own = prog.snap ? { ...(prog.snap.sc || {}) } : {};
  own[G.hole] = G.strokes;
  prog.set({ h: G.hole, n: G.strokes, st: 2, ht: now(), sc: own });       // verbindlich: wird wiederholt, bis der Host es bestätigt
  audio.hit(1.6, 'post');                                   // Klonk: Ball fällt in den Schacht
  sendBall(true, 'h');
  const matchId = G.matchId, hole = G.hole;
  setTimeout(() => {                                         // danach erst Jubel und Meldung
    if (!G || G.matchId !== matchId || G.hole !== hole) return;
    audio.holed();
    fx.FX.holed(G.C.cup.x, G.C.cup.h, G.C.cup.z);
    showMsg(scoreName(G.strokes, G.info.par), `${G.strokes} ${G.strokes === 1 ? 'Schlag' : 'Schläge'} · Par ${G.info.par}`, G.strokes <= G.info.par ? 'good' : 'big', 2600);
  }, 950);
  setTimeout(() => { if (G && G.matchId === matchId && G.hole === hole && G.done) startSpectate(); }, 2300);
  void S; void b;
}

/** Ereignisse der Fall-/Loch-Simulation (nur Ton und Effekte). */
function fallEv(e) {
  if (e.t === 'splash') { audio.water(); fx.FX.water(e.x, e.y, e.z); }
  else if (e.t === 'thud') { audio.land(Math.min(4, e.v)); fx.FX.land(e.x, e.y - R, e.z, Math.min(4, e.v)); }
  else if (e.t === 'cupfloor') audio.hit(Math.min(1.4, 0.6 + e.v * 0.2), 'post');
  else if (e.t === 'cupwall') audio.hit(Math.min(1.1, 0.4 + e.v * 0.3), 'post');
}
const DROP_HIDE = 1.25;      // Sekunden nach dem Einlochen: Ball liegt im Schacht und wird ausgeblendet

/* ═════════════ Fremde Bälle ═════════════ */
/**
 * Fremde Bälle werden NACHGEBILDET statt gestreamt: Die Physik ist deterministisch (fester Zeitschritt, gleiche Bahn,
 * bewegliche Hindernisse hängen nur an der gemeinsamen Spielzeit). Je Schlag geht EINE Nachricht an alle
 * ({k:'s'}: Startpunkt, Richtung, Tempo, Spielzeit) – jeder Client simuliert den Ball selbst, flüssig wie den eigenen.
 * Ein Positionsstrom (vorher 10 Hz je rollendem Ball an alle Mitspieler) sprengte bei 6–8 Spielern das Nachrichtenlimit
 * des Realtime-Servers („Too many messages per second“, im Test gegen den echten Server belegt).
 *  • Seltene Korrekturbilder (2 Spieler alle 0,7 s … 8 Spieler alle 4 s) vergleichen mit der Nachbildung; weicht sie
 *    ab (> 0,5), geht der Ball in die Interpolation der Bilder über.
 *  • Das Ruhebild bzw. der verbindliche Host-Stand beendet die Nachbildung; kleine Abweichungen gleiten weich aus.
 *  • Mit Ball-Kollision (Stöße anderer Spieler sind nicht vorhersagbar) wird wie bisher gestreamt.
 */
const nPlayers = () => (mode === 'online' ? Math.max(2, net.players.length) : 2);
const replayOn = () => !(match.S && match.S.cfg && match.S.cfg.coll);
/** Abstand der Ball-Bilder: Stream (Kollision) 100–350 ms; sonst nur Korrekturbilder 0,7–4 s. Bei Server-Engpass seltener. */
function ballInterval() {
  const n = nPlayers();
  const base = replayOn() ? clamp(700 * (n - 1), 700, 4000) : clamp(50 * (n - 1), 100, 350);
  return net.congested ? Math.max(base, 1500) * 2 : base;
}
const interpDelay = () => (replayOn() ? 260 : ballInterval() * 1.5 + 60);
function sendBall(force, st) {
  if (mode !== 'online' || !G || !G.ball) return;
  const t = performance.now();
  const b = G.ball;
  if (!force && t - G.sendT < (b.rest ? (replayOn() ? 30000 : 5000) : ballInterval())) return;
  G.sendT = t;
  net.ball({ id: net.id, h: G.hole, t: net.now(), gt: round(G.physT), x: round(b.x), y: round(b.y), z: round(b.z), vx: round(b.vx), vz: round(b.vz), m: b.rest ? 0 : 1, n: G.strokes, st: st || (b.holed ? 'h' : '') });
}
/** Schlag an alle: genügt, damit jeder den Ball selbst nachbilden kann. Doppelt Empfangenes wird erkannt (Schlagnummer). */
function sendShot(x, y, z, dx, dz, v, gt) {
  if (mode !== 'online' || !G || !replayOn()) return false;
  const msg = { k: 's', id: net.id, h: G.hole, t: net.now(), gt, x, y, z, dx, dz, v, n: G.strokes };
  net.shot(msg);
  return true;
}
function otherState(id) {
  let o = G.others.get(id);
  if (!o) { const P = match.S && match.S.P[id]; if (!P || P.spec) return null; balls.add(id, P.c, P.n, false, P.t); o = { buf: [], holed: false, n: P.n }; G.others.set(id, o); }
  return o;
}
/** Nachbildung beenden und mit der aktuellen (nachgebildeten) Position in die Bild-Interpolation übergehen. */
function endSim(o, why) {
  if (!o.sim) return;
  const b = o.sim, tn = mode === 'online' ? net.now() : now();
  o.buf = [{ t: tn - interpDelay() - 1, x: b.x, y: b.y, z: b.z, vx: 0, vz: 0, m: 0 }];
  o.sim = null; o.simTrail = null;
  if (why) dbg('ball-sim-end', { why });
}
function remoteBall(p) {
  if (!G || !G.C || p.h !== G.hole || p.id === myId() || !Number.isFinite(p.t)) return;
  const o = otherState(p.id); if (!o) return;
  o.lastRecv = performance.now();
  if (p.n != null && !(o.str > p.n)) o.str = p.n;                 // Schläge des anderen auf dieser Bahn (Kollision erst nach dem ersten Schlag)
  if (p.k === 's') {                                               // Schlag → selbst nachbilden
    if (o.simN === p.n || !(p.v > 0) || !Number.isFinite(p.gt)) return;   // doppelt oder ungültig
    o.simN = p.n;
    if (o.holed && !o.authHoled) { o.holed = false; o.drop = null; }
    const b = createBall(p.x, p.y, p.z);
    placeBall(b, p.x, p.y - R, p.z);
    shoot(b, p.dx, p.dz, p.v);
    o.sim = b; o.simT = p.gt; o.simTrail = [];
    dbg('ball-sim', { id: p.id, n: p.n });
    o.buf = [];
    return;
  }
  if (p.st === 'h') { o.authHoled = true; markOtherHoled(o, true); }
  if (o.sim) {
    // Ruhebild beendet die Nachbildung; Korrekturbild nur bei Abweichung
    if (!p.m) endSim(o);
    else if (Number.isFinite(p.gt) && o.simTrail && o.simTrail.length) {
      let best = null;
      for (const q of o.simTrail) if (!best || Math.abs(q[0] - p.gt) < Math.abs(best[0] - p.gt)) best = q;
      if (best && Math.abs(best[0] - p.gt) < 0.2 && Math.hypot(best[1] - p.x, best[3] - p.z) > 0.5) endSim(o, 'diverged');
      else return;                                                 // Nachbildung stimmt: Bild nicht nötig
    } else return;
  } else if (!p.m && o.holed && !o.authHoled) { o.holed = false; o.drop = null; }   // Nachbildung hatte fälschlich eingelocht
  // nach Zeit einsortieren (Nachrichten können vertauscht ankommen), Duplikate verwerfen
  const smp = { t: p.t, x: p.x, y: p.y, z: p.z, vx: p.vx || 0, vz: p.vz || 0, m: p.m };
  let i = o.buf.length;
  while (i > 0 && o.buf[i - 1].t > smp.t) i--;
  if (i > 0 && o.buf[i - 1].t === smp.t) return;
  o.buf.splice(i, 0, smp);
  if (o.buf.length > 30) o.buf.splice(0, o.buf.length - 30);
}
function markOtherHoled(o, fxOn) {
  if (o.holed) return;
  o.holed = true; o.holedT = performance.now();
  if (fxOn) { fx.FX.holed(G.C.cup.x, G.C.cup.h, G.C.cup.z); audio.hit(1, 'post'); }
}
/**
 * Verbindlicher Zustand des Hosts → Darstellung der anderen: Hat jemand eingelocht oder liegt sein Ball laut Host
 * woanders, als die (evtl. verlorenen) Ball-Bilder zeigen, wird die Darstellung nachgezogen. So bleibt niemand
 * „stehen“, auch wenn kein einziges Ball-Bild ankommt.
 */
function reconcileOthers(S) {
  if (!G || !G.C || S.hole !== G.hole || mode !== 'online') return;
  for (const [id, p] of Object.entries(S.P)) {
    if (id === myId() || p.spec) continue;
    const o = otherState(id); if (!o) continue;
    if (p.cur > (o.str | 0)) o.str = p.cur;
    if (p.done && p.why === 'holed' && !o.authHoled) { o.authHoled = true; if (!o.holed) { markOtherHoled(o, false); dbg('ball-fix', { id, why: 'holed' }); } }
    if (p.pos && !p.done) { const k = p.pos.join(','); if (o.authKey !== k) { o.authKey = k; o.auth = p.pos; o.authT = performance.now(); } }
  }
}
const simEvs = [];
/** Nachbildung bis zur aktuellen Spielzeit vorrechnen (fester Zeitschritt wie beim eigenen Ball). */
function stepSim(o) {
  const b = o.sim, t = gameTime();
  if (b.rest || b.out) return;
  if (b.holed) return;
  if (t - o.simT > 4) o.simT = t - 4;                              // sehr späte Nachricht: nicht ewig nachrechnen
  let n = 0;
  while (o.simT + PHYS_DT <= t && n++ < 600) {
    o.simT += PHYS_DT;
    simEvs.length = 0;
    stepBall(b, G.C, o.simT, PHYS_DT, simEvs);
    if (b.rest || b.holed || b.out) break;
  }
  const tr = o.simTrail;
  if (tr && (!tr.length || o.simT - tr[tr.length - 1][0] >= 0.05)) { tr.push([o.simT, b.x, b.y, b.z]); if (tr.length > 120) tr.shift(); }
}
const lastPos = new Map();
function updateOthers(dt) {
  const rt = (mode === 'online' ? net.now() : now()) - interpDelay();
  const maxEx = Math.min(1, ballInterval() / 1000) + 0.05;
  for (const [id, o] of G.others) {
    if (o.gone) { balls.set(id, 0, -999, 0, 0, 0, dt, true); continue; }   // war beim Laden schon eingelocht: kein Ball auf der Bahn
    let x, y, z, vx = 0, vz = 0;
    if (o.sim) {
      stepSim(o);
      const b = o.sim;
      if (b.holed && !o.holed) markOtherHoled(o, true);           // Nachbildung locht ein (der verbindliche Stand bestätigt es)
      if (b.out) endSim(o, 'out');                                  // ins Aus: der Spieler setzt zurück und meldet die neue Ruheposition
      else { x = b.x; y = b.y; z = b.z; vx = b.vx; vz = b.vz; }
    }
    if (x === undefined) {
      const buf = o.buf;
      // Der Host meldet eine neue Ruheposition, die durch kein Ball-Bild bestätigt wurde: nach 0,8 s dorthin gleiten
      // (statt stehen zu bleiben). Nur wenn die Meldung NACH dem letzten Ball-Bild kam – ein rollender Ball mit
      // verlorenen Bildern wird so nicht auf die alte Ruheposition zurückgezogen.
      const tp = performance.now();
      if (o.auth && !o.holed && o.authT > (o.lastRecv || 0) - 300 && tp - o.authT > 800 && tp - (o.lastRecv || 0) > 800) {
        const L = buf[buf.length - 1];
        if (!L || L.m || Math.hypot(L.x - o.auth[0], L.z - o.auth[2]) > 0.03 || Math.abs(L.y - o.auth[1]) > 0.06) {
          const tn = mode === 'online' ? net.now() : now();
          buf.push({ t: Math.max(tn, L ? L.t + 1 : tn), x: o.auth[0], y: o.auth[1], z: o.auth[2], vx: 0, vz: 0, m: 0 });
          if (buf.length > 30) buf.splice(0, buf.length - 30);
          dbg('ball-fix', { id, why: 'rest' });
        }
      }
      if (!buf.length) continue;
      let i = buf.length - 1;
      while (i > 0 && buf[i].t > rt) i--;
      const a = buf[i], b = buf[i + 1];
      if (b && b.t > a.t) {
        const span = (b.t - a.t) / 1000, k = clamp((rt - a.t) / (b.t - a.t), 0, 1);
        if (a.m && b.m && span < 0.6) {
          // kubisch (Hermite) mit den mitgesendeten Geschwindigkeiten: weiche Kurven auch bei seltenen Bildern
          const k2 = k * k, k3 = k2 * k, h00 = 2 * k3 - 3 * k2 + 1, h10 = k3 - 2 * k2 + k, h01 = -2 * k3 + 3 * k2, h11 = k3 - k2;
          x = h00 * a.x + h10 * span * a.vx + h01 * b.x + h11 * span * b.vx;
          z = h00 * a.z + h10 * span * a.vz + h01 * b.z + h11 * span * b.vz;
        } else { x = a.x + (b.x - a.x) * k; z = a.z + (b.z - a.z) * k; }
        y = a.y + (b.y - a.y) * k; vx = a.vx + (b.vx - a.vx) * k; vz = a.vz + (b.vz - a.vz) * k;
      }
      else {
        // Nach dem letzten Bild weiterrechnen – aber gebremst (ein rollender Ball wird langsamer) und nie ins Loch hinein:
        // Mit gleichbleibendem Tempo rollte der Ball der anderen über das Loch hinaus und wurde dann zurückgezogen.
        const ex = a.m ? clamp((rt - a.t) / 1000, 0, maxEx) : 0, sp = Math.hypot(a.vx, a.vz), DEC = 2.2;
        x = a.x; z = a.z;
        if (ex > 0 && sp > 1e-3) {
          const te = Math.min(ex, sp / DEC), dist = sp * te - 0.5 * DEC * te * te;
          const nx2 = a.x + a.vx / sp * dist, nz2 = a.z + a.vz / sp * dist;
          if (o.holed || Math.hypot(nx2 - G.C.cup.x, nz2 - G.C.cup.z) > CUP_R + R) { x = nx2; z = nz2; }
        }
        y = a.y; vx = a.m ? a.vx : 0; vz = a.m ? a.vz : 0;
      }
    }
    let hidden = false;
    o.vx = vx; o.vz = vz;
    if (o.holed) {
      if (!o.drop) o.drop = createDrop(G.C.cup, x, y, z, vx, vz);
      stepDrop(o.drop, dt, null);
      x = o.drop.x; z = o.drop.z; y = o.drop.y; hidden = o.drop.t > DROP_HIDE;
    }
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
  const raw = G.aim || G.kb;
  if (!raw || !canShoot()) { fx.aim(null); $('#power').hidden = true; G.aimShow = null; return; }
  // Anzeige glätten (Finger zittern, die Richtung ist nahe am Ball sehr empfindlich): Zeitkonstante ~40 ms, bei kleinem Zug träger
  const now = performance.now(), dtS = Math.min(0.1, (now - (G.aimT || now)) / 1000); G.aimT = now;
  let a = raw;
  if (G.aim) {
    if (!G.aimShow) G.aimShow = { dir: raw.dir.slice(), power: raw.power };
    const S = G.aimShow, k = 1 - Math.exp(-dtS * (raw.power < 0.15 ? 9 : 26));
    S.power += (raw.power - S.power) * k;
    let dx = S.dir[0] + (raw.dir[0] - S.dir[0]) * k, dz = S.dir[1] + (raw.dir[1] - S.dir[1]) * k; const l = Math.hypot(dx, dz);
    S.dir = l > 1e-4 ? [dx / l, dz / l] : raw.dir.slice();
    a = S;
  } else G.aimShow = null;
  // Nur die Schussrichtung als gerade Punktlinie – der Weg des Balls (Kurven, Banden) wird nicht verraten
  const mul = AIM_LEN[prefs.aim] ?? 1;
  let path = null, tip = null, tipD = 0;
  const bl = G.ball;
  if (mul > 0 && a.power > 0.02) {
    const total = (0.7 + a.power * 2.1) * mul;
    path = [bl.x, bl.y, bl.z];
    for (let d = 0.16; d <= total; d += 0.16) {
      const x = bl.x + a.dir[0] * d, z = bl.z + a.dir[1] * d, f = G.C.floorAt(x, z, bl.y + 0.4);
      path.push(x, f ? f.h + R : bl.y, z);
    }
    // Pfeilspitze am genauen Ende (stufenlos, springt nicht mit den Punkten)
    const tx = bl.x + a.dir[0] * total, tz = bl.z + a.dir[1] * total, tf = G.C.floorAt(tx, tz, bl.y + 0.4);
    tip = [tx, tf ? tf.h + R : bl.y, tz]; tipD = total;
  }
  fx.aim(G.ball, a.dir, a.power, path, !G.kb && prefs.aimMode === 'sling', tip, tipD);
  const pct = Math.round(a.power * 100);
  if (updateAimFx.last !== pct || $('#power').hidden) {          // DOM nur bei Änderung anfassen (kein Ruckeln)
    updateAimFx.last = pct;
    $('#power').hidden = false;
    $('#powerFill').style.width = pct + '%';
    $('#powerPct').textContent = pct + '%';
  }
}

let lastTap = null;
const touchW = () => Math.min(innerWidth, 1000);
const input = createInput(canvas, {
  aimZone() { if (!canShoot()) return null; const b = ballScreen(); return b.ok ? { x: b.x, y: b.y, r: zoneRadius() } : null; },
  aimStart(p) { G.kb = null; G.aim = aimFromPointer(p); updateAimFx(); },
  aimMove(p) { if (!G || !G.ball) return; G.aim = aimFromPointer(p); },     // Anzeige wird einmal je Bild aktualisiert (frame)
  aimEnd(cancel) {
    if (!G) return;
    const a = G.aim; G.aim = null; fx.aim(null); $('#power').hidden = true;
    if (!cancel && a && a.power >= 0.03) doShoot(a.dir, a.power);
  },
  aimCancel() { if (G) { G.aim = null; fx.aim(null); $('#power').hidden = true; } },
  // Maus und Finger drehen in dieselbe Richtung (vorher war Touch umgekehrt – fühlte sich auf dem Handy falsch an).
  // Mit dem Finger richtet sich die Empfindlichkeit nach der Bildschirmgröße: halbe Breite wischen ≈ Vierteldrehung, auf jedem Gerät gleich.
  orbit(dx, dy, pt) {
    const k = prefs.camInvert ? -1 : 1;
    if (pt === 'mouse') cam.rotate(-dx * 0.0065 * k, dy * 0.0055 * k);
    else cam.rotate(-dx / touchW() * 3.2 * k, dy / innerHeight * 3.0 * k);
  },
  // Schwung nach einem schnellen Wisch (nur Finger; seitlich), läuft weich aus
  fling(vx, vy, pt) {
    if (pt === 'mouse' || Math.abs(vx) < 180) return;
    const k = prefs.camInvert ? -1 : 1;
    cam.spin(clamp(-vx / touchW() * 3.2 * k * 0.6, -6, 6), 0);
  },
  down() { cam.stop(); },
  // Doppeltippen (Finger): Kamera wieder hinter den Ball – am Rechner gibt es dafür die Taste R
  tap(p, pt) {
    if (pt === 'mouse' || !G) return;
    const now = performance.now(), l = lastTap;
    lastTap = { t: now, x: p.x, y: p.y };
    if (l && now - l.t < 330 && Math.hypot(p.x - l.x, p.y - l.y) < 40) {
      lastTap = null;
      focusBall(); cam.reset();
      if (G.ball) { const d = aimDirFor(G.ball); cam.behind(d[0], d[1]); }
    }
  },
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

function toggleOverview() { if (!G) return; const on = cam.st.mode !== 'overview'; cam.setMode(on ? 'overview' : 'ball', G.C.bounds); syncCamButtons(); }
function focusBall() { if (!G) return; cam.setMode('ball'); if (G.ball && !G.done) { G.watch = null; cam.setTarget(G.ball, false); } syncCamButtons(); }
/** Karten-Knopf oben, „Zurück zum Ball“ unten (nur in der Kartenansicht). */
function syncCamButtons() {
  const ov = !!G && cam.st.mode === 'overview';
  $('#btnCamView').classList.toggle('is-on', ov);
  $('#btnCamViewTxt').textContent = ov ? 'Karte zu' : 'Karte';
  const back = $('#btnBackBall');
  const show = ov && screen === 'game' && $('#menu').hidden;
  if (back.hidden === show) back.hidden = !show;
  if (show) $('#btnBackBallTxt').textContent = G.ball && !G.done ? 'Zurück zum Ball' : 'Zurück zur Ansicht';
}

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
  setText($('#boardMine'), mine ? `Platz ${mine.rank}` : '');
  setHtml($('#boardList'), rows.map(r => {
    const st = r.done ? (r.why === 'holed' ? `<span class="st ok">✓ ${r.holeScore}</span>` : `<span class="st bad">${r.why === 'time' ? 'Zeit' : r.why === 'left' ? 'weg' : 'Limit'}</span>`) : `<span class="st">${r.off ? 'offline' : r.cur + ' S.'}</span>`;
    return `<li class="${r.id === myId() ? 'me' : ''}${r.id === G.watch ? ' watch' : ''}" data-id="${esc(r.id)}"><span class="r">${r.rank}.</span><span class="d" style="background:${colorCss(r.c)}"></span><span class="n">${esc(r.n)}</span>${st}<span class="t">${r.total}</span></li>`;
  }).join(''));
  $$('#boardList li').forEach(li => li.onclick = () => { if (G.done && li.dataset.id !== myId()) { G.watch = li.dataset.id; cam.setMode('ball'); G.dirtyHud = true; } });
  // Hinweise
  let hint = '';
  if (S.ph === 'loading') hint = 'Warte auf alle Spieler …';
  else if (S.ph === 'countdown') hint = 'Gleich geht’s los!';
  else if (G.spectator) hint = 'Du schaust zu – beim nächsten Match spielst du mit.';
  else if (G.done) hint = G.watch || mode === 'solo' ? '' : 'Fertig! Warte auf die anderen …';   // allein gibt es niemanden, auf den man wartet
  else if (canShoot() && !G.aim && !G.kb) hint = (isTouch ? 'Im Kreis um den Ball aufsetzen und ' : 'Am Ball klicken und ') + (prefs.aimMode === 'sling' ? 'zurückziehen' : 'in Schussrichtung ziehen') + (isTouch ? '' : ' · Pfeiltasten + Leertaste');
  setText($('#hudHint'), hint);
  const spec = G.done && G.watch && G.others.size > 0;
  $('#spectate').hidden = !spec;
  if (spec) $('#specName').textContent = 'Zuschauen: ' + ((match.S.P[G.watch] || {}).n || '');
}

function holeEndLeft(S) { return Math.max(0, Math.ceil((S.nextAt - now()) / 1000)); }
function renderHoleEnd() {
  const S = match.S; if (!S || !G) return;
  if (!$('#final').hidden) return;
  if ($('#holeEnd').hidden) {
    modal('#holeEnd', true);
    const L = $('#heList'); L.classList.remove('settled'); clearTimeout(renderHoleEnd.t);
    renderHoleEnd.t = setTimeout(() => L.classList.add('settled'), 900);    // Einflug-Animation nur beim Öffnen, nicht bei jedem „bereit“
  }
  const par = S.pars[S.hole] || (G.info && G.info.par) || 3;
  setText($('#heTitle'), `Bahn ${S.hole + 1} geschafft`);
  setText($('#heSub'), `Par ${par} · Nächste Bahn: ${(BIOMES[(S.plan[S.hole + 1] || {}).biome] || {}).name || ''}`);
  const rows = standings(S, false);
  setHtml($('#heList'), rows.map(r => {
    const sc = r.sc[S.hole];
    const tag = r.why === 'holed' ? scoreName(sc, par) : r.why === 'time' ? 'Zeit abgelaufen' : r.why === 'left' ? 'Verbindung weg' : 'Schlaglimit';
    const cls = r.why !== 'holed' ? 'bad' : sc <= par ? 'good' : '';
    const ready = r.sk === S.hole ? `<i class="he-ready" title="will weiter">${icon('check') || '✓'}</i>` : '';
    return `<li class="${r.id === myId() ? 'me' : ''}"><span>${r.rank}.</span><span class="d" style="background:${colorCss(r.c)}"></span><span class="n">${esc(r.n)} · ${sc ?? '–'}${ready}</span><span class="tag ${cls}">${esc(tag)}</span><span class="t">${r.total}</span></li>`;
  }).join(''));
  updateHoleEndBar();
}
/** Countdown + „Weiter“-Knopf der Zwischenwertung (jeder kann überspringen; weiter geht's, sobald alle wollen). */
function updateHoleEndBar() {
  const S = match.S; if (!S || !G || S.ph !== 'holeEnd') return;
  const act = Object.values(S.P).filter(p => !p.spec && !p.off);
  const n = act.filter(p => p.sk === S.hole).length;
  const me = S.P[myId()];
  const mine = !!me && !me.spec && (me.sk === S.hole || G.skipped === S.hole);
  const multi = act.length > 1;
  setText($('#heNext'), `Weiter in ${holeEndLeft(S)} s` + (multi ? ` · ${n}/${act.length} bereit` : ''));
  const go = $('#heGo');
  const canSkip = !!me && !me.spec;
  if (go.hidden === canSkip) go.hidden = !canSkip;
  if (go.disabled !== mine) go.disabled = mine;
  setText(go, mine ? (multi ? 'Warte auf andere …' : 'Weiter …') : 'Weiter');
}
$('#heGo').onclick = () => {
  const S = match.S; if (!S || !G || S.ph !== 'holeEnd') return;
  audio.click();
  G.skipped = S.hole;
  prog.set({ sk: S.hole });
  updateHoleEndBar();
};
function renderFinal() {
  const S = match.S; if (!S) return;
  modal('#holeEnd', false);
  const host = isHost();
  const sig = [S.id, S.err || '', host, mode, JSON.stringify(Object.entries(S.P).map(([id, p]) => [id, p.n, p.c, p.sc, p.spec ? 1 : 0]))].join('|');
  if (!$('#final').hidden && renderFinal.sig === sig) return;      // unverändert: nicht neu aufbauen (sonst startet die Podest-Animation bei jeder Host-Meldung neu)
  renderFinal.sig = sig;
  modal('#final', true);
  if (G && !G.finalSound) { G.finalSound = true; audio.win(); }
  const rows = standings(S, false);
  const parTotal = S.pars.reduce((a, b) => a + (b || 0), 0);
  const win = rows.filter(r => r.rank === 1);
  $('#finTitle').innerHTML = S.err ? 'Abgebrochen' : `${icon('trophy')} ${esc(win.map(w => w.n).join(' & '))} ${win.length > 1 ? 'gewinnen' : 'gewinnt'}`;
  $('#finSub').textContent = S.err || `${S.plan.length} Bahnen · Par gesamt ${parTotal} · ${S.cfg.mix ? 'Gemischt' : DIFFS[S.cfg.diff].name}`;
  const podRows = [rows[0], rows[1], rows[2]];
  $('#finPodium').innerHTML = podRows.map((r, i) => r ? `<div class="pod pod-${i + 1}"><img class="pod-ball" src="${ballImage(r.c, 34)}" alt="" width="34" height="34"><b>${esc(r.n)}</b><small>${r.total} Schläge${parTotal ? ' (' + fmtPar(r.total - parTotal) + ')' : ''}</small><div class="pod-step">${r.rank}</div></div>` : `<div class="pod pod-${i + 1} empty"><div class="pod-step"></div></div>`).join('');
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
      const md = S.cfg.mixDiffs && S.cfg.mixDiffs.length < ALL_DIFFS.length ? '-' + S.cfg.mixDiffs.join('') : '';
      const key = 'mgBest:' + (S.cfg.mix ? 'mix' + md : S.cfg.diff) + ':' + H;
      const me = rows.find(r => r.id === myId());
      if (me && !me.spec && !S.err) {
        const old = Number(localStorage.getItem(key) || 0);
        if (!old || me.total < old) { localStorage.setItem(key, String(me.total)); G.bestNote = old ? `Neuer persönlicher Rekord: ${me.total} (vorher ${old})` : `Erster Rekord für ${H} Bahnen · ${S.cfg.mix ? 'Gemischt' : DIFFS[S.cfg.diff].name}: ${me.total}`; }
        else G.bestNote = `Dein Rekord: ${old} Schläge`;
      }
    } catch (_) {}
  }
  if (G && G.bestNote) best.push(G.bestNote);
  $('#finBest').innerHTML = best.map(b => `<li>${esc(b)}</li>`).join('');
  $('#finAgain').hidden = !host;
  $('#finLobby').hidden = mode !== 'online';                  // jeder kann einzeln zurück in die Lobby
  $('#finWait').textContent = host ? '' : 'Warte auf den Host …';
}
const fmtPar = d => (d === 0 ? 'Par' : d > 0 ? '+' + d : String(d));

function updatePortraitHint() {
  const on = isTouch && innerHeight > innerWidth * 1.15 && screen === 'game' && !updatePortraitHint.dismissed;
  $('#portraitHint').hidden = !on;
}

/* ═════════════ Zonen-Hinweise & Ball-Kollision ═════════════ */
const ZONE_INFO = {
  ice: ['Eis', 'Hellblau und glatt: der Ball rutscht kaum ab'],
  sand: ['Sand', 'Bremst den Ball stark – kräftiger schlagen'],
  conveyor: ['Förderband', 'Die gelben Pfeile zeigen, wohin das Band den Ball trägt'],
  boost: ['Turbofeld', 'Die Platte mit den hellen Pfeilen gibt Schwung in Pfeilrichtung'],
};
function zoneHint(zt) {
  const info = ZONE_INFO[zt]; if (!info) return;
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem('mgZoneSeen') || '{}'); } catch (_) {}
  if (seen[zt]) return;
  seen[zt] = 1; LS.set('mgZoneSeen', seen);
  showMsg(info[0], info[1], '', 2200);
}
/** Online mit „Ball-Kollision“: Erst wenn beide Bälle geschlagen wurden. Der schnellere Ball ist der „Schläger“: er prallt ab und
 *  schickt dem getroffenen Ball per Nachricht einen Stoß – so wird der andere immer weggeschlagen, auch wenn er bei sich noch ruht. */
const pushCd = new Map();
function ballCollisions(dt) {
  const S = match.S;
  if (mode !== 'online' || !S || !S.cfg.coll || S.ph !== 'play' || !G || !G.ball || G.done || G.ball.holed || G.ball.out || paused) return;
  if (G.strokes < 1) return;                                           // am Abschlag noch keine Kollision
  const b = G.ball;
  const tNow = performance.now();
  for (const [id, o] of G.others) {
    const P = S.P[id];
    if (o.x == null || o.holed || !P || P.done || !(o.str > 0)) continue;   // der andere hat noch nicht geschlagen
    const dx = b.x - o.x, dz = b.z - o.z, dy = b.y - o.y, d = Math.hypot(dx, dz);
    if (d >= 2 * R || d < 1e-5 || Math.abs(dy) > 1.6 * R) continue;
    const ov = o.vx || 0, oz = o.vz || 0;
    const nx = dx / d, nz = dz / d;
    const vr = (b.vx - ov) * nx + (b.vz - oz) * nz;                     // < 0: die Bälle nähern sich
    const sb = b.rest ? 0 : b.vx * b.vx + b.vz * b.vz, so = ov * ov + oz * oz;
    if (sb < 0.01 && so < 0.01) continue;                               // zwei liegende Bälle stören sich nicht
    const hitter = sb > so + 1e-4 || (Math.abs(sb - so) <= 1e-4 && myId() > id);
    if (hitter && vr < -0.02 && tNow - (pushCd.get(id) || 0) > 250) {
      pushCd.set(id, tNow);
      const j = (1 + 0.9) * vr / 2;
      b.vx -= j * nx; b.vz -= j * nz;                                    // eigener Abprall
      const mag = Math.max(-j, 0.7);                                     // der Getroffene fliegt immer spürbar weg
      net.push({ to: id, h: G.hole, dvx: -nx * mag, dvz: -nz * mag });
      if (b.rest) { b.rest = false; b.moveT = 0; b.slowT = 0; b.zone = -1; G.physT = gameTime(); }
      audio.hit(Math.min(1.5, -vr * 0.35 + 0.3), 'post');
      fx.FX.hit((b.x + o.x) / 2, b.y, (b.z + o.z) / 2, Math.min(4, -vr));
    }
    if (vr < 0.3) { const push = 2 * R - d; const k = hitter ? 0.5 : 1; b.x += nx * push * k; b.z += nz * push * k; }   // nicht ineinander stecken bleiben
  }
}
/** Ein anderer Spieler hat meinen Ball getroffen: Stoß übernehmen (auch wenn er bei mir gerade ruht). */
function remotePush(m) {
  const S = match.S;
  if (!G || !G.ball || !S || S.ph !== 'play' || m.h !== G.hole || G.done || G.ball.holed || G.ball.out || paused || G.strokes < 1) return;
  const b = G.ball;
  b.vx += m.dvx; b.vz += m.dvz;
  if (b.rest || b.air === false) { b.rest = false; b.moveT = 0; b.slowT = 0; b.zone = -1; G.physT = gameTime(); }
  audio.hit(Math.min(1.5, Math.hypot(m.dvx, m.dvz) * 0.35 + 0.3), 'post');
}
const fallGround = (x, z) => {
  let g = G.world ? G.world.terrain.heightAt(x, z) : -99;      // genau das gezeichnete Gelände
  const f = G.C.floorAt(x, z, G.ball.y - R + 0.08);
  if (f) g = Math.max(g, f.h);
  return g;
};

/* ═════════════ Hauptschleife ═════════════ */
let lastTs = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0;
const evs = [];
// Mindesthöhe der Kamera: Gelände und Bahnen auf Höhe des Balls – Überführungen ÜBER dem Ball zählen nicht,
// sonst würde die Kamera darüber geschoben (Vogelperspektive). Sie sind durchsichtig (cutaway.js).
let camRefY = 0;
const groundFn = (x, z) => {
  // gezeichnetes Gelände (nicht die glatte Höhenformel: dazwischen liegen die Dreiecke) und die Wasseroberfläche – die Kamera taucht nirgends darunter
  let g = G.world ? Math.max(G.world.terrain.heightAt(x, z), G.world.T.waterY + 0.05) : -99;
  const f = G.C.floorAt(x, z, camRefY + 0.9);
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
    if (b.rest && !b.holed && !b.out && S && S.ph === 'play') {
      // Bewegliche Hindernisse schieben auch liegende Bälle weg
      evs.length = 0;
      if (nudgeResting(b, G.C, t, evs)) { G.physT = t; if (evs.length) handleEvents(evs, t); G.aim = null; fx.aim(null); $('#power').hidden = true; sendBall(true); }
    }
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
    if (b.out && G.fall) {
      // Echte Schwerkraft: der Ball fällt weiter, prallt am Gelände ab oder taucht ins Wasser ein
      stepFall(G.fall, b, dt, fallGround, G.world.T.waterY, fallEv);
      if (G.fall.sunk && G.fall.sunkT == null) G.fall.sunkT = G.fall.t;
      const sunkFor = G.fall.sunk ? G.fall.t - G.fall.sunkT : 0;
      if (sunkFor > 0.85 || (G.fall.still || 0) > 0.45 || G.fall.t > 2.8) { G.fall = null; resetBall(false); }
    } else if (b.out && G.outT && performance.now() - G.outT > 2800) resetBall(false);
    // Darstellung
    let y = b.y, hide = false;
    let bx = b.x, bz = b.z;
    if (b.holed) { if (!G.drop) G.drop = createDrop(G.C.cup, b.x, b.y, b.z, b.vx, b.vz); stepDrop(G.drop, dt, fallEv); bx = G.drop.x; bz = G.drop.z; y = G.drop.y; hide = G.drop.t > DROP_HIDE; }
    else { const dc = Math.hypot(b.x - G.C.cup.x, b.z - G.C.cup.z); if (!b.air && dc < CUP_R) y -= (1 - dc / CUP_R) * 0.07; }   // Ball neigt sich über dem Loch
    balls.set(myId(), bx, y, bz, b.vx, b.vz, dt, hide);
    balls.setAlpha(myId(), G.fall && G.fall.sunk ? clamp(1 - (G.fall.t - (G.fall.sunkT || 0)) / 0.85, 0, 1) : 1);
    // Zonen-Hinweis beim ersten Betreten (Eis, Sand, Förderband, Beschleuniger)
    if (!b.air && b.zt !== G.lastZt) { G.lastZt = b.zt; if (b.zt) zoneHint(b.zt); }
    ballCollisions(dt);
    // Fahne ziehen, wenn der Ball nahe ist
    const near = Math.hypot(b.x - G.C.cup.x, b.z - G.C.cup.z) < 1.8 && !b.holed;
    const fl = G.world.course.flag; fl.position.y += ((G.C.cup.h + (near ? 0.9 : 0)) - fl.position.y) * Math.min(1, dt * 6);
    if (b.rest && !b.holed && canShoot()) sendBall(false);         // ruhender Ball: Lebenszeichen alle 5 s (verbindlich ist der Fortschritt)
    audio.rolling(Math.hypot(b.vx, b.vz), b.surf, b.air || b.rest || b.holed);
  } else audio.rolling(0, 0, true);
  updateOthers(dt);
  // Kamera
  let speed = 0, covered = false, cutTgt = null;
  if (cam.st.mode === 'ball') {
    let tgt = null;
    if (G.watch && G.done) { const o = G.others.get(G.watch); if (o && o.x != null) tgt = { x: o.x, y: o.y, z: o.z }; }
    if (!tgt && b && !(b.holed && performance.now() - G.holedT > 1500)) { tgt = b; speed = Math.hypot(b.vx, b.vz); }
    if (tgt) {
      cam.setTarget(tgt, false);
      const above = G.C.floorAt(tgt.x, tgt.z, 999);
      cutTgt = tgt;                                                              // Durchblick auf diesen Punkt (Ball oder Zielspieler)
      if (G.C.fl) { const f = G.C.floorAt(tgt.x, tgt.z, tgt.y); if (f && f.ival >= 0 && (G.C.fl[f.ival] & 16)) covered = true; }   // nur Tunnel: Kamera flacher
    }
  }
  // Tastatur-Kamera
  if (keys.has('q')) cam.rotate(dt * 1.6, 0); if (keys.has('e')) cam.rotate(-dt * 1.6, 0);
  if (keys.has('w')) cam.zoom(1 - dt * 1.2); if (keys.has('s')) cam.zoom(1 + dt * 1.2);
  camRefY = cam.st.mode === 'overview' ? 999 : cam.st.target.y;
  cam.update(dt, speed, groundFn, covered);
  // Normale Kamera; nur was dem Blick auf den Ball im Weg ist, wird durchsichtig (Shader, ohne Verzögerung). Kartenansicht: alles sichtbar.
  G.world.cut.set(cam.camera.position, cutTgt, cam.st.mode === 'ball' && !!cutTgt);
  fx.hitZone(b || { x: 0, y: 0, z: 0 }, b ? Math.max(0.3, zoneRadius() * 2 * cam.camera.position.distanceTo(cam.st.target) * Math.tan(cam.camera.fov * Math.PI / 360) / Math.max(1, innerHeight)) : 0, b && canShoot() && !G.aim && !G.kb && isTouch);
  if ((G.aim || G.kb) && canShoot()) updateAimFx();
  fx.update(dt);
  G.world.update(t);
  balls.labels(cam.camera, innerWidth, innerHeight, prefs.names);
  updateHud(); syncCamButtons();
  if (S && S.ph === 'holeEnd' && !$('#holeEnd').hidden) updateHoleEndBar();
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
$('#btnBackBall').onclick = focusBall;
$('#boardToggle').onclick = () => { const b = $('#board'); b.classList.toggle('closed'); $('#boardToggle').setAttribute('aria-expanded', String(!b.classList.contains('closed'))); };
$('#specPrev').onclick = () => cycleWatch(-1);
$('#specNext').onclick = () => cycleWatch(1);
$('#portraitOk').onclick = () => { updatePortraitHint.dismissed = true; updatePortraitHint(); };
$('#finAgain').onclick = () => {
  const S = match.S; if (!S || !isHost()) return;
  modal('#final', false);
  const seed = randomSeed();
  fingerprints.length = 0;
  const roster = mode === 'online' ? net.players.map(p => ({ id: p.id, name: p.name, color: p.color || 0, skin: p.skin, avatar: p.avatar, trail: p.trail })) : [{ id: 'me', name: displayName(), color: profile.color, skin: customDef(profile.color), trail: myTrail() }];
  match.start(S.cfg, roster, seed, planMatch(seed, S.cfg));
};
$('#finLobby').onclick = () => { if (match.S) leftMatchId = match.S.id; match.clear(); leaveGame(); show('lobby'); renderLobby(); announce(); syncSocial(); };   // nur für mich: die anderen sehen weiter ihr Ergebnis
$('#finMenu').onclick = async () => { modal('#final', false); if (mode === 'online') await leaveLobby(); else { match.clear(); leaveGame(); mode = 'none'; show('home'); } };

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
  const vol = $('#prefVolume'); vol.value = prefs.volume; const volFill = () => vol.style.setProperty('--val', vol.value + '%'); volFill();
  vol.oninput = () => { volFill(); prefs.volume = Number(vol.value); audio.setVolume(prefs.volume / 100); LS.set('mgPrefs', prefs); };
}

/* ═════════════ Startmenü, Solo-Einrichtung, Lobby (gleiches UI wie GeoGuessr: games/shared) ═════════════ */
const chipsOf = k => ({ key: k, label: LABEL[k], kind: 'chips', options: OPT[k] });
const BIOME_DESC = { random: 'Jede Bahn in einer anderen Welt – alle Welten.', mixed: 'Jede Bahn in einer anderen Welt – tippe unten an, welche Welten vorkommen.' };
const baseDefs = () => [
  { ...chipsOf('diff'), desc: cfg => DIFF_DESC[cfg.diff] },
  { key: 'mixDiffs', label: LABEL.mixDiffs, kind: 'multi', min: 1, options: DIFFS.map(d => [d.id, d.name]), visible: cfg => cfg.diff === 'mix' },
  chipsOf('holes'),
  { ...chipsOf('biome'), desc: cfg => BIOME_DESC[cfg.biome] || '' },
  { key: 'mixBiomes', label: LABEL.mixBiomes, kind: 'multi', min: 1, options: BIOME_IDS.map(id => [id, BIOMES[id].name]), visible: cfg => cfg.biome === 'mixed' },
  chipsOf('timeLimit')];
const soloUi = window.SpioniroMpLobby.create({
  root: $('#soloSetup'), solo: true, twoCol: true, title: 'Alleine spielen', gameId: 'minigolf', gameName: 'Minigolf',
  settings: baseDefs(),
  extra: [ballPickEl('solo')],
  onChange(k, v) { soloCfg[k] = v; LS.set('mgSolo', soloCfg); renderSolo(); },
  onStart() { audio.click(); startSolo(); },
});
const lobbyUi = window.SpioniroMpLobby.create({
  root: $('#lobby'), gameId: 'minigolf', gameName: 'Minigolf', maxPlayers: 8,
  joinUrl: c => '/games/minigolf/?join=' + encodeURIComponent(c) + (params.get('mock') ? '&mock=1' : ''),
  settings: [...baseDefs(), { key: 'coll', label: 'Ball-Kollision', sub: 'Bälle prallen aufeinander ab', kind: 'switch' }],
  extra: [ballPickEl('lobby')], extraCollapsed: true,
  onBall() { audio.click(); },
  onChange(k, v) { lobbyCfg[k] = v; LS.set('mgLobby', lobbyCfg); net.setSettings({ ...lobbyCfg }); renderLobby(); announce(); syncSocial(); },
  onStart() { audio.click(); hostStart(); },
  onKick(id) { net.kick(id); },
});
function renderSolo() {
  soloUi.render({ code: '', players: [], cfg: soloCfg, isHost: true, startText: 'Los geht’s' });
  renderColors('solo'); bindName();
}
// Titelbild: Bahn von oben mit weißer Bande und Mähstreifen, Ziellinie vom Ball zum Loch, Fahne ragt über den Rahmen
// (gerahmtes Motiv wie beim Billardtisch – einheitlich mit den anderen Startseiten)
const MENU_ART = '<svg viewBox="0 0 220 130"><g stroke="#150f2b" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">'
  + '<rect x="14" y="28" width="192" height="94" rx="22" fill="#fff7ea"/>'
  + '<rect x="24" y="38" width="172" height="74" rx="14" fill="#4fbf5a"/>'
  + '<path d="M54 40h22v70H54zM98 40h22v70H98zM142 40h22v70h-22z" fill="#62cf6c" stroke="none"/>'
  + '<path d="M88 80L146 77" fill="none" stroke="#fff7ea" stroke-width="3" stroke-dasharray="2 7"/>'
  + '<ellipse cx="160" cy="77" rx="11" ry="6" fill="#150f2b"/>'
  + '<g class="sm-bob2"><path d="M160 75V10" fill="none" stroke-width="7"/><path d="M160 75V10" fill="none" stroke="#fff7ea" stroke-width="3"/><path d="M161 10l34 11-34 13z" fill="#ff5fa2"/></g>'
  + '<g class="sm-bob"><circle cx="76" cy="80" r="10" fill="#fff"/><circle cx="72" cy="77" r="1.8" fill="#d9d9e8" stroke="none"/><circle cx="79" cy="83" r="1.8" fill="#d9d9e8" stroke="none"/></g>'
  + '<path d="M44 42l14 40" fill="none" stroke-width="7"/><path d="M44 42l14 40" fill="none" stroke="#c8c3d8" stroke-width="3"/><path d="M52 80h15l2 8H50z" fill="#3fa7ff"/>'
  + '</g></svg>';
const startMenu = window.SpioniroStartMenu.mount({
  into: '#menuMount', title: 'Minigolf', sub: 'Zufällige Bahnen · allein oder online mit bis zu 8 Spielern', art: MENU_ART,
  localFirst: true, localLabel: 'Alleine spielen', localSub: 'Bahnen einstellen', localIcon: 'flag',
  createLabel: 'Lobby erstellen', createIcon: 'users', codeNumeric: false, codeMax: 6, codePlaceholder: 'Lobby-Code',
  onLocal: () => { renderSolo(); }, setup: ['#soloSetup'],
  onCreate: () => createLobby(), onJoin: code => joinLobby(code), status: ['#homeStatus'],
  // Zufallsrunde: Schwierigkeit, Bahnform und Themenwelt werden automatisch ausgewürfelt
  extras: [{ id: 'smQuick', label: 'Zufallsrunde', sub: '6 Bahnen, alles gemischt', icon: 'dice', order: -1, onClick: () => { audio.click(); startSolo({ diff: 'mix', holes: 6, biome: 'mixed', maxStrokes: 'auto', timeLimit: 0 }); } }],
});
// Zurück-Pfeil: in der Online-Lobby verlässt er die Lobby statt die Seite
$('#backLink').addEventListener('click', e => { if (mode === 'online' && screen === 'lobby') { e.preventDefault(); leaveLobby(); } });

/* Start */
show('home');
renderSolo();
bindName();
if (window.SpioniroAccount && window.SpioniroAccount.onChange) window.SpioniroAccount.onChange(() => { bindName(); loadProgress(); if (net.active) net.update({ uid: myUid() }); });
// Levelsystem: freigeschaltete Bälle und ausgerüstete Ballspur holen (Auswahl zeichnet sich über 'spioniro:progress' neu)
function loadProgress() {
  const P = window.SpioniroProgress, acc = window.SpioniroAccount;
  if (P && acc && acc.isLoggedIn && acc.isLoggedIn()) P.me(true).catch(() => {});
  else refreshBallPickers();
  loadOwnedSkins();
}
/* ───── Eigene Bälle aus Secret-Codes (Admin-Konsole) ─────
 * Definition anmelden (Farben sofort), Aufdruck nachladen. Eigene (owned) erscheinen in der Ballauswahl,
 * fremde nur auf der Bahn/in der Lobby. */
const skinUrls = new Map();
function ensureSkin(def, owned) {
  if (!def || !/^[a-z0-9]{4,24}$/i.test(String(def.id || ''))) return null;
  const url = def.image_id ? skinUrls.get(def.image_id) : null;
  const key = customSkin(def, url || undefined, owned);
  const A = window.SpioniroAccount;
  if (def.image_id && !skinUrls.has(def.image_id) && A && A.rewardImages) {
    skinUrls.set(def.image_id, null);
    A.rewardImages([def.image_id]).then(m => {
      const u = m && m[def.image_id];
      if (u) { skinUrls.set(def.image_id, u); customSkin(def, u, owned); } else skinUrls.delete(def.image_id);
    }).catch(() => skinUrls.delete(def.image_id));
  }
  return key;
}
async function loadOwnedSkins() {
  const A = window.SpioniroAccount;
  if (!A || !A.isLoggedIn || !A.isLoggedIn() || !A.getSecretRewards) return;
  try {
    const list = await A.getSecretRewards(true);
    let any = false;
    (list || []).forEach(e => { const r = e && e.reward; if (r && r.kind === 'ball_skin' && r.skin) { ensureSkin(r.skin, true); any = true; } });
    if (any) refreshBallPickers();
  } catch (_) {}
}
document.addEventListener('spioniro:progress', () => { if (net.active) net.update({ color: myColor(), trail: myTrail() }); });
loadProgress();
addEventListener('beforeunload', () => { if (mode === 'online') net.leave(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'solo' && G && $('#menu').hidden) toggleMenu(true); });
const joinParam = params.get('join');
if (joinParam) setTimeout(() => joinLobby(joinParam), 400);

/* Testzugang */
window.__mg = {
  get G() { return G; }, get S() { return match.S; }, match, net, cam, prefs, rt: () => realtimeClient(),
  shoot: (dx, dz, power) => doShoot(norm2(dx, dz), power),
  shootV: (dx, dz, v) => doShoot(norm2(dx, dz), Math.pow(Math.max(0, (v / VMAX - 0.04) / 0.96), 1 / 1.18)),
  canShoot, gameTime, now,
  pause: v => toggleMenu(v),
  set seed(v) { testSeed = String(v); },
};
