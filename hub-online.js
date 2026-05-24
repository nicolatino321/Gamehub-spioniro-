/**
 * hub-online.js – globaler Online-Counter über Supabase Realtime Presence.
 *
 * Verhalten
 *   • Channel 'spielehub-online' – alle Menüs (Hub, Spioniro, UNO, TurboRush-
 *     Menü, Suika, Casino, Poker) teilen sich denselben Counter.
 *   • sessionStorage-Cache: beim Page-Load zeigt der Pill SOFORT den letzten
 *     bekannten Wert (kein "0 → 5"-Sprung bei jedem Seitenwechsel).
 *   • 5-Sekunden-Entprellung: wenn der Count steigt, warten wir 5s ob er
 *     wieder fällt (= war nur ein Seitenwechsel desselben Spielers). Erst
 *     dann wird der höhere Wert übernommen. Sinkt der Count, übernehmen wir
 *     ihn sofort (jemand ist wirklich weg).
 *
 * API:
 *   HubOnline.start(onUpdate)        – startet Tracking, onUpdate(n) bei Änderung
 *   HubOnline.mount(elementOrId)     – schreibt die Zahl ins Element
 *   HubOnline.mountPill(container)   – baut die fertige Pille rein
 */
window.HubOnline = (function () {
  'use strict';

  const CACHE_KEY = 'hubOnlineLastCount';
  const DEBOUNCE_RISE_MS = 5000;    // 5s warten bei Anstieg

  let started = false;
  let client  = null;
  let channel = null;
  let onUpdate = () => {};
  let lastCount = 0;            // letzter STABIL angezeigter Wert
  let pendingRise = 0;          // raw count der gerade reinkommt
  let riseTimer = 0;
  const mounts = new Set();

  // Cached value sofort verfügbar machen
  try {
    const cached = parseInt(sessionStorage.getItem(CACHE_KEY) || '0', 10);
    if (Number.isFinite(cached) && cached > 0) lastCount = cached;
  } catch (_) {}

  function emit(n) {
    if (n === lastCount && started) return;
    lastCount = n;
    try { sessionStorage.setItem(CACHE_KEY, String(n)); } catch (_) {}
    try { onUpdate(n); } catch (_) {}
    mounts.forEach(el => { try { el.textContent = String(n); } catch (_) {} });
  }

  /**
   * applyCount – nimmt einen rohen Presence-Count und entscheidet, ob er
   * sofort übernommen wird oder erst nach 5s.
   *   • Wert sinkt    → sofort übernehmen (Spieler wirklich weg)
   *   • Wert steigt   → 5s warten. Wenn er in der Zeit zurückfällt, war es
   *                     nur ein Seitenwechsel desselben Spielers (er taucht
   *                     kurz doppelt auf während die alte Presence noch
   *                     läuft). Bleibt er hoch → übernehmen.
   *   • Wert gleich   → nichts tun.
   */
  function applyCount(raw) {
    raw = Math.max(1, raw | 0);
    if (raw === lastCount) {
      // Pending rise verwerfen wenn er sich auf den aktuellen Wert eingependelt hat
      if (riseTimer) { clearTimeout(riseTimer); riseTimer = 0; pendingRise = 0; }
      return;
    }
    if (raw < lastCount) {
      // Sinken: sofort übernehmen
      if (riseTimer) { clearTimeout(riseTimer); riseTimer = 0; pendingRise = 0; }
      emit(raw);
      return;
    }
    // Steigen: 5s warten
    pendingRise = raw;
    if (riseTimer) clearTimeout(riseTimer);
    riseTimer = setTimeout(() => {
      // Wenn der pendingRise sich nicht zurück gefallen ist, übernehmen
      emit(pendingRise);
      riseTimer = 0;
      pendingRise = 0;
    }, DEBOUNCE_RISE_MS);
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
    if (!client) { emit(Math.max(1, lastCount)); return; }

    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    channel = client.channel('spielehub-online', {
      config: { presence: { key: id } },
    });

    channel.on('presence', { event: 'sync' }, () => {
      const stateMap = channel.presenceState();
      const count = Object.keys(stateMap || {}).length;
      applyCount(count);
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try { await channel.track({ id, at: Date.now() }); } catch (_) {}
        // Alte Lobbys/Räume im Hintergrund aufräumen (fire & forget)
        try { client.rpc('cleanup_old_rooms').then(() => {}).catch(() => {}); } catch (_) {}
      }
    });

    // Beim Tab-Schließen: explicit untrack damit andere Tabs den Counter
    // schnell sinken sehen
    window.addEventListener('pagehide', () => {
      try { channel && channel.untrack && channel.untrack(); } catch (_) {}
    });
    window.addEventListener('beforeunload', () => {
      try { channel && channel.untrack && channel.untrack(); } catch (_) {}
      try { client && channel && client.removeChannel(channel); } catch (_) {}
    });
  }

  function mount(elOrId) {
    const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
    if (!el) return;
    mounts.add(el);
    el.textContent = lastCount > 0 ? String(lastCount) : '—';
    if (!started) start();
  }

  function mountPill(container) {
    const el = typeof container === 'string' ? document.getElementById(container) : container;
    if (!el) return;
    el.classList.add('online-pill');
    el.title = 'Aktive Spieler online';
    el.innerHTML = '<span class="dot"></span><span class="num">—</span><span class="lbl">online</span>';
    mount(el.querySelector('.num'));
  }

  return { start, mount, mountPill };
})();
