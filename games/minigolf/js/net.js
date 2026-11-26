/**
 * net.js – Mehrspieler über Supabase Realtime (Presence + Broadcast), wie bei Turbo Rush (neu).
 *
 * Architektur (bewusst ohne eigene DB-Tabelle, die Plattform hat keinen eigenen Spielserver):
 *  • Ein Teilnehmer ist Host (frühester Beitritt bzw. wer sich als Host meldet). Er führt den
 *    autoritativen Match-Zustand (match.js), zählt, setzt Fristen und verteilt Bahnen.
 *    Fällt der Host weg, übernimmt automatisch der nächste – mit dem zuletzt verteilten Zustand und
 *    einer höheren Host-Epoche (ep). Melden sich danach zwei Hosts, gewinnt die höhere Epoche.
 *  • Uhr: alle Zeiten im Match sind „Host-Zeit“. Clients messen per Ping/Pong den Versatz (kleinste
 *    Laufzeit gewinnt) → Countdown und bewegliche Hindernisse laufen bei allen synchron.
 *  • Bälle: jeder simuliert nur den eigenen Ball und sendet kompakte Zustände (nur Darstellung). Die Rate
 *    richtet sich nach der Spielerzahl, damit das Nachrichtenlimit des Realtime-Servers nicht gesprengt wird.
 *    Verbindlich ist allein der Fortschritt (sync.js), der bis zur Bestätigung wiederholt wird.
 *  • Senden: kleines Budget je Client (Token-Bucket). Verbindliche Nachrichten (state/ev/…) haben Vorrang,
 *    Ball-Bilder werden bei Engpässen ausgelassen statt das Limit zu überschreiten.
 *  • Verbindung: Wiederaufbau nach 1,5 s / 3 s / 6 s … (max. 15 s), sofort bei „online“ und wenn der Tab
 *    wieder sichtbar wird. Danach meldet sich der Client mit „hello“ – der Host verteilt den vollen Zustand.
 *
 *  • Staukontrolle: Meldet der Server „Too many messages per second“ (er schließt dann den Kanal), gilt 15 s lang
 *    „Engpass“: Ball-Bilder höchstens 1/s, der Host bündelt Zustände stärker (main.js), Wiederaufbau mit zufälliger
 *    Verzögerung, damit nicht alle Clients gleichzeitig zurückkommen und das Limit sofort wieder reißen.
 *
 * Ereignisse: settings · state · ev (Client→Host) · b (Ball-Bild) · bs (Schlag zum Nachbilden) · push · ping/pong · kick
 */
import { NET_PROTO } from './core/const.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode() {
  const buf = new Uint32Array(6); crypto.getRandomValues(buf);
  return Array.from(buf, x => ALPHABET[x % ALPHABET.length]).join('');
}
function uid() { const b = new Uint8Array(8); crypto.getRandomValues(b); return 'g' + Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); }
const dbg = (kind, data) => { try { if (window.SpioniroMpDebug) window.SpioniroMpDebug.log('golf', kind, data); } catch (_) {} };

let sbClient = null;
function client() {
  if (sbClient) return sbClient;
  const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
  const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !window.supabase) throw new Error('Online-Verbindung nicht verfügbar.');
  // Herzschlag alle 15 s (statt 25 s): tote Verbindungen (Funkloch, Handy im Standby) werden schneller erkannt
  sbClient = window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 30 }, heartbeatIntervalMs: 15000 } });
  return sbClient;
}
export function netAvailable() { try { client(); return true; } catch (_) { return false; } }
/** Nur für Tests (window.__mg.rt): Realtime-Verbindung, z. B. um einen echten Verbindungsabbruch auszulösen. */
export function realtimeClient() { return sbClient ? sbClient.realtime : null; }

/** Wartezeiten für den Wiederaufbau des Kanals (ms). */
export const RETRY_STEPS = [1500, 3000, 6000, 10000, 15000];
/** Sende-Budget je Client: 14 Nachrichten/s, Spitze 24. Ball-Bilder brauchen eine Reserve von 6. */
const BUCKET_RATE = 14, BUCKET_MAX = 24, BUCKET_RESERVE = 6;
const COSMETIC = new Set(['b']);

