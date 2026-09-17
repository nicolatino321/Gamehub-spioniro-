import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const Engine = require('../games/sudoku/engine.js');
const baseUrl = process.argv[2] || process.env.SUDOKU_TEST_URL || 'http://127.0.0.1:3000';
const artifacts = new URL('../test-artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

for (const difficulty of Object.keys(Engine.profiles)) {
  const first = Engine.generate('ALPHA-CHECK', difficulty);
  const second = Engine.generate('ALPHA-CHECK', difficulty);
  assert.deepEqual(first, second, `${difficulty}: gleicher Seed muss dasselbe Rätsel liefern`);
  assert.equal(Engine.isValidSolution(first.solution), true, `${difficulty}: Lösung ist ungültig`);
  assert.equal(Engine.countSolutions(first.puzzle, 2), 1, `${difficulty}: Rätsel ist nicht eindeutig`);
  assert.ok(first.clues >= Engine.profiles[difficulty].clues, `${difficulty}: zu wenige Vorgaben`);
  assert.ok(first.clues <= Engine.profiles[difficulty].clues + 3, `${difficulty}: Zielzahl der Vorgaben verfehlt`);
  first.puzzle.forEach((value, index) => {
    if (value) assert.equal(value, first.solution[index], `${difficulty}: Vorgabe passt nicht zur Lösung`);
  });
}

assert.notDeepEqual(
  Engine.generate('ALPHA-CHECK', 'medium').puzzle,
  Engine.generate('OTHER-SEED', 'medium').puzzle,
  'Verschiedene Seeds sollten verschiedene Rätsel erzeugen'
);
assert.equal(Engine.dailySeed(new Date(2026, 8, 18), 'hard'), 'daily-20260918-hard');

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  const accountStub = `window.SpioniroAccount={getSnapshot:function(){return {role:'dev',display_name:'Test'};},isLoggedIn:function(){return false;},onChange:function(cb){cb(this.getSnapshot());return function(){};}};`;
  await page.route(/\/account\.js(?:\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: accountStub }));
  await page.route(/\/account-ui\.js(?:\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: 'window.SpioniroAccountUI={open:function(){}};' }));
  await page.route(/\/player-identity\.js(?:\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route(/\/beta-guard\.js(?:\?|$)/, route => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await page.route('https://unpkg.com/**', route => route.fulfill({ contentType: 'text/javascript', body: 'window.supabase={};' }));
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', route => route.abort());

  await page.goto(`${baseUrl}/games/sudoku/?seed=TEST-SEED&difficulty=medium`, { waitUntil: 'domcontentloaded' });
  await page.locator('#screenSetup').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#screenGame').isVisible(), false, 'Spiel ist vor Start sichtbar');
  assert.equal(await page.locator('.cell').count(), 81, 'Das Brett muss 81 Felder haben');
  assert.equal(await page.locator('[data-difficulty="medium"]').getAttribute('class'), 'active');
  assert.equal(await page.locator('#seedInput, #seedValue, #shareBtn, #hintBtn').count(), 0, 'Seed oder Hinweis ist noch sichtbar');
  await page.locator('.soc-launch').waitFor({ state: 'visible' });
  const socialParent = await page.locator('.soc-launch').evaluate(element => ({ parentClass: element.parentElement.className, parentId: element.parentElement.id }));
  assert.equal(await page.locator('.topbar-right .soc-launch').count(), 1, `Freunde-Anzeige fehlt oben rechts: ${JSON.stringify(socialParent)}`);
  await page.screenshot({ path: fileURLToPath(new URL('sudoku-setup.png', artifacts)), fullPage: true });
  await page.locator('#startGameBtn').click();
  await page.locator('#screenGame').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#screenSetup').isVisible(), false, 'Startansicht bleibt während des Spiels sichtbar');
  const move = await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('spioniroSudokuStateV1'));
    let index = -1;
    let duplicate = 0;
    let nonConflictWrong = 0;
    for (let candidate = 0; candidate < 81; candidate++) {
      if (saved.puzzle[candidate]) continue;
      const rowStart = Math.floor(candidate / 9) * 9;
      const row = saved.entries.slice(rowStart, rowStart + 9);
      const possibleWrong = [1,2,3,4,5,6,7,8,9].find(value => !row.includes(value) && value !== saved.solution[candidate]);
      const existing = row.find(Boolean);
      if (existing && possibleWrong) {
        index = candidate;
        duplicate = existing;
        nonConflictWrong = possibleWrong;
        break;
      }
    }
    const correct = saved.solution[index];
    const rowStart = Math.floor(index / 9) * 9;
    const duplicateIndex = rowStart + saved.entries.slice(rowStart, rowStart + 9).findIndex(value => value === duplicate);
    return { index, correct, duplicate, duplicateIndex, nonConflictWrong };
  });

  await page.locator('.cell').nth(move.index).click();
  await page.locator('#notesBtn').click();
  await page.locator(`.number[data-number="${move.duplicate}"]`).click();
  assert.equal(await page.locator('.cell').nth(move.index).locator('.notes').count(), 1, 'Notizen werden nicht angezeigt');
  await page.locator('#undoBtn').click();
  await page.locator('#notesBtn').click();
  await page.locator(`.number[data-number="${move.duplicate}"]`).click();
  assert.equal(await page.locator('.cell').nth(move.index).evaluate(el => el.classList.contains('conflict')), true, 'Doppelte Zahl wird nicht markiert');
  assert.equal(await page.locator('.cell').nth(move.duplicateIndex).evaluate(el => el.classList.contains('conflict')), true, 'Vorhandene doppelte Zahl wird nicht markiert');
  await page.locator(`.number[data-number="${move.nonConflictWrong}"]`).click();
  assert.equal(await page.locator('.cell').nth(move.index).evaluate(el => el.classList.contains('conflict')), false, 'Nicht doppelte falsche Zahl wird als Fehler verraten');
  await page.locator(`.number[data-number="${move.correct}"]`).click();
  assert.equal(await page.locator('.cell').nth(move.index).evaluate(el => el.classList.contains('conflict')), false, 'Korrekte Zahl bleibt als Konflikt markiert');
  assert.equal(await page.locator('#mistakeValue').count(), 0, 'Fehlerzähler ist noch sichtbar');

  await page.locator('#changeDifficultyBtn').click();
  await page.locator('#screenSetup').waitFor({ state: 'visible' });
  await page.locator('[data-difficulty="expert"]').click();
  await page.locator('#startGameBtn').click();
  await page.locator('#screenGame').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-difficulty="expert"]').getAttribute('class'), 'active');
  assert.equal(new URL(page.url()).search, '', 'Interner Seed darf nicht in der URL angezeigt werden');
  await page.screenshot({ path: fileURLToPath(new URL('sudoku-desktop.png', artifacts)), fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#screenSetup').waitFor({ state: 'visible' });
  await page.locator('#startGameBtn').click();
  await page.locator('#screenGame').waitFor({ state: 'visible' });
  const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(hasOverflow, false, 'Mobiles Layout hat horizontalen Überlauf');
  await page.screenshot({ path: fileURLToPath(new URL('sudoku-mobile.png', artifacts)), fullPage: true });
  await context.close();
} finally {
  await browser.close();
}

console.log('Sudoku-Generator und Oberfläche erfolgreich getestet.');
