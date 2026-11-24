/**
 * page-chrome.js – Einheitlicher Seitenrahmen für alle Spielseiten (wird von cartoon.js geladen).
 *
 *   • Zurück-Button immer oben links in der Fensterecke,
 *   • Freundesliste und Einstellungen immer oben rechts in derselben Reihenfolge,
 *   unabhängig von der Breite des mittleren Spielbereichs.
 *
 * Die vorhandenen Elemente der Spiele werden nicht neu gebaut, sondern in zwei feste Leisten
 * (#spChromeL / #spChromeR) verschoben; ihre Klick-Logik bleibt erhalten. An der alten Stelle bleibt
 * ein Platzhalter, damit die Kopfzeile nicht zusammenfällt. Ist der Platzhalter unsichtbar
 * (z. B. weil das Spiel seine Kopfzeile während einer Runde ausblendet), wird auch der Knopf
 * ausgeblendet. Seiten ohne eigenen Einstellungs-Knopf bekommen einen, der die gemeinsamen
 * Einstellungen (Tab „Spiel“ mit Regeln und allgemeinen Optionen) öffnet.
 *
 * Abschalten pro Seite: <html data-sp-chrome="off">. Regeln für den Tab „Spiel“: Element mit
 * [data-sp-rules] (wird kopiert) oder SpioniroChrome.setRules(htmlOderElement).
 */
