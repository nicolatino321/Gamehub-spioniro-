/**
 * net.js – Mehrspieler über Supabase Realtime (Presence + Broadcast), wie bei Turbo Rush (neu).
 *
 * Architektur (bewusst ohne eigene DB-Tabelle, die Plattform hat keinen eigenen Spielserver):
 *  • Ein Teilnehmer ist Host (frühester Beitritt bzw. wer sich als Host meldet). Er führt den
 *    autoritativen Match-Zustand (match.js), prüft Schläge, zählt, setzt Fristen und verteilt Bahnen.
 *    Fällt der Host weg, übernimmt automatisch der nächste – mit dem zuletzt verteilten Zustand.
 *  • Uhr: alle Zeiten im Match sind „Host-Zeit“. Clients messen per Ping/Pong den Versatz (kleinste
 *    Laufzeit gewinnt) → Countdown und bewegliche Hindernisse laufen bei allen synchron.
 *  • Bälle: jeder simuliert nur den eigenen Ball und sendet kompakte Zustände (~10 Hz in Bewegung);
 *    fremde Bälle werden interpoliert. Bahnen werden nur als Seed + Versuchsnummer übertragen.
 *
 * Ereignisse: settings · state · ev (Client→Host) · b (Ball) · ping/pong · kick
 */
import { NET_PROTO } from './core/const.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function randomCode() {
  const buf = new Uint32Array(6); crypto.getRandomValues(buf);
  return Array.from(buf, x => ALPHABET[x % ALPHABET.length]).join('');
}
function uid() { const b = new Uint8Array(8); crypto.getRandomValues(b); return 'g' + Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); }

let sbClient = null;
function client() {
  if (sbClient) return sbClient;
  const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
  const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || !window.supabase) throw new Error('Online-Verbindung nicht verfügbar.');
  sbClient = window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 30 } } });
  return sbClient;
}
export function netAvailable() { try { client(); return true; } catch (_) { return false; } }

