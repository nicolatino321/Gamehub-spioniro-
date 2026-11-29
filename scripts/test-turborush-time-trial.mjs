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

const date = new Date('2026-09-18T20:30:00Z');
assert.equal(api.periodKey('daily', date), '2026-09-18');
assert.equal(api.periodKey('three_hour', date), '2026-09-18T21:00');
assert.equal(api.periodKey('weekly', date), '2026-09-14');
assert.equal(api.periodKey('three_hour', new Date('2026-09-18T20:59:59Z')), '2026-09-18T21:00');
assert.equal(api.periodKey('three_hour', new Date('2026-09-18T21:00:00Z')), '2026-09-18T21:00');
assert.equal(api.periodKey('three_hour', new Date('2026-09-18T22:00:00Z')), '2026-09-19T00:00');
assert.equal(api.periodKey('daily', new Date('2026-09-18T22:00:00Z')), '2026-09-19');
assert.equal(api.periodEnd('daily', '2026-09-18'), Date.parse('2026-09-18T22:00:00Z'));
assert.equal(api.periodEnd('three_hour', '2026-09-18T21:00'), Date.parse('2026-09-18T22:00:00Z'));
assert.equal(api.periodEnd('three_hour', '2026-09-18T18:00Z'), Date.parse('2026-09-18T21:00:00Z'));
assert.equal(api.periodEnd('weekly', '2026-09-14'), Date.parse('2026-09-20T22:00:00Z'));
assert.equal(api.periodEnd('daily', '2026-03-29'), Date.parse('2026-03-29T22:00:00Z'), 'Sommerzeitwechsel muss Berliner Mitternacht treffen');
assert.equal(api.periodEnd('daily', '2026-10-25'), Date.parse('2026-10-25T23:00:00Z'), 'Winterzeitwechsel muss Berliner Mitternacht treffen');
assert.equal(api.challenge('daily', date).seed, api.seedFor('daily', '2026-09-18'));
assert.equal(api.challenge('three_hour', date).seed, api.seedFor('three_hour', '2026-09-18T21:00'));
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
assert.equal(api.challenge('three_hour', date).length, 1, '3 Stunden muss mittellang bleiben');
assert.equal(api.challenge('daily', date).length, 1, 'Aktuelle Daily-Strecke darf sich nicht ändern');
assert.equal(api.challenge('weekly', date).length, 2, 'Aktuelle 7-Tage-Strecke darf sich nicht ändern');
assert.equal(api.challenge('daily', new Date('2026-09-20T00:00:00Z')).length, 2, 'Nächste Daily-Strecke muss lang sein');
assert.equal(api.challenge('weekly', new Date('2026-09-21T00:00:00Z')).length, 3, 'Nächste 7-Tage-Strecke muss extrem lang sein');
assert.equal(api.challenge('weekly', new Date('2026-09-21T00:00:00Z')).lengthLabel, 'Extrem lang');
assert.match(gameSource, /trackData\.laps\s*=\s*timeTrialChallenge\?\.laps\s*\|\|\s*3/);
assert.match(gameSource, /drawTimeTrialMap\(daily\)/);
assert.match(gameSource, /drawTimeTrialMap\(threeHour\)/);
assert.match(gameSource, /drawTimeTrialMap\(weekly\)/);
assert.match(htmlSource, /<h1 class="tt-title">TIME TRIAL<\/h1>/);
assert.ok(htmlSource.indexOf('id="btnTimeTrial"') < htmlSource.indexOf('id="btnSolo"'), 'Time Trial muss auf der Startseite oben stehen');
assert.match(htmlSource, /class="sm-btn sm-extra" type="button" id="btnTimeTrial"/);
assert.match(htmlSource, /class="sm-btn sm-local" type="button" id="btnSolo"/);
assert.match(htmlSource, /id="smCreate"/, 'Startmenü: „Lobby erstellen" fehlt');
assert.doesNotMatch(htmlSource, /Eine Runde · gleiche Strecke/);
assert.match(htmlSource, /id="ttDailyMap"/);
assert.match(htmlSource, /id="ttThreeHourMap"/);
assert.match(htmlSource, /id="ttWeeklyMap"/);
assert.match(htmlSource, /class="card tt-card hidden" id="ttTournamentCard"/,
  'Turnierkarte muss ohne aktives Angebot standardmäßig unsichtbar sein');
assert.match(htmlSource, /\.tt-card\.hidden,\.tt-card\[hidden\]\{display:none!important\}/,
  'Das Kartenlayout darf die Ausblendung der Turnierkarte nicht überschreiben');
assert.match(htmlSource, /id="ttTournamentCard"[^>]* hidden>/,
  'Die Turnierkarte muss bereits vor dem JavaScript-Laden verborgen sein');
