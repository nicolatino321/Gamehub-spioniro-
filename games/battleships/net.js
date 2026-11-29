/**
 * net.js – Supabase-Wrapper für Schiffe versenken (v2, sicheres Modell).
 *
 * Modell (siehe PROJEKT_DOKUMENTATION.md und supabase/schema/20_battleships.sql):
 *   • Ein Raum = eine Zeile in `battleships_rooms`.
 *   • `state` (öffentlich lesbar): { phase, players:[{id,name,ready,shots,sunk,lastSeen}],
 *       turnIdx, winner, lastShot, reveal? }
 *   • `secret` (NICHT lesbar für anon): { "<playerId>": [ships...] } – die Schiffe
 *       beider Spieler. Trefferauswertung passiert serverseitig in `battleships_fire`,
 *       deshalb kann kein Client die gegnerischen Schiffe sehen (bis Spielende:
 *       dann legt der Server beide Flotten in `state.reveal` offen).
 *
 * Wichtige Folge: `fetchRoom` darf NICHT `select('*')` nutzen (würde die gesperrte
 * Spalte `secret` anfragen → Fehler). Wir selektieren nur die öffentlichen Spalten.
 */
window.BattleNet = (function () {
  'use strict';
  let supa = null;
  const channels = new Map();
  const ROOM_POLL_MS = 1000;
  // Öffentliche Spalten (secret ist serverseitig gesperrt):
  const PUBLIC_COLS = 'id,code,is_public,state,version,created_at,updated_at';

  function init() {
    if (supa) return supa;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
    const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    supa = window.supabase.createClient(url, key, {
      realtime: { params: { eventsPerSecond: 10 } },
    });
    return supa;
  }

  function available() { return !!init(); }

  async function createRoom({ isPublic, playerId, playerName }) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('battleships_create_room', {
      p_is_public: isPublic !== false, p_player_id: playerId, p_player_name: playerName,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { roomId: row.room_id, code: row.room_code };
  }

  async function joinRoom({ code, playerId, playerName }) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('battleships_join_room', {
      p_code: code, p_player_id: playerId, p_player_name: playerName,
    });
    if (error) throw error;
    return { roomId: data };
  }

  async function leaveRoom(roomId, playerId) {
    const c = init(); if (!c) return;
    try { await c.rpc('battleships_leave_room', { p_room_id: roomId, p_player_id: playerId }); } catch (_) {}
  }

  // Namen in der Lobby ändern (eigener Eintrag). Gibt neue version zurück.
  async function rename(roomId, playerId, name) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('battleships_rename', {
      p_room_id: roomId, p_player_id: playerId, p_name: name,
    });
    if (error) throw error;
    return data;
  }

  // Eigene Flotte (geheim) ablegen + ready setzen. Gibt neue version zurück.
  async function place(roomId, playerId, ships) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const slim = JSON.parse(JSON.stringify(ships));
    const { data, error } = await c.rpc('battleships_place', {
      p_room_id: roomId, p_player_id: playerId, p_ships: slim,
    });
    if (error) throw error;
    return data;
  }

  // Schuss abgeben – serverseitige Auswertung. Gibt {hit,sunk,allSunk,version}.
  async function fire(roomId, playerId, r, c) {
    const cl = init(); if (!cl) throw new Error('Online nicht verfügbar');
    const { data, error } = await cl.rpc('battleships_fire', {
      p_room_id: roomId, p_player_id: playerId, p_r: r, p_c: c,
    });
    if (error) throw error;
    return data;
  }

  // Lobby (Host): Items an/aus. Gibt neue version zurück.
  async function configure(roomId, playerId, items) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('battleships_configure', { p_room_id: roomId, p_player_id: playerId, p_items: !!items });
    if (error) throw error;
    return data;
  }

  // Lobby (Host): beide Spieler wechseln zum Aufstellen (phase 'placing').
  async function start(roomId, playerId) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('battleships_start', { p_room_id: roomId, p_player_id: playerId });
    if (error) throw error;
    return data;
  }

  // Sonar (Items): Server zählt gegen die geheime Gegnerflotte. Gibt {n, version}.
  async function sonar(roomId, playerId, r, c) {
    const cl = init(); if (!cl) throw new Error('Online nicht verfügbar');
    const { data, error } = await cl.rpc('battleships_sonar', { p_room_id: roomId, p_player_id: playerId, p_r: r, p_c: c });
    if (error) throw error;
    return data;
  }

  // Heartbeat: Re-Join aktualisiert nur lastSeen (kein Spielzustand verändert).
  async function heartbeat(roomId, playerId, playerName) {
    const c = init(); if (!c) return;
    try {
      const { data } = await c.from('battleships_rooms').select('code').eq('id', roomId).maybeSingle();
      if (data && data.code) {
        await c.rpc('battleships_join_room', { p_code: data.code, p_player_id: playerId, p_player_name: playerName || 'Spieler' });
      }
    } catch (_) {}
  }

  async function fetchRoom(roomId) {
    const c = init(); if (!c) return null;
    const { data, error } = await c.from('battleships_rooms').select(PUBLIC_COLS).eq('id', roomId).maybeSingle();
    if (error) { console.warn('[BattleNet.fetchRoom]', error.message); return null; }
    return data;
  }

  async function listPublic() {
    const c = init(); if (!c) return [];
    try { c.rpc('battleships_cleanup_abandoned'); } catch (_) {}
    const { data, error } = await c.rpc('battleships_list_public');
    if (error) { console.warn('[BattleNet.listPublic]', error.message); return []; }
    return data || [];
  }

  function subscribeRoom(roomId, onChange) {
    const c = init(); if (!c) return () => {};
    const key = 'bs:' + roomId;
    if (channels.has(key)) {
      try { c.removeChannel(channels.get(key)); } catch (_) {}
      channels.delete(key);
    }
    let lastSig = '';
    let closed = false;
    const emit = row => {
      const sig = row ? `${row.version || 0}:${row.updated_at || ''}` : 'deleted';
      if (sig === lastSig) return;
      lastSig = sig;
      onChange(row);
    };
    const poll = setInterval(async () => {
      if (closed) return;
      try { emit(await fetchRoom(roomId)); } catch (_) {}
    }, ROOM_POLL_MS);
    const ch = c.channel(key)
      .on('postgres_changes',
          { event: '*', schema: 'public', table: 'battleships_rooms', filter: 'id=eq.' + roomId },
          payload => {
            // payload.new enthält evtl. secret nicht – aber wir laden eh frisch,
            // um konsistent nur öffentliche Spalten zu sehen.
            if (payload.eventType === 'DELETE') { emit(null); return; }
            fetchRoom(roomId).then(emit).catch(() => {});
          })
      .subscribe();
    fetchRoom(roomId).then(emit).catch(() => {});
    channels.set(key, ch);
    return () => {
      closed = true;
      clearInterval(poll);
      try { c.removeChannel(ch); } catch (_) {}
      channels.delete(key);
    };
  }

  return {
    init, available, createRoom, joinRoom, leaveRoom, rename, place, fire, configure, start, sonar,
    heartbeat, fetchRoom, listPublic, subscribeRoom,
  };
})();
