// Sudoku: Engine (eindeutig lösbar, deterministische Seeds) + Browser-Ablauf:
//   Startmenü im UNO-Stil, Daily (für alle gleich, Freunde-Zeiten), Zufallsrätsel, Weiterspielen nach Verlassen,
//   Einstellungen (Zum Menü / Von vorn / Aufgeben / Fehler markieren), Layout ohne Überlauf, Hub-Kachel.
// Der Account und die Freunde-RPCs werden im Browser simuliert (kein Backend nötig).
// Aufruf: node scripts/test-sudoku.mjs http://127.0.0.1:3100
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const Engine = require('../games/sudoku/engine.js');
const base = (process.argv[2] || process.env.SUDOKU_TEST_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');

// ── Engine ────────────────────────────────────────────────────────────────────────────
for (const difficulty of Object.keys(Engine.profiles)) {
  const first = Engine.generate('ALPHA-CHECK', difficulty), second = Engine.generate('ALPHA-CHECK', difficulty);
  assert.deepEqual(first, second, `${difficulty}: gleicher Seed muss dasselbe Rätsel liefern`);
  assert.equal(Engine.isValidSolution(first.solution), true, `${difficulty}: Lösung ist ungültig`);
  assert.equal(Engine.countSolutions(first.puzzle, 2), 1, `${difficulty}: Rätsel ist nicht eindeutig`);
  assert.ok(first.clues >= Engine.profiles[difficulty].clues && first.clues <= Engine.profiles[difficulty].clues + 3, `${difficulty}: Zahl der Vorgaben`);
  first.puzzle.forEach((v, i) => { if (v) assert.equal(v, first.solution[i], `${difficulty}: Vorgabe passt nicht zur Lösung`); });
}
assert.notDeepEqual(Engine.generate('ALPHA-CHECK', 'medium').puzzle, Engine.generate('OTHER-SEED', 'medium').puzzle);
console.log('✓ Engine: eindeutig lösbar, deterministisch, passende Vorgaben');

const berlin = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
const dailyPuzzle = Engine.generate('daily-' + berlin.replace(/-/g, ''), 'medium');

const browser = await chromium.launch();
const errors = [];
async function newPage(w, h, mobile) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!mobile, isMobile: !!mobile, serviceWorkers: 'block' });
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  return { ctx, page };
}
// Account + Freunde-Zeiten simulieren (Wordle/Schätzfragen-Muster)
async function fakeBackend(page, rows) {
  await page.evaluate(rows => {
    const real = window.SpioniroAccount || {}; const snap = { user_id: 'u1', username: 'dora', display_name: 'Dora' };
    window.SpioniroAccount = Object.assign({}, real, { isLoggedIn: () => true, getSnapshot: () => snap, getUsername: () => 'dora', getCode: () => 'AB12', getDisplayName: () => 'Dora', onChange: () => () => {} });
    window.__calls = []; window.__friendRows = rows;
    window.SpioniroRoomNet.rpc = async (name, args) => { window.__calls.push({ name, args });
      if (name === 'sudoku_daily_submit') { window.__friendRows = [...window.__friendRows, { display_name: 'Dora', seconds: args.p_seconds, is_me: true }].sort((a, b) => a.seconds - b.seconds); return null; }
      if (name === 'sudoku_daily_friends') return window.__friendRows;
      return null; };
  }, rows);
}
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const cellsOf = p => p.evaluate(() => window.__sudoku.state && window.__sudoku.state.entries.slice());
// Alle leeren Felder korrekt füllen (per Klick auf Feld + Zahl)
async function solve(page, stopBefore = 0) {
  const todo = await page.evaluate(() => { const s = window.__sudoku.state; return s.puzzle.map((v, i) => (v ? null : [i, s.solution[i]])).filter(Boolean); });
  for (const [i, v] of todo.slice(0, todo.length - stopBefore)) { await page.evaluate(([i, v]) => { document.querySelectorAll('.cell')[i].click(); document.querySelector(`[data-number="${v}"]`).click(); }, [i, v]); }
}

