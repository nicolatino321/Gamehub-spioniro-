/**
 * start-menu.js – Einheitliches Startmenü im UNO-Stil für alle Mehrspieler-Spiele.
 *
 *   SpioniroStartMenu.mount({
 *     into: Element | Selektor,          // Container, Karte kommt an den Anfang
 *     title, sub, art,                   // Titel, Untertitel, Bild (SVG/HTML)
 *     onCreate(), onLocal(), onJoin(code),
 *     localLabel: 'Lokal spielen', extras: [{ id, label, icon, onClick }],
 *     createLabel: 'Lobby erstellen', createIcon: 'globe',   // optional: Beschriftung/Icon des Online-Knopfs
 *     noLocal: true,                     // optional: kein zweiter Knopf (Regeln stehen in den Einstellungen)
 *     online: false,                     // optional: Solo-Spiel – kein Lobby-Knopf, keine Code-Eingabe
 *     localSub: 'Zeile 2',               // optional: kleine Zeile unter dem „Lokal“-Knopf
 *     extras: [{ id, label, sub, icon, cls, order, onClick }],   // cls: sm-accent | sm-green; order: Reihenfolge
 *     localFirst: true,                  // optional: „Lokal“-Knopf (z. B. Daily) steht vor dem Online-Knopf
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
    l.rel = 'stylesheet'; l.href = '/games/shared/start-menu.css?v=4';
    document.head.appendChild(l);
  }

  function mount(o) {
    ensureCss();
    const into = typeof o.into === 'string' ? document.querySelector(o.into) : o.into;
    if (!into) return null;
    const card = document.createElement('section');
    card.className = 'sm-card';
    card.setAttribute('aria-label', (o.title || 'Spiel') + ' starten');
    const lbl = (label, sub) => `<span class="sm-lbl">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>`;
    const online = o.online !== false;
    const extras = (o.extras || []).map(x => `<button class="sm-btn sm-extra ${esc(x.cls || '')}" type="button" id="${esc(x.id || '')}"${x.order != null ? ` style="order:${Number(x.order)}"` : ''}>${x.icon ? icon(x.icon) : ''}${lbl(x.label, x.sub)}</button>`).join('');
    card.innerHTML = `
      ${o.art ? `<div class="sm-hero" aria-hidden="true">${o.art}</div>` : ''}
      <div class="sm-title">${esc(o.title || '')}</div>
      ${o.sub ? `<div class="sm-sub">${esc(o.sub)}</div>` : ''}
      <div class="sm-actions${o.localFirst ? ' sm-local-first' : ''}${online ? '' : ' sm-solo'}">
        ${online ? `<button class="sm-btn sm-create" type="button" id="smCreate">${icon(o.createIcon || 'globe')}${esc(o.createLabel || 'Lobby erstellen')}</button>` : ''}
        ${o.noLocal ? '' : `<button class="sm-btn sm-local" type="button" id="smLocal">${icon(o.localIcon || 'users')}${lbl(o.localLabel || 'Lokal spielen', o.localSub)}</button>`}
        ${extras}
      </div>
      <div class="sm-or${online ? '' : ' sm-hidden'}">oder</div>
      <div class="sm-join${online ? '' : ' sm-hidden'}">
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
    if (!online) {   // Solo: keine Lobby-/Code-Bedienelemente
      card.querySelectorAll('.sm-or, .sm-join').forEach(el => el.remove());
    }
    const clean = v => o.codeNumeric !== false ? String(v || '').replace(/\D/g, '') : String(v || '').replace(/\s/g, '').toUpperCase();
    if (code) code.addEventListener('input', () => { const c = clean(code.value); if (c !== code.value) code.value = c; });
    const join = () => {
      const c = clean(code.value);
      if (!c) { code.focus(); code.classList.remove('sm-shake'); void code.offsetWidth; code.classList.add('sm-shake'); return; }
      o.onJoin && o.onJoin(c);
    };
    if (online) {
      card.querySelector('#smCreate').addEventListener('click', () => o.onCreate && o.onCreate());
      card.querySelector('#smJoin').addEventListener('click', join);
      code.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
    }
    if (!o.noLocal) card.querySelector('#smLocal').addEventListener('click', () => {
      if (o.onLocal) o.onLocal();
      if (setupEls.length) showSetup(true);
    });
    (o.extras || []).forEach(x => { const b = x.id && card.querySelector('#' + CSS.escape(x.id)); if (b && x.onClick) b.addEventListener('click', x.onClick); });
    back.addEventListener('click', () => { if (o.onBack) o.onBack(); showSetup(false); });

    // Beschriftung/Sichtbarkeit eines Knopfs später ändern (z. B. „Daily fortsetzen“)
    function update(id, change) {
      const b = card.querySelector('#' + CSS.escape(id)); if (!b) return;
      if (change.label != null || change.sub != null) {
        const l = b.querySelector('.sm-lbl'); const cur = { label: l.firstChild.textContent, sub: (l.querySelector('small') || {}).textContent };
        l.innerHTML = esc(change.label != null ? change.label : cur.label) + ((change.sub != null ? change.sub : cur.sub) ? `<small>${esc(change.sub != null ? change.sub : cur.sub)}</small>` : '');
      }
      if (change.hidden != null) b.classList.toggle('sm-hidden', !!change.hidden);
      if (change.cls != null) { b.classList.remove('sm-accent', 'sm-green'); if (change.cls) b.classList.add(change.cls); }
    }
    return { card, showSetup, update, reset: () => showSetup(false) };
  }

  return { mount };
})();
