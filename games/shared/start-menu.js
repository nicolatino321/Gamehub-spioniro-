/**
 * start-menu.js – Einheitliches Startmenü im UNO-Stil für alle Mehrspieler-Spiele.
 *
 *   SpioniroStartMenu.mount({
 *     into: Element | Selektor,          // Container, Karte kommt an den Anfang
 *     title, sub, art,                   // Titel, Untertitel, Bild (SVG/HTML)
 *     onCreate(), onLocal(), onJoin(code),
 *     localLabel: 'Lokal spielen', extras: [{ id, label, icon, onClick }],
 *     codeMax: 6, codeNumeric: true, codePlaceholder,
 *     hide: [Elemente/Selektoren]        // alte Modus-Auswahl: immer ausgeblendet
 *     setup: [Elemente/Selektoren],      // lokale Einstellungen: erst nach „Lokal spielen“
 *     status: [Elemente/Selektoren],     // Fehler-/Statuszeilen: werden unten in die Karte verschoben
 *   })
 *
 * Die Knöpfe lösen die vorhandenen Abläufe des Spiels aus – die Spiellogik
 * bleibt unverändert. IDs der Knöpfe: #smCreate, #smLocal, #smCode, #smJoin
 * (für online-gate.js: „Lobby erstellen“ und „Beitreten“ nur mit Account).
 */
window.SpioniroStartMenu = (function () {
  'use strict';
  const icon = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');
  const $all = list => (list || []).flatMap(x => typeof x === 'string' ? Array.from(document.querySelectorAll(x)) : (x ? [x] : []));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function ensureCss() {
    if (document.querySelector('link[href^="/games/shared/start-menu.css"]')) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/games/shared/start-menu.css?v=1';
    document.head.appendChild(l);
  }

  function mount(o) {
    ensureCss();
    const into = typeof o.into === 'string' ? document.querySelector(o.into) : o.into;
    if (!into) return null;
    const card = document.createElement('section');
    card.className = 'sm-card';
    card.setAttribute('aria-label', (o.title || 'Spiel') + ' starten');
    const extras = (o.extras || []).map(x => `<button class="sm-btn sm-extra" type="button" id="${esc(x.id || '')}">${x.icon ? icon(x.icon) : ''}${esc(x.label)}</button>`).join('');
    card.innerHTML = `
      ${o.art ? `<div class="sm-hero" aria-hidden="true">${o.art}</div>` : ''}
      <div class="sm-title">${esc(o.title || '')}</div>
      ${o.sub ? `<div class="sm-sub">${esc(o.sub)}</div>` : ''}
      <div class="sm-actions">
        <button class="sm-btn sm-create" type="button" id="smCreate">${icon('globe')}Lobby erstellen</button>
        <button class="sm-btn sm-local" type="button" id="smLocal">${icon(o.localIcon || 'users')}${esc(o.localLabel || 'Lokal spielen')}</button>
        ${extras}
      </div>
      <div class="sm-or">— oder Code eingeben —</div>
      <div class="sm-join">
        <input class="sm-code" id="smCode" type="text" autocomplete="off" spellcheck="false" maxlength="${o.codeMax || 6}"
          ${o.codeNumeric !== false ? 'inputmode="numeric" pattern="[0-9]*"' : 'autocapitalize="characters"'} placeholder="${esc(o.codePlaceholder || 'Code')}" aria-label="Lobby-Code">
        <button class="sm-btn sm-join-btn" type="button" id="smJoin">Beitreten</button>
      </div>`;
    into.insertBefore(card, into.firstChild);

    // Zurück-Knopf über den lokalen Einstellungen
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'sm-back';
    back.innerHTML = '← Zurück zur Auswahl';
    const setupEls = $all(o.setup);
    if (setupEls[0]) setupEls[0].parentNode.insertBefore(back, setupEls[0]);

    // Statuszeilen (Fehlermeldungen beim Erstellen/Beitreten) in die Karte holen
    $all(o.status).forEach(el => { el.classList.add('sm-status'); card.appendChild(el); });
    $all(o.hide).forEach(el => el.classList.add('sm-hidden'));
    const showSetup = on => {
      card.classList.toggle('sm-hidden', on);
      back.classList.toggle('sm-hidden', !on);
      setupEls.forEach(el => el.classList.toggle('sm-hidden', !on));
      if (on) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
    };
    showSetup(false);

    const code = card.querySelector('#smCode');
    const clean = v => o.codeNumeric !== false ? String(v || '').replace(/\D/g, '') : String(v || '').replace(/\s/g, '').toUpperCase();
    code.addEventListener('input', () => { const c = clean(code.value); if (c !== code.value) code.value = c; });
    const join = () => {
      const c = clean(code.value);
      if (!c) { code.focus(); code.classList.remove('sm-shake'); void code.offsetWidth; code.classList.add('sm-shake'); return; }
      o.onJoin && o.onJoin(c);
    };
    card.querySelector('#smCreate').addEventListener('click', () => o.onCreate && o.onCreate());
    card.querySelector('#smJoin').addEventListener('click', join);
    code.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
    card.querySelector('#smLocal').addEventListener('click', () => {
      if (o.onLocal) o.onLocal();
      if (setupEls.length) showSetup(true);
    });
    (o.extras || []).forEach(x => { const b = x.id && card.querySelector('#' + CSS.escape(x.id)); if (b && x.onClick) b.addEventListener('click', x.onClick); });
    back.addEventListener('click', () => { if (o.onBack) o.onBack(); showSetup(false); });

    return { card, showSetup, reset: () => showSetup(false) };
  }

  return { mount };
})();
