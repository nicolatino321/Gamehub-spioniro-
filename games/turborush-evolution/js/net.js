/**
 * net.js – Mehrspieler über Supabase Realtime (nur Presence + Broadcast).
 *
 * Bewusst KEINE Datenbank-Tabelle: Evolution-Lobbys sind vollständig vom
 * Original-Turbo-Rush (race_lobbies) getrennt und können dessen Lobbys nicht
 * stören. Der Lobby-Zustand steckt in den Presence-Daten der Teilnehmer; der
 * Host (frühester Beitritt) verteilt Einstellungen und Startsignal.
 *
 * Ereignisse (Broadcast):
 *   settings {…}                  Host → alle
 *   go {seed, settings, roster, sig, host, at}   at = Startzeit (LOS) auf der Uhr des Hosts, alle zählen dagegen
 *   cping {id,t0} / cpong {to,t0,th}  Uhrenabgleich Gast ↔ Host (damit alle zur selben Zeit starten)
 *   pos {t, c:[[id,x,y,z,yaw,vF,dist,flags,dDir,dLvl,spin,spinDur]]}   ~12 Hz
 *   box/spawn/hit                  Item-System
 *   finish {id,time}, end {}, lobby {}, kick {id}
 */
export const NET_PROTO = 2;   // 2: gemeinsame Startzeit, Absender in pos-Paketen
/** Uhr in ms (Epoche + monoton) – nur zum Abgleich zwischen Geräten. */
export const clockNow = () => performance.timeOrigin + performance.now();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode() {
  let s = '';
  const buf = new Uint32Array(6);
  (globalThis.crypto || window.crypto).getRandomValues(buf);
  for (let i = 0; i < 6; i++) s += ALPHABET[buf[i] % ALPHABET.length];
  return s;
}

