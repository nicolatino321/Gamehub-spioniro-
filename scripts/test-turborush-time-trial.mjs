import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const source = readFileSync(new URL('../games/turborush/time-trial.js', import.meta.url), 'utf8');
const gameSource = readFileSync(new URL('../games/turborush/game.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../games/turborush/index.html', import.meta.url), 'utf8');
const context = { window: {} };
runInNewContext(source, context);
const api = context.window.TurboTimeTrial;

const date = new Date('2026-09-18T18:30:00Z');
assert.equal(api.periodKey('daily', date), '2026-09-18');
assert.equal(api.periodKey('weekly', date), '2026-09-14');
assert.equal(api.challenge('daily', date).seed, api.seedFor('daily', '2026-09-18'));
assert.notEqual(api.challenge('daily', date).seed, api.challenge('weekly', date).seed);
assert.notEqual(api.seedFor('daily', '2026-09-18'), 0, 'Versionierter Seed darf nicht leer sein');
assert.equal(api.challenge('daily', date).difficulty, 2, 'Daily muss immer Schwer sein');
assert.equal(api.challenge('weekly', date).difficulty, 3, 'Weekly muss immer Extrem sein');
assert.equal(api.challenge('daily', date).difficultyLabel, 'Schwer');
assert.equal(api.challenge('weekly', date).difficultyLabel, 'Extrem');
assert.equal(api.challenge('daily', date).trackType, 'classic');
assert.equal(api.challenge('daily', date).laps, 3, 'Daily muss drei Runden haben');
assert.equal(api.challenge('weekly', date).laps, 3, 'Weekly muss drei Runden haben');
assert.match(gameSource, /trackData\.laps\s*=\s*timeTrialChallenge\?\.laps\s*\|\|\s*3/);
assert.match(gameSource, /drawTimeTrialMap\(daily\)/);
assert.match(gameSource, /drawTimeTrialMap\(weekly\)/);
assert.match(htmlSource, /<h1 class="tt-title">TIME TRIAL<\/h1>/);
assert.doesNotMatch(htmlSource, /Eine Runde · gleiche Strecke/);
assert.match(htmlSource, /id="ttDailyMap"/);
assert.match(htmlSource, /id="ttWeeklyMap"/);
assert.match(htmlSource, /id="ttDailyDifficulty">Schwer/);
assert.match(htmlSource, /id="ttWeeklyDifficulty">Extrem/);

const baseUrl = process.argv[2];
if (baseUrl) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${baseUrl.replace(/\/$/, '')}/games/turborush/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#screenHome:not(.hidden)').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#btnTimeTrial').click();
    await page.locator('#screenTimeTrial:not(.hidden)').waitFor({ state: 'visible' });
    await assert.doesNotReject(() => page.getByRole('heading', { name: 'TIME TRIAL' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.getByRole('button', { name: 'Daily starten' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.getByRole('button', { name: 'Weekly starten' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttDailyDifficulty').waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttWeeklyDifficulty').waitFor({ state: 'visible' }));
    assert.equal(await page.locator('#ttDailyDifficulty').textContent(), 'Schwer');
    assert.equal(await page.locator('#ttWeeklyDifficulty').textContent(), 'Extrem');

    const previews = await page.evaluate(() => ['ttDailyMap', 'ttWeeklyMap'].map(id => {
      const canvas = document.getElementById(id);
      const ctx = canvas.getContext('2d');
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let nonEmpty = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) nonEmpty++;
      return { id, width: canvas.width, height: canvas.height, nonEmpty };
    }));
    previews.forEach(preview => {
      assert.ok(preview.width > 0 && preview.height > 0 && preview.nonEmpty > 1000, `${preview.id} wurde nicht gezeichnet`);
    });

    const liveChallenges = await page.evaluate(() => ({
      daily: window.TurboTimeTrial.challenge('daily'),
      weekly: window.TurboTimeTrial.challenge('weekly'),
    }));
    assert.equal(liveChallenges.daily.difficulty, 2);
    assert.equal(liveChallenges.weekly.difficulty, 3);
    assert.equal(liveChallenges.daily.laps, 3);
    assert.equal(liveChallenges.weekly.laps, 3);

    const artifacts = new URL('../test-artifacts/', import.meta.url);
    await mkdir(artifacts, { recursive: true });
    await page.screenshot({
      path: fileURLToPath(new URL('turborush-time-trial-menu.png', artifacts)),
      fullPage: false,
    });
  } finally {
    await browser.close();
  }
}

console.log('Turbo Rush time-trial tests: OK');