(function () {
  'use strict';
  if (window.SpioniroChrome) return;
  const root = document.documentElement;
  const isHub = () => location.pathname === '/' || location.pathname === '/index.html' || location.pathname.startsWith('/admin') || !!document.getElementById('hubOverlay');
  const BACK_SEL = ['#backLink', '#backBtn', '#btnBackTop', '.casino-back-btn', 'header a.back', '.topbar a.back', 'a.back-btn', 'button.back-btn', 'header a[aria-label^="Zurück"]', '.topbar a[aria-label^="Zurück"]', 'a.back'];
  const SET_SEL = ['#settingsBtn', '#btnSettings', '#btnMenu'];
  let left = null, right = null, rules = null, gear = null, scheduled = false;
  const moved = [];   // { el, ph }

  function firstIn(list, scope) {
    for (const s of list) {
      const el = (scope || document).querySelector(s);
      if (el && !el.closest('#spChromeL, #spChromeR, .c-modal, [role="dialog"], .sa-overlay')) return el;
    }
    return null;
  }
  function placeholder(el, side) {
    const ph = document.createElement('span');
    ph.className = 'sp-chrome-ph sp-chrome-ph--' + side;
    ph.setAttribute('aria-hidden', 'true');
    el.parentNode.insertBefore(ph, el);
    return ph;
  }
  function adopt(el, into, side, prepend) {
    if (!el || el.closest('#spChromeL, #spChromeR')) return;
    const ph = el.parentNode && el.parentNode !== document.body ? placeholder(el, side) : null;
    el.classList.add('sp-chrome-item');
    if (prepend) into.insertBefore(el, into.firstChild); else into.appendChild(el);
    moved.push({ el, ph });
  }
  // Knopf nur zeigen, wenn seine alte Stelle sichtbar ist (Bildschirmwechsel der Spiele).
  function sync() {
    scheduled = false;
    const vw = window.innerWidth;
    for (const m of moved) {
      if (!m.ph) continue;
      if (!m.ph.isConnected) { m.el.classList.remove('sp-chrome-off'); continue; }
      const shown = m.ph.getClientRects().length > 0 && !m.ph.closest('[hidden]');
      if (m.el.classList.contains('sp-chrome-off') !== !shown) m.el.classList.toggle('sp-chrome-off', !shown);
      m.prevWidth = m.ph.style.width;
      m.ph.style.width = '0px';
      m.target = '0px';
    }
    const anyRight = Array.from(right ? right.children : []).some(c => !c.classList.contains('sp-chrome-off') && !c.hidden);
    if (right) right.classList.toggle('sp-chrome-empty', !anyRight);
    // Platzhalter nur dort aufweiten, wo die feste Leiste die Kopfzeile tatsächlich überdeckt (meist am Handy),
    // und je Kopfzeile nur einmal – mit der echten Breite der Leiste.
    const widthOf = el => (el && el.getClientRects().length ? Math.ceil(el.getBoundingClientRect().width) : 0);
    // Die Freunde-Schaltfläche (social.js) kommt erst nach dem Laden dazu: ihre Breite gleich mit reservieren,
    // damit sich die Kopfzeile später nicht verschiebt.
    const socialPending = right && !right.querySelector('.soc-launch') && !!document.querySelector('script[src*="social.js"]');
    const lw = widthOf(left), rw = widthOf(right) + (socialPending ? (window.innerWidth <= 400 ? 48 : 96) + 10 : 0), done = new Set();
    for (const m of moved) {
      if (!m.ph || !m.ph.isConnected || m.el.classList.contains('sp-chrome-off')) continue;
      const isLeft = m.ph.classList.contains('sp-chrome-ph--l');
      const key = (isLeft ? 'l' : 'r');
      const host = m.ph.parentElement;
      if (done.has(key + '|' + (host && host.closest('header, .topbar, [class*="topbar"], [class*="header"]') ? 'h' : 'x'))) continue;
      const r = m.ph.getBoundingClientRect();
      const reach = isLeft ? r.left < lw + 24 : vw - r.right < rw + 24;
      if (!reach) continue;
      m.target = Math.max(0, Math.round(isLeft ? lw + 16 - r.left : rw + 16 - (vw - r.right))) + 'px';
      done.add(key + '|' + (host && host.closest('header, .topbar, [class*="topbar"], [class*="header"]') ? 'h' : 'x'));
    }
    for (const m of moved) if (m.ph && m.target != null) m.ph.style.width = m.target;
    queueFit();
  }
  // Kopfleiste ohne Kante: die gestylte Leiste hinter dem Zurück-Knopf (Hintergrund, Linie, Schatten) wird durchsichtig.
  function plainBar(ph) {
    if (!ph || !ph.isConnected) return;
    let n = ph.parentElement;
    for (let i = 0; i < 4 && n && n !== document.body; i++, n = n.parentElement) {
      if (n.classList.contains('sp-bar-plain')) return;
      const cs = getComputedStyle(n), r = n.getBoundingClientRect();
      if (r.height > 150) break;
      const bg = cs.backgroundColor, hasBg = bg && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(bg);
      const hasLine = parseFloat(cs.borderBottomWidth) > 0 && cs.borderBottomStyle !== 'none';
      if (hasBg || hasLine || (cs.boxShadow && cs.boxShadow !== 'none')) { n.classList.add('sp-bar-plain'); return; }
    }
  }
  function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(sync); } }
  const watched = new WeakSet();
  let ancestorObserver = null;
  function observeAncestors() {
    if (!ancestorObserver) ancestorObserver = new MutationObserver(schedule);
    for (const m of moved) {
      // Ab dem Elternelement: Breitenänderungen am Platzhalter selbst dürfen sync() nicht erneut auslösen.
      for (let n = m.ph && m.ph.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        if (watched.has(n)) continue;
        watched.add(n);
        ancestorObserver.observe(n, { attributes: true, attributeFilter: ['class', 'hidden', 'style', 'open'] });
      }
    }
  }

  // Startseite mittig: die sichtbare Startkarte wird vertikal im Fenster zentriert (CSS-Eigenschaft translate,
  // unabhängig von den Animationen der Karte). Zu hohe Karten und gescrollte Seiten bleiben unverändert.
  const vis = e => !!e && e.getClientRects().length > 0;
  let cardEl = null, centerQueued = false, cardWatch = null;
  function findStartCard() {
    const c = Array.from(document.querySelectorAll('.sm-card')).find(vis);
    if (c) return c;
    const anchor = ['#smCreate', '#smLocal'].map(q => document.querySelector(q)).find(vis)
      || Array.from(document.querySelectorAll('button')).find(b => vis(b) && /^(Lobby|Raum) erstellen/.test(b.textContent.trim()));
    if (!anchor) return null;
    // Erster Vorfahre mit Kartenrahmen (Rand + Rundung), der nicht das ganze Fenster füllt.
    for (let n = anchor.parentElement, i = 0; n && n !== document.body && i < 8; n = n.parentElement, i++) {
      const cs = getComputedStyle(n), r = n.getBoundingClientRect();
      if (r.height > window.innerHeight * 0.95) break;
      if (parseFloat(cs.borderTopWidth) >= 2 && parseFloat(cs.borderTopLeftRadius) >= 12) return n;
    }
    return null;
  }
  // Natürliche Position (ohne translate und ohne Einblend-Animation): offsetTop ignoriert Transformationen.
  function naturalTop(el) { let t = 0; for (let n = el; n; n = n.offsetParent) t += n.offsetTop; return t - window.scrollY; }
  function centerStart() {
    centerQueued = false;
    const c = findStartCard(), root = document.documentElement;
    if (cardEl && cardEl !== c) cardEl.style.translate = '';
    cardEl = c;
    // Hub-Hintergrund (Muster, Deko) nur auf der Startseite eines Spiels, nicht im Spiel/Lobby (Wunsch 2026-11)
    root.classList.toggle('sp-home', !!c);
    if (!c) { root.classList.remove('sp-start-fit'); return; }
    const cur = parseFloat((c.style.translate || '0 0').split(' ')[1]) || 0;
    const h = c.offsetHeight, minTop = 76;
    // Passt die Karte ins Fenster: mittig setzen und Scrollen sperren (kein Wackeln, kein Wegscrollen).
    const fits = h <= window.innerHeight - 2 * minTop;
    root.classList.toggle('sp-start-fit', fits);
    if (!fits) { if (cur) c.style.translate = ''; return; }
    const dy = Math.round((window.innerHeight - h) / 2 - (naturalTop(c)));
    // Nur schreiben, wenn sich der Wert wirklich ändert (sonst Rückkopplung mit dem Beobachter).
    if (dy !== cur) c.style.translate = dy ? '0 ' + dy + 'px' : '';
  }
  function queueCenter() { if (!centerQueued) { centerQueued = true; requestAnimationFrame(centerStart); } }
  function watchStartCard() {
    if (!cardWatch) cardWatch = new MutationObserver(queueCenter);
    const anchors = Array.from(document.querySelectorAll('.sm-card, #smCreate, #smLocal'));
    for (const a of anchors) for (let n = a.parentElement; n && n !== document.documentElement; n = n.parentElement) {
      if (watched.has(n) || n === cardEl) continue;
      watched.add(n);
      cardWatch.observe(n, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
    }
    window.addEventListener('resize', queueCenter);
    if (window.ResizeObserver) { const ro = new ResizeObserver(queueCenter); anchors.forEach(a => ro.observe(a)); }
    queueCenter();
  }

  // Spielname oben: nie abschneiden und nie von den festen Knöpfen überdecken – bei Platzmangel etwas kleiner schreiben.
  const TITLE_SEL = 'h1, .brand, .title, .game-title, .casino-title, .topbar .name, [class*="topbar"] [class*="title"], [class*="topbar"] [class*="brand"], header [class*="title"], header [class*="brand"]';
  function fitTitles() {
    const rights = right ? Array.from(right.children).filter(vis).map(e => e.getBoundingClientRect().left) : [];
    const limit = (rights.length ? Math.min.apply(null, rights) : window.innerWidth) - 8;
    for (const el of document.querySelectorAll(TITLE_SEL)) {
      if (!vis(el) || !el.textContent.trim() || el.closest('.sm-card, dialog, .c-modal, [role="dialog"], .overlay, #spChromeL, #spChromeR')) continue;
      if (el.getBoundingClientRect().top > 100) continue;
      if (el.style.fontSize) el.style.fontSize = '';
      // Abschneiden mit „…“ aufheben: der Text darf bis zu den festen Knöpfen reichen.
      if (el.scrollWidth > el.clientWidth + 1 && /hidden|clip/.test(getComputedStyle(el).overflowX)) { el.style.overflow = 'visible'; el.style.textOverflow = 'clip'; }
      const rg = document.createRange(); rg.selectNodeContents(el);
      const tr = rg.getBoundingClientRect();
      let scale = 1;
      if (tr.right > limit && tr.left < limit) scale = Math.max(40, limit - tr.left) / tr.width;
      if (scale < 0.995) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * Math.max(0.7, scale)).toFixed(1) + 'px';
    }
  }
  let fitQueued = false;
  function queueFit() { if (!fitQueued) { fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTitles(); }); } }
  window.addEventListener('resize', queueFit);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(queueFit);

  function genericSettings() {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'spChromeSettings';
    b.className = 'sp-chrome-btn';
    b.setAttribute('aria-label', 'Einstellungen und Spielregeln');
    b.title = 'Einstellungen';
    b.innerHTML = window.SpioniroIcons ? window.SpioniroIcons.svg('gear') : '⚙';
    b.addEventListener('click', () => {
      const ui = window.SpioniroAccountUI;
      if (ui && ui.openSettings) ui.openSettings('spiel');
    });
    return b;
  }

  function dockSocial() {
    const launch = document.querySelector('.soc-launch');
    if (launch && right && !launch.closest('#spChromeR')) {
      launch.classList.add('soc-docked', 'sp-chrome-item');
      right.insertBefore(launch, right.firstChild);
    }
  }

  // Spielname suchen – nur in der Kopfzeile des Spiels (gleiche Leiste wie der Zurück-Knopf), nie in der Freundesliste
  // (deren „Freunde“-Kopf liegt eingeklappt außerhalb des Bildschirms; wurde er übernommen, fand social.js seinen
  // Untertitel nicht mehr → „Cannot set properties of null“). Nichts außerhalb des sichtbaren Bereichs.
  function findTitle(backPh) {
    let bar = null;
    if (backPh) { bar = backPh.parentElement; for (let i = 0; bar && i < 2 && bar.parentElement && bar.parentElement !== document.body; i++) { if (/header|topbar|bar|head/i.test(bar.className + ' ' + bar.tagName)) break; bar = bar.parentElement; } }
    for (const el of document.querySelectorAll(TITLE_SEL)) {
      if (!vis(el) || el.closest('.sm-card, dialog, .c-modal, [role="dialog"], .overlay, #spChromeL, #spChromeR, #spioniroSocialRoot, .soc-panel, .soc-launch, [class^="soc-"], [class*=" soc-"]')) continue;
      if (bar && !bar.contains(el)) continue;
      if (el.querySelector('button, input, select, a[href]') || el.closest('button, a[href]')) continue;
      const t = el.textContent.replace(/\s+/g, ' ').trim(), r = el.getBoundingClientRect();
      if (t.length < 2 || t.length > 40 || r.top > 90 || r.width === 0 || r.right <= 0 || r.left >= window.innerWidth) continue;
      return el;
    }
    return null;
  }
  function mount() {
    if (left || isHub() || root.dataset.spChrome === 'off' || !document.body) return;
    left = document.createElement('nav');
    left.id = 'spChromeL'; left.className = 'sp-chrome sp-chrome--l'; left.setAttribute('aria-label', 'Zurück');
    right = document.createElement('div');
    right.id = 'spChromeR'; right.className = 'sp-chrome sp-chrome--r'; right.setAttribute('role', 'toolbar'); right.setAttribute('aria-label', 'Freunde und Einstellungen');
    document.body.append(left, right);
    root.classList.add('sp-has-chrome');

    const back = firstIn(BACK_SEL);
    if (back) {
      const label = (back.getAttribute('aria-label') || back.textContent.replace(/[←‹<]/g, '').replace(/\s+/g, ' ').trim() || 'Zurück');
      back.setAttribute('aria-label', label);
      back.title = label;
      if (window.SpioniroIcons) back.innerHTML = window.SpioniroIcons.svg('back');
      back.classList.add('sp-chrome-back');
      adopt(back, left, 'l');
    }
    // Spielname einheitlich oben links neben dem Zurück-Knopf, überall gleich groß (Wunsch 2026-11; vorher teils mittig)
    const backEntry = back ? moved.find(m => m.el === back) : null;
    const title = findTitle(backEntry && backEntry.ph);
    if (title) { title.classList.add('sp-chrome-title'); adopt(title, left, 'l'); }
    const set = firstIn(SET_SEL);
    if (set) {
      if (!set.getAttribute('aria-label')) set.setAttribute('aria-label', set.title || 'Einstellungen');
      // Einheitlich das Zahnrad; Badges (z. B. Zähler) bleiben erhalten.
      if (window.SpioniroIcons) { const badges = set.querySelectorAll('[class*="badge"], [class*="count"]'); set.innerHTML = window.SpioniroIcons.svg('gear'); badges.forEach(n => set.appendChild(n)); }
      set.classList.add('sp-chrome-btn');
      adopt(set, right, 'r');
    } else {
      gear = genericSettings();
      right.appendChild(gear);
    }
    // Zusätzliche Knöpfe mit data-sp-dock (z. B. Bestenliste bei 2048/Block Boom) dockt die rechte Leiste vorne an
    document.querySelectorAll('[data-sp-dock]').forEach(el => { el.classList.add('sp-chrome-btn'); adopt(el, right, 'r', true); });
    // Casino: das ☰-Menü (Handy-Format, casino-chrome.js) gehört ebenfalls in die rechte Leiste.
    const casinoMenu = document.querySelector('.casino-menu-btn');
    if (casinoMenu) adopt(casinoMenu, right, 'r');
    moved.forEach(m => plainBar(m.ph));
    dockSocial();
    sync();
    watchStartCard();
    // Nur die Vorfahren der Platzhalter beobachten: deren Klassen/Stil entscheiden über die Sichtbarkeit.
    // (Kein Beobachter auf der ganzen Seite – Spiele ändern Stile teils in jedem Frame.)
    observeAncestors();
    new MutationObserver(muts => {
      for (const m of muts) for (const n of m.addedNodes) if (n.nodeType === 1 && n.classList.contains('soc-launch')) dockSocial();
    }).observe(document.body, { childList: true });
    // Startkarte wird von den Spielen erst nach dem Laden eingesetzt: sofort zentrieren (vor dem ersten Zeichnen),
    // damit sie nicht nachträglich springt.
    new MutationObserver(muts => {
      for (const m of muts) for (const n of m.addedNodes) {
        if (n.nodeType === 1 && (n.matches('.sm-card') || n.querySelector('.sm-card, #smCreate'))) { watchStartCard(); return; }
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', schedule);
    // Spiele, die ihre Kopfzeile oder Menüs erst später rendern, holen den Rahmen nach.
    const late = () => {
      if (!moved.some(m => m.el.classList.contains('sp-chrome-back'))) {
        const b = firstIn(BACK_SEL);
        if (b) { b.setAttribute('aria-label', b.getAttribute('aria-label') || 'Zurück'); if (window.SpioniroIcons) b.innerHTML = window.SpioniroIcons.svg('back'); b.classList.add('sp-chrome-back'); adopt(b, left, 'l'); }
      }
      const menu = document.querySelector('.casino-menu-btn');
      if (menu && !menu.closest('#spChromeR')) adopt(menu, right, 'r');
      moved.forEach(m => plainBar(m.ph));
      dockSocial(); observeAncestors(); watchStartCard(); schedule();
    };
    setTimeout(late, 300); setTimeout(late, 1500); setTimeout(queueCenter, 3000);
  }

  function getRules() {
    if (rules) return typeof rules === 'string' ? rules : rules.innerHTML;
    const el = document.querySelector('[data-sp-rules]');
    return el ? el.innerHTML : '';
  }

  window.SpioniroChrome = {
    setRules(v) { rules = v || null; },
    getRules,
    gameTitle() {
      const t = document.querySelector('[data-sp-title]') || document.querySelector('.topbar .brand, header .brand, .topbar h1, header h1');
      // Spielname aus scripts/seo-sync.mjs (<meta name="spioniro-game">) – der <title> ist für Suchmaschinen formuliert
      const meta = document.querySelector('meta[name="spioniro-game"]');
      return (t && t.textContent.trim()) || (meta && meta.content.trim()) || document.title.replace(/\s*(?:[–|·]|\s-\s).*$/, '').trim();
    },
    sync: schedule,
  };
  // Zittern am Unterrand vermeiden: Heben sich Knöpfe beim Hover (transform), liegt der Zeiger am unteren Rand plötzlich
  // nicht mehr darauf, der Knopf fällt zurück, hebt sich wieder … Solange ein Knopf wirklich angehoben ist, bekommt er
  // eine unsichtbare, mitwandernde Trefferfläche (Pseudo-Element, nur wo ::before/::after frei sind; siehe page-chrome.css).
  (function stabilizeHover() {
    if (!window.matchMedia || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    const SKIP = '.sm-btn, .sp-chrome-back, .sp-chrome-btn, .soc-launch';   // haben schon eine feste CSS-Lösung
    const LIFT = '.casino-icon-btn, .casino-btn, .casino-back-btn, .icon-btn, .bb-icon-btn, .g2-icon-btn, .key';
    let cur = null;
    document.addEventListener('pointerover', e => {
      // Nur die nachweislich zitternden Knopfarten (Casino, Symbol-Knöpfe, Wordle-Tasten); breiter eingesetzt vergrößerte
      // die Zusatzfläche den scrollbaren Bereich und löste in Lobbys Layout-Wackeln aus.
      const el = e.target.closest && e.target.closest(LIFT);
      if (!el || el === cur || el.disabled || el.matches(SKIP)) return;
      cur = el;
      requestAnimationFrame(() => {
        if (cur !== el || !el.matches(':hover')) return;
        if (getComputedStyle(el).transform === 'none') return;   // hebt sich nicht → nichts zu tun (und kein Bezugsrahmen)
        const side = getComputedStyle(el, '::before').content === 'none' ? 'b' : (getComputedStyle(el, '::after').content === 'none' ? 'a' : '');
        if (side) el.classList.add('sp-hit-' + side);
      });
    }, true);
    document.addEventListener('pointerout', e => {
      const el = e.target.closest && e.target.closest('.sp-hit-a, .sp-hit-b');
      if (el && !el.contains(e.relatedTarget)) { el.classList.remove('sp-hit-a', 'sp-hit-b'); if (cur === el) cur = null; }
    }, true);
  })();

  // Codefelder ohne <button> (z. B. <div class="code-badge">) per Tastatur bedienbar machen.
  function enhanceCodes() {
    document.querySelectorAll('.room-code, .code-badge, [data-sp-copy]').forEach(el => {
      if (el.tagName === 'BUTTON' || el.dataset.spCodeReady) return;
      el.dataset.spCodeReady = '1';
      el.setAttribute('role', 'button'); el.tabIndex = 0;
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', 'Lobbycode kopieren');
      el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); } });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', enhanceCodes, { once: true }); else enhanceCodes();
  // Lobbycode-Knöpfe: einheitliches Kopier-Symbol (CSS) und kurze sichtbare Bestätigung nach dem Klick.
  // Das Kopieren selbst übernimmt weiterhin das jeweilige Spiel.
  document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('.room-code, .code-badge, [data-sp-copy]');
    if (!btn) return;
    btn.classList.remove('sp-copied'); void btn.offsetWidth; btn.classList.add('sp-copied');
    clearTimeout(btn._spCopyT); btn._spCopyT = setTimeout(() => btn.classList.remove('sp-copied'), 1600);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true }); else mount();
})();
