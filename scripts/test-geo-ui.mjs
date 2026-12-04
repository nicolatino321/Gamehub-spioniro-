// GeoGuessr – Browser-Test (Playwright) mit dem Mock-Anbieter (?mock=1, keine Google-Zugangsdaten nötig).
//  • Einstellungen (Karte, Orte, Runden, Bewegung, Zeit), endlos, Zeit um → noch tippen; Karte je Runde klein
//  • Daily für alle gleich: Orte, Bild und Blickrichtung; Google-Aussetzer führt nicht zu einem anderen Ort
//  • Desktop als Gast: Menü → Spielen → 5 Runden (Marker setzen, verschieben, abgeben, Ergebnis, nächste Runde)
//    → Gesamtübersicht → Erneut spielen; „Tipp abgeben“ erst mit Marker, Doppelklick wertet nur einmal
//  • Reload mitten in der Partie: Runde, Punkte und gesetzter Marker bleiben; abgegebene Tipps bleiben verbindlich
//  • Fehlende Abdeckung: nicht verfügbare Kandidaten werden übersprungen; Panorama-Fehler → Erneut versuchen
//  • iPhone: Karte als Blatt von unten, Tipp im Blatt, Ergebnis füllt die Bühne
//  • Menü ohne „Fortsetzen“/„Bestenliste“/„So geht's“ (Regeln in den Einstellungen), „Hub“ statt „Spieleübersicht“
//  • Bestenliste (nur Freunde) erscheint nur im Daily-Abschluss, nie im freien Spiel; Daily zeigt nach dem Tipp die Ergebnisse der Freunde
//  • Lobby (zwei Accounts): erstellen/beitreten, Einstellungen, Kick, Einladen, Countdown, Leben, Endstand, Wiedereintritt
//  • Daily ohne Account → Anmeldedialog
// Startet einen eigenen Server auf Port 3100 (Port 3000 = Live-Server des Nutzers).
// Aufruf: node scripts/test-geo-ui.mjs [http://127.0.0.1:3100]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { chromium, devices } from 'playwright';

const PORT = Number(process.env.GEO_TEST_PORT || 3100);
const base = (process.argv[2] || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const URLG = base + '/games/geo/?mock=1';
const step = m => console.log('✓ ' + m);
// Optional: GEO_SHOTS=<ordner> speichert Screenshots der Duell-Ansichten (Timer, Auflösung, Endstand) zur Sichtprüfung
const SHOTS = process.env.GEO_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: SHOTS.replace(/\/$/, '') + '/' + name + '.png' }).catch(() => {}); };
const errors = [];

