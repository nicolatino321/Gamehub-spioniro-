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

  function hasAccess() {
    var acc = window.SpioniroAccount;
    var snap = acc && acc.getSnapshot && acc.getSnapshot();
    var role = snap && snap.role ? String(snap.role).toLowerCase() : null;
    return role === 'dev' || role === 'support';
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
    o.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483646',
      'display:flex', 'align-items:center', 'justify-content:center',
      'padding:24px', 'background:rgba(8,10,16,.92)',
      'backdrop-filter:blur(8px)', '-webkit-backdrop-filter:blur(8px)',
      'font-family:"DM Sans",system-ui,sans-serif', 'color:#ededf5'
    ].join(';');
    o.innerHTML =
      '<div style="max-width:420px;width:100%;text-align:center;background:#12121a;' +
      'border:1px solid rgba(255,255,255,.1);border-radius:18px;padding:30px 26px;' +
      'box-shadow:0 30px 90px rgba(0,0,0,.5);">' +
        '<div style="font-size:40px;line-height:1;margin-bottom:14px;">🔒</div>' +
        '<h2 style="font-family:\'Syne\',sans-serif;font-weight:800;font-size:22px;margin:0 0 10px;">Alpha-Bereich</h2>' +
        '<p style="color:#9090b8;font-size:14px;line-height:1.6;margin:0 0 20px;">' +
          'Dieses Spiel ist noch in der Alpha und nur für <strong>Dev-</strong> oder ' +
          '<strong>Support</strong>-Accounts. Bitte melde dich mit einem passenden ' +
          'Account an.</p>' +
        '<div style="display:flex;flex-direction:column;gap:10px;">' +
          '<button id="betaGuardLogin" style="padding:13px 18px;border:none;border-radius:11px;' +
            'background:linear-gradient(135deg,#7c5cfc,#fc5c8a);color:#fff;font-family:inherit;' +
            'font-weight:700;font-size:14px;cursor:pointer;">Anmelden</button>' +
          '<a href="/" style="padding:12px 18px;border-radius:11px;border:1px solid rgba(255,255,255,.14);' +
            'background:#1c1c28;color:#ededf5;text-decoration:none;font-weight:600;font-size:14px;">' +
            '← Zur Startseite</a>' +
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
