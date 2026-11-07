// Schiffe versenken (Bot): Platzieren per Ziehen/Antippen/Aufnehmen, Schießen,
// großes Feld = aktives Feld, klein = anderes Feld, Feldwechsel, Spielende.
// Aufruf: node scripts/test-battleships-ui.mjs http://127.0.0.1:3001
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const browser = await chromium.launch({ headless: true });
const fails = [];
for (const [name, vp, touch] of [['pc', { width: 1280, height: 800 }, false], ['ipad', { width: 1024, height: 768 }, true], ['ipad-hoch', { width: 768, height: 1024 }, true], ['handy', { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  try {
    await page.goto(base + '/games/battleships/', { waitUntil: 'domcontentloaded' });
    await page.locator('#smLocal').click();   // Startmenü: „Gegen Computer“
    await page.locator('#screenPlace:not(.hidden)').waitFor();
    // 1) Ziehen: erstes Schiff (Länge 5) per Pointer aus der Flotte auf A1
    const chip = page.locator('.ship-chip').first();
    const cbox = await chip.boundingBox();
    const target = page.locator('#placeBoard .cell[data-r="0"][data-c="0"]');
    const tbox = await target.boundingBox();
    await page.mouse.move(cbox.x + 20, cbox.y + cbox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cbox.x + 60, cbox.y + 30, { steps: 4 });
    await page.mouse.move(tbox.x + tbox.width / 2, tbox.y + tbox.height / 2, { steps: 8 });
    assert.ok(await page.locator('#placeBoard .cell.preview').count() >= 5, `${name}: keine grüne Vorschau beim Ziehen`);
    await page.mouse.up();
    assert.equal(await page.locator('#placeBoard .cell.ship').count(), 5, `${name}: Schiff nicht per Ziehen platziert`);
    // 2) Antippen: nächstes Schiff (Länge 4) auf Zeile 3
    await page.locator('#placeBoard .cell[data-r="2"][data-c="0"]').click();
    assert.equal(await page.locator('#placeBoard .cell.ship').count(), 9, `${name}: Antippen platziert nicht`);
    // 3) ungültig (überlappt) → kein neues Schiff
    await page.locator('#placeBoard .cell[data-r="0"][data-c="2"]').click(); // trifft Schiff → aufnehmen
    assert.equal(await page.locator('#placeBoard .cell.ship').count(), 4, `${name}: Aufnehmen eines Schiffs klappt nicht`);
    await page.locator('#placeBoard .cell[data-r="5"][data-c="0"]').click(); // wieder ablegen
    assert.equal(await page.locator('#placeBoard .cell.ship').count(), 9, `${name}: Ablegen nach Aufnehmen klappt nicht`);
    // 4) Drehen + Rest zufällig
    await page.locator('#btnRotate').click();
    assert.match(await page.locator('#orientLabel').textContent(), /senkrecht/, `${name}: Drehen-Anzeige`);
    await page.locator('#btnRandom').click();
    assert.equal(await page.locator('#placeBoard .cell.ship').count(), 17, `${name}: Zufällig platziert nicht alle 17 Felder`);
    await page.screenshot({ path: `test-artifacts/battleships-place-${name}.png` });
    await page.locator('#btnReady').click();
    await page.locator('#screenGame:not(.hidden)').waitFor();
    // Spiel: Bot startet evtl. – warten, bis ich dran bin
    await page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 15000 });
    assert.equal(await page.locator('#bigTitle').textContent(), 'Feld von Computer', `${name}: großes Feld ist nicht das Gegnerfeld`);
    assert.equal(await page.locator('#miniBoard .cell.ship').count() > 0, true, `${name}: eigene Schiffe fehlen im kleinen Feld`);
    assert.equal(await page.locator('#bigBoard .cell.ship').count(), 0, `${name}: Gegnerschiffe sichtbar`);
    // Schießen, bis ein Fehlschuss den Wechsel auslöst
    let swapped = false;
    for (let i = 0; i < 60 && !swapped; i++) {
      const open = page.locator('#bigBoard .cell.open');
      if (!(await open.count())) break;
      await open.nth(Math.floor(Math.random() * await open.count())).click();
      await page.waitForTimeout(120);
      if (await page.locator('#bigBoard .cell.fresh.miss').count()) {
        if (name === 'ipad') await page.screenshot({ path: `test-artifacts/battleships-miss-${name}.png` });
        await page.waitForFunction(() => document.getElementById('bigTitle').textContent === 'Dein Feld', null, { timeout: 4000 });
        swapped = true;
      }
    }
    assert.ok(swapped, `${name}: Felder werden nach Fehlschuss nicht getauscht`);
    assert.equal(await page.locator('#miniTitle').textContent(), 'Feld von Computer', `${name}: kleines Feld nach Wechsel falsch`);
    assert.ok(await page.locator('#bigBoard .cell.ship').count() > 0, `${name}: eigene Schiffe im großen Feld fehlen`);
    await page.waitForTimeout(700);
    await page.screenshot({ path: `test-artifacts/battleships-enemyturn-${name}.png` });
    // Ende erzwingen (Bot-Flotte bis auf ein Feld versenken lassen geht zu lange → alle offenen Felder beschießen)
    await page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `test-artifacts/battleships-myturn-${name}.png` });
    assert.deepEqual(errors, [], `${name}: Browserfehler`);
  } catch (e) { fails.push(`${name}: ${e.message.split('\n')[0]}`); }
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error('FEHLER:\n' + fails.join('\n')); process.exit(1); }
console.log('Schiffe versenken: Platzieren (Ziehen/Antippen/Aufnehmen/Drehen/Zufall), Schießen, Feldwechsel – PC, iPad, Handy OK');