// ── Layout: Kopfzeile, Zentrierung, kein Überlauf, keine „Neues Spiel“-Schaltfläche im Spiel ───────────────
{
  const { ctx, page } = await newPage(1280, 800);
  await page.goto(base + '/games/sudoku/'); await page.locator('.sm-card').waitFor(); await page.waitForTimeout(700);
  const g = await page.evaluate(() => { const t = document.querySelector('.topbar').getBoundingClientRect(), c = document.querySelector('.sm-card').getBoundingClientRect(); return { topW: t.width, topH: t.height, vw: innerWidth, vh: innerHeight, cTop: c.top, cBottom: c.bottom }; });
  assert.ok(g.topW >= g.vw - 1 && g.topH >= 70, `Kopfzeile zu klein (${g.topW}×${g.topH})`);
  assert.ok(await page.locator('#settingsBtn').isVisible(), 'Einstellungen oben rechts fehlen');
  const box = await page.locator('#settingsBtn').boundingBox(); assert.ok(box.x > g.vw - 120, 'Einstellungen nicht oben rechts');
  assert.equal(await page.locator('#smDaily').isVisible(), true); assert.equal(await page.locator('#smLocal').isVisible(), true);
  assert.equal(await page.locator('#smCreate, #smJoin, #smCode').count(), 0, 'Solo-Menü zeigt Lobby-Bedienelemente');
  assert.equal(await page.locator('#changeDifficultyBtn').count(), 0, '„Neues Spiel“ steht noch im Spiel');
  await ctx.close();
}
for (const w of [320, 390, 768, 1280]) {
  const { ctx, page } = await newPage(w, 800, w < 800);
  await page.goto(base + '/games/sudoku/'); await page.locator('.sm-card').waitFor();
  assert.ok(await overflow(page) <= 1, `Menü bei ${w}px: horizontaler Überlauf`);
  await page.locator('#smDaily').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  assert.ok(await overflow(page) <= 1, `Spiel bei ${w}px: horizontaler Überlauf`);
  const b = await page.locator('#board').boundingBox(); assert.ok(b.width >= Math.min(280, w - 20), `Brett bei ${w}px zu klein (${b.width})`);
  // Schwierigkeit und Zeit stehen oben in der Kopfzeile (nicht mehr über dem Brett), links neben den Einstellungen
  const bar = await page.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e || !e.offsetParent) return null; const x = e.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; }; return { top: r('.topbar'), chip: r('#modeLabel'), time: r('#timeValue'), gear: r('#settingsBtn'), board: r('#board'), oldMeta: !!document.querySelector('.game-meta') }; });
  assert.ok(bar.chip && bar.time, `Schwierigkeit/Zeit bei ${w}px nicht sichtbar`);
  assert.ok(bar.chip.t >= bar.top.t && bar.chip.b <= bar.top.b + 1 && bar.time.t >= bar.top.t && bar.time.b <= bar.top.b + 1, `Schwierigkeit/Zeit bei ${w}px nicht in der Kopfzeile`);
  assert.ok(bar.chip.r <= bar.time.l + 1 && bar.time.r <= bar.gear.l + 1, `Reihenfolge Schwierigkeit · Zeit · Einstellungen bei ${w}px`);
  assert.ok(bar.chip.b <= bar.board.t && !bar.oldMeta, 'Schwierigkeit/Zeit stehen noch über dem Brett');
  await ctx.close();
}
console.log('✓ Layout: große Kopfzeile mit Schwierigkeit und Zeit, Einstellungen oben rechts, kein Überlauf (320–1280 px), kein „Neues Spiel“ im Spiel');

