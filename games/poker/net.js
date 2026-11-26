/**
 * net.js – Poker online über Supabase Realtime (Broadcast + Presence), ohne eigene DB-Tabelle.
 *
 *  • Der Ersteller ist Host und führt das Spiel (engine.js). Er verteilt den öffentlichen Stand per Broadcast.
 *  • Eigene Karten sind verschlüsselt: Jeder Gast schickt beim Beitritt einen öffentlichen ECDH-Schlüssel (P-256),
 *    der Host leitet daraus je Spieler einen AES-GCM-Schlüssel ab. Mitlesende im Kanal sehen so keine fremden Karten.
 *    (Der Host selbst kennt das Deck – er ist der Geber.)
 *
 *   const ch = await PokerNet.open(code, myId, { onState, onMsg, onPresence })
 *   ch.send('state' | 'msg', payload) · ch.present(id) · ch.close()
 *   PokerNet.keys() → { pub (JWK), derive(peerJwk) → AES-Schlüssel }
 *   PokerNet.seal(key, obj) / PokerNet.open…  → siehe seal/unseal
 */
window.PokerNet = (function () {
  'use strict';
  let sb = null;
  function client() {
    if (sb) return sb;
    const E = window.ENV || {}, url = E.SUPABASE_URL || window.SUPABASE_URL, key = E.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!window.supabase || !window.supabase.createClient || !url || !key) throw new Error('Online-Modus ist hier nicht verfügbar.');
    sb = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sp-poker-auth' }, realtime: { params: { eventsPerSecond: 20 } } });
    return sb;
  }
  function available() { try { client(); return !!(window.crypto && crypto.subtle); } catch (_) { return false; } }

  function open(code, myId, h) {
    return new Promise((resolve, reject) => {
      let c;
      try { c = client(); } catch (e) { reject(e); return; }
      let done = false, present = {};
      const chan = c.channel('poker:' + code, { config: { broadcast: { self: false, ack: false }, presence: { key: myId } } });
      const api = {
        code,
        send(event, payload) { try { chan.send({ type: 'broadcast', event, payload }); } catch (_) {} },
        present(id) { return id === myId || !!present[id]; },
        others() { return Object.keys(present).filter(k => k !== myId); },
        closed: false,
        async close() {
          if (api.closed) return; api.closed = true;
          try { await chan.untrack(); } catch (_) {}
          try { await c.removeChannel(chan); } catch (_) {}
        },
      };
      chan.on('broadcast', { event: 'state' }, m => { if (!api.closed) h.onState && h.onState(m.payload); });
      chan.on('broadcast', { event: 'msg' }, m => { if (!api.closed) h.onMsg && h.onMsg(m.payload); });
      chan.on('presence', { event: 'sync' }, () => {
        if (api.closed) return;
        present = {}; Object.keys(chan.presenceState() || {}).forEach(k => { present[k] = 1; });
        h.onPresence && h.onPresence();
      });
      chan.subscribe(status => {
        // Presence bei JEDER (Wieder-)Anmeldung melden: nach einem automatischen Rejoin ist die alte Meldung beim Server weg
        // und der Spieler stünde sonst dauerhaft als „offline“ da.
        if (status === 'SUBSCRIBED') { chan.track({ at: Date.now() }).catch(() => {}); if (!done) { done = true; resolve(api); } }
        else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !done) { done = true; reject(new Error('Verbindung zum Tisch fehlgeschlagen.')); }
      });
      setTimeout(() => { if (!done) { done = true; reject(new Error('Verbindung zum Tisch fehlgeschlagen (Zeitüberschreitung).')); } }, 10000);
    });
  }

  /* ───── Verschlüsselung der eigenen Karten ───── */
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
  async function keys() {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey);
    return {
      pub: { kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y },
      async derive(peer) {
        const pk = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: String(peer.x), y: String(peer.y), ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
        return crypto.subtle.deriveKey({ name: 'ECDH', public: pk }, kp.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      },
    };
  }
  async function seal(key, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    return { iv: b64(iv), d: b64(data) };
  }
  async function unseal(key, box) {
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.d));
    return JSON.parse(new TextDecoder().decode(data));
  }

  return { open, available, keys, seal, unseal };
})();
