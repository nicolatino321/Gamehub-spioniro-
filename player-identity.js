/**
 * player-identity.js - zentraler Renderer fuer Spielername, Avatar und Badges.
 *
 * Erwartete Datenform:
 *   { user_id, username, display_name, avatar, badges }
 *
 * `badges` kommt aus user_badges(user_id, badge_type). Alte `role`-Werte werden
 * nur als Fallback interpretiert, damit bestehende Screens waehrend der
 * Migration nicht badge-los werden.
 *
 * Profilrahmen: jedes Profilbild (svg.c-av) mit Konto bekommt den getragenen Rahmen als Ring (siehe „Profilrahmen überall“).
 *
 * Sichtbarkeit: Das Verifiziert-Häkchen zeigt nur das Profil ({ profile: true }).
 * Überall sonst (Bestenlisten, Lobbys, Freundesliste …) erscheint es nur bei
 * Support- und Dev-Konten. `support` ist eine reine Markierung ohne eigenes Abzeichen.
 */
window.SpioniroPlayerIdentity = (function () {
  'use strict';

  // Rollen und ihre Anzeige (Stand 01.12.2026) – die Rollen-Schlüssel in der Datenbank sind unverändert:
  //   Rolle 'verified' = „Beta-Tester“: Beta-Spiele, Schach-Analyse, eigene Profilbilder. Für andere NIE sichtbar,
  //                      nur das eigene Konto zeigt es (Einstellungen → Konto → Rolle).
  //   Rolle 'support'  = „Verifiziert“: blauer Haken wie bei Instagram, überall neben dem Namen; zusätzlich Alpha-Spiele.
  //   Rolle 'dev'      = Admin/Dev: DEV-Abzeichen + blauer Haken.
  // Die Datenbank liefert das Abzeichen 'verified' für alle drei Rollen; sichtbar ist der Haken nur zusammen mit der
  // Markierung 'support' bzw. 'developer' (siehe visibleBadges).
  const VERIFIED_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M23.3 12.0 L22.9 13.1 L22.0 14.0 L21.0 14.7 L20.4 15.5 L20.3 16.4 L20.5 17.7 L20.5 19.0 L20.0 20.0 L19.0 20.5 L17.7 20.5 L16.4 20.3 L15.5 20.4 L14.7 21.0 L14.0 22.0 L13.1 22.9 L12.0 23.3 L10.9 22.9 L10.0 22.0 L9.3 21.0 L8.5 20.4 L7.6 20.3 L6.3 20.5 L5.0 20.5 L4.0 20.0 L3.5 19.0 L3.5 17.7 L3.7 16.4 L3.6 15.5 L3.0 14.7 L2.0 14.0 L1.1 13.1 L0.7 12.0 L1.1 10.9 L2.0 10.0 L3.0 9.3 L3.6 8.5 L3.7 7.6 L3.5 6.3 L3.5 5.0 L4.0 4.0 L5.0 3.5 L6.3 3.5 L7.6 3.7 L8.5 3.6 L9.3 3.0 L10.0 2.0 L10.9 1.1 L12.0 0.7 L13.1 1.1 L14.0 2.0 L14.7 3.0 L15.5 3.6 L16.4 3.7 L17.7 3.5 L19.0 3.5 L20.0 4.0 L20.5 5.0 L20.5 6.3 L20.3 7.6 L20.4 8.5 L21.0 9.3 L22.0 10.0 L22.9 10.9Z" fill="#0095f6"/><path d="M7.6 12.5l3 3 5.9-6.4" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const BADGE_META = {
    verified:  { label: 'Verifiziert', html: VERIFIED_SVG, className: 'spi-badge-verified' },
    developer: { label: 'Entwickler',  text: 'DEV', className: 'spi-badge-developer' },
    support:   { hidden: true },
  };
  const DEFAULT_AVATARS = ['🙂','😀','😎','🤩','🥳','🐶','🐱','🐼','🦊','🐸','🐧','🦁','🐙','🦄','🐝','🚀','🎮','⚽','🍕','🌈'];
  const DEFAULT_AVATAR = '👤';

  function avatarFor(value, seed) {
    const selected = String(value || '').trim();
    if (selected) return selected;
    return DEFAULT_AVATAR;
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, c => (
      {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]
    ));
  }

  // Render avatars explicitly: the generic emoji scanner also handles UI icons
  // and cannot infer that a name or profile button contains a player avatar.
  function avatarHtml(value) {
    const avatar = avatarFor(value);
    return window.SpioniroAvatars?.svg
      ? window.SpioniroAvatars.svg(avatar)
      : `<span data-avatar>${escapeHtml(avatar)}</span>`;
  }

  function normalizeBadges(input) {
    const raw = Array.isArray(input) ? input
      : input && Array.isArray(input.badges) ? input.badges
      : [];
    const out = new Set();
    raw.forEach(b => {
      const key = String(b || '').toLowerCase().trim();
      if (BADGE_META[key]) out.add(key);
    });

    const role = input && !Array.isArray(input) && input.role
      ? String(input.role).toLowerCase().trim()
      : null;
    if (role === 'dev') {
      out.add('developer');
      out.add('verified');
    } else if (role === 'support') {
      out.add('support');
      out.add('verified');
    } else if (role === 'verified') {
      out.add('verified');
    }
    return Array.from(out).sort((a, b) => {
      const order = { developer: 0, verified: 1, support: 2 };
      return (order[a] || 9) - (order[b] || 9);
    });
  }

  // Der blaue Haken erscheint nur bei „Verifiziert“ (Rolle support) und Dev – nie bei Beta-Testern, auch nicht im Profil.
  function visibleBadges(input) {
    const list = normalizeBadges(input);
    const staff = list.includes('developer') || list.includes('support');
    return list.filter(key => !BADGE_META[key].hidden && (key !== 'verified' || staff));
  }

  function badgesHtml(input, opts) {
    return visibleBadges(input, opts).map(key => {
      const meta = BADGE_META[key];
      return `<span class="spi-badge ${meta.className}" title="${meta.label}" role="img" aria-label="${meta.label}">${meta.html || escapeHtml(meta.text)}</span>`;
    }).join('');
  }

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function profileId(user) {
    if (!user || user.isBot || user.is_bot) return null;
    const explicit = typeof user === 'object' && (user.user_id || user.account_id || user.accountId || user.userId || (user.username && user.id));
    if (explicit && UUID.test(String(explicit))) return String(explicit);
    const id = typeof user === 'string' ? user : user.player_id || user.id || '';
    const prefixed = /^(?:account:|u:)(.+)$/.exec(String(id));
    return prefixed && UUID.test(prefixed[1]) ? prefixed[1] : null;
  }
  function onlineId(fallback) {
    const a = window.SpioniroAccount, id = a?.isLoggedIn?.() && a.getUserId?.();
    return id && UUID.test(String(id)) ? 'account:' + id : fallback;
  }
  function profileAttrs(user) {
    const id = profileId(user);
    return id ? ` data-profile-id="${escapeHtml(id)}" role="button" tabindex="0" title="Profil ansehen"` : '';
  }
  function decorate(el, user) {
    if (!el || el.matches('input,textarea,select') || el.querySelector('input,textarea,select')) return;
    const id = profileId(user);
    if (id) { el.dataset.profileId = id; el.setAttribute('role','button'); el.tabIndex = 0; el.title = 'Profil ansehen'; }
    else { delete el.dataset.profileId; el.removeAttribute('role'); el.removeAttribute('tabindex'); el.removeAttribute('title'); }
  }
  const requests = new Set(), sending = new Set();
  const requestKey = id => String(window.SpioniroAccount?.getUserId?.() || '') + ':' + id;
  function friendStatus(id) {
    const friend = window.SpioniroSocial?.getState?.()?.friends?.find(f => f.user_id === id);
    return friend?.relationship || (requests.has(requestKey(id)) ? 'pending' : 'none');
  }
  function friendIcon() {
    return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7" r="3.5"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M19 7v8M15 11h8"/></svg>';
  }
  function friendButton(user) {
    const id = profileId(user), self = window.SpioniroAccount?.getUserId?.();
    if (!id || id === self) return '';
    const status = friendStatus(id), busy = sending.has(requestKey(id));
    // Keep a hidden anchor so removing a friendship can restore the action without
    // waiting for the game to rerender its lobby. It takes up no space.
    if (status !== 'none') return `<button class="spi-add-friend" type="button" data-add-friend-id="${escapeHtml(id)}" hidden disabled></button>`;
    const label = busy ? 'Anfrage wird gesendet' : 'Freund hinzufügen';
    return `<button class="spi-add-friend" type="button" data-add-friend-id="${escapeHtml(id)}" title="${label}" aria-label="${label}"${busy ? ' disabled' : ''}>${friendIcon()}</button>`;
  }
  function decorateLobby(row,user,nameEl,avatarEl) {
    decorate(nameEl,user); decorate(avatarEl,user);
    const fid=profileId(user); if(avatarEl){ if(fid) avatarEl.dataset.frameId=fid; else delete avatarEl.dataset.frameId; }
    row.querySelectorAll('.spi-add-friend').forEach(el=>el.remove());
    row.insertAdjacentHTML('beforeend',friendButton(user));
  }

  function render(user, opts) {
    opts = opts || {};
    const name = user && (user.display_name || user.player_name || user.name || user.username) || 'Anon';
    const avatar = avatarFor(user && user.avatar, user && (user.user_id || user.id || user.username || name));
    const sub = opts.showUsername && user && user.username ? ` <span class="spi-user">@${escapeHtml(user.username)}</span>` : '';
    const fid = profileId(user);
    const av = opts.avatar === false || !avatar ? '' : `<span class="spi-avatar"${fid ? ` data-frame-id="${escapeHtml(fid)}"` : ''}>${avatarHtml(avatar)}</span>`;
    // opts.link: Klick (auf die ganze Listenzeile) öffnet das Profil – siehe Klick-Handler unten
    const link = opts.link === false ? '' : profileAttrs(user);
    return `<span class="spi-identity"${link}>${av}<span class="spi-name">${escapeHtml(name)}</span>${badgesHtml(user, opts)}${sub}</span>`;
  }

  function mountCss() {
    if (typeof document === 'undefined' || document.getElementById('spi-css')) return;
    const s = document.createElement('style');
    s.id = 'spi-css';
    s.textContent = `
      .spi-identity{display:inline-flex;align-items:center;gap:.35em;min-width:0;max-width:100%;vertical-align:middle}
      .spi-avatar{flex:0 0 auto;line-height:1}
      .spi-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .spi-user{color:var(--muted,#7878a0);font-weight:500;font-size:.88em}
      .spi-badge{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;height:1.45em;min-width:1.45em;padding:0 .34em;border-radius:999px;font-size:.64em;line-height:1;font-weight:900;letter-spacing:0;color:#fff}
      .spi-badge-verified{background:none;padding:0;width:1.5em;min-width:1.5em;height:1.5em;border-radius:0;margin-left:.1em}
      .spi-badge-verified svg{display:block;width:100%;height:100%}
      .spi-badge-developer{background:#7c5cfc}
      [data-profile-id],.lb-row:has([data-profile-id]),.bb-lb-row:has([data-profile-id]),.casino-lb-row:has([data-profile-id]){cursor:pointer}
      [data-profile-id]:focus-visible{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:3px;border-radius:5px}
      .spi-add-friend{flex:0 0 36px!important;display:inline-grid!important;place-items:center;width:36px!important;height:36px!important;min-width:36px!important;min-height:36px!important;padding:6px!important;border:2px solid var(--c-ink,#150f2b)!important;border-radius:50%!important;background:var(--c-paper,#fff7ea)!important;color:var(--c-paper-ink,#24183f)!important;cursor:pointer;touch-action:manipulation}
      .spi-add-friend svg{width:20px;height:20px}.spi-add-friend:disabled{opacity:.55;cursor:default}
      .spi-add-friend[hidden]{display:none!important}
      .spi-add-friend:focus-visible{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:2px}
      html.soc-lazy .soc-launch{display:none!important}
      .spi-ring{box-shadow:var(--spi-ring)!important}.spi-ring-round{border-radius:50%}
    `;
    document.head.appendChild(s);
  }

  // ── Profil per Klick: egal wo in der Bestenlisten-Zeile ─────────────────────
  const ROW_SEL = '.lb-row, .bb-lb-row, .casino-lb-row, [data-profile-row]';
  function profileIdAt(target) {
    if (!target || !target.closest) return null;
    if (target.closest('input, select, textarea, label, #spioniroSocialRoot')) return null;
    const direct = target.closest('[data-profile-id]');
    if (direct) return direct.getAttribute('data-profile-id');
    if (target.closest('a[href],button')) return null;
    const row = target.closest(ROW_SEL);
    const el = row && row.querySelector('[data-profile-id]');
    return el ? el.getAttribute('data-profile-id') : null;
  }
  function toast(msg) {
    try { if (window.SpioniroUI && window.SpioniroUI.toast) window.SpioniroUI.toast(msg); } catch (_) {}
  }
  let socialLoading = null;
  function ensureSocial() {
    if (window.SpioniroSocial) return Promise.resolve(window.SpioniroSocial);
    if (socialLoading) return socialLoading;
    // Seiten ohne eingebundenes social.js (z. B. Casino): bei Bedarf nachladen, ohne den Freunde-Knopf einzublenden
    document.documentElement.classList.add('soc-lazy');
    socialLoading = new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = '/social.js?v=25';
      sc.onload = () => window.SpioniroSocial ? resolve(window.SpioniroSocial) : reject(new Error('social'));
      sc.onerror = () => reject(new Error('social'));
      document.head.appendChild(sc);
    }).catch(err => { socialLoading = null; throw err; });
    return socialLoading;
  }
  async function openProfile(userId) {
    if (!UUID.test(String(userId))) return;
    const acc = window.SpioniroAccount;
    if (!acc?.isLoggedIn?.()) { window.SpioniroAccountUI?.requireAccount?.({title:'Profil ansehen',onSuccess:()=>openProfile(userId)}); return; }
    try { const social = await ensureSocial(); social.openProfile(userId); }
    catch (_) { toast('Profil ist gerade nicht erreichbar.'); }
  }
  function syncFriendButtons(id) {
    document.querySelectorAll('[data-add-friend-id]').forEach(button => {
      if (button.dataset.addFriendId !== id) return;
      const tmp = document.createElement('template'); tmp.innerHTML = friendButton({user_id:id});
      const next = tmp.content.firstElementChild;
      if (next) { button.innerHTML = next.innerHTML; button.hidden = next.hidden; button.disabled = next.disabled; button.title = next.title; if(next.hasAttribute('aria-label'))button.setAttribute('aria-label',next.getAttribute('aria-label'));else button.removeAttribute('aria-label'); }
    });
  }
  async function addFriend(id) {
    const key = requestKey(id);
    if (!UUID.test(id) || sending.has(key) || friendStatus(id) !== 'none') return;
    if (!window.SpioniroAccount?.isLoggedIn?.()) { window.SpioniroAccountUI?.requireAccount?.({title:'Freund hinzufügen',onSuccess:()=>addFriend(id)}); return; }
    sending.add(key); syncFriendButtons(id);
    try {
      const social = await ensureSocial();
      // Freunde-/Anfragestatus kann beim Nachladen erst bekannt geworden sein.
      if (friendStatus(id) === 'none') await social.FriendService.sendRequest(id);
      requests.add(key); toast('Freundschaftsanfrage gesendet.');
      await social.refresh({silent:true}).catch(()=>{});
    } catch (err) { toast(err.message || 'Anfrage konnte nicht gesendet werden.'); }
    finally { sending.delete(key); syncFriendButtons(id); }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('spioniro:social-update', () => {
      requests.clear();
      new Set(Array.from(document.querySelectorAll('[data-add-friend-id]'),el=>el.dataset.addFriendId)).forEach(syncFriendButtons);
    });
    document.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      const add = e.target.closest?.('[data-add-friend-id]');
      if (add) { e.preventDefault(); e.stopPropagation(); addFriend(add.dataset.addFriendId); return; }
      const sel = window.getSelection && window.getSelection();
      if (sel && String(sel).length > 0) return;   // beim Markieren von Text nicht öffnen
      const id = profileIdAt(e.target);
      if (id) { e.preventDefault(); e.stopPropagation(); openProfile(id); }
    }, true);
    document.addEventListener('keydown', e => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-profile-id]')) {
        e.preventDefault(); e.stopPropagation(); openProfile(e.target.dataset.profileId);
      }
    }, true);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCss, { once: true });
    else mountCss();
  }

  // ── Profilrahmen überall (Levelsystem, Server: supabase/schema/88_progression.sql → progress_frames) ─────────────
  // Jedes Profilbild (svg.c-av), das einem Konto zugeordnet ist, bekommt dessen getragenen Rahmen als Ring.
  // Zuordnung: nächstes [data-frame-id] → nächstes [data-profile-id] → in der eigenen Zeile genau ein Konto + ein Bild.
  // Ausnahmen: [data-no-frame] (z. B. wenn die Farbe um das Bild etwas bedeutet), <html data-sp-frames="off">.
  // Der Ring ist ein box-shadow – so schneidet overflow:hidden der Bild-Hülle ihn nicht ab.
  const FRAME_COLORS = {
    bronze: ['#e0a060', '#8a5226'], silver: ['#eef1f7', '#8a93a6'], gold: ['#ffd23f', '#b07a0c'],
    rare: ['#d4b8ff', '#7448d8'], rarity: ['#7cf0d0', '#ff7ac4'], million: ['#ffd23f', '#3fb7ff', '#ff5a5f'],
  };
  const FRAME_SKIP = '[data-no-frame], .geo-av-face, .geo-av-pin, .soc-profile-avatar, .profile-ava, .sp-pass, .sp-frame-pick';
  const ROW_GUESS = 'li, tr, [data-profile-row], .lb-row, .bb-lb-row, .casino-lb-row, [class*="row"], [class*="player"], [class*="member"], [class*="seat"], [class*="card"]';
  const frameCache = new Map();      // id → { k: 'frame.gold' | '', t: Zeitpunkt }
  const FRAME_TTL = 5 * 60 * 1000;
  let frameQueue = new Set(), frameTimer = 0, frameBusy = false, frameDb = null, scanTimer = 0, frameObserver = null;

  function frameClient() {
    if (frameDb) return frameDb;
    const url = window.ENV?.SUPABASE_URL || window.SUPABASE_URL, key = window.ENV?.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || !window.supabase?.createClient) return null;
    frameDb = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return frameDb;
  }
  function ownFrame() {
    const P = window.SpioniroProgress, d = P && P.cached && P.cached();
    return d ? ((d.equipped && d.equipped.frame) || '') : undefined;
  }
  function frameFor(id) {
    const self = window.SpioniroAccount?.getUserId?.();
    if (id === self) { const own = ownFrame(); if (own !== undefined) return own; }
    const hit = frameCache.get(id);
    if (!hit || Date.now() - hit.t > FRAME_TTL) { frameQueue.add(id); queueFrames(); }
    return hit ? hit.k : '';
  }
  function queueFrames() { if (!frameTimer) frameTimer = setTimeout(fetchFrames, 120); }
  async function fetchFrames() {
    frameTimer = 0;
    if (frameBusy || !frameQueue.size) return;
    const db = frameClient(); if (!db) return;
    const ids = Array.from(frameQueue).slice(0, 100);
    ids.forEach(id => frameQueue.delete(id));
    frameBusy = true;
    try {
      const { data, error } = await db.rpc('progress_frames', { p_ids: ids });
      const now = Date.now(), map = (!error && data && typeof data === 'object') ? data : null;
      // Fehler (z. B. Server ohne Levelsystem oder kurzer Netzausfall): einen schon bekannten Rahmen behalten
      // (sonst verschwindet er für Minuten) und in 30 s erneut fragen; unbekannte Konten zeigen keinen Rahmen.
      ids.forEach(id => {
        if (map) frameCache.set(id, { k: typeof map[id] === 'string' ? map[id] : '', t: now });
        else { const prev = frameCache.get(id); frameCache.set(id, { k: prev ? prev.k : '', t: now - FRAME_TTL + 30000 }); }
      });
    } catch (_) {
      const now = Date.now();
      ids.forEach(id => { const prev = frameCache.get(id); frameCache.set(id, { k: prev ? prev.k : '', t: now - FRAME_TTL + 30000 }); });
    }
    frameBusy = false;
    if (frameQueue.size) queueFrames();
    scheduleFrameScan();
  }
  function frameIdFor(svg) {
    const explicit = svg.closest('[data-frame-id]');
    if (explicit) return UUID.test(explicit.dataset.frameId || '') ? explicit.dataset.frameId : null;
    const direct = svg.closest('[data-profile-id]');
    if (direct) return direct.getAttribute('data-profile-id');
    const row = svg.closest(ROW_GUESS);
    if (!row || row === document.body || row.querySelectorAll('svg.c-av').length !== 1) return null;
    const ids = new Set(Array.from(row.querySelectorAll('[data-profile-id]'), el => el.getAttribute('data-profile-id')));
    return ids.size === 1 ? Array.from(ids)[0] : null;
  }
  function frameTarget(svg) {
    const p = svg.parentElement;
    if (!p || p === document.body) return svg;
    const a = svg.getBoundingClientRect(), b = p.getBoundingClientRect();
    return b.width > 0 && b.width - a.width < 16 && b.height - a.height < 16 ? p : svg;
  }
  function clearRing(el) {
    el.classList.remove('spi-ring', 'spi-ring-round');
    el.style.removeProperty('--spi-ring');
    delete el.dataset.spiRing;
  }
  function setRing(el, key) {
    const c = FRAME_COLORS[String(key || '').replace(/^frame\./, '')];
    if (!c) { if (el.dataset.spiRing) clearRing(el); return; }
    const w = el.offsetWidth || 32, t = Math.max(1.5, Math.min(4, w * 0.065));
    const r = n => (t * n).toFixed(1) + 'px', ink = 'var(--c-ink,#150f2b)';
    const rings = c.length === 3
      ? `0 0 0 ${r(0.45)} ${ink},0 0 0 ${r(1.05)} ${c[0]},0 0 0 ${r(1.6)} ${c[1]},0 0 0 ${r(2.15)} ${c[2]},0 0 0 ${r(2.6)} ${ink}`
      : `0 0 0 ${r(0.45)} ${ink},0 0 0 ${r(1.35)} ${c[0]},0 0 0 ${r(1.95)} ${c[1]},0 0 0 ${r(2.4)} ${ink}`;
    const glow = key === 'frame.gold' ? `,0 0 ${r(3.5)} ${r(0.8)} rgba(255,210,63,.55)` : '';
    if (el.dataset.spiRing === key + '|' + Math.round(w)) return;
    el.dataset.spiRing = key + '|' + Math.round(w);
    el.classList.add('spi-ring');
    // eckige Hüllen rund machen (Profilbilder sind rund), vorhandene Rundungen bleiben
    if (!el.classList.contains('spi-ring-round') && parseFloat(getComputedStyle(el).borderTopLeftRadius) === 0) el.classList.add('spi-ring-round');
    el.style.setProperty('--spi-ring', rings + glow);
  }
  function ringOne(svg, seen) {
    if (svg.closest(FRAME_SKIP)) return;
    const id = frameIdFor(svg);
    if (!id) return;
    const el = frameTarget(svg);
    if (seen) seen.add(el);
    setRing(el, frameFor(id));
  }
  function scanFrames() {
    scanTimer = 0;
    if (document.documentElement.dataset.spFrames === 'off') return;
    const seen = new Set();
    document.querySelectorAll('svg.c-av').forEach(svg => ringOne(svg, seen));
    document.querySelectorAll('.spi-ring').forEach(el => { if (!seen.has(el)) clearRing(el); });
  }
  // Neu eingefügte Bilder sofort beringen: Der Beobachter läuft vor dem nächsten Zeichnen. Würde der Ring erst im
  // verzögerten Gesamtdurchlauf gesetzt, blitzte jedes neu gezeichnete Bild (Listen, Lobbys) ohne Rahmen auf.
  function ringAdded(nodes) {
    if (document.documentElement.dataset.spFrames === 'off') return;
    for (const n of nodes) {
      if (n.nodeType !== 1) continue;
      if (n.matches && n.matches('svg.c-av')) ringOne(n);
      if (n.querySelectorAll) n.querySelectorAll('svg.c-av').forEach(svg => ringOne(svg));
    }
  }
  function scheduleFrameScan() { if (!scanTimer) scanTimer = setTimeout(scanFrames, 200); }
  function startFrames() {
    if (frameObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    frameObserver = new MutationObserver(muts => {
      let added = false;
      for (const m of muts) {
        if (m.type === 'attributes') { ringAdded([m.target]); continue; }   // data-frame-id/-profile-id nachträglich gesetzt
        if (m.addedNodes.length) { added = true; ringAdded(m.addedNodes); }
      }
      if (added) scheduleFrameScan();     // Nachzügler und verwaiste Ringe aufräumen
    });
    frameObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-frame-id', 'data-profile-id'] });
    document.addEventListener('spioniro:progress', scheduleFrameScan);
    document.addEventListener('spioniro:social-update', scheduleFrameScan);
    scheduleFrameScan();
  }
  /** Rahmen eines Kontos (für Seiten, die selbst zeichnen): 'frame.gold' | '' (lädt bei Bedarf nach) */
  function frameOf(userId) { return UUID.test(String(userId || '')) ? frameFor(String(userId)) : ''; }
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startFrames, { once: true });
    else startFrames();
  }

  return { render, openProfile, frameOf, profileId, profileAttrs, decorate, decorateLobby, friendButton, onlineId, badgesHtml, visibleBadges, normalizeBadges, escapeHtml, avatarFor, avatarHtml, DEFAULT_AVATAR, DEFAULT_AVATARS, mountCss };
})();