// ── Zufallsrätsel + Weiterspielen + Einstellungen ───────────────────────────────────────
{
  const { ctx, page } = await newPage(390, 844, true);
  await page.goto(base + '/games/sudoku/'); await page.locator('.sm-card').waitFor();
  assert.equal(await page.locator('#smResume:visible').count(), 0, 'Weiterspielen ohne gespeichertes Spiel sichtbar');
  await page.locator('#smLocal').click();
  await page.locator('#setupPanel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('.sm-card').isVisible(), false, 'Menükarte bleibt hinter der Schwierigkeitswahl sichtbar');
  await page.locator('[data-difficulty="easy"]').click();
  await page.locator('#startGameBtn').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  assert.match(await page.locator('#modeLabel').textContent(), /Leicht/);
  // zwei richtige Zahlen eintragen, dann über die Einstellungen zum Menü
  const ids = await page.evaluate(() => { const s = window.__sudoku.state; return s.puzzle.map((v, i) => (v ? -1 : i)).filter(i => i >= 0).slice(0, 2).map(i => [i, s.solution[i]]); });
  for (const [i, v] of ids) await page.evaluate(([i, v]) => { document.querySelectorAll('.cell')[i].click(); document.querySelector(`[data-number="${v}"]`).click(); }, [i, v]);
  const before = await cellsOf(page);
  await page.locator('#settingsBtn').click(); await page.locator('#settingsOverlay:not(.hidden)').waitFor();
  assert.equal(await page.locator('#setMenu').isVisible(), true); assert.equal(await page.locator('#setClearAll').isVisible(), false, 'Menü-Aktion im Spiel sichtbar');
  await page.locator('#setMenu').click(); await page.locator('#screenMenu:not(.hidden)').waitFor();
  assert.equal(await page.locator('#smResume').isVisible(), true, '„Zufallsrätsel fortsetzen“ fehlt');
  assert.match(await page.locator('#smResume').textContent(), /Leicht.*2 von \d+ Feldern/s);
  assert.equal(await page.locator('#smLocal').isVisible(), false, '„Neues Zufallsrätsel“ ist trotz laufendem Rätsel sichtbar');
  // Seite komplett verlassen und neu öffnen → weiterspielen
  await page.reload(); await page.locator('.sm-card').waitFor();
  assert.equal(await page.locator('#smResume').isVisible(), true, 'Fortschritt nach Neuladen weg');
  await page.locator('#smResume').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  assert.deepEqual(await cellsOf(page), before, 'Weiterspielen stellt die Eingaben nicht wieder her');
  // Von vorn beginnen: erst „Wirklich?“, dann ausführen
  await page.locator('#settingsBtn').click();
  await page.locator('#setRestart').click();
  assert.match(await page.locator('#setRestart').textContent(), /Wirklich/);
  assert.notDeepEqual(await cellsOf(page), await page.evaluate(() => window.__sudoku.state.puzzle), 'Neustart ohne Bestätigung ausgeführt');
  await page.locator('#setRestart').click();
  assert.deepEqual(await cellsOf(page), await page.evaluate(() => window.__sudoku.state.puzzle), 'Von vorn beginnen leert das Brett nicht');
  assert.ok(await page.locator('#settingsOverlay.hidden').count(), 'Einstellungen bleiben nach dem Neustart offen');
  // Aufgeben: zurück ins Menü, nichts mehr zum Fortsetzen
  await page.locator('#settingsBtn').click(); await page.locator('#setGiveUp').click(); await page.locator('#setGiveUp').click();
  await page.locator('#screenMenu:not(.hidden)').waitFor();
  assert.equal(await page.locator('#smResume').isVisible(), false, 'Aufgegebenes Rätsel lässt sich noch fortsetzen');
  assert.equal(await page.locator('#smLocal').isVisible(), true, 'Nach dem Aufgeben fehlt „Neues Zufallsrätsel“');
  // Fehler markieren: an → doppelte Zahl rot, aus → nicht rot
  await page.locator('#smLocal').click(); await page.locator('#startGameBtn').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  const dup = await page.evaluate(() => { const s = window.__sudoku.state; for (let i = 0; i < 81; i++) { if (s.puzzle[i]) continue; const row = Math.floor(i / 9) * 9; const other = s.puzzle.slice(row, row + 9).find(v => v && v !== s.solution[i]); if (other) return [i, other]; } return null; });
  await page.evaluate(([i, v]) => { document.querySelectorAll('.cell')[i].click(); document.querySelector(`[data-number="${v}"]`).click(); }, dup);
  assert.equal(await page.locator('.cell.conflict').count(), 1, 'Doppelte Zahl wird nicht markiert');
  await page.locator('#settingsBtn').click(); await page.locator('#optErrors').uncheck(); await page.keyboard.press('Escape');
  assert.equal(await page.locator('.cell.conflict').count(), 0, 'Fehler werden trotz ausgeschalteter Option markiert');
  // Tastatur + Notizen + Zurück
  await page.locator('#notesBtn').click(); assert.equal(await page.locator('#notesBtn').getAttribute('aria-pressed'), 'true');
  await ctx.close();
  console.log('✓ Zufallsrätsel: Schwierigkeit, Weiterspielen nach Verlassen/Neuladen, Einstellungen (Zum Menü, Von vorn, Aufgeben, Fehler markieren)');
}

// ── Daily: gleiche Karte für alle, Zeit beim Neustart behalten, Freunde erst im Menü/Ergebnis ──
{
  const { ctx, page } = await newPage(390, 844, true);
  await page.goto(base + '/games/sudoku/'); await page.locator('.sm-card').waitFor();
  await page.clock.install();
  await fakeBackend(page, [{ display_name: 'Alex', seconds: 95, is_me: false }, { display_name: 'Bea', seconds: 240, is_me: false }]);
  await page.locator('#smDaily').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  const puz = await page.evaluate(() => window.__sudoku.state.puzzle);
  assert.deepEqual(puz, dailyPuzzle.puzzle, 'Daily-Rätsel ist nicht das Rätsel des Tages (Seed)');
  assert.match(await page.locator('#modeLabel').textContent(), /Daily/);
  assert.equal(await page.locator('#screenGame .friends').count(), 0, 'Bestenliste ist während des Lösens sichtbar');
  assert.equal(await page.locator('#completeFriendsBox').isVisible(), false, 'Ergebnis-Bestenliste ist vor dem Lösen sichtbar');
  assert.equal(await page.evaluate(() => window.__calls.filter(c => c.name === 'sudoku_daily_friends').length), 0, 'Bestenliste wird beim Spielstart geladen');
  // Eintragen, Notizen setzen und nach über einer Minute neu beginnen: die Zeit läuft ohne Unterbrechung weiter.
  await solve(page, 1);
  await page.locator('#notesBtn').click();
  const lastEmpty = await page.evaluate(() => window.__sudoku.state.entries.findIndex(v => !v));
  await page.locator('.cell').nth(lastEmpty).click(); await page.keyboard.press('1');
  await page.clock.fastForward(65250);
  const startedAt = await page.evaluate(() => window.__sudoku.state.startedAt);
  await page.locator('#settingsBtn').click(); await page.locator('#setRestart').click(); await page.locator('#setRestart').click();
  const restarted = await page.evaluate(() => ({
    entries: window.__sudoku.state.entries, notes: window.__sudoku.state.notes,
    startedAt: window.__sudoku.state.startedAt, noteMode: window.__sudoku.state.noteMode,
    completed: window.__sudoku.state.completed, time: document.querySelector('#timeValue').textContent,
  }));
  assert.deepEqual(restarted.entries, puz, 'Daily-Neustart leert die Eingaben nicht');
  assert.ok(restarted.notes.every(n => n === 0) && !restarted.noteMode, 'Daily-Neustart löscht die Notizen nicht');
  assert.equal(restarted.startedAt, startedAt, 'Daily-Neustart startet die Uhr neu');
  assert.equal(restarted.completed, false);
  const secondsOf = text => text.split(':').reduce((m, s) => m * 60 + Number(s), 0);
  assert.ok(secondsOf(restarted.time) >= 65, 'Daily-Neustart setzt die bisherige Zeit zurück');
  await page.clock.fastForward(5000);
  assert.ok(secondsOf(await page.locator('#timeValue').textContent()) >= secondsOf(restarted.time) + 5, 'Daily-Zeit läuft nach Neustart nicht weiter');
  // fast fertig lösen, über die Einstellungen ins Menü, Daily fortsetzen, dann die letzte Zahl
  await solve(page, 1);
  await page.locator('#settingsBtn').click(); await page.locator('#setMenu').click(); await page.locator('#screenMenu:not(.hidden)').waitFor();
  assert.match(await page.locator('#smDaily').textContent(), /Daily fortsetzen/);
  assert.equal(await page.locator('#menuFriendsBox').count(), 0, 'Bestenliste darf nicht im Startmenue stehen');
  assert.equal(await page.evaluate(() => window.__calls.filter(c => c.name === 'sudoku_daily_friends').length), 0, 'Bestenliste wird vor dem Ende abgefragt');
  await page.reload(); await page.locator('.sm-card').waitFor();
  await fakeBackend(page, [{ display_name: 'Alex', seconds: 95, is_me: false }, { display_name: 'Bea', seconds: 240, is_me: false }]);
  assert.ok(await page.evaluate(() => window.__sudoku.store.daily.elapsed >= 70), 'Daily-Zeit nach Neustart/Neuladen verloren');
  await page.locator('#smDaily').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  await page.clock.fastForward(5000);
  await solve(page);
  await page.locator('#completeOverlay:not(.hidden)').waitFor();
  assert.match(await page.locator('#completeTitle').textContent(), /Daily-Ergebnis/);
  await page.locator('#completeFriends .friend-row.is-me').waitFor();
  const calls = await page.evaluate(() => window.__calls.filter(c => c.name === 'sudoku_daily_submit'));
  assert.equal(calls.length, 1, 'Zeit wurde nicht genau einmal gemeldet'); assert.equal(calls[0].args.p_day, berlin);
  assert.ok(calls[0].args.p_seconds >= 75, 'Endzeit enthält die Zeit vor Neustart/Neuladen und die letzten laufenden Sekunden nicht');
  assert.equal(calls[0].args.p_seconds, await page.evaluate(() => window.__sudoku.state.elapsed), 'Gemeldete Zeit stimmt nicht mit der Endzeit überein');
  const names = await page.locator('#completeFriends .nm').allTextContents();
  assert.ok(names.includes('Alex') && names.includes('Bea') && names.some(n => /Du/.test(n)), 'Fertig-Dialog zeigt die Freunde-Zeiten nicht: ' + names);
  assert.equal(await page.locator('#completeFriends .friend-crown').first().textContent(), '👑');
  await page.screenshot({ path: 'test-artifacts/sudoku-daily-result-mobile.png', animations: 'disabled' });
  assert.equal(await page.locator('#completeOverlay .dialog').evaluate(el => getComputedStyle(el).opacity), '1');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: 'test-artifacts/sudoku-daily-result-desktop.png', animations: 'disabled' });
  await page.locator('#closeCompleteBtn').click();
  assert.equal(await page.locator('#completeOverlay').isVisible(), false);
  await page.locator('#showResultsBtn').click();
  await page.locator('#completeOverlay:not(.hidden)').waitFor();
  await page.locator('#completeMenuBtn').click();
  await page.locator('#screenMenu:not(.hidden)').waitFor();
  assert.match(await page.locator('#smDaily').textContent(), /Daily geschafft/); assert.equal(await page.locator('#smDaily.sm-green').count(), 1);
  // erneut öffnen zeigt das Ergebnis, meldet aber nichts doppelt
  await page.locator('#smDaily').click(); await page.locator('#completeOverlay:not(.hidden)').waitFor();
  assert.equal((await page.evaluate(() => window.__calls.filter(c => c.name === 'sudoku_daily_submit').length)), 1, 'Ergebnis wurde doppelt gemeldet');
  await ctx.close();
  console.log('✓ Daily: Zeit läuft bei Neustart weiter und bleibt nach Neuladen erhalten, Bestenliste nur im Menü/Ergebnis, vollständige Endzeit einmal gemeldet');
}
// Gast: Daily spielbar, aber keine Meldung – stattdessen Hinweis zum Anmelden
{
  const { ctx, page } = await newPage(390, 844, true);
  await page.goto(base + '/games/sudoku/'); await page.locator('.sm-card').waitFor();
  await page.evaluate(() => { window.__calls = []; window.SpioniroRoomNet.rpc = async name => { window.__calls.push(name); return []; }; });
  await page.locator('#smDaily').click(); await page.locator('#screenGame:not(.hidden)').waitFor();
  assert.equal(await page.locator('#screenGame .friends').count(), 0, 'Gast sieht während des Lösens die Bestenliste');
  await solve(page); await page.locator('#completeOverlay:not(.hidden)').waitFor();
  assert.ok(await page.locator('#completeFriends [data-login]').count(), 'Gast sieht nach dem Lösen keinen Anmelde-Hinweis');
  assert.equal((await page.evaluate(() => window.__calls.filter(n => n === 'sudoku_daily_submit').length)), 0, 'Gast meldet eine Zeit');
  await ctx.close();
  console.log('✓ Gast: Daily spielbar, keine Zeitmeldung, Hinweis zum Anmelden');
}

// ── Hub + Dev Arena ─────────────────────────────────────────────────────────────────
{
  const { ctx, page } = await newPage(390, 844, true);
  await page.goto(base + '/'); await page.locator('a.tile[data-game="sudoku"]').waitFor();
  assert.equal(await page.locator('.tile.is-off[data-game="sudoku"]').count(), 0, 'Sudoku ist im Hub noch „SOON“');
  assert.equal(await page.locator('a.tile[data-game="sudoku"]').getAttribute('href'), '/games/sudoku/');
  await page.goto(base + '/games/devarena/'); assert.equal(await page.locator('a.card[href="/games/sudoku/"]').count(), 0, 'Sudoku steht noch in der Dev Arena');
  await ctx.close();
  console.log('✓ Hub: Sudoku-Kachel live, nicht mehr in der Dev Arena');
}
await browser.close();
assert.deepEqual(errors, [], 'Browserfehler: ' + errors.join(' | '));
