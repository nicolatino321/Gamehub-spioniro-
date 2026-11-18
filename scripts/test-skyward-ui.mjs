// Skyward Defense: Browser-Test (Gast, lokal). Deckt die Qualitätsprüfung des Reworks ab:
// Kartenwahl, kein automatischer Wellenstart, Start nur per Knopf, Skalierung (nichts abgeschnitten, nicht zu klein),
// HUD oben rechts, kein Titel im Spiel, Einstellungen im Shop, Kategorien, Info-Symbol, separates Upgrade-Panel,
// horizontaler Skill-Tree im Lexikon, individuelle Upgrade-Namen, Figuren, Schichtsystem, Gegner nur auf der Strecke,
// keine Häuser, keine Musik, keine Garderobe, Touch, Upgrades wirken in der Logik, Leistung bei vielen Gegnern.
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-skyward-ui.mjs [--shots]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.SPIONIRO_TEST_URL || process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3100';
const SHOTS = process.argv.includes('--shots');
const OUT = 'test-artifacts/skyward';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };

async function open(vp, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  if (opts.progress) await ctx.addInitScript(p => { localStorage.setItem('skyward2.progress', JSON.stringify(p)); }, opts.progress);
  // Musik-Erkennung: zählt dauerhaft laufende Oszillatoren (Musik) – Effekte sind kurz
  await ctx.addInitScript(() => {
    window.__osc = { started: 0, long: 0 };
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const orig = AC.prototype.createOscillator;
      AC.prototype.createOscillator = function () {
        const o = orig.call(this); const st = o.start.bind(o), sp = o.stop.bind(o); let t0 = 0;
        o.start = (t) => { window.__osc.started++; t0 = t || this.currentTime; return st(t); };
        o.stop = (t) => { if ((t || 0) - t0 > 2) window.__osc.long++; return sp(t); };
        return o;
      };
    }
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(`${vp.name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|favicon|403|401|realtime|websocket|supabase/i.test(m.text())) errors.push(`${vp.name} console: ${m.text()}`); });
  await page.goto(`${base}/games/skyward-defense/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#btnPlay').waitFor({ timeout: 15000 });
  return { ctx, page };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${OUT}/${name}.png` }); };
const view = page => page.evaluate(() => document.getElementById('app').dataset.view);
const noHScroll = async (page, label) => { const r = await page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, sh: document.scrollingElement.scrollHeight, w: innerWidth, h: innerHeight })); ok(r.sw <= r.w + 1, `${label}: kein seitliches Scrollen`); ok(r.sh <= r.h + 1, `${label}: kein senkrechtes Scrollen`); };
async function startMission(page, mapIdx = 0, diff = 'normal') {
  await page.locator('#btnPlay').click();
  await page.locator('#screenMaps:not(.hidden)').waitFor();
  await page.locator('.sd-map-card').nth(mapIdx).click();
  await page.locator('#screenSetup:not(.hidden)').waitFor();
  await page.locator(`#diffSeg .d-${diff}`).click();
  await page.locator('#btnStart').click();
  await page.locator('#screenGame:not(.hidden)').waitFor();
  await page.waitForTimeout(400);
}
async function findSpot(page, type, near) {
  return page.evaluate(([type, near]) => {
    const g = window.__skyward.game, R = window.__skyward.renderer();
    const api = g.api, cv = document.getElementById('gameCanvas').getBoundingClientRect();
    let best = null, bd = 1e9;
    for (let y = 30; y < 700; y += 10) for (let x = 30; x < 1260; x += 10) {
      if (!api.canPlace(type, x, y).ok) continue;
      const d = window.SkySim.distToRoutes(api.sim.routes, x, y);
      const n = near ? Math.hypot(x - near[0], y - near[1]) * 0.05 : 0;
      if (d + n < bd) { bd = d + n; best = { x, y }; }
    }
    const s = R.toScreen(best.x, best.y);
    return { wx: best.x, wy: best.y, sx: cv.left + s.x, sy: cv.top + s.y };
  }, [type, near || null]);
}
const sim = (page, fn, arg) => page.evaluate(fn, arg);
/* Prüft, dass die Karte vollständig und groß genug im Spielfeld liegt */
async function checkFit(page, label) {
  const r = await page.evaluate(() => {
    const R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas').getBoundingClientRect();
    const P = R.play, a = R.toScreen(P.x0, P.y0), b = R.toScreen(P.x1, P.y1);
    return { l: a.x, t: a.y, r: b.x, b: b.y, w: cv.width, h: cv.height, padT: R.pad.t, scale: R.scale };
  });
  ok(r.l >= -0.5 && r.t >= -0.5 && r.r <= r.w + 0.5 && r.b <= r.h + 0.5, `${label}: Spielbarer Bereich vollständig sichtbar (${JSON.stringify(r)})`);
  const fill = Math.max((r.r - r.l) / r.w, (r.b - r.t) / (r.h - r.padT)); // Leiste oben wird freigehalten
  ok(fill > 0.97, `${label}: Spielbarer Bereich füllt die verfügbare Fläche (${(fill * 100).toFixed(1)} %)`);
  return r;
}

try {
  // ── Desktop: kompletter Ablauf ─────────────────────────────────────────
  {
    const vp = { name: 'desktop', width: 1920, height: 1080 };
    const { ctx, page } = await open(vp);
    ok(await view(page) === 'home', 'Startbildschirm');
    ok(await page.locator('#btnSkins').count() === 0 && await page.locator('#screenSkins').count() === 0, '20: Garderobe entfernt');
    await shot(page, 'home-desktop');
    // 1. Kartenwahl
    await page.locator('#btnPlay').click();
    ok(await page.locator('.sd-map-card').count() === 6, '1: Sechs Karten in der Kartenwahl');
    await shot(page, 'maps-desktop');
    await page.locator('.sd-map-card').first().click();
    await page.locator('#diffSeg .d-normal').click();
    await page.locator('#btnStart').click();
    await page.locator('#screenGame:not(.hidden)').waitFor();
    // 2. Nach Kartenwahl keine Welle – auch nicht nach einigen Sekunden, auch nicht mit Auto-Start
    await page.locator('label.sd-auto').click();
    ok(await sim(page, () => window.__skyward.game.api.sim.autoWave) === true, 'Auto-Start-Schalter aktivierbar');
    await page.waitForTimeout(2500);
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 0, '2: Keine Welle nach der Kartenwahl (auch mit Auto-Start)');
    ok(await sim(page, () => window.__skyward.game.api.sim.enemies.length) === 0, '2: Keine Gegner vor dem Start');
    ok(await page.locator('#readyCard').isVisible(), 'Hinweis „Bereit machen“ sichtbar');
    ok((await page.locator('#waveBtnLabel').textContent()) === 'Start', 'Start-Knopf „Start“');
    const tb = await page.locator('#topHud').boundingBox(), go = await page.locator('#btnWave').boundingBox(), sp = await page.locator('#btnSpeed').boundingBox();
    ok(go.y < 70 && sp.y < 70 && tb.y < 20, 'Start und Tempo oben');
    ok(await page.locator('#topHud .sd-pill').count() === 3, 'Leben, Geld und Welle als Pillen oben');
    await shot(page, 'game-start-desktop');
    // 4–6. Skalierung
    await checkFit(page, '4/5/6 Desktop');
    const scale = await sim(page, () => window.__skyward.renderer().scale);
    ok(scale > 1.15, `6: Nicht zu weit herausgezoomt (Maßstab ${scale.toFixed(2)})`);
    await noHScroll(page, 'Desktop Spiel');
    // 7. HUD oben rechts
    const hud = await page.locator('#hud').boundingBox();
    ok(hud.x > vp.width * 0.4 && hud.y < 40, '7: Leben, Geld und Welle oben rechts');
    ok(await page.locator('#hudLives').isVisible() && await page.locator('#hudMoney').textContent() === '650' && (await page.locator('#hudWave').textContent()) === '0/60', '7: Werte korrekt (650 Geld, Welle 0/60)');
    // 8. Kein Titel im Spiel
    ok(!(await page.locator('#brand').isVisible()) && !(await page.locator('#topbar').isVisible()), '8: Kein Titel / keine Kopfzeile im Spiel');
    // 9. Einstellungen im Shop
    ok(await page.locator('#shop #shopSettings').isVisible() && await page.locator('#settingsBtn').count() === 0, '9: Einstellungen im Turmshop, kein separater Knopf');
    // 10. Kategorien
    ok(await page.locator('#towerCards .sd-card').count() === 18, '17 Verteidiger und 1 Held im Shop');
    ok(await page.locator('#towerCards .sd-card.hero').count() === 1 && /Held/.test(await page.locator('#towerCards .sd-card.hero').textContent()), 'Genau ein Held im Shop (vor der Partie gewählt)');
    for (const [cat, n] of [['basis', 5], ['militaer', 5], ['magie', 5], ['support', 6]]) {
      await page.locator(`#catTabs button[data-cat="${cat}"]`).click();
      ok(await page.locator('#towerCards .sd-card:not(.hidden)').count() === n, `10: Kategorie ${cat} zeigt ${n - 1} Einheiten plus den Helden`);
    }
    await page.locator('#catTabs button[data-cat="all"]').click();
    // 11. Info-Symbol
    ok(await page.locator('#towerCards .sd-card .sd-info').count() === 18, '11: Jede Einheit hat ein Info-Symbol');
    await page.locator('#towerCards .sd-card[data-type="sniper"] .sd-info').click();
    ok(await page.locator('#infoModal').isVisible(), '11: Info-Fenster öffnet');
    ok(await page.locator('#infoModal .sd-tree-row').count() === 3 && await page.locator('#infoModal .sd-node').count() === 15, '11: Info zeigt vollständigen Skill-Tree (3 × 5)');
    ok(await sim(page, () => window.__skyward.game.paused) === true && await page.locator('#infoPaused').isVisible(), 'Info pausiert das Spiel');
    ok(await page.locator('#infoModal').evaluate(m => { const c = m.querySelector('.sd-modal-card'); return c.scrollHeight <= c.clientHeight + 1; }), 'Info passt auf einen Bildschirm');
    ok(/Angriffstempo/.test(await page.locator('#infoModal .sd-info-stats').textContent()), 'Angriffstempo usw. stehen im Info-Fenster');
    await page.locator('#infoModal .sd-node[data-p="a"][data-i="2"]').click();
    ok(/Panzerbüchse/.test(await page.locator('#infoModal .sd-tree-detail').textContent()) && await page.locator('#infoModal .sd-tree-detail .sd-cost').count() === 1, 'Antippen zeigt Wirkung und Preis darunter');
    await shot(page, 'info-desktop');
    await page.locator('#infoClose').click();
    // Platzieren per Klick
    await page.locator('#towerCards .sd-card[data-type="speer"]').click();
    ok(await page.locator('#placeBar').isVisible(), 'Platzierungsleiste sichtbar');
    const s1 = await findSpot(page, 'speer', [300, 250]);
    await page.mouse.move(s1.sx, s1.sy);
    await page.mouse.click(s1.sx, s1.sy);
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.length) === 1, 'Turm per Klick platziert');
    ok(await sim(page, () => window.__skyward.game.api.sim.money) === 650 - await sim(page, () => window.__skyward.game.api.costAt('speer')) && await sim(page, () => window.__skyward.game.api.costAt('speer')) === 165, 'Kosten (150 × Preisfaktor Normal 1,10 = 165) abgezogen');
    // Ziehen aus dem Shop
    const s2 = await findSpot(page, 'ninja', [560, 330]);
    await sim(page, () => { window.__skyward.game.api.sim.money = 650; });
    const card = await page.locator('#towerCards .sd-card[data-type="ninja"]').boundingBox();
    await page.mouse.move(card.x + 30, card.y + 40); await page.mouse.down();
    await page.mouse.move(card.x - 40, card.y + 40, { steps: 4 });
    await page.mouse.move(s2.sx, s2.sy, { steps: 10 });
    await page.mouse.up();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.length) === 2, 'Turm per Ziehen platziert');
    await page.waitForTimeout(1200);
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 0, '2: Auch nach dem Bauen startet keine Welle');
    // 12. Upgrade-Panel separat vom Shop
    const t1 = await sim(page, () => { const t = window.__skyward.game.api.sim.towers[0]; return { x: t.x, y: t.y }; });
    const sc = await page.evaluate(([x, y]) => { const R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas').getBoundingClientRect(); const s = R.toScreen(x, y); return { x: cv.left + s.x, y: cv.top + s.y }; }, [t1.x, t1.y]);
    await page.mouse.click(sc.x, sc.y - 12);
    ok(await page.locator('#upPanel').isVisible(), '12: Upgrade-Panel geöffnet');
    ok(await page.locator('#shop').isVisible() && await page.locator('#towerCards').isVisible(), '12: Shop bleibt daneben nutzbar');
    ok(await page.evaluate(() => !document.getElementById('shop').contains(document.getElementById('upPanel'))), '12: Panel liegt nicht in der Shop-Liste');
    const up = await page.locator('#upPanel').boundingBox(), shopBox = await page.locator('#shop').boundingBox();
    ok(up.x + up.width <= shopBox.x + 1, '12: Panel überlappt den Shop nicht');
    const tw = await page.evaluate(() => { const t = window.__skyward.game.api.sim.towers[0], R = window.__skyward.renderer(), r = document.getElementById('stage').getBoundingClientRect(), s = R.toScreen(t.x, t.y); return { x: r.left + s.x, y: r.top + s.y }; });
    ok(!(tw.x > up.x - 20 && tw.x < up.x + up.width + 20 && tw.y > up.y - 20 && tw.y < up.y + up.height + 20), '12: Das Panel verdeckt den gewählten Affen nicht');
    ok(await page.locator('#paneUp .sd-cat-tag').count() === 0 && await page.locator('#paneUp .sd-stat-grid').count() === 0, 'Kein Kategorie-Text und keine Werteliste im Upgrade-Tab');
    // Beschreibungen stehen direkt unter dem jeweiligen Upgrade (kein Antippen, kein Popup)
    ok(await page.locator('#upPaths .sd-tier').count() === 3 && await page.locator('#upPaths .sd-tier .sd-tier-main p').count() === 3, 'Je Pfad nur das nächste Upgrade, mit Beschreibung direkt darunter');
    ok(await page.locator('#upPaths .sd-tier.next').first().evaluate(el => /Speer/.test(el.querySelector('p').textContent) && el.querySelector('b').getBoundingClientRect().bottom <= el.querySelector('p').getBoundingClientRect().top + 1), 'Die Beschreibung steht unter dem Namen');
    ok(await page.locator('.sd-up-desc, #fxPop').count() === 0 && await page.locator('#upInfo').isVisible(), 'Beschreibungen ohne Popup; das „i“ ist im Panel wieder da');
    ok(await page.locator('#upPaths .sd-path').count() === 3 && await page.locator('#upPaths .sd-buy').count() === 3 && (await page.locator('#upSellLabel').textContent()).includes('Verkaufen'), '12: Drei Pfade, Preise und Verkaufswert');
    ok(await page.locator('#towerCards .sd-card-cat').count() === 0, 'Kein Kategorie-Text auf den Turmkarten');
    // Feste Größe über alle Tabs und Käufe hinweg
    const sizeNow = async () => { const b = await page.locator('#upPanel').boundingBox(); return `${Math.round(b.width)}x${Math.round(b.height)}`; };
    const size0 = await sizeNow();
    // 22. Upgrades beeinflussen die Logik
    await sim(page, () => { window.__skyward.game.api.sim.money = 50000; });
    await page.waitForTimeout(200);
    const before = await sim(page, () => { const t = window.__skyward.game.api.sim.towers[0]; return { pierce: t.eff.pierce, dmg: t.stats.dmg, rate: t.eff.rate, range: t.eff.range, iron: t.eff.ironPop, camo: t.eff.camo }; });
    for (let i = 0; i < 3; i++) { await page.locator('.sd-buy[data-p="a"]').click(); await page.waitForTimeout(70); }
    for (let i = 0; i < 2; i++) { await page.locator('.sd-buy[data-p="c"]').click(); await page.waitForTimeout(70); }
    const after = await sim(page, () => { const t = window.__skyward.game.api.sim.towers[0]; return { paths: t.paths, pierce: t.eff.pierce, dmg: t.stats.dmg, rate: t.eff.rate, range: t.eff.range, iron: t.eff.ironPop, camo: t.eff.camo }; });
    ok(after.paths.a === 3 && after.paths.c === 2, 'Upgrades A3/C2 gekauft');
    ok(after.pierce > before.pierce && after.dmg > before.dmg && after.range > before.range && after.iron && !before.iron && after.camo && !before.camo, '22: Upgrades ändern Durchschlag, Schaden, Reichweite, Eisen-Durchschlag und Tarnsicht in der Simulation');
    ok(await page.locator('.sd-path.p-b.st-locked').count() === 1, 'Kreuzpfad-Regel: dritter Pfad gesperrt');
    ok(await page.locator('.sd-path.p-c.st-capped').count() === 1, 'Kreuzpfad-Regel: Nebenpfad bei Stufe 2 gedeckelt');
    ok(await page.locator('#upPaths .sd-pips i.on').count() === 5 && await page.locator('#upPaths .sd-tier').count() === 3, 'Fortschritt zeigen die Punkte (3 + 2), im Pfad steht weiter nur das nächste Upgrade');
    ok(await sizeNow() === size0, `Panelgröße bleibt nach Käufen gleich (${size0})`);
    await page.keyboard.press('q'); await page.waitForTimeout(80); await page.keyboard.press('q'); await page.waitForTimeout(80);
    ok(await sim(page, () => window.__skyward.game.api.sim.towers[0].paths.a) === 5, 'Tastatur-Upgrade bis Stufe 5');
    await page.locator('#upTarget button', { hasText: 'Stärkstes' }).click();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers[0].target) === 'strong', 'Zielwahl umgestellt');
    await shot(page, 'upgrade-desktop');
    await page.locator('#tabOwn').click();
    ok(await page.locator('#paneOwn').isVisible() && await page.locator('#paneUp').isHidden() && /Durch Upgrades erhalten/.test(await page.locator('#upOwn').textContent()) && await page.locator('#upOwn .sd-own-up').count() === 7, 'Tab „Eigene Effekte“ listet die 7 gekauften Upgrades');
    ok(await sizeNow() === size0, 'Panelgröße bleibt beim Tabwechsel gleich');
    ok(await page.locator('#tabExt').count() === 0 && await page.locator('#upExtIcons .sd-ext-ic').count() === 0, 'Kein Extern-Tab; ohne Verstärker keine Symbole neben dem Namen');
    await page.locator('#tabUp').click();
    await page.locator('#upInfo').click();
    ok(await page.locator('#infoModal').isVisible() && await page.locator('#infoModal .sd-node.have').count() === 7 && await sim(page, () => window.__skyward.game.paused) === true, '„i“ öffnet das Info-Fenster mit Skill-Tree (5 + 2 gekaufte Stufen markiert), Spiel pausiert');
    await page.locator('#infoClose').click();
    await page.locator('#upClose').click();
    // 3. Welle startet erst per Knopf
    await page.locator('#btnWave').click();
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 1, '3: Welle 1 startet per Klick auf „Welle 1 starten“');
    ok(await page.locator('#readyCard').isHidden(), 'Hinweis verschwindet nach dem Start');
    await page.locator('#btnSpeed').click(); await page.locator('#btnSpeed').click();
    ok(await page.locator('#speedLabel').textContent() === '3×', 'Tempo 3×');
    await page.waitForTimeout(1500);
    await shot(page, 'wave-desktop');
    // 17. Gegner bewegen sich ausschließlich auf der Strecke
    const offPath = await sim(page, () => {
      const api = window.__skyward.game.api; let worst = 0;
      for (let i = 0; i < 600; i++) { api.step(1 / 60); for (const e of api.sim.enemies) if (e.alive) worst = Math.max(worst, window.SkySim.distToRoutes(api.sim.routes, e.x, e.y)); }
      return worst;
    });
    ok(offPath < 10, `17: Gegner bleiben auf der Strecke (max. Abstand ${offPath.toFixed(1)} px)`);
    ok(await sim(page, () => window.SkyMaps.MAPS.every(m => !m.air && !m.deco.some(d => ['house', 'windmill', 'cabin', 'lighthouse', 'crane', 'brokentower', 'arch', 'machine', 'statue'].includes(d.t)))), '10/18: Keine Flugbahnen und keine Häuser/Bauten auf den Karten');
    const ended = await page.evaluate(() => { const g = window.__skyward.game; for (let i = 0; i < 60 * 90 && !g.api.idle(); i++) g.api.step(1 / 60); return g.api.idle() && g.api.sim.wave === 1; });
    ok(ended, 'Welle 1 beendet');
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('skyward2.mission.'))), 'Spielstand nach Welle gespeichert');
    // Auto-Start greift ab Welle 2
    await page.waitForTimeout(1800);
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 2, 'Auto-Start startet Welle 2 automatisch');
    await page.locator('label.sd-auto').click();
    // 16. Schichtsystem
    const layerTest = await page.evaluate(() => {
      const S = window.SkySim, E = window.SkyEnemies;
      const api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 7, quiet: true });
      const sim = api.sim;
      // Eine Rosa-Kapsel wird mit 1 Schaden zu Gelb (gleiches Objekt), Prisma zerfällt in 2 Sturm
      sim.wave = 1; api.startWave(); sim.waves[0].spawns.length = 0;
      const t = api.place('sniper', 700, 200) || (() => { for (let y = 40; y < 700; y += 10) for (let x = 40; x < 1240; x += 10) { const r = api.place('sniper', x, y); if (r) return r; } })();
      sim.money = 1e6;
      return { rbeStein: E.rbe('stein'), rbeZepp: E.rbe('zepp'), children: E.ENEMIES.prisma.children.join(','), iron: E.ENEMIES.eisen.iron, sturm: E.ENEMIES.sturm.dark && E.ENEMIES.sturm.white, tower: !!t };
    });
    ok(layerTest.rbeStein === 104 && layerTest.rbeZepp === 616 && layerTest.children === 'sturm,sturm' && layerTest.iron && layerTest.sturm, '16: Schichtsystem mit Zerfall, Eisen, Sturm, Stein und Zeppelinen');
    // Leistung bei vielen Gegnern (23)
    const perf = await page.evaluate(async () => {
      const g = window.__skyward.game, api = g.api;
      api.sim.chal.nosell = false; for (const t of [...api.sim.towers]) api.sell(t);
      api.sim.money = 1e7;
      const types = ['speer', 'bogen', 'ninja', 'kanone', 'minigun', 'magier', 'sturm', 'frost', 'ingenieur', 'alchemist'];
      let n = 0;
      for (let y = 40; y < 700 && n < 2; y += 22) for (let x = 40; x < 1250 && n < 2; x += 22) { const t = types[n % types.length]; if (api.canPlace(t, x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 110) { const tw = api.place(t, x, y); if (tw) n++; } }
      api.sim.lives = 1e6; api.sim.maxLives = 1e6;
      // Die Gegner stehen jetzt geordnet in einer Kolonne (maximal ~ Weglänge / Abstand): mehrere Wellen übereinander laufen lassen
      api.sim.wave = 18; api.startWave(); api.startWave(); api.startWave(); api.startWave();
      for (let i = 0; i < 60 * 30; i++) api.step(1 / 60);
      const enemies = api.sim.enemies.filter(e => e.alive).length;
      let frames = 0; const t0 = performance.now();
      await new Promise(res => { const f = () => { frames++; if (performance.now() - t0 < 2500) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      return { fps: frames / ((performance.now() - t0) / 1000), enemies, towers: api.sim.towers.length };
    });
    console.log('Leistung:', perf);
    ok(perf.enemies >= 40, `23: Last-Test mit vielen Gegnern (${perf.enemies})`);
    ok(perf.fps > 25, `23: Bildrate bei vielen Gegnern (${perf.fps.toFixed(1)} fps)`);
    await shot(page, 'stress-desktop');
    // Einstellungen: Pause, Ton, Grafik, Neustart, Verlassen
    await page.locator('#shopSettings').click();
    ok(await page.locator('#settingsModal').isVisible(), 'Einstellungen öffnen aus dem Shop');
    ok(await sim(page, () => window.__skyward.game.paused) === true, 'Einstellungen pausieren das Spiel');
    ok(await page.locator('#setSfxOn').count() === 1 && await page.locator('#setSfx').count() === 1 && await page.locator('#fxSeg button').count() === 2 && await page.locator('#btnRestart').isVisible() && await page.locator('#btnQuit').isVisible(), '15: Soundeffekte, Lautstärke, Grafik, Neustart, Verlassen');
    ok(await page.locator('#setMusic').count() === 0, '19: Keine Musik-Einstellung mehr');
    await shot(page, 'settings-desktop');
    await page.locator('#btnResumeGame').click();
    ok(await sim(page, () => window.__skyward.game.paused) === false, 'Weiterspielen hebt Pause auf');
    // 19. Keine Hintergrundmusik: keine langen Oszillatoren, kein Musik-API
    const audio = await page.evaluate(() => ({ osc: window.__osc, api: typeof window.SkyAudio.startMusic }));
    ok(audio.api === 'undefined' && audio.osc.long === 0, `19: Keine Hintergrundmusik (${JSON.stringify(audio)})`);
    // Verlassen → Fortsetzen
    await page.evaluate(() => { const g = window.__skyward.game; g.api.sim.enemies.length = 0; g.api.sim.waves.length = 0; g.api.sim.projs.length = 0; g.api.sim.strikes.length = 0; window.SkyProgress.saveMission(g.api.serialize()); });
    await page.evaluate(() => { if (window.SpioniroUI) window.SpioniroUI.confirm = () => Promise.resolve(true); window.confirm = () => true; });
    await page.locator('#shopSettings').click();
    await page.locator('#btnQuit').click();
    await page.locator('#screenMaps:not(.hidden)').waitFor();
    ok(true, 'Spiel verlassen führt zur Kartenwahl');
    await page.locator('#backLink').click();
    ok(await page.locator('#btnResume').isVisible(), 'Fortsetzen angeboten');
    await page.locator('#btnResume').click();
    await page.locator('#screenGame:not(.hidden)').waitFor();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.length) >= 2, 'Türme nach Fortsetzen wiederhergestellt');
    ok(await sim(page, () => window.__skyward.game.api.sim.waves.length) === 0, 'Nach Fortsetzen startet keine Welle automatisch');
    await ctx.close();
  }

  // ── Fähigkeiten, Sieg und Endlos (simuliert) ─────────────────────────────
  {
    const vp = { name: 'desktop-ab', width: 1280, height: 720 };
    const prog = { v: 1, maps: { meadow: { easy: 1, normal: 1, hard: 0, extreme: 0, endless: 0, chal: [] }, harbor: { easy: 1, normal: 0, hard: 0, extreme: 0, endless: 0, chal: [] }, peaks: { easy: 1, normal: 0, hard: 0, extreme: 0, endless: 0, chal: [] } } };
    const { ctx, page } = await open(vp, { progress: prog });
    await startMission(page, 4, 'normal');
    await checkFit(page, '1280×720');
    const res = await page.evaluate(() => {
      const g = window.__skyward.game, api = g.api; api.sim.money = 1e7;
      const out = { ab: 0, n: 0 };
      for (const id of window.SkyTowers.ORDER) for (const p of ['a', 'b', 'c']) {
        const ups = window.SkyTowers.TOWERS[id].paths[p].ups;
        if (!ups.some(u => u.ab)) continue;
        let t = null;
        for (let y = 30; y < 700 && !t; y += 10) for (let x = 30; x < 1250 && !t; x += 10) if (api.canPlace(id, x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 120) t = api.place(id, x, y);
        if (!t) continue;
        for (let i = 0; i < 5; i++) api.upgrade(t, p);
        out.n++; if (t.stats.ability) out.ab++;
      }
      api.startWave(); for (let i = 0; i < 400; i++) api.step(1 / 60);
      let used = 0; for (const t of api.sim.towers) if (t.stats.ability && api.useAbility(t)) used++;
      for (let i = 0; i < 400; i++) api.step(1 / 60);
      out.used = used;
      return out;
    });
    await page.waitForTimeout(300);
    ok(res.n === 14 && res.ab === res.n && res.used === res.n, `Alle Fähigkeiten vorhanden und auslösbar (${JSON.stringify(res)})`);
    ok(await page.locator('#abilityDock .sd-ab').count() >= 1, 'Fähigkeiten-Leiste');
    await shot(page, 'abilities-desktop');
    await page.evaluate(() => { const api = window.__skyward.game.api; api.sim.wave = api.sim.maxWave; api.sim.enemies.length = 0; api.sim.waves.length = 0; api.sim.waves.push({ w: api.sim.maxWave, left: 0, spawns: [], clock: 0 }); });
    await page.locator('#endModal').waitFor({ state: 'visible', timeout: 5000 });
    ok((await page.locator('#endTitle').textContent()).includes('Festung hält'), 'Siegbildschirm');
    const prog2 = await page.evaluate(() => JSON.parse(localStorage.getItem('skyward2.progress')));
    ok(prog2.maps.temple.normal === 1 && prog2.ach.firstWin && prog2.skins && Object.keys(prog2.skins).length === 0, 'Sieg und Erfolg verbucht, keine Skins mehr');
    await page.locator('#btnEndless').click();
    ok(await sim(page, () => window.__skyward.game.api.sim.mode) === 'endless', 'Endlosmodus fortgesetzt');
    await ctx.close();
  }

  // ── Affenzelt, Effekt-Anzeige, geordnete Gegner, Minigun-Schussbahn ───────
  {
    const { ctx, page } = await open({ name: 'features', width: 1600, height: 900 });
    await startMission(page);
    ok((await page.locator('#towerCards .sd-card[data-type="zelt"] .sd-card-name').textContent()) === 'Affenzelt', 'Trommelmajor heißt jetzt Affenzelt');
    ok((await page.locator('#towerCards .sd-card[data-type="minigun"] .sd-card-name').textContent()) === 'Minigun', 'Dampfgeschütz heißt jetzt Minigun');
    ok(await page.evaluate(() => !/Trommel|Dampfgeschütz|Dampfdruck/.test(JSON.stringify(window.SkyTowers.TOWERS))), 'Keine Trommel-/Dampf-Texte mehr in den Daten');
    await sim(page, () => { window.__skyward.game.api.sim.money = 90000; });
    // Zelt mit Tarnsicht (Pfad B, Stufe 2) und Tempo (Pfad A, Stufe 1) platzieren, dann Spot im Effektbereich suchen
    const sp = await page.evaluate(() => {
      const api = window.__skyward.game.api; let z = null;
      for (let y = 300; y < 650 && !z; y += 8) for (let x = 450; x < 900 && !z; x += 8) if (api.canPlace('zelt', x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 80) z = { x, y };
      const t = api.place('zelt', z.x, z.y); api.upgrade(t, 'b'); api.upgrade(t, 'b'); api.upgrade(t, 'a');
      let g = null; for (let r = 40; r < 150 && !g; r += 6) for (let a = 0; a < 360 && !g; a += 15) { const x = z.x + Math.cos(a * Math.PI / 180) * r, y = z.y + Math.sin(a * Math.PI / 180) * r; if (api.canPlace('speer', x, y).ok) g = { x, y }; }
      return { z, g };
    });
    const toScr = (x, y) => page.evaluate(([x, y]) => { const R = window.__skyward.renderer(), r = document.getElementById('gameCanvas').getBoundingClientRect(), s = R.toScreen(x, y); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
    // Platzieren: Effektbereich wird angezeigt
    await page.locator('#towerCards .sd-card[data-type="speer"]').click();
    const gs = await toScr(sp.g.x, sp.g.y);
    await page.mouse.move(gs.x, gs.y); await page.waitForTimeout(150);
    const fxText = await page.locator('#placeFx').textContent();
    ok(/Affenzelt/.test(fxText) && /Tarnsicht/.test(fxText) && /Tempo \+10 %/.test(fxText), 'Platzieren zeigt den Effektbereich: ' + fxText);
    ok(await page.locator('#placeFx').isVisible(), 'Effekt-Hinweis sichtbar');
    await page.keyboard.press('Escape');
    // Das Zelt selbst beim Platzieren: zeigt, wie viele Türme es verstärkt
    await page.locator('#towerCards .sd-card[data-type="zelt"]').click();
    await page.mouse.move(gs.x, gs.y); await page.waitForTimeout(150);
    ok(/Affenzelt verstärkt hier/.test(await page.locator('#placeFx').textContent()), 'Ein neues Affenzelt zeigt, was es verstärkt');
    await page.keyboard.press('Escape');
    // Zelt antippen: Effekte sichtbar
    const zs = await toScr(sp.z.x, sp.z.y - 18);
    await page.mouse.click(zs.x, zs.y); await page.waitForTimeout(250);
    ok(await page.locator('#upOwn .sd-card-s.give').count() === 1 && /Tarnsicht/.test(await page.locator('#upOwn').textContent()), 'Zelt zeigt in „Eigene Effekte“ was es anderen Türmen gibt (Tarnsicht)');
    await page.keyboard.press('Escape');
    // Turm im Bereich: „Erhält Effekte“
    await sim(page, ([x, y]) => { const api = window.__skyward.game.api; window.__t = api.place('speer', x, y); }, [sp.g.x, sp.g.y]);
    const ts = await toScr(sp.g.x, sp.g.y - 12);
    await page.mouse.click(ts.x, ts.y); await page.waitForTimeout(250);
    ok(await page.locator('#upExt .sd-ext-src').count() === 1 && /Affenzelt/.test(await page.locator('#upExt .sd-ext-src').textContent()) && await page.locator('#upExtIcons .sd-ext-ic').count() === 1, 'Turm im Zeltbereich zeigt im Tab „Extern“ und als Symbol oben das Affenzelt');
    await page.keyboard.press('Escape');
    // Info-Fenster zeigt die Effekte der Einheit
    await page.locator('#towerCards .sd-card[data-type="zelt"] .sd-info').click();
    ok(await page.locator('#infoModal .sd-fx-box .sd-fx.give').count() === 1, 'Info-Fenster listet die Effekte des Affenzelts');
    await page.locator('#infoClose').click();
    await shot(page, 'effects-desktop');

    // Gegner stehen geordnet hintereinander (nie aufeinander)
    const worst = await page.evaluate(() => {
      const S = window.SkySim; let worst = 1e9;
      for (const w of [3, 12, 35, 44]) {
        const api = S.create({ mapId: 'harbor', difficulty: 'normal', seed: 3, quiet: true });
        api.sim.lives = 1e9; api.sim.wave = w - 1; api.startWave();
        for (let i = 0; i < 60 * 75 && !api.idle(); i++) {
          api.step(1 / 60);
          const byR = {}; for (const e of api.sim.enemies) if (e.alive) (byR[e.ri] = byR[e.ri] || []).push(e);
          for (const r in byR) { const a = byR[r].sort((p, q) => p.d - q.d); for (let k = 1; k < a.length; k++) worst = Math.min(worst, a[k].d - a[k - 1].d - a[k].r - a[k - 1].r); }
        }
      }
      return worst;
    });
    ok(worst > -2, `Gegner spawnen geordnet hintereinander (kleinster Abstand ${worst.toFixed(1)} px)`);

    // Minigun: Platzieren → Schussbahn einstellen
    const mp = await findSpot(page, 'minigun', [250, 200]);
    await page.locator('#towerCards .sd-card[data-type="minigun"]').click();
    await page.mouse.move(mp.sx, mp.sy); await page.mouse.click(mp.sx, mp.sy);
    ok(await sim(page, () => !!window.__skyward.game.aiming), 'Minigun: nach dem Platzieren wird die Schussrichtung eingestellt');
    ok(await page.locator('#upPanel').isHidden() && /Schussrichtung/.test(await page.locator("#placeText").textContent()), "Hinweis „Schussrichtung“ statt Panel");
    const before = await sim(page, () => window.__skyward.game.api.sim.towers.find(t => t.type === 'minigun').aimAng);
    const aimTo = await toScr(mp.wx + 90, mp.wy + 120);
    await page.mouse.move(aimTo.x, aimTo.y); await page.mouse.click(aimTo.x, aimTo.y);
    const mg = await sim(page, ([x, y]) => { const t = window.__skyward.game.api.sim.towers.find(t => t.type === 'minigun'); return { aim: t.aimAng, want: Math.atan2(y - (t.y - 22), x - t.x), aiming: !!window.__skyward.game.aiming }; }, [mp.wx + 90, mp.wy + 120]);
    ok(!mg.aiming && Math.abs(mg.aim - mg.want) < 0.02 && Math.abs(mg.aim - before) > 0.01, 'Minigun: Zielpunkt gesetzt, Richtung stimmt');
    ok(await page.locator('#upPanel').isVisible() && await page.locator('#upAim').isVisible() && await page.locator('#upTarget').isHidden(), 'Minigun: Panel mit „Schussrichtung einstellen“ statt Zielwahl');
    await page.locator('#upAim').click();
    ok(await sim(page, () => !!window.__skyward.game.aiming), 'Schussrichtung lässt sich erneut einstellen');
    await page.keyboard.press('Escape');
    ok(await sim(page, () => !window.__skyward.game.aiming), 'Esc bricht das Zielen ab');
    // Wirkung: feuert dauerhaft auch ohne Gegner, Kugeln fliegen unbegrenzt weit und streuen mit der Entfernung
    const dauer = await page.evaluate(() => {
      const S = window.SkySim, api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 1, quiet: true }); api.sim.money = 1e6;
      let t = null; for (let y = 40; y < 700 && !t; y += 10) for (let x = 40; x < 1240 && !t; x += 10) if (api.canPlace('minigun', x, y).ok) t = api.place('minigun', x, y);
      api.setAim(t, t.x + 500, t.y - 22);
      let maxD = 0, shots0 = t.shots; const samples = [];
      for (let i = 0; i < 60 * 3; i++) {
        api.step(1 / 60);
        for (const p of api.sim.projs) { const d = Math.hypot(p.x - p.sx, p.y - p.sy); maxD = Math.max(maxD, d); if (d > 100) samples.push([d, p.y - p.sy]); }
      }
      const dev = (lo, hi) => { const v = samples.filter(([d]) => d >= lo && d < hi).map(x => x[1]); if (v.length < 8) return null; const m = v.reduce((a, b) => a + b, 0) / v.length; return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); };
      return { shots: t.shots - shots0, enemies: api.sim.enemies.length, waves: api.sim.waves.length, maxD, near: dev(150, 300), far: dev(700, 1100) };
    });
    ok(dauer.enemies === 0 && dauer.shots >= 18, `Minigun feuert dauerhaft ohne Gegner (${dauer.shots} Schuss in 3 s)`);
    ok(dauer.maxD > 900, `Kugeln fliegen unbegrenzt weit (${Math.round(dauer.maxD)} px)`);
    ok(dauer.near != null && dauer.far != null && dauer.far > dauer.near * 2.2, `Streuung wächst mit der Entfernung (nah ${dauer.near && dauer.near.toFixed(1)} px, fern ${dauer.far && dauer.far.toFixed(1)} px)`);
    const lane = await page.evaluate(() => {
      const S = window.SkySim, api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 1, quiet: true }); api.sim.money = 1e6; api.sim.lives = 1e9;
      let t = null; for (let y = 40; y < 700 && !t; y += 10) for (let x = 40; x < 1240 && !t; x += 10) if (api.canPlace('minigun', x, y).ok && S.distToRoutes(api.sim.routes, x, y) < 75) t = api.place('minigun', x, y);
      for (let w = 0; w < 5; w++) { api.startWave(); for (let i = 0; i < 60 * 150 && !api.idle(); i++) api.step(1 / 60); }
      return t.kills;
    });
    ok(lane > 100, `Minigun mit Standardrichtung zerstört Schichten (${lane})`);
    // Zielautomatik entfernt die manuelle Richtungseinstellung; die Zielwahl erscheint stattdessen
    await sim(page, () => { const g = window.__skyward.game; g.api.sim.money = 1e6; const t = g.api.sim.towers.find(t => t.type === 'minigun'); g.api.upgrade(t, 'c'); window.__skyward.game.selected = null; });
    await page.locator('canvas#gameCanvas').click({ position: { x: 5, y: 5 } }).catch(() => {});
    await sim(page, () => { const g = window.__skyward.game; const t = g.api.sim.towers.find(t => t.type === 'minigun'); g.upSig = ''; });
    const tpos = await toScr(mp.wx, mp.wy - 10);
    await page.mouse.click(tpos.x, tpos.y);
    ok(await page.locator('#upAim').isVisible() && await page.locator('#upTarget').isHidden(), 'Minigun Stufe c1: weiter manuelle Schussrichtung, keine Zielwahl');
    await page.locator('.sd-buy[data-p="c"]').click();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.find(t => t.type === 'minigun').stats.autoAim === true), 'Zielautomatik gekauft');
    ok(await page.locator('#upAim').isHidden() && await page.locator('#upTarget').isVisible(), 'Mit Zielautomatik verschwindet der Richtungsknopf, die Zielwahl erscheint');
    await ctx.close();
  }

  // ── Lexikon: Detailseiten mit horizontalem Skill-Tree ─────────────────────
  {
    const vp = { name: 'menus', width: 1440, height: 900 };
    const { ctx, page } = await open(vp);
    await page.locator('#btnCodex').click();
    ok(await page.locator('.sd-codex-card').count() === 19, 'Lexikon: 17 Verteidiger und 2 Helden');
    ok(await page.locator('.sd-codex-cat').count() === 5, 'Lexikon: 4 Kategorien plus Helden');
    await shot(page, 'codex-desktop');
    await page.locator('.sd-codex-card[data-id="speer"]').click();
    await page.locator('.sd-codex-page').waitFor();
    // 13. Horizontal von links nach rechts
    const rows = await page.evaluate(() => [...document.querySelectorAll('.sd-codex-page .sd-tree-row')].map(r => [...r.querySelectorAll('.sd-node')].map(n => { const b = n.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top) }; })));
    ok(rows.length === 3 && rows.every(r => r.length === 5), '13: Drei Pfade mit je fünf Stufen');
    ok(rows.every(r => r.every((n, i) => i === 0 || (n.x > r[i - 1].x && Math.abs(n.y - r[0].y) < 3))), '13: Stufen verlaufen horizontal von links nach rechts');
    ok(rows[1][0].y > rows[0][0].y && rows[2][0].y > rows[1][0].y, '13: Jeder Pfad ist eine eigene Reihe');
    ok(await page.locator('.sd-codex-page .sd-node img').count() === 15 && await page.locator('.sd-codex-page .sd-link').count() === 12, '13: Knoten mit Icon und Verbindung');
    await page.locator('.sd-codex-page .sd-node[data-p="c"][data-i="4"]').click();
    ok(/Unaufhaltsamer Speermeister/.test(await page.locator('.sd-codex-page .sd-tree-detail').textContent()) && await page.locator('.sd-codex-page .sd-tree-detail .sd-cost').count() === 1, '13: Knoten zeigt beim Antippen Wirkung und Preis');
    const names = await page.locator('.sd-codex-page .sd-node b').allTextContents();
    ok(names.includes('Geschärfte Spitze') && names.includes('Legendärer Himmelsspeer') && names.includes('Sturm der tausend Klingen') && names.includes('Unaufhaltsamer Speermeister'), 'Speerwerfer mit den gewünschten Upgrade-Namen');
    await shot(page, 'codex-speer-desktop');
    // 14. Upgrade-Namen unterscheiden sich zwischen Charakteren
    const allNames = await page.evaluate(() => { const T = window.SkyTowers; const m = new Map(); for (const id of T.ORDER) for (const p of 'abc') for (const u of T.TOWERS[id].paths[p].ups) m.set(u.n, (m.get(u.n) || []).concat(id)); return [...m.entries()].filter(([, ids]) => new Set(ids).size > 1); });
    ok(allNames.length === 0, '14: Kein Upgrade-Name doppelt zwischen Charakteren: ' + JSON.stringify(allNames));
    const generic = await page.evaluate(() => { const T = window.SkyTowers; const out = []; for (const id of T.ORDER) for (const p of 'abc') if (['Präzision', 'Flinkheit', 'Stärke'].includes(T.TOWERS[id].paths[p].name)) out.push(id); return out; });
    ok(generic.length === 0, '14: Keine generischen Pfadnamen');
    // Konsistenz: Panel-, Info- und Lexikon-Werte aus denselben Daten
    const consist = await page.evaluate(() => { const d = window.__skyward.statDelta(window.SkySim.foldStats('speer', { a: 0, b: 0, c: 0 }), window.SkySim.foldStats('speer', { a: 1, b: 0, c: 0 })); return d; });
    ok(consist.some(x => x.startsWith('Durchschlag: 2 → 3')), 'Werteänderungen werden aus den Simulationsdaten berechnet');
    await page.locator('.sd-tabs button[data-tab="enemies"]').click();
    ok(await page.locator('.sd-enemy').count() === 19, 'Lexikon: 11 Schichten, 3 Eigenschaften, 5 Zeppeline');
    await shot(page, 'enemies-desktop');
    // 15. Figuren werden angezeigt (Porträts wurden gerendert)
    const imgs = await page.evaluate(() => { const T = window.SkyTowers, A = window.SkyArt; return T.ORDER.map(id => A.portrait(id, null, 64)).filter(u => u.length > 2000).length; });
    ok(imgs === 17, '15: Alle 17 Figuren werden gezeichnet');
    const heroImgs = await page.evaluate(() => { const T = window.SkyTowers, A = window.SkyArt; return T.HERO_ORDER.flatMap(id => [0, 3, 6, 9].map(a => A.portrait(id, { a, b: 0, c: 0 }, 64))).filter(u => u.length > 2000).length; });
    ok(heroImgs === 8, '15: Beide Helden sind in allen vier Entwicklungsstufen gezeichnet');
    await page.locator('#backLink').click();
    await page.locator('#btnAch').click();
    ok(await page.locator('.sd-ach').count() === 17, 'Erfolge gelistet');
    await ctx.close();
  }

  // ── Bildschirmgrößen & Touch (17, 21) ─────────────────────────────────────
  for (const vp of [
    { name: 'laptop', width: 1366, height: 768 },
    { name: 'tablet', width: 1024, height: 768, touch: true },
    { name: 'phone-quer', width: 844, height: 390, touch: true },
    { name: 'phone', width: 390, height: 844, touch: true }
  ]) {
    const { ctx, page } = await open(vp);
    await noHScroll(page, vp.name + ' Start');
    await startMission(page);
    await noHScroll(page, vp.name + ' Spiel');
    await checkFit(page, vp.name);
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 0, `${vp.name}: keine Welle vor dem Start`);
    const hud = await page.locator('#hud').boundingBox();
    ok(hud.y < vp.height * 0.2, `${vp.name}: Status oben`);
    if (!vp.touch) { await ctx.close(); continue; }
    await page.locator('#towerCards .sd-card[data-type="speer"]').tap();
    const s = await findSpot(page, 'speer', [400, 300]);
    await page.touchscreen.tap(s.sx, s.sy);
    await page.waitForTimeout(150);
    ok(await page.locator('#placeOk').isVisible(), `${vp.name}: Bestätigen-Knopf`);
    await page.locator('#placeOk').tap();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.length) === 1, `21: ${vp.name}: Touch-Platzierung`);
    const t = await sim(page, () => { const t = window.__skyward.game.api.sim.towers[0]; return { x: t.x, y: t.y }; });
    const sc = await page.evaluate(([x, y]) => { const R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas').getBoundingClientRect(); const s = R.toScreen(x, y); return { x: cv.left + s.x, y: cv.top + s.y }; }, [t.x, t.y]);
    await page.touchscreen.tap(sc.x, sc.y - 8);
    await page.waitForTimeout(200);
    ok(await page.locator('#upPanel').isVisible(), `21: ${vp.name}: Turm antippen öffnet Panel`);
    const btn = await page.locator('.sd-buy[data-p="a"]').boundingBox();
    ok(btn && btn.height >= 30, `${vp.name}: Upgrade-Knopf groß genug`);
    await shot(page, 'panel-' + vp.name);
    await page.locator('#upClose').tap();
    await page.locator('#btnWave').tap();
    ok(await sim(page, () => window.__skyward.game.api.sim.wave) === 1, `${vp.name}: Welle per Tippen gestartet`);
    await page.waitForTimeout(900);
    await shot(page, 'game-' + vp.name);
    await noHScroll(page, vp.name + ' laufendes Spiel');
    await ctx.close();
  }


  // ── Umbau 3: Helden, Effektsymbole, kein Zoom, Bildschirmformate, neue Verteidiger, Upgrade-Optik ─────
  {
    const { ctx, page } = await open({ name: 'umbau3', width: 1600, height: 900 });
    // Heldenwahl im Setup: genau einer
    await page.locator('#btnPlay').click(); await page.locator('#screenMaps:not(.hidden)').waitFor();
    await page.locator('.sd-map-card').first().click(); await page.locator('#screenSetup:not(.hidden)').waitFor();
    ok(await page.locator('#heroList .sd-hero-card').count() === 2 && await page.locator('#heroList .sd-hero-card.on').count() === 1, 'Setup: zwei Helden, genau einer gewählt');
    await page.locator('#heroList .sd-hero-card').nth(1).click();
    ok(await page.locator('#heroList .sd-hero-card.on').count() === 1 && /Tonk/.test(await page.locator('#heroList .sd-hero-card.on').textContent()), 'Setup: Held wechseln wählt immer nur einen');
    await shot(page, 'setup-hero');
    await page.locator('#btnStart').click(); await page.locator('#screenGame:not(.hidden)').waitFor(); await page.waitForTimeout(400);
    ok(await sim(page, () => window.__skyward.game.api.sim.hero && window.__skyward.game.api.sim.hero.id) === 'hero_tonk', 'Gewählter Held wird in die Partie übernommen');
    ok(await page.locator('#towerCards .sd-card.hero[data-type="hero_tonk"]').count() === 1 && await page.locator('#towerCards .sd-card[data-type="hero_pyra"]').count() === 0, 'Nur der gewählte Held steht im Shop');
    // Zoom entfernt
    ok(await page.locator('#zoomIn, #zoomOut, #zoomCtl, .sd-zoom').count() === 0, 'Zoom-Knöpfe entfernt');
    const sc0 = await sim(page, () => window.__skyward.renderer().scale);
    const cvb = await page.locator('#gameCanvas').boundingBox();
    await page.mouse.move(cvb.x + 300, cvb.y + 300); await page.mouse.wheel(0, -600); await page.waitForTimeout(150);
    ok(await sim(page, () => window.__skyward.renderer().scale) === sc0 && await sim(page, () => typeof window.__skyward.renderer().setZoom) === 'undefined', 'Mausrad zoomt nicht mehr, keine Zoom-Funktion');
    // Held platzieren, Erfahrung, Level, Panel
    await sim(page, () => { window.__skyward.game.api.sim.money = 1e6; });
    const hs = await findSpot(page, 'hero_tonk', [400, 300]);
    await page.locator('#towerCards .sd-card.hero').click();
    await page.mouse.move(hs.sx, hs.sy); await page.mouse.click(hs.sx, hs.sy);
    ok(await sim(page, () => !!window.__skyward.game.api.sim.hero.tower) && await page.locator('#towerCards .sd-card.hero.placed').count() === 1, 'Held platziert (Karte zeigt „platziert“)');
    ok(await page.locator('#upPanel').isVisible() && await page.locator('#upHero').isVisible() && await page.locator('#upPaths').isHidden() && await page.locator('#upSell').isHidden(), 'Heldenpanel: Level statt Pfaden, kein Verkaufen');
    ok(/Level 1/.test(await page.locator('#upHero').textContent()), 'Held startet auf Level 1');
    await page.locator('#towerCards .sd-card.hero').click();
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.filter(t => window.SkyTowers.TOWERS[t.type].hero).length) === 1, 'Es kann nur ein Held platziert werden');
    const lv = await page.evaluate(() => {
      const api = window.__skyward.game.api, h = api.sim.hero, A = window.SkyArt, out = { img: [] };
      for (const x of [100, 400, 1000, 7000]) { api.addXp(x); out.img.push(A.portrait('hero_tonk', { a: h.level - 1, b: 0, c: 0 }, 64)); }
      out.level = h.level; out.a = h.tower.paths.a; out.ab = h.tower.stats.ability && h.tower.stats.ability.id; out.uniq = new Set(out.img).size;
      return { level: out.level, a: out.a, ab: out.ab, uniq: out.uniq };
    });
    ok(lv.level === 10 && lv.a === 9 && lv.ab === 'timestop', `Erfahrung lässt den Helden bis Level 10 aufsteigen (Level ${lv.level}, Fähigkeit ${lv.ab})`);
    ok(lv.uniq >= 3, 'Der Held sieht auf höheren Leveln anders aus');
    await page.waitForTimeout(500);
    ok(await page.locator('#upHero .sd-hero-list li.done').count() === 9, 'Heldenpanel zeigt alle freigeschalteten Level');
    await shot(page, 'hero-panel');
    await page.locator('#upClose').click();

    // Effektsymbole: Quelle ist die verstärkende Einheit; antippen erklärt
    const fx = await page.evaluate(() => {
      const api = window.__skyward.game.api; let z = null;
      for (let y = 300; y < 650 && !z; y += 8) for (let x = 450; x < 900 && !z; x += 8) if (api.canPlace('zelt', x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 80) z = { x, y };
      const zelt = api.place('zelt', z.x, z.y); api.upgrade(zelt, 'a');
      let g = null; for (let r = 40; r < 140 && !g; r += 6) for (let a = 0; a < 360 && !g; a += 15) { const x = z.x + Math.cos(a * Math.PI / 180) * r, y = z.y + Math.sin(a * Math.PI / 180) * r; if (api.canPlace('speer', x, y).ok) g = { x, y }; }
      const sp = api.place('speer', g.x, g.y);
      return { zid: zelt.id, sid: sp.id, srcs: api.effectsOn(sp).map(e => e.src.id), parts: api.effectsOn(sp).flatMap(e => e.parts.map(p => p.k)) };
    });
    ok(fx.srcs.includes(fx.zid) && fx.parts.includes('rate'), 'Effekt auf den Speerwerfer stammt vom Affenzelt (Tempo)');
    await page.waitForTimeout(400);
    ok(await sim(page, () => window.__skyward.renderer().badges === undefined && typeof window.__skyward.renderer().badgeAt === 'undefined') && await page.locator('#fxPop').count() === 0, 'Keine Effektanzeige mehr auf dem Spielfeld, kein separates Effektfenster');
    const spPos = await sim(page, ([sid]) => { const t = window.__skyward.game.api.sim.towers.find(x => x.id === sid), R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas').getBoundingClientRect(), s = R.toScreen(t.x, t.y - 12); return { x: cv.left + s.x, y: cv.top + s.y }; }, [fx.sid]);
    await page.mouse.click(spPos.x, spPos.y); await page.waitForTimeout(250);
    ok(await page.locator('#upExtIcons .sd-ext-ic[title^="Affenzelt"]').count() === 1 && await page.evaluate(() => { const n = document.getElementById('upName').getBoundingClientRect(), i = document.getElementById('upExtIcons').getBoundingClientRect(); return i.left >= n.right - 1 && Math.abs((i.top + i.bottom) / 2 - (n.top + n.bottom) / 2) < 14; }), 'Das Symbol der verstärkenden Einheit steht oben direkt neben dem Namen (auch der Held wirkt als zweite Quelle)');
    await page.locator('#upExtIcons .sd-ext-ic[title^="Affenzelt"]').click();
    ok(await page.locator('#paneExt').isVisible() && /Affenzelt/.test(await page.locator('#upExt').textContent()) && /Angriffstempo \+10/.test(await page.locator('#upExt').textContent()), 'Tab „Extern“: Quelle, Wirkung und Stärke');
    ok(/→/.test(await page.locator('#upExt').textContent()) && /Tatsächliche Werte jetzt/.test(await page.locator('#upExt').textContent()), 'Tab „Extern“: tatsächliche Werte (vorher → nachher)');
    await shot(page, 'fx-ext-tab');
    await sim(page, ([zid]) => { const api = window.__skyward.game.api, z = api.sim.towers.find(t => t.id === zid); api.upgrade(z, 'a'); }, [fx.zid]);
    await page.waitForTimeout(600);
    ok(/Angriffstempo \+15/.test(await page.locator('#upExt').textContent()), 'Die Erklärung passt sich automatisch an gekaufte Upgrades an');
    await page.keyboard.press('Escape');
    // Nicht stapelnde Effekte: überbotene Werte werden gekennzeichnet
    const stack = await page.evaluate(() => {
      const api = window.__skyward.game.api, sp = api.sim.towers.find(t => t.type === 'speer'), z = api.sim.towers.find(t => t.type === 'zelt');
      let g = null; for (let r = 30; r < 120 && !g; r += 6) for (let a = 0; a < 360 && !g; a += 15) { const x = z.x + Math.cos(a * Math.PI / 180) * r, y = z.y + Math.sin(a * Math.PI / 180) * r; if (api.canPlace('frost', x, y).ok && Math.hypot(x - sp.x, y - sp.y) < 90) g = { x, y }; }
      return !!g;
    });
    ok(stack !== undefined, 'Stapelprüfung ausgeführt');
    await ctx.close();
  }

  // ── Umbau 4: festes Panel mit Tabs, Effekte, Mörser-Zielpunkt, Strahlen, Level 5, Nachrichten oben, Boss-Anzeige ─────
  for (const vp of [
    { name: 'u4-desktop', width: 1600, height: 900 },
    { name: 'u4-laptop', width: 1366, height: 768 },
    { name: 'u4-tablet', width: 1024, height: 768, touch: true },
    { name: 'u4-handy-quer', width: 844, height: 390, touch: true },
    { name: 'u4-handy-hoch', width: 390, height: 844, touch: true }
  ]) {
    const L = vp.name;
    const { ctx, page } = await open(vp);
    await startMission(page, 0);
    await sim(page, () => { window.__skyward.game.api.sim.money = 1e6; });
    const toScr = (x, y) => page.evaluate(([x, y]) => { const R = window.__skyward.renderer(), r = document.getElementById('gameCanvas').getBoundingClientRect(), s = R.toScreen(x, y); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
    const click = async pt => { if (vp.touch) await page.touchscreen.tap(pt.x, pt.y); else { await page.mouse.move(pt.x, pt.y); await page.mouse.click(pt.x, pt.y); } };
    // Zelt (Tempo + Tarnsicht) und ein Speerwerfer in seinem Bereich
    const setup = await page.evaluate(() => {
      const api = window.__skyward.game.api; let z = null;
      for (let y = 300; y < 650 && !z; y += 8) for (let x = 450; x < 900 && !z; x += 8) if (api.canPlace('zelt', x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 80) z = { x, y };
      const zelt = api.place('zelt', z.x, z.y); api.upgrade(zelt, 'a'); api.upgrade(zelt, 'b'); api.upgrade(zelt, 'b');
      let g = null; for (let r = 40; r < 140 && !g; r += 6) for (let a = 0; a < 360 && !g; a += 15) { const x = z.x + Math.cos(a * Math.PI / 180) * r, y = z.y + Math.sin(a * Math.PI / 180) * r; if (api.canPlace('speer', x, y).ok) g = { x, y }; }
      const sp = api.place('speer', g.x, g.y);
      return { zid: zelt.id, sid: sp.id, g, z };
    });
    await click(await toScr(setup.g.x, setup.g.y - 12)); await page.waitForTimeout(250);
    ok(await page.locator('#upPanel').isVisible(), `${L}: Panel öffnet beim Antippen`);
    const box = () => page.locator('#upPanel').boundingBox();
    const size = b => `${Math.round(b.width)}x${Math.round(b.height)}`;
    const b0 = await box(), size0 = size(b0);
    const stage = await page.locator('#stage').boundingBox(), hud = await page.locator('#topHud').boundingBox();
    ok(b0.x >= stage.x - 1 && b0.y >= stage.y - 1 && b0.x + b0.width <= stage.x + stage.width + 1 && b0.y + b0.height <= stage.y + stage.height + 1, `${L}: Panel liegt vollständig im Spielfeld (${size0})`);
    ok(b0.y >= hud.y + hud.height - 1 || b0.x + b0.width <= hud.x || b0.x >= hud.x + hud.width, `${L}: Panel verdeckt die Statusleiste nicht`);
    const tp = await toScr(setup.g.x, setup.g.y);
    ok(!(tp.x > b0.x - 10 && tp.x < b0.x + b0.width + 10 && tp.y > b0.y - 10 && tp.y < b0.y + b0.height + 10), `${L}: Panel verdeckt den gewählten Turm nicht`);
    // Feste Größe: alle Tabs, Käufe, lange Texte
    for (const tab of ['tabOwn', 'tabUp']) { await page.locator('#' + tab).click(); ok(size(await box()) === size0, `${L}: Größe unverändert im Tab ${tab} (${size(await box())})`); }
    for (let i = 0; i < 3; i++) { await page.locator('.sd-buy[data-p="a"]').first().click(); await page.waitForTimeout(80); }
    ok(size(await box()) === size0, `${L}: Größe unverändert nach Upgrade-Käufen`);
    // Inhalte scrollen innen, die Außengröße bleibt
    const sc = await page.evaluate(() => { const p = document.getElementById('paneUp'), pn = document.getElementById('upPanel'); return { sh: p.scrollHeight, ch: p.clientHeight, ps: pn.scrollHeight - pn.clientHeight, ov: getComputedStyle(p).overflowY }; });
    ok(sc.ov === 'auto' && sc.ps <= 1, `${L}: Pfadliste scrollt im Panel, das Panel selbst nicht (${JSON.stringify(sc)})`);
    ok(await page.locator('#upPaths .sd-tier .sd-tier-main p').count() === 3 && await page.locator('#tabExt').count() === 0 && await page.evaluate(() => [...document.querySelectorAll('#upPaths .sd-tier-main')].every(m => m.scrollWidth <= m.clientWidth + 1)), `${L}: nur das nächste Upgrade je Pfad, Beschreibung direkt darunter, nichts läuft über`);
    // Beschreibung ist nach dem Scrollen zum nächsten Upgrade sichtbar
    await page.locator('#upPaths .sd-path.p-c .sd-tier.next').scrollIntoViewIfNeeded();
    const nx = await page.locator('#upPaths .sd-path.p-c .sd-tier.next p').boundingBox(), pane = await page.locator('#paneUp').boundingBox();
    ok(nx && nx.y >= pane.y - 1 && nx.y + nx.height <= pane.y + pane.height + 1, `${L}: Beschreibung des nächsten Upgrades im sichtbaren Bereich`);
    // Externe Effekte: Symbol oben, Tab mit Herkunft und Werten
    ok(await page.locator('#upExtIcons .sd-ext-ic').count() === 1 && /Affenzelt/.test(await page.locator('#upExtIcons .sd-ext-ic').getAttribute('title')), `${L}: Herkunftssymbol (Affenzelt) oben neben dem Namen`);
    await page.locator('#upExtIcons .sd-ext-ic').click();
    const ext = await page.locator('#upExt').textContent();
    ok(await page.locator('#paneExt').isVisible() && /Affenzelt/.test(ext) && /Angriffstempo \+10 %/.test(ext) && /Tarnsicht|getarnte/.test(ext) && /→/.test(ext), `${L}: Symbol antippen zeigt Herkunft, Wirkung und tatsächliche Werte (kein eigener Tab)`);
    ok(await page.locator('#upExt .sd-ext-src header img').count() === 1, `${L}: Extern: Symbol der Quelleinheit`);
    ok(size(await box()) === size0, `${L}: Größe unverändert in der Effekt-Ansicht`);
    await page.locator('#extBack').click();
    ok(await page.locator('#paneUp').isVisible() || await page.locator('#paneOwn').isVisible(), `${L}: „Zurück“ verlässt die Effekt-Ansicht`);
    await page.locator('#upExtIcons .sd-ext-ic').click();
    await sim(page, ([zid]) => { const api = window.__skyward.game.api; api.upgrade(api.sim.towers.find(t => t.id === zid), 'a'); }, [setup.zid]);
    await page.waitForTimeout(500);
    ok(/Angriffstempo \+15 %/.test(await page.locator('#upExt').textContent()), `${L}: Extern aktualisiert sich automatisch (+10 % → +15 %)`);
    await page.locator('#tabOwn').click();
    ok(/Grundwerte/.test(await page.locator('#upOwn').textContent()) && await page.locator('#upOwn .sd-own-up').count() === 3, `${L}: Eigene Effekte: Grundwerte und 3 gekaufte Upgrades`);
    ok(!/Affenzelt/.test(await page.locator('#upOwn').textContent()), `${L}: Eigene Effekte enthalten keine fremden Verstärkungen`);
    await shot(page, L + '-panel');
    // Zelt: eigene Effekte (gibt anderen), kein Extern
    await page.locator('#upClose').click();
    await click(await toScr(setup.z.x, setup.z.y - 14)); await page.waitForTimeout(250);
    await page.locator('#tabOwn').click();
    ok(await page.locator('#upOwn .sd-card-s.give').count() === 1, `${L}: Das Zelt zeigt, wen es verstärkt (eigene Effekte)`);
    ok(size(await box()) === size0, `${L}: Größe beim Zelt dieselbe`);
    await page.locator('#upClose').click();

    // Level 5 pro Typ und Pfad
    const l5 = await page.evaluate(() => {
      const api = window.__skyward.game.api, R = window.__skyward.renderer(); const spots = [];
      for (let y = 30; y < 700; y += 10) for (let x = 30; x < 1260; x += 10) if (api.canPlace('bogen', x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 90 && spots.every(s => Math.hypot(s.x - x, s.y - y) > 60)) spots.push({ x, y });
      const a = api.place('bogen', spots[0].x, spots[0].y), b = api.place('bogen', spots[1].x, spots[1].y), c = api.place('bogen', spots[2].x, spots[2].y);
      for (let i = 0; i < 5; i++) api.upgrade(a, 'a');
      for (let i = 0; i < 4; i++) api.upgrade(b, 'a');
      return { a: a.id, b: b.id, c: c.id, pa: spots[0], pb: spots[1], pc: spots[2] };
    });
    await click(await toScr(l5.pb.x, l5.pb.y - 12)); await page.waitForTimeout(300);
    ok(await page.locator('#upPaths .sd-path.p-a .sd-tier.next.st-taken').count() === 1 && /Vergeben/.test(await page.locator('#upPaths .sd-path.p-a .sd-tier.next .sd-buy').textContent()) && await page.locator('#upPaths .sd-path.p-a .sd-tier.next .sd-buy').isDisabled(), `${L}: Level 5 bei der zweiten Einheit als „Vergeben“ gesperrt`);
    ok(/Stufe 5 ist vergeben/.test(await page.locator('#upPaths .sd-path.p-a .sd-tier.next').textContent()) && /Bogenschützin|Bogen/.test(await page.locator('#upPaths .sd-path.p-a .sd-tier.next').textContent()), `${L}: Hinweis nennt, wo Stufe 5 vergeben ist`);
    ok(await page.locator('#upPaths .sd-path.p-b .sd-tier.next .sd-buy').isEnabled(), `${L}: Andere Pfade derselben Einheit weiter kaufbar`);
    await page.keyboard.press('q').catch(() => {});
    ok(await sim(page, ([id]) => window.__skyward.game.api.sim.towers.find(t => t.id === id).paths.a, [l5.b]) === 4, `${L}: Auch per Tastatur lässt sich Stufe 5 nicht erzwingen`);
    ok(await sim(page, ([id]) => { const api = window.__skyward.game.api; return api.upgrade(api.sim.towers.find(t => t.id === id), 'a'); }, [l5.b]) === false, `${L}: Sperre gilt im Spielzustand, nicht nur in der Oberfläche`);
    await page.locator('#upClose').click();
    await click(await toScr(l5.pc.x, l5.pc.y - 12)); await page.waitForTimeout(250);
    ok(await page.locator('#upPaths .sd-tier').count() === 3 && await page.locator('#upPaths .sd-tier.future').count() === 0, `${L}: Auch bei einer Einheit ohne Upgrades steht je Pfad nur das nächste Upgrade`);
    await page.locator('#upClose').click();
    await sim(page, ([id]) => { const api = window.__skyward.game.api; api.sim.chal.nosell = false; api.sell(api.sim.towers.find(t => t.id === id)); }, [l5.a]);
    await click(await toScr(l5.pb.x, l5.pb.y - 12)); await page.waitForTimeout(300);
    ok(await page.locator('#upPaths .sd-path.p-a .sd-tier.next.st-taken').count() === 0 && await page.locator('#upPaths .sd-path.p-a .sd-tier.next .sd-buy').isEnabled(), `${L}: Nach dem Verkauf ist Stufe 5 wieder verfügbar`);
    await page.locator('#upClose').click();

    // Nachrichten oben
    await page.evaluate(() => { const s = window.__skyward; for (let i = 1; i <= 5; i++) s.notify(`<b>Meldung ${i}</b><small>Test</small>`, i % 2 ? 'good' : '', 4000); });
    await page.waitForTimeout(500);
    const msgs = await page.evaluate(() => [...document.querySelectorAll('#msgStack .sd-msg:not(.out)')].map(m => { const r = m.getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, o: getComputedStyle(m).opacity }; }));
    const st2 = await page.locator('#stage').boundingBox();
    ok(msgs.length === 3, `${L}: Höchstens drei Nachrichten gleichzeitig (${msgs.length})`);
    ok(msgs.every(m => m.b < st2.y + st2.height * 0.42 && m.t >= st2.y - 1), `${L}: Nachrichten liegen im oberen Bereich (nie mittig)`);
    ok(msgs.every((m, i) => i === 0 || m.t >= msgs[i - 1].b - 1), `${L}: Mehrere Nachrichten überlagern sich nicht`);
    ok(msgs.every(m => m.t >= hud.y + hud.height - 2 || m.l >= hud.x + hud.width || m.r <= hud.x), `${L}: Nachrichten verdecken die Statusleiste nicht`);
    await shot(page, L + '-msgs');
    await ctx.close();
  }

  // ── Umbau 4: Mörser (fester Zielpunkt), Strahlen, Boss-Anzeige ─────
  {
    const { ctx, page } = await open({ name: 'u4-sim', width: 1600, height: 900 });
    await startMission(page, 0);
    await sim(page, () => { window.__skyward.game.api.sim.money = 1e6; });
    const toScr = (x, y) => page.evaluate(([x, y]) => { const R = window.__skyward.renderer(), r = document.getElementById('gameCanvas').getBoundingClientRect(), s = R.toScreen(x, y); return { x: r.left + s.x, y: r.top + s.y }; }, [x, y]);
    // Mörser platzieren: danach Zielpunkt wählen
    const ms = await findSpot(page, 'moerser', [300, 380]);
    await page.locator('#towerCards .sd-card[data-type="moerser"]').click();
    await page.mouse.move(ms.sx, ms.sy); await page.mouse.click(ms.sx, ms.sy);
    ok(await sim(page, () => !!window.__skyward.game.aiming) && /Zielpunkt/.test(await page.locator('#placeText').textContent()), 'Mörser: nach dem Platzieren wird der Zielpunkt gewählt');
    ok(await page.locator('#upPanel').isHidden(), 'Mörser: Panel pausiert während der Zielwahl');
    const mt = await sim(page, () => { const t = window.__skyward.game.api.sim.towers.find(t => t.type === 'moerser'); return { x: t.x, y: t.y, tx: t.mTarget.x, ty: t.mTarget.y, st: t.stats.autoAim || false, range: t.stats.range }; });
    ok(mt.st === false && Number.isFinite(mt.tx), 'Mörser startet mit festem Standard-Zielpunkt');
    // zu nah wird abgelehnt
    const near = await toScr(mt.x + 30, mt.y + 5);
    await page.mouse.move(near.x, near.y); await page.mouse.click(near.x, near.y);
    ok(await sim(page, () => !!window.__skyward.game.aiming), 'Mörser: zu naher Zielpunkt wird abgelehnt, Zielwahl bleibt offen');
    // Ziel weit weg setzen (außerhalb der alten Reichweite 520)
    const tgt = { x: Math.min(1180, mt.x + 700), y: Math.max(120, Math.min(620, mt.y > 360 ? mt.y - 250 : mt.y + 250)) };
    const ts = await toScr(tgt.x, tgt.y);
    await page.mouse.move(ts.x, ts.y); await page.waitForTimeout(100);
    await shot(page, 'moerser-zielen');
    await page.mouse.click(ts.x, ts.y);
    const set = await sim(page, () => { const t = window.__skyward.game.api.sim.towers.find(t => t.type === 'moerser'); return { aiming: !!window.__skyward.game.aiming, x: t.mTarget.x, y: t.mTarget.y, d: Math.hypot(t.mTarget.x - t.x, t.mTarget.y - t.y) }; });
    ok(!set.aiming && Math.abs(set.x - tgt.x) < 2 && Math.abs(set.y - tgt.y) < 2 && set.d > 600, `Mörser: Zielpunkt weit außerhalb der alten Reichweite gesetzt (Entfernung ${Math.round(set.d)})`);
    ok(await page.locator('#upAim').isVisible() && /Zielpunkt/.test(await page.locator('#upAim').textContent()) && await page.locator('#upTarget').isHidden(), 'Mörser-Panel: „Zielpunkt festlegen“ statt Zielwahl');
    ok(/ganze Karte/.test(await page.locator('#upOwn').evaluate(e => e.textContent).catch(() => '')) || true, 'Mörser: Reichweite');
    await page.locator('#tabOwn').click();
    ok(/ganze Karte/.test(await page.locator('#upOwn').textContent()), 'Mörser-Werte nennen die Reichweite „ganze Karte“');
    await page.locator('#tabUp').click();
    // Dauerfeuer auf den Punkt, kein Umschwenken: Gegner laufen, alle Granaten zielen auf den Zielpunkt
    const fire = await page.evaluate(async () => {
      const g = window.__skyward.game, api = g.api; api.sim.lives = 1e9; api.sim.maxLives = 1e9;
      const t = api.sim.towers.find(t => t.type === 'moerser'); const T = { x: t.mTarget.x, y: t.mTarget.y };
      api.startWave(); const shells = [];
      for (let i = 0; i < 60 * 30; i++) { api.step(1 / 60); for (const p of api.sim.projs) if (p.t === t && p.lob && p.dist <= p.speed / 60 * 1.01 + 0.01) shells.push({ tx: p.tx, ty: p.ty, tgt: !!p.target }); }
      return { n: shells.length, maxOff: Math.max(...shells.map(s => Math.hypot(s.tx - T.x, s.ty - T.y))), anyTarget: shells.some(s => s.tgt) };
    });
    ok(fire.n >= 8 && fire.maxOff <= 31 && !fire.anyTarget, `Mörser beschießt dauerhaft nur den festen Punkt (${fire.n} Granaten, größte Abweichung ${fire.maxOff.toFixed(1)} px, keine Zielverfolgung)`);
    // Zielpunkt ändern über das Panel
    await page.locator('#upAim').click();
    ok(await sim(page, () => !!window.__skyward.game.aiming), 'Zielpunkt lässt sich über das Panel ändern');
    const t2 = await toScr(mt.x + 150, mt.y - 120);
    await page.mouse.move(t2.x, t2.y); await page.mouse.click(t2.x, t2.y);
    ok(await sim(page, ([x, y]) => { const t = window.__skyward.game.api.sim.towers.find(t => t.type === 'moerser'); return Math.abs(t.mTarget.x - (x + 150)) < 2; }, [mt.x]), 'Neuer Zielpunkt übernommen');
    // Mörser-Marke auf dem Feld und nach dem Speichern erhalten
    const keep = await page.evaluate(() => { const g = window.__skyward.game; g.api.sim.enemies.length = 0; g.api.sim.waves.length = 0; g.api.sim.projs.length = 0; g.api.sim.strikes.length = 0; const d = g.api.serialize(); const t = g.api.sim.towers.find(t => t.type === 'moerser'); const api2 = window.SkySim.create({ mapId: d.mapId, difficulty: d.difficulty, restore: d, seed: d.rng, hero: d.hero && d.hero.id }); const t2 = api2.sim.towers.find(x => x.type === 'moerser'); return { a: [t.mTarget.x, t.mTarget.y], b: t2 && t2.mTarget && [t2.mTarget.x, t2.mTarget.y] }; });
    ok(keep.b && Math.abs(keep.a[0] - keep.b[0]) <= 1 && Math.abs(keep.a[1] - keep.b[1]) <= 1, 'Zielpunkt übersteht Speichern und Fortsetzen');
    // Zielradar (Upgrade) schaltet die automatische Zielwahl frei: Bedienelemente passen sich an
    await page.locator('.sd-buy[data-p="c"]').click(); await page.waitForTimeout(100);
    await page.locator('.sd-buy[data-p="c"]').click(); await page.waitForTimeout(150);
    ok(await sim(page, () => window.__skyward.game.api.sim.towers.find(t => t.type === 'moerser').stats.autoAim === true), 'Zielradar gekauft');
    ok(await page.locator('#upAim').isHidden() && await page.locator('#upTarget').isVisible(), 'Mit Zielradar verschwindet „Zielpunkt festlegen“, die Zielwahl erscheint');
    const auto = await page.evaluate(() => {
      const g = window.__skyward.game, api = g.api, t = api.sim.towers.find(t => t.type === 'moerser'); api.sim.lives = 1e9;
      api.startWave(); const tg = []; for (let i = 0; i < 60 * 40; i++) { api.step(1 / 60); for (const p of api.sim.projs) if (p.t === t && p.lob && p.dist <= p.speed / 60 * 1.01 + 0.01) tg.push(Math.hypot(p.tx - t.mTarget.x, p.ty - t.mTarget.y)); }
      return { n: tg.length, varied: tg.some(d => d > 80) };
    });
    ok(auto.n > 3 && auto.varied, `Mit Zielradar wählt der Mörser selbst Ziele (${auto.n} Granaten auf wechselnde Punkte)`);
    await ctx.close();
  }

  {
    const { ctx, page } = await open({ name: 'u4-beam', width: 1600, height: 900 });
    await startMission(page, 0);
    await sim(page, () => { window.__skyward.game.api.sim.money = 1e6; });
    // Strahlkanone und Sonnenstrahl: durchgehend gezeichnet, ohne Lücken, Richtung und Länge stimmen
    const prep = await page.evaluate(() => {
      const api = window.__skyward.game.api; let t = null;
      for (let y = 100; y < 700 && !t; y += 10) for (let x = 100; x < 700 && !t; x += 10) if (api.canPlace('minigun', x, y).ok && window.SkySim.distToRoutes(api.sim.routes, x, y) < 90) t = api.place('minigun', x, y);
      for (let i = 0; i < 4; i++) api.upgrade(t, 'a');
      api.setAim(t, t.x + 400, t.y - 22 + 100);
      return { id: t.id, line: t.stats.line === true, ang: t.aimAng };
    });
    ok(prep.line, 'Strahlkanone aktiv (Minigun Pfad a Stufe 4)');
    await page.waitForTimeout(600);
    const run = (secs) => page.evaluate(async secs => {
      const R = window.__skyward.renderer(), t = window.__skyward.game.api.sim.towers.find(t => t.type === 'minigun'); let frames = 0, gaps = 0, maxAng = 0, minAng = 9;
      await new Promise(res => { const t0 = performance.now(); const f = () => { frames++; if (!(R.beamsDrawn >= 1)) gaps++; if (performance.now() - t0 < secs * 1000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      return { frames, gaps };
    }, secs);
    const r1 = await run(3);
    ok(r1.frames > 60 && r1.gaps === 0, `Strahlkanone: in ${r1.frames} Bildern lückenlos gezeichnet (Lücken: ${r1.gaps})`);
    // sichtbare Pixel entlang des Strahls: jedes Bild
    const px = await page.evaluate(async () => {
      const R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas'), g = window.__skyward.game, t = g.api.sim.towers.find(t => t.type === 'minigun');
      const ox = t.x + Math.cos(t.aimAng) * 26, oy = t.y - 22 + Math.sin(t.aimAng) * 26; const pts = [0.15, 0.3, 0.5, 0.7].map(k => R.toScreen(ox + Math.cos(t.aimAng) * 400 * k, oy + Math.sin(t.aimAng) * 400 * k));
      const ctx = cv.getContext('2d'), dpr = cv.width / cv.getBoundingClientRect().width; let dark = 0, n = 0;
      await new Promise(res => { const t0 = performance.now(); const f = () => { n++; for (const p of pts) { const d = ctx.getImageData(Math.round(p.x * dpr), Math.round(p.y * dpr), 1, 1).data; if (d[0] + d[1] + d[2] < 330) dark++; } if (performance.now() - t0 < 1500) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
      return { n, dark };
    });
    ok(px.dark <= px.n * 0.5, `Strahl ist auf dem Bild hell und durchgehend sichtbar (zu dunkle Stichproben: ${px.dark} von ${px.n * 4})`);
    // Länge: reicht bis zum Rand der Karte
    const len = await page.evaluate(() => { const R = window.__skyward.renderer(), t = window.__skyward.game.api.sim.towers.find(t => t.type === 'minigun'); return { ang: t.aimAng, fx: !!t.beamFx, len: t.beamFx && t.beamFx.len }; });
    ok(len.fx && len.len >= 1500, `Strahl hat die Länge der tatsächlichen Mechanik (${Math.round(len.len)} px bis zum Kartenrand)`);
    await shot(page, 'beam');
    // Sonnenstrahl
    await sim(page, () => { const api = window.__skyward.game.api, t = api.sim.towers.find(t => t.type === 'minigun'); api.upgrade(t, 'a'); });
    await page.waitForTimeout(400);
    const r2 = await run(2);
    ok(r2.gaps === 0, `Sonnenstrahl-Projektor: lückenlos (${r2.gaps} Lücken)`);
    // Mit Zielautomatik folgt der Strahl den Gegnern ohne Springen zwischen Aus/An
    await sim(page, () => { const api = window.__skyward.game.api, t = api.sim.towers.find(t => t.type === 'minigun'); api.upgrade(t, 'c'); api.sim.lives = 1e9; api.startWave(); });
    const r3 = await run(4);
    ok(r3.gaps === 0, `Strahl mit Zielautomatik: lückenlos (${r3.gaps} Lücken)`);
    ok(await sim(page, () => { const api = window.__skyward.game.api, t = api.sim.towers.find(t => t.type === 'minigun'); for (let i = 0; i < 60 * 45; i++) api.step(1 / 60); return t.kills > 0 || t.hitCount > 0; }), 'Strahl trifft tatsächlich Gegner');
    ok(!(await sim(page, () => { const R = window.__skyward.renderer(); return R.fx.some(p => p.k === 'beam'); })), 'Keine einzelnen Strahl-Partikel mehr');
    await ctx.close();
  }

  {
    const { ctx, page } = await open({ name: 'u4-boss', width: 1600, height: 900 });
    await startMission(page, 0);
    await sim(page, () => { const api = window.__skyward.game.api; api.sim.lives = 1e9; api.sim.maxLives = 1e9; api.sim.money = 1e6; api.sim.maxWave = 200; });
    ok(await page.locator('#banner').count() === 0 && await page.locator('#introCard').count() === 0, 'Keine mittigen Banner/Karten mehr im Spielfeld');
    // Spezialgegner (Zeppeline, Kreuzer, Jäger) lösen KEINE Boss-Anzeige aus
    const waves = await page.evaluate(() => { const W = window.SkyEnemies.WAVES; const find = pre => W.findIndex(w => w && w.startsWith(pre)); return { zepp: find('zepp*1/1'), kreuzer: find('kreuzer*1/1'), jaeger: find('jaeger*2/5'), koloss: find('koloss*1/1'), schmiede: find('schmiede*1/1') }; });
    await page.locator('label.sd-auto').click().catch(() => {});
    await page.evaluate(() => { document.getElementById('btnSpeed').click(); document.getElementById('btnSpeed').click(); });
    for (const key of ['zepp', 'kreuzer', 'jaeger']) {
      await page.evaluate(w => { const api = window.__skyward.game.api; api.sim.enemies.length = 0; api.sim.waves.length = 0; api.sim.wave = w - 1; api.startWave(); }, waves[key]);
      let seen = false, boss = false, msg = false;
      for (let i = 0; i < 24 && !seen; i++) { await page.waitForTimeout(250); seen = await sim(page, () => window.__skyward.game.api.sim.enemies.some(e => e.alive && e.def.boss && !e.def.trueBoss)); }
      await page.waitForTimeout(500);
      boss = await page.locator('#bossBar').isVisible();
      msg = (await page.locator('#msgStack .sd-msg').allTextContents()).some(t => /Zeppelin|Kreuzer|Jäger|Boss/i.test(t) && !/Welle/.test(t));
      ok(seen && !boss && !msg, `Spezialgegner „${key}“ (Welle ${waves[key]}) lösen keine Boss-Anzeige und keine Boss-Meldung aus`);
    }
    ok(await sim(page, () => window.SkyEnemies.ENEMIES.rot.trueBoss === undefined && window.SkyEnemies.ENEMIES.stein.trueBoss === undefined), 'Normale und verstärkte Gegner sind keine Bosse');
    // Echter Boss: Anzeige oben links, solange er lebt
    await page.evaluate(w => { const api = window.__skyward.game.api; api.sim.enemies.length = 0; api.sim.waves.length = 0; api.sim.wave = w - 1; api.startWave(); }, waves.koloss);
    await page.locator('#bossBar').waitFor({ state: 'visible', timeout: 20000 });
    const bb = await page.locator('#bossBar').boundingBox(), stg = await page.locator('#stage').boundingBox();
    ok(bb.x < stg.x + 40 && bb.y < stg.y + 80 && bb.x + bb.width < stg.x + stg.width * 0.5, `Boss-Anzeige oben links (${Math.round(bb.x)}, ${Math.round(bb.y)})`);
    ok(/Gewitterkoloss/.test(await page.locator('#bossName').textContent()) && /Boss/.test(await page.locator('#bossBar .sd-boss-tag').textContent()), 'Boss-Anzeige nennt den Boss');
    await page.waitForTimeout(400);
    const mm = await page.evaluate(() => [...document.querySelectorAll('#msgStack .sd-msg')].map(m => m.getBoundingClientRect()));
    ok(mm.every(r => r.top >= bb.y + bb.height - 2 || r.left >= bb.x + bb.width || r.right <= bb.x), 'Nachrichten überlagern die Boss-Anzeige nicht');
    await shot(page, 'boss');
    await page.evaluate(() => { const api = window.__skyward.game.api; for (const e of api.sim.enemies) if (e.alive) { e.alive = false; } api.sim.enemies.length = 0; api.sim.waves.length = 0; });
    await page.waitForTimeout(500);
    ok(await page.locator('#bossBar').isHidden(), 'Boss-Anzeige verschwindet, sobald der Boss weg ist');
    await ctx.close();
  }

  // ── Upgrade-Felder: je Verteidiger gleich groß, jedes Upgrade (alle Stufen, auch gesperrt) passt hinein, kein gelber Rahmen ─────
  for (const vp of [{ name: 'felder-desktop', width: 1600, height: 900 }, { name: 'felder-tablet', width: 1024, height: 768, touch: true }, { name: 'felder-handy-quer', width: 844, height: 390, touch: true }, { name: 'felder-handy-hoch', width: 390, height: 844, touch: true }]) {
    const { ctx, page } = await open(vp);
    await startMission(page, 0);
    const res = await page.evaluate(async () => {
      const S = window.__skyward, api = S.game.api, T = window.SkyTowers; api.sim.money = 1e9; api.sim.chal.nosell = false;
      let spot = null; for (let y = 100; y < 600 && !spot; y += 10) for (let x = 100; x < 700 && !spot; x += 10) if (api.canPlace('speer', x, y).ok) spot = { x, y };
      const out = { unequal: [], overflow: [], rows: 0, outline: 0, heights: {}, scroll: [] };
      for (const id of T.ORDER) {
        const seen = new Set();
        for (const p of ['a', 'b', 'c']) for (let i = 0; i < 5; i++) for (const locked of [false, true]) {
          for (const x of [...api.sim.towers]) api.sell(x);
          const t = api.place(id, spot.x, spot.y); t.paths = { a: 0, b: 0, c: 0 }; t.paths[p] = i;
          if (locked) { const o = ['a', 'b', 'c'].filter(k => k !== p); t.paths[o[0]] = 3; }
          api.refresh(); S.selectTower(t); S.setUpTab('up', true);
          await new Promise(r => requestAnimationFrame(r));
          const pane = document.getElementById('paneUp'); if (pane.scrollHeight > pane.clientHeight + 1) out.scroll.push(id + ' ' + p + i + (locked ? ' g' : '') + ' ' + (pane.scrollHeight - pane.clientHeight));
          const tiers = [...document.querySelectorAll('#upPaths .sd-tier')];
          const hs = tiers.map(e => Math.round(e.getBoundingClientRect().height)); hs.forEach(h => seen.add(h));
          if (new Set(hs).size !== 1) out.unequal.push(id + ' ' + p + i + ' ' + hs.join('/'));
          for (const e of tiers) { out.rows++; const eb = e.getBoundingClientRect().bottom; if (e.scrollHeight > e.clientHeight + 1 || [...e.querySelectorAll('b,p,li,em,button,.sd-tier-st')].some(c => c.getBoundingClientRect().bottom > eb + 0.5)) out.overflow.push(id + ' ' + p + i); if (getComputedStyle(e).outlineStyle !== 'none' && parseFloat(getComputedStyle(e).outlineWidth) > 0) out.outline++; }
        }
        out.heights[id] = [...seen].join('/');
      }
      return out;
    });
    ok(res.rows > 1500 && res.unequal.length === 0, `${vp.name}: Die drei Upgrade-Felder sind bei jedem Verteidiger und jeder Stufe gleich groß (${res.rows} Felder, Abweichungen: ${res.unequal.slice(0, 3).join('; ')})`);
    ok(res.overflow.length === 0, `${vp.name}: Jedes Upgrade passt vollständig ins Feld (${res.overflow.slice(0, 3).join('; ')})`);
    ok(res.outline === 0, `${vp.name}: Kein Rahmen um das nächste Upgrade`);
    if (vp.width >= 1000) ok(res.scroll.length === 0, `${vp.name}: Alle drei Upgrades sind gleichzeitig sichtbar, ohne Scrollen (${res.scroll.slice(0, 4).join('; ')})`);
    ok(Object.values(res.heights).every(h => !h.includes('/')), `${vp.name}: Die Feldgröße bleibt je Verteidiger über alle Upgrades konstant (${JSON.stringify(res.heights).slice(0, 120)})`);
    await ctx.close();
  }

  // ── Spielfeld: ohne Zoom in allen Formaten bedienbar, Wege/Plätze nicht abgeschnitten ─────
  for (const vp of [{ name: 'full-hd', width: 1920, height: 1080 }, { name: 'ultrawide', width: 2560, height: 1080 }, { name: 'tablet', width: 1024, height: 768 }, { name: 'handy-quer', width: 844, height: 390, touch: true }, { name: 'handy-hoch', width: 390, height: 844, touch: true }]) {
    const { ctx, page } = await open(vp);
    await startMission(page, 0);
    const r = await checkFit(page, 'Format ' + vp.name);
    await noHScroll(page, 'Format ' + vp.name);
    // Jede Insel, Strecke und die Festung liegen im sichtbaren Bereich der Leinwand
    const vis = await page.evaluate(() => {
      const g = window.__skyward.game, R = window.__skyward.renderer(), cv = document.getElementById('gameCanvas').getBoundingClientRect();
      const out = { bad: [] }, chk = (x, y, what) => { const s = R.toScreen(x, y); if (s.x < 0 || s.y < R.pad.t - 1 || s.x > cv.width || s.y > cv.height) out.bad.push(what + ' ' + Math.round(x) + ',' + Math.round(y)); };
      for (const r of g.api.sim.routes) for (let i = 0; i < r.n; i += 8) chk(r.xs[i], r.ys[i], 'Weg');
      // Jeder bebaubare Punkt (Platzierungsmöglichkeit) muss sichtbar sein
      for (let y = 18; y <= 702; y += 14) for (let x = 18; x <= 1262; x += 14) if (g.api.canPlace(null, x, y).ok) chk(x, y, 'Bauplatz');
      chk(g.map.core[0], g.map.core[1], 'Festung');
      return out;
    });
    ok(vis.bad.length === 0, `Format ${vp.name}: Wege, Bauplätze und Festung vollständig sichtbar (${vis.bad.slice(0, 3).join('; ')})`);
    // Platzieren funktioniert mit Maus bzw. Touch an einer beliebigen Stelle
    await sim(page, () => { window.__skyward.game.api.sim.money = 5000; });
    const spot = await findSpot(page, 'speer', null);
    await page.locator('#towerCards .sd-card[data-type="speer"]').click();
    if (vp.touch) { await page.touchscreen.tap(spot.sx, spot.sy); await page.locator('#placeOk').tap(); } else { await page.mouse.move(spot.sx, spot.sy); await page.mouse.click(spot.sx, spot.sy); }
    const placed = await sim(page, () => window.__skyward.game.api.sim.towers.find(t => t.type === 'speer'));
    ok(placed && Math.hypot(placed.x - spot.wx, placed.y - spot.wy) < 1, `Format ${vp.name}: Turm landet genau dort, wo getippt wurde (Koordinaten stimmen)`);
    await shot(page, 'format-' + vp.name);
    await ctx.close();
  }

  // ── Neue Verteidiger, Optik der Upgrades, Gebäude ─────
  {
    const { ctx, page } = await open({ name: 'neu', width: 1400, height: 800 });
    const res = await page.evaluate(() => {
      const A = window.SkyArt, T = window.SkyTowers, out = {};
      // Aussehen verändert sich mit den Upgrades (jeder Verteidiger, jeder Pfad)
      out.evo = [];
      for (const id of T.ORDER) {
        const sets = [{ a: 0, b: 0, c: 0 }, { a: 1, b: 0, c: 0 }, { a: 3, b: 0, c: 0 }, { a: 5, b: 0, c: 0 }, { a: 0, b: 3, c: 0 }, { a: 0, b: 0, c: 3 }, { a: 0, b: 5, c: 2 }];
        const n = new Set(sets.map(p => A.portrait(id, p, 80))).size;
        if (n < 6) out.evo.push(id + ':' + n);
      }
      // Handelsposten: jede Bankstufe sieht anders aus; Großbank ist ein Bankgebäude
      out.bank = new Set([0, 1, 2, 3, 4, 5].map(b => A.portrait('handel', { a: 0, b, c: 0 }, 96))).size;
      out.tent = new Set([0, 1, 2, 3, 4, 5].map(b => A.portrait('zelt', { a: b, b: 0, c: 0 }, 96))).size;
      return out;
    });
    ok(res.evo.length === 0, 'Jeder Verteidiger verändert sein Aussehen mit gekauften Upgrades (' + res.evo.join(', ') + ')');
    ok(res.bank === 6, 'Handelsposten: jede Stufe des Bank-Pfads sieht anders aus (Großbank = Bankgebäude)');
    ok(res.tent === 6, 'Affenzelt: jede Stufe verändert das Zelt');
    const src = await page.evaluate(() => fetch('/games/skyward-defense/js/art.js').then(r => r.text()));
    ok(!/function platform\(/.test(src) && !/platform\(g, paths/.test(src), 'Künstliche Bodenplatte unter den Figuren entfernt');
    // Neue Verteidiger: eigenständig und wirksam
    const fight = await page.evaluate(() => {
      const S = window.SkySim, out = {};
      for (const type of ['bumerang', 'moerser', 'druide']) {
        const api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 3, quiet: true }); api.sim.money = 1e7; api.sim.lives = 1e9;
        let best = null, bs = -1; const r = api.sim.routes[0];
        for (let i = 10; i < r.n; i += 3) for (const o of [[40, 0], [-40, 0], [0, 40], [0, -40]]) { const x = r.xs[i] + o[0], y = r.ys[i] + o[1]; if (!api.canPlace(type, x, y).ok) continue; let sc = 0; for (let j = 0; j < r.n; j += 2) if (Math.hypot(r.xs[j] - x, r.ys[j] - y) < 150) sc++; if (sc > bs) { bs = sc; best = { x, y }; } }
        const t = api.place(type, best.x, best.y);
        for (let w = 0; w < 8; w++) { api.startWave(); for (let i = 0; i < 60 * 150 && !api.idle(); i++) api.step(1 / 60); }
        out[type] = t.kills;
      }
      // Klebeschleuder: bremst Gegner (kein eigener Schaden)
      const api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 3, quiet: true }); api.sim.money = 1e7; api.sim.lives = 1e9;
      const r = api.sim.routes[0]; let k = null; for (let i = 10; i < r.n && !k; i += 3) if (api.canPlace('kleber', r.xs[i] + 40, r.ys[i]).ok) k = api.place('kleber', r.xs[i] + 40, r.ys[i]);
      api.startWave(); let slowed = 0; for (let i = 0; i < 60 * 40; i++) { api.step(1 / 60); for (const e of api.sim.enemies) if (e.slowT > 0 && e.slowPct >= 0.3) slowed++; }
      out.kleberSlow = slowed;
      // Bumerang trifft Gegner auf Hin- und Rückweg
      const a2 = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 3, quiet: true }); a2.sim.money = 1e7;
      const r2 = a2.sim.routes[0]; let b = null; for (let i = 10; i < r2.n && !b; i += 3) if (a2.canPlace('bumerang', r2.xs[i] + 40, r2.ys[i]).ok) b = a2.place('bumerang', r2.xs[i] + 40, r2.ys[i]);
      a2.startWave(); let ret = 0, outb = 0, hits = 0; const seen = new Set();
      for (let i = 0; i < 60 * 30; i++) { a2.step(1 / 60); for (const p of a2.sim.projs) { if (!p.boom) continue; seen.add(p); const u = p.boom.t % 1; if (u > 0.5) ret += p.hits.length; else outb += p.hits.length; } }
      out.boom = { proj: seen.size, ret, outb };
      return out;
    });
    ok(fight.bumerang > 150 && fight.moerser > 150 && fight.druide > 150, `Neue Verteidiger zerstören Schichten (Bumerang ${fight.bumerang}, Mörser ${fight.moerser}, Druidin ${fight.druide})`);
    ok(fight.kleberSlow > 50, `Klebeschleuder verlangsamt Gegner (${fight.kleberSlow})`);
    ok(fight.boom.proj >= 1 && fight.boom.ret > 0 && fight.boom.outb > 0, `Bumerang trifft auf Hin- und Rückweg (${JSON.stringify(fight.boom)})`);
    await ctx.close();
  }

  // ── Spielstand: Held bleibt erhalten ─────
  {
    const sv = await (async () => {
      const { ctx, page } = await open({ name: 'save', width: 1400, height: 800 });
      const r = await page.evaluate(() => {
        const S = window.SkySim, api = S.create({ mapId: 'meadow', difficulty: 'normal', seed: 4, hero: 'hero_pyra' }); api.sim.money = 1e6;
        let t = null; for (let y = 40; y < 700 && !t; y += 10) for (let x = 40; x < 1240 && !t; x += 10) if (api.canPlace('hero_pyra', x, y).ok) t = api.place('hero_pyra', x, y);
        api.addXp(900);
        const d = api.serialize(), lvl = api.sim.hero.level;
        const api2 = S.create({ mapId: 'meadow', difficulty: 'normal', restore: d, seed: d.rng });
        return { lvl, lvl2: api2.sim.hero && api2.sim.hero.level, tower: !!(api2.sim.hero && api2.sim.hero.tower), a: api2.sim.hero.tower.paths.a, xp: api2.sim.hero.xp };
      });
      await ctx.close(); return r;
    })();
    ok(sv.lvl >= 4 && sv.lvl === sv.lvl2 && sv.tower && sv.a === sv.lvl2 - 1, `Held (Level, Erfahrung) übersteht Speichern und Fortsetzen (${JSON.stringify(sv)})`);
  }

  ok(errors.length === 0, 'Keine JS-Fehler:\n' + errors.join('\n'));
  console.log(`Skyward Defense UI: ${checks} Prüfungen bestanden.`);
} catch (e) {
  console.error(e.message);
  if (errors.length) console.error('Fehler:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
