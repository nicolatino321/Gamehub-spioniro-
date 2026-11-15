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
 *
 * Sichtbarkeit: Die Zahl wird NUR auf der Hub-Startseite angezeigt. Auf
 * Spiel-/Unterseiten entfernen mount()/mountPill() den Platzhalter; das
 * Presence-Tracking läuft trotzdem, damit Spieler im Spiel mitgezählt werden.
 */
window.HubOnline = (function () {
  'use strict';

  const CACHE_KEY = 'hubOnlineLastCount';
  const DEBOUNCE_RISE_MS = 5000;    // 5s warten bei Anstieg

  let started = false;
  let requested = false;
  const counterAllowed = () => !!window.SpioniroPrivacy?.allows('onlineCounter');
  let client  = null;
  let channel = null;
  let onUpdate = () => {};
  let lastCount = 0;            // letzter STABIL angezeigter Wert
  let pendingRise = 0;          // raw count der gerade reinkommt
  let riseTimer = 0;
  const mounts = new Set();

  function mountNetworkHint(anchor) {
    if (String(window.location.hostname || '').toLowerCase() === 'spygamenico.netlify.app') return;
    const target = typeof anchor === 'string' ? document.querySelector(anchor) : anchor;
    if (!target || document.querySelector('.hub-network-hint')) return;
    if (!document.getElementById('hub-network-hint-css')) {
      const style = document.createElement('style');
      style.id = 'hub-network-hint-css';
      style.textContent = `
        .hub-network-hint{position:fixed;top:calc(var(--sa-top,0px) + 19px);right:calc(var(--sa-right,0px) + 170px);z-index:51;display:grid;place-items:center;width:34px;height:34px;padding:0;border:1px solid rgba(255,198,70,.62);border-radius:50%;background:rgba(255,198,70,.13);color:#ffd35c;font:900 18px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 0 0 0 rgba(255,198,70,.4);animation:hubHintGlow 1.8s ease-in-out infinite;letter-spacing:0}
        @keyframes hubHintGlow{0%,100%{box-shadow:0 0 0 0 rgba(255,198,70,.36)}50%{box-shadow:0 0 0 7px rgba(255,198,70,0)}}
        .hub-network-overlay{position:fixed;inset:0;z-index:9800;display:grid;place-items:center;padding:18px;background:rgba(0,0,0,.62);font-family:'DM Sans',system-ui,sans-serif;letter-spacing:0}
        .hub-network-dialog{position:relative;width:min(420px,100%);padding:24px;border:1px solid var(--border,#343443);border-radius:8px;background:var(--surface,#171720);color:var(--ink,#f5f5fb);box-shadow:0 22px 70px rgba(0,0,0,.45);text-align:left}
        .hub-network-dialog h2{margin:0 34px 8px 0;font-size:20px;letter-spacing:0}.hub-network-dialog p{margin:0 0 12px;color:var(--muted,#aaaabd);font-size:14px;line-height:1.5;letter-spacing:0}
        .hub-network-dialog strong{color:var(--ink,#f5f5fb)}.hub-network-close{position:absolute;top:10px;right:10px;width:32px;height:32px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted,#aaaabd);font:400 25px/1 system-ui;cursor:pointer}
        .hub-network-go{display:flex;align-items:center;justify-content:center;width:100%;min-height:50px;margin-top:18px;padding:10px 14px;border:1px solid #e1ad31;border-radius:6px;background:#f2c14f;color:#211900;font-size:14px;font-weight:900;text-decoration:none;text-align:center;letter-spacing:0}
        body.hub-network-hint-active #hubDevBtn{right:calc(var(--sa-right,0px) + 212px)!important}
        @media(max-width:760px){.hub-network-hint{right:calc(var(--sa-right,0px) + 118px);width:32px;height:32px}.hub-network-dialog{padding:20px}body.hub-network-hint-active #hubDevBtn{right:calc(var(--sa-right,0px) + 158px)!important}}
      `;
      document.head.appendChild(style);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'hub-network-hint';
    button.textContent = '!';
    button.title = 'Hinweis für Schulnetzwerke';
    button.setAttribute('aria-label', 'Hinweis für Schulnetzwerke');
    document.body.classList.add('hub-network-hint-active');
    target.parentNode.insertBefore(button, target);
    button.addEventListener('click', () => {
      const overlay = document.createElement('div');
      overlay.className = 'hub-network-overlay';
      overlay.innerHTML = `<section class="hub-network-dialog" role="dialog" aria-modal="true" aria-labelledby="hubNetworkTitle"><button class="hub-network-close" type="button" aria-label="Hinweis schließen">&times;</button><h2 id="hubNetworkTitle">Probleme im Schulnetzwerk?</h2><p>Eine bessere Verbindung für Schulnetzwerke ist gerade in Arbeit. Falls <strong>spioniro.de</strong> langsam lädt oder blockiert wird, nutze vorerst die alternative Adresse.</p><p>Dort musst du dich einmal erneut mit deinem Benutzernamen und Code anmelden. Danach sind dein Profil, deine Freunde und deine Spielstände wieder da.</p><a class="hub-network-go" href="https://spygamenico.netlify.app/">Zu spygamenico.netlify.app</a></section>`;
      document.body.appendChild(overlay);
      const escape = event => { if (event.key === 'Escape') close(); };
      const close = () => { document.removeEventListener('keydown', escape); overlay.remove(); };
      overlay.querySelector('.hub-network-close').addEventListener('click', close);
      overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
      document.addEventListener('keydown', escape);
    });
  }

  // Cached value sofort verfügbar machen
  try {
    const cached = counterAllowed() ? parseInt(sessionStorage.getItem(CACHE_KEY) || '0', 10) : 0;
    if (Number.isFinite(cached) && cached > 0) lastCount = cached;
  } catch (_) {}

  function emit(n) {
    if (!counterAllowed()) return;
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
      const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) return null;
      return window.supabase.createClient(url, key, {
        realtime: { params: { eventsPerSecond: 5 } },
      });
    } catch (_) { return null; }
  }

  function start(cb) {
    requested = true;
    if (typeof cb === 'function') onUpdate = cb;
    if (!counterAllowed()) { stop(); return; }
    if (started) { emit(lastCount); return; }
    started = true;

    client = getSupabase();
    if (!client) { started = false; return; }

    const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    channel = client.channel('spielehub-online', {
      config: { presence: { key: id } },
    });

    const activeChannel = channel;
    channel.on('presence', { event: 'sync' }, () => {
      if (!counterAllowed() || channel !== activeChannel) return;
      const stateMap = channel.presenceState();
      const count = Object.keys(stateMap || {}).length;
      applyCount(count);
    });

    channel.subscribe(async (status) => {
      if (!counterAllowed() || channel !== activeChannel) return;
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

  function stop() {
    started = false;
    clearTimeout(riseTimer); riseTimer = 0; pendingRise = 0; lastCount = 0;
    const oldChannel = channel, oldClient = client;
    channel = null; client = null;
    try { Promise.resolve(oldChannel?.untrack?.()).catch(() => {}); } catch (_) {}
    try { Promise.resolve(oldClient?.removeChannel?.(oldChannel)).catch(() => {}); } catch (_) {}
    try { oldClient?.realtime?.disconnect?.(); } catch (_) {}
    try { sessionStorage.removeItem(CACHE_KEY); } catch (_) {}
    mounts.forEach(el => { el.textContent = '–'; });
  }
  document.addEventListener('spioniro:privacy-change', () => {
    if (counterAllowed()) { if (requested) start(); } else stop();
  });

  function isHubPage() {
    const path = String(window.location.pathname || '/').replace(/\/index\.html$/i, '/');
    return path === '/' || path === '';
  }

  // Auf Unterseiten: Platzhalter samt Wrapper entfernen, Tracking trotzdem starten.
  function dropHost(el) {
    const host = (el.closest && el.closest('.casino-menu-online-pill, #hubOnlinePill, #menuOnlinePill, .online-pill')) || el;
    const wrap = host.parentElement && host.parentElement.classList.contains('casino-menu-online-pill') ? host.parentElement : host;
    try { wrap.remove(); } catch (_) {}
    if (!started) start();
  }

  function mount(elOrId) {
    const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
    if (!el) return;
    if (!isHubPage()) { dropHost(el); return; }
    mounts.add(el);
    el.textContent = lastCount > 0 ? String(lastCount) : '—';
    if (!started) start();
  }

  function mountPill(container) {
    const el = typeof container === 'string' ? document.getElementById(container) : container;
    if (!el) return;
    if (!isHubPage()) { dropHost(el); return; }
    el.classList.add('online-pill');
    el.title = 'Aktive Spieler online';
    el.innerHTML = '<span class="dot"></span><span class="num">—</span><span class="lbl">online</span>';
    mount(el.querySelector('.num'));
  }

  return { start, mount, mountPill, mountNetworkHint, isHubPage };
})();
