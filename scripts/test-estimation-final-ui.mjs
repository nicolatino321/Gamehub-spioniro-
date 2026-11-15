// Schätzfragen: Endstand (Podium, Hochzählen, Rangliste), Auflösung (Punkte, × daneben) und Freunde-Bestenliste ohne Backend – nutzt den Vorschau-Hook previewFinal (nur localhost).
// Startet einen eigenen Server auf Port 3102. Aufruf: node scripts/test-estimation-final-ui.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = Number(process.env.EST_FINAL_PORT || 3102), base = `http://127.0.0.1:${PORT}`;
const server = spawn(process.execPath, [new URL('./serve-local.mjs', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), String(PORT)], { stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { await fetch(base + '/games/estimation/'); break; } catch (_) { await new Promise(r => setTimeout(r, 100)); } }
const browser = await chromium.launch();
const step = m => console.log('✓ ' + m);
const errors = [];
const PEOPLE = [{ player_id: 'a', player_name: 'Anna', avatar: 'fox' }, { player_id: 'b', player_name: 'Ben', avatar: 'panda' }, { player_id: 'c', player_name: 'Cara', avatar: 'frog' }, { player_id: 'd', player_name: 'Dan', avatar: '' }];
async function open(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', reducedMotion: opts.reduce ? 'reduce' : 'no-preference' });
  await ctx.addInitScript(() => { try { localStorage.setItem('sp-est-id', 'a'); } catch (_) {} });
  await ctx.route(/\/rest\/v1\//, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/estimation/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__estimation && window.SpioniroIcons, null, { timeout: 15000 });
  return { ctx, page };
}
try {
  {
    const { ctx, page } = await open({ width: 390, height: 844 });
    await page.evaluate(p => window.__estimation.previewFinal(p, { a: 300, b: 240, c: 180, d: 90 }, false), PEOPLE);
    assert.equal(await page.locator('#final').isVisible(), true);
    assert.equal(await page.locator('#finalPodium .est-pod').count(), 3, 'Podium mit 3 Plätzen');
    const names = (await page.locator('#finalPodium .est-pod .est-pod-name').allInnerTexts()).map(x => x.replace(' · Du', '').trim());
    assert.deepEqual(names, ['Anna', 'Ben', 'Cara']);
    assert.equal(await page.locator('#finalPodium .est-pod--1 .est-crown').count(), 1, 'Krone beim Sieger');
    assert.match(await page.locator('#finalLine').innerText(), /Anna gewinnt mit 300 Punkten/);
    assert.equal(await page.locator('#finalBoard .result-row').count(), 4, 'Rangliste mit allen vier');
    assert.equal(await page.locator('#finalBoard .result-row.is-me').count(), 1);
    assert.equal(await page.locator('#finalAgain').isVisible(), false, 'Nur der Host startet neu');
    assert.equal(await page.locator('#finalWait').isVisible(), true);
    assert.equal(await page.locator('#finalLeave').isVisible(), true, 'Zur Startseite für alle');
    await page.waitForFunction(() => [...document.querySelectorAll('#finalPodium .cu')].map(e => e.textContent).join(',') === '300,240,180', null, { timeout: 6000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Überlauf am Handy');
    step('Endstand (Handy): Podium mit Krone, Sieger-Zeile, Punkte zählen hoch, Rangliste, „Zur Startseite“, kein Überlauf');
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ width: 1280, height: 800 });
    await page.evaluate(p => window.__estimation.previewFinal(p, { a: 240, b: 240, c: 180 }, true), PEOPLE.slice(0, 3));
    assert.match(await page.locator('#finalLine').innerText(), /Gleichstand an der Spitze: Anna & Ben/);
    assert.equal(await page.locator('#finalPodium .est-pod--1').count(), 2, 'Gleichstand teilt Platz 1');
    assert.equal(await page.locator('#finalAgain').isVisible(), true, 'Host sieht „Neue Partie“'); assert.equal(await page.locator('#finalWait').isVisible(), false);
    step('Endstand (Desktop, Host): Gleichstand teilt Platz 1, „Neue Partie“ nur für den Host');
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ width: 390, height: 844 }, { reduce: true });
    await page.evaluate(p => window.__estimation.previewFinal(p, { a: 120, b: 60 }, false), PEOPLE.slice(0, 2));
    assert.equal(await page.locator('#finalPodium .est-pod').count(), 2, 'Podium mit 2 Plätzen');
    assert.deepEqual(await page.locator('#finalPodium .cu').allInnerTexts(), ['120', '60'], 'Reduzierte Bewegung: sofort die Endwerte');
    step('Endstand (2 Spieler, reduzierte Bewegung): zwei Plätze, Punkte sofort sichtbar');
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ width: 390, height: 844 });
    // Auflösung: Punkte, Einordnung, × daneben
    await page.evaluate(() => window.__estimation.previewSolution({ title: 'Daily · Frage 1 aufgelöst', guess: 3200, answer: 1000, unit: 'Sterne', units: null, points: 74, solution: 'x', assumptions: 'y', sources: '', next: 'Weiter' }));
    assert.equal(await page.locator('#result').isVisible(), true);
    await page.waitForFunction(() => /^74 Punkte$/.test(document.getElementById('factor').textContent.trim()), null, { timeout: 4000 });
    assert.equal(await page.locator('#xOffNum').innerText(), '3,2×');
    assert.equal(await page.locator('#xOffText').innerText(), 'zu hoch');
    assert.equal(await page.locator('#xOff').getAttribute('data-kind'), 'high');
    assert.match(await page.locator('#scoreLabel').innerText(), /Gut · von 100/);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('scoreBar')).getPropertyValue('--w').trim()), '74%');
    assert.match(await page.locator('.score-hint').innerText(), /2× daneben = 85/);
    await page.evaluate(() => window.__estimation.previewSolution({ title: 'x', guess: 400, answer: 1000, unit: 'Sterne', points: 36, next: 'Weiter' }));
    assert.equal(await page.locator('#xOffText').innerText(), 'zu niedrig'); assert.equal(await page.locator('#xOffNum').innerText(), '2,5×');
    await page.evaluate(() => window.__estimation.previewSolution({ title: 'x', guess: 1000, answer: 1000, unit: 'Sterne', points: 100, next: 'Weiter' }));
    assert.equal(await page.locator('#xOff').getAttribute('data-kind'), 'hit'); assert.match(await page.locator('#scoreLabel').innerText(), /Volltreffer/);
    step('Auflösung: Punkte (zählen hoch), Balken, Einordnung und „× daneben“ mit Richtung (zu hoch / zu niedrig / genau richtig)');
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ width: 390, height: 844 });
    const row = (rank, name, pts, per, me) => ({ rank, user_id: 'u' + rank, username: name.toLowerCase(), display_name: name, avatar: 'fox', badges: [], points: pts, per, me: !!me });
    await page.evaluate(r => window.__estimation.previewFriends(r), { login: false, rows: [row(1, 'Ben', 270, [90, 95, 85]), row(2, 'Anna', 200, [70, 60, 70], true), row(3, 'Cara', 150, [50, 50, 50])], me: row(2, 'Anna', 200, [70, 60, 70], true), total: 3 });
    assert.equal(await page.locator('#dailyRanking .est-lb-row').count(), 3);
    assert.equal(await page.locator('#dailyRanking .est-lb-row.top1 .est-rank.medal').count(), 1, 'Medaille für Platz 1');
    assert.equal(await page.locator('#dailyRanking .est-lb-row.me').count(), 1);
    assert.match(await page.locator('#dailyRanking .est-lb-row.me').innerText(), /Du/);
    { const t1 = await page.locator('#dailyRanking .est-lb-row').first().innerText(); assert.ok(t1.includes('270') && t1.includes('90 · 95 · 85'), 'Punkte und Punkte je Frage: ' + t1); }
    assert.match(await page.locator('#dailyDone .daily-h3').innerText(), /Freunde/);
    await page.evaluate(() => window.__estimation.previewFriends({ login: true, rows: [] }));
    assert.equal(await page.locator('#dailyRanking [data-login]').count(), 1, 'Gast: Anmelden-Knopf');
    await page.evaluate(r => window.__estimation.previewFriends(r), { login: false, rows: [row(1, 'Anna', 200, [70, 60, 70], true)], me: row(1, 'Anna', 200, [70, 60, 70], true), total: 1 });
    assert.match(await page.locator('#dailyRanking .est-lb-note').innerText(), /keiner deiner Freunde/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Überlauf am Handy');
    step('Daily-Bestenliste: nur Freunde im Zeilen-Design (Medaille, Du-Marke, Punkte je Frage), Gast sieht Anmelden, Hinweis ohne Freunde');
    await ctx.close();
  }
  assert.deepEqual(errors, [], 'Browserfehler: ' + errors.join(' | '));
  console.log('Schätzfragen-Endstand OK');
} finally { await browser.close(); server.kill(); }
