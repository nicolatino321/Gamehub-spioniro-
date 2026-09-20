/**
 * net.js – Supabase-Wrapper für Schach-Online.
 *
 * Modell (wie Schiffe versenken):
 *   • Ein Raum = eine Zeile in `chess_rooms` mit { code, state(jsonb), version }.
 *   • Host erstellt Raum → bekommt Code. Zweiter Spieler joint per Code.
 *   • Beide Spieler schreiben via RPC `chess_set_state` mit optimistic-locking
 *     (expected_version). Da immer nur der Spieler am Zug schreibt, sind
 *     Konflikte extrem selten.
 *   • Sync läuft über Realtime postgres_changes + 1s-Polling als Fallback.
 *   • Verbindungsstatus: jeder Spieler trägt `lastSeen` (Unix-Sekunden) in
 *     seinen Spieler-State. game.js wertet das für „Gegner offline" aus.
 *
 * Alle RPCs sind serverseitig (siehe supabase/chess_setup.sql) und kapseln das
 * Erzeugen des Codes, Beitritt (Farb-Zuteilung) und State-Updates.
 */
window.ChessNet = (function () {
  'use strict';

  let supa = null;
  const channels = new Map();
  const ROOM_POLL_MS = 1200;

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

  async function createRoom({ playerId, playerName, initialState, isPublic }) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('chess_create_room', {
      p_player_id: playerId, p_player_name: playerName, p_state: initialState,
      p_is_public: isPublic !== false,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { roomId: row.room_id, code: row.room_code };
  }

  async function joinRoom({ code, playerId, playerName }) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const { data, error } = await c.rpc('chess_join_room', {
      p_code: code, p_player_id: playerId, p_player_name: playerName,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { roomId: row.room_id };
  }

  async function leaveRoom(roomId, playerId) {
    const c = init(); if (!c) return;
    try { await c.rpc('chess_leave_room', { p_room_id: roomId, p_player_id: playerId }); } catch (_) {}
  }

  // Optimistic-locking State-Update. Gibt neue version zurück.
  async function pushState(roomId, playerId, expectedVersion, newState) {
    const c = init(); if (!c) throw new Error('Online nicht verfügbar');
    const slim = JSON.parse(JSON.stringify(newState));
    const { data, error } = await c.rpc('chess_set_state', {
      p_room_id: roomId, p_player_id: playerId,
      p_expected_version: expectedVersion, p_new_state: slim,
    });
    if (error) throw error;
    return data;
  }

  // Heartbeat: aktualisiert lastSeen des Spielers ohne den Game-State zu ändern.
  async function heartbeat(roomId, playerId) {
    const c = init(); if (!c) return;
    try { await c.rpc('chess_heartbeat', { p_room_id: roomId, p_player_id: playerId }); } catch (_) {}
  }

  async function fetchRoom(roomId) {
    const c = init(); if (!c) return null;
    const { data, error } = await c.from('chess_rooms').select('*').eq('id', roomId).maybeSingle();
    if (error) { console.warn('[ChessNet.fetchRoom]', error.message); return null; }
    return data;
  }

  async function listPublic() {
    const c = init(); if (!c) return [];
    try { c.rpc('chess_cleanup_abandoned'); } catch (_) {}
    const { data, error } = await c.rpc('chess_list_public');
    if (error) { console.warn('[ChessNet.listPublic]', error.message); return []; }
    return data || [];
  }

  function subscribeRoom(roomId, onChange) {
    const c = init(); if (!c) return () => {};
    const key = 'chess:' + roomId;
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
        { event: '*', schema: 'public', table: 'chess_rooms', filter: 'id=eq.' + roomId },
        payload => {
          if (payload.eventType === 'DELETE') { emit(null); return; }
          emit(payload.new);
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
    init, available, createRoom, joinRoom, leaveRoom,
    pushState, heartbeat, fetchRoom, listPublic, subscribeRoom,
  };
})();
