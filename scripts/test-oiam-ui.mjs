// One in a Million im Browser – Abläufe und Darstellung gegen das echte Schema (PGlite statt Supabase).
//   npm run serve (Port 3000) · einmalig: npm i --no-save @electric-sql/pglite
//   node scripts/test-oiam-ui.mjs [http://127.0.0.1:3000] [--shots]   (--shots: Bilder nach test-artifacts/oiam/)
// Geprüft: Startmenü im Plattform-Design, Ankündigung vor der Uhr, ungültiger Versuch (Frage läuft weiter),
// Rechtschreibvorschlag mit Bestätigung, Wortfahrt (Kamera folgt, Tiefenanzeige zählt mit, Stufenlinien), Ergebniskarte,
// Neuladen mitten in der Frage (Timer läuft serverseitig weiter), Zeitablauf mit letztem Versuch, Ergebnisbildschirm,
// Smartphone (Touch), Mehrspieler mit gemeinsamer Lobby: gleiche Fragen, verborgene Antworten, eigene Wortfahrt,
// Rundenübersicht, Neuladen in der Runde, identischer Endstand, keine Seitenfehler. Realtime ist aus → Abgleich-Pfad.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { setupOiamDb } from './oiam-db.mjs';

const base = (process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3000').replace(/\/$/, '');
const shots = process.argv.includes('--shots');
// --sea: alles im Unterwasser-Design (Bilder nach test-artifacts/oiam/sea/)
const SEA = process.argv.includes('--sea');
const OUT = SEA ? 'test-artifacts/oiam/sea' : 'test-artifacts/oiam';
if (shots) mkdirSync(OUT, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m); } };
const shot = async (s, name) => { if (shots) await s.page.screenshot({ path: `${OUT}/${name}.png` }); };

const db = await setupOiamDb();
await db.exec(`insert into private.oiam_vague(question_id, key) values (1, 'sammelbegriff'), (2, 'sammelbegriff'), (3, 'sammelbegriff')`);
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const ACC = { anna: ['anna', 'ABCD', 'Anna'], ben: ['ben', 'BBBB', 'Ben'], cara: ['cara', 'CCCC', 'Cara'] };

