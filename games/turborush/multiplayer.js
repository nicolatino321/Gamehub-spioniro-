/**
 * multiplayer.js v4 – Supabase Realtime lobby + position sync
 */
window.MultiplayerManager = (function () {
  'use strict';

  const TICK_HZ = 20;

  let sb = null, channel = null;
  let code = null, myId = null, myName = null, amHost = false;
  let players = {};
  let ticker  = null, localCar = null;

  let _onPlayers  = () => {};
  let _onStart    = () => {};
  let _onPosition = () => {};

  function genCode() {
    const C = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from({ length: 6 }, () => C[Math.floor(Math.random() * C.length)]).join('');
  }
  function genId() { return Math.random().toString(36).slice(2, 10); }

  function init() {
    try {
      if (window.SUPABASE_URL && window.SUPABASE_ANON_KEY) {
        sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
        return true;
      }
    } catch (e) { console.warn('[MP]', e); }
    return false;
  }

  function _join(lobbyCode, name, colorIdx, isHost, cbs) {
    return new Promise((resolve, reject) => {
      code   = lobbyCode.toUpperCase();
      myName = name;
      amHost = isHost;
      myId   = genId();
      _onPlayers  = cbs.onPlayersChange  || (() => {});
      _onStart    = cbs.onRaceStart      || (() => {});
      _onPosition = cbs.onPositionUpdate || (() => {});

      channel = sb.channel(`turborush-${code}`, { config: { broadcast: { self: false } } });
      channel
        .on('broadcast', { event: 'join'  }, ({ payload }) => _onJoin(payload))
        .on('broadcast', { event: 'leave' }, ({ payload }) => { delete players[payload.id]; _onPlayers(_list()); })
        .on('broadcast', { event: 'ready' }, ({ payload }) => { if (players[payload.id]) players[payload.id].ready = payload.ready; _onPlayers(_list()); })
        .on('broadcast', { event: 'go'    }, ({ payload }) => _onStart(payload.seed))
        .on('broadcast', { event: 'pos'   }, ({ payload }) => { if (payload.id === myId) return; if (players[payload.id]) Object.assign(players[payload.id], payload); _onPosition(_remote()); })
        .subscribe(status => {
          if (status !== 'SUBSCRIBED') return;
          const selectedColor = Number.isFinite(colorIdx) ? (colorIdx % 6 + 6) % 6 : 0;
          players[myId] = { name: myName, colorIdx: selectedColor, ready: false, host: amHost };
          _send('join', { id: myId, name: myName, colorIdx: selectedColor, host: amHost });
          resolve({ code, myId, amHost });
        });
      setTimeout(() => reject(new Error('Verbindungstimeout')), 8000);
    });
  }

  function _onJoin(p) {
    if (p.id === myId) return;
    if (!players[p.id]) players[p.id] = { name: p.name, colorIdx: p.colorIdx, ready: false, host: !!p.host };
    _onPlayers(_list());
    const me = players[myId];
    if (me) _send('join', { id: myId, name: myName, colorIdx: me.colorIdx, host: amHost });
  }

  function _send(event, payload) { if (channel) channel.send({ type: 'broadcast', event, payload }); }
  function _list() { return Object.entries(players).map(([id, p]) => ({ id, ...p, isMe: id === myId })); }
  function _remote() { return Object.entries(players).filter(([id]) => id !== myId).map(([id, p]) => ({ id, name: p.name, colorIdx: p.colorIdx, x: p.x, z: p.z, yaw: p.yaw })); }

  function createLobby(name, colorIdx, cbs) { if (!sb) return Promise.reject(new Error('Supabase nicht konfiguriert')); return _join(genCode(), name, colorIdx, true, cbs); }
  function joinLobby(c, name, colorIdx, cbs) { if (!sb) return Promise.reject(new Error('Supabase nicht konfiguriert')); return _join(c, name, colorIdx, false, cbs); }

  function setReady(r) { if (players[myId]) players[myId].ready = r; _send('ready', { id: myId, ready: r }); _onPlayers(_list()); }
  function startRace(seed) { if (amHost) _send('go', { seed }); }

  function startSync(car) {
    localCar = car;
    ticker = setInterval(() => {
      if (!localCar) return;
      _send('pos', { id: myId, x: +localCar.state.x.toFixed(2), z: +localCar.state.z.toFixed(2), yaw: +localCar.state.yaw.toFixed(3) });
    }, 1000 / TICK_HZ);
  }

  function stopSync() { if (ticker) { clearInterval(ticker); ticker = null; } }
  function sendFinish() { _send('done', { id: myId }); }
  function leave() {
    stopSync();
    if (channel) {
      _send('leave', { id: myId });
      sb.removeChannel(channel);
      channel = null;
    }
    players = {};
  }
  function getMyColorIdx() { return players[myId]?.colorIdx || 0; }
  function getCode() { return code; }
  function isHost() { return amHost; }
  function remotePositions() { return _remote(); }
  function playerList() { return _list(); }

  return { init, createLobby, joinLobby, setReady, startRace, startSync, stopSync, sendFinish, leave, getMyColorIdx, getCode, isHost, remotePositions, playerList, genCode };
})();
