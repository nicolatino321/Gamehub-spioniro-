/**
 * session-lock.js – Nur EIN angemeldeter Account darf gleichzeitig im Casino
 * spielen.
 *
 * Wie es funktioniert
 *   • Nur aktiv, wenn ein Account eingeloggt ist (Presence pro Username).
 *   • Supabase Realtime Presence auf Channel 'casino-lock:{username}'. Jede
 *     offene Casino-Seite trackt eine Session {id, at}.
 *   • Die ÄLTESTE Session (kleinstes at) gilt als die aktive. Jede spätere
 *     Session ist ein "Eindringling" und bekommt eine Warnung + die Wahl:
 *       – "Hier übernehmen": kickt die anderen Sessions (Broadcast 'takeover').
 *       – "Zum Hub": verlässt das Casino.
 *   • Wird eine Session gekickt, sieht sie einen Sperrbildschirm und kann
 *     nicht weiterspielen.
 *
 * Fehlalarm-Schutz
 *   Beim normalen Wechsel zwischen Casino-Seiten verschwindet die Presence der
 *   alten Seite erst nach 1–2 s. Darum zeigen wir die Eindringling-Warnung erst,
 *   wenn der Konflikt CONFLICT_GRACE_MS lang bestehen bleibt.
 */
window.CasinoSessionLock = (function () {
  'use strict';

  const CONFLICT_GRACE_MS = 4000;   // so lange muss ein Konflikt bestehen
  const HUB_URL = '/';

  const A = () => window.SpioniroAccount;

  let supa = null;
  let channel = null;
  let sessionId = null;
  let joinedAt = 0;
  let started = false;
  let kicked = false;
  let conflictTimer = 0;
  let overlay = null;

  function getSupabase() {
    try {
      if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
      const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
      const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) return null;
      return window.supabase.createClient(url, key, { realtime: { params: { eventsPerSecond: 5 } } });
    } catch (_) { return null; }
  }

  // ── Overlay ───────────────────────────────────────────────────────────────
  function injectCss() {
    if (document.getElementById('csl-css')) return;
    const s = document.createElement('style');
    s.id = 'csl-css';
    s.textContent = `
      .csl-overlay{position:fixed;inset:0;z-index:99998;display:none;align-items:center;justify-content:center;
        background:rgba(0,0,0,.82);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
        padding:calc(env(safe-area-inset-top,0px) + 20px) 20px calc(env(safe-area-inset-bottom,0px) + 20px);
        font-family:'DM Sans',system-ui,sans-serif;}
      .csl-overlay.show{display:flex;}
      .csl-box{width:100%;max-width:380px;background:var(--surface,#13131f);color:var(--ink,#ededf5);
        border:1px solid var(--border2,rgba(255,255,255,.14));border-radius:20px;padding:24px;text-align:center;}
      .csl-ico{font-size:44px;line-height:1;margin-bottom:10px;}
      .csl-h{font-family:'Syne',sans-serif;font-weight:800;font-size:20px;margin-bottom:8px;}
      .csl-p{font-size:14px;color:var(--muted,#7878a0);line-height:1.55;margin-bottom:18px;}
      .csl-row{display:flex;flex-direction:column;gap:8px;}
      .csl-btn{padding:12px 16px;border:none;border-radius:12px;cursor:pointer;font-family:inherit;
        font-weight:700;font-size:14px;transition:filter .15s,transform .1s;}
      .csl-btn:active{transform:scale(.97);}
      .csl-btn-gold{background:linear-gradient(135deg,#f0c860,#b58a2a);color:#1a1408;}
      .csl-btn-ghost{background:var(--surface2,#1c1c28);color:var(--ink,#ededf5);border:1px solid var(--border,rgba(255,255,255,.14));}
    `;
    document.head.appendChild(s);
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    injectCss();
    overlay = document.createElement('div');
    overlay.className = 'csl-overlay';
    overlay.innerHTML = `<div class="csl-box" role="dialog" aria-modal="true">
      <div class="csl-ico" id="cslIco">🎰</div>
      <div class="csl-h" id="cslTitle"></div>
      <div class="csl-p" id="cslMsg"></div>
      <div class="csl-row" id="cslActions"></div>
    </div>`;
    document.body.appendChild(overlay);
    return overlay;
  }

  function showIntruder() {
    const ov = ensureOverlay();
    ov.querySelector('#cslIco').textContent = '⚠️';
    ov.querySelector('#cslTitle').textContent = 'Account spielt schon woanders';
    ov.querySelector('#cslMsg').textContent =
      'Dieser Account ist gerade in einem anderen Tab oder auf einem anderen Gerät im Casino aktiv. Es kann immer nur einer gleichzeitig spielen.';
    const actions = ov.querySelector('#cslActions');
    actions.innerHTML = `
      <button class="csl-btn csl-btn-gold" id="cslTakeover">Hier übernehmen</button>
      <button class="csl-btn csl-btn-ghost" id="cslLeave">Zum Hub</button>`;
    actions.querySelector('#cslTakeover').onclick = takeOver;
    actions.querySelector('#cslLeave').onclick = () => { location.href = HUB_URL; };
    ov.classList.add('show');
  }

  function showKicked() {
    const ov = ensureOverlay();
    ov.querySelector('#cslIco').textContent = '🚪';
    ov.querySelector('#cslTitle').textContent = 'Abgemeldet';
    ov.querySelector('#cslMsg').textContent =
      'Dieser Account spielt jetzt an einer anderen Stelle. Hier kannst du nicht weiterspielen.';
    const actions = ov.querySelector('#cslActions');
    actions.innerHTML = `<button class="csl-btn csl-btn-gold" id="cslLeave2">Zum Hub</button>`;
    actions.querySelector('#cslLeave2').onclick = () => { location.href = HUB_URL; };
    ov.classList.add('show');
  }

  function hideOverlay() {
    if (overlay) overlay.classList.remove('show');
  }

  // ── Presence-Logik ──────────────────────────────────────────────────────
  function currentSessions() {
    try {
      const map = channel.presenceState() || {};
      const out = [];
      Object.keys(map).forEach(k => {
        const arr = map[k];
        if (Array.isArray(arr)) arr.forEach(p => { if (p && p.id) out.push({ id: p.id, at: +p.at || 0 }); });
      });
      return out;
    } catch (_) { return []; }
  }

  function amIIntruder() {
    const sessions = currentSessions();
    if (sessions.length <= 1) return false;
    // Älteste Session (kleinstes at, bei Gleichstand kleinste id) ist aktiv.
    let owner = sessions[0];
    for (const s of sessions) {
      if (s.at < owner.at || (s.at === owner.at && s.id < owner.id)) owner = s;
    }
    return owner.id !== sessionId;
  }

  function onSync() {
    if (kicked) return;
    if (amIIntruder()) {
      // Erst nach Grace-Zeit warnen (Fehlalarm bei Navigation vermeiden).
      if (!conflictTimer) {
        conflictTimer = setTimeout(() => {
          conflictTimer = 0;
          if (!kicked && amIIntruder()) showIntruder();
        }, CONFLICT_GRACE_MS);
      }
    } else {
      if (conflictTimer) { clearTimeout(conflictTimer); conflictTimer = 0; }
      hideOverlay();
    }
  }

  function takeOver() {
    // Kickt alle anderen Sessions dieses Accounts.
    try { channel.send({ type: 'broadcast', event: 'takeover', payload: { id: sessionId, at: Date.now() } }); } catch (_) {}
    // Eigenen Anspruch erneuern, damit ich ab jetzt als aktiv gelte.
    joinedAt = 0;   // kleinstes at → ich bin Owner
    try { channel.track({ id: sessionId, at: joinedAt }); } catch (_) {}
    if (conflictTimer) { clearTimeout(conflictTimer); conflictTimer = 0; }
    hideOverlay();
  }

  function onTakeover(payload) {
    if (!payload || payload.id === sessionId) return;   // eigener Broadcast
    // Jemand anderes hat übernommen → ich bin draußen.
    kicked = true;
    if (conflictTimer) { clearTimeout(conflictTimer); conflictTimer = 0; }
    try { channel.untrack(); } catch (_) {}
    showKicked();
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────
  function start() {
    if (started) return;
    if (!A() || !A().isLoggedIn()) return;
    const user = A().getUsername();
    if (!user) return;
    supa = getSupabase();
    if (!supa) return;
    started = true;
    sessionId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    joinedAt = Date.now();
    channel = supa.channel('casino-lock:' + user, {
      config: { presence: { key: sessionId }, broadcast: { self: false } },
    });
    channel.on('presence', { event: 'sync' }, onSync);
    channel.on('broadcast', { event: 'takeover' }, ({ payload }) => onTakeover(payload));
    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        try { await channel.track({ id: sessionId, at: joinedAt }); } catch (_) {}
      }
    });
    window.addEventListener('pagehide', () => { try { channel && channel.untrack && channel.untrack(); } catch (_) {} });
  }

  function stop() {
    if (!started) return;
    started = false; kicked = false;
    if (conflictTimer) { clearTimeout(conflictTimer); conflictTimer = 0; }
    hideOverlay();
    try { channel && supa && supa.removeChannel(channel); } catch (_) {}
    channel = null;
  }

  // Selbst-Init: startet sobald ein Account eingeloggt ist.
  if (typeof window !== 'undefined') {
    const boot = () => {
      if (!A()) return;
      A().onChange((snap) => {
        if (snap) start();
        else stop();
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else setTimeout(boot, 0);
  }

  return { start, stop };
})();
