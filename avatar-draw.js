/**
 * avatar-draw.js – Profilbild selbst malen (nur mit Account).
 *
 *   SpioniroAvatarDraw.open({ onSaved })
 *
 * Zeichenfläche mit Pointer Events (Finger, Stift, Maus), Farben, Pinselgrößen,
 * Radierer, Rückgängig, Löschen, Live-Vorschau (rund, wie überall) und Speichern
 * als kleines Bild (256×256 WebP, Fallback PNG – Safari kann kein WebP
 * exportieren; notfalls verkleinert, bis es unter 64 KB passt).
 * Striche werden als Aktionsliste gehalten (Rückgängig = neu zeichnen), damit
 * auf dem iPad keine großen Pixel-Snapshots im Speicher liegen.
 * Lädt bei Bedarf über account-ui.js nach; nutzt SpioniroAccount.saveCustomAvatar.
 */
window.SpioniroAvatarDraw = (function () {
  'use strict';

  const RES = 512;                       // interne Auflösung der Zeichenfläche
  const MAX_B64 = 87000;                 // ≈ 64 KB Binärdaten
  const BG_DEFAULT = '#fff7ea';
  const COLORS = ['#150f2b', '#ffffff', '#ff4d5e', '#ff8f3d', '#ffd23f', '#3ddc84', '#2ee6c9', '#3fa7ff', '#9b6bff', '#ff5fa2', '#8b5a2b', '#f2c6a0', '#7a7a8c', '#1f7a4d'];
  const SIZES = [['S', 6], ['M', 14], ['L', 28], ['XL', 52]];
  const A = () => window.SpioniroAccount;
  const icon = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');

  let root = null, cv = null, ctx = null, prev = null, layer = null, lctx = null;
  let actions = [], current = null, opts = {};
  let color = COLORS[0], size = SIZES[1][1], mode = 'brush', bg = BG_DEFAULT, baseImage = null, saving = false;

  function css() {
    if (document.getElementById('sad-css')) return;
    const s = document.createElement('style');
    s.id = 'sad-css';
    s.textContent = `
      .sad{--k:var(--c-ink,#150f2b);position:fixed;inset:0;z-index:9200;display:flex;align-items:center;justify-content:center;
        padding:calc(env(safe-area-inset-top,0px) + 12px) 12px calc(env(safe-area-inset-bottom,0px) + 12px);background:rgba(12,6,30,.7);
        backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);font-family:var(--c-font,'Nunito',system-ui,sans-serif);color:var(--c-text,#fff7ea);
        -webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
      .sad[hidden]{display:none}
      .sad-box{display:grid;grid-template-columns:minmax(0,auto) 250px;gap:18px;width:min(100%,880px);max-height:100%;overflow:auto;padding:18px;
        background:var(--c-surface,#3d2f73);border:4px solid var(--k);border-radius:26px;box-shadow:0 8px 0 var(--k),0 24px 48px -16px rgba(8,4,24,.6)}
      .sad-h{grid-column:1/-1;display:flex;align-items:center;gap:10px;margin:0;font:700 24px var(--c-font-display,'Fredoka',sans-serif)}
      .sad-h .ic{width:26px;height:26px}
      .sad-h button{margin-left:auto}
      .sad-stage{position:relative;justify-self:center;width:min(100%,calc(100dvh - 210px),520px);aspect-ratio:1;border:4px solid var(--k);border-radius:22px;overflow:hidden;
        box-shadow:0 5px 0 var(--k);background:#fff;touch-action:none}
      .sad-stage canvas{display:block;width:100%;height:100%;touch-action:none;cursor:crosshair}
      .sad-ring{position:absolute;inset:0;pointer-events:none;border-radius:50%;box-shadow:0 0 0 2000px rgba(21,15,43,.18);outline:3px dashed rgba(21,15,43,.35);outline-offset:-3px}
      .sad-side{display:flex;flex-direction:column;gap:14px;min-width:0}
      .sad-lbl{margin:0 2px -6px;color:var(--c-muted,#c8bdec);font:800 11px var(--c-font,'Nunito',sans-serif);letter-spacing:.09em;text-transform:uppercase}
      .sad-colors{display:grid;grid-template-columns:repeat(7,1fr);gap:7px}
      .sad-color{position:relative;aspect-ratio:1;min-width:30px;min-height:30px;border:3px solid var(--k);border-radius:50%;cursor:pointer;padding:0;box-shadow:0 2px 0 var(--k)}
      .sad-color.on{transform:scale(1.12);box-shadow:0 0 0 3px var(--c-yellow,#ffd23f),0 2px 0 var(--k)}
      .sad-btn.sad-pick{position:relative;display:grid;place-items:center;overflow:hidden;background:conic-gradient(#ff4d5e,#ffd23f,#3ddc84,#3fa7ff,#9b6bff,#ff4d5e)}
      .sad-pick input{position:absolute;inset:-8px;width:200%;height:200%;opacity:0;cursor:pointer}
      .sad-row{display:flex;gap:8px;flex-wrap:wrap}
      .sad-btn{flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:44px;min-height:44px;padding:0 12px;border:3px solid var(--k);border-radius:999px;
        background:var(--c-surface-2,#4c3c8a);color:var(--c-text,#fff7ea);font:700 15px var(--c-font-display,'Fredoka',sans-serif);cursor:pointer;box-shadow:0 3px 0 var(--k);touch-action:manipulation}
      .sad-btn .ic{width:20px;height:20px}
      .sad-btn:active:not(:disabled){transform:translateY(2px);box-shadow:0 1px 0 var(--k)}
      .sad-btn:disabled{opacity:.45;cursor:not-allowed}
      .sad-btn.on{background:var(--c-paper,#fff7ea);color:var(--c-paper-ink,#24183f)}
      .sad-btn.gold{background:var(--c-yellow,#ffd23f);color:#3a2600}
      .sad-btn.danger{background:var(--c-red,#ff4d5e);color:#fff}
      .sad-size{flex:1 1 0;padding:0}
      .sad-size i{display:block;border-radius:50%;background:currentColor}
      .sad-prev{display:flex;align-items:center;justify-content:center;gap:14px;padding:10px;border:3px solid var(--k);border-radius:18px;background:var(--c-bg-2,#211a42)}
      .sad-prev canvas{border:3px solid var(--k);border-radius:50%;background:#fff}
      .sad-msg{min-height:20px;margin:0;font-weight:800;font-size:14px;color:#ffb3bd}
      .sad-msg.ok{color:var(--c-green,#3ddc84)}
      @media (max-width:760px){
        .sad-box{grid-template-columns:minmax(0,1fr);gap:12px;padding:14px}
        .sad-stage{width:min(100%,calc(100dvh - 380px),480px);min-width:220px}
        .sad-colors{grid-template-columns:repeat(14,1fr);gap:5px}
        .sad-color{min-width:0;min-height:0}
      }
      @media (max-width:420px){.sad-colors{grid-template-columns:repeat(7,1fr)}.sad-stage{width:100%}}
    `;
    document.head.appendChild(s);
  }

  function build() {
    css();
    root = document.createElement('div');
    root.className = 'sad';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Profilbild malen');
    root.innerHTML = `
      <div class="sad-box">
        <h2 class="sad-h">${icon('pencil')}<span>Profilbild malen</span><button class="sad-btn" type="button" data-act="close" aria-label="Schließen" style="flex:0 0 auto">${icon('close')}</button></h2>
        <div class="sad-stage"><canvas width="${RES}" height="${RES}" aria-label="Zeichenfläche"></canvas><div class="sad-ring" aria-hidden="true"></div></div>
        <div class="sad-side">
          <p class="sad-lbl">Farbe</p>
          <div class="sad-colors">
            ${COLORS.map((c, i) => `<button class="sad-color${i === 0 ? ' on' : ''}" type="button" data-color="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}
          </div>
          <div class="sad-row">
            <label class="sad-btn sad-pick" title="Eigene Farbe" style="flex:0 0 44px">${''}<input type="color" value="#3fa7ff" data-act="pick" aria-label="Eigene Farbe wählen"></label>
            <button class="sad-btn" type="button" data-act="bg" title="Hintergrund mit aktueller Farbe füllen">${icon('palette')}Hintergrund</button>
          </div>
          <p class="sad-lbl">Pinsel</p>
          <div class="sad-row">
            ${SIZES.map(([l, px], i) => `<button class="sad-btn sad-size${i === 1 ? ' on' : ''}" type="button" data-size="${px}" aria-label="Pinselgröße ${l}"><i style="width:${Math.max(6, Math.round(px / 2.2))}px;height:${Math.max(6, Math.round(px / 2.2))}px"></i></button>`).join('')}
          </div>
          <div class="sad-row">
            <button class="sad-btn on" type="button" data-mode="brush">${icon('pencil')}Pinsel</button>
            <button class="sad-btn" type="button" data-mode="eraser"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"><path d="M15 4l5 5-9 9H7l-3-3z" fill="#ff8fb6"/><path d="M10 9l5 5M7 18h13"/></svg>Radierer</button>
          </div>
          <div class="sad-row">
            <button class="sad-btn" type="button" data-act="undo" disabled>${icon('back')}Rückgängig</button>
            <button class="sad-btn" type="button" data-act="clear">${icon('close')}Löschen</button>
          </div>
          <p class="sad-lbl">Vorschau</p>
          <div class="sad-prev"><canvas width="96" height="96" data-prev="96"></canvas><canvas width="44" height="44" data-prev="44"></canvas></div>
          <p class="sad-msg" role="status" aria-live="polite"></p>
          <div class="sad-row">
            <button class="sad-btn gold" type="button" data-act="save">${icon('check')}Speichern</button>
          </div>
          <div class="sad-row" data-remove-row hidden>
            <button class="sad-btn danger" type="button" data-act="remove">${icon('trash')}Eigenes Bild entfernen</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(root);
    cv = root.querySelector('.sad-stage canvas');
    ctx = cv.getContext('2d');
    // Strich-Ebene (transparent): Radierer entfernt echt (destination-out),
    // der Hintergrund wird beim Anzeigen darunter gefüllt.
    layer = document.createElement('canvas'); layer.width = layer.height = RES;
    lctx = layer.getContext('2d');
    prev = Array.from(root.querySelectorAll('[data-prev]'));
    bindPointer();
    root.addEventListener('click', onClick);
    root.querySelector('[data-act="pick"]').addEventListener('input', e => setColor(e.target.value));
    document.addEventListener('keydown', onKey, true);
  }

  // ── Zeichnen ────────────────────────────────────────────────────────
  function toCanvas(e) {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) * RES / r.width, (e.clientY - r.top) * RES / r.height];
  }
  function bindPointer() {
    cv.addEventListener('pointerdown', e => {
      if (saving || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      current = { t: 'stroke', mode, color, size: size * RES / 512, pts: [toCanvas(e)], id: e.pointerId };
      redrawStroke(current, true);
    });
    cv.addEventListener('pointermove', e => {
      if (!current || e.pointerId !== current.id) return;
      e.preventDefault();
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const from = current.pts.length - 1;
      (list.length ? list : [e]).forEach(ev => current.pts.push(toCanvas(ev)));
      drawSegment(current, Math.max(0, from - 1));
    });
    const end = e => {
      if (!current || e.pointerId !== current.id) return;
      actions.push(current); current = null;
      updateUi(); renderPreview();
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('lostpointercapture', end);
    cv.addEventListener('contextmenu', e => e.preventDefault());
  }
  function strokeStyle(a) {
    lctx.globalCompositeOperation = a.mode === 'eraser' ? 'destination-out' : 'source-over';
    lctx.strokeStyle = lctx.fillStyle = a.mode === 'eraser' ? '#000' : a.color;
    lctx.lineWidth = a.size; lctx.lineCap = 'round'; lctx.lineJoin = 'round';
  }
  // Glatte Linie: Quadratische Kurven durch die Mittelpunkte der Punkte.
  function drawSegment(a, from) {
    const p = a.pts;
    strokeStyle(a);
    lctx.beginPath();
    if (p.length < 3) { lctx.moveTo(p[0][0], p[0][1]); lctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]); }
    else {
      const s0 = Math.max(1, from);
      lctx.moveTo((p[s0 - 1][0] + p[s0][0]) / 2, (p[s0 - 1][1] + p[s0][1]) / 2);
      for (let i = s0; i < p.length - 1; i++) lctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    }
    lctx.stroke();
    present();
  }
  function redrawStroke(a, live) {
    strokeStyle(a);
    lctx.beginPath(); lctx.arc(a.pts[0][0], a.pts[0][1], a.size / 2, 0, Math.PI * 2); lctx.fill();
    const p = a.pts;
    if (p.length > 1) {
      lctx.beginPath(); lctx.moveTo(p[0][0], p[0][1]);
      for (let i = 1; i < p.length - 1; i++) lctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
      lctx.lineTo(p[p.length - 1][0], p[p.length - 1][1]);
      lctx.stroke();
    }
    if (live) present();
  }
  // Index der ersten Aktion nach dem letzten "Löschen".
  function startIdx() { for (let i = actions.length - 1; i >= 0; i--) if (actions[i].t === 'clear') return i + 1; return 0; }
  // Hintergrund = letzter "bg"-Eintrag seit dem letzten Löschen, sonst Start-Hintergrund.
  function currentBg() {
    const st = startIdx();
    for (let i = actions.length - 1; i >= st; i--) if (actions[i].t === 'bg') return actions[i].color;
    return st > 0 ? BG_DEFAULT : bg;
  }
  function present() {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = currentBg(); ctx.fillRect(0, 0, RES, RES);
    ctx.drawImage(layer, 0, 0);
  }
  function redrawAll() {
    const st = startIdx();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, RES, RES);
    if (st === 0 && baseImage) lctx.drawImage(baseImage, 0, 0, RES, RES);
    for (let i = st; i < actions.length; i++) if (actions[i].t === 'stroke') redrawStroke(actions[i], false);
    present();
  }
  function renderPreview() {
    prev.forEach(p => { const c = p.getContext('2d'); c.clearRect(0, 0, p.width, p.height); c.imageSmoothingQuality = 'high'; c.drawImage(cv, 0, 0, p.width, p.height); });
  }

  // ── Bedienung ───────────────────────────────────────────────────────
  function setColor(c) {
    color = c;
    root.querySelectorAll('.sad-color').forEach(b => b.classList.toggle('on', b.dataset.color === c));
    if (mode === 'eraser') setMode('brush');
  }
  function setMode(m) {
    mode = m;
    root.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  }
  function updateUi() {
    root.querySelector('[data-act="undo"]').disabled = !actions.length;
    root.querySelector('[data-remove-row]').hidden = !(window.SpioniroAvatars && A() && window.SpioniroAvatars.isCustom && window.SpioniroAvatars.isCustom(A().getAvatar()));
  }
  function msg(text, ok) { const m = root.querySelector('.sad-msg'); m.textContent = text || ''; m.classList.toggle('ok', !!ok); }
  function dirty() { return actions.length > 0; }

  async function onClick(e) {
    const b = e.target.closest('button'); if (!b || saving) return;
    if (b.dataset.color) { setColor(b.dataset.color); return; }
    if (b.dataset.size) { size = Number(b.dataset.size); root.querySelectorAll('[data-size]').forEach(x => x.classList.toggle('on', x === b)); return; }
    if (b.dataset.mode) { setMode(b.dataset.mode); return; }
    const act = b.dataset.act;
    if (act === 'close') { close(); return; }
    if (act === 'undo') { actions.pop(); redrawAll(); renderPreview(); updateUi(); return; }
    if (act === 'clear') { if (!actions.length && !baseImage) return; actions.push({ t: 'clear' }); redrawAll(); renderPreview(); updateUi(); return; }
    if (act === 'bg') { actions.push({ t: 'bg', color }); redrawAll(); renderPreview(); updateUi(); return; }
    if (act === 'save') { save(); return; }
    if (act === 'remove') {
      if (!confirm('Eigenes Profilbild entfernen? Du bekommst wieder einen Standard-Avatar.')) return;
      busy(true);
      try { await A().deleteCustomAvatar(); msg('Profilbild entfernt.', true); finish(); }
      catch (err) { msg(errText(err)); busy(false); }
    }
  }
  function onKey(e) {
    if (!root || root.hidden) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (actions.length) { actions.pop(); redrawAll(); renderPreview(); updateUi(); } }
  }
  function busy(on) {
    saving = on;
    root.querySelectorAll('button, input').forEach(x => { if (x.dataset.act !== 'close') x.disabled = on; });
    if (!on) updateUi();
  }
  function errText(err) {
    const m = String((err && err.message) || err || '');
    if (/rate limit/i.test(m)) return 'Zu viele Änderungen – bitte später noch einmal versuchen.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Keine Verbindung zum Server.';
    if (/function .* does not exist|could not find the function/i.test(m)) return 'Eigene Profilbilder sind auf dem Server noch nicht eingerichtet.';
    return m || 'Speichern fehlgeschlagen.';
  }

  // Export: 256×256 WebP; Safari liefert dafür PNG → notfalls kleiner, bis < 64 KB.
  function exportImage() {
    for (const px of [256, 224, 192, 160, 128]) {
      const out = document.createElement('canvas'); out.width = out.height = px;
      const c = out.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(cv, 0, 0, px, px);
      for (const q of [0.86, 0.72, 0.6]) {
        let url = out.toDataURL('image/webp', q);
        if (!/^data:image\/webp/.test(url)) url = out.toDataURL('image/png');
        if (url.length - url.indexOf(',') - 1 <= MAX_B64) return url;
        if (/^data:image\/png/.test(url)) break; // Qualität ändert PNG nicht
      }
    }
    return null;
  }
  async function save() {
    if (!A() || !A().isLoggedIn || !A().isLoggedIn()) { msg('Bitte zuerst anmelden.'); return; }
    if (!A().canDrawAvatar?.()) { msg('Eigene Profilbilder benötigen mindestens die Rolle Verifiziert.'); return; }
    if (!dirty() && !baseImage) { msg('Male zuerst etwas.'); return; }
    const url = exportImage();
    if (!url) { msg('Das Bild ist zu detailreich. Bitte etwas einfacher malen.'); return; }
    busy(true); msg('Speichere …', true);
    try {
      const res = await A().saveCustomAvatar(url);
      if (res && res.avatar && window.SpioniroAvatars && window.SpioniroAvatars.primeCustom) window.SpioniroAvatars.primeCustom(res.avatar, url);
      if (window.SpioniroUI && window.SpioniroUI.sfx) window.SpioniroUI.sfx('win');
      msg('Profilbild gespeichert.', true);
      actions = [];
      finish();
    } catch (err) {
      msg(errText(err));
      busy(false);
    }
  }
  function finish() {
    const cb = opts.onSaved;
    setTimeout(() => { close(true); if (typeof cb === 'function') cb(); }, 450);
  }

  function open(o) {
    opts = o || {};
    if (!A() || !A().isLoggedIn || !A().isLoggedIn()) return false;
    if (!A().canDrawAvatar?.()) return false;
    if (!root) build();
    actions = []; current = null; baseImage = null; bg = BG_DEFAULT; saving = false;
    setColor(COLORS[0]); setMode('brush');
    root.hidden = false;
    busy(false); msg('');
    redrawAll(); renderPreview(); updateUi();
    // Vorhandenes eigenes Bild als Grundlage laden (weiter bemalen).
    const cur = A().getAvatar && A().getAvatar();
    const svg = window.SpioniroAvatars && window.SpioniroAvatars.isCustom && window.SpioniroAvatars.isCustom(cur) ? document.querySelector('svg.c-av-custom[data-cav="' + window.SpioniroAvatars.customKey(cur) + '"] image') : null;
    const href = svg && svg.getAttribute('href');
    if (href && /^data:image\//.test(href)) {
      const img = new Image();
      img.onload = () => { if (!root.hidden && !actions.length) { baseImage = img; redrawAll(); renderPreview(); } };
      img.src = href;
    }
    setTimeout(() => { const f = root.querySelector('[data-act="close"]'); f && f.focus({ preventScroll: true }); }, 50);
    return true;
  }
  function close(force) {
    if (!root || root.hidden) return;
    if (!force && dirty() && !confirm('Zeichnung verwerfen?')) return;
    root.hidden = true;
    actions = []; current = null;
    if (typeof opts.onClose === 'function') { try { opts.onClose(); } catch (_) {} }
  }

  return { open, close };
})();
