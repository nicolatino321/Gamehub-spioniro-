/**
 * ban-ui.js – Oberfläche zum Bann-System (Server: supabase/schema/77_account_bans.sql).
 *
 * Wird von account.js erst nachgeladen, wenn der Account einen Bann hat – normale Spieler laden das nie.
 *   • Namensbann  → Vollbild „Name ändern“: Der Name ist nicht zulässig, bis er geändert ist, ist der Account
 *                    nicht benutzbar. Die Seite dahinter ist gesperrt (inert), Eingabe + „Name ändern“, „Abmelden“.
 *   • Sperre      → Vollbild „Account gesperrt“ mit Grund, „Erneut prüfen“ und „Abmelden“.
 *   • Bestenlisten-Bann → kleiner, wegklickbarer Hinweis (Rekorde gelöscht, keine Wertung).
 * Der Zustand kommt aus SpioniroAccount.getBan(); beim Aufheben (Name geändert, Admin entsperrt) verschwindet
 * der Bildschirm von selbst. Die eigentliche Sperre erzwingt der Server – dieser Bildschirm erklärt sie nur.
 */
window.SpioniroBanUI = (function () {
  'use strict';
  const A = () => window.SpioniroAccount;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let root = null, sig = '', note = null, inerted = [];

  function css() {
    if (document.getElementById('bn-css')) return;
    const s = document.createElement('style');
    s.id = 'bn-css';
    s.textContent = `
      .bn-overlay{--k:var(--c-ink,#150f2b);position:fixed;inset:0;z-index:2147483000;display:flex;overflow-y:auto;overscroll-behavior:contain;
        background:rgba(12,6,30,.86);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);
        padding:calc(env(safe-area-inset-top,0px) + 16px) 16px calc(env(safe-area-inset-bottom,0px) + 16px);
        font-family:var(--c-font,'Nunito',system-ui,sans-serif);color:var(--c-text,#fff7ea);animation:bnIn .25s ease-out both}
      .bn-box{margin:auto;width:100%;max-width:440px;padding:22px 20px 20px;text-align:center;
        background:var(--c-surface,#3d2f73);border:4px solid var(--k);border-radius:26px;box-shadow:0 8px 0 var(--k),0 24px 48px -16px rgba(8,4,24,.6);
        animation:bnPop .4s cubic-bezier(.34,1.56,.64,1) both}
      .bn-icon{display:grid;place-items:center;width:64px;height:64px;margin:0 auto 10px;border:4px solid var(--k);border-radius:50%;
        background:var(--c-yellow,#ffd23f);color:#3a2600;box-shadow:0 4px 0 var(--k);font:700 34px/1 var(--c-font-display,'Fredoka',sans-serif)}
      .bn-icon svg{width:34px;height:34px}
      .bn-locked .bn-icon{background:var(--c-red,#ff4d5e);color:#fff}
      .bn-box h2{margin:0 0 8px;font:700 28px/1.1 var(--c-font-display,'Fredoka',sans-serif);text-shadow:0 3px 0 var(--k)}
      .bn-box p{margin:0 0 10px;font-weight:700;line-height:1.5;color:var(--c-text,#fff7ea)}
      .bn-box p b{color:var(--c-yellow,#ffd23f)}
      .bn-reason{padding:9px 12px;border:3px solid var(--k);border-radius:14px;background:var(--c-bg-2,#211a42);font-size:14px;text-align:left}
      .bn-label{display:block;margin:14px 0 6px;text-align:left;font:700 12px var(--c-font-display,'Fredoka',sans-serif);letter-spacing:.08em;text-transform:uppercase;color:var(--c-muted,#c8bdec)}
      .bn-input{width:100%;min-height:52px;padding:12px 15px;border:3px solid var(--k);border-radius:14px;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);
        font:700 18px var(--c-font,'Nunito',sans-serif);box-shadow:inset 0 3px 0 rgba(0,0,0,.08);outline:none;-webkit-appearance:none;appearance:none}
      .bn-input:focus{box-shadow:inset 0 3px 0 rgba(0,0,0,.08),0 0 0 4px color-mix(in srgb,var(--c-accent,#ff5fa2) 40%,transparent)}
      .bn-error{min-height:20px;margin:8px 0 0 !important;font-size:14px;color:#ffb3bd !important;text-align:left}
      .bn-row{display:flex;gap:10px;margin-top:10px;flex-wrap:wrap}
      .bn-btn{flex:1 1 140px;display:inline-flex;align-items:center;justify-content:center;min-height:50px;padding:0 18px;border:3px solid var(--k);border-radius:999px;cursor:pointer;
        font:700 17px var(--c-font-display,'Fredoka',sans-serif);box-shadow:0 4px 0 var(--k);touch-action:manipulation;transition:transform .2s,box-shadow .2s,opacity .15s}
      .bn-btn:active:not(:disabled){transform:translateY(3px);box-shadow:0 1px 0 var(--k)}
      .bn-btn:disabled{opacity:.55;cursor:default}
      .bn-btn.primary{background:var(--c-accent,#ff5fa2);color:var(--c-accent-ink,#2a0d1f)}
      .bn-btn.ghost{background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f)}
      .bn-btn:focus-visible,.bn-input:focus-visible{outline:3px solid var(--c-yellow,#ffd23f);outline-offset:2px}
      .bn-note{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom,0px) + 14px);z-index:2147482000;transform:translateX(-50%);display:flex;align-items:flex-start;gap:10px;
        width:min(calc(100% - 24px),460px);padding:12px 14px;border:3px solid var(--c-ink,#150f2b);border-radius:18px;background:var(--c-surface,#3d2f73);color:var(--c-text,#fff7ea);
        box-shadow:0 5px 0 var(--c-ink,#150f2b);font:700 14px/1.45 var(--c-font,'Nunito',system-ui,sans-serif);animation:bnIn .3s ease-out both}
      .bn-note span{flex:1}
      .bn-note button{flex:none;width:32px;height:32px;border:2.5px solid var(--c-ink,#150f2b);border-radius:50%;background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f);font:700 18px/1 sans-serif;cursor:pointer}
      @keyframes bnIn{from{opacity:0}to{opacity:1}}
      @keyframes bnPop{from{opacity:0;transform:translateY(16px) scale(.95)}to{opacity:1;transform:none}}
      @media (prefers-reduced-motion:reduce){.bn-overlay,.bn-box,.bn-note{animation:none}}
    `;
    document.head.appendChild(s);
  }

  // Seite hinter dem Bildschirm sperren (Tastatur + Screenreader), solange er offen ist
  function lockPage() {
    inerted = [];
    Array.prototype.forEach.call(document.body.children, el => {
      if (el === root || el === note || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      if (!el.inert) { el.inert = true; inerted.push(el); }
    });
    document.documentElement.style.overflow = 'hidden';
  }
  function unlockPage() {
    inerted.forEach(el => { el.inert = false; });
    inerted = [];
    document.documentElement.style.overflow = '';
  }
  function closeOverlay() {
    if (root) { root.remove(); root = null; }
    sig = '';
    unlockPage();
  }

  const warnIcon = () => (window.SpioniroIcons && window.SpioniroIcons.svg ? window.SpioniroIcons.svg('warning') : '') || '!';

  function nameScreen(ban) {
    const prev = ban.namePrev ? '<b>„' + esc(ban.namePrev) + '“</b>' : 'Dein Name';
    return `<div class="bn-box"><div class="bn-icon" aria-hidden="true">${warnIcon()}</div>
      <h2 id="bnTitle">Name ändern</h2>
      <p id="bnText">${ban.namePrev ? 'Dein Name ' + prev + ' ist nicht zulässig.' : 'Dein Name ist nicht zulässig.'}
        Ohne neuen Namen kannst du den Account nicht benutzen. Bis dahin heißt du <b>${esc(ban.displayName)}</b>.</p>
      ${ban.reason ? '<p class="bn-reason"><b>Hinweis:</b> ' + esc(ban.reason) + '</p>' : ''}
      <label class="bn-label" for="bnName">Neuer Name</label>
      <input class="bn-input" id="bnName" type="text" maxlength="20" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Dein neuer Name" data-autofocus>
      <p class="bn-error" id="bnError" role="alert"></p>
      <div class="bn-row"><button class="bn-btn primary" id="bnSave" type="button">Name ändern</button><button class="bn-btn ghost" id="bnLogout" type="button">Abmelden</button></div>
    </div>`;
  }
  function lockedScreen(ban) {
    return `<div class="bn-box"><div class="bn-icon" aria-hidden="true">${warnIcon()}</div>
      <h2 id="bnTitle">Account gesperrt</h2>
      <p id="bnText">Dein Account wurde gesperrt. Du kannst ihn im Moment nicht benutzen.</p>
      ${ban.reason ? '<p class="bn-reason"><b>Grund:</b> ' + esc(ban.reason) + '</p>' : ''}
      <p class="bn-error" id="bnError" role="alert"></p>
      <div class="bn-row"><button class="bn-btn ghost" id="bnRecheck" type="button">Erneut prüfen</button><button class="bn-btn primary" id="bnLogout" type="button">Abmelden</button></div>
    </div>`;
  }

  function cleanError(e) {
    return String((e && e.message) || e || 'Das hat nicht geklappt.').replace(/^error:\s*/i, '');
  }

  function wire(kind) {
    const $ = id => root.querySelector('#' + id);
    const err = msg => { $('bnError').textContent = msg || ''; };
    $('bnLogout').onclick = () => { try { A().logout(); } catch (_) {} };
    if (kind === 'locked') {
      $('bnRecheck').onclick = async () => {
        const b = $('bnRecheck'); b.disabled = true; err('');
        try { await A().login(A().getUsername(), A().getCode()); }          // klappt nur, wenn die Sperre aufgehoben ist
        catch (e) { err(/gesperrt/i.test(e.message || '') ? 'Der Account ist weiterhin gesperrt.' : cleanError(e)); }
        finally { if (b.isConnected) b.disabled = false; }
      };
      return;
    }
    const ban = A().getBan();
    const save = async () => {
      const name = $('bnName').value.trim();
      if (name.length < 2 || name.length > 20) return err('Der Name muss 2 bis 20 Zeichen lang sein.');
      if (/^player\d*$/i.test(name) || name.toLowerCase() === String(ban.namePrev || '').toLowerCase() || name.toLowerCase() === String(ban.displayName || '').toLowerCase()) {
        return err('Dieser Name ist nicht zulässig – bitte wähle einen anderen Namen.');
      }
      const b = $('bnSave'); b.disabled = true; err('');
      try { await A().changeName(name); }          // hebt den Bann auf; onChange schließt diesen Bildschirm
      catch (e) { err(cleanError(e)); }
      finally { if (b.isConnected) b.disabled = false; }
    };
    $('bnSave').onclick = save;
    $('bnName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    setTimeout(() => { try { $('bnName').focus(); } catch (_) {} }, 60);
  }

  function showBlocking(kind, ban) {
    css();
    const s = kind + '|' + ban.reason + '|' + ban.namePrev + '|' + ban.displayName;
    if (root && s === sig) return;                    // nichts geändert → Eingabe nicht überschreiben
    closeOverlay(); hideNote();
    sig = s;
    root = document.createElement('div');
    root.className = 'bn-overlay bn-' + kind;
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'bnTitle');
    root.setAttribute('aria-describedby', 'bnText');
    root.innerHTML = kind === 'locked' ? lockedScreen(ban) : nameScreen(ban);
    document.body.appendChild(root);
    lockPage();
    wire(kind);
  }

  // Bestenlisten-Bann: ein Hinweis, der pro Sitzung einmal erscheint und sich wegklicken lässt
  function hideNote() { if (note) { note.remove(); note = null; } }
  function showNote(ban) {
    const key = 'spioniroBanLbSeen:' + (A().getUsername() || '');
    try { if (sessionStorage.getItem(key)) return; } catch (_) {}
    if (note) return;
    css();
    note = document.createElement('div');
    note.className = 'bn-note';
    note.setAttribute('role', 'status');
    note.innerHTML = '<span><b>Bestenlisten-Sperre:</b> Du wirst in keiner Bestenliste mehr gezeigt, deine Rekorde wurden gelöscht und neue Ergebnisse zählen nicht.' +
      (ban.reason ? ' Hinweis: ' + esc(ban.reason) : '') + '</span><button type="button" aria-label="Hinweis schließen">×</button>';
    note.querySelector('button').onclick = () => { try { sessionStorage.setItem(key, '1'); } catch (_) {} hideNote(); };
    document.body.appendChild(note);
  }

  function render() {
    if (!A() || !document.body) return;
    const ban = A().getBan();
    if (ban.locked) showBlocking('locked', ban);
    else if (ban.name) showBlocking('name', ban);
    else {
      closeOverlay();
      if (ban.leaderboard) showNote(ban); else hideNote();
    }
  }

  function init() {
    if (!A()) return;
    A().onChange(render);       // ruft render() auch sofort einmal auf
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  return { render };
})();