const rpcLog = [];            // { fn, body } aller RPC-Antworten – prüft, dass Jackpot-Antworten erst nach dem Antippen kommen
function rpcHandler() {
  return async route => {
    const req = route.request(), url = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const m = url.pathname.match(/\/rest\/v1\/rpc\/(oiam_[a-z_]+)$/);
    if (!m) return route.fulfill({ status: 404, headers: cors, contentType: 'application/json', body: JSON.stringify({ message: 'Im Test nicht nachgebaut' }) });
    const args = JSON.parse(req.postData() || '{}'), keys = Object.keys(args);
    if (!keys.every(k => /^p_[a-z_]+$/.test(k))) return route.fulfill({ status: 400, headers: cors, body: '{}' });
    const vals = keys.map(k => (args[k] === null ? null : typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]));
    try {
      const r = (await db.query(`select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals)).rows[0].r;
      rpcLog.push({ fn: m[1], body: JSON.stringify(r ?? null) });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(r ?? null) });
    } catch (e) {
      return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: e.message }) });
    }
  };
}
async function open(vp, who, path = '/games/one-in-a-million/') {
  const touch = !!vp.touch;
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1, serviceWorkers: 'block' });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // Beta-Sperre: Mechanik im Test ohne Rollenkonto
  if (process.env.OIAM_DEBUG) await ctx.addInitScript(() => { window.addEventListener('beforeunload', () => console.log('UNLOAD ' + (document.activeElement && (document.activeElement.id || document.activeElement.tagName)) + ' ' + new Error().stack)); window.addEventListener('submit', e => console.log('UNLOAD-SUBMIT ' + e.target.id + ' ' + e.defaultPrevented), true); });
  if (SEA) await ctx.addInitScript(() => { try { localStorage.setItem('oiam-prefs', JSON.stringify({ theme: 'sea' })); } catch (_) {} });
  await ctx.addInitScript(acc => {
    try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {}
    if (!acc) return;
    let real;
    Object.defineProperty(window, 'SpioniroAccount', { configurable: true, get() { return real; }, set(v) {
      real = v; if (!v) return;
      v.isLoggedIn = () => true; v.getUsername = () => acc[0]; v.getCode = () => acc[1]; v.getDisplayName = () => acc[2];
    } });
  }, who ? ACC[who] : null);
  await ctx.route(/api\.spioniro\.de/, rpcHandler());
  try { await ctx.routeWebSocket(/api\.spioniro\.de/, ws => ws.close()); } catch (_) {}
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  if (process.env.OIAM_DEBUG) { page.on('framenavigated', fr => { if (fr === page.mainFrame()) console.log('    NAV ' + fr.url()); }); page.on('console', c => { if (/UNLOAD/.test(c.text())) console.log('    ' + c.text().slice(0, 900)); }); page.on('console', c => { if (c.type() === 'error') console.log('    CONSOLE ' + c.text().slice(0, 200)); }); }
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__oiam && window.__oiam.world, null, { timeout: 20000 });
  return { ctx, page, errors, who };
}
const vis = (s, sel) => s.page.locator(sel).isVisible();
const waitVis = (s, sel, timeout = 20000) => s.page.locator(sel).waitFor({ state: 'visible', timeout });
const phase = s => s.page.evaluate(() => window.__oiam.phase);
const waitPhase = (s, ph, timeout = 20000) => s.page.waitForFunction(p => window.__oiam.phase === p, ph, { timeout });
const prompt = s => s.page.locator('.wq:not(.gone) .wq-prompt').last().innerText();
async function send(s, text) {
  await s.page.fill('#answerInput', text);
  await s.page.click('#answerSend');
}
// Antworten der Testfragen (scripts/oiam-db.mjs): [häufig, Tippfehler → Vorschlag, selten]
const SOL = {
  'Nenne ein Land in Europa.': { common: 'Deutschland', typo: 'Deutschlnd', fix: 'Deutschland', rare: 'San Marino' },
  'Nenne eine Hunderasse.': { common: 'Mops', typo: 'Dakcel', fix: 'Dackel', rare: 'Xoloitzcuintle' },
  'Nenne eine Obstsorte.': { common: 'Banane', typo: 'Erdbere', fix: 'Erdbeere', rare: 'Durian' },
};

try {
  // ── 1. Endlos als Gast (Desktop) ───────────────────────────────────────
  console.log('Solo (Endlos, Gast, Desktop):');
  const s = await open({ width: 1280, height: 800 }, null);
  await waitVis(s, '#smEndless');
  ok(await vis(s, '#smDaily') && await vis(s, '#smCreate') && await vis(s, '#smCode'), 'Startmenü der Plattform: Daily, Endlos, Lobby erstellen, Code');
  ok(await s.page.locator('#tierLegend li').count() === 6, 'Legende mit sechs Stufen');
  ok(await s.page.locator('.sm-card').count() === 1 && await s.page.locator('#backLink').isVisible() && !(await s.page.locator('#hud').isVisible()), 'gemeinsame Startkarte und Kopfzeile wie bei den anderen Spielen');
  await s.page.waitForTimeout(700);
  await shot(s, 'menu-desktop');
  await s.page.click('#smEndless');
  await waitVis(s, '.wq-prompt');
  await waitVis(s, '#answer');
  ok(await s.page.locator('#answerInput').isDisabled(), 'Ankündigung: Frage steht, Eingabe noch gesperrt („Die Uhr startet in …“)');
  ok(/Uhr startet|Gleich/.test(await s.page.locator('.wq:not(.gone) .wq-hint').last().innerText()), 'Hinweis zur Ankündigung sichtbar');
  await shot(s, 'question-preview');
  await waitPhase(s, 'answer', 8000);
  const p1 = await prompt(s), sol1 = SOL[p1];
  ok(!!sol1, 'Frage aus dem Katalog: ' + p1);
  ok(await s.page.locator('#answerInput').isEnabled(), 'Uhr läuft, Eingabe aktiv');
  const t0 = Number(await s.page.locator('#timerNum').innerText());
  await send(s, 'völlig falsch xyz');
  await s.page.waitForFunction(() => /kennen wir nicht/.test(document.getElementById('answerMsg').textContent), null, { timeout: 8000 });
  ok(await phase(s) === 'answer' && await s.page.locator('#answerInput').isEnabled(), 'ungültige Antwort: kurzer Hinweis, Frage läuft weiter, Feld bleibt aktiv');
  await shot(s, 'reject');
  await send(s, 'Sammelbegriff');
  await s.page.waitForFunction(() => document.getElementById('answerMsg').classList.contains('is-vague'), null, { timeout: 8000 });
  ok(/zu ungenau/.test(await s.page.locator('#answerMsg').innerText()) && await phase(s) === 'answer' && await s.page.locator('#answerInput').isEnabled(),
    '„Zu ungenau“ bei einem Sammelbegriff – nicht gewertet, Frage läuft weiter');
  await shot(s, 'vague');
  await send(s, sol1.typo);
  await s.page.waitForFunction(() => document.getElementById('answerMsg').classList.contains('is-suggest'), null, { timeout: 8000 });
  const sug = await s.page.locator('#answerMsg').innerText();
  ok(sug.includes(sol1.fix) && await s.page.locator('#answerInput').inputValue() === sol1.typo, `Vorschlag „${sol1.fix}“ – Eingabe bleibt unverändert`);
  ok(await phase(s) === 'answer', 'Vorschlag wird nicht automatisch gewertet');
  const t1 = Number(await s.page.locator('#timerNum').innerText());
  ok(t1 <= t0, `Timer läuft weiter (nicht zurückgesetzt): ${t0} → ${t1}`);
  await shot(s, 'suggest');
  await s.page.press('#answerInput', 'Enter');                 // bestätigen
  await s.page.waitForSelector('.ww', { timeout: 8000 });
  ok(await s.page.locator('.wt').count() === 6, 'Stufenlinien erscheinen beim Absinken');
  const samples = [];
  for (let i = 0; i < 6; i++) {
    samples.push(await s.page.evaluate(() => { const c = document.querySelector('.ww'); const r = c && c.getBoundingClientRect(); return { cam: window.__oiam.world.cam, y: r ? r.top : -1, hud: document.getElementById('hudDepth').textContent }; }));
    if (i === 2) await shot(s, 'sink-mid');
    await s.page.waitForTimeout(300);
  }
  const camUp = samples[samples.length - 1].cam > samples[0].cam + 20;
  const ys = samples.map(x => x.y).filter(y => y > 0), ySpread = Math.max(...ys) - Math.min(...ys);
  ok(camUp, `Kamera folgt dem Wort nach unten (${Math.round(samples[0].cam)} → ${Math.round(samples[samples.length - 1].cam)} m)`);
  ok(ySpread < 160, `Wort bleibt im Bild (Bildschirmposition schwankt um ${Math.round(ySpread)} px)`);
  ok(new Set(samples.map(x => x.hud)).size >= 3, 'Tiefenanzeige zählt synchron mit: ' + samples.map(x => x.hud).join(' → '));
  await waitVis(s, '#landed', 8000);
  const landed = await s.page.locator('#landed').innerText();
  ok(/\+\d/.test(landed) && landed.includes(sol1.fix), 'Ergebniskarte: Stufe, Antwort, Meter – ' + landed.replace(/\s+/g, ' '));
  await shot(s, 'landed');
  ok(await s.page.locator('#landed .jp-btn').count() === 0, 'Ergebniskarte: noch kein „One in a Million aufdecken“ (erst am Ende)');
  const d1 = await s.page.evaluate(() => window.__oiam.run.depth);
  ok(d1 > 0, `verbindliche Tiefe vom Server: ${d1} m`);
  await s.page.click('#landedNext');
  await waitPhase(s, 'answer', 10000);
  const p2 = await prompt(s);
  ok(p2 !== p1, 'nächste Frage ist eine andere');
  const deadline = await s.page.evaluate(() => window.__oiam.run.q.deadline);
  await send(s, 'nochmal falsch');
  await s.page.waitForTimeout(600);
  await s.page.reload({ waitUntil: 'domcontentloaded' });
  await s.page.waitForFunction(() => window.__oiam && window.__oiam.mode === 'solo', null, { timeout: 20000 });
  await waitPhase(s, 'answer', 10000);
  ok(await prompt(s) === p2 && await s.page.evaluate(() => window.__oiam.run.q.deadline) === deadline, 'Neuladen mitten in der Frage: gleiche Frage, Timer läuft serverseitig weiter');
  ok(Math.round(await s.page.evaluate(() => window.__oiam.run.depth)) === d1, 'bestätigte Tiefe bleibt nach dem Neuladen erhalten');
  await send(s, SOL[p2].rare);
  await waitVis(s, '#landed', 12000);
  ok(/One in a Million|Tiefgang|Selten/.test(await s.page.locator('#landedTier').innerText()), 'seltene Antwort sinkt tief: ' + await s.page.locator('#landedTier').innerText());
  await s.page.click('#landedNext');
  await waitPhase(s, 'answer', 10000);
  await send(s, 'Quatschantwort');
  await s.page.waitForFunction(() => /kennen wir nicht/.test(document.getElementById('answerMsg').textContent), null, { timeout: 8000 });
  console.log('    (warte auf Zeitablauf …)');
  await waitVis(s, '#landed', 40000);
  const miss = await s.page.locator('#landed').innerText();
  ok(/Nichts gefunden/.test(miss) && /Quatschantwort/.test(miss) && /\+0 m/.test(miss), 'Zeit abgelaufen: „Nichts gefunden“ mit letztem Versuch, 0 m');
  await shot(s, 'timeout');
  await s.page.click('#landedNext');
  await waitVis(s, '#scrFinal', 15000);
  await s.page.waitForTimeout(1600);
  ok(/\d/.test(await s.page.locator('#finalDepth').innerText()) && await s.page.locator('#finalReview li').count() === 3, 'Ergebnis: Gesamttiefe und alle Fragen');
  ok(await s.page.locator('#finalChart svg circle').count() === 3, 'Diagramm: Strecke je Frage');
  ok(await s.page.locator('[data-appeal]').count() === 1, 'Einspruch zum letzten nicht erkannten Versuch möglich');
  ok(await s.page.locator('#finalReview .jp-btn').count() === 3 && await s.page.locator('#finalReview .jp-card').count() === 0, 'Ende: je Frage ein Knopf „One in a Million aufdecken“');
  ok(!rpcLog.some(x => /"reason"/.test(x.body)), 'vor dem Antippen: keine Jackpot-Antwort im Netzverkehr (' + rpcLog.length + ' Server-Antworten geprüft)');
  await s.page.locator('#finalReview .jp-btn').nth(2).click();          // Frage 3: Zeit abgelaufen, nichts gefunden
  await waitVis(s, '#finalReview .jp-card', 8000);
  const jpTxt = (await s.page.locator('#finalReview .jp-card').first().innerText()).replace(/\s+/g, ' ');
  ok(rpcLog.some(x => x.fn === 'oiam_run_jackpot') && /^One in a Million \S/i.test(jpTxt) && !/Redaktionelle|Automatisch|Bekanntheitsdaten/.test(jpTxt), 'aufgedeckt (auch ohne Treffer): „One in a Million“ und die Antwort, Erklärung nur wenn vorhanden – ' + jpTxt.slice(0, 140));
  await s.page.locator('#finalReview .jp-card').first().scrollIntoViewIfNeeded(); await s.page.waitForTimeout(500); await shot(s, 'jackpot');
  ok((await s.page.locator('#finalReview').innerText()).includes('Naheliegend'), 'Beispiele naheliegender und seltener Antworten');
  await shot(s, 'final-desktop');
  ok(await s.page.locator('#hudDots i.done').count() === 3, 'Fragenstreifen: jede Frage mit Stufenfarbe und Metern');
  await s.page.click('#finalAgain');
  await waitVis(s, '#answer', 20000);
  await s.page.waitForTimeout(800);
  ok(await s.page.locator('#wl .ww, #wl .wtr').count() === 0 && await s.page.locator('#hudDots i.done').count() === 0,
    'neues Match: keine alten Antworten in der Welt, Streifen leer');
  ok(s.errors.length === 0, 'keine Seitenfehler (Solo) ' + s.errors.join(' | '));
  await s.ctx.close();

  // ── 2. Daily mit Konto auf dem Smartphone ──────────────────────────────
  console.log('Daily (Konto, Smartphone):');
  const m = await open({ width: 390, height: 844, touch: true }, 'anna');
  await waitVis(m, '#smDaily');
  const fits = await m.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(fits, 'Startmenü passt in die Breite (kein seitliches Scrollen)');
  await m.page.waitForTimeout(700);
  await shot(m, 'menu-phone');
  await m.page.tap('#smDaily');
  await waitPhase(m, 'answer', 15000);
  const pm = await prompt(m);
  const box = await m.page.locator('#answer').boundingBox(), card = await m.page.locator('.wq:not(.gone) .wq-card').last().boundingBox();
  ok(box && box.y + box.height <= 844 && card && card.y >= 0 && card.y + card.height < box.y, 'Smartphone: Fragekarte oben, Antwortfeld unten, nichts verdeckt');
  await shot(m, 'question-phone');
  await m.page.tap('#answerInput');
  await m.page.fill('#answerInput', SOL[pm].typo);
  await m.page.tap('#answerSend');
  await m.page.waitForFunction(() => document.getElementById('answerMsg').classList.contains('is-suggest'), null, { timeout: 8000 });
  await shot(m, 'suggest-phone');
  await m.page.tap('#answerSend');                              // Bestätigen per Tippen
  await waitVis(m, '#landed', 12000);
  ok((await m.page.locator('#landed').innerText()).includes(SOL[pm].fix), 'Smartphone: Vorschlag per Tippen bestätigt und gewertet');
  await shot(m, 'landed-phone');
  // Daily zu Ende spielen → zuerst das Tagesergebnis (große Tiefe, eigene Antworten, Rangliste), dann „Auflösung ansehen“
  for (let i = 0; i < 5 && !(await vis(m, '#scrDaily')); i++) {
    if (await vis(m, '#landedNext')) await m.page.tap('#landedNext');
    if (await m.page.evaluate(() => window.__oiam.run && window.__oiam.run.status === 'done')) break;
    await waitPhase(m, 'answer', 15000);
    await send(m, SOL[await prompt(m)].common);
    await waitVis(m, '#landed', 15000);
  }
  await waitVis(m, '#scrDaily', 15000);
  await m.page.waitForSelector('#dailyList .d-row', { timeout: 10000 });
  ok(await vis(m, '#dailyHero') && /\d/.test(await m.page.locator('#dailyDepth').innerText()) && /Platz 1 von 1/.test(await m.page.locator('#dailySub').innerText())
    && await m.page.locator('#dailyMineList .dm-row').count() === 3 && await m.page.locator('#dailyList .d-row.me .d-ans').count() === 0,
    'nach der Daily: Tagesergebnis mit großer Tiefe, Platz, eigenen Antworten oben und schlanker Rangliste');
  ok(await m.page.locator('#dailyList .d-row.me .d-bar i').count() === 3 && await m.page.locator('#dailyList .d-row.me .d-you').count() === 1,
    'Tiefenbalken in Stufenfarben und „Du“-Marke wie bei Wordle');
  await shot(m, 'daily-board-phone');
  await m.page.tap('#dailyMine');
  await waitVis(m, '#scrFinal', 10000);
  ok(await m.page.locator('#finalReview li').count() === 3 && await vis(m, '#finalBoard'), '„Auflösung ansehen“: ausführliche Ansicht, zurück zur Rangliste möglich');
  await m.page.tap('#finalBoard');
  await waitVis(m, '#scrDaily', 8000);
  await m.page.reload({ waitUntil: 'domcontentloaded' });
  await m.page.waitForFunction(() => window.__oiam && window.__oiam.world, null, { timeout: 20000 });
  await waitVis(m, '#smDaily');
  await m.page.waitForFunction(() => /Rangliste/.test(document.querySelector('#smDaily').textContent), null, { timeout: 10000 });
  const tDaily = Date.now();
  await m.page.tap('#smDaily');
  await waitVis(m, '#scrDaily', 5000);
  await m.page.waitForSelector('#dailyList .d-row.me', { timeout: 5000 });
  const msDaily = Date.now() - tDaily;
  ok(msDaily < 1500, `Daily erneut antippen: Rangliste sofort da (${msDaily} ms), keine Auftauch-Animation`);
  ok(m.errors.length === 0, 'keine Seitenfehler (Smartphone) ' + m.errors.join(' | '));
  await m.ctx.close();

  // ── 3. Mehrspieler: Desktop (Host) + Smartphone ────────────────────────
  console.log('Mehrspieler (gemeinsame Lobby):');
  const a = await open({ width: 1280, height: 800 }, 'anna');
  await waitVis(a, '#smCreate');
  await a.page.click('#smCreate');
  await waitVis(a, '#lobby .room-code');
  const code = (await a.page.locator('#lobby .room-code').innerText()).trim();
  ok(/^[A-Z2-9]{6}$/.test(code), 'Lobby mit Raumcode ' + code);
  ok(await a.page.locator('#lobby .stepper').count() === 1 && await a.page.locator('#lobby [data-chips] .chip').count() === 3, 'nur nötige Einstellungen: Fragen und Antwortzeit');
  const b = await open({ width: 390, height: 844, touch: true }, 'ben', '/games/one-in-a-million/?join=' + code);
  await waitVis(b, '#lobby .lobby-list');
  await a.page.waitForFunction(() => document.querySelectorAll('#lobby .lobby-list li').length === 2, null, { timeout: 15000 });
  ok(await a.page.locator('#lobby .tag--host').count() === 1, 'Spielerliste mit Host-Kennzeichnung');
  await a.page.click('#lobby [data-step][data-dir="-1"]');
  await a.page.waitForTimeout(600);
  await shot(a, 'lobby-desktop'); await shot(b, 'lobby-phone');
  await a.page.click('#lobby [data-r="start"]');
  await Promise.all([waitPhase(a, 'answer', 15000), waitPhase(b, 'answer', 15000)]);
  const pa = await prompt(a), pb = await prompt(b);
  ok(pa === pb, 'beide sehen dieselbe Frage: ' + pa);
  await send(b, 'falsch falsch');
  await b.page.waitForFunction(() => /kennen wir nicht/.test(document.getElementById('answerMsg').textContent), null, { timeout: 8000 });
  ok(await phase(b) === 'answer', 'Mehrspieler: ungültiger Versuch beendet die Runde nicht');
  await send(b, SOL[pb].rare);
  await b.page.waitForSelector('.ww', { timeout: 8000 });
  ok(true, 'eigenes Wort sinkt sofort (Smartphone)');
  await b.page.waitForTimeout(800);
  ok(!(await a.page.locator('#round').isVisible()) && !(await a.page.evaluate(t => document.body.innerText.includes(t), SOL[pb].rare)), 'Antwort der anderen bleibt verborgen');
  await shot(b, 'mp-sink-phone');
  await send(a, SOL[pa].common);
  await waitVis(a, '#round', 20000); await waitVis(b, '#round', 20000);
  const ra = await a.page.locator('#roundList').innerText(), rb = await b.page.locator('#roundList').innerText();
  ok(ra === rb && ra.includes(SOL[pa].rare) && ra.includes(SOL[pa].common), 'Rundenübersicht bei allen gleich, mit allen Antworten');
  ok(await a.page.locator('.jp-btn').count() === 0 && await b.page.locator('.jp-btn').count() === 0, 'Mehrspieler: in der Rundenübersicht noch kein Aufdecken (erst am Ende)');
  await shot(a, 'mp-round-desktop'); await shot(b, 'mp-round-phone');
  await Promise.all([waitPhase(a, 'answer', 20000), waitPhase(b, 'answer', 20000)]);
  ok(await prompt(a) === await prompt(b), 'Runde 2: wieder dieselbe Frage');
  await b.page.reload({ waitUntil: 'domcontentloaded' });
  await waitPhase(b, 'answer', 20000);
  ok(await prompt(b) === await prompt(a), 'Neuladen in der Runde: zurück in derselben Frage');
  const p2a = await prompt(a);
  await send(a, SOL[p2a].typo);
  await a.page.waitForFunction(() => document.getElementById('answerMsg').classList.contains('is-suggest'), null, { timeout: 8000 });
  await a.page.press('#answerInput', 'Enter');
  await send(b, SOL[p2a].common);
  await waitVis(a, '#round', 20000);
  await Promise.all([waitPhase(a, 'answer', 25000), waitPhase(b, 'answer', 25000)]);
  for (let r = 0; r < 4; r++) {
    if (await a.page.evaluate(() => window.__oiam.view.state.phase) !== 'question') break;
    const pr = await prompt(a);
    await send(a, SOL[pr] ? SOL[pr].rare : 'x'); await send(b, SOL[pr] ? SOL[pr].common : 'x');
    await a.page.waitForFunction(() => ['reveal', 'final'].includes(window.__oiam.view.state.phase), null, { timeout: 30000 });
    await a.page.waitForFunction(() => window.__oiam.view.state.phase !== 'reveal', null, { timeout: 30000 });
  }
  await waitVis(a, '#scrFinal', 30000); await waitVis(b, '#scrFinal', 30000);
  await a.page.waitForTimeout(1500);
  const fa = await a.page.locator('#finalRank').innerText(), fb = await b.page.locator('#finalRank').innerText();
  ok(fa === fb && fa.length > 0, 'Endstand bei allen identisch');
  ok(/Revanche/.test(await a.page.locator('#finalAgain').innerText()) && await b.page.locator('#finalAgain').isDisabled(), 'Revanche nur für den Host');
  await b.page.waitForFunction(() => document.querySelectorAll('#finalReview .jp-btn').length > 0, null, { timeout: 10000 });
  await b.page.locator('#finalReview .jp-btn').first().tap();
  await waitVis(b, '#finalReview .jp-card', 8000);
  ok(/Gefunden von|niemand/.test(await b.page.locator('#finalReview .jp-card').first().innerText()), 'Mehrspieler, Endstand: aufgedeckt, mit Angabe, wer sie gefunden hat');
  await b.page.locator('#finalReview .jp-card').first().scrollIntoViewIfNeeded(); await b.page.waitForTimeout(500); await shot(b, 'mp-jackpot-phone');
  await shot(a, 'mp-final-desktop'); await shot(b, 'mp-final-phone');
  ok(a.errors.length === 0 && b.errors.length === 0, 'keine Seitenfehler (Mehrspieler) ' + a.errors.concat(b.errors).join(' | '));
  await a.ctx.close(); await b.ctx.close();
} catch (e) {
  failures++; console.log('  ✗ Abbruch: ' + (e && e.stack || e));
} finally {
  await browser.close();
}
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden${failures ? ` – ${failures} fehlgeschlagen` : ''}.`);
process.exitCode = failures ? 1 : 0;
