/**
 * online.js – globaler Online-Counter über Supabase Realtime Presence.
 *
 * Idee:
 *   • Jeder Browser, der eine Casino-Seite öffnet, joined einen gemeinsamen
 *     Realtime-Channel ("casino-online") und „trackt" sich kurz per Presence.
 *   • Wir zählen die Presence-Einträge → das ist die aktuelle Live-Zahl
 *     der Besucher.
 *   • Bei Disconnect (Tab schließen, Page wechseln) verschwindet die Presence
 *     automatisch nach ein paar Sekunden – kein extra Cleanup nötig.
 *
 * API:
 *   CasinoOnline.start(onUpdate)  – startet Tracking; onUpdate(count) wird
 *                                    immer aufgerufen, sobald die Zahl
 *                                    aktualisiert wird.
 *
 * Fallback:
 *   Wenn Supabase nicht erreichbar / nicht konfiguriert ist, gibt der
 *   Callback einmalig 1 zurück (zumindest „ich selbst").
 */
window.CasinoOnline = (function () {
  'use strict';

  let started = false;
  let client  = null;
  let channel = null;
  let onUpdate = () => {};
  let lastCount = 0;

  function emit(n) {
    if (n === lastCount) return;
    lastCount = n;
    try { onUpdate(n); } catch (_) {}
  }

  function getSupabase() {
    try {
      if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
      const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
      const key = (window.ENV && window.ENV.SUPABASE_ANON_KEY) || window.SUPABASE_ANON_KEY;
      if (!url || !key) return null;
      return window.supabase.createClient(url, key, {
        realtime: { params: { eventsPerSecond: 5 } },
      });
    } catch (_) { return null; }
  }

  function start(cb) {
    if (typeof cb === 'function') onUpdate = cb;
    if (started) { emit(lastCount); return; }
    started = true;

    client = getSupabase();
    if (!client) {
      // Kein Supabase verfügbar – wenigstens „ich selbst".
      emit(1);
      return;
    }

    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    channel = client.channel('casino-online', {
      config: { presence: { key: id } },
    });

    channel.on('presence', { event: 'sync' }, () => {
      const stateMap = channel.presenceState();
      // Anzahl der unique Presence-Keys = Anzahl der Online-Sessions
      const count = Object.keys(stateMap || {}).length;
      emit(Math.max(count, 1));
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try {
          await channel.track({ id, at: Date.now() });
        } catch (_) {}
      }
    });

    // Bei Tab-Wechsel/Close best-effort untrack.
    window.addEventListener('beforeunload', () => {
      try { channel && channel.untrack && channel.untrack(); } catch (_) {}
      try { client && channel && client.removeChannel(channel); } catch (_) {}
    });
  }

  return { start };
})();