export function createNet(h) {
  let channel = null, code = null, myId = null, me = null, players = [], hostId = null, settings = null;
  let subscribed = false, closing = false, retry = 0, retryTimer = null, everSubscribed = false;
  let offset = 0, bestRtt = Infinity, pingTimer = null;
  let hostLostT = 0, hostTimer = null;
  let tokens = BUCKET_MAX, tokT = Date.now(), congestedUntil = 0, lastCosmetic = 0;
  const stats = { sent: 0, dropped: 0, failed: 0, recv: 0, reconnects: 0, limits: 0, ev: {} };
  const HOST_GRACE = 10000;
  const H = { onPlayers() {}, onSettings() {}, onState() {}, onEvent() {}, onBall() {}, onPush() {}, onStatus() {}, onKicked() {}, onHostChange() {}, onResync() {}, ...h };

  function computePlayers() {
    const st = channel ? channel.presenceState() : {};
    const list = [];
    for (const k in st) { const m = st[k] && st[k][st[k].length - 1]; if (m && m.v === NET_PROTO) list.push({ ...m }); }
    list.sort((a, b) => (a.joined - b.joined) || (a.id < b.id ? -1 : 1));
    players = list;
    // Host-Anspruch: höchste Host-Epoche gewinnt (ein nach Funkloch zurückkehrender alter Host gibt ab), dann frühester Beitritt
    const claimed = list.filter(p => p.host).sort((a, b) => ((b.ep | 0) - (a.ep | 0)) || (a.joined - b.joined) || (a.id < b.id ? -1 : 1));
    const nh = claimed.length ? claimed[0].id : (list[0] ? list[0].id : null);
    if (nh !== hostId) {
      // Fehlt der bisherige Host nur kurz (Presence-Abgleich, Handy im Hintergrund, kurze Funkpause), wird nicht sofort
      // gewechselt – sonst springt die Host-Rolle hin und her und die Lobby baut sich dauernd neu auf.
      const hostGone = !!hostId && !list.some(p => p.id === hostId);
      if (hostGone && hostId !== myId) {
        if (!hostLostT) { hostLostT = Date.now(); dbg('host-missing', { code, host: hostId }); }
        if (Date.now() - hostLostT < HOST_GRACE) { clearTimeout(hostTimer); hostTimer = setTimeout(computePlayers, HOST_GRACE - (Date.now() - hostLostT) + 50); H.onPlayers(players, hostId); return; }
      }
      hostLostT = 0; clearTimeout(hostTimer);
      const prev = hostId; hostId = nh;
      dbg('host-change', { code, from: prev, to: hostId, me: myId });
      if (hostId === myId && me && !me.host) { me.host = true; track(); }
      bestRtt = Infinity;
      H.onHostChange(hostId, prev);
      if (hostId !== myId) syncClock();
    } else hostLostT = 0;
    // Wer nicht Host ist, gibt einen alten Host-Anspruch frei (sonst konkurrieren später zwei Ansprüche)
    if (me && me.host && hostId && hostId !== myId && list.some(p => p.id === hostId && p.host)) { me.host = false; track(); dbg('host-yield', { code, to: hostId }); }
    const host = list.find(p => p.id === hostId);
    if (host && host.settings && hostId !== myId && JSON.stringify(host.settings) !== JSON.stringify(settings)) { settings = host.settings; H.onSettings(settings); }
    H.onPlayers(players, hostId);
  }
  async function track() { if (channel && subscribed) { try { await channel.track({ ...me, settings: me.host ? settings : null }); } catch (e) { dbg('track-error', { code, msg: String(e && e.message || e).slice(0, 60) }); } } }

  function syncClock() {
    clearInterval(pingTimer);
    if (!channel || hostId === myId) return;
    let n = 0;
    const ping = () => send('ping', { from: myId, to: hostId, t0: Date.now() });
    ping();
    // erst 6 schnelle Proben, danach alle 30 s (jede Probe und jede Antwort geht an ALLE im Kanal)
    pingTimer = setInterval(() => { ping(); if (++n > 5) { clearInterval(pingTimer); pingTimer = setInterval(ping, 30000); } }, 400);
  }

  // Verbindungsstatus: nach 2 s ohne Verbindung „reconnecting“ (dezenter Hinweis im Spiel), nach 10 s „offline“ (Meldung);
  // „online“ nur, wenn vorher wirklich etwas gemeldet wurde.
  let offlineTimer = null, softTimer = null, offlineShown = false, softShown = false;
  const statusOnline = () => {
    clearTimeout(offlineTimer); clearTimeout(softTimer); offlineTimer = softTimer = null;
    if (offlineShown || softShown) { offlineShown = softShown = false; H.onStatus('online'); }
  };
  const statusOffline = () => {
    if (!softTimer && !softShown) softTimer = setTimeout(() => { softTimer = null; softShown = true; H.onStatus('reconnecting'); }, 2000);
    if (offlineTimer || offlineShown) return;
    offlineTimer = setTimeout(() => { offlineTimer = null; offlineShown = true; H.onStatus('offline'); }, 10000);
  };

  function subscribe() {
    return new Promise((resolve, reject) => {
      const c = client();
      const ch = c.channel('golf-' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      channel = ch;
      const on = (ev, fn) => ch.on('broadcast', { event: ev }, msg => { if (channel !== ch) return; stats.recv++; fn(msg.payload); });
      ch.on('presence', { event: 'sync' }, () => { if (channel === ch) computePlayers(); });
      on('settings', p => { if (p && p.from === hostId && hostId !== myId) { settings = p.settings; H.onSettings(settings); } });
      on('state', p => { if (p && p.from === hostId && hostId !== myId) H.onState(p.s); else if (p && p.from !== hostId) dbg('state-foreign', { code, from: p.from, host: hostId }); });
      on('ev', p => { if (p && hostId === myId) H.onEvent(p.from, p.m); });
      on('b', p => p && H.onBall(p));
      on('bs', p => p && H.onBall(p));
      on('push', p => { if (p && p.to === myId) H.onPush(p); });
      on('ping', p => { if (p && p.to === myId && hostId === myId) send('pong', { to: p.from, t0: p.t0, th: now() }); });
      on('pong', p => {
        if (!p || p.to !== myId) return;
        const t1 = Date.now(), rtt = t1 - p.t0;
        if (rtt < bestRtt * 1.4 || rtt < 120) { bestRtt = Math.min(bestRtt, rtt); offset = p.th - (p.t0 + t1) / 2; }
      });
      on('kick', p => { if (p && p.id === myId) { dbg('kicked', { code, reason: 'host' }); H.onKicked(); leave(); } });
      // Systemmeldungen des Realtime-Servers (z. B. Nachrichtenlimit) im Diagnose-Protokoll festhalten
      try {
        ch.on('system', {}, m => {
          if (channel !== ch) return;
          const msg = String(m && (m.message || m.extension) || '');
          dbg('system', { code, status: m && m.status, msg: msg.slice(0, 60) });
          if (/too many|rate limit/i.test(msg)) { congestedUntil = Date.now() + 15000; stats.limits++; }
        });
      } catch (_) {}
      let done = false;
      ch.subscribe(async (status, err) => {
        if (channel !== ch) return;                                  // alter Kanal nach Neuaufbau: ignorieren
        dbg('channel', { code, status, retry, msg: err ? String(err.message || err).slice(0, 60) : null });
        if (status === 'SUBSCRIBED') {
          const again = everSubscribed;
          subscribed = true; everSubscribed = true; retry = 0; statusOnline();
          await track();
          syncClock();
          send('ev', { from: myId, m: { k: 'hello' } });             // Host verteilt daraufhin den vollen Zustand
          if (again) { stats.reconnects++; H.onResync('reconnect'); }
          if (!done) { done = true; resolve(); }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscribed = false;
          if (closing) return;
          statusOffline();
          if (!done) { done = true; reject(new Error('Verbindung fehlgeschlagen.')); return; }
          scheduleRetry();
        }
      });
      setTimeout(() => { if (!done) { done = true; reject(new Error('Zeitüberschreitung beim Verbinden.')); } }, 9000);
    });
  }
  function scheduleRetry(now) {
    if (closing || !code) return;
    if (retryTimer && !now) return;
    clearTimeout(retryTimer);
    // Zufällige Verzögerung: bei Engpass 1–3 s extra, sonst bis 0,4 s – verhindert, dass alle gleichzeitig zurückkommen
    const jitter = Date.now() < congestedUntil ? 1000 + Math.random() * 2000 : Math.random() * 400;
    const wait = (now ? 0 : RETRY_STEPS[Math.min(retry, RETRY_STEPS.length - 1)]) + jitter;
    retry++;
    dbg('retry', { code, attempt: retry, wait });
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (subscribed || closing) return;                 // hat sich der Client inzwischen selbst wieder verbunden: nichts tun
      const old = channel; channel = null;
      try { if (old) await client().removeChannel(old); } catch (_) {}
      if (closing) return;
      try { await subscribe(); } catch (_) { scheduleRetry(); }
    }, wait);
  }
  /**
   * Wächter gegen „tote“ Verbindungen: Wird die WebSocket-Verbindung abgebaut, ohne dass supabase-js die Kanäle
   * benachrichtigt (beobachtet im Test gegen den echten Server), hielte sich der Client sonst für verbunden und käme nie
   * zurück. Ist Socket oder Kanal seit 3 s nicht mehr verbunden, wird der Kanal neu aufgebaut (subscribe() verbindet
   * dabei auch den Socket neu).
   */
  function linkAlive() {
    try {
      const rt = sbClient && sbClient.realtime;
      if (rt && typeof rt.isConnected === 'function' && !rt.isConnected()) return false;
      const st = channel && channel.state;
      return !st || st === 'joined' || st === 'joining';
    } catch (_) { return true; }
  }
  let deadSince = 0, watchTimer = null;
  function watch() {
    if (!code || closing || !channel) { deadSince = 0; return; }
    if (subscribed && !linkAlive()) {
      if (!deadSince) deadSince = Date.now();
      else if (Date.now() - deadSince > 3000) {
        deadSince = 0; subscribed = false;
        dbg('watchdog', { code, state: channel && channel.state });
        statusOffline(); scheduleRetry(true);
      }
    } else deadSince = 0;
  }
  // Tab wieder sichtbar / Netz wieder da: sofort prüfen statt auf den nächsten Versuch zu warten
  function wake(why) {
    if (!code || closing) return;
    dbg('wake', { code, why, subscribed });
    if (subscribed && !linkAlive()) { subscribed = false; dbg('watchdog', { code, why }); }
    if (!subscribed) scheduleRetry(true);
    else { send('ev', { from: myId, m: { k: 'hello' } }); H.onResync(why); if (hostId !== myId) syncClock(); }
  }
  const onVis = () => { if (!document.hidden) wake('visible'); };
  const onOnline = () => wake('online');
  const onOffline = () => { dbg('net-offline', { code }); };
  function listen(onOff) {
    const f = onOff ? 'addEventListener' : 'removeEventListener';
    document[f]('visibilitychange', onVis); window[f]('online', onOnline); window[f]('offline', onOffline);
    clearInterval(watchTimer); watchTimer = onOff ? setInterval(watch, 1000) : null; deadSince = 0;
  }

  async function open(c, identity, asHost) {
    closing = false; code = c; everSubscribed = false; retry = 0;
    try { myId = sessionStorage.getItem('mgId:' + c) || uid(); sessionStorage.setItem('mgId:' + c, myId); } catch (_) { myId = myId || uid(); }
    const joined = Date.now();
    me = { id: myId, v: NET_PROTO, joined: asHost ? joined - 600000 : joined, host: !!asHost, ep: 0, ready: false, ...identity };
    if (asHost) hostId = myId;
    listen(true);
    dbg('open', { code, me: myId, host: !!asHost });
    try { await subscribe(); }
    catch (e) { listen(false); throw e; }
    return { code, id: myId };
  }
  function send(event, payload) {
    if (!channel || !subscribed) { stats.failed++; return false; }
    const t = Date.now();
    tokens = Math.min(BUCKET_MAX, tokens + (t - tokT) / 1000 * BUCKET_RATE); tokT = t;
    if (COSMETIC.has(event) && (tokens < BUCKET_RESERVE || (t < congestedUntil && t - lastCosmetic < 1000))) { stats.dropped++; return false; }   // Darstellung darf ausfallen
    if (COSMETIC.has(event)) lastCosmetic = t;
    tokens -= 1;
    stats.sent++; stats.ev[event] = (stats.ev[event] || 0) + 1;
    try {
      const r = channel.send({ type: 'broadcast', event, payload });
      if (r && typeof r.catch === 'function') r.catch(() => { stats.failed++; });
      return true;
    } catch (_) { stats.failed++; return false; }
  }
  async function leave() {
    if (code) dbg('leave', { code });
    closing = true; listen(false);
    clearTimeout(retryTimer); retryTimer = null; clearInterval(pingTimer); clearTimeout(offlineTimer); clearTimeout(softTimer); offlineTimer = softTimer = null; offlineShown = softShown = false; clearTimeout(hostTimer); hostLostT = 0;
    const ch = channel; channel = null;
    if (ch) { try { await ch.untrack(); } catch (_) {} try { await client().removeChannel(ch); } catch (_) {} }
    subscribed = false; code = null; players = []; hostId = null; me = null; settings = null; offset = 0; bestRtt = Infinity;
  }
  function now() { return Date.now() + offset; }

  return {
    get id() { return myId; }, get code() { return code; }, get players() { return players; },
    get isHost() { return !!hostId && hostId === myId; }, get hostId() { return hostId; },
    get settings() { return settings; }, get connected() { return subscribed; }, get active() { return !!code && !closing; },
    get stats() { return { ...stats, ev: { ...stats.ev }, tokens: Math.round(tokens) }; },
    /** Server hat kürzlich das Nachrichtenlimit gemeldet. */
    get congested() { return Date.now() < congestedUntil; },
    now,
    async create(identity, s) { settings = s; return open(randomCode(), identity, true); },
    /** Beitreten. Wer schon in dieser Lobby war (Neuladen), wartet länger auf die anderen. */
    async join(c, identity) {
      c = String(c).toUpperCase();
      let returning = false;
      try { returning = !!sessionStorage.getItem('mgId:' + c); } catch (_) {}
      const r = await open(c, identity, false);
      const t0 = Date.now(), limit = returning ? 15000 : 6000;
      while (Date.now() - t0 < limit) { if (players.some(p => p.id !== myId)) return r; await new Promise(res => setTimeout(res, 200)); }
      await leave();
      throw new Error('Lobby nicht gefunden.');
    },
    async update(patch) { if (!me) return; const before = JSON.stringify(me); Object.assign(me, patch); if (JSON.stringify(me) === before) return; await track(); },   // unveränderte Angaben nicht erneut senden (sonst melden sich alle ständig neu)
    async setSettings(s) { settings = s; if (!me || !me.host) return; send('settings', { from: myId, settings: s }); await track(); },
    state(s) { return send('state', { from: myId, s }); },
    ev(m) { return send('ev', { from: myId, m }); },
    ball(b) { return send('b', b); },
    shot(m) { return send('bs', m); },
    push(m) { return send('push', m); },
    kick(id) { dbg('kick', { code, id }); send('kick', { id }); },
    leave,
  };
}

/** Öffentliches Lobby-Verzeichnis: Hosts öffentlicher Lobbys melden sich in einem gemeinsamen Presence-Kanal. */
export function createDirectory(onList) {
  let ch = null, mine = null;
  function start() {
    if (ch) return;
    try {
      ch = client().channel('golf-public', { config: { presence: { key: 'd' + Math.random().toString(36).slice(2) } } });
      ch.on('presence', { event: 'sync' }, () => {
        const st = ch.presenceState(), list = [];
        for (const k in st) for (const m of st[k]) if (m && m.code && m.v === NET_PROTO) list.push(m);
        onList(list.sort((a, b) => b.t - a.t));
      });
      ch.subscribe(s => { if (s === 'SUBSCRIBED' && mine) ch.track(mine).catch(() => {}); });
    } catch (_) { ch = null; }
  }
  return {
    start,
    announce(info) { mine = info ? { ...info, v: NET_PROTO, t: Date.now() } : null; start(); if (!ch) return; if (mine) ch.track(mine).catch(() => {}); else ch.untrack().catch(() => {}); },
    async stop() { if (ch) { try { await ch.untrack(); await client().removeChannel(ch); } catch (_) {} ch = null; } },
  };
}
