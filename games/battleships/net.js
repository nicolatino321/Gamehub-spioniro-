/**
 * net.js – Supabase-Wrapper für Schiffe versenken.
 *
 * Gleiches Modell wie Poker: Host = erster Spieler im Raum, treibt
 * den State, andere senden via setState ihre Aktionen.
 *
 * Da hier nur 2 Spieler sind und beide gleichberechtigt ziehen, lassen
 * wir BEIDE direkt setState callen (mit version-Check). Konflikte sind
 * extrem selten weil immer nur der dranne Spieler etwas schreibt.
 */
window.BattleNet = (function () {
  'use strict';
  let supa = null;
  const channels = new Map();
  const ROOM_POLL_MS = 1000;

  function init() {
    if (supa) return supa;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
    const key = (window.ENV && window.ENV.SUPABASE_ANON_KEY) || window.SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    supa = window.supabase.createClient(url, key, {
      realtime: { params: { eventsPerSecond: 10 } },
    });
    return supa;
  }

  async function createRoom({ isPublic, playerId, playerName }) {
    const c = init(); if (!c) throw new Error('no supabase');
    const { data, error } = await c.rpc('battleships_create_room', {
      p_is_public: isPublic, p_player_id: playerId, p_player_name: playerName,
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    return { roomId: row.room_id, code: row.room_code };
  }

  async function joinRoom({ code, playerId, playerName }) {
    const c = init(); if (!c) throw new Error('no supabase');
    const { data, error } = await c.rpc('battleships_join_room', {
      p_code: code, p_player_id: playerId, p_player_name: playerName,
    });
    if (error) throw error;
    return { roomId: data };
  }

  async function leaveRoom(roomId, playerId) {
    const c = init(); if (!c) return;
    await c.rpc('battleships_leave_room', { p_room_id: roomId, p_player_id: playerId });
  }

  async function pushState(roomId, playerId, expectedVersion, newState) {
    const c = init(); if (!c) throw new Error('no supabase');
    const slim = JSON.parse(JSON.stringify(newState));
    const { data, error } = await c.rpc('battleships_set_state', {
      p_room_id: roomId, p_player_id: playerId,
      p_expected_version: expectedVersion, p_new_state: slim,
    });
    if (error) throw error;
    return data;
  }

  async function fetchRoom(roomId) {
    const c = init(); if (!c) return null;
    const { data, error } = await c.from('battleships_rooms').select('*').eq('id', roomId).maybeSingle();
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

  return { init, createRoom, joinRoom, leaveRoom, pushState, fetchRoom, listPublic, subscribeRoom };
})();
