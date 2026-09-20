/**
 * net.js – Supabase-Layer für Poker (RPC + Realtime).
 *
 * API
 *   PokerNet.init()                  – legt Supabase-Client an
 *   PokerNet.createRoom({type,public,playerId,playerName,buyinCents})
 *   PokerNet.joinRoom({code,playerId,playerName,buyinCents})
 *   PokerNet.leaveRoom(roomId, playerId)
 *   PokerNet.pushState(roomId, playerId, expectedVersion, newState) → newVersion
 *   PokerNet.playerAction(roomId, playerId, action) → newVersion
 *   PokerNet.subscribeRoom(roomId, onChange) → unsubscribe()
 *   PokerNet.fetchRoom(roomId) → row
 *   PokerNet.listPublic(tableType?) → rows
 *
 * onChange-Callback bekommt das komplette neue Room-Row.
 */
window.PokerNet = (function () {
  'use strict';

  let supa = null;
  let channels = new Map();
  const ROOM_POLL_MS = 1000;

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

  async function createRoom({ type, isPublic, playerId, playerName, buyinCents }) {
    const c = init(); if (!c) throw new Error('no supabase');
    const { data, error } = await c.rpc('poker_create_room', {
      p_table_type: type,
      p_is_public: isPublic,
      p_player_id: playerId,
      p_player_name: playerName,
      p_buyin_cents: buyinCents,
    });
    if (error) throw error;
    // returns [{ room_id, room_code }]
    const row = Array.isArray(data) ? data[0] : data;
    return { roomId: row.room_id, code: row.room_code };
  }

  async function joinRoom({ code, playerId, playerName, buyinCents }) {
    const c = init(); if (!c) throw new Error('no supabase');
    const { data, error } = await c.rpc('poker_join_room', {
      p_code: code,
      p_player_id: playerId,
      p_player_name: playerName,
      p_buyin_cents: buyinCents,
    });
    if (error) throw error;
    return { roomId: data };
  }

  async function leaveRoom(roomId, playerId) {
    const c = init(); if (!c) return;
    await c.rpc('poker_leave_room', { p_room_id: roomId, p_player_id: playerId });
  }

  async function pushState(roomId, playerId, expectedVersion, newState) {
    const c = init(); if (!c) throw new Error('no supabase');
    // _deckCache nicht über die DB schicken – nur lokal
    const slim = sanitizeForDB(newState);
    const { data, error } = await c.rpc('poker_set_state', {
      p_room_id: roomId,
      p_player_id: playerId,
      p_expected_version: expectedVersion,
      p_new_state: slim,
    });
    if (error) throw error;
    return data;
  }

  function sanitizeForDB(state) {
    const s = JSON.parse(JSON.stringify(state));
    delete s._deckCache;
    return s;
  }

  async function playerAction(roomId, playerId, action) {
    const c = init(); if (!c) throw new Error('no supabase');
    const { data, error } = await c.rpc('poker_player_action', {
      p_room_id: roomId,
      p_player_id: playerId,
      p_action: action,
    });
    if (error) throw error;
    return data;
  }

  async function fetchRoom(roomId) {
    const c = init(); if (!c) return null;
    const { data, error } = await c.from('poker_rooms').select('*').eq('id', roomId).maybeSingle();
    if (error) { console.warn('[PokerNet.fetchRoom]', error.message); return null; }
    return data;
  }

  async function listPublic(tableType) {
    const c = init(); if (!c) return [];
    // Fire-and-forget cleanup vorher, damit User keine toten Räume sieht.
    // Wenn das fehlschlägt: egal, listPublic läuft trotzdem.
    try { c.rpc('poker_cleanup_abandoned'); } catch (_) {}
    const { data, error } = await c.rpc('poker_list_public', { p_table_type: tableType || null });
    if (error) { console.warn('[PokerNet.listPublic]', error.message); return []; }
    return data || [];
  }

  function subscribeRoom(roomId, onChange) {
    const c = init(); if (!c) return () => {};
    const key = 'room:' + roomId;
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
          { event: '*', schema: 'public', table: 'poker_rooms', filter: 'id=eq.' + roomId },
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
    init, createRoom, joinRoom, leaveRoom,
    pushState, playerAction, fetchRoom, listPublic, subscribeRoom,
  };
})();
