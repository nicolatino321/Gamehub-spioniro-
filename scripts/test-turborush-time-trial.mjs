import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const source = readFileSync(new URL('../games/turborush/time-trial.js', import.meta.url), 'utf8');
const gameSource = readFileSync(new URL('../games/turborush/game.js', import.meta.url), 'utf8');
const raceSource = readFileSync(new URL('../games/turborush/race.js', import.meta.url), 'utf8');
const multiplayerSource = readFileSync(new URL('../games/turborush/multiplayer.js', import.meta.url), 'utf8');
const htmlSource = readFileSync(new URL('../games/turborush/index.html', import.meta.url), 'utf8');
const schemaSource = readFileSync(new URL('../supabase/schema/30_turborush_time_trials.sql', import.meta.url), 'utf8');
const socialSchemaSource = readFileSync(new URL('../supabase/schema/05_social.sql', import.meta.url), 'utf8');
const socialSource = readFileSync(new URL('../social.js', import.meta.url), 'utf8');
const context = { window: {} };
runInNewContext(source, context);
const api = context.window.TurboTimeTrial;

const date = new Date('2026-09-18T18:30:00Z');
assert.equal(api.periodKey('daily', date), '2026-09-18');
assert.equal(api.periodKey('three_hour', date), '2026-09-18T18:00Z');
assert.equal(api.periodKey('weekly', date), '2026-09-14');
assert.equal(api.periodKey('three_hour', new Date('2026-09-18T20:59:59Z')), '2026-09-18T18:00Z');
assert.equal(api.periodKey('three_hour', new Date('2026-09-18T21:00:00Z')), '2026-09-18T21:00Z');
assert.equal(api.challenge('daily', date).seed, api.seedFor('daily', '2026-09-18'));
assert.equal(api.challenge('three_hour', date).seed, api.seedFor('three_hour', '2026-09-18T18:00Z'));
assert.notEqual(api.challenge('daily', date).seed, api.challenge('weekly', date).seed);
assert.notEqual(api.challenge('daily', date).seed, api.challenge('three_hour', date).seed);
assert.notEqual(api.seedFor('daily', '2026-09-18'), 0, 'Versionierter Seed darf nicht leer sein');
assert.equal(api.challenge('daily', date).difficulty, 2, 'Daily muss immer Schwer sein');
assert.equal(api.challenge('three_hour', date).difficulty, 2, '3 Stunden muss immer Schwer sein');
assert.equal(api.challenge('weekly', date).difficulty, 3, 'Weekly muss immer Extrem sein');
assert.equal(api.challenge('daily', date).difficultyLabel, 'Schwer');
assert.equal(api.challenge('weekly', date).difficultyLabel, 'Extrem');
assert.equal(api.challenge('daily', date).trackType, 'classic');
assert.equal(api.challenge('daily', date).laps, 3, 'Daily muss drei Runden haben');
assert.equal(api.challenge('three_hour', date).laps, 3, '3 Stunden muss drei Runden haben');
assert.equal(api.challenge('weekly', date).laps, 3, 'Weekly muss drei Runden haben');
assert.equal(api.challenge('daily', date).obstacleCount, 8);
assert.equal(api.challenge('three_hour', date).obstacleCount, 10);
assert.equal(api.challenge('weekly', date).obstacleCount, 12);
assert.match(gameSource, /trackData\.laps\s*=\s*timeTrialChallenge\?\.laps\s*\|\|\s*3/);
assert.match(gameSource, /drawTimeTrialMap\(daily\)/);
assert.match(gameSource, /drawTimeTrialMap\(threeHour\)/);
assert.match(gameSource, /drawTimeTrialMap\(weekly\)/);
assert.match(htmlSource, /<h1 class="tt-title">TIME TRIAL<\/h1>/);
assert.doesNotMatch(htmlSource, /Eine Runde · gleiche Strecke/);
assert.match(htmlSource, /id="ttDailyMap"/);
assert.match(htmlSource, /id="ttThreeHourMap"/);
assert.match(htmlSource, /id="ttWeeklyMap"/);
assert.match(htmlSource, /id="ttDailyDifficulty">Schwer/);
assert.match(htmlSource, /id="ttWeeklyDifficulty">Extrem/);
assert.match(htmlSource, /id="btnRaceReset"/);
assert.match(htmlSource, /id="ttRacePanel"/);
assert.doesNotMatch(htmlSource, /id="ttRacePanelToggle"/);
assert.match(htmlSource, /id="hudRank"/);
assert.match(htmlSource, /reset:'KeyR'/);
assert.match(htmlSource, /\['left','right','accel','brake','reset'\]/);
assert.match(htmlSource, /body\.time-trial-racing \.hud-time-pill\{display:flex\}/);
assert.match(htmlSource, /body:not\(\.time-trial-racing\) #hudBottomCenter\{display:none\}/);
assert.match(htmlSource, /body\.time-trial-racing \.hud-position-pill\{display:none\}/);
assert.match(raceSource, /startTimerOnMove/);
assert.match(raceSource, /function resetPlayer\(fullRun\)/);
assert.match(gameSource, /window\.TR_KEYS\?\.reset \|\| 'KeyR'/);
assert.match(gameSource, /p_ghost|ghost_data|timeTrialRunGhost/);
assert.match(gameSource, /version: 2, inputs: \[\], keyframes: \[\]/);
assert.match(gameSource, /catmullRom/);
assert.match(gameSource, /data-tt-ghost-index/);
assert.match(gameSource, /hideTimeTrialLeaderboard/);
assert.match(gameSource, /if \(gameMode === 'timeTrial'\)[\s\S]*?unlockRace\(\)/);
assert.match(htmlSource, /#ttRacePanel\.is-leaving/);
assert.match(raceSource, /CAM_PREDICT_SECONDS/);
assert.match(multiplayerSource, /const POS_HZ\s*=\s*15/);
assert.match(multiplayerSource, /GHOST_PREDICT_MS/);
assert.match(schemaSource, /'daily', 'three_hour', 'weekly'/);
assert.match(schemaSource, /returns text/);
assert.match(socialSchemaSource, /_social_turborush_time_trial_wins/);
assert.match(socialSchemaSource, /'turborush_time_trial_wins'/);
assert.match(socialSource, /Turbo Rush · 1\. Plätze/);
assert.match(socialSource, /timeTrialWins\.three_hour/);

const baseUrl = process.argv[2];
if (baseUrl) {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${baseUrl.replace(/\/$/, '')}/games/turborush/`, { waitUntil: 'domcontentloaded' });
    await page.locator('#screenHome:not(.hidden)').waitFor({ state: 'visible', timeout: 10000 });
    await page.evaluate(() => {
      window.TurboTimeTrial.leaderboard = async type => {
        const challenge = window.TurboTimeTrial.challenge(type);
        return [{
          rank: 1,
          seed: challenge.seed,
          user_id: 'test-ghost',
          username: 'testgeist',
          display_name: 'Test-Geist',
          avatar: '🏎️',
          time_ms: 41900,
          ghost_data: {
            version: 2,
            inputs: [[0, 4], [800, 5]],
            keyframes: [[0, 0, 0, 0], [500, 0, 2, 0], [1000, 0.5, 5, 0.1]],
            duration_ms: 1000,
          },
        }];
      };
    });
    await page.locator('#btnTimeTrial').click();
    await page.locator('#screenTimeTrial:not(.hidden)').waitFor({ state: 'visible' });
    await assert.doesNotReject(() => page.getByRole('heading', { name: 'TIME TRIAL' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.getByRole('button', { name: 'Daily starten' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.getByRole('button', { name: '3 Stunden starten' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.getByRole('button', { name: '7 Tage starten' }).waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttDailyDifficulty').waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttThreeHourDifficulty').waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttWeeklyDifficulty').waitFor({ state: 'visible' }));
    assert.equal(await page.locator('#ttDailyDifficulty').textContent(), 'Schwer');
    assert.equal(await page.locator('#ttThreeHourDifficulty').textContent(), 'Schwer');
    assert.equal(await page.locator('#ttWeeklyDifficulty').textContent(), 'Extrem');

    const previews = await page.evaluate(() => ['ttDailyMap', 'ttThreeHourMap', 'ttWeeklyMap'].map(id => {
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
      threeHour: window.TurboTimeTrial.challenge('three_hour'),
      weekly: window.TurboTimeTrial.challenge('weekly'),
    }));
    assert.equal(liveChallenges.daily.difficulty, 2);
    assert.equal(liveChallenges.threeHour.difficulty, 2);
    assert.equal(liveChallenges.weekly.difficulty, 3);
    assert.equal(liveChallenges.daily.laps, 3);
    assert.equal(liveChallenges.threeHour.laps, 3);
    assert.equal(liveChallenges.weekly.laps, 3);

    const deterministicTracks = await page.evaluate(() => {
      const challenge = window.TurboTimeTrial.challenge('daily');
      const build = () => window.TrackGen.buildTopology({
        seed: challenge.seed,
        difficulty: challenge.difficulty,
        length: challenge.length,
        type: challenge.trackType,
      }).graph.nodes.map(node => [
        +node.pos.x.toFixed(4),
        +node.pos.z.toFixed(4),
        +(node.width || 0).toFixed(4),
      ]);
      return [JSON.stringify(build()), JSON.stringify(build())];
    });
    assert.equal(deterministicTracks[0], deterministicTracks[1], 'Gleicher Challenge-Seed muss exakt dieselbe Strecke erzeugen');

    const artifacts = new URL('../test-artifacts/', import.meta.url);
    await mkdir(artifacts, { recursive: true });
    await page.screenshot({
      path: fileURLToPath(new URL('turborush-time-trial-menu.png', artifacts)),
      fullPage: true,
    });

    await page.locator('#btnDailyStart').click();
    await page.locator('#hud.active').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await page.locator('#countdown').isVisible(), false, 'Time Trial darf keinen Countdown zeigen');
    assert.equal(await page.locator('.hud-time-pill').isVisible(), true, 'Timer muss im Time Trial sichtbar sein');
    assert.equal(await page.locator('.hud-position-pill').isVisible(), false, 'Platzierung darf im Time Trial nicht sichtbar sein');
    assert.equal(await page.locator('#hudBottomCenter').isVisible(), true, 'Speed/Boost müssen im Time Trial sichtbar sein');
    await assert.doesNotReject(() => page.locator('#btnRaceReset').waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttRacePanel').waitFor({ state: 'visible' }));
    assert.equal(await page.locator('[data-tt-ghost-index="0"]').count(), 1, 'Geist-Auswahl am Fahrernamen fehlt');
    await page.locator('[data-tt-ghost-index="0"]').click();
    assert.ok(await page.locator('[data-tt-ghost-index="0"]').evaluate(node => node.classList.contains('selected')), 'Angeklickter Geist muss ausgewählt sein');

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#ttRacePanel').evaluate(node => node.classList.contains('is-leaving')), true,
      'Bestenliste muss weich ausblenden');
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowUp');
    assert.equal(await page.locator('.hud-time-pill').isVisible(), true, 'Timer muss während der Time-Trial-Fahrt sichtbar bleiben');
    await page.locator('#ttRacePanel').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#ttRacePanelToggle').count(), 0, 'Kein Schloss/Aufklappknopf darf zurückbleiben');

    await page.keyboard.press('KeyR');
    await page.waitForTimeout(80);
    assert.ok(await page.locator('#raceResetFlash').evaluate(node => node.getAnimations().length > 0),
      'Reset-Übergang muss während des Teleports animieren');
    await page.waitForTimeout(300);
    await page.locator('#ttRacePanel').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#hudResetKey').textContent(), 'R');
    assert.equal(await page.locator('#raceResetFlash').count(), 1, 'Reset-Animation fehlt');

    await page.locator('#btnRaceSettings').click();
    await page.locator('#overlaySettings').waitFor({ state: 'visible' });
    await page.locator('[data-tab="controls"]').click();
    await page.locator('[data-action="reset"]').click();
    await page.keyboard.press('KeyT');
    assert.equal(await page.locator('#hudResetKey').textContent(), 'T', 'Reset-Taste muss im HUD aktualisiert werden');
    await page.locator('#btnCloseSettings').click();

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(350);
    await page.keyboard.up('ArrowUp');
    await page.locator('#ttRacePanel').waitFor({ state: 'hidden' });
    await page.keyboard.press('KeyT');
    await page.waitForTimeout(280);
    await page.locator('#ttRacePanel').waitFor({ state: 'visible' });

    await page.screenshot({
      path: fileURLToPath(new URL('turborush-time-trial-race.png', artifacts)),
      fullPage: false,
    });
  } finally {
    await browser.close();
  }
}

console.log('Turbo Rush time-trial tests: OK');
