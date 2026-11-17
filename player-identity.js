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
 * Sichtbarkeit: Das Verifiziert-Häkchen zeigt nur das Profil ({ profile: true }).
 * Überall sonst (Bestenlisten, Lobbys, Freundesliste …) erscheint es nur bei
 * Support- und Dev-Konten. `support` ist eine reine Markierung ohne eigenes Abzeichen.
 */
window.SpioniroPlayerIdentity = (function () {
  'use strict';

  const BADGE_META = {
    verified:  { label: 'Verifiziert', text: '✓', className: 'spi-badge-verified' },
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

  // opts.profile: vollständige Anzeige (Profilansicht, eigenes Konto)
  function visibleBadges(input, opts) {
    const list = normalizeBadges(input);
    const staff = list.includes('developer') || list.includes('support');
    return list.filter(key => !BADGE_META[key].hidden && (key !== 'verified' || staff || (opts && opts.profile)));
  }

  function badgesHtml(input, opts) {
    return visibleBadges(input, opts).map(key => {
      const meta = BADGE_META[key];
      return `<span class="spi-badge ${meta.className}" title="${meta.label}" aria-label="${meta.label}">${meta.text}</span>`;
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
    row.querySelectorAll('.spi-add-friend').forEach(el=>el.remove());
    row.insertAdjacentHTML('beforeend',friendButton(user));
  }

  function render(user, opts) {
    opts = opts || {};
    const name = user && (user.display_name || user.player_name || user.name || user.username) || 'Anon';
    const avatar = avatarFor(user && user.avatar, user && (user.user_id || user.id || user.username || name));
    const sub = opts.showUsername && user && user.username ? ` <span class="spi-user">@${escapeHtml(user.username)}</span>` : '';
    const av = opts.avatar === false || !avatar ? '' : `<span class="spi-avatar">${avatarHtml(avatar)}</span>`;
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
      .spi-badge-verified{background:#2f9d68}
      .spi-badge-developer{background:#7c5cfc}
      [data-profile-id],.lb-row:has([data-profile-id]),.bb-lb-row:has([data-profile-id]),.casino-lb-row:has([data-profile-id]){cursor:pointer}
      [data-profile-id]:focus-visible{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:3px;border-radius:5px}
      .spi-add-friend{flex:0 0 36px!important;display:inline-grid!important;place-items:center;width:36px!important;height:36px!important;min-width:36px!important;min-height:36px!important;padding:6px!important;border:2px solid var(--c-ink,#150f2b)!important;border-radius:50%!important;background:var(--c-paper,#fff7ea)!important;color:var(--c-paper-ink,#24183f)!important;cursor:pointer;touch-action:manipulation}
      .spi-add-friend svg{width:20px;height:20px}.spi-add-friend:disabled{opacity:.55;cursor:default}
      .spi-add-friend[hidden]{display:none!important}
      .spi-add-friend:focus-visible{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:2px}
      html.soc-lazy .soc-launch{display:none!important}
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
      sc.src = '/social.js?v=18';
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

  return { render, openProfile, profileId, profileAttrs, decorate, decorateLobby, friendButton, onlineId, badgesHtml, visibleBadges, normalizeBadges, escapeHtml, avatarFor, avatarHtml, DEFAULT_AVATAR, DEFAULT_AVATARS, mountCss };
})();
