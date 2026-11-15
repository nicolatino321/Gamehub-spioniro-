// Schätzfragen „Alleine spielen“ im Browser (Gast, echtes Backend aus env.js):
//   Menü → Alleine spielen → Einstellungen ohne Raumcode/Spielerliste → alle Fragen beantworten → Ergebnis mit Schnitt + jeder Frage
//   → Nochmal spielen → Beenden über den Pfeil mit Rückfrage. Startet einen eigenen Server auf Port 3107.
// Aufruf: node scripts/test-estimation-solo-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = Number(process.env.EST_SOLO_PORT || 3107), base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, [new URL('./serve-local.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), String(PORT)], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(base + '/games/estimation/'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
const browser = await chromium.launch();
const step = m => console.log('✓ ' + m);
const errors = [];
const run = Date.now().toString(36);
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  await ctx.addInitScript(id => { try { localStorage.setItem('sp-est-id', id); localStorage.setItem('spyUsername', 'SoloQA'); } catch (_) {} }, 'qa-est-soloui-' + run);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/estimation/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#smSolo', { timeout: 15000 });
  assert.match(await page.locator('#smSolo').innerText(), /Alleine spielen/);
  assert.ok(await page.locator('#smSolo').isVisible());
  await page.click('#smSolo');
  await page.waitForSelector('#onlineLobby:not(.hidden)', { timeout: 15000 });
  assert.equal(await page.locator('#lobbyTitle').innerText(), 'Alleine spielen');
  assert.equal(await page.locator('#codePanel').isVisible(), false, 'Kein Raumcode im Solo-Modus');
  assert.equal(await page.locator('#playersPanel').isVisible(), false, 'Keine Spielerliste im Solo-Modus');
  assert.equal(await page.locator('#lobbyStart').isEnabled(), true, 'Start ohne Mitspieler möglich');
  assert.equal(await page.locator('#lobbyStart').innerText(), 'Spiel starten');
  await page.click('#lobbyRounds [data-rounds="8"]');
  step('Solo-Lobby: kein Raumcode, keine Spielerliste, Start ohne Mitspieler, Einstellungen wählbar');

  await page.click('#lobbyStart');
  const rounds = 8, seen = new Set();
  for (let n = 1; n <= rounds; n++) {
    await page.waitForFunction(k => document.getElementById('play') && !document.getElementById('play').classList.contains('hidden') && new RegExp('Frage ' + k + ' von ' + 8).test(document.getElementById('roundLabel').textContent), n, { timeout: 20000 });
    assert.match(await page.locator('#roundLabel').innerText(), /Punkte/, 'Punktestand in der Kopfzeile');
    const q = (await page.locator('#question').innerText()).trim(); assert.ok(q.length > 5 && !seen.has(q), 'Frage doppelt: ' + q); seen.add(q);
    assert.equal(await page.locator('.side-panel').isVisible(), false, 'Keine Spielerleiste im Solo-Modus');
    await page.fill('#guess', String(1000 * n)); await page.click('#submitBtn');
    await page.waitForSelector('#result:not(.hidden)', { timeout: 15000 });
    assert.match(await page.locator('#resultTitle').innerText(), new RegExp('Frage ' + n + ' aufgelöst'));
    await page.waitForFunction(() => /Punkte/.test(document.getElementById('factor').textContent), null, { timeout: 5000 });
    assert.ok((await page.locator('#xOffText').innerText()).length > 0, '× daneben sichtbar');
    const nb = await page.locator('#nextBtn').innerText();
    assert.equal(nb.trim(), n < rounds ? 'Nächste Frage' : 'Zum Ergebnis');
    await page.click('#nextBtn');
  }
  await page.waitForSelector('#final:not(.hidden)', { timeout: 15000 });
  assert.match(await page.locator('#finalLine').innerText(), /Punkte in 8 Fragen · Ø \d+ pro Frage/);
  assert.equal(await page.locator('#finalBoard .result-row').count(), rounds, 'Jede Frage in der Übersicht');
  assert.equal(await page.locator('#finalBoard .xchip').count(), rounds, '× je Frage');
  assert.equal(await page.locator('#finalPodium .est-pod').count(), 0, 'Kein Podium allein');
  assert.equal((await page.locator('#finalAgain').innerText()).trim(), 'Nochmal spielen'); assert.equal(await page.locator('#finalAgain').isVisible(), true);
  assert.equal(await page.locator('#finalWait').isVisible(), false); assert.equal(await page.locator('#finalLeave').isVisible(), true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Überlauf am Handy');
  step('Solo-Partie: 8 verschiedene Fragen, jede Auflösung mit Punkten und × daneben, Ergebnis mit Schnitt und allen Fragen, kein Podium');

  await page.click('#finalAgain');
  await page.waitForFunction(() => /Frage 1 von 8/.test(document.getElementById('roundLabel').textContent) && /· 0 Punkte/.test(document.getElementById('roundLabel').textContent), null, { timeout: 20000 });
  step('Nochmal spielen: neue Partie mit Punktestand 0');

  await page.click('#backLink');
  await page.waitForSelector('.c-confirm, [role="alertdialog"], .c-modal.on, .c-dialog', { timeout: 5000 }).catch(() => {});
  const txt = await page.evaluate(() => document.body.innerText);
  assert.match(txt, /Spiel beenden\?/, 'Rückfrage beim Verlassen');
  await page.getByRole('button', { name: 'Beenden' }).click();
  await page.waitForSelector('#home:not(.hidden)', { timeout: 10000 });
  step('Beenden über den Pfeil: Rückfrage „Spiel beenden?“, zurück zum Menü');
  await ctx.close();
  assert.deepEqual(errors, [], 'Browserfehler: ' + errors.join(' | '));
  console.log('Schätzfragen-Solo-UI OK');
} finally { await browser.close(); server.kill(); }
