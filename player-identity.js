/**
 * player-identity.js - zentraler Renderer fuer Spielername, Avatar und Badges.
 *
 * Erwartete Datenform:
 *   { user_id, username, display_name, avatar, badges }
 *
 * `badges` kommt aus user_badges(user_id, badge_type). Alte `role`-Werte werden
 * nur als Fallback interpretiert, damit bestehende Screens waehrend der
 * Migration nicht badge-los werden.
 */
window.SpioniroPlayerIdentity = (function () {
  'use strict';

  const BADGE_META = {
    verified:  { label: 'Verifiziert', text: '✓', className: 'spi-badge-verified' },
    developer: { label: 'Entwickler',  text: 'DEV', className: 'spi-badge-developer' },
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
      out.add('verified');
    }
    return Array.from(out).sort((a, b) => {
      const order = { developer: 0, verified: 1 };
      return (order[a] || 9) - (order[b] || 9);
    });
  }

  function badgesHtml(input) {
    return normalizeBadges(input).map(key => {
      const meta = BADGE_META[key];
      return `<span class="spi-badge ${meta.className}" title="${meta.label}" aria-label="${meta.label}">${meta.text}</span>`;
    }).join('');
  }

  function render(user, opts) {
    opts = opts || {};
    const name = user && (user.display_name || user.name || user.username) || 'Anon';
    const avatar = avatarFor(user && user.avatar, user && (user.user_id || user.id || user.username || name));
    const sub = opts.showUsername && user && user.username ? ` <span class="spi-user">@${escapeHtml(user.username)}</span>` : '';
    const av = opts.avatar === false || !avatar ? '' : `<span class="spi-avatar">${avatarHtml(avatar)}</span>`;
    // opts.link: Klick (auf die ganze Listenzeile) öffnet das Profil – siehe Klick-Handler unten
    const pid = opts.link && user && (user.user_id || user.id);
    const link = pid ? ` data-profile-id="${escapeHtml(pid)}"` : '';
    return `<span class="spi-identity"${link}>${av}<span class="spi-name">${escapeHtml(name)}</span>${badgesHtml(user)}${sub}</span>`;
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
      html.soc-lazy .soc-launch{display:none!important}
    `;
    document.head.appendChild(s);
  }

  // ── Profil per Klick: egal wo in der Bestenlisten-Zeile ─────────────────────
  const ROW_SEL = '.lb-row, .bb-lb-row, .casino-lb-row, [data-profile-row]';
  function profileIdAt(target) {
    if (!target || !target.closest) return null;
    if (target.closest('a[href], button, input, select, textarea, label, #spioniroSocialRoot')) return null;
    const direct = target.closest('[data-profile-id]');
    if (direct) return direct.getAttribute('data-profile-id');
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
      sc.src = '/social.js?v=14';
      sc.onload = () => window.SpioniroSocial ? resolve(window.SpioniroSocial) : reject(new Error('social'));
      sc.onerror = () => reject(new Error('social'));
      document.head.appendChild(sc);
    }).catch(err => { socialLoading = null; throw err; });
    return socialLoading;
  }
  function openProfile(userId) {
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn || !acc.isLoggedIn()) { toast('Melde dich an, um Profile anzusehen.'); return; }
    ensureSocial().then(social => social.openProfile(userId)).catch(() => toast('Profil ist gerade nicht erreichbar.'));
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', e => {
      if (e.defaultPrevented) return;
      const sel = window.getSelection && window.getSelection();
      if (sel && String(sel).length > 0) return;   // beim Markieren von Text nicht öffnen
      const id = profileIdAt(e.target);
      if (id) openProfile(id);
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountCss, { once: true });
    else mountCss();
  }

  return { render, openProfile, badgesHtml, normalizeBadges, escapeHtml, avatarFor, avatarHtml, DEFAULT_AVATAR, DEFAULT_AVATARS, mountCss };
})();
