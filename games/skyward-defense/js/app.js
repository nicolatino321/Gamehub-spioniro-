/* ============================================================================
 * Skyward Defense – Oberfläche & Spielschleife
 * ----------------------------------------------------------------------------
 * Bildschirme (Start, Kartenwahl, Missionsaufbau, Spiel, Lexikon, Erfolge),
 * Eingabe (Maus, Touch, Ziehen, Zoomen, Tastatur), Turmshop mit Kategorien,
 * separates Upgrade-Panel, Info-Fenster mit Skill-Tree, Einstellungen.
 * Alle angezeigten Werte stammen aus towers.js und werden über
 * SkySim.foldStats berechnet – dieselben Daten wie in der Simulation.
 * ========================================================================== */
(function () {
  'use strict';
  const TW = window.SkyTowers, EN = window.SkyEnemies, MP = window.SkyMaps, SIM = window.SkySim;
  const A = window.SkyArt, PR = window.SkyProgress, AU = window.SkyAudio, RD = window.SkyRender;
  const $ = id => document.getElementById(id);
  const app = $('app');
  const STEP = 1 / 60;
  const fmt = n => Math.round(n).toLocaleString('de-DE');
  const dec = (n, d) => (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString('de-DE', { maximumFractionDigits: d });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = n => `<i data-ic="${n}"></i>`;
  const hydrate = el => { try { if (el && window.SpioniroIcons && window.SpioniroIcons.scan) window.SpioniroIcons.scan(el); } catch (_) {} };
  const touchUI = () => matchMedia('(pointer: coarse)').matches;

  let view = 'home';
  let game = null;
  let renderer = null, homeR = null;
  let shopCat = 'all';
  const setup = { mapId: 'meadow', diff: 'normal', mode: 'campaign', chal: {}, hero: null };

  /* ================================================================ Bildschirme */
  const SCREENS = { home: 'screenHome', maps: 'screenMaps', setup: 'screenSetup', game: 'screenGame', codex: 'screenCodex', ach: 'screenAch' };
  const PARENT = { maps: 'home', setup: 'maps', codex: 'home', ach: 'home' };
  function show(v) {
    view = v; app.dataset.view = v; document.body.dataset.view = v;
    for (const [k, id] of Object.entries(SCREENS)) $(id).classList.toggle('hidden', k !== v);
    $('backLink').setAttribute('aria-label', v === 'home' ? 'Zurück zum Alpha-Bereich' : 'Zurück');
    if (v === 'home') renderHome();
    if (v === 'maps') renderMaps();
    if (v === 'setup') renderSetup();
    if (v === 'codex') { codexState.detail = null; renderCodex(codexState.tab || 'towers'); }
    if (v === 'ach') renderAch();
    if (v === 'game' && renderer) requestAnimationFrame(layoutGame);
    try { if (window.SpioniroChrome && window.SpioniroChrome.sync) window.SpioniroChrome.sync(); } catch (_) {}
    window.scrollTo(0, 0);
  }
  $('backLink').addEventListener('click', e => {
    if (view === 'home') return;
    e.preventDefault();
    AU.play('click');
    if (view === 'codex' && codexState.detail) { codexState.detail = null; renderCodex('towers'); return; }
    show(PARENT[view] || 'home');
  });

  /* ================================================================ Toast & Banner */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  let bannerTimer = 0;
  function banner(html, cls) {
    const b = $('banner'); b.innerHTML = html; b.className = 'sd-banner show ' + (cls || '');
    hydrate(b);
    clearTimeout(bannerTimer); bannerTimer = setTimeout(() => b.classList.remove('show'), 2300);
  }

  /* ================================================================ Start */
  function renderHome() {
    const saved = PR.loadMission();
    const btn = $('btnResume');
    if (saved) {
      const d = saved.data, map = MP.MAPS.find(m => m.id === d.mapId);
      btn.hidden = false;
      $('resumeInfo').textContent = `${map ? map.name : ''} · ${EN.DIFFICULTIES[d.difficulty].name}${d.mode === 'endless' ? ' · Endlos' : ''} · nach Welle ${d.wave}`;
    } else btn.hidden = true;
    const cast = $('homeCast');
    if (!cast.childElementCount) {
      for (const id of ['speer', 'bogen', 'ninja', 'sniper', 'kanone', 'magier', 'alchemist', 'frost', 'ingenieur', 'zelt']) {
        const img = new Image(); img.alt = ''; img.src = A.portrait(id, null, 120); cast.appendChild(img);
      }
    }
    startHomeBg();
  }
  function startHomeBg() {
    if (homeR) { homeR.resize(); return; }
    homeR = RD.create($('homeBg'), { cover: true });
    homeR.resize();
    const map = MP.MAPS[0];
    homeR.setMap(map, map.routes.map(SIM.buildRoute));
    homeR.quality = 'low';
  }
  const homeApi = { sim: { t: 0, enemies: [], towers: [], units: [], patches: [], projs: [], strikes: [] } };
  $('btnPlay').addEventListener('click', () => { AU.unlock(); AU.play('click'); show('maps'); });
  $('btnResume').addEventListener('click', () => {
    AU.unlock();
    const saved = PR.loadMission(); if (!saved) return renderHome();
    const d = saved.data;
    Object.assign(setup, { mapId: d.mapId, diff: d.difficulty, mode: d.mode === 'endless' && !d.endlessFromCampaign ? 'endless' : 'campaign', chal: d.chal || {} });
    startGame(d);
  });
  $('btnCodex').addEventListener('click', () => { AU.play('click'); codexState.tab = 'towers'; show('codex'); });
  $('btnAch').addEventListener('click', () => { AU.play('click'); show('ach'); });

  /* ================================================================ Karten (unverändert im Ablauf) */
  const thumbs = new Map();
  function mapThumb(map) {
    if (thumbs.has(map.id)) return thumbs.get(map.id);
    const w = 480, h = 270;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const r = RD.create(cv, { fixed: { w, h } });
    r.setMap(map, map.routes.map(SIM.buildRoute));
    const g = cv.getContext('2d');
    const k = w / MP.W;
    if (r.layers) r.drawBase(g, w, h);
    g.save(); g.scale(k, k);
    for (const d of map.deco) if (d.t === 'crystal') A.drawDeco(g, d, 0);
    g.translate(map.core[0], map.core[1]); A.drawCore(g, 0, 0); g.restore();
    const url = cv.toDataURL('image/jpeg', 0.85);
    thumbs.set(map.id, url);
    return url;
  }
  function medals(id) {
    const m = PR.state.maps[id];
    return PR.DIFFS.map(k => `<span class="sd-medal ${m[k] ? 'on' : ''} d-${k}" title="${EN.DIFFICULTIES[k].name}${m[k] ? ' gewonnen' : ''}"></span>`).join('');
  }
  function renderMaps() {
    const grid = $('mapGrid'); grid.innerHTML = '';
    MP.MAPS.forEach((map, i) => {
      const open = PR.mapUnlocked(map.id);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'sd-map-card' + (open ? '' : ' locked');
      b.innerHTML = `<div class="sd-map-img"><img alt="" src="${mapThumb(map)}">${open ? '' : `<div class="sd-lock">${icon('lock')}<span>${esc(PR.mapUnlockText(map.id))}</span></div>`}</div>
        <div class="sd-map-info"><span class="sd-eyebrow">${i + 1}. ${esc(map.tier)}</span><b>${esc(map.name)}</b><small>${esc(map.hint)}</small>
        <div class="sd-medal-row">${medals(map.id)}<span class="sd-endless">${icon('hourglass')} ${PR.state.maps[map.id].endless || '–'}</span></div></div>`;
      b.disabled = !open;
      b.addEventListener('click', () => { AU.play('click'); setup.mapId = map.id; if (!PR.diffUnlocked(map.id, setup.diff)) setup.diff = 'normal'; show('setup'); });
      grid.appendChild(b);
    });
    hydrate(grid);
  }
  function renderSetup() {
    const map = MP.MAPS.find(m => m.id === setup.mapId);
    $('setupThumb').src = mapThumb(map);
    $('setupTier').textContent = map.tier;
    $('setupTitle').textContent = map.name;
    $('setupDesc').textContent = map.desc;
    $('setupHint').textContent = map.hint;
    const seg = $('diffSeg'); seg.innerHTML = '';
    for (const k of PR.DIFFS) {
      const d = EN.DIFFICULTIES[k], open = PR.diffUnlocked(map.id, k);
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio');
      b.className = (setup.diff === k ? 'on ' : '') + 'd-' + k; b.disabled = !open;
      b.setAttribute('aria-checked', setup.diff === k ? 'true' : 'false');
      b.innerHTML = `<b>${open ? '' : icon('lock') + ' '}${d.name}</b><small>${d.lives} ${icon('heart')} · ${d.waves} Wellen</small>`;
      b.addEventListener('click', () => { setup.diff = k; AU.play('click'); renderSetup(); });
      seg.appendChild(b);
    }
    const d = EN.DIFFICULTIES[setup.diff];
    $('diffNote').textContent = !PR.diffUnlocked(map.id, 'extreme') ? '„Extrem“ wird freigeschaltet, sobald du diese Karte auf Normal oder Schwer gewonnen hast.'
      : { easy: '40 Wellen, günstigere Preise, viele Leben.', normal: '60 Wellen bis zum Panzerkreuzer.', hard: '80 Wellen bis zur Sturmschmiede, höhere Preise.', extreme: '80 Wellen, 50 Leben, teure Preise. Nur für Meister.' }[setup.diff];
    for (const b of $('modeSeg').querySelectorAll('button')) { const on = b.dataset.mode === setup.mode; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }
    $('modeWaves').textContent = d.waves + ' Wellen';
    $('modeBest').textContent = 'Bestwert: ' + (PR.state.maps[map.id].endless ? 'Welle ' + PR.state.maps[map.id].endless : '–');
    // Held: genau einer pro Partie
    if (!TW.HERO_ORDER.includes(setup.hero)) setup.hero = TW.HERO_ORDER.includes(PR.state.prefs.hero) ? PR.state.prefs.hero : TW.HERO_ORDER[0];
    const hl = $('heroList'); hl.innerHTML = '';
    for (const id of TW.HERO_ORDER) {
      const h = TW.TOWERS[id], on = setup.hero === id;
      const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'radio'); b.className = 'sd-hero-card' + (on ? ' on' : '');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.innerHTML = `<img alt="" src="${A.portrait(id, { a: 0, b: 0, c: 0 }, 112)}"><span class="sd-hero-evo" aria-hidden="true"><img alt="" src="${A.portrait(id, { a: 9, b: 0, c: 0 }, 56)}"><small>Lv 10</small></span>
        <span class="sd-hero-txt"><b>${esc(h.name)}</b><em>${esc(h.title)}</em><small>${esc(h.strengths.join(' · '))}</small></span>`;
      b.addEventListener('click', () => { setup.hero = id; PR.setPref('hero', id); AU.play('click'); renderSetup(); });
      hl.appendChild(b);
    }
    const cl = $('chalList'); cl.innerHTML = '';
    for (const c of Object.values(EN.CHALLENGES)) {
      const done = PR.state.maps[map.id].chal.includes(c.id);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'sd-chip' + (setup.chal[c.id] ? ' on' : '');
      b.setAttribute('aria-pressed', setup.chal[c.id] ? 'true' : 'false');
      b.innerHTML = `<b>${esc(c.name)}${done ? ' ' + icon('check') : ''}</b><small>${esc(c.desc)}</small>`;
      b.addEventListener('click', () => { setup.chal[c.id] = !setup.chal[c.id]; AU.play('click'); renderSetup(); });
      cl.appendChild(b);
    }
    const cash = Math.round(d.cash * (setup.chal.thrift ? 0.6 : 1));
    $('startInfo').textContent = `${d.name} · ${setup.mode === 'endless' ? 'Endlos' : d.waves + ' Wellen'} · ${cash} Startgeld · du startest die erste Welle selbst`;
    hydrate($('screenSetup'));
  }
  $('modeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; setup.mode = b.dataset.mode; AU.play('click'); renderSetup(); });
  $('btnStart').addEventListener('click', () => { AU.unlock(); startGame(null); });

  /* ================================================================ Spielstart: Karte laden, KEINE Welle */
  function startGame(restore) {
    const opts = restore
      ? { mapId: restore.mapId, difficulty: restore.difficulty, mode: restore.mode, challenges: restore.chal || {}, seed: restore.rng, restore, hero: restore.hero && restore.hero.id }
      : { mapId: setup.mapId, difficulty: setup.diff, mode: setup.mode, challenges: Object.assign({}, setup.chal), seed: (Date.now() % 1e9) | 0, hero: setup.hero };
    const api = SIM.create(opts);
    api.sim.autoWave = !!PR.state.prefs.autoWave;
    api.sim._typesUsed = [];
    if (!renderer) { renderer = RD.create($('gameCanvas')); setupInput(); }
    renderer.quality = PR.state.prefs.fx;
    renderer.reduced = !!(window.SpioniroUI && window.SpioniroUI.prefs && window.SpioniroUI.prefs.motion === 'reduce') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeFxPop(); game = { api, map: api.sim.map, speed: 1, paused: false, ended: false, selected: null, placing: null, playSec: 0, abilitySig: '', upSig: '', nextSig: '', tipStep: 0 };
    show('game');
    layoutGame();
    renderer.setMap(game.map, api.sim.routes);
    buildShop();
    hideUp();
    $('speedLabel').textContent = '1×';
    $('autoWave').checked = api.sim.autoWave;
    $('bossBar').classList.add('hidden');
    $('introCard').classList.add('hidden');
    $('readyCard').classList.toggle('hidden', api.sim.wave > 0);
    updateHud(true);
    updateNext();
    if (restore) banner(`Weiter ab Welle <b>${api.sim.wave + 1}</b><small>Starte die Welle, wenn du bereit bist</small>`);
    else banner(`<b>${esc(game.map.name)}</b><small>${esc(api.sim.diff.name)}${api.sim.mode === 'endless' ? ' · Endlos' : ''} · ${fmt(api.sim.money)} Startgeld</small>`, 'big');
    if (PR.state.prefs.tips && PR.state.stats.games < 2 && !restore) game.tipStep = 1;
    if (matchMedia('(orientation: portrait) and (max-width: 900px)').matches) setTimeout(() => toast('Tipp: Quer gehalten wird das Spielfeld größer.'), 2400);
  }

  /* Spielfläche an die verfügbare Größe anpassen */
  function layoutGame() {
    if (!renderer || view !== 'game') return;
    renderer.resize();
    // Die Leiste oben (Status, Start, Tempo) überdeckt die Karte nicht
    const hr = $('topHud').getBoundingClientRect(), sr = $('stage').getBoundingClientRect();
    const padT = hr.height ? Math.max(0, hr.bottom - sr.top) + 4 : 0;
    renderer.setPad({ t: padT });
    if (game && game.selected) placeUpPanel();
  }
  window.addEventListener('resize', () => { if (view === 'game') layoutGame(); if (homeR && view === 'home') homeR.resize(); });
  if (window.ResizeObserver) new ResizeObserver(() => { if (view === 'game') layoutGame(); }).observe($('stage'));

  /* ================================================================ Turmshop */
  function buildCats() {
    const box = $('catTabs');
    box.innerHTML = [['all', 'Alle', '#e8def8']].concat(TW.CAT_ORDER.map(k => [k, TW.CATS[k].name, TW.CATS[k].color]))
      .map(([k, n, c]) => `<button type="button" role="tab" data-cat="${k}" class="${shopCat === k ? 'on' : ''}" aria-selected="${shopCat === k}" style="--cat:${c}"><i class="sd-dot"></i>${esc(n)}</button>`).join('');
  }
  $('catTabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    shopCat = b.dataset.cat; AU.play('click');
    buildCats(); filterCards();
  });
  function filterCards() {
    for (const c of $('towerCards').children) c.classList.toggle('hidden', shopCat !== 'all' && TW.TOWERS[c.dataset.type].cat !== shopCat && !TW.TOWERS[c.dataset.type].hero);
  }
  function buildShop() {
    buildCats();
    const box = $('towerCards'); box.innerHTML = '';
    const heroId = game.api.sim.hero && game.api.sim.hero.id;
    for (const id of (heroId ? [heroId] : []).concat(TW.ORDER)) {
      const def = TW.TOWERS[id], cat = TW.CATS[def.cat];
      const card = document.createElement('div');
      card.className = 'sd-card' + (def.hero ? ' hero' : ''); card.dataset.type = id; card.style.setProperty('--cat', cat.color);
      card.setAttribute('role', 'button'); card.tabIndex = 0;
      card.setAttribute('aria-label', `${def.name} kaufen`);
      card.title = `${def.name} – ${def.role}`;
      card.innerHTML = `${def.hero ? '<span class="sd-card-tag">Held</span>' : ''}<img alt="" src="${A.portrait(id, null, 112)}"><span class="sd-card-name">${esc(def.name)}</span>
        <span class="sd-card-cost">${icon('coins')}<b data-cost>${fmt(game.api.costAt(id))}</b></span>
        <button type="button" class="sd-info" aria-label="Info zu ${esc(def.name)}" title="Eigenschaften und Skill-Tree">i</button>`;
      card.querySelector('.sd-info').addEventListener('pointerdown', e => e.stopPropagation());
      card.querySelector('.sd-info').addEventListener('click', e => { e.stopPropagation(); AU.play('click'); openInfo(id, null); });
      card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); beginPlace(id, false); } });
      attachCardDrag(card, id);
      box.appendChild(card);
    }
    filterCards();
    hydrate($('shop'));
  }
  function updateShop() {
    const money = game.api.sim.money;
    for (const c of $('towerCards').children) {
      const def = TW.TOWERS[c.dataset.type], h = game.api.sim.hero;
      const placed = !!(def.hero && h && h.tower);
      const cost = game.api.costAt(c.dataset.type);
      const el = c.querySelector('[data-cost]');
      const txt = placed ? 'Lv ' + h.level : fmt(cost);
      if (el.textContent !== txt) el.textContent = txt;
      c.classList.toggle('placed', placed);
      c.classList.toggle('poor', !placed && money < cost);
      c.classList.toggle('active', !!(game.placing && game.placing.type === c.dataset.type));
    }
  }

  /* ================================================================ Platzieren */
  function beginPlace(type, drag) {
    if (!game || game.ended) return;
    const def = TW.TOWERS[type];
    if (def.hero && game.api.sim.hero && game.api.sim.hero.tower) { AU.play('error'); toast(`${def.name} steht schon auf dem Feld – er steigt von selbst im Level auf.`); selectTower(game.api.sim.hero.tower); return; }
    const cost = game.api.costAt(type);
    if (game.api.sim.money < cost) { AU.play('error'); toast(`Zu wenig Geld für ${def.name} (${fmt(cost)}).`); return; }
    selectTower(null);
    $('readyCard').classList.add('hidden');
    game.placing = { type, x: -999, y: -999, ok: false, drag: !!drag, set: false };
    $('placeBar').classList.remove('hidden');
    $('placeText').textContent = `${def.name}: ${drag ? 'auf eine Insel ziehen' : touchUI() ? 'Inselfläche antippen' : 'auf eine freie Inselfläche klicken'}`;
    setPlaceFx('', false);
    $('placeOk').hidden = true;
    updateShop();
  }
  function endPlace() {
    if (!game) return;
    game.placing = null;
    if (!game.aiming) { $('placeBar').classList.add('hidden'); setPlaceFx('', false); }
    updateShop();
  }
  function setPlaceFx(text, bad) { const el = $('placeFx'); el.textContent = text; el.classList.toggle('bad', !!bad); el.hidden = !text; }
  /* Welche Effekte gelten an dieser Stelle? (Verstärker in Reichweite) und was verstärkt der neue Turm selbst? */
  function placeEffects(type, x, y) {
    const st = SIM.foldStats(type, { a: 0, b: 0, c: 0 }), api = game.api;
    const parts = [];
    const src = api.auraSourcesAt(x, y, null);
    if (src.length) parts.push('Im Effektbereich: ' + src.map(o => `${TW.TOWERS[o.type].name} (${auraTexts(o.stats).join(', ')})`).join(' · '));
    const aura = SIM.hasAura(st);
    if (aura) {
      const n = api.sim.towers.filter(o => Math.hypot(o.x - x, o.y - y) <= st.range).length;
      parts.push(`${TW.TOWERS[type].name} verstärkt hier ${n} ${n === 1 ? 'Turm' : 'Türme'}: ${auraTexts(st).join(', ')}`);
    }
    return { text: parts.join('\n'), recv: src.length, aura };
  }
  function updateGhost(x, y) {
    const P = game.placing; if (!P) return;
    P.x = x; P.y = y;
    const res = game.api.canPlace(P.type, x, y);
    P.ok = res.ok; P.reason = res.reason;
    if (P.ok && game.api.sim.money < game.api.costAt(P.type, x, y)) { P.ok = false; P.reason = 'Zu wenig Geld'; }
    P.recv = 0; P.aura = false;
    if (P.ok) { const f = placeEffects(P.type, x, y); P.recv = f.recv; P.aura = f.aura; setPlaceFx(f.text, false); }
    else setPlaceFx(x > -500 ? (P.reason || '') : '', true);
  }
  function commitPlace() {
    const P = game.placing; if (!P) return false;
    if (!P.ok) { AU.play('error'); toast(P.reason || 'Hier kann nicht gebaut werden.'); return false; }
    const t = game.api.place(P.type, P.x, P.y);
    if (!t) { AU.play('error'); return false; }
    if (!game.api.sim._typesUsed.includes(P.type)) game.api.sim._typesUsed.push(P.type);
    endPlace();
    if (t.stats.behavior === 'gatling' && !t.stats.autoAim) { selectTower(t); startAim(t); }  // Minigun: gleich die Schussrichtung einstellen
    else if (TW.TOWERS[P.type].hero) selectTower(t);
    return true;
  }
  $('placeOk').addEventListener('click', () => commitPlace());
  $('placeCancel').addEventListener('click', () => { AU.play('click'); if (game && game.aiming) stopAim(); else endPlace(); });

  /* ---------- Minigun: Schussbahn einstellen ---------- */
  function startAim(t) {
    if (!game || !t || t.stats.behavior !== 'gatling' || t.stats.autoAim) return;
    game.aiming = t; game.aimCursor = null;
    $('upPanel').classList.add('hidden');
    $('placeBar').classList.remove('hidden'); $('placeOk').hidden = true;
    $('placeText').textContent = touchUI() ? 'Schussrichtung: Zielpunkt auf dem Spielfeld antippen' : 'Schussrichtung: Zielpunkt auf dem Spielfeld anklicken';
    setPlaceFx('Die Minigun feuert dauerhaft in diese Richtung. Die Kugeln fliegen unbegrenzt weit und streuen dabei immer breiter.', false);
  }
  function stopAim(keepPanelClosed) {
    if (!game || !game.aiming) return;
    game.aiming = null; game.aimCursor = null;
    $('placeBar').classList.add('hidden'); setPlaceFx('', false);
    if (game.selected && !keepPanelClosed) { $('upPanel').classList.remove('hidden'); game.upSig = ''; renderUp(); placeUpPanel(); }
  }
  function finishAim(x, y) {
    const t = game.aiming;
    if (!game.api.setAim(t, x, y)) { AU.play('error'); toast('Zu nah an der Minigun – weiter weg zielen.'); return; }
    AU.play('place'); stopAim();
  }

  function attachCardDrag(card, type) {
    let start = null;
    card.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: false, touch: e.pointerType !== 'mouse' };
      try { card.setPointerCapture(e.pointerId); } catch (_) {}
    });
    card.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return;
      if (!start.drag && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 14) {
        // Wischen in der (Handy-)Kartenleiste nicht als Ziehen werten
        const horiz = Math.abs(e.clientX - start.x) > Math.abs(e.clientY - start.y) * 1.2;
        const vert = Math.abs(e.clientY - start.y) > Math.abs(e.clientX - start.x) * 1.2;
        const stripScroll = start.touch && ((horiz && $('shop').classList.contains('sd-shop')) && matchMedia('(orientation: portrait)').matches);
        const listScroll = start.touch && vert && !matchMedia('(orientation: portrait)').matches;
        if (stripScroll || listScroll) { start = null; return; }
        start.drag = true; beginPlace(type, true);
      }
      if (start.drag && game && game.placing) {
        const rect = $('gameCanvas').getBoundingClientRect();
        const off = start.touch ? 46 : 0;
        const w = renderer.toWorld(e.clientX - rect.left, e.clientY - rect.top - off);
        updateGhost(w.x, w.y);
      }
    });
    const up = e => {
      if (!start || e.pointerId !== start.id) return;
      const s = start; start = null;
      if (s.drag) {
        if (game && game.placing) {
          const rect = $('gameCanvas').getBoundingClientRect();
          const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
          if (inside && game.placing.ok) commitPlace(); else endPlace();
        }
      } else if (e.type === 'pointerup') {
        AU.unlock();
        if (game && game.placing && game.placing.type === type) endPlace(); else beginPlace(type, false);
      }
    };
    card.addEventListener('pointerup', up);
    card.addEventListener('pointercancel', up);
  }

  /* ================================================================ Eingabe auf dem Feld */
  function setupInput() {
    const cv = $('gameCanvas');
    const ptrs = new Map();
    const local = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('pointerdown', e => {
      AU.unlock();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      const p = local(e);
      ptrs.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now(), type: e.pointerType });
    });
    cv.addEventListener('pointermove', e => {
      const p = local(e);
      const q = ptrs.get(e.pointerId);
      if (!q) {
        if (e.pointerType === 'mouse' && game && game.placing) { const w = renderer.toWorld(p.x, p.y); updateGhost(w.x, w.y); }
        if (e.pointerType === 'mouse' && game) { const w = renderer.toWorld(p.x, p.y); if (game.aiming) game.aimCursor = w; cv.style.cursor = game.aiming ? 'crosshair' : (renderer.badgeAt(w.x, w.y) || towerAt(w.x, w.y)) ? 'pointer' : game.placing ? 'copy' : 'default'; }
        return;
      }
      q.x = p.x; q.y = p.y;
      if (Math.hypot(p.x - q.sx, p.y - q.sy) > 8) q.moved = true;
      if (game && game.aiming) game.aimCursor = renderer.toWorld(p.x, p.y);
      if (game && game.placing && (e.pointerType === 'mouse' || q.moved)) {
        const w = renderer.toWorld(p.x, p.y - (e.pointerType === 'mouse' ? 0 : 40));
        updateGhost(w.x, w.y);
        if (e.pointerType !== 'mouse') { const P = game.placing; P.set = true; $('placeOk').hidden = false; $('placeOk').disabled = !P.ok; }
      }
    });
    const end = e => {
      const q = ptrs.get(e.pointerId);
      ptrs.delete(e.pointerId);
      if (!q || e.type === 'pointercancel' || !game) return;
      const p = local(e);
      if (game.aiming) {
        const w = renderer.toWorld(p.x, p.y);
        if (towerAt(w.x, w.y) === game.aiming) stopAim(); else finishAim(w.x, w.y);
        return;
      }
      if (q.moved && !game.placing) return;
      const w = renderer.toWorld(p.x, p.y - (q.type === 'mouse' || !q.moved ? 0 : 40));
      if (game.placing) {
        updateGhost(w.x, w.y);
        const P = game.placing;
        if (q.type === 'mouse') { commitPlace(); return; }
        // Touch: zweistufig – Vorschau setzen, dann bestätigen (oder dieselbe Stelle erneut antippen)
        if (P.set && !q.moved && Math.hypot(P.lastX - w.x, P.lastY - w.y) < 18) { commitPlace(); return; }
        P.set = true; P.lastX = w.x; P.lastY = w.y;
        $('placeOk').hidden = false; $('placeOk').disabled = !P.ok;
        $('placeText').textContent = P.ok ? 'Bauen tippen oder Stelle erneut antippen' : (P.reason || 'Hier nicht möglich');
        return;
      }
      if (performance.now() - q.t > 700) return;
      // Effektsymbol über einem Turm: Erklärung öffnen
      const wb = renderer.toWorld(p.x, p.y), bd = renderer.badgeAt(wb.x, wb.y);
      if (bd) { AU.play('click'); openFxPop(bd.tid, bd.sid); return; }
      closeFxPop();
      const t = towerAt(w.x, w.y);
      if (t) { AU.play('click'); selectTower(t); } else if (game.selected) selectTower(null);
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && game && game.placing && !game.placing.drag) game.placing.x = -999; });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); closeFxPop(); if (game && game.aiming) stopAim(); else if (game && game.placing) endPlace(); else selectTower(null); });
  }
  function towerAt(x, y) {
    if (!game) return null;
    let best = null, bd = 1e9;
    for (const t of game.api.sim.towers) {
      const d = Math.min(Math.hypot(t.x - x, t.y - y), Math.hypot(t.x - x, t.y - 26 - y));
      if (d < 28 && d < bd) { bd = d; best = t; }
    }
    return best;
  }

  /* ================================================================ Werte & Texte (aus denselben Daten) */
  const pct = v => Math.round(v * 100) + ' %';
  function dtypeInfo(s) {
    const dt = TW.DTYPES[s.dtype];
    const blocked = dt.blocked.filter(b => !(b === 'iron' && s.ironPop) && !(b === 'dark' && s.darkPop) && !(b === 'white' && s.whitePop));
    const names = { iron: 'Eisen', dark: 'Schwarz/Sturm', white: 'Weiß/Sturm' };
    return { name: dt.name, color: dt.color, blocked: blocked.map(b => names[b]) };
  }
  function attackSpeed(rate) { return rate > 0 ? dec(1 / rate, 2) + ' s' : '–'; }
  /* Liste der genauen Werteänderungen zwischen zwei Stat-Ständen */
  function statDelta(a, b) {
    const out = [];
    const num = (k, label, f) => { const x = a[k] || 0, y = b[k] || 0; if (Math.abs(x - y) > 1e-9) out.push(`${label}: ${f ? f(x) : dec(x, 2)} → ${f ? f(y) : dec(y, 2)}`); };
    num('dmg', 'Schaden');
    num('pierce', 'Durchschlag');
    if (Math.abs((a.rate || 0) - (b.rate || 0)) > 1e-9 && a.rate > 0) out.push(`Angriffstempo: ${attackSpeed(a.rate)} → ${attackSpeed(b.rate)}`);
    num('range', 'Reichweite', v => fmt(v));
    num('multi', 'Geschosse pro Angriff');
    num('splash', 'Explosionsradius', v => fmt(v));
    num('spread', 'Streuung (Kegel)', v => dec(v * 2 * 57.2958, 1) + '°');
    num('loops', 'Umläufe pro Wurf');
    num('minRange', 'Mindestreichweite', v => fmt(v));
    if (a.dtype !== b.dtype) out.push(`Schadensart: ${TW.DTYPES[a.dtype].name} → ${TW.DTYPES[b.dtype].name}`);
    const flag = (k, label) => { if (!a[k] && b[k]) out.push(label); };
    flag('camo', 'Erkennt Tarnung'); flag('ironPop', 'Trifft Eisen'); flag('darkPop', 'Explosionen treffen Schwarz/Sturm'); flag('homing', 'Zielsuchend'); flag('line', 'Strahl trifft alles auf einer Linie'); flag('autoAim', 'Richtet sich selbst auf Gegner aus – keine manuelle Schussrichtung nötig');
    flag('stripCamo', 'Entfernt Tarnung bei Treffern'); flag('stripRegen', 'Stoppt Nachwachsen');
    flag('auraCamo', 'Aura: Tarnsicht für Türme in Reichweite'); flag('auraIron', 'Aura: Türme treffen Eisen'); flag('auraDark', 'Aura: Explosionen treffen Schwarz/Sturm'); flag('auraWhite', 'Aura: Frost trifft Weiß/Sturm');
    num('vsBoss', 'Schaden gegen Zeppeline', v => '×' + dec(1 + v, 1));
    num('vsStein', 'Extra-Schaden gegen Stein/Verstärkt', v => '+' + dec(v, 1));
    num('auraRate', 'Aura-Tempo', v => '+' + pct(v)); num('auraRange', 'Aura-Reichweite', v => '+' + pct(v)); num('auraPierce', 'Aura-Durchschlag', v => '+' + dec(v, 0)); num('auraDmg', 'Aura-Schaden', v => '+' + dec(v, 0));
    num('auraDiscount', 'Rabatt in Reichweite', pct); num('auraCash', 'Mehr Münzen in Reichweite', v => '+' + pct(v));
    num('income', 'Münzen nach jeder Welle', v => '+' + fmt(v)); num('ironCash', 'Münzen je Eisenschicht', v => '+' + fmt(v)); num('bossSlow', 'Bremst Zeppeline', pct);
    const obj = (k, f) => { const x = a[k], y = b[k]; if (JSON.stringify(x || null) !== JSON.stringify(y || null) && y) out.push(f(y, x)); };
    obj('burn', y => `Brand: ${dec(y.dps, 1)} Schaden/s für ${dec(y.dur, 1)} s`);
    obj('slow', y => `Verlangsamt um ${pct(y.pct)} (${dec(y.dur, 1)} s)`);
    obj('freeze', y => `Friert ${dec(y.dur, 1)} s ein`);
    obj('stun', y => `Lähmt ${dec(y.dur, 1)} s (${pct(y.chance == null ? 1 : y.chance)} der Treffer)`);
    obj('knock', y => `Wirft ${pct(y.chance || 1)} der Getroffenen ${fmt(y.dist)} px zurück`);
    obj('crit', y => `${pct(y.chance)} Volltreffer mit ×${dec(y.mult, 1)} Schaden`);
    obj('chain', y => `Kettentreffer auf ${y.n} weitere Gegner`);
    obj('shards', y => `${y.n} Splitter à ${y.dmg} Schaden`);
    obj('burst', y => y.splash ? `Jeder ${y.every}. Angriff: Explosion (${fmt(y.dmg)} Schaden, Radius ${y.splash})` : `Jeder ${y.every}. Angriff: Haftbombe mit ${fmt(y.dmg)} Schaden`);
    obj('cluster', y => `${y.n} Streubomben à ${y.dmg} Schaden`);
    obj('rockets', y => `${y.n} Raketen à ${y.dmg} Schaden alle ${dec(y.every, 1)} s`);
    obj('sentry', y => `Geschütze: max. ${y.max}, alle ${y.every} s, ${y.dmg} Schaden`);
    obj('spikes', y => `Fallen: alle ${y.every} s, ${y.pierce} Treffer à ${y.dmg} Schaden`);
    obj('patch', y => y.root ? `Wurzelfeld alle ${dec(y.every, 1)} s: Gegner sitzen fest (${y.dur} s${y.dps ? ', ' + y.dps + ' Schaden/s' : ''})`
      : y.kind === 'glue' ? `Klebefeld alle ${dec(y.every, 1)} s: −${pct(y.slow)} für ${y.dur} s`
      : y.kind === 'vine' ? `Wurzelfeld alle ${dec(y.every, 1)} s: −${pct(y.slow)}${y.dps ? ', ' + y.dps + ' Schaden/s' : ''}`
      : y.dps ? `Feuerfeld: ${y.dps} Schaden/s, ${y.dur} s` : `Eisfeld: −${pct(y.slow)} für ${y.dur} s`);
    obj('napalm', y => `Napalm: jeder Einschlag brennt ${y.dur} s lang (${y.dps} Schaden/s)`);
    obj('flame', y => `Flammenstrahl: ${y.dmg} Schaden, ${y.rate}× pro s, Reichweite ${y.range}`);
    obj('phoenix', y => `Phönix: ${y.dmg} Schaden, ${y.rate}× pro s`);
    obj('tornado', y => `Wirbelsturm alle ${dec(y.every, 1)} s: ${y.n} Gegner ${y.dist} px zurück`);
    obj('brew', y => `Elixier für ${y.n} Türme: +${pct(y.rate)} Tempo, +${y.dmg} Schaden, +${y.pierce} Durchschlag (${y.dur} s)`);
    obj('shrink', y => `Alle ${y.every} s schrumpft ein Gegner zu Rot`);
    obj('brittle', y => `Spröde: +${y.add} Schaden je Treffer (${y.dur} s)`);
    obj('blizzard', y => `Dauerhafte Kältezone −${pct(y.slow)}`);
    obj('sacks', y => `${y.n} Münzsäcke à ${y.amt} pro Welle`);
    if ((b.sacksExtra || 0) > (a.sacksExtra || 0)) out.push(`+${b.sacksExtra - (a.sacksExtra || 0)} Münzsack pro Welle`);
    obj('interest', y => `${pct(y.pct)} Zinsen nach jeder Welle (max. ${fmt(y.cap)})`);
    if (b.ability && (!a.ability || a.ability.name !== b.ability.name || a.ability.cd !== b.ability.cd)) out.push(`Fähigkeit „${b.ability.name}“ (Abklingzeit ${b.ability.cd} s)`);
    num('projSpeed', 'Geschosstempo', v => fmt(v));
    return out;
  }
  /* ================================================================ Effekte eines Turms */
  /* Was bekommen Türme in Reichweite? (Auren, Elixiere, Rabatte) */
  function auraTexts(s) {
    const o = [];
    if (s.auraRate) o.push('Tempo +' + pct(s.auraRate));
    if (s.auraRange) o.push('Reichweite +' + pct(s.auraRange));
    if (s.auraPierce) o.push('Durchschlag +' + dec(s.auraPierce, 0));
    if (s.auraDmg) o.push('Schaden +' + dec(s.auraDmg, 0));
    if (s.auraCamo) o.push('Tarnsicht');
    if (s.auraIron) o.push('Treffen Eisen');
    if (s.auraDark) o.push('Explosionen treffen Schwarz/Sturm');
    if (s.auraWhite) o.push('Frost trifft Weiß/Sturm');
    if (s.auraDiscount) o.push('Preise −' + pct(s.auraDiscount));
    if (s.auraCash) o.push('Münzen je Schicht +' + pct(s.auraCash));
    if (s.brew) {
      const b = s.brew, w = [];
      if (b.rate) w.push('Tempo +' + pct(b.rate)); if (b.dmg) w.push('Schaden +' + b.dmg); if (b.pierce) w.push('Durchschlag +' + b.pierce);
      o.push(`Elixier für ${b.n || 1} ${(b.n || 1) === 1 ? 'Turm' : 'Türme'} (${w.join(', ')}, ${b.dur || 8} s)`);
    }
    return o;
  }
  /* Eigene Effekte (ohne Grundwerte und ohne Auren) */
  function ownTexts(s) {
    const a = { dtype: s.dtype, dmg: s.dmg, pierce: s.pierce, rate: s.rate, range: s.range, multi: s.multi, splash: s.splash, projSpeed: s.projSpeed, ability: null };
    return statDelta(a, s)
      .filter(l => !/^(Aura|Rabatt in Reichweite|Mehr Münzen in Reichweite|Elixier)/.test(l))
      .map(l => l.includes(' → ') ? l.replace(/: [^:→]*→ /, ': ') : l);
  }
  const hashStr = str => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; };
  const chips = list => list.map(x => `<span>${esc(x)}</span>`).join('');
  /* t = platzierter Turm (dann auch „Erhält“) oder null (nur Grundeffekte der Einheit) */
  function effectsHtml(stats, t) {
    const own = ownTexts(stats), give = auraTexts(stats), parts = [];
    if (give.length) {
      let n = '';
      if (t && game && view === 'game') { const r = stats.brew ? t.eff.range : stats.range; n = ` – gerade ${game.api.sim.towers.filter(o => o !== t && Math.hypot(o.x - t.x, o.y - t.y) <= r).length} Türme`; }
      parts.push(`<div class="sd-fx give"><b>${icon('users')} Verstärkt Türme in Reichweite${n}</b><div class="sd-chips">${chips(give)}</div></div>`);
    }
    if (own.length) parts.push(`<div class="sd-fx own"><b>${icon('star')} Eigene Effekte</b><div class="sd-chips">${chips(own)}</div></div>`);
    if (t && game && view === 'game') {
      const src = game.api.auraSourcesAt(t.x, t.y, t);
      if (src.length) parts.push(`<div class="sd-fx recv"><b>${icon('gift')} Erhält Effekte</b>${src.map(o => `<div class="sd-fx-src"><em>${esc(TW.TOWERS[o.type].name)}</em><div class="sd-chips">${chips(auraTexts(o.stats))}</div></div>`).join('')}</div>`);
    }
    return parts.join('');
  }
  function baseStatsHtml(s, eff) {
    const dt = dtypeInfo(s);
    const rate = eff ? eff.rate : s.rate, range = eff ? eff.range : s.range, pierce = eff ? eff.pierce : s.pierce, dmg = (s.dmg || 0) + (eff ? eff.dmgAdd : 0);
    const attack = s.behavior !== 'support' && s.behavior !== 'merchant';
    const rows = attack ? [
      ['Angriffstyp', `<span class="sd-dt" style="--dt:${dt.color}">${esc(dt.name)}</span>`, 'target'],
      ['Schaden', fmt(dmg) + (s.multi > 1 ? ` × ${s.multi}` : ''), 'sword'],
      ['Angriffstempo', attackSpeed(rate), 'timer'],
      s.behavior === 'gatling' ? ['Reichweite', s.autoAim ? 'Zielerfassung ' + fmt(range) : 'unbegrenzt', 'eye'] : s.behavior === 'mortar' ? ['Reichweite', `${fmt(s.minRange || 0)}–${fmt(range)}`, 'eye'] : ['Reichweite', fmt(range), 'eye'],
      ['Durchschlag', fmt(pierce), 'bolt']
    ].concat(s.behavior === 'gatling' && !s.line ? [['Streuung', dec((s.spread || 0) * 2 * 57.2958, 1) + '° Kegel', 'target']] : []) : [['Wirkung', s.behavior === 'merchant' ? 'Einkommen' : 'Verstärkung', 'users'], ['Reichweite', fmt(range), 'eye']];
    const flags = [];
    if (attack) {
      const camo = eff ? eff.camo : s.camo;
      if (s.behavior === 'gatling') flags.push(`<span class="yes">${icon('eye')} Kugeln treffen auch Getarnte</span>`);
      else flags.push(`<span class="${camo ? 'yes' : 'no'}">${icon('eye')} ${camo ? 'Erkennt Tarnung' : 'Keine Tarnsicht'}</span>`);
      flags.push(dt.blocked.length && !(eff && eff.ironPop && dt.blocked.length === 1 && dt.blocked[0] === 'Eisen') ? `<span class="no" title="Diese Gegner sind immun gegen ${esc(dt.name)}">${icon('shield')} Prallt ab: ${esc(dt.blocked.join(', '))}</span>` : `<span class="yes">${icon('shield')} Trifft alle Typen</span>`);
    }
    return `<div class="sd-stat-grid">${rows.map(r => `<div>${icon(r[2])}<span>${r[0]}</span><b>${r[1]}</b></div>`).join('')}</div><div class="sd-flags">${flags.join('')}</div>`;
  }

  /* ================================================================ Skill-Tree (Info-Fenster & Lexikon) */
  /* Jeder Knoten zeigt nur Icon und Namen. Antippen zeigt darunter Wirkung, genaue Werte und Preis. */
  function skillTreeHtml(id, owned) {
    const def = TW.TOWERS[id];
    return `<div class="sd-tree${def.hero ? ' is-hero' : ''}" data-tower="${id}">${['a', 'b', 'c'].filter(p => def.paths[p].ups.length).map(p => {
      const path = def.paths[p];
      const nodes = path.ups.map((u, i) => {
        const have = owned && owned[p] > i;
        return `<button type="button" class="sd-node${have ? ' have' : ''}${i === 4 && !def.hero ? ' tier5' : ''}" data-p="${p}" data-i="${i}" title="${esc(u.n)}">
          <img alt="" src="${A.upgradeIcon(u.i, TW.PATH_COL[p], i + 1, 64)}"><b>${esc(u.n)}</b></button>`;
      }).join('<i class="sd-link" aria-hidden="true"></i>');
      return `<section class="sd-tree-row p-${p}"><header><b>${esc(path.name)}</b></header><div class="sd-tree-nodes">${nodes}</div></section>`;
    }).join('')}<div class="sd-tree-detail" aria-live="polite"><p class="sd-note">${icon('info')} ${def.hero ? 'Tippe auf ein Level: darunter steht, was es freischaltet. Der Held steigt automatisch auf – durch zerstörte Schichten und abgeschlossene Wellen.' : 'Tippe auf ein Upgrade: darunter steht, was es macht und was es kostet. Ein Pfad bis Stufe 5, ein zweiter bis Stufe 2.'}</p></div></div>`;
  }
  function bindTree(root) {
    const tree = root.querySelector('.sd-tree'); if (!tree) return;
    const id = tree.dataset.tower, def = TW.TOWERS[id];
    const costMul = game && view === 'game' ? game.api.sim.diff.cost : 1;
    tree.addEventListener('click', e => {
      const n = e.target.closest('.sd-node'); if (!n) return;
      AU.play('click');
      for (const x of tree.querySelectorAll('.sd-node.sel')) x.classList.remove('sel');
      n.classList.add('sel');
      const p = n.dataset.p, i = +n.dataset.i, u = def.paths[p].ups[i];
      const before = { a: 0, b: 0, c: 0 }, after = { a: 0, b: 0, c: 0 }; before[p] = i; after[p] = i + 1;
      const delta = statDelta(SIM.foldStats(id, before), SIM.foldStats(id, after));
      tree.querySelector('.sd-tree-detail').innerHTML = `<img alt="" src="${A.upgradeIcon(u.i, TW.PATH_COL[p], i + 1, 64)}">
        <div><span class="sd-eyebrow">${def.hero ? 'Level ' + (i + 2) : esc(def.paths[p].name) + ' · Stufe ' + (i + 1)}</span><b>${esc(u.n)}</b><p>${esc(u.d)}</p>
        ${delta.length ? `<ul>${delta.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>
        ${def.hero ? '' : `<span class="sd-cost sd-big-cost">${icon('coins')} ${fmt(SIM.priceRound(u.c * costMul))}</span>`}`;
      hydrate(tree.querySelector('.sd-tree-detail'));
    });
  }
  function towerInfoHtml(id, t) {
    const def = TW.TOWERS[id];
    const s = t ? t.stats : SIM.foldStats(id, { a: 0, b: 0, c: 0 });
    const price = game && view === 'game' ? game.api.costAt(id) : def.cost;
    return `<div class="sd-info-head">
        <img alt="" src="${A.portrait(id, t ? t.paths : null, 200)}">
        <div><h2 id="infoTitle">${esc(def.name)}</h2>
          <small>${esc(def.char)} · ${esc(def.role)} · ${icon('coins')} ${fmt(price)}</small>
          <p>${esc(def.desc)}</p>
          <div class="sd-sw"><span class="good">${def.strengths.map(esc).join('</span><span class="good">')}</span><span class="bad">${def.weaknesses.map(esc).join('</span><span class="bad">')}</span></div>
        </div>
      </div>
      <div class="sd-info-stats">${baseStatsHtml(s, t ? t.eff : null)}</div>
      <div class="sd-fx-box">${effectsHtml(s, t)}</div>
      ${skillTreeHtml(id, t ? t.paths : null)}`;
  }
  function openInfo(id, t) {
    const wasPaused = game ? game.paused : true;
    const inGame = !!(game && view === 'game');
    if (inGame) game.paused = true;  // Info pausiert das Spiel
    $('infoPaused').hidden = !inGame;
    $('infoBody').innerHTML = towerInfoHtml(id, t);
    bindTree($('infoBody'));
    hydrate($('infoModal'));
    openModal('infoModal');
    $('infoModal').dataset.resume = inGame && !wasPaused ? '1' : '';
  }
  function closeInfo() { closeModal('infoModal'); if (game && view === 'game' && $('infoModal').dataset.resume && $('settingsModal').hidden) game.paused = false; }
  $('infoClose').addEventListener('click', closeInfo);
  $('infoModal').addEventListener('click', e => { if (e.target === $('infoModal')) closeInfo(); });

  /* ================================================================ Auswahl & Upgrade-Panel */
  function selectTower(t) {
    if (!game) return;
    if (t) closeFxPop();
    if (game.aiming && game.aiming !== t) stopAim(true);
    game.selected = t;
    if (!t) { hideUp(); return; }
    endPlace();
    game.upSig = ''; game.upOpen = '';
    $('upPanel').classList.remove('hidden');
    renderUp();
    placeUpPanel();
  }
  function hideUp() {
    $('upPanel').classList.add('hidden');
    if (game) game.selected = null;
  }
  /* Upgrade-Fenster immer direkt neben dem Affen (rechts davon, sonst links; auf schmalen Bildschirmen darüber/darunter) */
  function placeUpPanel() {
    const t = game && game.selected; if (!t) return;
    const el = $('upPanel'), st = $('stage');
    const W = st.clientWidth, H = st.clientHeight;
    const top0 = renderer.pad.t + 6;
    el.style.maxHeight = Math.max(160, H - top0 - 6) + 'px';
    const pw = el.offsetWidth, ph = el.offsetHeight;
    const s = renderer.toScreen(t.x, t.y - 24), gap = 34 * Math.max(0.6, renderer.scale);
    let x, y;
    if (W >= pw * 1.7) {
      x = s.x + gap + pw <= W - 6 ? s.x + gap : s.x - gap - pw;
      y = s.y - ph / 2;
    } else {
      x = (W - pw) / 2;
      y = s.y - gap - ph >= top0 ? s.y - gap - ph : s.y + gap;
    }
    x = Math.max(6, Math.min(W - pw - 6, x));
    y = Math.max(top0, Math.min(H - ph - 6, y));
    el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px';
  }
  $('upClose').addEventListener('click', () => { AU.play('click'); selectTower(null); });
  $('upInfo').addEventListener('click', () => { const t = game && game.selected; if (t) { AU.play('click'); openInfo(t.type, t); } });

  function renderUp() {
    const t = game.selected; if (!t) return;
    const api = game.api, sim = api.sim, def = TW.TOWERS[t.type];
    const isHero = !!def.hero;
    const states = ['a', 'b', 'c'].map(p => api.upgradeInfo(t, p));
    const sig = [t.id, t.paths.a, t.paths.b, t.paths.c, t.target, states.map(s => s.state + s.cost).join(), t.abilityCd > 0 ? Math.ceil(t.abilityCd) : 0, Math.round(t.kills / 25), sim.chal.nosell ? 1 : 0, game.upOpen || '', hashStr(effectsHtml(t.stats, t)), t.aimAng == null ? '' : Math.round(t.aimAng * 100), t.stats.autoAim ? 1 : 0, def.hero ? heroSig(sim) : ''].join('|');
    if (sig === game.upSig) return;
    const full = game.upSig.split('|').slice(0, 4).join() !== [t.id, t.paths.a, t.paths.b, t.paths.c].join();
    game.upSig = sig;
    if (full) $('upImg').src = A.portrait(t.type, t.paths, 160);
    $('upName').textContent = def.name;
    $('upSub').textContent = isHero ? `${def.title} · Level ${sim.hero.level} · ${fmt(t.kills)} Schichten` : `${def.char} · Stufe ${t.paths.a}-${t.paths.b}-${t.paths.c} · ${fmt(t.kills)} Schichten`;
    const s = t.stats;
    const attack = s.behavior !== 'support' && s.behavior !== 'merchant';
    const lane = s.behavior === 'gatling';
    const fx = effectsHtml(s, t);
    $('upEffects').innerHTML = fx; $('upEffects').classList.toggle('hidden', !fx);
    // Bedienelemente nur, wenn sie eine Funktion haben: Schussrichtung entfällt mit Zielautomatik, Zielwahl gibt es nur, wenn der Turm selbst Ziele wählt
    $('upAim').classList.toggle('hidden', !(lane && !s.autoAim));
    const tg = $('upTarget'); tg.innerHTML = '';
    const picks = attack && s.behavior !== 'pulse' && (!lane || s.autoAim);   // Frost-Wellen treffen alles in Reichweite: keine Zielwahl nötig
    tg.classList.toggle('hidden', !picks);
    if (picks) for (const m of TW.TARGETING) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = m.name; b.setAttribute('role', 'radio');
      b.className = t.target === m.id ? 'on' : ''; b.setAttribute('aria-checked', t.target === m.id ? 'true' : 'false');
      b.addEventListener('click', () => { api.setTargeting(t, m.id); AU.play('click'); game.upSig = ''; renderUp(); });
      tg.appendChild(b);
    }
    const box = $('upPaths'); box.innerHTML = '';
    box.classList.toggle('hidden', isHero);
    const hb = $('upHero'); hb.classList.toggle('hidden', !isHero);
    if (isHero) hb.innerHTML = heroPanelHtml(def, sim.hero);
    ['a', 'b', 'c'].forEach((p, i) => {
      if (isHero) return;
      const path = def.paths[p], info = states[i], lv = t.paths[p];
      const el = document.createElement('div'); el.className = 'sd-path p-' + p + ' st-' + info.state;
      const pips = [0, 1, 2, 3, 4].map(k => `<i class="${k < lv ? 'on' : ''}" title="${esc(path.ups[k].n)}"></i>`).join('');
      let body = '';
      if (info.state === 'max') body = `<div class="sd-up-max">${icon('crown')} ${esc(path.ups[4].n)} – höchste Stufe</div>`;
      else if (info.state === 'locked' || info.state === 'capped') {
        body = `<div class="sd-up-locked">${icon('lock')} ${info.state === 'locked' ? 'Gesperrt: nur zwei Pfade pro Turm.' : 'Nebenpfad: höchstens Stufe 2.'}</div>`;
      } else {
        const up = info.up;
        const open = game.upOpen === p;
        const before = SIM.foldStats(t.type, t.paths), nx = Object.assign({}, t.paths); nx[p]++;
        const delta = open ? statDelta(before, SIM.foldStats(t.type, nx)) : [];
        const why = info.state === 'locked' ? 'Gesperrt: nur zwei Pfade pro Turm.' : info.state === 'capped' ? 'Nebenpfad: höchstens Stufe 2.' : info.state === 'money' ? `Es fehlen ${fmt(info.cost - sim.money)} Münzen.` : '';
        body = `<button type="button" class="sd-up-name" data-open="${p}" aria-expanded="${open}" title="Antippen: Wirkung anzeigen"><img class="sd-up-icon" alt="" src="${A.upgradeIcon(up.i, TW.PATH_COL[p], lv + 1, 64)}"><b>${esc(up.n)}</b></button>
          <button type="button" class="sd-buy" data-p="${p}" ${info.state === 'ok' ? '' : 'disabled'} aria-label="${esc(path.name)}: ${esc(up.n)} für ${fmt(info.cost)} kaufen">${info.state === 'locked' || info.state === 'capped' ? icon('lock') : icon('coins') + ' ' + fmt(info.cost)}</button>
          ${open ? `<div class="sd-up-desc"><p>${esc(up.d)}</p>${delta.length ? `<ul>${delta.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<span class="sd-cost">${icon('coins')} ${fmt(info.cost)}</span>${why ? `<em>${esc(why)}</em>` : ''}</div>` : ''}`;
      }
      el.innerHTML = `<div class="sd-path-head"><b>${esc(path.name)}</b><span class="sd-pips">${pips}</span><kbd>${'QWE'[i]}</kbd></div><div class="sd-path-body">${body}</div>`;
      box.appendChild(el);
    });
    box.querySelectorAll('.sd-up-name').forEach(b => b.addEventListener('click', () => { AU.play('click'); game.upOpen = game.upOpen === b.dataset.open ? '' : b.dataset.open; game.upSig = ''; renderUp(); placeUpPanel(); }));
    box.querySelectorAll('.sd-buy').forEach(b => {
      b.addEventListener('click', () => doUpgrade(b.dataset.p));
      b.addEventListener('pointerenter', () => { const p = b.dataset.p; const nx = Object.assign({}, t.paths); nx[p]++; $('upImg').src = A.portrait(t.type, nx, 160); });
      b.addEventListener('pointerleave', () => { $('upImg').src = A.portrait(t.type, t.paths, 160); });
    });
    const ab = $('upAbility');
    if (s.ability) {
      ab.classList.remove('hidden');
      ab.disabled = t.abilityCd > 0;
      ab.querySelector('span').textContent = t.abilityCd > 0 ? `${s.ability.name} (${Math.ceil(t.abilityCd)} s)` : s.ability.name;
    } else ab.classList.add('hidden');
    $('upSell').classList.toggle('hidden', isHero);
    $('upSell').disabled = !!sim.chal.nosell;
    $('upSellLabel').textContent = sim.chal.nosell ? 'Kein Verkauf' : `Verkaufen für ${fmt(api.sellValue(t))}`;
    hydrate($('upPanel'));
  }
  const heroSig = sim => { const h = sim.hero, XP = TW.HERO_XP, a = XP[h.level - 1] || 0, b = XP[h.level] || a + 1; return h.level + ':' + (h.level >= XP.length ? 'max' : Math.floor((h.xp - a) / (b - a) * 50)); };
  function heroPanelHtml(def, h) {
    const XP = TW.HERO_XP, lv = h.level, a = XP[lv - 1] || 0, b = XP[lv] || a + 1, f = lv >= XP.length ? 1 : Math.max(0, Math.min(1, (h.xp - a) / (b - a)));
    return `<div class="sd-hero-lv"><b>Level ${lv}<small> von ${XP.length}</small></b><span>${lv >= XP.length ? 'Höchstes Level' : fmt(Math.floor(h.xp)) + ' / ' + fmt(b) + ' Erfahrung'}</span></div>
      <div class="sd-xp" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(f * 100)}"><i style="width:${(f * 100).toFixed(1)}%"></i></div>
      <ol class="sd-hero-list">${def.paths.a.ups.map((u, i) => `<li class="${lv >= i + 2 ? 'done' : i === lv - 1 ? 'next' : ''}"><em>${i + 2}</em><div><b>${esc(u.n)}</b>${i === lv - 1 ? `<small>${esc(u.d.replace(/^Level \d+: /, ''))}</small>` : ''}</div>${lv >= i + 2 ? icon('check') : ''}</li>`).join('')}</ol>
      <p class="sd-note">Erfahrung sammelt der Held automatisch: durch zerstörte Schichten und jede geschaffte Welle.</p>`;
  }

  /* ================================================================ Effektsymbole: Erklärung */
  const PART_TXT = {
    rate: p => `Angriffstempo +${pct(p.v)}`, range: p => `Reichweite +${pct(p.v)}`, pierce: p => `Durchschlag +${dec(p.v, 0)}`, dmg: p => `Schaden +${dec(p.v, 0)}`,
    camo: () => 'Erkennt getarnte Gegner', iron: () => 'Trifft auch Eisen', dark: () => 'Explosionen treffen Schwarz und Sturm', white: () => 'Frost trifft Weiß und Sturm',
    discount: p => `Preise −${pct(p.v)}`, cash: p => `Münzen je zerstörter Schicht +${pct(p.v)}`, rateMul: p => `Angriffstempo ×${dec(p.v, 1)}`
  };
  function fxDetail(p, t) {
    if (!p.on) return '';
    if (p.k === 'rate' && t.stats.rate > 0) return ` (${dec(t.stats.rate, 2)} → ${dec(t.eff.rate, 2)} Angriffe pro Sekunde)`;
    if (p.k === 'range') return ` (${fmt(t.stats.range)} → ${fmt(t.eff.range)})`;
    return '';
  }
  function openFxPop(tid, sid) { if (!game) return; if (game.selected) selectTower(null); game.fxPop = { tid, sid }; $('fxPop').classList.remove('hidden'); renderFxPop(); }
  function closeFxPop() { if (game) game.fxPop = null; const el = $('fxPop'); if (el) el.classList.add('hidden'); }
  function renderFxPop() {
    const f = game && game.fxPop; if (!f) return;
    const sim = game.api.sim, t = sim.towers.find(x => x.id === f.tid), src = sim.towers.find(x => x.id === f.sid);
    const list = t && src ? game.api.effectsOn(t).filter(e => e.src === src) : [];
    if (!list.length) { closeFxPop(); return; }
    const sd = TW.TOWERS[src.type], td = TW.TOWERS[t.type], el = $('fxPop');
    const kind = e => e.kind === 'brew' ? `Elixier · noch ${Math.ceil(e.remain)} s` : e.kind === 'overdrive' ? `${src.stats.ability ? esc(src.stats.ability.name) : 'Überladung'} · noch ${Math.ceil(e.remain)} s` : 'Aura · wirkt, solange der Turm in Reichweite steht';
    const html = `<header><img alt="" src="${A.portrait(src.type, src.paths, 72)}"><div><b>${esc(sd.name)}</b><small>${esc(sd.char)} verstärkt ${esc(td.name)}</small></div><button type="button" class="sd-x" data-fxclose aria-label="Schließen">×</button></header>`
      + list.map(e => `<section><h4>${kind(e)}</h4><ul>${e.parts.map(p => `<li class="${p.on ? '' : 'off'}">${esc((PART_TXT[p.k] || (() => p.k))(p))}${esc(fxDetail(p, t))}${p.on ? '' : ' <em>– wird von einem stärkeren gleichen Effekt überboten</em>'}</li>`).join('')}</ul></section>`).join('')
      + `<p class="sd-note">Gleiche Effekte stapeln nicht – es zählt der stärkste.</p>`;
    if (el.dataset.sig !== html) { el.innerHTML = html; el.dataset.sig = html; hydrate(el); }
    const b = renderer.badges.find(x => x.tid === f.tid && x.sid === f.sid);
    const st = $('stage'), W = st.clientWidth, H = st.clientHeight, pw = el.offsetWidth, ph = el.offsetHeight;
    const sp = b ? renderer.toScreen(b.x, b.y) : renderer.toScreen(t.x, t.y - 70);
    let x = sp.x - pw / 2, y = sp.y + 22;
    if (y + ph > H - 6) y = Math.max(renderer.pad.t + 4, sp.y - ph - 22);
    el.style.left = Math.round(Math.max(6, Math.min(W - pw - 6, x))) + 'px'; el.style.top = Math.round(Math.max(renderer.pad.t + 4, Math.min(H - ph - 6, y))) + 'px';
  }
  $('fxPop').addEventListener('click', e => { if (e.target.closest('[data-fxclose]')) { AU.play('click'); closeFxPop(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && game && game.fxPop) closeFxPop(); });

  function doUpgrade(p) {
    const t = game && game.selected; if (!t) return;
    const info = game.api.upgradeInfo(t, p);
    if (info.state !== 'ok') { AU.play('error'); if (info.state === 'money') toast(`Es fehlen ${fmt(info.cost - game.api.sim.money)} Münzen.`); return; }
    game.api.upgrade(t, p);
    game.upSig = '';
    renderUp();
  }
  function doSell() {
    const t = game && game.selected; if (!t) return;
    if (game.api.sell(t)) selectTower(null);
  }
  $('upSell').addEventListener('click', doSell);
  $('upAim').addEventListener('click', () => { const t = game && game.selected; if (t) { AU.play('click'); startAim(t); } });
  $('upAbility').addEventListener('click', () => { const t = game && game.selected; if (t && game.api.useAbility(t)) { game.upSig = ''; renderUp(); } });

  /* ================================================================ HUD & Wellensteuerung */
  let hudTimer = 0;
  function updateHud() {
    if (!game) return;
    const sim = game.api.sim;
    $('hudLives').textContent = fmt(sim.lives);
    $('hudMoney').textContent = fmt(sim.money);
    $('hudWave').textContent = sim.mode === 'endless' ? `${sim.wave}` : `${sim.wave}/${sim.maxWave}`;
    $('hud').classList.toggle('low', sim.lives <= sim.maxLives * 0.25);
    if (sim.wave > 0) $('readyCard').classList.add('hidden');
    updateShop();
    const can = game.api.canStartWave();
    const running = sim.waves.length > 0 || sim.enemies.some(e => e.alive);
    const btn = $('btnWave');
    btn.disabled = !can || game.ended;
    $('waveBtnLabel').textContent = !can ? 'Ende' : running ? 'Nächste' : 'Start';
    btn.title = !can ? 'Letzte Welle läuft' : running ? `Welle ${sim.wave + 1} früh starten (Leertaste)` : `Welle ${sim.wave + 1} starten (Leertaste)`;
    btn.classList.toggle('pulse', can && !running && !game.ended);
    btn.classList.toggle('early', running);
    // Fähigkeiten
    const withAb = sim.towers.filter(t => t.stats.ability);
    const sig = withAb.map(t => t.id + t.stats.ability.name).join();
    const dock = $('abilityDock');
    if (sig !== game.abilitySig) {
      game.abilitySig = sig; dock.innerHTML = '';
      for (const t of withAb) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'sd-ab'; b.dataset.id = t.id;
        b.title = `${t.stats.ability.name} (${TW.TOWERS[t.type].name})`;
        b.innerHTML = `<img alt="" src="${A.portrait(t.type, t.paths, 80)}"><i class="cd"></i><span>${esc(t.stats.ability.name)}</span>`;
        b.addEventListener('click', () => { if (game.api.useAbility(t)) AU.play('ability'); else AU.play('error'); });
        dock.appendChild(b);
      }
    }
    for (const b of dock.children) {
      const t = sim.towers.find(x => x.id === +b.dataset.id); if (!t) continue;
      const f = t.abilityCd > 0 ? t.abilityCd / t.stats.ability.cd : 0;
      b.style.setProperty('--cd', (f * 360) + 'deg');
      b.classList.toggle('ready', f <= 0);
      b.disabled = f > 0;
    }
    // Zeppelin-Leiste
    let boss = null;
    for (const e of sim.enemies) if (e.alive && e.boss && (!boss || e.maxHp > boss.maxHp)) boss = e;
    const bb = $('bossBar');
    if (boss) {
      bb.classList.remove('hidden');
      $('bossName').textContent = boss.def.name + (boss.fortEff ? ' (verstärkt)' : '') + (boss.invuln > 0 ? ' – ruft Verstärkung' : '');
      $('bossHp').style.width = Math.max(0, boss.hp / boss.maxHp * 100) + '%';
    } else bb.classList.add('hidden');
    if (game.selected) renderUp();
    if (game.fxPop) renderFxPop();
  }
  function updateNext() {
    if (!game) return;
    const sim = game.api.sim;
    const box = $('nextWave');
    if (!game.api.canStartWave()) { box.innerHTML = ''; return; }
    const groups = game.api.nextWaveGroups();
    const sig = sim.wave + ':' + groups.map(g => g.type + g.n).join();
    if (sig === game.nextSig) return;
    game.nextSig = sig;
    const agg = new Map();
    for (const g of groups) { const k = g.type + (g.camo ? 'c' : '') + (g.regen ? 'r' : '') + (g.fort ? 'f' : ''); const o = agg.get(k) || { g, n: 0 }; o.n += g.n; agg.set(k, o); }
    box.innerHTML = `<span class="sd-next-label">Nächste: Welle ${sim.wave + 1}</span>` + [...agg.values()].map(({ g, n }) => {
      const e = EN.ENEMIES[g.type];
      const mods = (g.camo ? 'c' : '') + (g.regen ? 'r' : '') + (g.fort && (e.iron || g.type === 'stein' || e.boss) ? 'f' : '');
      const isNew = !sim.introduced[g.type];
      const tags = [g.camo ? 'getarnt' : '', g.regen ? 'wächst nach' : '', mods.includes('f') ? 'verstärkt' : ''].filter(Boolean).join(', ');
      return `<span class="sd-next-chip${e.boss ? ' boss' : ''}${isNew ? ' new' : ''}" title="${esc(e.name)}${tags ? ' (' + tags + ')' : ''}: ${esc(e.desc)}"><img alt="" src="${A.enemyPortrait(g.type, 56, mods)}"><b>${e.boss ? '' : '×'}${n}</b>${isNew ? '<em>neu</em>' : ''}</span>`;
    }).join('');
  }

  $('btnWave').addEventListener('click', () => startWave());
  function startWave() {
    if (!game || game.ended) return;
    AU.unlock();
    if (game.api.startWave()) { $('readyCard').classList.add('hidden'); updateHud(); }
  }
  $('btnSpeed').addEventListener('click', () => cycleSpeed());
  function cycleSpeed() { if (!game) return; game.speed = game.speed >= 3 ? 1 : game.speed + 1; $('speedLabel').textContent = game.speed + '×'; $('btnSpeed').classList.toggle('on', game.speed > 1); AU.play('click'); }
  $('autoWave').addEventListener('change', e => {
    if (!game) return;
    const on = e.target.checked; game.api.sim.autoWave = on;
    PR.setPref('autoWave', on);
    toast(on ? 'Auto-Start an: Ab Welle 2 startet jede Welle automatisch, sobald das Feld frei ist.' : 'Auto-Start aus: Du startest jede Welle selbst.');
  });

  /* ================================================================ Einstellungen (= Pause) */
  let settingsResume = false;
  function openSettings() {
    if (!game || view !== 'game') return;
    settingsResume = !game.paused;
    game.paused = true;
    const s = PR.state.prefs;
    $('setSfxOn').checked = s.sfxOn !== false;
    $('setSfx').value = Math.round(s.sfx * 100);
    $('setSfx').disabled = s.sfxOn === false;
    for (const b of $('fxSeg').children) b.classList.toggle('on', b.dataset.fx === s.fx);
    $('setTips').checked = !!s.tips;
    const sim = game.api.sim;
    $('pauseInfo').innerHTML = `${icon('pause')} Spiel pausiert · ${esc(game.map.name)} · ${esc(sim.diff.name)} · Welle ${sim.wave}${sim.mode === 'endless' ? '' : '/' + sim.maxWave}`;
    hydrate($('settingsModal'));
    openModal('settingsModal');
  }
  function closeSettings() {
    closeModal('settingsModal');
    if (game && view === 'game' && settingsResume && $('infoModal').hidden) game.paused = false;
  }
  $('shopSettings').addEventListener('click', () => { AU.play('click'); openSettings(); });
  $('setClose').addEventListener('click', closeSettings);
  $('btnResumeGame').addEventListener('click', closeSettings);
  $('setSfxOn').addEventListener('change', e => { PR.setPref('sfxOn', e.target.checked); AU.set('on', e.target.checked); $('setSfx').disabled = !e.target.checked; if (e.target.checked) { AU.unlock(); AU.play('upgrade'); } });
  $('setSfx').addEventListener('input', e => { const v = e.target.value / 100; AU.set('sfx', v); PR.state.prefs.sfx = v; });
  $('setSfx').addEventListener('change', () => { PR.persist(); AU.play('upgrade'); });
  $('fxSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; PR.setPref('fx', b.dataset.fx); for (const x of $('fxSeg').children) x.classList.toggle('on', x === b); if (renderer) renderer.quality = b.dataset.fx; });
  $('setTips').addEventListener('change', e => PR.setPref('tips', e.target.checked));
  $('btnRestart').addEventListener('click', async () => {
    if (!(await confirmBox('Spiel neu starten? Der Fortschritt dieser Mission geht verloren.'))) return;
    closeModal('settingsModal'); PR.clearMission();
    const d = game.api.sim;
    Object.assign(setup, { mapId: d.map.id, diff: d.diff.id, mode: d.endlessFromCampaign ? 'campaign' : d.mode, chal: Object.assign({}, d.chal) });
    startGame(null);
  });
  $('btnQuit').addEventListener('click', async () => {
    const saved = game.api.sim.wave > 0 && !game.ended;
    const ok = await confirmBox(saved ? 'Spiel verlassen? Der Stand nach der letzten abgeschlossenen Welle bleibt gespeichert und kann im Startbildschirm fortgesetzt werden.' : 'Spiel verlassen?');
    if (!ok) return;
    closeModal('settingsModal');
    if (game.api.idle() && !game.ended && game.api.sim.wave > 0) PR.saveMission(missionData());
    game = null; hideUp();
    show('maps');
  });
  function confirmBox(msg) {
    if (window.SpioniroUI && window.SpioniroUI.confirm) return Promise.resolve(window.SpioniroUI.confirm(msg)).then(v => v !== false && v != null);
    return Promise.resolve(window.confirm(msg));
  }

  /* ================================================================ Ereignisse */
  const SHOT_SFX = { spear: 'spear', spearIron: 'spear', spearStorm: 'spear', spearSky: 'spear', arrow: 'arrow', arrowFire: 'arrow', arrowPhoenix: 'arrow', shuriken: 'shuriken', bomb: 'bomb', rocket: 'rocket', pellet: 'pellet', laser: 'laser', orb: 'orb', orbGold: 'orb', potion: 'potion', nail: 'nail', tesla: 'tesla', sentry: 'sentry', boomerang: 'shuriken', boomSaw: 'shuriken', boomFire: 'shuriken', boomGold: 'shuriken', boomSteel: 'shuriken', thorn: 'nail', glue: 'potion', gearBolt: 'orb', shell: 'bomb', fireball: 'orb' };
  function handleEvents() {
    const api = game.api;
    const evs = api.drainEvents();
    const newAch = [];
    for (const ev of evs) {
      renderer.consume(ev, api);
      switch (ev.k) {
        case 'shot': AU.play(SHOT_SFX[ev.kind] || 'pellet'); break;
        case 'snipe': AU.play('bullet'); break;
        case 'pulse': AU.play('pulse'); break;
        case 'flame': AU.play('flame'); break;
        case 'boom': AU.play(ev.kind === 'big' ? 'bigboom' : 'boom'); break;
        case 'chain': AU.play('tesla'); break;
        case 'pop': AU.play('pop'); break;
        case 'immune': AU.play('immune'); break;
        case 'kill': if (ev.boss) { AU.play('bosskill'); banner(`${icon('trophy')} <b>${esc(EN.ENEMIES[ev.type].name)} zerstört!</b>`, 'gold'); } break;
        case 'leak': AU.play('leak'); $('hud').classList.remove('hurt'); void $('hud').offsetWidth; $('hud').classList.add('hurt'); break;
        case 'place': AU.play('place'); break;
        case 'upgrade': AU.play('upgrade'); break;
        case 'sell': AU.play('sell'); break;
        case 'sack': AU.play('coin'); break;
        case 'ability': AU.play('ability'); game.upSig = ''; break;
        case 'level': { AU.play('upgrade'); const hd = TW.TOWERS[ev.t.type], up = hd.paths.a.ups[ev.lv - 2]; banner(`${icon('star')} <b>${esc(hd.name)} – Level ${ev.lv}</b>${up ? `<small>${esc(up.n)}</small>` : ''}`, 'gold'); game.upSig = ''; break; }
        case 'phase': AU.play('boss'); banner(`<b>${esc(ev.e.def.name)}</b><small>ruft Verstärkung!</small>`, 'danger'); break;
        case 'boss': AU.play('boss'); banner(`${icon('skull')} <b>${esc(ev.e.def.name)}</b><small>${esc(ev.e.def.desc)}</small>`, 'danger big'); break;
        case 'intro': showIntro(ev.type); break;
        case 'waveStart': AU.play('waveStart'); banner(`Welle <b>${ev.w}</b>${game.api.sim.mode !== 'endless' ? `<small>von ${game.api.sim.maxWave}</small>` : ''}`); updateNext(); break;
        case 'waveEnd':
          AU.play('waveEnd');
          banner(`Welle ${ev.w} geschafft <small>+${fmt(ev.bonus)}${ev.income ? ' +' + fmt(ev.income) + ' Einkommen' : ''}</small>`, 'good');
          updateNext();
          if (api.idle() && !api.sim.over) PR.saveMission(missionData());
          break;
        case 'victory': endMission(true); break;
        case 'defeat': endMission(false); break;
      }
    }
    PR.checkLive(api, newAch);
    for (const a of newAch) achievementToast(a);
  }
  function missionData() {
    const d = game.api.serialize(); if (!d) return null;
    d.chal = game.api.sim.chal;
    return d;
  }
  let introTimer = 0;
  function counterFor(type) {
    const e = EN.ENEMIES[type];
    if (e.iron) return 'Konter: Wucht, Explosionen, Feuer, Säure, Energie oder Panzerbrecher-Upgrades.';
    if (e.dark && e.white) return 'Konter: alles außer Explosionen und Frost – z. B. Speere, Pfeile, Magie, Scharfschütze.';
    if (e.dark) return 'Konter: alles außer Explosionen (oder Kanonier mit Glutladung).';
    if (e.white) return 'Konter: alles außer Frost.';
    if (e.boss) return 'Konter: hoher Einzelschaden, „Stärkstes“ als Ziel, Zeppelin-Upgrades.';
    return '';
  }
  function showIntro(key) {
    let img, name, desc, counter, eyebrow = 'Neuer Gegner';
    if (key.startsWith('mod:')) {
      const m = EN.MODS[key.slice(4)];
      eyebrow = 'Neue Eigenschaft'; name = m.name; desc = m.desc;
      counter = key === 'mod:c' ? 'Konter: Türme mit Tarnsicht (Schattenaffe, Adlerauge, Radar …).' : key === 'mod:r' ? 'Konter: Schnell zerstören oder Nachwachsen bannen (Seelenbann, Störsender).' : 'Konter: Extra-Schaden gegen Stein/Verstärkt.';
      img = A.enemyPortrait('rot', 96, key.slice(4));
    } else {
      const e = EN.ENEMIES[key];
      if (!e || e.boss) return;
      name = e.name; desc = e.desc; counter = counterFor(key); img = A.enemyPortrait(key, 96);
    }
    AU.play('intro');
    $('introImg').src = img; $('introEyebrow').textContent = eyebrow;
    $('introName').textContent = name; $('introDesc').textContent = desc; $('introCounter').textContent = counter;
    $('introCard').classList.remove('hidden');
    clearTimeout(introTimer); introTimer = setTimeout(() => $('introCard').classList.add('hidden'), 8000);
  }
  $('introClose').addEventListener('click', () => $('introCard').classList.add('hidden'));
  function achievementToast(a) {
    if (window.SpioniroUI && window.SpioniroUI.toast) window.SpioniroUI.toast('Erfolg: ' + a.name);
    else toast('Erfolg freigeschaltet: ' + a.name);
  }

  /* ================================================================ Missionsende */
  function endMission(victory) {
    if (!game || game.ended) return;
    game.ended = true;
    const api = game.api, sim = api.sim;
    const ach = PR.recordMission(api, { victory, playSec: game.playSec, base: game.recordedBase || null });
    game.recordedBase = Object.assign({}, sim.stats, { wave: sim.wave });
    game.playSec = 0;
    PR.clearMission();
    AU.play(victory ? 'victory' : 'defeat');
    if (victory && window.SpioniroUI && window.SpioniroUI.confetti) window.SpioniroUI.confetti(90);
    const best = sim.towers.slice().sort((a, b) => b.dmg - a.dmg)[0];
    $('endEmblem').innerHTML = victory ? icon('trophy') : icon('skull');
    $('endEmblem').className = 'sd-end-emblem ' + (victory ? 'win' : 'lose');
    $('endEyebrow').textContent = `${game.map.name} · ${sim.diff.name}${sim.mode === 'endless' ? ' · Endlos' : ''}`;
    $('endTitle').textContent = victory ? 'Die Festung hält!' : sim.mode === 'endless' ? 'Endlosmodus beendet' : 'Die Festung ist gefallen';
    $('endText').textContent = victory ? 'Die Rußflotte zieht sich zurück. Die Wolkenwacht feiert.' : sim.mode === 'endless' ? `Du hast ${sim.wave - 1} Wellen überstanden.` : 'Probiere andere Kombinationen – Tarnsicht, Panzerbrecher und Flächenschaden sind die Schlüssel.';
    $('endStats').innerHTML = [
      ['Welle', sim.wave], ['Schichten', fmt(sim.stats.kills)], ['Leben', `${sim.lives}/${sim.maxLives}`], ['Verdient', fmt(sim.stats.earned)],
      ['Bester Turm', best ? TW.TOWERS[best.type].name : '–'], ['Zeppeline', fmt(sim.stats.bossKills)]
    ].map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
    $('endAch').innerHTML = ach.length ? '<b>Neue Erfolge</b>' + ach.map(a => `<span>${icon(a.icon)} ${esc(a.name)}</span>`).join('') : '';
    $('btnEndless').classList.toggle('hidden', !(victory && sim.mode === 'campaign'));
    openModal('endModal');
    hydrate($('endModal'));
    endPlace();
  }
  $('btnEndless').addEventListener('click', () => {
    if (!game) return;
    closeModal('endModal');
    game.api.continueEndless(); game.ended = false;
    updateHud(); updateNext();
    banner('Endlosmodus: Wie weit kommst du?', 'big');
  });
  $('btnAgain').addEventListener('click', () => { closeModal('endModal'); const d = game && game.api.sim; if (d) Object.assign(setup, { mapId: d.map.id, diff: d.diff.id, mode: d.endlessFromCampaign ? 'campaign' : d.mode, chal: Object.assign({}, d.chal) }); startGame(null); });
  $('btnToMaps').addEventListener('click', () => { closeModal('endModal'); game = null; show('maps'); });

  /* ================================================================ Modals */
  function openModal(id) { const m = $(id); m.hidden = false; requestAnimationFrame(() => m.classList.add('show')); const f = m.querySelector('button.sd-primary, .sd-x'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 30); }
  function closeModal(id) { const m = $(id); m.classList.remove('show'); m.hidden = true; }
  $('settingsModal').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeSettings(); } });
  $('infoModal').addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closeInfo(); } });

  /* ================================================================ Tastatur */
  document.addEventListener('keydown', e => {
    if (view !== 'game' || !game || e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!$('settingsModal').hidden || !$('endModal').hidden || !$('infoModal').hidden) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { if (game.aiming) stopAim(); else if (game.placing) endPlace(); else if (game.selected) selectTower(null); else openSettings(); e.preventDefault(); return; }
    if (k === ' ') { startWave(); e.preventDefault(); }
    else if (k === 'f') cycleSpeed();
    else if (k === 'p') openSettings();
    else if ((k === 'q' || k === 'w' || k === 'e') && game.selected) doUpgrade({ q: 'a', w: 'b', e: 'c' }[k]);
    else if (k === 't' && game.selected) { const t = game.selected, i = TW.TARGETING.findIndex(m => m.id === t.target); game.api.setTargeting(t, TW.TARGETING[(i + 1) % 4].id); game.upSig = ''; renderUp(); toast('Ziel: ' + TW.TARGETING[(i + 1) % 4].name); }
    else if (k === 'a' && game.selected) { if (game.api.useAbility(game.selected)) { game.upSig = ''; renderUp(); } }
    else if ((k === 'delete' || k === 'backspace') && game.selected) doSell();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && game && view === 'game' && !game.ended && !game.paused && game.api.sim.wave > 0) openSettings(); });

  /* ================================================================ Schleife */
  let last = 0, acc = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, Math.max(0, (ts - last) / 1000 || 0)); last = ts;
    if (view === 'game' && game && renderer) {
      let simDt = 0;
      if (!game.paused && !game.ended) {
        acc += dt * game.speed;
        let n = 0;
        while (acc >= STEP && n < 12) { game.api.step(STEP); acc -= STEP; n++; }
        if (n >= 12) acc = 0;
        game.playSec += dt;
        simDt = dt * game.speed;
        handleEvents();
      }
      if (!game) return;
      const ui = { selected: game.selected, ghost: null, aiming: game.aiming, aimCursor: game.aimCursor };
      const P = game.placing;
      if (P && P.x > -500) {
        let range = SIM.foldStats(P.type, { a: 0, b: 0, c: 0 }).range;
        if (game.api.sim.map.pads.some(p => p.kind === 'crystal' && Math.hypot(p.x - P.x, p.y - P.y) < 22)) range *= 1.2;
        ui.ghost = { x: P.x, y: P.y, ok: P.ok, type: P.type, range, aura: !!P.aura, recv: P.recv || 0 };
      }
      renderer.frame(game.api, game.paused ? 0 : simDt, ui);
      hudTimer -= dt;
      if (hudTimer <= 0) { hudTimer = 0.12; updateHud(); if (game.selected) placeUpPanel(); }
    } else if (view === 'home' && homeR) {
      homeApi.sim.t += dt;
      homeR.frame(homeApi, dt, null);
    }
  }
  requestAnimationFrame(loop);

  /* ================================================================ Lexikon */
  const codexState = { tab: 'towers', detail: null };
  document.querySelector('#screenCodex .sd-tabs').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    codexState.detail = null;
    renderCodex(b.dataset.tab);
  });
  function renderCodex(tab) {
    codexState.tab = tab;
    const body = $('codexBody');
    for (const x of document.querySelectorAll('#screenCodex .sd-tabs button')) { const on = x.dataset.tab === tab; x.classList.toggle('on', on); x.setAttribute('aria-selected', on ? 'true' : 'false'); }
    if (tab === 'towers' && codexState.detail) {
      body.innerHTML = `<button class="c-btn sd-back-list" type="button" id="codexBack">${icon('back')} Alle Verteidiger</button><article class="sd-codex-page">${towerInfoHtml(codexState.detail, null)}</article>`;
      $('codexBack').addEventListener('click', () => { codexState.detail = null; renderCodex('towers'); });
      bindTree(body);
    } else if (tab === 'towers') {
      body.innerHTML = TW.CAT_ORDER.map(k => {
        const cat = TW.CATS[k];
        const ids = TW.ORDER.filter(id => TW.TOWERS[id].cat === k);
        return `<section class="sd-codex-cat" style="--cat:${cat.color}"><h3 class="sd-h3"><i class="sd-dot"></i>${esc(cat.name)} <small>${esc(cat.desc)}</small></h3><div class="sd-codex-grid">${ids.map(id => {
          const d = TW.TOWERS[id];
          return `<button type="button" class="sd-codex-card" data-id="${id}"><img alt="" src="${A.portrait(id, null, 140)}"><b>${esc(d.name)}</b><small>${esc(d.char)} · ${esc(d.role)}</small><span class="sd-cost">${icon('coins')} ${fmt(d.cost)}</span></button>`;
        }).join('')}</div></section>`;
      }).join('');
      body.insertAdjacentHTML('beforeend', `<section class="sd-codex-cat" style="--cat:${TW.CATS.hero.color}"><h3 class="sd-h3"><i class="sd-dot"></i>Helden <small>${esc(TW.CATS.hero.desc)}</small></h3><div class="sd-codex-grid">${TW.HERO_ORDER.map(id => { const d = TW.TOWERS[id]; return `<button type="button" class="sd-codex-card" data-id="${id}"><img alt="" src="${A.portrait(id, { a: 9, b: 0, c: 0 }, 140)}"><b>${esc(d.name)}</b><small>${esc(d.title)} · ${esc(d.role)}</small></button>`; }).join('')}</div></section>`);
      body.querySelectorAll('.sd-codex-card').forEach(b => b.addEventListener('click', () => { AU.play('click'); codexState.detail = b.dataset.id; renderCodex('towers'); $('codexScroll').scrollTop = 0; }));
    } else if (tab === 'enemies') {
      const layerRow = type => {
        const e = EN.ENEMIES[type];
        const traits = [];
        if (e.iron) traits.push('Immun: Spitz & Magie'); if (e.dark) traits.push('Immun: Explosiv'); if (e.white) traits.push('Immun: Frost'); if (e.camo) traits.push('Getarnt');
        traits.push(`Tempo ${dec(e.speed / EN.ENEMIES.rot.speed, 1)}×`);
        if (e.hp > 1) traits.push(`${fmt(e.hp)} Trefferpunkte`);
        traits.push(`${fmt(EN.rbe(type))} Schichten gesamt`);
        const kids = e.children.length ? 'Zerfällt in: ' + Object.entries(e.children.reduce((m, c) => (m[c] = (m[c] || 0) + 1, m), {})).map(([c, n]) => `${n} × ${EN.ENEMIES[c].name}`).join(', ') : (e.final ? 'Endgegner' : 'Letzte Schicht');
        return `<div class="sd-enemy${e.boss ? ' boss' : ''}"><img alt="" src="${A.enemyPortrait(type, 96)}"><div><b>${esc(e.name)}</b><small>ab Welle ${EN.INTRO[type] || '–'} · ${esc(kids)}</small>
          <div class="sd-traits">${traits.map(t => `<span>${esc(t)}</span>`).join('')}</div><p>${esc(e.desc)}</p>${counterFor(type) ? `<p class="sd-counter">${esc(counterFor(type))}</p>` : ''}</div></div>`;
      };
      body.innerHTML = `<h3 class="sd-h3">Schichtkapseln</h3><p class="sd-note">Jede Kapsel ist eine Hülle um kleinere Kapseln. Zerstörst du die äußere Schicht, kommt die nächste zum Vorschein – überschüssiger Schaden trifft sofort die innere Schicht.</p>
        <div class="sd-layer-chain">${EN.LAYERS.slice(0, 5).map(t => `<img alt="${esc(EN.ENEMIES[t].name)}" title="${esc(EN.ENEMIES[t].name)}" src="${A.enemyPortrait(t, 56)}">`).join('<i>›</i>')}</div>
        <div class="sd-enemy-grid">${EN.LAYERS.map(layerRow).join('')}</div>
        <h3 class="sd-h3">Eigenschaften</h3><div class="sd-enemy-grid">${['c', 'r', 'f'].map(k => `<div class="sd-enemy"><img alt="" src="${A.enemyPortrait(k === 'f' ? 'stein' : 'blau', 96, k)}"><div><b>${esc(EN.MODS[k].name)}</b><small>ab Welle ${EN.INTRO['mod:' + k] || '–'}</small><p>${esc(EN.MODS[k].desc)}</p></div></div>`).join('')}</div>
        <h3 class="sd-h3">Zeppeline</h3><div class="sd-enemy-grid">${EN.BOSSES.map(layerRow).join('')}</div>`;
    } else {
      body.innerHTML = `<div class="sd-rules">
        <section><h3>${icon('map')} Grundprinzip</h3><p>Die Rußflotte folgt dem sichtbaren Weg zur Festung. Jede durchgebrochene Schicht kostet ein Leben – ein Zeppelin kostet alle seine Schichten. Gebaut wird nur auf Inseln neben dem Weg. Die erste Welle startest du selbst, wenn deine Verteidigung steht.</p></section>
        <section><h3>${icon('star')} Upgrades</h3><p>Jeder Verteidiger hat drei eigene Pfade mit je fünf Stufen. Ein Pfad darf bis Stufe 5, ein zweiter bis Stufe 2, der dritte bleibt gesperrt. Verkaufen erstattet 70 % aller Ausgaben.</p></section>
        <section><h3>${icon('shield')} Schadensarten</h3><ul>${Object.values(TW.DTYPES).map(d => `<li><b>${d.name}:</b> ${esc(d.note)}</li>`).join('')}</ul></section>
        <section><h3>${icon('eye')} Tarnung</h3><p>Getarnte Gegner können nur von Türmen mit Tarnsicht anvisiert werden. Explosionen, Frost-Wellen und Fallen treffen sie trotzdem. Der Schattenaffe sieht immer; viele Upgrades geben Tarnsicht – teils auch benachbarten Türmen.</p></section>
        <section><h3>${icon('crown')} Helden</h3><p>Vor jeder Partie wählst du genau einen Helden. Er kostet einmalig Geld, kann nicht verkauft werden und steigt automatisch im Level auf (zerstörte Schichten und geschaffte Wellen geben Erfahrung). Jedes Level verbessert ihn oder schaltet Fähigkeiten frei; sein Aussehen entwickelt sich mit.</p></section>
        <section><h3>${icon('gift')} Effektsymbole</h3><p>Über einem verstärkten Turm erscheint das Bild der Einheit, die ihn verstärkt. Antippen erklärt, welche Wirkung der Effekt hat und wie stark er ist.</p></section>
        <section><h3>${icon('users')} Unterstützung</h3><p>Auren wirken auf alle Türme in Reichweite. Gleiche Auren stapeln nicht – die stärkste zählt. Unterschiedliche Auren ergänzen sich.</p></section>
        <section><h3>${icon('coins')} Wirtschaft</h3><p>Jede zerstörte Schicht bringt Geld, dazu kommt ein Bonus am Wellenende. Nach Welle 50 sinkt die Prämie je Schicht – dann zahlen sich Handelsposten und Bank aus.</p></section>
        <section><h3>${icon('skull')} Schwierigkeit</h3><ul>${PR.DIFFS.map(k => { const d = EN.DIFFICULTIES[k]; return `<li><b>${d.name}:</b> ${d.lives} Leben, ${d.cash} Startgeld, Preise ×${String(d.cost).replace('.', ',')}, ${d.waves} Wellen</li>`; }).join('')}</ul><p>Endlos: Nach Welle 80 werden Gegner schneller und Zeppeline zäher.</p></section>
      </div>`;
    }
    hydrate(body);
  }

  /* ================================================================ Erfolge */
  function renderAch() {
    const st = PR.state;
    const user = window.SpioniroAccount && window.SpioniroAccount.getUsername && window.SpioniroAccount.getUsername();
    $('syncNote').textContent = user ? `Fortschritt wird mit dem Konto „${user}“ geräteübergreifend gespeichert.` : 'Als Gast bleibt der Fortschritt auf diesem Gerät. Mit Konto wird er geräteübergreifend gespeichert.';
    $('achGrid').innerHTML = PR.ACH.map(a => {
      const at = st.ach[a.id];
      return `<div class="sd-ach ${at ? 'on' : ''}">${icon(at ? a.icon : 'lock')}<div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small>${at && at > 1 ? `<em>${new Date(at).toLocaleDateString('de-DE')}</em>` : ''}</div></div>`;
    }).join('');
    $('medalTable').innerHTML = `<div class="sd-medal-head"><span>Karte</span>${PR.DIFFS.map(k => `<span>${EN.DIFFICULTIES[k].name}</span>`).join('')}<span>Endlos</span></div>` +
      MP.MAPS.map(m => { const r = st.maps[m.id]; return `<div class="sd-medal-line"><b>${esc(m.name)}</b>${PR.DIFFS.map(k => `<span class="${r[k] ? 'on' : ''}">${r[k] ? icon('check') : '–'}</span>`).join('')}<span>${r.endless || '–'}</span></div>`; }).join('');
    const s = st.stats;
    const h = Math.floor(s.playSec / 3600), mi = Math.floor(s.playSec % 3600 / 60);
    $('statGrid').innerHTML = [['Missionen', s.games], ['Siege', s.wins], ['Niederlagen', s.losses], ['Wellen', s.waves], ['Zerstörte Schichten', s.kills], ['Zeppeline', s.bossKills],
      ['Getarnte Schichten', s.camoKills], ['Eingefroren', s.frozen], ['Türme gebaut', s.placed], ['Upgrades', s.upgrades], ['Fähigkeiten', s.abilities], ['Spielzeit', `${h} h ${mi} min`]]
      .map(([k, v]) => `<div><span>${k}</span><b>${typeof v === 'number' ? fmt(v) : esc(v)}</b></div>`).join('');
    hydrate($('screenAch'));
  }

  /* ================================================================ Start */
  PR.onChange(() => { if (view === 'maps') renderMaps(); if (view === 'ach') renderAch(); });
  AU.set('sfx', PR.state.prefs.sfx); AU.set('on', PR.state.prefs.sfxOn !== false);
  const mountSync = () => PR.mountCloud();
  if (document.readyState === 'complete') setTimeout(mountSync, 0); else window.addEventListener('load', () => setTimeout(mountSync, 0));
  document.addEventListener('pointerdown', () => AU.unlock(), { once: true });
  show('home');
  window.__skyward = { get game() { return game; }, show, startGame, setup, renderer: () => renderer, statDelta, openInfo };
})();
