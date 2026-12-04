/**
 * mp-lobby.js – Lobby-Oberfläche im Stil von GeoGuessr / Zeichnen & Raten für Spiele mit eigenem Netzcode
 * (Minigolf, Turbo Rush Evolution): Raumcode, Spielerliste mit Einladen-Knopf, Einstellungen als Chips/Stepper/Schalter,
 * Start-Knopf. Die Spiellogik bleibt im Spiel; dieses Modul zeichnet nur und meldet Eingaben zurück.
 *
 *   const lobby = SpioniroMpLobby.create({
 *     root: Element,                    // wird gefüllt (Container #lobby)
 *     solo: true,                       // nur Einstellungen (Einzelspieler): kein Raumcode, keine Spielerliste
 *     twoCol: true,                     // solo trotzdem zweispaltig (links Extras wie Auto-/Ballwahl, rechts Einstellungen)
 *     title: 'Lobby',
 *     gameId: 'minigolf', gameName: 'Minigolf',
 *     joinUrl: code => '/games/minigolf/?join=' + code,
 *     settings: [
 *       { key:'diff', label:'Schwierigkeit', kind:'chips', options:[[0,'Einfach'],…], desc: cfg => 'Text' },
 *       { key:'holes', label:'Bahnen', kind:'stepper', min:1, max:18, step:1, fmt: v => v },
 *       { key:'coll', label:'Kollision', kind:'switch', sub:'Bälle prallen ab' },
 *       { key:'diff', label:'Stufe', kind:'chips', options:[…,['mix','Gemischt']],
 *         mix:{ value:'mix', key:'mixDiffs', fallback:1 } },            // ist „Gemischt“ an, schalten die anderen Chips
 *                  derselben Zeile einzeln an/aus (grün = dabei, Wert in cfg[mix.key])
 *       { kind:'slot', id:'trackPreview', el: Element },   // frei einsetzbares Element
 *       visible: cfg => true (optional je Eintrag)
 *     ],
 *     extra: [Element, …],              // zusätzliche Panels unter der Spielerliste (Ball-/Autowahl)
 *     extraCollapsed: true,             // Extra-Panels erst auf Wunsch zeigen (lobby.showExtra(bool) / Klick auf den eigenen Ball)
 *     onChange(key, value), onStart(), onKick(id), onCopy(), onBall()   // onBall: Klick auf den eigenen Ball in der Spielerliste
 *   });
 *   lobby.render({ code, players:[{ id, uid, name, avatar, dot, ball (Bild-URL), host, me, off }], cfg, isHost, summary, startText,
 *                  uid = Konto-ID (UUID): Klick auf Bild/Name öffnet das Profil, „Freund hinzufügen“-Knopf, Profilrahmen
 *                  startDisabled, note });   // kein „Bereit“: der Host startet jederzeit
 *   lobby.status('Text', isError);
 */
