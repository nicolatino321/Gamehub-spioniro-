/**
 * beta-guard.js – Zugangsschutz für Beta-/Alpha-Spiele.
 *
 * Bindet man dieses Script in ein Spiel ein (NACH account.js + account-ui.js),
 * blendet es eine Vollbild-Sperre ein, solange der angemeldete Account nicht die
 * Rolle 'dev' oder 'support' hat. Damit lassen sich die Beta-Spiele auch per
 * Direkt-Link nicht mehr ohne passenden Account öffnen.
 *
 * Wichtig: Wegen des optimistischen Auto-Logins (Cache zuerst, Server-Refresh
 * danach) wird NICHT sofort gesperrt. Wir warten kurz, bis der Account-Status
 * feststeht – sonst würden eingeloggte Dev/Support-Nutzer fälschlich für einen
 * Sekundenbruchteil ausgesperrt.
 */
(function () {
  'use strict';

  // Erlaubte Rollen: standardmäßig dev + support; ein Spiel kann sie per <script data-roles="dev,support,verified"> erweitern.
  var thisScript = document.currentScript;
  var ROLES = ((thisScript && thisScript.getAttribute('data-roles')) || 'dev,support').toLowerCase().split(',').map(function (r) { return r.trim(); }).filter(Boolean);
  var VERIFIED_ONLY = ROLES.indexOf('verified') >= 0;
  // Testmodus (nur lokal, mit Attrappe statt echtem Anbieter): kein Zugangsschutz nötig
  function localMock() {
    try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && new URLSearchParams(location.search).get('mock') === '1'; } catch (_) { return false; }
  }

  function hasAccess() {
    if (localMock()) return true;
    var acc = window.SpioniroAccount;
    var snap = acc && acc.getSnapshot && acc.getSnapshot();
    var role = snap && snap.role ? String(snap.role).toLowerCase() : null;
    return !!role && ROLES.indexOf(role) >= 0;
  }

  // Hat der Browser überhaupt gespeicherte Anmeldedaten? Dann lohnt das Warten
  // auf den (Auto-)Login, bevor wir sperren.
  function hasStoredCreds() {
    try {
      return !!(localStorage.getItem('spioniroAccountUsername') &&
                localStorage.getItem('spioniroAccountCode'));
    } catch (_) { return false; }
  }

  var overlayEl = null;

  function buildOverlay() {
    if (overlayEl) return overlayEl;
    var o = document.createElement('div');
    o.id = 'betaGuardOverlay';
    o.setAttribute('role', 'dialog');
    o.setAttribute('aria-modal', 'true');
    o.className = 'c-modal is-open';
    o.style.cssText = 'z-index:2147483646';
    o.innerHTML =
      '<div class="c-modal-box c-panel" style="max-width:420px;padding:28px 24px;text-align:center">' +
        '<div style="display:grid;place-items:center;width:64px;height:64px;margin:0 auto 12px;border:3px solid var(--c-ink);border-radius:20px;' +
          'background:var(--c-yellow);color:var(--c-ink);box-shadow:var(--c-shadow-sm);font-size:32px"><i data-ic="lock"></i></div>' +
        '<h2 style="font:700 24px var(--c-font-display);margin:0 0 8px">' + (VERIFIED_ONLY ? 'Beta-Bereich' : 'Alpha-Bereich') + '</h2>' +
        '<p style="color:var(--c-muted);font-size:15px;font-weight:700;line-height:1.5;margin:0 0 20px">' +
          (VERIFIED_ONLY ? 'Dieses Spiel ist noch in der Beta und vorerst nur für verifizierte Accounts.' : 'Dieses Spiel ist noch in der Alpha und nur für Dev- oder Support-Accounts.') + '</p>' +
        '<div style="display:grid;gap:12px">' +
          '<button id="betaGuardLogin" class="c-btn c-btn--primary c-btn--block" type="button">Anmelden</button>' +
          '<a href="/" class="c-btn c-btn--ghost c-btn--block"><i data-ic="back"></i> Zur Startseite</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(o);
    var btn = o.querySelector('#betaGuardLogin');
    if (btn) btn.addEventListener('click', function () {
      if (window.SpioniroAccountUI && window.SpioniroAccountUI.open) window.SpioniroAccountUI.open();
      else if (window.SpioniroAccountUI && window.SpioniroAccountUI.openLogin) window.SpioniroAccountUI.openLogin();
    });
    overlayEl = o;
    return o;
  }

  function showLock() {
    buildOverlay().style.display = 'flex';
    document.documentElement.style.overflow = 'hidden';
  }
  function hideLock() {
    if (overlayEl) overlayEl.style.display = 'none';
    document.documentElement.style.overflow = '';
  }

  function evaluate() {
    if (hasAccess()) { hideLock(); return; }
    showLock();
  }

  function start() {
    // Reagiere auf jede Account-Änderung (Login/Logout/Server-Refresh).
    if (window.SpioniroAccount && window.SpioniroAccount.onChange) {
      window.SpioniroAccount.onChange(evaluate);
    }
    // Erst-Auswertung: Wenn Creds gespeichert sind, dem Auto-Login etwas Zeit
    // geben, bevor wir sperren (kein Flackern für echte Dev/Support-Nutzer).
    if (hasAccess()) { hideLock(); return; }
    if (hasStoredCreds()) {
      var tries = 0;
      var iv = setInterval(function () {
        tries++;
        if (hasAccess()) { hideLock(); clearInterval(iv); return; }
        if (tries >= 25) { clearInterval(iv); evaluate(); }   // ~5s Maximum
      }, 200);
    } else {
      // Keine Anmeldedaten → sofort sperren.
      evaluate();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