let server = null;
if (!process.argv[2]) {
  server = spawn(process.execPath, [new URL('./serve-local.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), String(PORT)], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/games/geo/'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
}
const browser = await chromium.launch();

async function open(opts, init) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  // Backend abschalten: Gast-Tests brauchen keinen Server, Account-Logik bleibt still
  await ctx.route(/\/rest\/v1\//, r => r.abort());
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|supabase/i.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(URLG, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal'), null, { timeout: 15000 });
  return { ctx, page };
}
// „Spielen“ öffnet die Einstellungen; laufende Partie fortsetzen, sonst neu starten
async function start(page) { await page.click('#smLocal'); await page.click(await page.locator('#setupResume').isVisible() ? '#setupResume' : '#setupStart'); }
const G = page => page.evaluate(() => ({ phase: window.__geo.phase, view: window.__geo.view, game: window.__geo.game ? JSON.parse(JSON.stringify(window.__geo.game)) : null, guess: window.__geo.guess }));
const waitPhase = async (page, p, t = 10000) => { await page.waitForFunction(p => window.__geo.phase === p, p, { timeout: t }); if (p === 'guess') await page.waitForFunction(() => document.getElementById('cover').classList.contains('hidden'), null, { timeout: t }); };
async function clickMap(page, fx, fy) {
  const box = await page.locator('#map').boundingBox();
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

try {
  // ── Einstellungen vor „Spielen“ (Gast): Karte, Orte, Runden, Bewegung, Zeit ───
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
    assert.equal(await page.locator('#smEu').count(), 0, 'EU-Kachel sollte weg sein');
    assert.equal(await page.locator('#soloSetup').isVisible(), false);
    await page.click('#smLocal');
    assert.ok(await page.locator('#soloSetup').isVisible(), 'Einstellungen fehlen');
    assert.equal(await page.locator('#soloSetup .chip.is-on').count(), 5, 'je Zeile eine Vorauswahl');
    await shot(page, 'setup');
    for (const [k, v] of [['region', 'eu'], ['kind', 'random'], ['total', '3'], ['mm', 'nmpz'], ['time', '30']]) await page.click(`#soloSetup [data-key="${k}"] [data-v="${v}"]`);
    await page.click('#setupStart'); await waitPhase(page, 'guess');
    const a = await page.evaluate(() => { const g = window.__geo.game; return { region: g.region, kind: g.kind, total: g.total, mm: g.mm, time: g.time, spots: g.plan.every(p => p.id > 100000 && window.GeoLogic.isEu(window.GeoSpots.find(s => s.id === p.id).country)),
      chip: document.getElementById('modeChip').textContent, round: document.getElementById('roundValue').textContent, left: g.current.deadline - Date.now(), at: { lat: g.current.lat, lng: g.current.lng } }; });
    assert.deepEqual([a.region, a.kind, a.total, a.mm, a.time], ['eu', 'random', 3, 'nmpz', 30]); assert.ok(a.spots, 'nicht nur EU-Zufallsstellen');
    assert.equal(a.chip, 'EU · Zufall · NMPZ'); assert.equal(a.round, '1 / 3'); assert.ok(a.left > 20000 && a.left <= 30000, 'Frist: ' + a.left);
    assert.equal(await page.locator('#panoStart').isVisible(), false, 'ohne Bewegen kein „Zum Start“');
    await shot(page, 'setup-runde');
    // Wertung gegen die gezeigte Stelle
    await page.evaluate(at => { window.__geo.setGuess(at); }, a.at); await page.evaluate(() => window.__geo.submit()); await waitPhase(page, 'result');
    let s = await G(page); assert.equal(s.game.rounds[0].points, 5000, 'Ziel ist nicht die gezeigte Stelle: ' + s.game.rounds[0].dist_m);
    assert.match(await page.locator('#resultPlace').textContent(), /^\s*(Bei |\d+ km von )/);
    // Zeit läuft ab: Straßenansicht verschwindet, der Pin lässt sich trotzdem noch setzen und abgeben
    await page.click('#btnNext'); await waitPhase(page, 'guess');
    await page.evaluate(() => { window.__geo.game.current.deadline = Date.now() + 600; });
    await page.waitForSelector('#timeUp:not(.hidden)'); await page.waitForTimeout(900);
    s = await G(page); assert.equal(s.phase, 'guess', 'Zeit um darf nicht selbst abgeben'); assert.equal(s.game.rounds.length, 1);
    await shot(page, 'setup-zeit-um');
    await clickMap(page, 0.5, 0.4); assert.ok((await G(page)).guess, 'nach Ablauf kein Pin möglich');
    await page.click('#btnGuess'); await waitPhase(page, 'result'); assert.equal(await page.locator('#timeUp').isVisible(), false);
    await page.click('#btnNext'); await waitPhase(page, 'guess'); assert.equal(await page.locator('#timeUp').isVisible(), false); await clickMap(page, 0.5, 0.4); await page.click('#btnGuess'); await waitPhase(page, 'result');
    await page.click('#btnNext'); await page.waitForSelector('#summaryDialog:not(.hidden)');
    assert.equal(await page.locator('.gg-summary-row').count(), 3); assert.match(await page.locator('#summarySub').innerText(), /15\.000/);
    await shot(page, 'setup-uebersicht');
    // Auswahl bleibt gemerkt; endlos mit „Partie beenden“
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal'));
    await page.click('#smLocal');
    assert.equal(await page.locator('#soloSetup [data-key="total"] .is-on').getAttribute('data-v'), '3', 'Auswahl nicht gemerkt');
    for (const [k, v] of [['region', 'world'], ['kind', 'mix'], ['total', '0'], ['mm', 'move'], ['time', '0']]) await page.click(`#soloSetup [data-key="${k}"] [data-v="${v}"]`);
    await page.click('#setupStart'); await waitPhase(page, 'guess');
    assert.equal(await page.locator('#roundValue').textContent(), '1');
    for (let n = 1; n <= 7; n++) { if (n > 1) { await page.click('#btnNext'); await waitPhase(page, 'guess'); } await clickMap(page, 0.5, 0.4); await page.click('#btnGuess'); await waitPhase(page, 'result'); }
    assert.ok(await page.locator('#btnEnd').isVisible() && await page.locator('#btnNext').isVisible(), 'Weiter + Partie beenden');
    await page.waitForTimeout(2600); await shot(page, 'setup-endlos');
    await page.evaluate(() => window.__geo.showMenu()); await page.click('#smLocal');
    assert.match(await page.locator('#setupResume').innerText(), /Weiter spielen[\s\S]*Runde 8/);
    await page.click('#setupResume'); await waitPhase(page, 'guess');
    await clickMap(page, 0.5, 0.4); await page.click('#btnGuess'); await waitPhase(page, 'result');
    await page.click('#btnEnd'); await page.waitForSelector('#summaryDialog:not(.hidden)');
    assert.equal(await page.locator('.gg-summary-row').count(), 8); assert.match(await page.locator('#summarySub').innerText(), /40\.000/);
    await ctx.close();
    step('Einstellungen: EU + echter Zufall + 3 Runden + NMPZ + 30 s, nach Ablauf noch tippen, endlos mit „Partie beenden“, Auswahl gemerkt');
  }

  // ── iPhone: Einstellungen passen auf den Bildschirm ───────────────────────
  {
    const { ctx, page } = await open({ ...devices['iPhone SE'] }, () => { localStorage.clear(); });
    await page.click('#smLocal'); await page.waitForTimeout(300);
    await shot(page, 'setup-iphone');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'horizontaler Überlauf');
    await page.locator('#setupStart').scrollIntoViewIfNeeded(); await page.click('#setupStart'); await waitPhase(page, 'guess');
    await ctx.close();
    step('iPhone SE: Einstellungen ohne Überlauf, Start erreichbar');
  }

  // ── Desktop, Gast: ganze Partie ───────────────────────────────────────────
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
    assert.equal((await G(page)).view, 'menu');
    assert.equal(await page.locator('#smResume, #smBoard, #btnBoard, #mapHint').count(), 0, 'Fortsetzen/Bestenliste/Hinweiszeile sollten entfernt sein');
    assert.equal(await page.locator('#screenMenu #rules').count(), 0, '„So geht\'s“ gehört in die Einstellungen');
    await page.click('#btnMenu'); await page.waitForSelector('#settingsDialog:not(.hidden)');
    assert.ok(await page.locator('#settingsDialog #rules').isVisible(), '„So geht\'s“ fehlt in den Einstellungen');
    assert.ok((await page.locator('#settingsDialog .gg-home').innerText()).trim() === 'Hub', 'Hub-Link fehlt');
    await page.click('#settingsDialog [data-close]');
    await start(page);
    await waitPhase(page, 'guess');
    let s = await G(page);
    assert.equal(s.game.mode, 'free'); assert.equal(s.game.official, false); assert.equal(s.game.rounds.length, 0);
    assert.equal(await page.locator('#roundValue').textContent(), '1 / 5');
    assert.ok(await page.locator('[data-geo-mock-pano]').isVisible(), 'Panorama nicht sichtbar');
    assert.equal(await page.locator('#cover').isVisible(), false, 'Ladeabdeckung bleibt sichtbar');
    assert.ok(await page.locator('#btnGuess').isDisabled(), '„Tipp abgeben“ ohne Marker aktiv');
    const panoText = await page.locator('#stage').innerText();
    const loc = s.game.plan.find(p => p.id === s.game.current.loc);
    assert.ok(!panoText.includes(String(loc.lat.toFixed(2))) && !/\d+\.\d{3,}/.test(panoText), 'Koordinaten in der Oberfläche sichtbar');
    assert.match(await page.locator('#btnGuess').innerText(), /Pin auf der Karte setzen/); assert.ok(await page.locator('#btnGuess').evaluate(e => e.classList.contains('is-place')), 'Tipp-Knopf grau vor dem Setzen');
    step('Desktop: Menü → Spielen, Runde 1, Panorama ohne Ortshinweise, Abgabe erst mit Marker');

    await clickMap(page, 0.3, 0.4);
    s = await G(page); assert.ok(s.guess, 'Marker nicht gesetzt'); assert.ok(await page.locator('#btnGuess').isEnabled());
    const g1 = s.guess;
    await clickMap(page, 0.7, 0.6);
    s = await G(page); assert.ok(s.guess.lng !== g1.lng, 'Marker lässt sich nicht verschieben');
    assert.equal(s.game.current.glat, s.guess.lat, 'Marker nicht gespeichert');
    step('Marker gesetzt und verschoben, Entwurf gespeichert');
    assert.match(await page.locator('#btnGuess').innerText(), /Tipp abgeben/); assert.ok(await page.locator('#btnGuess').evaluate(e => e.classList.contains('is-go')), 'Tipp-Knopf grün nach dem Setzen');
    // GeoGuessr-Karte: klein, wächst beim Überfahren (nur Maus), schrumpft wieder; „Festhalten“ hält sie groß
    {
      const W = async () => (await page.locator('#mapPanel').boundingBox()).width;
      await page.waitForTimeout(500); const big = await W();
      assert.ok(await page.locator('#mapPanel').evaluate(e => e.classList.contains('is-hover')), 'Karte wächst beim Überfahren');
      await page.mouse.move(200, 300); await page.waitForTimeout(900); const small = await W();
      assert.ok(big > small + 100, 'Karte schrumpft wieder: ' + small + ' → ' + big);
      assert.equal(await page.locator('#panoStart').isVisible(), true, 'Zum Start sichtbar, wenn Bewegen erlaubt');
      await page.mouse.move((await page.locator('#mapPanel').boundingBox()).x + 60, (await page.locator('#mapPanel').boundingBox()).y + 60); await page.waitForTimeout(400);
      await page.click('#mapPin'); await page.mouse.move(200, 300); await page.waitForTimeout(900);
      assert.ok(await W() > small + 100, 'Festgehaltene Karte bleibt groß');
      await page.click('#mapPin'); await page.mouse.move(200, 300); await page.waitForTimeout(900);
      assert.ok(await W() < big - 100, 'Karte wieder klein nach Lösen');
    }

    // Doppelklick auf „Tipp abgeben“ → genau eine Runde
    await page.locator('#btnGuess').dblclick();
    await waitPhase(page, 'result');
    s = await G(page); assert.equal(s.game.rounds.length, 1, 'Doppelklick hat zwei Runden gewertet');
    assert.ok(await page.locator('#resultCard').isVisible()); assert.ok(await page.locator('.geo-mock-target').isVisible()); assert.ok(await page.locator('.geo-mock-line.on').isVisible());
    const r1 = s.game.rounds[0];
    assert.match(await page.locator('#resultDist').innerText(), /(m|km)$/);
    // Punkte zählen nach der Linien-Animation hoch (Solo-Ergebnisleiste)
    await page.waitForFunction(t => document.getElementById('resultPoints').textContent === t, r1.points.toLocaleString('de-DE'), { timeout: 5000 });
    assert.equal(await page.locator('.gg-app').getAttribute('data-solo'), '', 'Solo-Layout nicht aktiv');
    assert.ok((await page.locator('#resultLabel').innerText()).length > 2 && /lvl-[0-5]/.test(await page.locator('#resultMeter .gg-pm-bar').getAttribute('class')), 'Punkte-Einordnung + Balken');
    assert.ok((await page.locator('#resultPlace').textContent()).includes(r1.name), 'Ortsname fehlt im Ergebnis');
    assert.equal(await page.locator('#scoreValue').textContent(), r1.points.toLocaleString('de-DE'));
    step(`Runde 1 gewertet: ${r1.dist_m} m → ${r1.points} Punkte, Tipp + Ziel + Linie, Doppelklick nur einmal`);

    // Reload im Ergebnis → Runde 2 startet, Tipp bleibt verbindlich
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal'));
    await page.waitForTimeout(200);
    assert.ok((await page.locator('#smLocal').innerText()).includes('Weiter spielen'), '„Weiter spielen“ fehlt bei laufender Partie');
    await start(page);
    await waitPhase(page, 'guess');
    s = await G(page); assert.equal(s.game.rounds.length, 1); assert.equal(s.game.rounds[0].points, r1.points);
    assert.equal(await page.locator('#roundValue').textContent(), '2 / 5');
    step('Reload: Partie fortgesetzt, Runde 2, abgegebener Tipp bleibt');

    // Marker setzen, Reload mitten in der Runde → Marker und Panorama bleiben
    await clickMap(page, 0.5, 0.5);
    const draft = (await G(page)).guess;
    const panoId = (await G(page)).game.current.pano;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal'));
    await start(page); await waitPhase(page, 'guess');
    s = await G(page);
    assert.equal(s.game.current.pano, panoId, 'anderes Panorama nach Reload');
    assert.ok(s.guess && Math.abs(s.guess.lat - draft.lat) < 1e-9, 'Marker nach Reload verloren');
    assert.ok(await page.locator('#btnGuess').isEnabled());
    step('Reload mitten in der Runde: gleiches Panorama, Marker wiederhergestellt');

    // Runden 2–5 durchspielen
    for (let n = 2; n <= 5; n++) {
      if (n > 2) { await clickMap(page, 0.2 + n * 0.1, 0.3 + n * 0.08); }
      await page.click('#btnGuess'); await waitPhase(page, 'result');
      s = await G(page); assert.equal(s.game.rounds.length, n);
      if (n < 5) { await page.click('#btnNext'); await waitPhase(page, 'guess'); assert.equal(await page.locator('#roundValue').textContent(), `${n + 1} / 5`); }
    }
    assert.ok((await page.locator('#btnNext').innerText()).includes('Übersicht'));
    await page.click('#btnNext');
    await page.waitForSelector('#summaryDialog:not(.hidden)');
    assert.ok(await page.locator('#summaryDialog').evaluate(d => d.classList.contains('is-page') && getComputedStyle(d).backgroundColor === 'rgba(0, 0, 0, 0)'), 'Übersicht ist ein Pop-up statt einer Seite');
    assert.equal(await page.locator('.gg-app').getAttribute('data-phase'), 'summary');
    s = await G(page); assert.equal(s.game.status, 'finished');
    assert.equal(await page.locator('.gg-summary-row').count(), 5);
    assert.equal(await page.locator('#summaryScore').textContent(), s.game.score.toLocaleString('de-DE'));
    assert.ok(s.game.score <= 25000 && s.game.score === s.game.rounds.reduce((a, r) => a + r.points, 0));
    assert.equal(new Set(s.game.rounds.map(r => r.loc)).size, 5, 'doppelter Ort in der Partie');
    const summaryText = await page.locator('#summaryDialog').innerText();
    for (const r of s.game.rounds) assert.ok(summaryText.includes(r.name), `Ort ${r.name} fehlt in der Übersicht`);
    assert.ok(summaryText.includes('Nochmal') && !summaryText.includes('Spieleübersicht'));
    assert.equal(await page.locator('#summaryHome').isVisible(), false, 'Nach einem normalen Spiel kein Hub-Knopf');
    { const bb = await page.locator('#summaryAgain').boundingBox(), dd = await page.locator('#summaryDialog .gg-summary').boundingBox(); assert.ok(bb.width < dd.width * 0.75, 'Knopf Nochmal ist kleiner und nicht über die ganze Breite'); }
    assert.equal(await page.locator('#summaryBoardBest').count(), 0, 'Im freien Spiel gibt es keine Bestenliste'); assert.equal(await page.locator('#summaryBoardDaily').isVisible(), false, 'Im freien Spiel keine Daily-Bestenliste');
    // Kartenübersicht: Ziele nummeriert 1–5, Tipps als Avatar ohne Zahl, Klick zeigt Runde/Entfernung/Punkte
    for (let n = 1; n <= 5; n++) {
      assert.equal((await page.locator(`[data-mock-pair="t${n}"]`).innerText()).trim(), String(n), `Ziel ${n} trägt die Rundennummer`);
      assert.ok(!/\d/.test(await page.locator(`[data-mock-pair="g${n}"]`).innerText()), `Tipp ${n} hat keine Zahl`);
    }
    assert.equal(await page.locator('[data-mock-pair^="g"] .geo-av-face').count(), 5, 'fünf Avatar-Marker für die eigenen Tipps');
    await page.locator('[data-mock-pair="t2"]').evaluate(el => el.click());   // Mock-Karte kennt kein Fit-Padding: Pin kann unter dem Übersichtsfenster liegen
    { const info = await page.locator('[data-mock-info]').innerText(), r2 = s.game.rounds[1];
      assert.ok(info.includes('Runde 2') && info.includes('Entfernung') && info.includes('Punkte'), 'Info-Fenster mit Runde, Entfernung, Punkten');
      assert.ok(info.includes(r2.points.toLocaleString('de-DE')), 'Info zeigt die erreichten Punkte'); }
    assert.equal(await page.locator('.gg-summary-row.is-sel').count(), 1, 'angeklickte Runde ist in der Liste markiert');
    step(`5 Runden gespielt: ${s.game.score} Punkte, Übersicht mit allen Orten, keine Bestenliste im freien Spiel, kein Hub-Knopf, kleiner Nochmal-Knopf`);

    // Erneut spielen → neue Partie mit anderen Orten; Bestenliste als Gast
    await page.click('#summaryAgain'); await waitPhase(page, 'guess');
    const s2 = await G(page); assert.equal(s2.game.rounds.length, 0); assert.notDeepEqual(s2.game.plan.map(p => p.id), s.game.plan.map(p => p.id));
    // Einstellungen: Neu starten mit Bestätigung (Vorlage Sudoku)
    await page.click('#btnMenu'); await page.waitForSelector('#settingsDialog:not(.hidden)');
    await page.click('#setRestart'); assert.ok((await page.locator('#setRestart').innerText()).includes('Wirklich'));
    await page.click('#setRestart'); await waitPhase(page, 'guess');
    const s3 = await G(page); assert.notEqual(s3.game.plan[0].id, s2.game.plan[0].id);
    step('Erneut spielen, Neu starten mit „Wirklich? Nochmal tippen“');
    await ctx.close();
  }

  // ── Fehlende Abdeckung + Panorama-Fehler ──────────────────────────────────
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, () => { localStorage.clear(); });
    await page.evaluate(() => { window.__geoMockUnavailable = []; });
    // Alle Kandidaten der kommenden Partie bis auf den dritten sperren: erst nach Start bekannt → Mock-Hook per Monkeypatch
    await page.evaluate(() => {
      const orig = window.__geo.startFree;
      window.__geoBlockFirstTwo = true;
    });
    await start(page); await waitPhase(page, 'guess');
    let s = await G(page);
    const plan = s.game.plan;
    // Panorama-Fehler simulieren: Status-Fehler → Erneut versuchen
    await page.evaluate(() => { window.__geoMockPanoFail = true; });
    await page.click('#btnMenu'); await page.click('#setGiveUp'); await page.click('#setGiveUp');
    await page.waitForFunction(() => window.__geo.view === 'menu');
    await page.evaluate(plan => { window.__geoMockUnavailable = []; }, plan);
    await start(page);
    await waitPhase(page, 'error');
    assert.ok(await page.locator('#coverRetry').isVisible(), 'Erneut-versuchen fehlt');
    assert.ok(await page.locator('#coverSkip').isVisible(), 'Anderen Ort laden fehlt');
    await page.evaluate(() => { window.__geoMockPanoFail = false; });
    await page.click('#coverRetry'); await waitPhase(page, 'guess');
    step('Panorama-Fehler: Fehlermeldung mit „Erneut versuchen“ → Runde läuft');

    // Fehlende Abdeckung: der übernächste und der darauf folgende Kandidat werden gesperrt (der nächste ist
    // bereits vorab geprüft) → beim Übergang zu Runde 3 werden beide übersprungen
    s = await G(page);
    const used = new Set([s.game.current.loc]);
    const next = s.game.plan.filter(p => !used.has(p.id)).slice(1, 3).map(p => p.id);
    await page.evaluate(ids => { window.__geo.resetCache(); window.__geoMockUnavailable = ids; }, next);
    for (let i = 0; i < 2; i++) { await clickMap(page, 0.5, 0.5); await page.click('#btnGuess'); await waitPhase(page, 'result'); await page.click('#btnNext'); await waitPhase(page, 'guess'); }
    s = await G(page);
    assert.ok(next.every(id => s.game.skipped.includes(id)), 'nicht verfügbare Orte nicht übersprungen: ' + JSON.stringify([next, s.game.skipped]));
    assert.ok(!next.includes(s.game.current.loc), 'gesperrter Ort wurde geladen');
    assert.equal(s.game.rounds.length, 2);
    // Verbindungsabbruch bei der Abdeckungsprüfung → Fehler mit Wiederholung
    await page.evaluate(() => { window.__geo.resetCache(); window.__geoMockOffline = true; });
    await clickMap(page, 0.5, 0.5); await page.click('#btnGuess'); await waitPhase(page, 'result'); await page.click('#btnNext');
    await waitPhase(page, 'error');
    assert.ok((await page.locator('#coverText').innerText()).includes('nicht erreichbar'));
    await page.evaluate(() => { window.__geoMockOffline = false; });
    await page.click('#coverRetry'); await waitPhase(page, 'guess');
    assert.equal((await G(page)).game.rounds.length, 3);
    step('Fehlende Abdeckung übersprungen; Verbindungsabbruch → „Erneut versuchen“ setzt fort');
    await ctx.close();
  }

  // ── iPhone: Karte als Blatt ───────────────────────────────────────────────
  {
    const { ctx, page } = await open({ ...devices['iPhone 13'] }, () => { localStorage.clear(); });
    await start(page); await waitPhase(page, 'guess');
    const panel = page.locator('#mapPanel');
    const vis = async () => page.evaluate(() => { const r = document.getElementById('mapPanel').getBoundingClientRect(); return r.top < window.innerHeight - 40; });
    assert.equal(await vis(), false, 'Karte sollte auf dem Handy eingeklappt sein');
    assert.ok(await page.locator('#mapToggle').isVisible());
    await page.click('#mapToggle'); await page.waitForTimeout(400);
    assert.equal(await vis(), true, 'Karte nicht aufgeklappt');
    const box = await page.locator('#map').boundingBox();
    await page.touchscreen.tap(box.x + box.width * 0.4, box.y + box.height * 0.5);
    await page.waitForTimeout(100);
    assert.ok((await G(page)).guess, 'Touch setzt keinen Marker');
    assert.ok(await page.locator('#btnGuess').isEnabled());
    // Knöpfe überdecken sich nicht: Tipp-Knopf vollständig im Viewport
    const bb = await page.locator('#btnGuess').boundingBox();
    assert.ok(bb.y + bb.height <= page.viewportSize().height, 'Tipp-Knopf außerhalb des Bildschirms');
    await page.click('#mapClose'); await page.waitForTimeout(350); assert.equal(await vis(), false);
    assert.equal(await page.locator('#mapPanel').getAttribute('data-size'), 's');
    assert.ok((await page.locator('#mapToggle').innerText()).includes('Tipp abgeben'));
    await page.click('#mapToggle'); await page.waitForTimeout(350);
    await page.click('#btnGuess'); await waitPhase(page, 'result');
    const pb = await panel.boundingBox();
    assert.ok(pb.height > page.viewportSize().height * 0.7, 'Ergebniskarte füllt die Bühne nicht');
    assert.ok(await page.locator('#btnNext').isVisible());
    await page.click('#btnNext'); await waitPhase(page, 'guess'); await page.waitForTimeout(450);
    assert.equal(await vis(), false, 'Blatt nach „Nächste Runde“ noch offen');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'horizontaler Überlauf');
    step('iPhone: Karte als Blatt, Touch-Marker, Tipp im Blatt, Ergebnis groß, kein Überlauf');
    await ctx.close();
  }

  // ── Daily mit vielen Freunden (Test-Konto, Server-Antworten gefälscht) ─────
  const L = createRequire(import.meta.url)('../games/geo/logic.js'), Pool = createRequire(import.meta.url)('../games/geo/locations.js');
  const dailyPlan = L.pickCandidates(Pool, 20), views = [];
  for (const [label, opts] of [['Desktop', { viewport: { width: 1280, height: 800 } }], ['iPhone', devices['iPhone 13']]]) {
    const game = { id: 'd-' + label, mode: 'daily', day: L.berlinDay(new Date()), plan: dailyPlan, rounds: [], skipped: [], status: 'active', score: 0, distance_m: 0, started_at: new Date(Date.now() - views.length * 7000).toISOString() };
    const friends = n => Array.from({ length: 22 }, (_, i) => { const t = game.rounds[n - 1], glat = t.lat / 2 + i, glng = t.lng / 2 + i * 2, d = Math.round(L.distanceM(t.lat, t.lng, glat, glng));
      return { username: 'freund' + i, display_name: 'Freund ' + i, avatar: '', badges: [], round: { n, dist_m: d, points: L.points(d), glat, glng } }; });
    const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
    await ctx.route(/\/rest\/v1\//, r => {
      const name = r.request().url().split('/rpc/')[1], body = JSON.parse(r.request().postData() || '{}');
      const json = o => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
      if (name === 'geo_state') return json({ day: game.day, daily: game, free: null, best: null });
      if (name === 'geo_guess') { const round = L.applyGuess(game, Pool.find(p => p.id === body.p_location_id), { lat: body.p_lat, lng: body.p_lng }, { lat: body.p_pano_lat, lng: body.p_pano_lng }); return json({ round, game }); }
      if (name === 'geo_daily_round') return json({ round: body.p_round, rows: friends(body.p_round) });
      if (name === 'geo_leaderboard') return json({ scope: 'daily_friends', total: 0, me: null, rows: [] });
      return r.abort();
    });
    await ctx.addInitScript(() => { localStorage.setItem('spioniroAccountUsername', 'tester'); localStorage.setItem('spioniroAccountCode', '1234');
      localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({ username: 'tester', display_name: 'Tester', user_id: 'u1', badges: [] })); });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(URLG, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#smDaily');
    await page.click('#smDaily'); await waitPhase(page, 'guess');
    for (let n = 1; n <= 5; n++) {
      if (n > 1) await waitPhase(page, 'guess');
      if (n === 1) views.push(await page.evaluate(() => ({ pano: document.querySelector('[data-geo-mock-pano]').dataset.pano, heading: document.querySelector('.geo-mock-heading').style.getPropertyValue('--h') })));
      await page.evaluate(() => { window.__geo.setGuess({ lat: 30, lng: 10 }); window.__geo.submit(); }); await waitPhase(page, 'result');
      if (n === 1) {
        await page.waitForSelector('#dailyRank li'); await page.waitForTimeout(700);
        assert.equal(await page.locator('#dailyRank li').count(), 23); assert.match(await page.locator('#dailyHead').innerText(), /Platz \d+ von 23/);
        const list = await page.locator('#dailyRank').boundingBox(), next = await page.locator('#btnNext').boundingBox(), vh = page.viewportSize().height;
        assert.ok(list.height <= 210 && list.width > 250, 'Liste: ' + JSON.stringify(list)); assert.ok(next.y > 80 && next.y + next.height <= vh, '„Weiter“ nicht sichtbar');
        assert.ok(await page.locator('#dailyRank li.me').isVisible(), 'eigene Zeile nicht sichtbar');
        assert.equal(await page.locator('[data-mock-pin]').count(), 6, 'Karte: du + 5 Beste');
        const row = page.locator('#dailyRank li:not(.me)').nth(1);
        await row.locator('.d').click(); assert.equal(await page.locator('[data-mock-pin]').count(), 2, 'Auswahl zeigt du + 1');
        await row.locator('.d').click(); assert.equal(await page.locator('[data-mock-pin]').count(), 6);
      }
      await page.evaluate(() => window.__geo.next());
    }
    await page.waitForSelector('#summaryDialog:not(.hidden)'); await page.waitForTimeout(500);
    await page.locator('.gg-summary-row[data-n="2"]').click(); await page.waitForSelector('.gg-summary-friends li[data-i]'); await page.waitForTimeout(300);
    assert.equal(await page.locator('.gg-summary-friends li[data-i]').count(), 23);
    assert.ok((await page.locator('.gg-summary-friends ol').boundingBox()).height <= 255);
    assert.equal(await page.locator('[data-mock-other]').count(), 5);
    await page.locator('.gg-summary-friends li:not(.me) .d').first().click(); assert.equal(await page.locator('[data-mock-other]').count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'horizontaler Überlauf');
    await ctx.close();
    step(label + ': Daily mit 22 Freunden – Liste mit Platzierung zum Scrollen, Karte du + 5 Beste, Antippen zeigt einen Tipp');
  }

  assert.deepEqual(views[0], views[1], 'Daily: anderes Bild oder andere Blickrichtung je Gerät');
  assert.ok(views[0].heading, 'Blickrichtung fehlt');
  step('Daily: auf beiden Geräten dasselbe Bild mit derselben Blickrichtung (' + views[0].heading + ')');

  // ── Google-Aussetzer: im Daily nie auf einen anderen Punkt ausweichen (nachgebautes Google, kein Netz) ──
  {
    const { ctx, page } = await open({ viewport: { width: 1024, height: 768 } });
    await page.goto(base + '/games/geo/', { waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => window.__geo);
    const r = await page.evaluate(async () => {
      let mode = 'flaky', calls = [];
      window.ENV = Object.assign({}, window.ENV, { GOOGLE_MAPS_API_KEY: 'test', GEO_MOCK: false });
      window.google = { maps: { importLibrary: async () => ({}), StreetViewSource: { OUTDOOR: 'outdoor' }, StreetViewPreference: { NEAREST: 'nearest' },
        StreetViewService: function () { this.getPanorama = async q => { calls.push(q.radius);
          if (mode === 'down') throw { code: 'UNKNOWN_ERROR' };
          if (mode === 'flaky' && calls.length < 3) throw { code: 'UNKNOWN_ERROR' };
          if (mode === 'empty' && q.radius === 1500) throw { code: 'ZERO_RESULTS' };
          return { data: { location: { pano: 'p' + q.radius, latLng: { lat: 1, lng: 2 } }, links: [1], copyright: 'Google' } }; }; } } };
      const P = await window.GeoProvider.get(), loc = { id: 1, lat: 50, lng: 10, clat: 50.1, clng: 10.1 };
      const flaky = await P.findPanorama(loc, true), flakyCalls = calls.slice();
      mode = 'empty'; calls = []; const empty = await P.findPanorama(loc, true);
      mode = 'down'; calls = []; let down = null; try { await P.findPanorama(loc, true); } catch (e) { down = e.message; }
      return { flaky: flaky.pano, flakyCalls, empty: empty.pano, down, downRadii: [...new Set(calls)] };
    });
    assert.equal(r.flaky, 'p1500'); assert.deepEqual(r.flakyCalls, [1500, 1500, 1500], 'gleicher Punkt wird wiederholt');
    assert.equal(r.empty, 'p6000', '„kein Bild“ darf weitersuchen');
    assert.match(r.down, /erneut versuchen/); assert.deepEqual(r.downRadii, [1500], 'bei Ausfall nicht auf andere Punkte ausweichen');
    await ctx.close();
    step('Daily: Google-Aussetzer wird am selben Punkt wiederholt bzw. gemeldet, nie durch einen anderen Ort ersetzt');
  }

  // ── Daily ohne Account → Anmeldung ─────────────────────────────────────────
  {
    const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } }, () => { localStorage.clear(); });
    await page.click('#smDaily');
    await page.waitForSelector('#saNeedLogin', { timeout: 5000 });
    assert.equal((await G(page)).view, 'menu');
    step('Daily ohne Account: Anmeldedialog, keine Partie gestartet');
    await ctx.close();
  }

  // ── Google-Einrichtungsfehler (Abrechnung, Adresse nicht freigegeben): klare Meldung mit Lösung statt grauer Google-Box ──
  {
    const { ctx, page } = await open({ viewport: { width: 1024, height: 768 }, hasTouch: true });
    const cls = await page.evaluate(() => ({
      billing: window.GeoProvider.classifyError('You must enable Billing on the Google Cloud Project at https://console.cloud.google.com/project/_/billing/enable Learn more'),
      referer: window.GeoProvider.classifyError('Google Maps JavaScript API error: RefererNotAllowedMapError\nYour site URL to be authorized: http://192.168.1.5:3000/games/geo/?mock=1'),
      api: window.GeoProvider.classifyError('Google Maps JavaScript API error: ApiNotActivatedMapError'),
      key: window.GeoProvider.classifyError('Google Maps JavaScript API error: InvalidKeyMapError'),
      other: window.GeoProvider.classifyError('Google Maps JavaScript API error: SomethingNewMapError'),
      none: window.GeoProvider.classifyError('irgendein anderer Fehler'),
    }));
    assert.equal(cls.billing.code, 'billing'); assert.match(cls.billing.message, /Abrechnung/);
    assert.equal(cls.referer.code, 'referer'); assert.match(cls.referer.message, /192\.168\.1\.5:3000\/games\/geo\/\*/);
    assert.equal(cls.api.code, 'api'); assert.equal(cls.key.code, 'key'); assert.equal(cls.other.code, 'other'); assert.equal(cls.none, null);
    await start(page); await waitPhase(page, 'guess');
    await page.evaluate(() => console.error('Google Maps JavaScript API error: RefererNotAllowedMapError\nYour site URL to be authorized: http://192.168.1.5:3000/games/geo/?mock=1'));
    await waitPhase(page, 'error', 5000);
    const txt = await page.locator('#coverText').innerText();
    assert.ok(txt.includes('192.168.1.5:3000') && /nicht freigegeben/.test(txt), 'Meldung nennt die Adresse: ' + txt);
    assert.equal(await page.locator('#mapPanel').isVisible(), false, 'Karte mit Google-Fehlerbox wird ausgeblendet');
    assert.equal(await page.locator('#coverRetry').isVisible(), false, 'Wiederholen bringt hier nichts');
    await page.click('#coverMenu'); assert.equal((await G(page)).view, 'menu');
    step('Google-Fehler: Abrechnung/Adresse/API/Schlüssel werden erkannt, Meldung nennt Grund + Lösung (inkl. iPad-Adresse), Karte ausgeblendet, zurück zum Menü');
    errors.splice(0, errors.length, ...errors.filter(e => !/RefererNotAllowedMapError/.test(e)));   // absichtlich ausgelöst
    await ctx.close();
  }

  // ── Ohne Google-Schlüssel (kein Mock): klare Meldung statt Platzhalter ───────
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    await ctx.route(/\/rest\/v1\//, r => r.abort());
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/games/geo/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal'));
    const hasKey = await page.evaluate(() => window.GeoProvider.hasKey());
    if (!hasKey) {
      await start(page); await waitPhase(page, 'error');
      assert.ok((await page.locator('#coverText').innerText()).includes('GOOGLE_MAPS_API_KEY'), 'fehlender Schlüssel nicht benannt');
      assert.equal(await page.locator('#coverRetry').isVisible(), false);
      await page.click('#coverMenu'); assert.equal((await G(page)).view, 'menu');
      step('Ohne Google-Schlüssel: verständliche Konfigurationsmeldung, zurück zum Menü');
    } else step('Google-Schlüssel vorhanden – Konfigurationsmeldung übersprungen');
    await ctx.close();
  }

  // ── Mit Account gegen das echte Backend: Daily, Reload, zweites Gerät ────────
  {
    const { readFileSync } = await import('node:fs');
    const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
    const API = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1], KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
    const rpc = async (name, args) => { const r = await fetch(API + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const x = await r.text(); if (!r.ok) throw new Error(x); return x ? JSON.parse(x) : null; };
    const acc = { u: 'qgeou' + Date.now().toString(36).slice(-8), code: 'QG3U' };
    const fr = { u: 'qgeof' + Date.now().toString(36).slice(-8), code: 'QG8F' };
    let online = true;
    try { acc.code = await rpc('account_register', { p_username: acc.u, p_display_name: 'QA Geo UI', p_code: acc.code }); fr.code = await rpc('account_register', { p_username: fr.u, p_display_name: 'QA Freund', p_code: fr.code }); } catch (e) { online = false; console.log('! Backend nicht erreichbar – Account-Teil übersprungen: ' + e.message); }
    if (online) try {
      const openAcc = async (opts) => {
        const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
        await ctx.addInitScript(c => { localStorage.setItem('spioniroAccountUsername', c.u); localStorage.setItem('spioniroAccountCode', c.code); }, acc);
        const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(URLG, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__geo && document.querySelector('#smLocal') && window.__geo.store.daily, null, { timeout: 20000 });
        return { ctx, page };
      };
      // Freund: bestätigte Freundschaft, hat Daily-Runde 1 und 2 schon gespielt (Tipp 0/0 → weit weg)
      const accId = (await rpc('account_login', { p_username: acc.u, p_code: acc.code }))[0].user_id, frId = (await rpc('account_login', { p_username: fr.u, p_code: fr.code }))[0].user_id;
      const fid = await rpc('social_friend_request', { p_username: acc.u, p_code: acc.code, p_target_user_id: frId });
      await rpc('social_friend_respond', { p_username: fr.u, p_code: fr.code, p_friendship_id: fid, p_accept: true });
      const frState = await rpc('geo_state', { p_username: fr.u, p_code: fr.code });
      for (let n = 1; n <= 2; n++) await rpc('geo_guess', { p_username: fr.u, p_code: fr.code, p_game_id: frState.daily.id, p_round: n, p_location_id: frState.daily.plan[n - 1].id, p_lat: 0, p_lng: 0, p_pano_lat: null, p_pano_lng: null });
      let { ctx, page } = await openAcc({ viewport: { width: 1280, height: 800 } });
      assert.ok((await page.locator('#smDaily').innerText()).includes('1 Versuch'));
      await page.click('#smDaily'); await waitPhase(page, 'guess');
      let s = await G(page); assert.equal(s.game.mode, 'daily'); assert.equal(s.game.official, true);
      assert.equal(await page.evaluate(() => document.querySelector('[data-geo-mock-pano]').dataset.move), 'yes', 'Daily ohne Bewegung (soll seit 2026-11 bewegbar sein)');
      await clickMap(page, 0.45, 0.5); await page.locator('#btnGuess').dblclick(); await waitPhase(page, 'result');
      s = await G(page); assert.equal(s.game.rounds.length, 1);
      await page.waitForSelector('#dailyRank:not(.hidden)', { timeout: 15000 });
      assert.equal(await page.locator('#dailyRank li').count(), 2, 'Daily-Ergebnis zeigt nicht Du + Freund');
      assert.ok((await page.locator('#dailyRank').innerText()).includes('QA Freund') && (await page.locator('#dailyRank li.me').innerText()).includes('Du'));
      assert.equal(await page.locator('[data-mock-pin]').count(), 2, 'Tipps von Du + Freund nicht auf der Karte');
      assert.equal(await page.locator('[data-mock-pin] .geo-av-face svg, [data-mock-pin] .geo-av-face .c-emo, [data-mock-pin] .geo-av-face img').count() >= 2, true, 'Marker zeigen Avatar statt Kürzel');
      step('Daily: nach dem Tipp sieht man das Ergebnis des Freunds (Liste + Marker auf der Karte)');
      const srv = await rpc('geo_state', { p_username: acc.u, p_code: acc.code });
      assert.equal(srv.daily.rounds.length, 1, 'Server kennt die Daily-Runde nicht'); assert.equal(srv.daily.rounds[0].points, s.game.rounds[0].points);
      assert.equal(srv.daily.id, s.game.id);
      step('Account: Daily gestartet (mit Bewegung), Runde serverseitig gewertet, Doppelklick nur einmal');
      // Reload → fortsetzen, Runde 2; zweites Gerät (iPad) sieht denselben Stand
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__geo && window.__geo.store.daily && window.__geo.store.daily.rounds.length === 1, null, { timeout: 20000 });
      assert.ok((await page.locator('#smDaily').innerText()).includes('Daily fortsetzen'));
      await page.click('#smDaily'); await waitPhase(page, 'guess');
      assert.equal(await page.locator('#roundValue').textContent(), '2 / 5');
      await clickMap(page, 0.5, 0.5); await page.click('#btnGuess'); await waitPhase(page, 'result');
      const two = await openAcc({ ...devices['iPad (gen 7)'] });
      assert.ok((await two.page.locator('#smDaily').innerText()).includes('Runde 3 / 5'), 'zweites Gerät sieht den Stand nicht');
      await two.page.click('#smDaily'); await waitPhase(two.page, 'guess');
      for (let n = 3; n <= 5; n++) { await clickMap(two.page, 0.5, 0.5); await two.page.click('#btnGuess'); await waitPhase(two.page, 'result'); if (n < 5) { await two.page.click('#btnNext'); await waitPhase(two.page, 'guess'); } }
      await two.page.click('#btnNext'); await two.page.waitForSelector('#summaryDialog:not(.hidden)');
      assert.ok((await two.page.locator('#summaryNote').innerText()).includes('Gewertet'));
      const fin = await rpc('geo_state', { p_username: acc.u, p_code: acc.code });
      assert.equal(fin.daily.status, 'finished'); assert.equal(fin.best.score, fin.daily.score);
      // erstes Gerät hängt in Runde 3: Abgabe wird abgelehnt, Stand wird vom Server geholt → Übersicht
      await page.click('#btnNext'); await waitPhase(page, 'guess');
      await clickMap(page, 0.5, 0.5); await page.click('#btnGuess');
      await page.waitForFunction(() => window.__geo.game && window.__geo.game.rounds.length === 5, null, { timeout: 15000 });
      if ((await G(page)).phase === 'result') { await page.click('#btnNext'); }
      await page.waitForSelector('#summaryDialog:not(.hidden)', { timeout: 15000 });
      assert.equal((await G(page)).game.status, 'finished', 'erstes Gerät hat den Serverstand nicht übernommen');
      // Bestenliste zeigt den Account im Daily-Tab
      assert.ok(await two.page.locator('#summaryBoardDaily').isVisible() && !(await two.page.locator('#summaryBoardBest').isVisible()), 'Daily-Bestenliste fehlt im Abschluss');
      await two.page.waitForFunction(() => document.querySelector('#summaryBoardDaily .gg-lb-row.me'), null, { timeout: 15000 });
      assert.ok((await two.page.locator('#summaryBoardDaily .gg-lb-row.me').innerText()).includes('QA Geo UI'));
      await two.page.click('#summaryBoardDaily [data-scope="daily_friends"]');
      await two.page.waitForFunction(() => document.querySelector('#summaryBoardDaily .gg-lb-row.me') && document.querySelector('#summaryBoardDaily [data-scope="daily_friends"].on'), null, { timeout: 15000 });
      step('Account: Reload + zweites Gerät setzen exakt fort, veraltetes Gerät übernimmt den Serverstand, eigener Eintrag in der Bestenliste');
      // Daily ist verbraucht: Menü zeigt „Daily geschafft“, erneutes Öffnen zeigt nur die Übersicht
      await two.page.click('#summaryDialog [data-close]');
      await two.page.waitForFunction(() => window.__geo.view === 'menu');
      assert.ok((await two.page.locator('#smDaily').innerText()).includes('Daily geschafft'));
      await two.page.click('#smDaily'); await two.page.waitForSelector('#summaryDialog:not(.hidden)');
      assert.equal((await G(two.page)).game.rounds.length, 5);
      step('Daily geschafft: kein zweiter gewerteter Versuch, nur Übersicht');
      // Frisch geladene Seite: „Daily geschafft“ muss die Karte mit allen 5 Orten + Tipps zeigen (Karte wird erst beim Öffnen angelegt)
      await two.page.reload({ waitUntil: 'domcontentloaded' });
      await two.page.waitForFunction(() => window.__geo && document.querySelector('#smLocal') && window.__geo.store.daily, null, { timeout: 20000 });
      await two.page.click('#smDaily'); await two.page.waitForSelector('#summaryDialog:not(.hidden)');
      await two.page.waitForSelector('[data-mock-pair^="t"]', { timeout: 10000 });
      assert.equal(await two.page.locator('[data-mock-pair^="t"]').count(), 5, 'Übersichtskarte nach Neuladen ohne die 5 Orte');
      // Runde in der Übersicht antippen → Tipps der Freunde (Liste unter der Zeile + Pins auf der Karte); Runde 3 hat der Freund nicht gespielt
      await two.page.click('#summaryList [data-n="1"]');
      await two.page.waitForSelector('#summaryList .gg-summary-friends li', { timeout: 15000 });
      assert.ok((await two.page.locator('#summaryList .gg-summary-friends').innerText()).includes('QA Freund'), 'Freund fehlt unter Runde 1');
      await two.page.waitForSelector('[data-mock-other]', { timeout: 5000 });
      await two.page.click('#summaryList [data-n="3"]');
      await two.page.waitForSelector('#summaryList .gg-summary-friends .gg-sf-note:has-text("Noch kein Freund")', { timeout: 15000 });
      assert.equal(await two.page.locator('[data-mock-other]').count(), 0, 'Freund-Pins bleiben nach Rundenwechsel stehen');
      step('Daily-Übersicht: Runde antippen zeigt die Tipps der Freunde (Liste + Karte), ohne Freund-Tipp ein Hinweis');
      await two.ctx.close(); await ctx.close();
    } finally { for (const a of [acc, fr]) { try { await rpc('account_delete', { p_username: a.u, p_code: a.code }); } catch (_) {} } }
  }

  // ── Online-Lobby (Aufbau wie Zeichnen & Raten): zwei Accounts, Duell mit Teams, danach Punkte-Modus ──
  {
    const { readFileSync } = await import('node:fs');
    const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
    const API = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1], KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
    const rpc = async (name, args) => { const r = await fetch(API + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const x = await r.text(); if (!r.ok) throw new Error(x); return x ? JSON.parse(x) : null; };
    const run = Date.now().toString(36).slice(-7);
    const H = { u: 'qgeoh' + run, code: 'QG4H', name: 'QA Host' }, Gst = { u: 'qgeog' + run, code: 'QG5G', name: 'QA Gast' };
    let online = true;
    try { for (const a of [H, Gst]) a.code = await rpc('account_register', { p_username: a.u, p_display_name: a.name, p_code: a.code }); } catch (e) { online = false; console.log('! Backend nicht erreichbar – Lobby-Teil übersprungen: ' + e.message); }
    if (online) try {
      const L = (await import('../games/geo/logic.js')).default;
      const openAcc = async (acc, opts) => {
        const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
        await ctx.addInitScript(c => { localStorage.setItem('spioniroAccountUsername', c.u); localStorage.setItem('spioniroAccountCode', c.code); }, acc);
        const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
        await page.goto(URLG, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.__geo && document.querySelector('#smCreate') && window.SpioniroAccount && window.SpioniroAccount.isLoggedIn(), null, { timeout: 20000 });
        return { ctx, page };
      };
      const view = (p, v, ms = 15000) => p.waitForFunction(v => window.__geo.view === v, v, { timeout: ms });
      const cdGone = (p, ms = 25000) => p.waitForFunction(() => { const s = window.GeoOnline.state(); return s.phase === 'round' && window.GeoOnline.now() >= s.startAt + 100 && document.getElementById('countdown').classList.contains('hidden') && window.__geo.phase === 'guess' && !window.__geo.locked; }, null, { timeout: ms });
      const lobbyCount = (p, n) => p.waitForFunction(n => document.querySelectorAll('#lobbyPlayers .lp').length === n, n, { timeout: 15000 });
      const confirmLeave = async p => { await p.click('#backLink'); await p.waitForSelector('.c-confirm [data-ok]'); await p.click('.c-confirm [data-ok]'); };
      const openSet = async p => { assert.equal(await p.evaluate(() => document.getElementById('settingsPanel').tagName), 'SECTION', 'Einstellungen sind wieder ausklappbar'); assert.ok(await p.locator('#setMode, #lblMode').first().isVisible(), 'Einstellungen nicht sofort sichtbar'); };
      const setRounds = async (p, v) => { for (let k = 0; k < 12; k++) { const cur = await p.locator('#valRounds').textContent(); if (cur === String(v)) return; const dir = cur === '∞' || Number(cur) > v ? -1 : 1; await p.click(`#lobby [data-step="rounds"][data-dir="${dir}"]`); await p.waitForFunction(c => document.getElementById('valRounds').textContent !== c, cur, { timeout: 8000 }); } assert.equal(await p.locator('#valRounds').textContent(), String(v)); };
      const guestSees = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 15000 });
      const host = await openAcc(H, { viewport: { width: 1280, height: 800 } });
      const guest = await openAcc(Gst, { ...devices['iPhone 13'] });

      // Raum erstellen, Gast tritt per Code bei
      await host.page.click('#smCreate'); await view(host.page, 'lobby');
      await host.page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.getElementById('lobbyCode').textContent));
      const code = await host.page.locator('#lobbyCode').textContent();
      assert.ok(await host.page.locator('#startBtn').isDisabled() && (await host.page.locator('#startBtn').innerText()).includes('Warte auf Mitspieler'), 'Start sollte ohne zweiten Spieler gesperrt sein');
      assert.ok(await host.page.locator('#lobby .panel-title', { hasText: 'Raumcode' }).isVisible() && await host.page.locator('#inviteBtn').isVisible(), 'Lobby-Aufbau wie Zeichnen & Raten');
      await guest.page.fill('#smCode', code); await guest.page.click('#smJoin'); await view(guest.page, 'lobby');
      await lobbyCount(host.page, 2); await lobbyCount(guest.page, 2);
      await openSet(host.page); await openSet(guest.page);
      assert.ok((await host.page.locator('#lobbyPlayers').innerText()).includes('QA Gast') && (await host.page.locator('#lobbyPlayers .tag--host').count()) === 1);
      assert.ok(await guest.page.locator('#lobby [data-step="rounds"]').first().isDisabled() && await guest.page.locator('#moveChips .chip').first().isDisabled() && await guest.page.locator('#rushChips .chip').first().isDisabled() && await guest.page.locator('#modeChips .chip').first().isDisabled() && await guest.page.locator('#lobbySettingsNote').isVisible(), 'Gast darf Einstellungen nicht ändern');
      assert.equal(await guest.page.locator('#startBtn').isVisible(), false);
      assert.equal(await host.page.locator('#hpRow').isVisible(), true, 'Leben-Auswahl im Duell (Standard)');
      assert.equal(await host.page.locator('#modeChips .chip.is-on').getAttribute('data-mode'), 'duel', 'Standardmodus ist Duell');
      assert.equal(await host.page.locator('#valRounds').textContent(), '∞', 'Standard: unbegrenzte Runden');
      assert.equal(await host.page.locator('#teamsRow').isVisible(), false, 'Teams nur im Punkte-Modus'); assert.equal(await host.page.locator('#timeRow').isVisible(), false, 'Rundenzeit nur im Punkte-Modus');
      step('Lobby: Raum ' + code + ' erstellt, Gast tritt per Code bei, beide sehen zwei Spieler, Host-Markierung, Einstellungen nur für den Host, Standard Duell + ∞ Runden');

      // Einladen-Fenster (Freunde / Teilen mit Link)
      await host.page.click('#inviteBtn'); await host.page.waitForSelector('#inviteModal:not(.hidden)');
      await host.page.click('#inviteShareToggle');
      assert.ok((await host.page.locator('#inviteCopy').innerText()).includes('/games/geo/?join=' + code), 'Einladungslink fehlt');
      await host.page.click('#inviteClose'); await host.page.waitForSelector('#inviteModal.hidden', { state: 'attached' });
      step('Einladen-Fenster: Freundesliste, Teilen mit Link ?join=' + code);

      // Kick (zwei Tipps wie bei Zeichnen & Raten), danach ist der Raum für den Gast gesperrt → neuer Raum
      await host.page.click('#lobbyPlayers [data-kick]'); assert.ok((await host.page.locator('#lobbyPlayers [data-kick]').innerText()).includes('Entfernen?'));
      await host.page.click('#lobbyPlayers [data-kick]');
      await view(guest.page, 'menu'); assert.ok((await guest.page.locator('#homeStatus').innerText()).includes('entfernt'), 'Meldung nach Kick fehlt');
      await guest.page.fill('#smCode', code); await guest.page.click('#smJoin');
      await guest.page.waitForFunction(() => /entfernt/.test(document.getElementById('homeStatus').textContent), null, { timeout: 15000 });
      await host.page.evaluate(() => window.GeoOnline.leave()); await view(host.page, 'menu');
      step('Kick: zwei Tipps nötig, Gast landet im Menü mit Hinweis und kommt nicht wieder rein');

      // Neuer Raum: Duell · 3.000 Leben · 2 Teams · 3 Runden · 30 s · Bewegen aus
      await host.page.click('#smCreate'); await view(host.page, 'lobby');
      await host.page.waitForFunction(c => /^[A-Z2-9]{6}$/.test(document.getElementById('lobbyCode').textContent) && document.getElementById('lobbyCode').textContent !== c, code);
      const code2 = await host.page.locator('#lobbyCode').textContent();
      await guest.page.fill('#smCode', code2); await guest.page.click('#smJoin'); await view(guest.page, 'lobby');
      await lobbyCount(host.page, 2);
      await openSet(host.page); await openSet(guest.page);
      assert.equal(await host.page.locator('#modeChips .chip.is-on').getAttribute('data-mode'), 'duel');
      await host.page.click('#hpChips [data-hp="3000"]'); await setRounds(host.page, 3); await host.page.click('#moveChips [data-mm="nomove"]');
      await guestSees(guest.page, () => document.querySelector('#modeChips [data-mode="duel"]').classList.contains('is-on') && document.querySelector('#hpChips [data-hp="3000"]').classList.contains('is-on') && document.getElementById('valRounds').textContent === '3' && document.getElementById('lblRounds').textContent === 'Rundenlimit' && document.querySelector('#moveChips [data-mm="nomove"]').classList.contains('is-on'));
      step('Einstellungen: Duell · 3.000 Leben · max. 3 Runden · Bewegen aus – beim Gast sofort sichtbar');
      // Neue Einstellungen (wie GeoGuessr): Bewegung, Zeit nach dem ersten Tipp, Schadensmultiplikator, eigene Multiplikatoren, ∞ Runden
      {
        const Hp = host.page, Gp = guest.page;
        await Hp.click('#moveChips [data-mm="nmpz"]'); await Hp.click('#rushChips [data-rush="10"]'); await Hp.click('#multChips [data-mult="rapid"]'); await Hp.click('#setIndiv');
        for (let i = 0; i < 8; i++) await Hp.click('#lobby [data-step="rounds"][data-dir="1"]');   // 3 → 10 → ∞
        await guestSees(Gp, () => document.querySelector('#moveChips [data-mm="nmpz"]').classList.contains('is-on') && document.querySelector('#rushChips [data-rush="10"]').classList.contains('is-on') && document.querySelector('#multChips [data-mult="rapid"]').classList.contains('is-on') && document.getElementById('setIndiv').getAttribute('aria-checked') === 'true' && document.getElementById('valRounds').textContent === '∞');
        assert.match(await Gp.locator('#moveHint').innerText(), /Alles gesperrt/); assert.match(await Gp.locator('#multHint').innerText(), /eigenen Multiplikator/);
        assert.equal(await Hp.locator('#lobby [data-step="rounds"][data-dir="1"]').isDisabled(), true, 'Über ∞ geht es nicht weiter');
        await Hp.click('#modeChips [data-mode="points"]');
        await guestSees(Gp, () => document.getElementById('valRounds').textContent === '5' && document.getElementById('multRow').classList.contains('hidden') && document.getElementById('indivRow').classList.contains('hidden') && !document.getElementById('teamsRow').classList.contains('hidden') && !document.getElementById('timeRow').classList.contains('hidden'));
        // Teams: nur im Punkte-Modus; automatisch Rot gegen Blau, selbst wechseln, Start nur mit beiden Teams
        await Hp.click('#teamChips [data-teams="2"]');
        await guestSees(Gp, () => document.querySelectorAll('#lobbyPlayers .team-pick').length === 2);
        const teamsOf = async p => p.evaluate(() => [...document.querySelectorAll('#lobbyPlayers .team-pick')].map(b => b.dataset.team).sort().join(''));
        assert.equal(await teamsOf(Hp), '01', 'Teams nicht ausgeglichen');
        assert.ok(await Gp.locator('#lobbyPlayers .team-pick:not([disabled])').count() === 1, 'Gast darf nur sein eigenes Team wechseln');
        assert.ok(await Hp.locator('#shuffleBtn').isVisible() && !(await Gp.locator('#shuffleBtn').isVisible()), 'Mischen nur für den Host');
        await Gp.click('#lobbyPlayers .team-pick:not([disabled])');
        await Hp.waitForFunction(() => document.getElementById('startBtn').disabled && /Jedes Team/.test(document.getElementById('startBtn').textContent), null, { timeout: 15000 });
        await Hp.click('#shuffleBtn');
        await Hp.waitForFunction(() => !document.getElementById('startBtn').disabled, null, { timeout: 15000 });
        assert.equal(await teamsOf(Hp), '01');
        step('Teams (nur Punkte-Modus): automatisch Rot gegen Blau, Gast wechselt selbst, Start nur mit beiden Teams, Host mischt');
        await Hp.click('#modeChips [data-mode="duel"]');
        await guestSees(Gp, () => document.getElementById('valRounds').textContent === '∞' && document.getElementById('teamsRow').classList.contains('hidden') && document.getElementById('timeRow').classList.contains('hidden') && document.querySelectorAll('#lobbyPlayers .team-pick').length === 0);
        await setRounds(Hp, 3);
        await Hp.click('#moveChips [data-mm="nomove"]'); await Hp.click('#rushChips [data-rush="15"]'); await Hp.click('#multChips [data-mult="slow"]'); await Hp.click('#setIndiv');
        await guestSees(Gp, () => document.getElementById('valRounds').textContent === '3' && document.getElementById('lblRounds').textContent === 'Rundenlimit' && document.querySelector('#moveChips [data-mm="nomove"]').classList.contains('is-on') && document.querySelector('#rushChips [data-rush="15"]').classList.contains('is-on') && document.querySelector('#multChips [data-mult="slow"]').classList.contains('is-on') && document.getElementById('setIndiv').getAttribute('aria-checked') === 'false');
        step('Einstellungen: Bewegen/Ohne Bewegen/NMPZ, Zeit nach dem Tipp, Multiplikator-Modus, eigene Multiplikatoren, ∞ Runden (nur im Duell) – beim Gast sofort sichtbar');
      }



      // Start: Countdown, gleicher Ort, Leben + Schaden im HUD, Spielerleiste mit Team-Leben, Vollbild
      await host.page.click('#startBtn');
      await view(host.page, 'game', 30000); await view(guest.page, 'game', 30000);
      for (const p of [host.page, guest.page]) {
        await p.waitForFunction(() => !document.getElementById('countdown').classList.contains('hidden'), null, { timeout: 8000 });
        assert.ok(/Runde 1/i.test(await p.locator('#countdownRound').innerText()), 'Countdown zeigt die Runde');
      }
      await cdGone(host.page); await cdGone(guest.page);
      for (const p of [host.page, guest.page]) {
        assert.equal(await p.evaluate(() => window.__geo.online), true);
        assert.equal(await p.locator('.gg-timer').isVisible(), false, 'Duell ohne Rundenzeit: kein Timer vor dem ersten Tipp');
        assert.equal(await p.locator('.gg-lives').isVisible() || await p.locator('.gg-multi').isVisible(), false, 'Leben/Schaden stehen in der Leiste oben, nicht doppelt im HUD');
        assert.equal(await p.locator('#vsBar').isVisible(), true, 'Leben-Leiste oben');
        assert.equal(await p.locator('#vsBar .vs-side').count(), 2, 'zwei Seiten (links du, rechts Gegner)');
        assert.equal(await p.locator('#vsBar .vs-side .gg-hp').count(), 2, 'Leben-Balken je Spieler');
        assert.equal(await p.locator('#vsBar .vs-side.me').count(), 1, 'eigene Seite markiert');
        { const mid = (await p.locator('#vsBar .vs-mid').innerText()).replace(/\s+/g, ''); assert.ok(/^runde1/i.test(mid) && !mid.includes('/') && mid.includes('×1'), 'nur die aktuelle Runde (nie „von wie vielen“) und der Schadensfaktor in der Mitte: ' + mid); }
        assert.equal((await p.locator('#vsBar .vs-side .num').allInnerTexts()).join(','), '3.000,3.000');
        assert.equal(await p.evaluate(() => document.querySelector('[data-geo-mock-pano]').dataset.move), 'no');
        assert.equal(await p.locator('#roster').isVisible(), false, 'Spielerleiste ersetzt durch die Leben-Leiste');
        assert.equal(await p.locator('#panoStart').isVisible(), false, 'Zum Start nur wenn Bewegen erlaubt ist');
        assert.equal(await p.locator('#modeChip').isVisible(), false, 'Kein Team-/Modus-Chip im Duell');
        { const r = await p.locator('#vsBar').boundingBox(), v = p.viewportSize(); assert.ok(r.y < 80, 'Leben-Leiste oben angedockt: ' + r.y); if (v.width >= 760) { const me = await p.locator('#vsBar .vs-side').first().boundingBox(), ot = await p.locator('#vsBar .vs-side').nth(1).boundingBox(); assert.ok(me.x < v.width * 0.3 && ot.x + ot.width > v.width * 0.7, 'Leben links und rechts oben'); } }
        assert.equal((await p.locator('#screenGame').innerText()).includes(code2), false, 'Raumcode steht nicht im Spiel');
      }
      const panoH = await host.page.evaluate(() => document.querySelector('[data-geo-mock-pano]').dataset.pano), panoG = await guest.page.evaluate(() => document.querySelector('[data-geo-mock-pano]').dataset.pano);
      assert.equal(panoH, panoG, 'Spieler sehen verschiedene Orte');
      const stg = await host.page.locator('#stage').boundingBox();
      assert.ok(stg.x <= 1 && stg.y <= 1 && stg.width >= 1278 && stg.height >= 798, 'Spiel ist nicht bildschirmfüllend: ' + JSON.stringify(stg));
      const stState = await host.page.evaluate(() => window.GeoOnline.state());
      assert.ok(!('plan' in stState) && !JSON.stringify(stState).includes('"lat"'), 'Raumzustand verrät den Ort');
      step('Start: Countdown für beide, danach gleiche Ansicht, Leben 3.000 · Schaden ×1 · kein Timer ohne Rundenzeit, Leben-Balken je Spieler oben, Vollbild, Zustand ohne Ort');

      // Runden: Multiplikator, Eile-Timer, Punkteanzeige, Schadensanzeige
      const hpExp = { ...(await host.page.evaluate(() => window.GeoOnline.state().hp)) }; assert.equal(Object.keys(hpExp).length, 2, 'Leben je Spieler'); let finalAfter = 0;
      for (let n = 1; n <= 3; n++) {
        if (n > 1) { await cdGone(host.page); await cdGone(guest.page); }
        assert.equal(await host.page.locator('#vsBar .gg-mult-badge').innerText(), '×' + String(L.multiplier(n)).replace('.', ','), 'Multiplikator Runde ' + n);
        await clickMap(host.page, 0.5, 0.5); await host.page.click('#btnGuess');
        await host.page.waitForFunction(() => document.getElementById('btnGuess').disabled && /gesendet/.test(document.getElementById('btnGuess').textContent), null, { timeout: 15000 });
        assert.ok(!/\d/.test(await host.page.locator('#onlineWait').innerText()), 'Kein „x von y haben getippt“ unter der Karte');
        if (n === 1) await guest.page.waitForFunction(() => document.getElementById('stage').classList.contains('gg-alert'), null, { timeout: 15000 });
        assert.ok(await host.page.locator('#btnGuess').isDisabled() && (await host.page.locator('#btnGuess').innerText()).includes('gesendet'), 'Nach dem Tipp nicht erneut abgebbar');
        if (n === 1) {
          await guestSees(guest.page, () => /Letzte Chance/i.test(document.getElementById('timerLabel').textContent) && document.querySelector('.gg-timer').classList.contains('rush'));
          await shot(guest.page, 'duel-rush-timer');
          assert.ok((await host.page.evaluate(() => window.GeoOnline.state())).rush === true, 'Eile-Timer nicht ausgelöst');
          await host.page.waitForFunction(() => document.querySelectorAll('#vsBar .vs-face.ok').length === 1);
        }
        await guest.page.click('#mapToggle'); await guest.page.waitForTimeout(350);
        const gb = await guest.page.locator('#map').boundingBox(); await guest.page.touchscreen.tap(gb.x + gb.width * (n === 1 ? 0.1 : 0.7), gb.y + gb.height * 0.9); await guest.page.waitForTimeout(100);
        await guest.page.click('#btnGuess');
        await waitPhase(host.page, 'result', 15000); await waitPhase(guest.page, 'result', 15000);
        if (SHOTS && n === 1) for (const [ms, nm] of [[600, 'a'], [1100, 'b'], [900, 'c'], [700, 'd'], [750, 'e'], [1100, 'f']]) { await host.page.waitForTimeout(ms); await shot(host.page, 'duel-reveal-' + nm); }
        const sH = await host.page.evaluate(() => window.GeoOnline.state()), res = sH.results[n - 1];
        // Schaden = (bester − eigener) × Multiplikator, Leben nie unter 0
        const us = Object.keys(res.units), best = Math.max(...us.map(u => res.units[u].pts));
        assert.equal(res.mult, L.multiplier(n)); assert.equal(res.best, best); assert.ok(us.some(u => res.units[u].best), 'einer hat den besten Tipp');
        for (const u of us) { const x = res.units[u]; assert.equal(x.dmg, L.damage(best, x.pts, res.mult)); hpExp[u] = Math.max(0, hpExp[u] - x.dmg); assert.equal(x.hp, hpExp[u]); assert.equal(sH.hp[u], hpExp[u]); }
        // Anzeige: große Punktezahl mit Einordnung + Balken, Schadenspanel mit Multiplikator und Leben-Balken
        const myPts = res.players[await host.page.evaluate(() => window.GeoOnline.pid())].pts;
        assert.equal((await host.page.locator('#onlineResult .gg-pm-num').innerText()).replace(/\./g, ''), String(myPts), 'Punkteanzeige ≠ eigene Punkte');
        assert.ok((await host.page.locator('#onlineResult .gg-pm-label').innerText()).length > 2 && await host.page.locator('#onlineResult .gg-pm-bar i').count() === 1, 'Einordnung + Balken');
        // Duell-Ergebnis als Vollseite: links du, rechts der Gegner (Profilbild, Leben), Schaden als Animation – kein Pop-up über der Straßenansicht
        assert.equal(await host.page.locator('#duelHead').isVisible(), true, 'Duell-Ergebnis: Kopfbereich mit beiden Profilbildern'); assert.equal(await host.page.locator('.gg-app').getAttribute('data-res'), 'duel');
        assert.equal(await host.page.locator('#duelHead .gd-side').count(), 2); assert.equal(await host.page.locator('#duelHead .gd-side .gd-av .av').count(), 2); assert.equal(await host.page.locator('#duelHead .gd-side .gg-hp').count(), 2);
        { const l = await host.page.locator('#duelHead .gd-side').first().boundingBox(), r = await host.page.locator('#duelHead .gd-side').nth(1).boundingBox(); assert.ok(l.x + l.width < r.x && (await host.page.locator('#duelHead .gd-side').first().getAttribute('class')).includes('me'), 'links du, rechts Gegner'); }
        assert.equal((await host.page.locator('#duelHead .gd-mid b').innerText()).trim(), String(n)); assert.equal((await host.page.locator('#duelHead .gg-mult-badge').innerText()).trim(), '×' + String(res.mult).replace('.', ','));
        const hit = us.filter(u => res.units[u].dmg > 0);
        assert.equal(await host.page.locator('#duelHead .gd-note.is-dmg').count(), hit.length, 'Schadenszahl bei der getroffenen Seite');
        assert.equal(await host.page.locator('#duelHead .gd-side.ko').count(), us.filter(u => res.units[u].hp <= 0).length, 'KO-Markierung');
        assert.equal(await host.page.locator('#onlineResult .gg-dmg').count(), 0, 'Schadensliste ersetzt durch den Duell-Kopf');
        { const pano = await host.page.locator('#pano').boundingBox(), head = await host.page.locator('#duelHead').boundingBox(), mp = await host.page.locator('#mapPanel').boundingBox(); assert.ok(head.y <= 1 && mp.y >= head.y + head.height - 2, 'Karte beginnt unter dem Kopf, Straßenansicht nicht mehr sichtbar'); }
        assert.ok(await host.page.locator('[data-mock-pin]').count() >= 2, 'Nicht alle Tipps auf der Karte');
        if (n === 1) { const b = await host.page.locator('#duelHead').boundingBox(); assert.ok(b.height > 150, 'Ergebnis sichtbar'); assert.equal(await host.page.locator('.gg-map-foot').isVisible(), false, 'Duell: keine Ergebnisliste rechts neben der Karte'); const m = await host.page.locator('#map').boundingBox(), v = host.page.viewportSize(); assert.ok(m.width >= v.width - 4, 'Karte nutzt die volle Breite: ' + m.width); }
        finalAfter = n;
        const over = us.some(u => hpExp[u] <= 0) || n === 3;
        // Es geht nach 7 s automatisch weiter – kein Host-Knopf, beide sehen denselben Countdown
        assert.equal(await host.page.locator('#onlineNext').count(), 0, 'Kein „Weiter“-Knopf für den Host');
        for (const p of [host.page, guest.page]) { const nextTxt = await p.locator('#duelHead .gg-next-note').innerText(); assert.ok(over ? /Ergebnis in \d+ s/.test(nextTxt) : /Weiter in \d+ s/.test(nextTxt), 'Countdown „Weiter in x s“: ' + nextTxt); }
        assert.ok((await host.page.evaluate(() => window.GeoOnline.state().deadline - window.GeoOnline.now())) <= 7500, 'Auflösung dauert höchstens 7 s');
        if (over) break;
      }
      await view(host.page, 'final'); await view(guest.page, 'final');
      assert.equal(await host.page.locator('#teamWrap').isVisible(), false, 'Duell ohne Teams: keine Team-Tabelle');
      // 1 gegen 1 im Duell: eigener Endstand (links Sieger mit Krone, rechts Verlierer mit Tränen) statt Podium
      assert.ok(await host.page.locator('#duelFinal .gdf-side').count() === 2, 'Duell-Endstand fehlt');
      assert.equal(await host.page.locator('#finalTable').isVisible(), false, '1 gegen 1: keine Tabelle unter dem Endstand');
      assert.equal(await host.page.locator('#duelFinal .gdf-pts b').count(), 2, 'Punkte unter den Namen');
      assert.equal(await host.page.locator('#podium').isVisible(), false, 'Podium im 1-gegen-1-Duell');
      { const sides = host.page.locator('#duelFinal .gdf-side'), a = await sides.first().boundingBox(), b = await sides.nth(1).boundingBox(), ca = await sides.first().getAttribute('class');
        assert.ok(a.x + a.width <= b.x + 2 && /\b(win|tie)\b/.test(ca), 'Sieger links');
        if (/\bwin\b/.test(ca)) assert.ok(await host.page.locator('#duelFinal .gdf-side.lose .gdf-tear').count() === 3 && await host.page.locator('#duelFinal .gdf-side.win .gdf-crown').count() === 1, 'Tränen beim Verlierer, Krone beim Sieger'); }
      await host.page.waitForTimeout(1500); await shot(host.page, 'duel-final-host'); await shot(guest.page, 'duel-final-guest');
      
      assert.ok(await host.page.locator('#againBtn').isVisible() && await host.page.locator('#toLobbyBtn').isVisible() && !(await guest.page.locator('#againBtn').isVisible()) && await guest.page.locator('#finalWait').isVisible(), 'Endstand-Knöpfe nur für den Host');
      step('Duell nach ' + finalAfter + ' Runde(n): Multiplikator steigt, Eile-Timer „Letzte Chance“, Punkteanzeige, Schaden = (Bester − eigener) × Multiplikator mit Leben-Balken, Endstand mit Podium');

      // Zur Lobby, Punkte-Modus ohne Teams/Zeit: drei Runden, Wiedereintritt nach Neuladen mittendrin
      await host.page.click('#toLobbyBtn'); await view(host.page, 'lobby'); await view(guest.page, 'lobby');
      await host.page.click('#modeChips [data-mode="points"]'); await host.page.click('#teamChips [data-teams="0"]'); await host.page.click('#timeChips [data-time="0"]');
      await guestSees(guest.page, () => document.querySelector('#modeChips [data-mode="points"]').classList.contains('is-on') && document.querySelector('#teamChips [data-teams="0"]').classList.contains('is-on') && document.querySelector('#timeChips [data-time="0"]').classList.contains('is-on') && document.getElementById('hpRow').classList.contains('hidden') && document.querySelectorAll('#lobbyPlayers .team-pick').length === 0);
      await host.page.click('#startBtn'); await cdGone(host.page, 30000); await cdGone(guest.page, 30000);
      assert.equal(await host.page.locator('.gg-timer').isVisible(), false, 'Ohne Zeitlimit kein Timer');
      assert.equal(await host.page.locator('.gg-lives').isVisible(), false); assert.equal(await host.page.locator('.gg-multi').isVisible(), false, 'Punkte-Modus: keine Leben/Schaden im HUD');
      assert.equal(await host.page.locator('#roster .gg-hp').count(), 0); assert.equal(await host.page.locator('#roster .rs-row').count(), 2);
      for (let n = 1; n <= 3; n++) {
        if (n > 1) { await cdGone(host.page); await cdGone(guest.page); assert.equal(await host.page.locator('#roundValue').textContent(), String(n)); }
        if (n === 2) {   // Gast lädt die Seite neu → Wiedereintritt in dieselbe Partie
          await guest.page.reload({ waitUntil: 'domcontentloaded' });
          await guest.page.waitForFunction(() => window.__geo && window.GeoOnline && window.GeoOnline.active(), null, { timeout: 20000 });
          await view(guest.page, 'game', 20000); await cdGone(guest.page);
          assert.equal(await guest.page.locator('#roundValue').textContent(), '2', 'Wiedereintritt: falsche Runde');
        }
        await clickMap(host.page, 0.45, 0.5); await host.page.click('#btnGuess');
        await guest.page.click('#mapToggle'); await guest.page.waitForTimeout(350);
        const b = await guest.page.locator('#map').boundingBox(); await guest.page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.5); await guest.page.waitForTimeout(100); await guest.page.click('#btnGuess');
        await waitPhase(host.page, 'result', 15000); await waitPhase(guest.page, 'result', 15000);
        assert.equal(await host.page.evaluate(() => window.GeoOnline.state().results.length), n);
        assert.equal(await host.page.locator('#onlineResult .gg-dmg').count(), 0, 'Punkte-Modus: keine Schadensanzeige'); assert.ok(await host.page.locator('#onlineResult .gg-pm-num').count() === 1);
        if (n < 3) assert.match(await host.page.locator('#onlineResult .gg-next-note').innerText(), /Weiter in \d+ s/);
      }
      step('Zweite Partie im Punkte-Modus: keine Leben/Schaden, Punkteanzeige je Runde, Gast lädt in Runde 2 neu und ist sofort wieder drin');
      await view(host.page, 'final'); await view(guest.page, 'final');   // automatisch nach der Auflösung
      const fin = await host.page.evaluate(() => window.GeoOnline.state());
      assert.equal(fin.phase, 'final'); assert.equal(fin.results.length, 3); assert.equal(await host.page.locator('#teamWrap').isVisible(), false);
      for (const id of Object.keys(fin.scores)) assert.equal(fin.scores[id], fin.results.reduce((a, r) => a + (r.players[id] ? r.players[id].pts : 0), 0), 'Punktsumme stimmt nicht');
      step('Endstand nach 3 Runden: Punkte = Summe der Runden');

      // Duell ohne Rundenlimit + NMPZ: nur „Runde 1“, kein Raumcode/Chip, Straßenansicht gesperrt, nach der Runde geht es weiter
      await host.page.click('#toLobbyBtn'); await view(host.page, 'lobby'); await view(guest.page, 'lobby');
      await host.page.click('#modeChips [data-mode="duel"]'); await host.page.waitForSelector('#hpRow:not(.hidden)');
      await host.page.click('#hpChips [data-hp="3000"]');
      await setRounds(host.page, '∞');
      await host.page.click('#moveChips [data-mm="nmpz"]'); await host.page.click('#rushChips [data-rush="0"]');
      await guestSees(guest.page, () => document.getElementById('valRounds').textContent === '∞' && document.querySelector('#moveChips [data-mm="nmpz"]').classList.contains('is-on') && document.querySelector('#rushChips [data-rush="0"]').classList.contains('is-on'));
      await host.page.click('#startBtn'); await cdGone(host.page, 30000); await cdGone(guest.page, 30000);
      for (const p of [host.page, guest.page]) {
        assert.equal(await p.locator('#roundValue').textContent(), '1', 'Nur die Runde, nie „von wie vielen“');
        assert.equal(await p.locator('#modeChip').isVisible(), false, 'Kein Chip (Raumcode/Solo) im Spiel');
        assert.equal((await p.locator('#screenGame').innerText()).includes(code2), false, 'Raumcode steht nicht im Spiel');
        assert.equal((await p.locator('#vsBar .vs-mid').innerText()).replace(/\s+/g, '').toLowerCase().includes('runde1'), true, 'Leiste zeigt nur „Runde 1“');
        assert.equal(await p.evaluate(() => document.querySelector('[data-geo-mock-pano]').dataset.lock), 'yes', 'NMPZ aktiv');
        assert.equal(await p.evaluate(() => document.getElementById('pano').classList.contains('gg-pano-lock')), true, 'Straßenansicht gesperrt');
        assert.equal(await p.locator('#panoStart').isVisible(), false);
      }
      await clickMap(host.page, 0.45, 0.5); await host.page.click('#btnGuess');
      await guest.page.click('#mapToggle'); await guest.page.waitForTimeout(350);
      { const b = await guest.page.locator('#map').boundingBox(); await guest.page.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height * 0.5); await guest.page.waitForTimeout(100); await guest.page.click('#btnGuess'); }
      await waitPhase(host.page, 'result', 15000); await waitPhase(guest.page, 'result', 15000);
      assert.match(await host.page.locator('#duelHead .gg-next-note').innerText(), /Weiter in \d+ s/, 'Unbegrenzt: nach Runde 1 geht es automatisch weiter');
      await cdGone(host.page); await cdGone(guest.page);
      assert.equal(await host.page.locator('#roundValue').textContent(), '2');
      step('Duell ohne Rundenlimit + NMPZ: nur „Runde 1“, kein Raumcode im Spiel, Straßenansicht gesperrt, nächste Runde folgt');

      // Host geht → Gast wird Host; Gast verlässt per Zurück-Pfeil mit Rückfrage
      await host.page.evaluate(() => window.GeoOnline.leave()); await view(host.page, 'menu');
      await guest.page.waitForFunction(() => window.GeoOnline.isHost(), null, { timeout: 15000 });
      await confirmLeave(guest.page); await view(guest.page, 'menu');
      step('Host verlässt die Lobby → Gast wird Host; Verlassen über Zurück-Pfeil mit Rückfrage');
      await guest.ctx.close(); await host.ctx.close();
    } finally { for (const a of [H, Gst]) { try { await rpc('account_delete', { p_username: a.u, p_code: a.code }); } catch (_) {} } }
  }

  assert.deepEqual(errors, [], 'Browserfehler: ' + errors.join(' | '));
  console.log('GeoGuessr-UI OK');
} finally {
  await browser.close();
  if (server) server.kill();
}