assert.match(gameSource, /activeTournamentChallenge = null;[\s\S]*?card\.hidden = true;[\s\S]*?card\.classList\.add\('hidden'\);[\s\S]*?activeTournaments\(\)/,
  'Turnierkarte muss vor jeder Serverprüfung ausgeblendet werden');
assert.match(gameSource, /item\.status === 'active'[\s\S]*?Date\.parse\(item\.starts_at\) <= now[\s\S]*?Date\.parse\(item\.ends_at\) > now/,
  'Nur aktuell angebotene Turniere dürfen sichtbar werden');
assert.match(htmlSource, /id="ttDailyDifficulty">Schwer/);
assert.match(htmlSource, /id="ttWeeklyDifficulty">Extrem/);
assert.match(htmlSource, /id="btnRaceReset"/);
assert.match(htmlSource, /id="ttRacePanel"/);
assert.match(htmlSource, /Für Geist auf den Namen klicken/);
assert.doesNotMatch(htmlSource, /id="ttRacePanelToggle"/);
assert.match(htmlSource, /id="hudRank"/);
assert.match(htmlSource, /reset:'KeyR'/);
assert.match(htmlSource, /\['left','right','accel','brake','reset'\]/);
assert.match(htmlSource, /body\.time-trial-racing \.hud-time-pill\{display:flex\}/);
assert.match(htmlSource, /body:not\(\.racing\) #hudBottomCenter\{display:none\}/);   // Tempo + Boost in jedem Spielmodus
assert.match(htmlSource, /body\.time-trial-racing \.hud-position-pill\{display:none\}/);
assert.match(raceSource, /startTimerOnMove/);
assert.match(raceSource, /function resetPlayer\(fullRun\)/);
assert.match(gameSource, /window\.TR_KEYS\?\.reset \|\| 'KeyR'/);
assert.match(gameSource, /e\.code === resetKey && isRacing && gameMode === 'timeTrial'/);
assert.match(gameSource, /if \(gameMode !== 'timeTrial' \|\| !isRacing/);
assert.match(gameSource, /p_ghost|ghost_data|timeTrialRunGhost/);
assert.match(gameSource, /version: 2, inputs: \[\], keyframes: \[\]/);
assert.match(gameSource, /rememberRun/);
assert.match(gameSource, /flushPendingTimeTrialRuns/);
assert.match(schemaSource, /excluded\.time_ms = turborush_time_trial_scores\.time_ms[\s\S]*?ghost_data is null/);
assert.match(gameSource, /catmullRom/);
assert.match(gameSource, /data-tt-ghost-index/);
assert.match(gameSource, /hideTimeTrialLeaderboard/);
assert.match(gameSource, /if \(gameMode === 'timeTrial'\)[\s\S]*?unlockRace\(\)/);
assert.match(htmlSource, /#ttRacePanel\.is-leaving/);
assert.match(raceSource, /CAM_PREDICT_SECONDS/);
assert.match(multiplayerSource, /const POS_HZ\s*=\s*15/);
assert.match(multiplayerSource, /GHOST_PREDICT_MS/);
assert.ok(htmlSource.indexOf('data-tt-period="three_hour"') < htmlSource.indexOf('data-tt-period="daily"'), '3-Stunden-Karte muss links stehen');
assert.match(htmlSource, /id="ttThreeHourRemaining"/);
assert.match(htmlSource, /id="ttDailyRemaining"/);
assert.match(htmlSource, /id="ttWeeklyRemaining"/);
assert.match(htmlSource, /id="trFpsToggle"/);
assert.doesNotMatch(htmlSource, /weniger FPS sparen Akku und Leistung/);
assert.match(htmlSource, /data-fps="120"/);
assert.match(htmlSource, /data-fps="240"/);
assert.match(htmlSource, /id="trFpsCustomInput"/);
assert.match(htmlSource, /data-fps-min-hz/);
assert.match(gameSource, /window\.TR_FPS_LIMIT/);
assert.match(gameSource, /pixelRatioCap/);
assert.match(gameSource, /if \(!isRacing\) return/);
assert.match(schemaSource, /'daily', 'three_hour', 'weekly'/);
assert.match(schemaSource, /returns text/);
assert.match(schemaSource, /time zone 'Europe\/Berlin'/);
assert.match(schemaSource, /turborush_time_trial_period_end/);
assert.match(socialSchemaSource, /_social_turborush_time_trial_wins/);
assert.match(socialSchemaSource, /'turborush_time_trial_wins'/);
assert.match(socialSchemaSource, /turborush_time_trial_period_end[\s\S]*?<= pg_catalog\.now\(\)/);
// Die 1. Plätze stehen seit v361 nicht mehr im Profil (der Server liefert sie weiterhin).
assert.doesNotMatch(socialSource, /Turbo Rush · 1\. Plätze/);

// A completed 3-hour ghost is kept locally until the RPC confirms that the
// replay was persisted. This protects the run from login/network races.
{
  const memory = new Map();
  const rpcCalls = [];
  const pendingContext = {
    localStorage: {
      getItem: key => memory.has(key) ? memory.get(key) : null,
      setItem: (key, value) => memory.set(key, String(value)),
    },
    window: {
      ENV: { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_PUBLISHABLE_KEY: 'test-key' },
      SpioniroAccount: {
        isLoggedIn: () => true,
        getUsername: () => 'ghost-test',
        getCode: () => 'ABCD',
      },
      supabase: {
        createClient: () => ({
          rpc: async (name, params) => {
            rpcCalls.push({ name, params });
            return { data: [{ saved: true, best_time_ms: params.p_time_ms }], error: null };
          },
        }),
      },
    },
  };
  runInNewContext(source, pendingContext);
  const pendingApi = pendingContext.window.TurboTimeTrial;
  const current = pendingApi.challenge('three_hour');
  const ghost = {
    version: 2,
    inputs: [[0, 4], [500, 0]],
    keyframes: [[0, 1, 2, 0], [42000, 5, 6, 0.2]],
    duration_ms: 42000,
  };
  assert.equal(pendingApi.rememberRun('three_hour', current.key, 42000, ghost), true);
  const uploaded = await pendingApi.flushPendingRuns();
  assert.equal(uploaded.length, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].params.p_period_type, 'three_hour');
  assert.equal(JSON.stringify(rpcCalls[0].params.p_ghost), JSON.stringify(ghost));
  await pendingApi.flushPendingRuns();
  assert.equal(rpcCalls.length, 1, 'Bestätigte Geister dürfen nicht erneut hochgeladen werden');
}

const baseUrl = process.argv[2];
if (baseUrl) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    if (process.env.SPIONIRO_THREE_JS) {
      await context.route('https://cdnjs.cloudflare.com/**/three.min.js', route => route.fulfill({
        contentType: 'text/javascript', body: readFileSync(process.env.SPIONIRO_THREE_JS, 'utf8'),
      }));
    }
    await context.route('https://cdn.jsdelivr.net/**', route => route.fulfill({
      contentType: 'text/javascript',
      body: `window.supabase={createClient:function(){return {rpc:async function(){return {data:[],error:null}},channel:function(){var c={on:function(){return c},subscribe:function(fn){if(fn)setTimeout(function(){fn('SUBSCRIBED')},0);return c},track:async function(){},untrack:async function(){},send:async function(){},presenceState:function(){return {}}};return c},removeChannel:async function(){},getChannels:function(){return []}}}};`,
    }));
    const page = await context.newPage();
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
          avatar: '🦊',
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
    await page.locator('#ttDailyLeaderboard .c-av-fox').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#ttDailyLeaderboard .ic').count(), 0,
      'Bestenliste muss das Profilbild statt eines allgemeinen Symbols anzeigen');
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
    assert.equal(await page.locator('#ttThreeHourLength').textContent(), 'Mittellang');
    assert.ok((await page.locator('#ttThreeHourRemaining').textContent()).startsWith('Noch '));
    assert.ok((await page.locator('#ttDailyRemaining').textContent()).startsWith('Noch '));
    assert.ok((await page.locator('#ttWeeklyRemaining').textContent()).startsWith('Noch '));
    assert.equal(await page.evaluate(() => window.TR_FPS_LIMIT), 60, 'FPS-Limit muss standardmäßig bei 60 liegen');
    assert.equal(await page.locator('#ttTournamentCard').isVisible(), false,
      'Ohne laufendes Turnier darf keine leere Turnierkarte angezeigt werden');
    const cardOrder = await page.locator('.tt-card:visible').allTextContents();
    assert.match(cardOrder[0], /3 Stunden/, '3-Stunden-Karte muss ganz links stehen');

    await page.locator('#backBtn').click();
    await page.locator('#screenHome:not(.hidden)').waitFor({ state: 'visible' });
    await page.evaluate(() => {
      const now = Date.now();
      window.TurboTimeTrial.activeTournaments = async () => [{
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        title: 'Geplantes Testturnier', prize_label: '5 € Gutschein', status: 'scheduled',
        starts_at: new Date(now + 60000).toISOString(), ends_at: new Date(now + 960000).toISOString(),
        seed: 987654, difficulty: 2, track_length: 1, track_type: 'classic', obstacle_count: 10, laps: 3,
      }];
    });
    await page.locator('#btnTimeTrial').click();
    const plannedCard = page.locator('#ttTournamentCard.tt-tournament-upcoming');
    await plannedCard.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#ttTournamentMap').isVisible(), false, 'Geplantes Turnier darf die Strecke noch nicht zeigen');
    assert.equal(await page.locator('#btnTournamentStart').isDisabled(), true, 'Geplantes Turnier muss bis zum Start gesperrt sein');
    assert.ok((await page.locator('#ttTournamentRemaining').textContent()).startsWith('Start in '));
    const plannedOrder = await page.locator('.tt-card:visible').allTextContents();
    assert.match(plannedOrder.at(-1), /Geplantes Testturnier/, 'Geplantes Turnier muss unter den normalen Karten stehen');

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

    await page.locator('#btnThreeHourStart').click();
    await page.locator('#hud.active').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await page.locator('#countdown').isVisible(), false, 'Time Trial darf keinen Countdown zeigen');
    assert.equal(await page.locator('.hud-time-pill').isVisible(), true, 'Timer muss im Time Trial sichtbar sein');
    assert.equal(await page.locator('.hud-position-pill').isVisible(), false, 'Platzierung darf im Time Trial nicht sichtbar sein');
    assert.equal(await page.locator('#hudBottomCenter').isVisible(), true, 'Speed/Boost müssen im Time Trial sichtbar sein');
    await assert.doesNotReject(() => page.locator('#btnRaceReset').waitFor({ state: 'visible' }));
    await assert.doesNotReject(() => page.locator('#ttRacePanel').waitFor({ state: 'visible' }));
    assert.match(await page.locator('#ttRacePanelTitle').textContent(), /3 STUNDEN · TOP 10/);
    assert.equal(await page.locator('.tt-ghost-hint').isVisible(), true, 'Ghost-Hinweis muss neben Top 10 sichtbar sein');
    assert.equal(await page.locator('[data-tt-ghost-index="0"]').count(), 1, 'Geist-Auswahl am Fahrernamen fehlt');
    assert.equal(await page.locator('[data-tt-ghost-index="0"] .c-av-fox').count(), 1,
      'Auch die Geist-Auswahl muss den ausgewählten Avatar zeigen');
    await page.locator('[data-tt-ghost-index="0"]').click();
    assert.ok(await page.locator('[data-tt-ghost-index="0"]').evaluate(node => node.classList.contains('selected')), 'Angeklickter Geist muss ausgewählt sein');

    // --avatars-only runs the leaderboard regression without unrelated controls tests.
    if (!process.argv.includes('--avatars-only')) {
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
    await page.locator('[data-tab="misc"]').click();
    await page.locator('[data-fps="30"]').click();
    assert.equal(await page.evaluate(() => window.TR_FPS_LIMIT), 30, '30-FPS-Limit muss sofort aktiv werden');
    assert.equal(await page.evaluate(() => localStorage.getItem('trFpsLimit')), '30', 'FPS-Limit muss gespeichert werden');
    await page.locator('#trFpsCustomButton').click();
    await page.locator('#trFpsCustomInput').fill('50');
    await page.locator('#trFpsCustomApply').click();
    assert.equal(await page.evaluate(() => window.TR_FPS_LIMIT), 50, 'Benutzerdefiniertes FPS-Limit muss aktiv werden');
    const displayHz = await page.evaluate(() => window.TR_DISPLAY_HZ);
    if(displayHz <= 65){
      assert.equal(await page.locator('[data-fps="120"]').isVisible(), false, '120 FPS darf auf einem 60-Hz-Gerät nicht erscheinen');
      assert.equal(await page.locator('[data-fps="240"]').isVisible(), false, '240 FPS darf auf einem 60-Hz-Gerät nicht erscheinen');
    }
    await page.locator('[data-fps="60"]').click();
    assert.equal(await page.evaluate(() => window.TR_FPS_LIMIT), 60, '60-FPS-Limit muss wiederherstellbar sein');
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

    const soloPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await soloPage.goto(`${baseUrl.replace(/\/$/, '')}/games/turborush/`, { waitUntil: 'domcontentloaded' });
    await soloPage.evaluate(() => localStorage.removeItem('trKeys'));
    await soloPage.reload({ waitUntil: 'domcontentloaded' });
    await soloPage.locator('#screenHome:not(.hidden)').waitFor({ state: 'visible', timeout: 10000 });
    await soloPage.locator('#btnSolo').click();
    await soloPage.locator('#btnSoloStart').click();
    await soloPage.locator('#hud.active').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await soloPage.locator('#btnRaceReset').isVisible(), false, 'Reset darf im Solo-Modus nicht sichtbar sein');
    await soloPage.keyboard.press('KeyR');
    await soloPage.waitForTimeout(100);
    assert.equal(await soloPage.locator('#raceResetFlash').evaluate(node => node.getAnimations().length), 0,
      'R darf im Solo-Modus keinen Reset auslösen');
    await soloPage.close();
    }
  } finally {
    await browser.close();
  }
}

console.log(process.argv.includes('--avatars-only') ? 'Turbo Rush: Time-Trial-Avatare in Menü und Rennen OK' : 'Turbo Rush time-trial tests: OK');
