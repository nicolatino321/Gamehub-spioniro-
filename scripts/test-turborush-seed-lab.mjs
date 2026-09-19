import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';

const baseUrl = (process.argv[2] || 'http://127.0.0.1:4173').replace(/\/$/, '');
const browser = await chromium.launch({ headless: true });

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });
  await page.goto(`${baseUrl}/games/turborush/seed-lab.html`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__seedLab?.drive && window.TrackGen?.signature, null, { timeout: 15000 });

  const determinism = await page.evaluate(() => {
    const cfg = { seed: 0xcafe1234, difficulty: 2, length: 2, type: 'classic' };
    const a = window.__seedLab.buildTopology(cfg);
    const b = window.__seedLab.buildTopology(cfg);
    return {
      a: window.TrackGen.signature(a),
      b: window.TrackGen.signature(b),
      lengthA: a.graph.totalLength,
      lengthB: b.graph.totalLength,
      version: window.TrackGen.TRACK_VERSION,
    };
  });
  assert.equal(determinism.a, determinism.b, 'Gleiche Seed-Konfiguration braucht dieselbe Signatur');
  assert.equal(determinism.lengthA, determinism.lengthB, 'Gleiche Seed-Konfiguration braucht exakt dieselbe Länge');
  assert.equal(determinism.version, 17);

  await page.locator('.card .actions button').first().click();
  await page.locator('#driveOverlay.active').waitFor({ state: 'visible', timeout: 10000 }).catch(error => {
    throw new Error(`${error.message}\nBrowserfehler: ${browserErrors.join(' | ') || 'keine'}`);
  });
  await page.waitForTimeout(250);
  let hud = await page.locator('#driveHud').innerText();
  assert.match(hud, /Timer/);
  assert.match(hud, /Speed/);
  assert.match(hud, /Boost/);
  assert.match(hud, /Runde/);
  assert.match(hud, /Checkpoint-Test/i);
  assert.match(hud, /Online-Sync/i);

  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(950);
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(180);
  hud = await page.locator('#driveHud').innerText();
  assert.match(hud, /rückwärts/, 'Seed-Lab muss Rückwärtsfahrt im Sync-Test zeigen');
  const syncState = await page.evaluate(() => ({
    samples: window.__seedLab.drive.syncSamples.length,
    ghostVisible: window.__seedLab.drive.syncGhost.root.visible,
    speed: window.__seedLab.drive.carInstance.state.speed,
  }));
  assert.ok(syncState.samples > 2, '15-Hz-Sync-Samples fehlen');
  assert.equal(syncState.ghostVisible, true);
  assert.ok(syncState.speed < 0, 'Testauto fährt nicht rückwärts');

  await page.locator('#driveExit').click();
  await page.locator('#hudModeInput').selectOption('online');
  await page.locator('.card .actions button').first().click();
  await page.waitForTimeout(200);
  hud = await page.locator('#driveHud').innerText();
  assert.doesNotMatch(hud, /Timer/);
  assert.doesNotMatch(hud, /Speed/);
  assert.doesNotMatch(hud, /Boost/);
  assert.match(hud, /Platzierung/);
  assert.match(hud, /Runde/);

  const artifacts = new URL('../test-artifacts/', import.meta.url);
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({
    path: fileURLToPath(new URL('turborush-seed-lab-online.png', artifacts)),
    fullPage: false,
  });

  const errors = (await page.evaluate(() => window.__seedLab?.drive?.active)).valueOf();
  assert.equal(errors, true);
  assert.deepEqual(browserErrors, [], `Browser-Konsole enthält Fehler: ${browserErrors.join(' | ')}`);
} finally {
  await browser.close();
}

console.log('Turbo Rush Seed-Lab tests: OK');
