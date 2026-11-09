/**
 * multiplayer.js v6 – Supabase Realtime Online-Multiplayer
 *
 * Architektur:
 *   • race_lobbies (DB)      – persistenter Lobby-State (Source of Truth)
 *                              players[], seed, difficulty, trackLength, started
 *   • race_positions (DB)    – low-freq Snapshot für Reconnect/Latecomer (~2 Hz)
 *   • Realtime Broadcast     – Position-Sync 20 Hz + Events (go, finish)
 *   • Realtime Presence      – Online-Tracking (autom. Cleanup bei Disconnect)
 *   • Postgres-Changes       – Lobby-State-Updates an alle Clients
 *   • Reconnect              – auto-resubscribe + Lobby re-fetch bei CHANNEL_ERROR
 *
 * Public API:
 *   init(), createLobby(name, colorIdx, avatar, cbs), joinLobby(code, name, colorIdx, avatar, cbs)
 *   setReady(bool), setDifficulty(0..3), setLength(0..3) [host only]
 *   startRace(seed?), startSync(playerCar), stopSync(), sendFinish(time)
 *   leave(), getMyColorIdx(), getCode(), isHost(), remotePositions(), playerList()
 *   onLobbyStateChange(cb)
 */
window.MultiplayerManager = (function () {
  'use strict';

  // ── Tuning ──────────────────────────────────────────────────────────────
  const POS_HZ          = 15;       // 15 Hz: flüssiger, Prediction überbrückt kleine Netzlücken
  const SNAPSHOT_HZ     = 0.5;      // DB-Snapshot nur als Reconnect-Buffer (alle 2s)
  const PRESENCE_HB_MS  = 5000;     // Presence-Heartbeat (alive-Marker)
  const PRESENCE_GRACE_MS = 45000;  // Kurze Netzunterbrechungen bleiben unsichtbar.
  const RECONNECT_MS    = 2000;     // Wartezeit vor Reconnect-Versuch
  const RECONNECT_MAX   = 6;        // max. aufeinanderfolgende Versuche
  const JOIN_TIMEOUT_MS = 4000;     // max. Wartezeit auf Realtime beim Beitritt (DB-Polling trägt danach weiter)
  const SESSION_KEY     = 'trMpSession';
  const SESSION_MAX_MS  = 3 * 60 * 60 * 1000;
  const LOBBY_POLL_MS   = 1000;     // normale Tabellen-Abfrage: schnell, aber kein Postgres-Realtime
  // Etwas größeres Buffer-Delay = stabiler bei Jitter, leicht spürbarer Lag-Trade.
  // 150 ms erlaubt ~3 Sample-Intervalle Puffer bei 20 Hz.
  const GHOST_BUFFER_MS = 110;
  const GHOST_BUF_MAX   = 24;
  const GHOST_PREDICT_MS = 140;     // kurze Vorhersage verhindert Wegschießen
  const POS_FORCE_MS    = 250;
  const POS_MOVE_EPS2   = 0.01;     // 10cm Bewegungsschwelle
  const POS_YAW_EPS     = 0.012;

  // ── State ───────────────────────────────────────────────────────────────
  let sb           = null;          // Supabase-Client
  let channel      = null;          // Realtime-Channel
  let code         = null;          // 6-stelliger Lobby-Code
  let myId         = null;          // Eigene Player-ID (UUID-like)
  let myName       = null;
  let myAvatar     = '';
  let myColorIdx   = 0;
  let amHost       = false;
  let lobbyState   = null;          // letzter bekannter Lobby-DB-State

  // Spieler-Map: id → { name, colorIdx, ready, host, finished, finishTime, ... }
  //   sowie Ghost-State: x,z,yaw,speed,lap + Interpolations-Buffer
  let players      = {};

  let posTicker    = null;          // 20-Hz Broadcast-Ticker
  let snapTicker   = null;          // 2-Hz DB-Snapshot-Ticker
  let presenceHb   = null;          // Heartbeat-Ticker
  let lobbyPoller  = null;          // Fallback-Polling fuer Lobby-State
  let localCar     = null;          // Referenz auf playerCar
  let lastSentPos  = null;

  let reconnectTries = 0;
  let reconnectTimer = null;
  let isSubscribed   = false;
  let manuallyLeft   = false;
  let busy           = false;         // Erstellen/Beitreten läuft (kein Doppelklick-Chaos)
  let joinedAt       = 0;
  let presenceLast   = {};            // id → letzter Zeitpunkt in Presence gesehen
  let presenceHealthyAt = 0;          // eigene Presence zuletzt bestätigt
  let missingPolls   = 0;             // Lobby-Zeile fehlt (gelöscht?)
  let lastSelfHeal   = 0;

  // Callbacks
  let _onPlayers     = () => {};
  let _onStart       = () => {};
  let _onPosition    = () => {};
  let _onLobbyState  = () => {};
  let _onFinish      = () => {};
  let _onKicked      = () => {};
  let _onLobbyGone   = () => {};

  // ── Helpers ─────────────────────────────────────────────────────────────
  // Raumcode vom Server: 6 Zeichen (A–Z ohne I/O, 2–9), nie doppelt (supabase/schema/63_room_codes.sql)
  async function genCode() {
    const { data, error } = await sb.rpc('room_code_new', { p_game: 'turborush' });
    if (error || !data) throw friendlyError(new Error('Lobby konnte nicht angelegt werden: ' + ((error && error.message) || 'kein Code')));
    return String(data);
  }
  function genId() {
    // UUID-v4-light (genügt für Lobby-Identifikation, keine Krypto-Sicherheit nötig)
    const r = () => Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
    return `${r()}${r()}-${r()}-${r()}-${r()}-${r()}${r()}${r()}`;
  }
  function now() { return Date.now(); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Sitzung pro Lobby merken → Neuladen/erneuter Beitritt nutzt dieselbe
  // Spieler-ID (kein Geister-Eintrag, Host bleibt Host).
  function saveSession() { try { localStorage.setItem(SESSION_KEY, JSON.stringify({ code, id: myId, at: now() })); } catch (_) {} }
  function loadSession() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (s && /^[A-Z0-9]{6}$/.test(s.code) && s.id && now() - Number(s.at || 0) < SESSION_MAX_MS) return s;
    } catch (_) {}
    return null;
  }
  function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch (_) {} }
  function idForCode(c) { const s = loadSession(); return s && s.code === c ? s.id : genId(); }
  function friendlyError(e) {
    const m = String((e && e.message) || e || '');
    if (/Failed to fetch|NetworkError|network|Load failed/i.test(m)) return new Error('Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.');
    return e instanceof Error ? e : new Error(m || 'Unbekannter Fehler');
  }
  function withTimeout(promise, ms, msg) {
    let t; return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })]).finally(() => clearTimeout(t));
  }

  function log(...a)  { try { console.log('[MP]', ...a); } catch (_) {} }
  function warn(...a) { try { console.warn('[MP]', ...a); } catch (_) {} }
  function err(...a)  { try { console.error('[MP]', ...a); } catch (_) {} }

  function handleLobbyState(nextState) {
    if (!nextState) return;
    lobbyState = nextState;
    syncPlayersFromState();
    _onLobbyState(lobbyState);
  }

  function startLobbyPolling() {
    stopLobbyPolling();
    lobbyPoller = setInterval(async () => {
      if (!sb || !code || manuallyLeft) return;
      try {
        const { data, error } = await sb
          .from('race_lobbies').select('state').eq('code', code).maybeSingle();
        if (error) return;
        if (!data) {
          // Lobby-Zeile weg (aufgeräumt/gelöscht) → nach 3 Abfragen melden statt ewig zu warten
          if (++missingPolls >= 3 && !manuallyLeft) { const cb = _onLobbyGone; manuallyLeft = true; teardownLocal(); clearSession(); code = null; cb(); }
          return;
        }
        missingPolls = 0;
        handleLobbyState(data.state || {});
      } catch (e) {
        warn('lobby poll', e);
      }
    }, LOBBY_POLL_MS);
  }
  function stopLobbyPolling() {
    if (lobbyPoller) { clearInterval(lobbyPoller); lobbyPoller = null; }
  }

  // ── Init: Supabase-Client erzeugen ──────────────────────────────────────
  function init() {
    if (sb) return true;
    try {
      const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
      const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) { warn('Supabase-Keys fehlen (env.js).'); return false; }
      if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        warn('Supabase-JS-Client nicht geladen.');
        return false;
      }
      sb = window.supabase.createClient(url, key, {
        realtime: { params: { eventsPerSecond: 30 } }
      });
      log('Initialisiert.');
      return true;
    } catch (e) {
      err('init failed', e);
      return false;
    }
  }

  // ── DB: Lobby anlegen / lesen / aktualisieren ───────────────────────────
  async function dbCreateLobby() {
    const seed = Math.floor(Math.random() * 0x7fffffff);
    const initial = {
      players: [{
        id: myId, name: myName, avatar: myAvatar, colorIdx: myColorIdx,
        ready: true, host: true, finished: false, finishTime: null
      }],
      seed,
      difficulty: 1,
      trackLength: 1,
      started: false,
      startedAt: null
    };
    // Code-Kollision (sehr selten): mit neuem Code erneut versuchen
    let error = null;
    for (let i = 0; i < 5; i++) {
      ({ error } = await sb.from('race_lobbies').insert({ code, state: initial }));
      if (!error) break;
      if (!/duplicate|unique/i.test(error.message || '')) break;
      code = await genCode();
    }
    if (error) throw friendlyError(new Error('Lobby konnte nicht angelegt werden: ' + error.message));
    lobbyState = initial;
    syncPlayersFromState();
  }

  async function dbFetchLobby() {
    const { data, error } = await sb
      .from('race_lobbies').select('state').eq('code', code).maybeSingle();
    if (error) throw friendlyError(new Error('Lobby konnte nicht geladen werden: ' + error.message));
    if (!data) throw new Error('Keine Lobby mit diesem Code gefunden. Prüfe den Code oder lass dir einen neuen Link schicken.');
    lobbyState = data.state || {};
    return lobbyState;
  }

  async function dbUpdateLobbyState(mutator) {
    // Optimistic concurrency: updated_at gehört zu dem gelesenen State. Nur
    // wenn es noch identisch ist, darf geschrieben werden. So überschreiben
    // ein Ready-Klick und eine gleichzeitige Host-Einstellung einander nicht.
    const MAX_ATTEMPTS = 6;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const { data, error: rErr } = await sb
        .from('race_lobbies').select('state,updated_at').eq('code', code).maybeSingle();
      if (rErr || !data) { err('lobby read', rErr); return false; }
      const nextState = mutator(structuredClone(data.state || {}));
      if (!nextState) return false;
      const nextUpdatedAt = new Date().toISOString();
      const { data: written, error: wErr } = await sb
        .from('race_lobbies')
        .update({ state: nextState, updated_at: nextUpdatedAt })
        .eq('code', code)
        .eq('updated_at', data.updated_at)
        .select('state,updated_at')
        .maybeSingle();
      if (!wErr && written) {
        lobbyState = written.state || nextState;
        syncPlayersFromState();
        _onLobbyState(lobbyState);
        _onPlayers(_playerList());
        return true;
      }
      // Kein Datensatz zurück = jemand war schneller. Frisch lesen und erneut
      // nur die gewünschte Mutation anwenden.
      if (!wErr && !written && attempt < MAX_ATTEMPTS - 1) { await sleep(60 + attempt * 90 + Math.random() * 120); continue; }
      if (wErr && attempt < MAX_ATTEMPTS - 1) { await sleep(120 + attempt * 120 + Math.random() * 120); continue; }
      err('lobby update', wErr);
      return false;
    }
    return false;
  }

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  // ── Eigene Spieler-Repräsentation in Lobby-Liste sicherstellen ──────────
  async function dbUpsertSelfInPlayers() {
    return dbUpdateLobbyState(state => {
      state.players = Array.isArray(state.players) ? state.players : [];
      const idx = state.players.findIndex(p => p.id === myId);
      const me = {
        id: myId, name: myName, avatar: myAvatar, colorIdx: myColorIdx,
        ready: idx >= 0 ? !!state.players[idx].ready : false,
        host: amHost,
        finished: idx >= 0 ? !!state.players[idx].finished : false,
        finishTime: idx >= 0 ? state.players[idx].finishTime : null
      };
      if (idx >= 0) state.players[idx] = me; else state.players.push(me);
      return state;
    });
  }

  async function dbRemoveSelfFromPlayers() {
    return dbUpdateLobbyState(state => {
      state.players = (state.players || []).filter(p => p.id !== myId);
      // Host-Wechsel falls Host geht und noch jemand übrig
      if (amHost && state.players.length > 0 && !state.players.some(p => p.host)) {
        state.players[0].host = true;
      }
      return state;
    });
  }

  // ── Channel-Subscribe + Realtime-Listener ───────────────────────────────
  function subscribeChannel() {
    return new Promise((resolve, reject) => {
      if (channel) { try { sb.removeChannel(channel); } catch (_) {} channel = null; }

      const ch = sb.channel(`turborush-${code}`, {
        config: {
          broadcast: { self: false, ack: false },
          presence:  { key: myId }
        }
      });

      // ─ Broadcast: Position-Updates ─
      ch.on('broadcast', { event: 'pos' }, ({ payload }) => onPosBroadcast(payload));

      // ─ Broadcast: Race-Start ─
      // Payload enthält alles, was Clients zur deterministischen Map-Generierung brauchen:
      // seed, difficulty, trackLength, trackType – plus startsAt (synchrone Start-Zeit)
      // und hostNow (für Uhren-Offset-Korrektur).
      ch.on('broadcast', { event: 'go' }, ({ payload }) => {
        if (payload && typeof payload.seed === 'number') {
          // Vor dem Start: ALLE per-Runde-Felder löschen, damit kein alter
          // finished/Ghost-Buffer/letzte-Position in die neue Runde sickert.
          resetForNewRound();
          // Clock-Offset: positiver Wert = Host-Uhr ist vor unserer.
          // Wir korrigieren startsAt entsprechend, damit alle Clients an
          // derselben *realen* Zeit losfahren, auch bei NTP-Drift.
          let adjustedStartsAt = payload.startsAt || 0;
          if (typeof payload.hostNow === 'number' && adjustedStartsAt) {
            const offset = payload.hostNow - now();
            adjustedStartsAt = adjustedStartsAt - offset;
          }
          _onStart(payload.seed, adjustedStartsAt, {
            difficulty:    payload.difficulty,
            trackLength:   payload.trackLength,
            trackType:     payload.trackType,
            obstacleCount: payload.obstacleCount,
            trackVersion:  payload.trackVersion,
            trackSignature: payload.trackSignature,
            raceId:        payload.raceId,
          });
        }
      });

      // ─ Broadcast: Spieler wurde gekickt ─
      ch.on('broadcast', { event: 'kicked' }, ({ payload }) => {
        if (!payload || !payload.id) return;
        if (payload.id === myId) {
          // Selbst gekickt → komplett ausloggen + Hinweis anzeigen
          manuallyLeft = true;
          _onKicked();
        } else {
          // Anderer Spieler gekickt → lokal entfernen
          delete players[payload.id];
          _onPlayers(_playerList());
        }
      });

      // ─ Broadcast: Spieler hat das Ziel überquert ─
      ch.on('broadcast', { event: 'finish' }, ({ payload }) => {
        if (!payload || !payload.id) return;
        const pl = players[payload.id];
        if (pl) {
          pl.finished = true;
          pl.finishTime = payload.time || 0;
        }
        _onFinish(payload);   // game.js zeigt Toast „Spieler X im Ziel"
      });

      // ─ Presence: Sync/Join/Leave ─
      ch.on('presence', { event: 'sync' }, () => onPresenceSync(ch));
      ch.on('presence', { event: 'join' }, ({ key }) => {
        log('presence join', key);
        if (key) presenceLast[key] = now();
        refreshOnline();
      });
      ch.on('presence', { event: 'leave' }, ({ key }) => {
        // Kein sofortiges Entfernen: erst nach PRESENCE_GRACE_MS ohne Presence (siehe refreshOnline)
        log('presence leave', key);
      });

      // ─ Postgres-Changes: Lobby-State-Updates ─
      ch.on('postgres_changes', {
        event: 'UPDATE', schema: 'public', table: 'race_lobbies',
        filter: `code=eq.${code}`
      }, ({ new: row }) => {
        if (row && row.state) {
          handleLobbyState(row.state);
          // Auto-Race-Start: wenn started=true und wir noch nicht im Race sind
          if (lobbyState.started && typeof lobbyState.seed === 'number') {
            // started=true wird per Broadcast „go" weitergegeben (siehe startRace),
            // daher hier kein zusätzlicher Trigger – Broadcast ist sofortiger,
            // postgres_changes ist nur Backup für Latecomer.
          }
        }
      });

      ch.on('postgres_changes', {
        event: 'DELETE', schema: 'public', table: 'race_lobbies',
        filter: `code=eq.${code}`
      }, () => {
        warn('Lobby gelöscht.');
      });

      // Position-Snapshots aus DB (für Latecomer/Reconnect).
      // WICHTIG: DB-Snapshots haben keinen Sender-Zeitstempel und sind durchschnittlich
      // älter als Realtime-Broadcasts. Wir nutzen sie NUR als Fallback, wenn wir noch
      // keinen Broadcast-Sample für diesen Spieler haben (Late-Join, Reconnect).
      // Damit verhindern wir, dass alte Snapshots aktuelle Positionen zurücksetzen.
      ch.on('postgres_changes', {
        event: '*', schema: 'public', table: 'race_positions',
        filter: `lobby_code=eq.${code}`
      }, ({ new: row }) => {
        if (!row || row.player_id === myId) return;
        const p = players[row.player_id] || (players[row.player_id] = {});
        // Finished-Flag immer übernehmen (autoritativ aus DB)
        if (typeof row.finished === 'boolean') p.finished = row.finished;
        if (row.finish_time != null) p.finishTime = row.finish_time;
        // Position nur als Initial-Sample, wenn Buffer noch leer ODER kein Broadcast bekannt
        if (!p._buf || p._buf.length === 0) {
          p.x = row.x; p.z = row.z; p.yaw = row.yaw;
          p.speed = row.speed; p.lap = row.lap;
          ensureGhostBuffer(p);
          pushGhostSample(p, row.x, row.z, row.yaw, row.last_seen ? Date.parse(row.last_seen) : now(), row.speed || 0);
          _onPosition(_remoteSnapshot());
        }
      });

      ch.subscribe(async (status) => {
        log('channel status', status);
        if (status === 'SUBSCRIBED') {
          isSubscribed = true;
          reconnectTries = 0;
          startLobbyPolling();
          // Presence-Track senden (zeigt, dass wir da sind)
          try {
            await ch.track({ id: myId, name: myName, avatar: myAvatar, colorIdx: myColorIdx, host: amHost, at: now() });
          } catch (e) { warn('presence.track', e); }
          resolve();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          isSubscribed = false;
          if (!manuallyLeft) scheduleReconnect();
        }
      });

      channel = ch;
      setTimeout(() => {
        if (!isSubscribed) resolve();
      }, JOIN_TIMEOUT_MS);
    });
  }

  function scheduleReconnect() {
    if (manuallyLeft || !code || reconnectTimer) return;
    if (reconnectTries >= RECONNECT_MAX) {
      // Nicht endgültig aufgeben: langsamer weiter versuchen (DB-Polling läuft ohnehin)
      warn('Realtime weiter getrennt – neuer Versuch in 15 s.');
      reconnectTimer = setTimeout(() => { reconnectTimer = null; reconnectTries = 0; scheduleReconnect(); }, 15000);
      return;
    }
    reconnectTries++;
    log('Reconnect-Versuch', reconnectTries, 'in', RECONNECT_MS, 'ms');
    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (manuallyLeft || !code) return;
      try {
        await subscribeChannel();
        // Nach erfolgreichem Reconnect: Lobby aktuellen Stand holen + self upserten
        try { await dbFetchLobby(); syncPlayersFromState(); } catch (e) { warn('refetch', e); }
        try { await dbUpsertSelfInPlayers(); } catch (e) { warn('upsert', e); }
        _onPlayers(_playerList());
        _onLobbyState(lobbyState);
        log('Reconnect erfolgreich.');
      } catch (e) {
        warn('Reconnect fehlgeschlagen', e.message);
        scheduleReconnect();
      }
    }, RECONNECT_MS);
  }

  function onPresenceSync(ch) {
    // Aktive Spieler-IDs aus Presence-Liste (nur informativ – Lobby-Wahrheit ist DB)
    readPresence(ch);
    refreshOnline(true);
  }
  function readPresence(ch) {
    try {
      const c = ch || channel;
      const keys = Object.keys((c && c.presenceState && c.presenceState()) || {});
      const ts = now();
      keys.forEach(k => { presenceLast[k] = ts; });
      if (keys.includes(myId)) presenceHealthyAt = ts;
    } catch (_) {}
  }
  // Presence gilt nur als aussagekräftig, wenn unsere eigene Presence gerade
  // bestätigt ist. Ohne Realtime (z.B. Schulnetz) gelten alle als online.
  function presenceOk() { return isSubscribed && now() - presenceHealthyAt < 12000; }
  function lastAlive(id, p) { return Math.max(presenceLast[id] || 0, (p && p._firstSeen) || 0); }
  function refreshOnline(force) {
    const ok = presenceOk(), ts = now();
    let changed = !!force;
    Object.entries(players).forEach(([id, p]) => {
      if (!p) return;
      const on = id === myId || !ok || (ts - lastAlive(id, p)) < PRESENCE_GRACE_MS;
      if (p.online !== on) { p.online = on; changed = true; }
    });
    if (changed) _onPlayers(_playerList());
  }

  // ── Position-Broadcast (eingehend) ──────────────────────────────────────
  function onPosBroadcast(p) {
    if (!p || !p.id || p.id === myId) return;
    // Spieler MUSS bereits über die DB-Lobby angelegt sein. Wenn nicht, ist
    // entweder ein Reconnect-Glitch passiert oder der Spieler ist gerade
    // gekickt worden — wir legen ihn NICHT mehr neu an, damit nach Kick keine
    // Geister-Ghosts hereinkommen und kein Spieler mit Namen "?" / undefined
    // in der UI auftaucht.
    const pl = players[p.id];
    if (!pl) return;
    // Falls Name/Color durch Broadcast frisch sind und in DB noch nicht, aktualisieren
    if (typeof p.name === 'string' && p.name.trim() && (!pl.name || pl.name === 'Player')) {
      pl.name = p.name.trim();
    }
    if (typeof p.colorIdx === 'number' && pl.colorIdx == null) pl.colorIdx = p.colorIdx;
    pl.x = p.x; pl.z = p.z; pl.yaw = p.yaw;
    pl.speed = p.speed; pl.lap = p.lap || 1;
    pl.wpIdx = p.wpIdx || 0;
    pl.progress = p.progress || 0;
    if (typeof p.finished === 'boolean') pl.finished = p.finished;
    ensureGhostBuffer(pl);
    pushGhostSample(pl, p.x, p.z, p.yaw, normalizeRemoteTime(pl, p.t), p.speed || 0);
    _onPosition(_remoteSnapshot());
  }

  function ensureGhostBuffer(pl) {
    if (!pl._buf) pl._buf = [];   // {t, x, z, yaw}
  }
  function normalizeRemoteTime(pl, senderTime) {
    const receivedAt = now();
    const sentAt = Number(senderTime);
    if (!Number.isFinite(sentAt) || sentAt <= 0) return receivedAt;
    const observedOffset = receivedAt - sentAt;
    if (!Number.isFinite(pl._clockOffset)) {
      pl._clockOffset = observedOffset;
    } else if (observedOffset < pl._clockOffset) {
      // Der niedrigste beobachtete Wert enthält am wenigsten Netzlatenz und
      // ist deshalb die beste Schätzung für den Unterschied der Geräteuhren.
      pl._clockOffset = observedOffset;
    } else {
      // Langsame Uhrdrift mitnehmen, einzelne Lag-Spikes aber ignorieren.
      pl._clockOffset += Math.min(0.25, (observedOffset - pl._clockOffset) * 0.002);
    }
    return Math.min(receivedAt, sentAt + pl._clockOffset);
  }
  function pushGhostSample(pl, x, z, yaw, t, speed) {
    const ts = t || now();
    // Out-of-order Samples ignorieren (UDP-ähnliches Verhalten von WS):
    // wenn ein älteres Sample nach einem neueren ankommt, droppen.
    const last = pl._buf.length ? pl._buf[pl._buf.length - 1] : null;
    if (last && ts <= last.t) return;
    pl._buf.push({ t: ts, x, z, yaw, speed: Number(speed) || 0 });
    while (pl._buf.length > GHOST_BUF_MAX) pl._buf.shift();
  }

  // Wird vom Renderer aufgerufen → liefert interpolierte Ghost-Positionen.
  // Die Sample-Zeit läuft monoton; die räumliche Bewegung darf dagegen
  // ausdrücklich vorwärts ODER rückwärts sein.
  function interpolatedRemote(renderTimeMs) {
    const target = (renderTimeMs || now()) - GHOST_BUFFER_MS;
    const out = [];
    Object.entries(players).forEach(([id, p]) => {
      if (id === myId) return;
      if (!p._buf || p._buf.length === 0) {
        if (p.x != null) {
          out.push({ id, name: p.name, colorIdx: p.colorIdx, x: p.x, z: p.z, yaw: p.yaw || 0,
                     finished: !!p.finished, lap: p.lap || 1, progress: p.progress || 0 });
        }
        return;
      }
      const buf = p._buf;

      // Verhindere Rücksprünge: target darf nie kleiner werden als das vorherige.
      // Dadurch wirkt der Renderer wie ein monoton wachsender „Spielkopf" auf der
      // Sample-Timeline. Verspätete oder durcheinander geratene Frames können den
      // Ghost nicht zurückbeamen.
      const safeTarget = Math.max(target, p._lastRenderT || 0);
      p._lastRenderT = safeTarget;

      // Buffer-Cleanup: Samples deutlich vor dem Render-Kopf (>250 ms) wegwerfen.
      // Das hält den Buffer klein und Out-of-order-Späteinkommer landen darunter
      // → sie können nicht mehr ausgewählt werden.
      while (buf.length > 2 && buf[0].t < safeTarget - 250) buf.shift();

      const pose = window.TurboNetSmoothing?.sample(buf, safeTarget, GHOST_PREDICT_MS);
      if (!pose) return;
      const { x, z, yaw } = pose;
      p._lastOut = { x, z, yaw };

      out.push({ id, name: p.name, colorIdx: p.colorIdx, x, z, yaw,
                 finished: !!p.finished, lap: p.lap || 1, progress: p.progress || 0 });
    });
    return out;
  }

  // ── Lobby-Players ↔ players[] ───────────────────────────────────────────
  // Die DB-Spieler-Liste ist AUTORITATIV. Wer nicht (mehr) in lobbyState.players
  // steht, wird lokal sofort entfernt — sonst zeigt jede Client-UI veraltete
  // Spieler-Reihen (z.B. nach Kick, Leave, Lobby-Wechsel).
  //
  // Identity-Felder werden defensiv normalisiert:
  //   - name leer/null → "Player" (verhindert "undefined"-Anzeige)
  //   - colorIdx ungültig → 0
  //
  // ID-basiertes Mapping verhindert Duplikate (zwei Einträge mit demselben
  // Spieler bei Reconnect-Glitches): players[lp.id] ist immer dieselbe Referenz.
  function syncPlayersFromState() {
    if (!lobbyState || !Array.isArray(lobbyState.players)) return;
    const seen = new Set();
    lobbyState.players.forEach(lp => {
      if (!lp || !lp.id) return;
      seen.add(lp.id);
      const cur = players[lp.id] || (players[lp.id] = {});
      const safeName = (typeof lp.name === 'string' && lp.name.trim()) ? lp.name.trim() : 'Player';
      cur.name = safeName;
      cur.avatar = typeof lp.avatar === 'string' ? lp.avatar : '';
      cur.colorIdx = (typeof lp.colorIdx === 'number' && lp.colorIdx >= 0) ? lp.colorIdx : 0;
      cur.ready = !!lp.ready;
      cur.host  = !!lp.host;
      cur.finished = !!lp.finished;
      cur.finishTime = lp.finishTime;
      if (!cur._firstSeen) cur._firstSeen = now();
    });
    if (myId && code && !manuallyLeft && !busy && !seen.has(myId)) {
      const kicked = (lobbyState.kicked || []).some(k => k && k.id === myId);
      if (kicked) { manuallyLeft = true; const cb = _onKicked; teardownLocal(); clearSession(); code = null; cb(); return; }
      // Eigener Eintrag fehlt (verlorener Schreibvorgang/Cleanup) → selbst wieder eintragen
      if (now() - lastSelfHeal > 3000) { lastSelfHeal = now(); dbUpsertSelfInPlayers().catch(() => {}); }
    }
    // Nicht-mehr-in-DB-stehende Spieler SOFORT entfernen.
    // Mich selbst nie aus players[] löschen — meine Presence ist sicher,
    // aber meine ID kann durch Race-Conditions kurz fehlen.
    Object.keys(players).forEach(id => {
      if (id === myId) return;
      if (!seen.has(id)) {
        log('[MP] entferne nicht mehr in Lobby:', id, players[id]?.name);
        delete players[id];
      }
    });
    _onPlayers(_playerList());
  }

  // ── Reset für neue Runde ────────────────────────────────────────────────
  // Räumt ALLE pro-Runde-Felder aus players[] (Ghost-Buffer, Finished-State,
  // letzte Position, Lap, WP-Index, progress). Identity-Felder (name, colorIdx,
  // host, ready) bleiben erhalten. Wird vor jedem Race-Start gerufen, damit
  // alte Snapshots/finished-States NICHT in die neue Runde durchrutschen.
  function resetForNewRound() {
    Object.values(players).forEach(p => {
      // Position/Bewegung
      p.x = null; p.z = null; p.yaw = 0;
      p.speed = 0; p.lap = 1; p.wpIdx = 0; p.progress = 0;
      // Finished-/Race-State
      p.finished = false; p.finishTime = null;
      // Ghost-Interpolations-Buffer (sonst werden alte Samples weiter abgespielt)
      p._buf = [];
      p._lastRenderT = 0;
      p._lastOut = null;
      p._clockOffset = null;
    });
  }

  function _playerList() {
    // Defensiv: Name-Fallback und Color-Sanitizing, damit die UI nie
    // "undefined" anzeigt. ID-basierter Map → keine Duplikate per Konstruktion.
    return Object.entries(players).map(([id, p]) => {
      const safeName = (p && typeof p.name === 'string' && p.name.trim())
        ? p.name.trim() : 'Player';
      const safeColor = (p && typeof p.colorIdx === 'number' && p.colorIdx >= 0)
        ? p.colorIdx : 0;
      return {
        id, name: safeName, avatar: p && p.avatar || '', colorIdx: safeColor,
        ready: !!(p && p.ready), host: !!(p && p.host),
        isMe: id === myId, online: !p || p.online !== false
      };
    });
  }

  function _remoteSnapshot() {
    return Object.entries(players)
      .filter(([id]) => id !== myId && players[id].x != null)
      .map(([id, p]) => ({
        id, name: p.name, colorIdx: p.colorIdx,
        x: p.x, z: p.z, yaw: p.yaw || 0,
        lap: p.lap || 1, wpIdx: p.wpIdx || 0, progress: p.progress || 0,
        finished: !!p.finished
      }));
  }

  // ── Lokale Verbindung komplett abbauen (ohne DB-Änderung) ───────────────
  function teardownLocal() {
    stopSync();
    stopPresenceHeartbeat();
    stopLobbyPolling();
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (channel) {
      try { channel.untrack(); } catch (_) {}
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
    isSubscribed = false; reconnectTries = 0; missingPolls = 0;
    presenceLast = {}; presenceHealthyAt = 0;
    players = {}; lobbyState = null;
  }

  // ── Public: Lobby erstellen ─────────────────────────────────────────────
  async function createLobby(name, colorIdx, avatar, cbs) {
    if (!sb) throw new Error('Multiplayer ist gerade nicht verfügbar.');
    if (busy) throw new Error('Einen Moment – die Verbindung wird gerade aufgebaut.');
    busy = true;
    try {
      teardownLocal();
      bindCallbacks(cbs);
      code       = await genCode();
      myId       = window.SpioniroPlayerIdentity?.onlineId(genId()) || genId();
      myName     = name;
      myAvatar   = typeof avatar === 'string' ? avatar : '';
      myColorIdx = clamp(colorIdx | 0, 0, 11);
      amHost     = true;
      manuallyLeft = false;
      joinedAt   = now();

      await withTimeout(dbCreateLobby(), 12000, 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.');
      saveSession();
      startLobbyPolling();
      startPresenceHeartbeat();
      await subscribeChannel();
      _onPlayers(_playerList());
      _onLobbyState(lobbyState);
      return { code, myId, amHost: true };
    } catch (e) {
      teardownLocal(); code = null; myId = null;
      throw friendlyError(e);
    } finally { busy = false; }
  }

  // ── Public: Lobby beitreten ─────────────────────────────────────────────
  // Robust gegen Doppelklick, Neuladen (gleiche ID pro Lobby), verlorene
  // Schreibvorgänge (Ergebnis wird geprüft) und fehlendes Realtime.
  async function joinLobby(c, name, colorIdx, avatar, cbs) {
    if (!sb) throw new Error('Multiplayer ist gerade nicht verfügbar.');
    const nextCode = String(c || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (nextCode.length !== 6) throw new Error('Bitte einen 6-stelligen Lobby-Code eingeben.');
    if (busy) throw new Error('Einen Moment – die Verbindung wird gerade aufgebaut.');
    busy = true;
    try {
      teardownLocal();
      bindCallbacks(cbs);
      code       = nextCode;
      myId       = window.SpioniroPlayerIdentity?.onlineId(idForCode(code)) || idForCode(code);
      myName     = name;
      myAvatar   = typeof avatar === 'string' ? avatar : '';
      myColorIdx = clamp(colorIdx | 0, 0, 11);
      manuallyLeft = false;
      joinedAt   = now();

      await withTimeout(dbFetchLobby(), 10000, 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.');
      // Früher gekickt? Bewusster Neubeitritt bekommt eine frische ID.
      if ((lobbyState.kicked || []).some(k => k && k.id === myId)) myId = genId();
      const existing = (lobbyState.players || []).find(p => p && p.id === myId);
      amHost = !!(existing && existing.host);
      if (!existing) myColorIdx = pickFreeColor(myColorIdx);
      else if (typeof existing.colorIdx === 'number') myColorIdx = existing.colorIdx;
      if (!existing && (lobbyState.players || []).length >= 12) throw new Error('Die Lobby ist voll (max. 12 Fahrer).');

      let ok = false;
      for (let i = 0; i < 3 && !ok; i++) {
        ok = await withTimeout(dbUpsertSelfInPlayers(), 10000, 'Keine Verbindung zum Server. Prüfe dein Internet und versuche es erneut.');
        if (!ok) await sleep(250 + i * 300);
      }
      if (!ok) throw new Error('Beitritt konnte nicht gespeichert werden. Bitte gleich noch einmal versuchen.');
      saveSession();
      startLobbyPolling();
      startPresenceHeartbeat();
      await subscribeChannel();   // wartet max. JOIN_TIMEOUT_MS, DB-Polling trägt ohne Realtime
      syncPlayersFromState();
      _onLobbyState(lobbyState);
      return { code, myId, amHost, started: !!(lobbyState && lobbyState.started) };
    } catch (e) {
      teardownLocal(); code = null; myId = null;
      throw friendlyError(e);
    } finally { busy = false; }
  }

  function pickFreeColor(preferred) {
    const used = new Set((lobbyState?.players || []).map(p => p.colorIdx));
    if (!used.has(preferred)) return preferred;
    for (let i = 0; i < 12; i++) if (!used.has(i)) return i;
    return preferred;
  }

  // ── Eigene Identity (Name / Farbe) live in Lobby aktualisieren ──────────
  async function setIdentity({ name, avatar, colorIdx }) {
    if (typeof name === 'string' && name.trim()) myName = name.trim().slice(0, 16);
    if (typeof avatar === 'string') myAvatar = avatar;
    if (typeof colorIdx === 'number') myColorIdx = clamp(colorIdx | 0, 0, 11);
    await dbUpdateLobbyState(state => {
      const me = (state.players || []).find(p => p.id === myId);
      if (me) { me.name = myName; me.avatar = myAvatar; me.colorIdx = myColorIdx; }
      return state;
    });
    // Sofort Presence-Track aktualisieren
    if (channel && isSubscribed) {
      try { await channel.track({ id: myId, name: myName, avatar: myAvatar, colorIdx: myColorIdx, host: amHost, at: now() }); }
      catch (_) {}
    }
  }

  function bindCallbacks(cbs) {
    cbs = cbs || {};
    _onPlayers    = cbs.onPlayersChange    || (() => {});
    _onStart      = cbs.onRaceStart        || (() => {});
    _onPosition   = cbs.onPositionUpdate   || (() => {});
    _onLobbyState = cbs.onLobbyStateChange || (() => {});
    _onFinish     = cbs.onPlayerFinish     || (() => {});
    _onKicked     = cbs.onKicked           || (() => {});
    _onLobbyGone  = cbs.onLobbyGone        || (() => {});
  }

  // ── Public: Ready-Toggle ────────────────────────────────────────────────
  // Optimistic Update: Wir feuern _onPlayers SOFORT mit dem lokalen Ready-Status,
  // damit die UI nicht hunderte ms auf das DB-Update wartet. Der spätere
  // postgres_changes-Hook bringt dann ggf. Korrekturen (selten — wir sind
  // Source-of-Truth für den eigenen Ready-Status).
  async function setReady(ready) {
    const previousReady = !!players[myId]?.ready;
    if (!players[myId]) players[myId] = { name: myName, avatar: myAvatar, colorIdx: myColorIdx, host: amHost };
    players[myId].ready = !!ready;
    // Sofort feuern, damit lokale UI sofort den neuen Status zeigt.
    _onPlayers(_playerList());
    log('[MP] setReady →', !!ready);
    let saved = false;
    try {
      saved = await dbUpdateLobbyState(state => {
        const me = (state.players || []).find(p => p.id === myId);
        if (me) me.ready = !!ready;
        return state;
      });
    } catch (e) { warn('setReady DB-Fehler', e); }
    if (!saved) {
      players[myId].ready = previousReady;
      _onPlayers(_playerList());
      throw new Error('Bereit-Status konnte nicht gespeichert werden. Bitte erneut versuchen.');
    }
    // Final-Sync nach DB-Schreib-Ack (postgres_changes liefert es auch, das hier
    // ist Belt+Braces — falls der Channel kurz wackelt sieht die UI trotzdem alles).
    _onPlayers(_playerList());
    return true;
  }

  async function setDifficulty(d) {
    if (!amHost) return;
    await dbUpdateLobbyState(state => { state.difficulty = clamp(d|0, 0, 3); return state; });
  }
  async function setLength(l) {
    if (!amHost) return;
    await dbUpdateLobbyState(state => { state.trackLength = clamp(l|0, 0, 3); return state; });
  }

  // ── Public: Race starten (Host) ─────────────────────────────────────────
  // Setzt einen synchronen Startzeitpunkt (now + LEAD_MS). Alle Clients lesen
  // diesen Wert aus der DB / Broadcast und starten ihre Countdowns synchron.
  //
  // Race-State wird KOMPLETT in der DB persistiert:
  //   - raceId      → frische ID pro Runde, verhindert "altes Race wieder aufnehmen"
  //   - seed        → für Track-Geometrie + Obstacles (deterministisch)
  //   - difficulty  → Streckenparameter (alle Clients identisch)
  //   - trackLength → Streckenlänge (alle Clients identisch)
  //   - trackType   → Track-Typ (alle Clients identisch)
  //   - startsAt    → synchroner Start-Timestamp (Wall-Clock)
  const START_LEAD_MS = 4500;
  async function startRace(seedOverride) {
    if (!amHost) throw new Error('Nur der Host kann das Rennen starten.');
    let seed = (typeof seedOverride === 'number')
      ? seedOverride
      : Math.floor(Math.random() * 0x7fffffff);
    seed = seed >>> 0;
    const startsAt = now() + START_LEAD_MS;
    const raceId   = genId();
    // Aktuelle Host-Settings für Track-Generierung mitschreiben.
    const cfg = (typeof globalThis !== 'undefined' && globalThis.TurboConfig?.track) || {};
    const difficulty  = (lobbyState && typeof lobbyState.difficulty === 'number')
      ? lobbyState.difficulty
      : (typeof cfg.difficulty === 'number' ? cfg.difficulty : 1);
    const trackLength = (lobbyState && typeof lobbyState.trackLength === 'number')
      ? lobbyState.trackLength
      : (typeof cfg.trackLength === 'number' ? cfg.trackLength : 1);
    const trackType   = (lobbyState && typeof lobbyState.trackType === 'string')
      ? lobbyState.trackType
      : (typeof cfg.trackType === 'string' ? cfg.trackType : 'classic');
    // Hindernis-Anzahl ebenfalls deterministisch über die Lobby teilen
    // (wenn Host sie verstellt, sehen alle dieselbe Anzahl).
    const obstacleCount = (lobbyState && Number.isFinite(lobbyState.obstacleCount))
      ? lobbyState.obstacleCount
      : (Number.isFinite(cfg.obstacleCount) ? cfg.obstacleCount : 5);
    const trackVersion = Number(globalThis.TrackGen?.TRACK_VERSION) || 0;
    let trackSignature = null;
    try {
      const topology = globalThis.TrackGen?.buildTopology?.({
        seed, difficulty, length: trackLength, type: trackType,
      });
      trackSignature = globalThis.TrackGen?.signature?.(topology) || null;
    } catch (e) {
      warn('track signature', e);
    }
    let waitingFor = [];
    const saved = await dbUpdateLobbyState(state => {
      waitingFor = (state.players || []).filter(p => !p.host && !p.ready).map(p => p.name || 'Spieler');
      if (waitingFor.length) return null;
      state.seed = seed;
      state.raceId = raceId;
      state.difficulty   = difficulty;
      state.trackLength  = trackLength;
      state.trackType    = trackType;
      state.obstacleCount = obstacleCount;
      state.trackVersion = trackVersion;
      state.trackSignature = trackSignature;
      state.started = true;
      state.startedAt = now();
      state.startsAt = startsAt;       // synchroner Start-Timestamp
      (state.players || []).forEach(p => { p.finished = false; p.finishTime = null; });
      return state;
    });
    if (waitingFor.length) throw new Error(`Noch nicht bereit: ${waitingFor.join(', ')}`);
    if (!saved) throw new Error('Lobby konnte nicht gestartet werden. Bitte erneut versuchen.');
    // Host: eigene per-Runde-Felder zurücksetzen (Broadcast-self=false → wir
    // bekommen den go-Event nicht und müssten sonst manuell resetten).
    resetForNewRound();
    // hostNow = Host-Wall-Clock beim Senden. Empfänger nutzt das, um den
    // eigenen Uhren-Offset zu berechnen und so synchron mit dem Host zu starten —
    // auch wenn die Geräteuhren um ein paar Sekunden auseinanderlaufen.
    _send('go', {
      seed, startsAt, raceId, difficulty, trackLength, trackType, obstacleCount,
      trackVersion, trackSignature, hostNow: now(),
    });
    return {
      seed, startsAt, raceId, difficulty, trackLength, trackType,
      obstacleCount, trackVersion, trackSignature,
    };
  }

  // ── Public: Liste aller Player-IDs in der Lobby ─────────────────────────
  function getKickList() {
    return (lobbyState && Array.isArray(lobbyState.kicked))
      ? lobbyState.kicked.map(k => k.id) : [];
  }

  // ── Public: Spieler kicken (Host) ───────────────────────────────────────
  async function kickPlayer(playerId) {
    if (!amHost || !playerId || playerId === myId) return false;
    // 1) DB: aus state.players entfernen
    await dbUpdateLobbyState(state => {
      state.players = (state.players || []).filter(p => p.id !== playerId);
      state.kicked = state.kicked || [];
      // Kick-Liste persistieren (für 60 s), damit der gekickte Client weiß, dass er rausgeflogen ist
      state.kicked.push({ id: playerId, at: now() });
      // Kick-Liste auf max. 20 begrenzen
      while (state.kicked.length > 20) state.kicked.shift();
      return state;
    });
    // 2) Eigene Position aus race_positions löschen
    try {
      if (sb && code) await sb.from('race_positions').delete().eq('lobby_code', code).eq('player_id', playerId);
    } catch (_) {}
    // 3) Broadcast → Client zeigt Meldung
    _send('kicked', { id: playerId });
    // 4) Local-State aufräumen
    delete players[playerId];
    _onPlayers(_playerList());
    return true;
  }

  // ── Public: Lobby resetten (Host, nach Race oder beim Verlassen) ────────
  // Räumt ALLE Race-spezifischen Felder aus dem DB-State, damit kein Client
  // versehentlich in die alte Runde zurückgeworfen wird. raceId, seed,
  // startsAt → null. So weiß jeder spätestens beim nächsten Lobby-Update:
  // "Diese Runde ist offiziell vorbei."
  async function resetLobby() {
    if (!amHost) return;
    await dbUpdateLobbyState(state => {
      state.started   = false;
      state.startedAt = null;
      state.startsAt  = null;
      state.raceId    = null;
      state.seed      = null;
      state.trackSignature = null;
      (state.players || []).forEach(p => { p.finished = false; p.finishTime = null; p.ready = !!p.host; });
      return state;
    });
    // Alle Race-Positionen dieser Lobby löschen (nicht nur die eigenen),
    // damit Reconnect-Snapshots aus dem alten Race keine neue Runde verseuchen.
    try {
      if (sb && code) await sb.from('race_positions').delete().eq('lobby_code', code);
    } catch (_) {}
  }

  // ── Public: Position-Sync starten/stoppen ───────────────────────────────
  function startSync(car) {
    localCar = car;
    stopSync();
    lastSentPos = null;
    posTicker = setInterval(() => {
      if (!localCar || !channel) return;
      const s = localCar.state;
      const ts = now();
      if (!shouldSendPosition(s, ts)) return;
      const sent = {
        id: myId, t: now(),
        x: +s.x.toFixed(2), z: +s.z.toFixed(2),
        yaw: +s.yaw.toFixed(3),
        speed: +(s.speed || 0).toFixed(1),
        lap: s.lap || 1,
        wpIdx: s.wpIdx || 0,                // Waypoint-Index für Ranking
        progress: +(s.distanceTravelled || 0).toFixed(1),
        finished: !!s.hasFinished,
        name: myName, colorIdx: myColorIdx
      };
      lastSentPos = { x: s.x, z: s.z, yaw: s.yaw || 0, speed: s.speed || 0, at: ts };
      _send('pos', sent);
    }, 1000 / POS_HZ);

    // DB-Snapshot (für Reconnect/Latecomer) — niedrigere Frequenz!
    snapTicker = setInterval(async () => {
      if (!localCar || !sb) return;
      const s = localCar.state;
      try {
        await sb.from('race_positions').upsert({
          lobby_code: code, player_id: myId,
          x: s.x, z: s.z, yaw: s.yaw,
          speed: s.speed || 0, lap: s.lap || 1,
          finished: !!s.hasFinished,
          finish_time: s.finishTime || null,
          last_seen: new Date().toISOString()
        }, { onConflict: 'lobby_code,player_id' });
      } catch (e) { /* silent: realtime ist primär */ }
    }, 1000 / SNAPSHOT_HZ);
  }

  function shouldSendPosition(s, ts) {
    if (!lastSentPos) return true;
    if ((ts - lastSentPos.at) >= POS_FORCE_MS) return true;
    const dx = (s.x || 0) - lastSentPos.x;
    const dz = (s.z || 0) - lastSentPos.z;
    let dyaw = (s.yaw || 0) - (lastSentPos.yaw || 0);
    while (dyaw > Math.PI) dyaw -= 2 * Math.PI;
    while (dyaw < -Math.PI) dyaw += 2 * Math.PI;
    return (dx * dx + dz * dz) >= POS_MOVE_EPS2 ||
           Math.abs(dyaw) >= POS_YAW_EPS ||
           Math.abs((s.speed || 0) - (lastSentPos.speed || 0)) >= 2;
  }

  function stopSync() {
    if (posTicker)  { clearInterval(posTicker);  posTicker  = null; }
    if (snapTicker) { clearInterval(snapTicker); snapTicker = null; }
    lastSentPos = null;
  }

  // ── Heartbeat (Presence-refresh, hält Verbindung warm) ──────────────────
  let cleanupTicker = null;
  const LOST_TIMEOUT_MS = PRESENCE_GRACE_MS;
  function startPresenceHeartbeat() {
    stopPresenceHeartbeat();
    presenceHb = setInterval(() => {
      if (channel && isSubscribed) {
        try { channel.track({ id: myId, name: myName, avatar: myAvatar, colorIdx: myColorIdx, host: amHost, at: now() }); }
        catch (e) { /* swallow */ }
      }
    }, PRESENCE_HB_MS);
    // Online-Status + Geister-Cleanup (Host) alle 4 s. Nur wenn unsere eigene
    // Presence bestätigt ist – sonst würden bei gestörtem Realtime alle fliegen.
    cleanupTicker = setInterval(() => {
      readPresence();
      refreshOnline();
      if (!amHost || !presenceOk() || !lobbyState || !Array.isArray(lobbyState.players)) return;
      const ts = now();
      const toRemove = Object.entries(players)
        .filter(([id, p]) => id !== myId && (ts - lastAlive(id, p)) > LOST_TIMEOUT_MS)
        .map(([id]) => id);
      if (toRemove.length > 0) {
        log('Cleanup: entferne verlassene Spieler', toRemove);
        dbUpdateLobbyState(state => {
          state.players = (state.players || []).filter(p => !toRemove.includes(p.id));
          return state;
        });
        toRemove.forEach(id => delete players[id]);
        _onPlayers(_playerList());
      }
    }, 4000);
  }
  function stopPresenceHeartbeat() {
    if (presenceHb) { clearInterval(presenceHb); presenceHb = null; }
    if (cleanupTicker) { clearInterval(cleanupTicker); cleanupTicker = null; }
  }

  // ── Finish-Event senden ─────────────────────────────────────────────────
  async function sendFinish(timeMs) {
    const t = timeMs || 0;
    _send('finish', { id: myId, time: t });
    // Außerdem in DB-Lobby persistieren (für Ergebnis-Sync)
    await dbUpdateLobbyState(state => {
      const me = (state.players || []).find(p => p.id === myId);
      if (me) { me.finished = true; me.finishTime = t; }
      return state;
    });
  }

  // ── Verlassen ───────────────────────────────────────────────────────────
  // Wichtig: Wenn der Host während eines laufenden Races geht, muss er den
  // Race-State (started/startsAt/seed/raceId) zurücksetzen, sonst hängen
  // andere Clients an einer Lobby, deren `started=true` State ewig lebt.
  // Wir kombinieren das mit dem Host-Wechsel in dbRemoveSelfFromPlayers.
  async function leave() {
    manuallyLeft = true;
    clearSession();
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    stopSync();
    stopPresenceHeartbeat();
    stopLobbyPolling();
    try {
      // DB-Position löschen (best effort)
      if (sb && code && myId) {
        await sb.from('race_positions')
          .delete().eq('lobby_code', code).eq('player_id', myId);
      }
    } catch (_) {}
    try {
      // Self entfernen UND ggf. Race-State aufräumen (Host war im Race).
      await dbUpdateLobbyState(state => {
        state.players = (state.players || []).filter(p => p.id !== myId);
        // Host-Wechsel falls Host geht und noch jemand übrig
        if (amHost && state.players.length > 0 && !state.players.some(p => p.host)) {
          state.players[0].host = true;
        }
        // Wenn nach unserem Weggang keine Spieler mehr in einer "started"-Runde
        // stehen, oder wir der Host eines laufenden Races sind: Race-Flags
        // zurücksetzen, damit verbliebene Clients nicht in eine Zombie-Runde fallen.
        if (amHost && state.started) {
          state.started = false;
          state.startedAt = null;
          state.startsAt = null;
          state.raceId = null;
          state.seed = null;
          state.trackSignature = null;
        }
        return state;
      });
    } catch (_) {}
    try {
      // Falls Lobby leer → löschen (best effort)
      if (sb && code) {
        const { data } = await sb.from('race_lobbies')
          .select('state').eq('code', code).maybeSingle();
        if (data && data.state && Array.isArray(data.state.players) && data.state.players.length === 0) {
          await sb.from('race_lobbies').delete().eq('code', code);
        }
      }
    } catch (_) {}
    if (channel) {
      try { await channel.untrack(); } catch (_) {}
      try { sb.removeChannel(channel); } catch (_) {}
      channel = null;
    }
    isSubscribed = false;
    players = {};
    code = null; myId = null; lobbyState = null;
  }

  function _send(event, payload) {
    if (!channel) return;
    try {
      const res = channel.send({ type: 'broadcast', event, payload });
      if (res && typeof res.then === 'function') {
        res.catch(e => warn('send', event, e));
      }
    }
    catch (e) { warn('send', event, e); }
  }

  // ── Reconnect bei Tab-Re-Focus (Browser pausiert sonst Connections) ─────
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (!isSubscribed && code && !manuallyLeft) {
        log('Tab wieder aktiv → Reconnect-Versuch');
        scheduleReconnect();
      }
    });
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => {
      if (!isSubscribed && code && !manuallyLeft) { reconnectTries = 0; scheduleReconnect(); }
    });
    window.addEventListener('beforeunload', () => {
      // Best-effort cleanup ohne await
      if (channel) { try { sb.removeChannel(channel); } catch (_) {} }
    });
  }

  // ── Public API ──────────────────────────────────────────────────────────
  return {
    init,
    createLobby, joinLobby,
    setReady, setDifficulty, setLength, setIdentity,
    kickPlayer, getKickList,
    startRace, resetLobby, resetForNewRound, startSync, stopSync,
    sendFinish, leave,
    getMyColorIdx: () => myColorIdx,
    getSavedSession: loadSession,
    isBusy: () => busy,
    getMyId: () => myId,
    getCode: () => code,
    isHost: () => amHost,
    getLobbyState: () => lobbyState,
    remotePositions: () => _remoteSnapshot(),
    interpolatedRemote,
    playerList: _playerList,
    genCode
  };
})();