function uid() {
  const b = new Uint8Array(8);
  (globalThis.crypto || window.crypto).getRandomValues(b);
  return 'p' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

export function createNet(handlers = {}) {
  let sb = null, channel = null, code = null, myId = null, joinedAt = 0;
  let me = null;          // eigene Presence-Daten
  let players = [];       // sortierte Liste
  let hostId = null, hostLostT = 0, hostTimer = null;
  let settings = null;
  let subscribed = false, closing = false, retry = 0, retryTimer = null;
  // Uhrenabgleich: offset = Uhr des Hosts − eigene Uhr; die Probe mit der kürzesten Laufzeit gewinnt
  let clockSamples = [], clockOffset = 0, clockTimer = null, clockReady = false;
  const h = {
    onPlayers: () => {}, onSettings: () => {}, onGo: () => {}, onEvent: () => {}, onStatus: () => {}, onKicked: () => {}, onHostChange: () => {},
    ...handlers,
  };

  function client() {
    if (sb) return sb;
    const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
    const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || !window.supabase) throw new Error('Online-Verbindung nicht verfügbar.');
    sb = window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 40 } } });
    return sb;
  }

  function computePlayers() {
    const state = channel ? channel.presenceState() : {};
    const list = [];
    for (const k in state) {
      const metas = state[k];
      if (!metas || !metas.length) continue;
      const m = metas[metas.length - 1];
      if (m.v !== NET_PROTO) continue;
      list.push({ ...m });
    }
    list.sort((a, b) => (a.joined - b.joined) || (a.id < b.id ? -1 : 1));
    players = list;
    // Host: wer sich als Host meldet (frühester), sonst frühester Beitritt
    const claimed = list.filter(p => p.host);
    const newHost = claimed.length ? claimed[0].id : (list[0] ? list[0].id : null);
    if (newHost !== hostId) {
      // Host fehlt nur kurz (Presence-Abgleich, Handy im Hintergrund): nicht sofort wechseln, sonst springt die Rolle hin und her
      const hostGone = !!hostId && !list.some(p => p.id === hostId);
      if (hostGone && hostId !== myId) {
        if (!hostLostT) hostLostT = Date.now();
        if (Date.now() - hostLostT < 10000) { clearTimeout(hostTimer); hostTimer = setTimeout(computePlayers, 10050 - (Date.now() - hostLostT)); h.onPlayers(players, hostId); return; }
      }
      hostLostT = 0; clearTimeout(hostTimer);
      hostId = newHost;
      clockSamples = []; clockOffset = 0; clockReady = false;   // neue Referenzuhr
      h.onHostChange(hostId);
      if (hostId === myId && me && !me.host) { me.host = true; me.settings = settings; track(); }
    }
    const host = list.find(p => p.id === hostId);
    if (host && host.settings && hostId !== myId) {
      if (JSON.stringify(host.settings) !== JSON.stringify(settings)) { settings = host.settings; h.onSettings(settings); }
    }
    h.onPlayers(players, hostId);
  }

  async function track() {
    if (!channel || !subscribed) return;
    try { await channel.track({ ...me, settings: me.host ? settings : null }); } catch (_) {}
  }

  // Verbindungsstatus: „unterbrochen“ erst melden, wenn es länger als 10 s dauert (kurze Aussetzer heilt der Client selbst);
  // „wieder verbunden“ nur, wenn die Meldung vorher wirklich erschienen ist.
  let offlineTimer = null, offlineShown = false;
  const statusOnline = () => { clearTimeout(offlineTimer); offlineTimer = null; if (offlineShown) { offlineShown = false; h.onStatus('online'); } };
  const statusOffline = () => { if (offlineTimer || offlineShown) return; offlineTimer = setTimeout(() => { offlineTimer = null; offlineShown = true; h.onStatus('offline'); }, 10000); };

  function subscribe() {
    return new Promise((resolve, reject) => {
      const c = client();
      channel = c.channel('trevo-' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      channel.on('presence', { event: 'sync' }, computePlayers);
      channel.on('broadcast', { event: 'settings' }, ({ payload }) => { if (payload && payload.from === hostId) { settings = payload.settings; h.onSettings(settings); } });
      channel.on('broadcast', { event: 'go' }, ({ payload }) => h.onGo(payload));
      channel.on('broadcast', { event: 'kick' }, ({ payload }) => { if (payload && payload.id === myId) { h.onKicked(); leave(); } });
      channel.on('broadcast', { event: 'cping' }, ({ payload }) => {
        if (payload && payload.id !== myId && hostId === myId) send('cpong', { to: payload.id, t0: payload.t0, th: clockNow() });
      });
      channel.on('broadcast', { event: 'cpong' }, ({ payload }) => {
        if (!payload || payload.to !== myId || hostId === myId) return;
        const t1 = clockNow(), rtt = t1 - payload.t0;
        if (!(rtt >= 0 && rtt < 3000)) return;
        clockSamples.push({ rtt, off: payload.th + rtt / 2 - t1 });
        if (clockSamples.length > 12) clockSamples.shift();
        const best = clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
        clockOffset = best.off; clockReady = true;
      });
      for (const ev of ['pos', 'box', 'spawn', 'hit', 'finish', 'end', 'lobby', 'chat']) {
        channel.on('broadcast', { event: ev }, ({ payload }) => h.onEvent(ev, payload));
      }
      let done = false;
      channel.subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          subscribed = true; retry = 0;
          statusOnline();
          await track();
          startClockSync();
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

  // Wiederaufbau nach 1,5 s / 3 s / 6 s … (max. 15 s) statt frühestens nach 10 s; sofort bei „online“ und
  // wenn der Tab wieder sichtbar wird (siehe MULTIPLAYER_STABILITY_REPORT.md).
  function scheduleRetry(immediately) {
    if (closing || (retryTimer && !immediately)) return;
    clearTimeout(retryTimer);
    const wait = immediately ? 0 : [1500, 3000, 6000, 10000, 15000][Math.min(retry, 4)];
    retry++;
    retryTimer = setTimeout(async () => {
      retryTimer = null;
      if (subscribed) return;                            // hat sich der Client inzwischen selbst wieder verbunden: nichts tun
      try { if (channel) await sb.removeChannel(channel); } catch (_) {}
      channel = null;
      try { await subscribe(); } catch (_) { scheduleRetry(); }
    }, wait);
  }

  async function open(c, identity, asHost) {
    closing = false;
    code = c;
    myId = myId || uid();
    joinedAt = Date.now();
    me = { id: myId, v: NET_PROTO, joined: asHost ? joinedAt - 60000 : joinedAt, host: !!asHost, ready: false, ...identity };
    if (asHost) hostId = myId;
    document.addEventListener('visibilitychange', wake); window.addEventListener('online', wake);
    clearInterval(watchTimer); watchTimer = setInterval(watch, 1000); deadSince = 0;
    await subscribe();
    return { code, id: myId };
  }
  // Wächter gegen „tote“ Verbindungen: Socket oder Kanal seit 3 s nicht verbunden, ohne dass ein Kanal-Ereignis kam
  // (z. B. Socket ohne Benachrichtigung abgebaut) → Kanal neu aufbauen. Siehe MULTIPLAYER_STABILITY_REPORT.md.
  function linkAlive() {
    try {
      const rt = sb && sb.realtime;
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
      else if (Date.now() - deadSince > 3000) { deadSince = 0; subscribed = false; statusOffline(); scheduleRetry(true); }
    } else deadSince = 0;
  }
  function wake() {
    if (!code || closing || document.hidden) return;
    if (subscribed && !linkAlive()) subscribed = false;
    if (!subscribed) scheduleRetry(true);
  }

  // Gäste fragen den Host regelmäßig nach der Uhrzeit (sehr kleine Pakete): erst schnell hintereinander, dann alle 4 s
  function startClockSync() {
    clearInterval(clockTimer);
    let burst = 0;
    const ping = () => { if (hostId && hostId !== myId && subscribed) send('cping', { id: myId, t0: clockNow() }); };
    clockTimer = setInterval(() => { ping(); if (++burst === 8) { clearInterval(clockTimer); clockTimer = setInterval(ping, 4000); } }, 250);
  }

  function send(event, payload) {
    if (!channel || !subscribed) return false;
    try { channel.send({ type: 'broadcast', event, payload }); return true; } catch (_) { return false; }
  }

  async function leave() {
    closing = true;
    document.removeEventListener('visibilitychange', wake); window.removeEventListener('online', wake);
    clearInterval(watchTimer); watchTimer = null; deadSince = 0;
    clearInterval(clockTimer); clockTimer = null; clockSamples = []; clockOffset = 0; clockReady = false;
    clearTimeout(retryTimer); retryTimer = null; clearTimeout(offlineTimer); offlineTimer = null; offlineShown = false; clearTimeout(hostTimer); hostLostT = 0;
    if (channel) { try { await channel.untrack(); } catch (_) {} try { await sb.removeChannel(channel); } catch (_) {} }
    channel = null; subscribed = false; code = null; players = []; hostId = null; me = null; settings = null;
  }

  return {
    get id() { return myId; },
    get code() { return code; },
    get isHost() { return hostId && hostId === myId; },
    get hostId() { return hostId; },
    get players() { return players; },
    get settings() { return settings; },
    get connected() { return subscribed; },
    /** Uhr des Hosts (ms); beim Host selbst die eigene Uhr. */
    hostNow() { return clockNow() + (hostId === myId ? 0 : clockOffset); },
    get clockReady() { return hostId === myId || clockReady; },
    async create(identity, initialSettings) {
      settings = initialSettings;
      return open(randomCode(), identity, true);
    },
    async join(c, identity) {
      const res = await open(String(c).toUpperCase(), identity, false);
      // Warten, bis ein Host sichtbar ist
      const t0 = Date.now();
      while (Date.now() - t0 < 5000) {
        if (players.some(p => p.id !== myId)) return res;
        await new Promise(r => setTimeout(r, 200));
      }
      await leave();
      throw new Error('Lobby nicht gefunden.');
    },
    async update(patch) { if (!me) return; const before = JSON.stringify(me); Object.assign(me, patch); if (JSON.stringify(me) === before) return; await track(); },   // unveränderte Angaben nicht erneut senden (sonst melden sich alle ständig neu)
    async setSettings(s) {
      settings = s;
      if (!me || !me.host) return;
      me.settings = s;
      send('settings', { from: myId, settings: s });
      await track();
    },
    start(payload) { return send('go', payload); },
    send,
    kick(id) { send('kick', { id }); },
    leave,
  };
}