export function createNet(h) {
  let channel = null, code = null, myId = null, me = null, players = [], hostId = null, settings = null;
  let subscribed = false, closing = false, retry = 0, retryTimer = null;
  let offset = 0, bestRtt = Infinity, pingTimer = null;
  let hostLostT = 0, hostTimer = null;
  const HOST_GRACE = 10000;
  const H = { onPlayers() {}, onSettings() {}, onState() {}, onEvent() {}, onBall() {}, onPush() {}, onStatus() {}, onKicked() {}, onHostChange() {}, ...h };

  function computePlayers() {
    const st = channel ? channel.presenceState() : {};
    const list = [];
    for (const k in st) { const m = st[k] && st[k][st[k].length - 1]; if (m && m.v === NET_PROTO) list.push({ ...m }); }
    list.sort((a, b) => (a.joined - b.joined) || (a.id < b.id ? -1 : 1));
    players = list;
    const claimed = list.filter(p => p.host);
    const nh = claimed.length ? claimed[0].id : (list[0] ? list[0].id : null);
    if (nh !== hostId) {
      // Fehlt der bisherige Host nur kurz (Presence-Abgleich, Handy im Hintergrund, kurze Funkpause), wird nicht sofort
      // gewechselt – sonst springt die Host-Rolle hin und her und die Lobby baut sich dauernd neu auf.
      const hostGone = !!hostId && !list.some(p => p.id === hostId);
      if (hostGone && hostId !== myId) {
        if (!hostLostT) hostLostT = Date.now();
        if (Date.now() - hostLostT < HOST_GRACE) { clearTimeout(hostTimer); hostTimer = setTimeout(computePlayers, HOST_GRACE - (Date.now() - hostLostT) + 50); H.onPlayers(players, hostId); return; }
      }
      hostLostT = 0; clearTimeout(hostTimer);
      const prev = hostId; hostId = nh;
      if (hostId === myId && me && !me.host) { me.host = true; track(); }
      bestRtt = Infinity;
      H.onHostChange(hostId, prev);
      if (hostId !== myId) syncClock();
    } else hostLostT = 0;
    // Wer nicht Host ist, gibt einen alten Host-Anspruch frei (sonst konkurrieren später zwei Ansprüche)
    if (me && me.host && hostId && hostId !== myId && list.some(p => p.id === hostId && p.host)) { me.host = false; track(); }
    const host = list.find(p => p.id === hostId);
    if (host && host.settings && hostId !== myId && JSON.stringify(host.settings) !== JSON.stringify(settings)) { settings = host.settings; H.onSettings(settings); }
    H.onPlayers(players, hostId);
  }
  async function track() { if (channel && subscribed) { try { await channel.track({ ...me, settings: me.host ? settings : null }); } catch (_) {} } }

  function syncClock() {
    clearInterval(pingTimer);
    if (!channel || hostId === myId) return;
    let n = 0;
    const ping = () => send('ping', { from: myId, to: hostId, t0: Date.now() });
    ping();
    pingTimer = setInterval(() => { ping(); if (++n > 5) { clearInterval(pingTimer); pingTimer = setInterval(ping, 8000); } }, 400);
  }

  // Verbindungsstatus: „unterbrochen“ erst melden, wenn es länger als 10 s dauert (kurze Aussetzer heilt der Client selbst);
  // „wieder verbunden“ nur, wenn die Meldung vorher wirklich erschienen ist.
  let offlineTimer = null, offlineShown = false;
  const statusOnline = () => { clearTimeout(offlineTimer); offlineTimer = null; if (offlineShown) { offlineShown = false; H.onStatus('online'); } };
  const statusOffline = () => { if (offlineTimer || offlineShown) return; offlineTimer = setTimeout(() => { offlineTimer = null; offlineShown = true; H.onStatus('offline'); }, 10000); };

  function subscribe() {
    return new Promise((resolve, reject) => {
      const c = client();
      channel = c.channel('golf-' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      channel.on('presence', { event: 'sync' }, computePlayers);
      channel.on('broadcast', { event: 'settings' }, ({ payload }) => { if (payload && payload.from === hostId && hostId !== myId) { settings = payload.settings; H.onSettings(settings); } });
      channel.on('broadcast', { event: 'state' }, ({ payload }) => { if (payload && payload.from === hostId && hostId !== myId) H.onState(payload.s); });
      channel.on('broadcast', { event: 'ev' }, ({ payload }) => { if (payload && hostId === myId) H.onEvent(payload.from, payload.m); });
      channel.on('broadcast', { event: 'b' }, ({ payload }) => payload && H.onBall(payload));
      channel.on('broadcast', { event: 'push' }, ({ payload }) => { if (payload && payload.to === myId) H.onPush(payload); });
      channel.on('broadcast', { event: 'ping' }, ({ payload }) => { if (payload && payload.to === myId && hostId === myId) send('pong', { to: payload.from, t0: payload.t0, th: now() }); });
      channel.on('broadcast', { event: 'pong' }, ({ payload }) => {
        if (!payload || payload.to !== myId) return;
        const t1 = Date.now(), rtt = t1 - payload.t0;
        if (rtt < bestRtt * 1.4 || rtt < 120) { bestRtt = Math.min(bestRtt, rtt); offset = payload.th - (payload.t0 + t1) / 2; }
      });
      channel.on('broadcast', { event: 'kick' }, ({ payload }) => { if (payload && payload.id === myId) { H.onKicked(); leave(); } });
      let done = false;
      channel.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          subscribed = true; retry = 0; statusOnline();
          await track();
          syncClock();
          send('ev', { from: myId, m: { k: 'hello' } });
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
  function scheduleRetry() {
    if (retryTimer || closing) return;
    const wait = Math.min(20000, 10000 * Math.pow(1.5, retry++));
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (subscribed) return;                            // hat sich der Client inzwischen selbst wieder verbunden: nichts tun
      try { if (channel) await client().removeChannel(channel); } catch (_) {}
      channel = null;
      try { await subscribe(); } catch (_) { scheduleRetry(); }
    }, wait);
  }
  async function open(c, identity, asHost) {
    closing = false; code = c;
    try { myId = sessionStorage.getItem('mgId:' + c) || uid(); sessionStorage.setItem('mgId:' + c, myId); } catch (_) { myId = myId || uid(); }
    const joined = Date.now();
    me = { id: myId, v: NET_PROTO, joined: asHost ? joined - 600000 : joined, host: !!asHost, ready: false, ...identity };
    if (asHost) hostId = myId;
    await subscribe();
    return { code, id: myId };
  }
  function send(event, payload) {
    if (!channel || !subscribed) return false;
    try { channel.send({ type: 'broadcast', event, payload }); return true; } catch (_) { return false; }
  }
  async function leave() {
    closing = true; clearTimeout(retryTimer); retryTimer = null; clearInterval(pingTimer); clearTimeout(offlineTimer); offlineTimer = null; offlineShown = false; clearTimeout(hostTimer); hostLostT = 0;
    if (channel) { try { await channel.untrack(); } catch (_) {} try { await client().removeChannel(channel); } catch (_) {} }
    channel = null; subscribed = false; code = null; players = []; hostId = null; me = null; settings = null; offset = 0; bestRtt = Infinity;
  }
  function now() { return Date.now() + offset; }

  return {
    get id() { return myId; }, get code() { return code; }, get players() { return players; },
    get isHost() { return !!hostId && hostId === myId; }, get hostId() { return hostId; },
    get settings() { return settings; }, get connected() { return subscribed; }, get active() { return !!channel; },
    now,
    async create(identity, s) { settings = s; return open(randomCode(), identity, true); },
    async join(c, identity) {
      const r = await open(String(c).toUpperCase(), identity, false);
      const t0 = Date.now();
      while (Date.now() - t0 < 6000) { if (players.some(p => p.id !== myId)) return r; await new Promise(res => setTimeout(res, 200)); }
      await leave();
      throw new Error('Lobby nicht gefunden.');
    },
    async update(patch) { if (!me) return; const before = JSON.stringify(me); Object.assign(me, patch); if (JSON.stringify(me) === before) return; await track(); },   // unveränderte Angaben nicht erneut senden (sonst melden sich alle ständig neu)
    async setSettings(s) { settings = s; if (!me || !me.host) return; send('settings', { from: myId, settings: s }); await track(); },
    state(s) { return send('state', { from: myId, s }); },
    ev(m) { return send('ev', { from: myId, m }); },
    ball(b) { return send('b', b); },
    push(m) { return send('push', m); },
    kick(id) { send('kick', { id }); },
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