window.SpioniroMpLobby = (function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');
  const acc = () => window.SpioniroAccount;
  let uid = 0;

  function create(o) {
    const id = 'mpl' + (++uid);
    const root = o.root;
    const settings = o.settings || [];
    root.id = root.id || 'lobby';
    root.classList.add(o.solo && !o.twoCol ? 'mp-solo' : 'mp-wide');
    if (o.solo && o.twoCol) root.classList.add('mp-solo2');
    // ── Gerüst (gleiche Struktur wie GeoGuessr: Raumcode · Spieler · Einstellungen) ──
    const rows = settings.map((s, i) => {
      if (s.kind === 'slot') return `<div class="set-slot" data-slot="${i}"></div>`;
      const lab = `<span class="set-label" id="${id}l${i}">${esc(s.label)}${s.sub ? ` <small>${esc(s.sub)}</small>` : ''}</span>`;
      const desc = s.desc ? `<p class="set-desc" data-desc="${i}"></p>` : '';
      if (s.kind === 'stepper') return `<div class="set-row" data-row="${i}">${lab}<div class="stepper" role="group" aria-labelledby="${id}l${i}"><button type="button" data-step="${i}" data-dir="-1" aria-label="Weniger">−</button><output data-out="${i}" aria-live="polite"></output><button type="button" data-step="${i}" data-dir="1" aria-label="Mehr">+</button></div></div>${desc}`;
      if (s.kind === 'switch') return `<div class="set-row" data-row="${i}">${lab}<button type="button" class="switch" data-sw="${i}" role="switch" aria-checked="false" aria-labelledby="${id}l${i}"><span></span></button></div>${desc}`;
      return `<div class="set-row set-row--wrap" data-row="${i}">${lab}<div class="chips" data-chips="${i}" data-key="${esc(s.key)}" role="group" aria-labelledby="${id}l${i}">${(s.options || []).map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div></div>${desc}`;
    }).join('');
    root.innerHTML = `
      <h2 class="dg-h2">${esc(o.title || 'Lobby')}</h2>
      <div class="lobby-grid">
        <div class="lobby-col">
          <div class="panel" data-r="codepanel"${o.solo ? ' hidden' : ''}>
            <div class="panel-title">Raumcode</div>
            <button type="button" class="room-code" data-r="code" aria-label="Raumcode kopieren"></button>
            <p class="lobby-hint" data-r="hint" role="status"></p>
          </div>
          <div class="panel" data-r="playerspanel"${o.solo ? ' hidden' : ''}>
            <div class="lobby-players-head"><div class="panel-title">Spieler <span data-r="count"></span></div><span class="lobby-head-actions"><button type="button" class="btn btn--sm invite-plus" data-r="invite" aria-label="Freunde einladen">${icon('plus')} Einladen</button></span></div>
            <ul class="lobby-list" data-r="players" aria-label="Spieler im Raum"></ul>
          </div>
          <div class="lobby-extra" data-r="extra"></div>
        </div>
        <div class="lobby-col">
          <section class="panel settings set-open" aria-labelledby="${id}t">
            <div class="set-head"><span class="panel-title" id="${id}t">Einstellungen</span><span class="set-sum-text" data-r="summary"></span></div>
            <div class="set-body">${rows}<p class="lobby-note" data-r="mode"></p><p class="lobby-note hidden" data-r="hostnote">Nur der Host ändert die Einstellungen.</p></div>
          </section>
          <div class="lobby-actions">
            <button type="button" class="btn hidden" data-r="start"></button>
            <p class="lobby-note" data-r="status" role="status" aria-live="polite"></p>
          </div>
        </div>
      </div>`;
    const R = {};
    root.querySelectorAll('[data-r]').forEach(el => { R[el.dataset.r] = el; });
    (o.extra || []).forEach(el => { const w = document.createElement('div'); w.className = 'panel'; w.appendChild(el); R.extra.appendChild(w); el.hidden = false; });
    settings.forEach((s, i) => { if (s.kind === 'slot' && s.el) { const h = root.querySelector(`[data-slot="${i}"]`); if (h) { h.appendChild(s.el); s.el.hidden = false; } } });

    // ── Einladen (gleiches Fenster wie GeoGuessr) ──
    const shareUrl = () => (['localhost', '127.0.0.1'].indexOf(location.hostname) >= 0 ? 'https://spioniro.de' : location.origin) + (o.joinUrl ? o.joinUrl(cur.code) : '/');
    const modal = document.createElement('section');
    modal.className = 'overlay hidden'; modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-labelledby', id + 'it');
    modal.innerHTML = `<div class="dialog invite-sheet">
      <div class="invite-head"><h2 id="${id}it">Einladen</h2><div class="invite-head-actions"><button type="button" class="btn btn--sm secondary" data-i="toggle">Teilen</button><button type="button" class="icon-close" data-i="close" aria-label="Einladungen schließen">×</button></div></div>
      <div data-i="friends"><div class="invite-group"><h3>Online</h3><div class="invite-list" data-i="on"></div></div><div class="invite-group"><h3>Offline</h3><div class="invite-list" data-i="off"></div></div></div>
      <div data-i="share" class="hidden"><p class="invite-help">Scanne den QR-Code oder teile den Link zur Lobby.</p><div class="invite-qr" data-i="qr" aria-label="QR-Code zum Beitreten"></div><div class="invite-link-row"><button type="button" class="invite-link" data-i="link" aria-label="Einladungslink kopieren"></button><button type="button" class="invite-native-share" data-i="native" aria-label="Einladungslink teilen"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V3m0 0L7 8m5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg></button></div><button type="button" class="btn" data-i="copy">Link kopieren</button></div>
      <p class="invite-status" data-i="status" role="status"></p></div>`;
    document.body.appendChild(modal);
    const I = {};
    modal.querySelectorAll('[data-i]').forEach(el => { I[el.dataset.i] = el; });
    const setInv = (m, err) => { I.status.textContent = m; I.status.classList.toggle('error', !!err); };
    const inviteRow = f => {
      const name = String(f.display_name || f.username || 'Spieler');
      const av = window.SpioniroUI && window.SpioniroUI.avatar ? window.SpioniroUI.avatar(f.avatar || '', '') : esc(name.slice(0, 1));
      return `<div class="invite-person"><span class="invite-avatar" aria-hidden="true">${av}</span><span class="invite-name">${esc(name)}</span><button type="button" data-invite-user="${esc(f.user_id)}">Einladen</button></div>`;
    };
    async function openInvite() {
      if (!cur.code) return;
      modal.classList.remove('hidden');
      I.friends.classList.remove('hidden'); I.share.classList.add('hidden'); I.toggle.textContent = 'Teilen'; setInv(''); I.close.focus();
      if (!acc() || !window.SpioniroSocial || !acc().getUsername || !acc().getUsername()) { I.on.innerHTML = '<p class="invite-empty">Melde dich an, um Freunde einzuladen.</p>'; I.off.innerHTML = '<p class="invite-empty">Den Link kannst du auch ohne Account teilen.</p>'; return; }
      I.on.innerHTML = '<p class="invite-empty">Freunde werden geladen …</p>'; I.off.innerHTML = '';
      try {
        const data = await window.SpioniroSocial.FriendService.getFriends();
        const friends = (Array.isArray(data) ? data : []).filter(f => f.relationship === 'accepted');
        const on = friends.filter(f => f.presence && f.presence.status && f.presence.status !== 'OFFLINE'), off = friends.filter(f => on.indexOf(f) < 0);
        I.on.innerHTML = on.length ? on.map(inviteRow).join('') : '<p class="invite-empty">Gerade ist niemand online.</p>';
        I.off.innerHTML = off.length ? off.map(inviteRow).join('') : '<p class="invite-empty">Keine weiteren Freunde.</p>';
      } catch (e) { setInv((e && e.message) || 'Freunde konnten nicht geladen werden.', true); }
    }
    const closeInvite = () => modal.classList.add('hidden');
    let qrLoading = null;
    const loadQr = () => window.QRCode ? Promise.resolve() : qrLoading || (qrLoading = new Promise((ok, fail) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'; s.onload = ok; s.onerror = () => { qrLoading = null; fail(); }; document.head.appendChild(s); }));
    async function toggleShare() {
      const sharing = I.share.classList.contains('hidden');
      I.share.classList.toggle('hidden', !sharing); I.friends.classList.toggle('hidden', sharing);
      I.toggle.textContent = sharing ? 'Freunde' : 'Teilen'; I.link.textContent = shareUrl(); setInv('');
      if (sharing) {
        I.qr.replaceChildren(); I.qr.textContent = 'QR-Code wird geladen …';
        try { await loadQr(); I.qr.replaceChildren(); new window.QRCode(I.qr, { text: shareUrl(), width: 196, height: 196 }); } catch (_) { I.qr.textContent = 'QR-Code nicht verfügbar – nutze den Link.'; }
      }
    }
    async function copy(text, okMsg, target) {
      try { await navigator.clipboard.writeText(text); if (target) target.textContent = okMsg; else setInv(okMsg); }
      catch (_) { if (target) target.textContent = 'Kopieren nicht verfügbar.'; else setInv('Kopieren nicht verfügbar.', true); }
    }
    async function sendInvite(btn) {
      btn.disabled = true;
      try { await window.SpioniroSocial.InviteService.sendInvite(btn.dataset.inviteUser, { gameId: o.gameId, lobbyId: cur.code, matchId: cur.code, joinUrl: o.joinUrl ? o.joinUrl(cur.code) : '/' }); btn.textContent = 'Gesendet'; }
      catch (e) { btn.disabled = false; setInv((e && e.message) || 'Einladung fehlgeschlagen.', true); }
    }
    I.close.onclick = closeInvite; I.toggle.onclick = toggleShare;
    I.link.onclick = I.copy.onclick = () => copy(shareUrl(), 'Link kopiert.');
    I.native.onclick = async () => { if (!navigator.share) return copy(shareUrl(), 'Link kopiert.'); try { await navigator.share({ title: o.gameName || 'Spioniro', text: 'Komm in meine Lobby!', url: shareUrl() }); } catch (_) {} };
    modal.onclick = e => { if (e.target === modal) closeInvite(); const b = e.target.closest('[data-invite-user]'); if (b) sendInvite(b); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeInvite(); });

    // ── Eingaben der Einstellungen ──
    let cur = { code: '', cfg: {}, isHost: false };
    const val = (s) => cur.cfg[s.key];
    const num = v => (/^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v);
    root.addEventListener('click', e => {
      if (!cur.isHost) return;
      const chip = e.target.closest('[data-chips] .chip');
      if (chip && !chip.disabled) { pick(Number(chip.parentNode.dataset.chips), num(chip.dataset.v)); return; }
      const st = e.target.closest('[data-step]');
      if (st && !st.disabled) { const s = settings[Number(st.dataset.step)]; const step = s.step || 1; const n = Math.max(s.min, Math.min(s.max, (Number(val(s)) || s.min) + Number(st.dataset.dir) * step)); if (n !== val(s)) o.onChange && o.onChange(s.key, n); return; }
      const sw = e.target.closest('[data-sw]');
      if (sw && !sw.disabled) { const s = settings[Number(sw.dataset.sw)]; o.onChange && o.onChange(s.key, !val(s)); }
    });
    // ── „Gemischt“ in der Auswahlzeile selbst ──
    const before = {};                                        // letzte Einzelwahl je Zeile (zurück beim Ausschalten)
    const same = (a, b) => String(a) === String(b);
    const mixing = s => !!s.mix && same(val(s), s.mix.value);
    const mixable = s => (s.options || []).map(([x]) => x).filter(x => !same(x, s.mix.value));
    function mixOn(s) {
      const all = mixable(s), saved = cur.cfg[s.mix.key];
      const on = Array.isArray(saved) ? all.filter(a => saved.some(x => same(x, a))) : [];
      return on.length ? on : all;
    }
    function pick(i, v) {
      const s = settings[i], change = (k, x) => o.onChange && o.onChange(k, x);
      if (!mixing(s)) { if (s.mix && same(v, s.mix.value)) before[i] = val(s); change(s.key, v); return; }
      if (same(v, s.mix.value)) { change(s.key, before[i] != null ? before[i] : s.mix.fallback); return; }   // „Gemischt“ wieder aus
      const on = mixOn(s), has = on.some(x => same(x, v));
      if (has && on.length <= 1) return;                      // mindestens eine Auswahl bleibt an
      change(s.mix.key, mixable(s).filter(a => (same(a, v) ? !has : on.some(x => same(x, a)))));
    }
    const kickBtn = e => { const k = e.target.closest('[data-kick]'); if (k) { e.preventDefault(); o.onKick && o.onKick(k.dataset.kick); } };
    R.players.addEventListener('click', kickBtn);
    R.players.addEventListener('click', e => { const b = e.target.closest('[data-myball]'); if (b) { if (o.extraCollapsed) showExtra(R.extra.hidden); o.onBall && o.onBall(); } });
    function showExtra(on) { R.extra.hidden = !on; root.classList.toggle('extra-open', !!on); }
    if (o.extraCollapsed) showExtra(false);
    R.code.onclick = () => { copy(cur.code, 'Code kopiert', R.hint); o.onCopy && o.onCopy(); };
    R.invite.onclick = openInvite;
    R.start.onclick = () => o.onStart && o.onStart();

    function ballHtml(p) {
      if (!p.ball) return '';
      const img = `<img src="${esc(p.ball)}" alt="" width="34" height="34" draggable="false">`;
      return p.me && (o.onBall || o.extraCollapsed)
        ? `<button type="button" class="lp-ball is-mine" data-myball aria-label="Ball ändern" title="Ball ändern">${img}<span class="lp-ball-edit" aria-hidden="true">${icon('pencil') || '✎'}</span></button>`
        : `<span class="lp-ball" aria-hidden="true">${img}</span>`;
    }
    function avatarHtml(p) {
      const inner = window.SpioniroUI && window.SpioniroUI.avatar && p.avatar ? window.SpioniroUI.avatar(p.avatar, '') : `<span class="av-fallback">${esc(String(p.name || '?').slice(0, 1).toUpperCase())}</span>`;
      const uid = accountId(p), PI = window.SpioniroPlayerIdentity;
      const link = uid && PI.profileAttrs ? PI.profileAttrs({ user_id: uid }) : '';
      return `<span class="av" style="${p.dot ? '--dot:' + esc(p.dot) : ''}"${link}${uid ? ` data-frame-id="${esc(uid)}"` : ' aria-hidden="true"'}>${inner}</span>`;
    }
    // Konto-ID (nur gültige UUID) → Profil-Link, Freund-Knopf, Profilrahmen (player-identity.js)
    function accountId(p) {
      const PI = window.SpioniroPlayerIdentity;
      return p.uid && PI && PI.profileId ? PI.profileId({ user_id: p.uid }) : null;
    }
    function nameHtml(p) {
      const uid = accountId(p), PI = window.SpioniroPlayerIdentity;
      const link = uid && PI.profileAttrs ? PI.profileAttrs({ user_id: uid }) : '';
      return `<span class="lp-name"${link}>${esc(p.name)}</span>`;
    }
    function friendHtml(p) {
      const uid = accountId(p), PI = window.SpioniroPlayerIdentity;
      return uid && !p.me && PI.friendButton ? PI.friendButton({ user_id: uid }) : '';
    }
    let lastSig = '';
    function render(S) {
      cur = { code: S.code || '', cfg: S.cfg || {}, isHost: !!S.isHost };
      const host = cur.isHost;
      if (o.solo) { R.hint.textContent = ''; }
      R.code.textContent = S.code || '––––––';
      if (!R.hint.dataset.keep) R.hint.textContent = S.hint || (host ? 'Teile den Code mit deinen Freunden.' : 'Warte, bis der Host startet.');
      R.count.textContent = `${S.players.length}/${o.maxPlayers || 8}`;
      const sig = JSON.stringify(S.players.map(p => [p.id, p.uid, p.name, p.avatar, p.dot, p.ball, p.host, p.off, p.me])) + host;
      if (sig !== lastSig) {
        lastSig = sig;
        R.players.innerHTML = S.players.map(p => {
          const tags = (p.host ? '<span class="tag tag--host">Host</span>' : '') + (p.me ? '<span class="tag tag--me">Du</span>' : '');
          const kick = host && !p.me ? `<button type="button" class="kick" data-kick="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">×</button>` : '';
          return `<li class="lp${p.off ? ' is-off' : ''}">${avatarHtml(p)}${ballHtml(p)}${nameHtml(p)}${tags}${friendHtml(p)}${kick}</li>`;
        }).join('');
      }
      R.summary.textContent = S.summary || '';
      settings.forEach((s, i) => {
        const row = root.querySelector(`[data-row="${i}"]`) || root.querySelector(`[data-slot="${i}"]`);
        const vis = s.visible ? !!s.visible(cur.cfg) : true;
        if (row) row.classList.toggle('hidden', !vis);
        const d = root.querySelector(`[data-desc="${i}"]`);
        if (d) { d.textContent = s.desc ? s.desc(cur.cfg) || '' : ''; d.classList.toggle('hidden', !vis || !d.textContent); }
        if (s.kind === 'slot') return;
        if (s.kind === 'stepper') {
          const out = root.querySelector(`[data-out="${i}"]`); out.textContent = s.fmt ? s.fmt(val(s)) : val(s);
          root.querySelectorAll(`[data-step="${i}"]`).forEach(b => { const dir = Number(b.dataset.dir); b.disabled = !host || (dir < 0 ? val(s) <= s.min : val(s) >= s.max); });
        } else if (s.kind === 'switch') {
          const b = root.querySelector(`[data-sw="${i}"]`); b.setAttribute('aria-checked', String(!!val(s))); b.disabled = !host;
        } else {
          const mix = mixing(s), inMix = mix ? mixOn(s) : [];
          root.querySelector(`[data-chips="${i}"]`)?.classList.toggle('is-mixing', mix);
          root.querySelectorAll(`[data-chips="${i}"] .chip`).forEach(b => {
            const green = inMix.some(x => same(x, b.dataset.v));
            b.classList.toggle('is-on', same(b.dataset.v, val(s))); b.classList.toggle('is-mix', green); b.disabled = !host;
            if (s.mix) b.setAttribute('aria-pressed', String(green || same(b.dataset.v, val(s))));
          });
        }
      });
      R.mode.textContent = S.modeHint || '';
      R.hostnote.classList.toggle('hidden', host);
      R.start.classList.toggle('hidden', !host);
      R.start.textContent = S.startText || 'Spiel starten';
      R.start.disabled = !!S.startDisabled;
      if (S.note != null) status(S.note, false);
    }
    function status(text, err) { R.status.textContent = text || ''; R.status.classList.toggle('error', !!err); }
    return { render, status, el: root, closeInvite, showExtra, hint(t) { R.hint.textContent = t; } };
  }

  return { create };
})();
