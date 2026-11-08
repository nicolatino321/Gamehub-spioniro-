// Schätzfragen im Browser gegen das echte Backend (env.js):
//   • Startmenü (Memory-Muster), Layout ohne Überlauf auf Handy/Desktop, Reaktionszeit der Ansichten
//   • Antwortfeld: Platzhalter ohne Beispielzahl, deutsche Eingabe, Fehlermeldungen, Einheitenwechsel
//   • Taschenrechner: Rechnen, Ergebnis übernehmen (ohne Abgabe), Eingabe bleibt beim Öffnen/Schließen
//   • Daily (Handy + Desktop, getrennte Spieler) und „Gegeneinander“ mit zwei Sitzungen inkl. Einheiten
// Test-IDs „qa-est-…“ → Aufräumen: supabase/tests/estimation_cleanup.sql
// Aufruf: node scripts/test-estimation-ui.mjs http://127.0.0.1:3000
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const shotDir = process.env.SHOT_DIR || tmpdir();
const run = Date.now().toString(36);
const browser = await chromium.launch();
async function session(name, viewport, mobile) {
  const ctx = await browser.newContext({ viewport, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block' });
  await ctx.addInitScript(id => { try { localStorage.setItem('sp-est-id', id); localStorage.setItem('spyUsername', id.slice(-6)); } catch (_) {} }, `qa-est-${name}-${run}`);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  return { ctx, page, errors, name };
}
// Online nur mit Account (online-gate.js): Login-Attrappe wie in test-online-gate.mjs
async function fakeLogin(page, name) {
  await page.evaluate(n => { const real = window.SpioniroAccount || {}; const snap = { user_id: 'u-' + n, username: n, display_name: n };
    window.SpioniroAccount = Object.assign({}, real, { isLoggedIn: () => true, getSnapshot: () => snap, getUsername: () => n, getCode: () => 'AB12', getDisplayName: () => n, getUserId: () => 'u-' + n, onChange: () => () => {} });
    window.SpioniroOnlineGate && window.SpioniroOnlineGate.refresh(); }, name);
}
const q = p => p.locator('#question').textContent();
const waitLabel = (p, re) => p.waitForFunction(r => new RegExp(r).test(document.getElementById('roundLabel').textContent), re.source, { timeout: 20000 });
const noOverflow = async (page, what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${what}: horizontaler Überlauf`);
const unitState = p => p.evaluate(() => { const u = window.__estimation.unit; return { key: u.key, n: u.opts.length, baseValue: u.baseValue, derived: u.derived, opts: u.opts }; });

const H = await session('handy', { width: 390, height: 844 }, true);
const D = await session('pc', { width: 1280, height: 800 }, false);
// Bei einem Fehler: Meldung, aktueller Zustand beider Sitzungen und Screenshots ausgeben (Fehlersuche bei sporadischen Fehlschlägen)
process.on('uncaughtException', async e => {
  console.error('✗ FEHLER:', String(e.message).split(String.fromCharCode(10)).slice(0, 8).join(' | '));
  console.error('  Schritt:', global.__step);
  for (const s of [H, D]) { try { console.error(`  [${s.name}] Seitenalter=${Math.round(await s.page.evaluate(() => performance.now()))}ms URL=${s.page.url()} Label="${await s.page.locator('#roundLabel').textContent()}" Frage="${(await s.page.locator('#question').textContent()).slice(0, 60)}" Status="${await s.page.locator('#playStatus').textContent()}"`); await s.page.screenshot({ path: join(shotDir, `fehler-${s.name}.png`) }); } catch (_) {} }
  process.exit(1);
});

global.__step = 'Startmenü: Memory-Muster, beide Modi direkt erreichbar';
// ── Startmenü: Memory-Muster, beide Modi direkt erreichbar, kein Überlauf ───────────────────
for (const w of [320, 360, 390, 768, 1280]) {
  await H.page.setViewportSize({ width: w, height: 800 });
  await H.page.goto(base + '/games/estimation/');
  await H.page.locator('#smLocal').waitFor();
  await noOverflow(H.page, `Startmenü ${w}px`);
  assert.equal(await H.page.locator('#smLocal').textContent().then(t => t.trim()), 'Daily spielen');
  assert.match(await H.page.locator('#smCreate').textContent(), /Gegeneinander/);
  assert.equal(await H.page.locator('#smCode').count(), 1, 'Code-Eingabe fehlt');
  assert.equal(await H.page.locator('.est-info, .est-rules').count(), 0, 'Infokarten unter dem Menü sind wieder da');
}
await H.page.setViewportSize({ width: 390, height: 844 });
await H.page.screenshot({ path: join(shotDir, 'estimation-menu-handy.png') });
// Kopfzeile über die volle Breite, Menü-Karte mittig im Restplatz (nicht oben angeklebt)
await D.page.goto(base + '/games/estimation/'); await D.page.locator('.sm-card').waitFor(); await D.page.waitForTimeout(700);
{ const g = await D.page.evaluate(() => { const t = document.querySelector('.topbar').getBoundingClientRect(), c = document.querySelector('.sm-card').getBoundingClientRect(); return { topW: t.width, topH: t.height, vw: innerWidth, vh: innerHeight, cTop: c.top, cBottom: c.bottom }; });
  assert.ok(g.topW >= g.vw - 1, 'Kopfzeile nicht über die volle Breite'); assert.ok(g.topH >= 70, `Kopfzeile zu niedrig (${g.topH}px)`);
  const spaceTop = g.cTop - g.topH, spaceBottom = g.vh - g.cBottom; assert.ok(Math.abs(spaceTop - spaceBottom) <= 60, `Menü sitzt nicht mittig (oben ${Math.round(spaceTop)}px, unten ${Math.round(spaceBottom)}px)`); }
// Online nur mit Account: Gäste sehen die Online-Einstiege ausgegraut, ein Tipp öffnet keine Lobby (Daily bleibt frei)
{
  const G = await H.ctx.newPage();
  await G.goto(base + '/games/estimation/');
  await G.waitForFunction(() => document.getElementById('smCreate').classList.contains('og-locked'), null, { timeout: 8000 });
  await G.evaluate(() => document.getElementById('smCreate').click());
  await G.waitForTimeout(300);
  assert.ok(await G.locator('#onlineLobby.hidden').count(), 'Gast kam ohne Account in eine Lobby');
  assert.equal(await G.locator('#smLocal.og-locked').count(), 0, 'Daily darf nicht gesperrt sein');
  await G.close();
}
console.log('✓ Startmenü: Daily + Gegeneinander + Code-Eingabe, kein Überlauf bei 320–1280 px');

global.__step = 'Daily: Antwortfeld ───────────────────────────────────';
// ── Direkt-Link vom Hub („Daily Schätzfragen“): ohne Menü sofort in der ersten Frage
{ const Q = await H.ctx.newPage(); await Q.goto(base + '/games/estimation/?daily=1'); await Q.locator('#play:not(.hidden)').waitFor(); await waitLabel(Q, /Frage \d von 3/); assert.ok(await Q.locator('#home.hidden').count(), 'Menü war sichtbar'); await Q.close(); }
// ── Daily: Antwortfeld ─────────────────────────────────────────────────────────────────────
await H.page.goto(base + '/games/estimation/');
const cdp = await H.ctx.newCDPSession(H.page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });          // Mittelklasse-Handy
const viewMs = await H.page.evaluate(() => new Promise(res => {
  const t = performance.now(), el = document.getElementById('play');
  new MutationObserver((_, ob) => { if (!el.classList.contains('hidden')) { ob.disconnect(); requestAnimationFrame(() => requestAnimationFrame(() => res(Math.round(performance.now() - t)))); } }).observe(el, { attributes: true });
  document.getElementById('smLocal').click();
}));
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await waitLabel(H.page, /Frage 1 von 3/);
console.log(`  Reaktion Menü → Frageansicht: ${viewMs} ms (bis zum nächsten Frame, 4× CPU-Drossel)`);
assert.ok(viewMs < 250, `Frageansicht reagiert zu langsam (${viewMs} ms bei 4× CPU-Drossel)`);
await D.page.goto(base + '/games/estimation/'); await D.page.locator('#smLocal').click(); await waitLabel(D.page, /Frage 1 von 3/);
assert.equal(await q(D.page), await q(H.page), 'Handy und Desktop sehen nicht dieselbe erste Daily-Frage');

assert.equal(await H.page.locator('#guess').getAttribute('placeholder'), 'Deine Schätzung');
assert.doesNotMatch(await H.page.locator('#guess').getAttribute('placeholder'), /\d/, 'Platzhalter enthält eine Zahl');
const label = await H.page.locator('#answerLabel').textContent();
assert.match(label, /^(Deine Schätzung in .+|Wie oft\?)$/, 'Beschriftung nennt Einheit nicht: ' + label);
const st = await unitState(H.page);
console.log(`  Frage 1: „${label}“, Einheiten: ${st.opts.map(o => o.label).join(' | ')}`);
if (st.n > 1) assert.ok(await H.page.locator('#unitSelect').isVisible()); else assert.ok(await H.page.locator('#unitFixed').isVisible());
await H.page.screenshot({ path: join(shotDir, 'estimation-play-handy.png') });

// Fehlermeldungen
await H.page.locator('#submitBtn').click();
assert.equal(await H.page.locator('#playStatus').textContent(), 'Bitte gib eine Schätzung ein.');
assert.equal(await H.page.locator('#guess').getAttribute('aria-invalid'), 'true');
await H.page.locator('#guess').fill('0');
await H.page.locator('#submitBtn').click();
assert.match(await H.page.locator('#playStatus').textContent(), /größer als 0/);
await H.page.locator('#guess').fill('');
await H.page.locator('#guess').pressSequentially('abc');
assert.equal(await H.page.locator('#guess').inputValue(), '', 'Buchstaben wurden akzeptiert');
assert.match(await H.page.locator('#playStatus').textContent(), /Ziffern/);

// Deutsche Zahlen: getippter Punkt = Dezimalkomma, Tausenderpunkte automatisch, Einfügen eindeutig
await H.page.locator('#guess').fill('');
await H.page.locator('#guess').pressSequentially('1234567.5');
assert.equal(await H.page.locator('#guess').inputValue(), '1.234.567,5');
const paste = text => H.page.evaluate(t => { const g = document.getElementById('guess'); g.value = ''; const dt = new DataTransfer(); dt.setData('text', t); g.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertFromPaste', dataTransfer: dt, cancelable: true, bubbles: true })); return g.value; }, text);
assert.equal(await paste('1.234,5'), '1.234,5'); assert.equal(await paste('1,234.5'), '1.234,5'); assert.equal(await paste('1234'), '1.234'); assert.equal(await paste('2.5'), '2,5');
assert.equal(await paste('1,5.5.5'), '', 'mehrdeutige Zahl wurde übernommen');
assert.match(await H.page.locator('#playStatus').textContent(), /nicht eindeutig/);
// lange Zahl: Feld und Einheit überlappen nicht (320 px)
await H.page.setViewportSize({ width: 320, height: 700 });
await H.page.locator('#guess').fill(''); await H.page.locator('#guess').pressSequentially('123456789012345');
const boxes = await H.page.evaluate(() => { const r = id => document.getElementById(id).getBoundingClientRect(); const unit = [...document.querySelectorAll('.answer-unit')].find(e => e.offsetParent); return { input: r('guess'), unit: unit.getBoundingClientRect(), panel: document.querySelector('.question-panel').getBoundingClientRect() }; });
assert.ok(boxes.input.right <= boxes.unit.left + 1, 'Zahl überlappt die Einheit');
assert.ok(boxes.unit.right <= boxes.panel.right + 1, 'Einheit ragt aus dem Panel');
await noOverflow(H.page, 'Fragenansicht 320px');
await H.page.screenshot({ path: join(shotDir, 'estimation-play-320.png') });
await H.page.setViewportSize({ width: 390, height: 844 });
console.log('✓ Antwortfeld: Platzhalter ohne Beispielzahl, Einheit in der Beschriftung, deutsche Eingabe, Fehlermeldungen, kein Überlappen');

global.__step = 'Einheitenwechsel: gleicher Wert, keine Abweichung ────';
// ── Einheitenwechsel: gleicher Wert, keine Abweichung ─────────────────────────────────────
await H.page.locator('#guess').fill(''); await H.page.locator('#guess').pressSequentially('1000');
const before = await unitState(H.page);
assert.equal(before.baseValue, 1000 * before.opts.find(o => o.key === before.key).mul / before.opts.find(o => o.key === before.key).div);
if (before.n > 1) {
  const keys = before.opts.map(o => o.key);
  for (const k of [keys[keys.length - 1], keys[0], before.key]) {
    await H.page.locator('#unitSelect').selectOption(k);
    const now = await unitState(H.page);
    assert.equal(now.baseValue, before.baseValue, 'Basiswert hat sich beim Einheitenwechsel verändert');
    assert.equal(now.derived, true);
    const o = now.opts.find(x => x.key === k);
    const shown = await H.page.locator('#guess').inputValue();
    const num = Number(shown.replace(/\./g, '').replace(',', '.'));
    assert.ok(Math.abs(num * o.mul / o.div - before.baseValue) <= before.baseValue * 1e-8, `Wert ${shown} ${o.label} ≠ Ausgangswert`);
    assert.match(await H.page.locator('#answerLabel').textContent(), new RegExp(label.startsWith('Wie oft') ? 'Wie oft' : 'Deine Schätzung in'));
  }
  assert.equal(await H.page.locator('#guess').inputValue(), '1.000', 'Rückwechsel liefert nicht den Ausgangswert');
  console.log('✓ Einheitenwechsel: Wert bleibt gleich (Hin- und Rückwechsel exakt)');
} else console.log('  (Frage 1 hat nur eine Einheit – Einheitenwechsel wird in Frage 2/3 und im Backend-Test geprüft)');

global.__step = 'Taschenrechner ───────────────────────────────────────';
// ── Taschenrechner ────────────────────────────────────────────────────────────────────────
await H.page.locator('#guess').fill(''); await H.page.locator('#guess').pressSequentially('77');
await H.page.locator('#calcBtn').click();
await H.page.locator('#calcOverlay.is-open').waitFor();
assert.equal(await H.page.locator('#guess').inputValue(), '77', 'Eingabe ging beim Öffnen verloren');
for (const k of ['(', '3', '+', '4', ')', '×', '1', '2', ',', '5']) await H.page.locator(`#calcOverlay [data-k="${k}"]`).click();
assert.equal(await H.page.locator('#calcExpr').textContent(), '(3+4)×12,5');
assert.equal((await H.page.locator('#calcResult').textContent()).trim(), '= 87,5');
await H.page.screenshot({ path: join(shotDir, 'estimation-calculator-handy.png') });
await H.page.locator('#calcOverlay [data-k="back"]').click(); await H.page.locator('#calcOverlay [data-k="back"]').click();
assert.equal(await H.page.locator('#calcExpr').textContent(), '(3+4)×12');
await H.page.locator('#calcOverlay [data-k="C"]').click();
assert.equal(await H.page.locator('#calcExpr').textContent(), '0', 'Zurücksetzen leert die Rechnung nicht');
for (const k of ['5', '÷', '0']) await H.page.locator(`#calcOverlay [data-k="${k}"]`).click();
await H.page.locator('#calcApply').click();
assert.match(await H.page.locator('#calcMsg').textContent(), /Durch 0/);
assert.ok(await H.page.locator('#calcOverlay.is-open').count(), 'Rechner schloss trotz Fehler');
await H.page.locator('#calcOverlay [data-k="C"]').click();
await H.page.keyboard.type('(3+4)*12.5');                         // Tastatur: * und . werden zu × und ,
assert.equal(await H.page.locator('#calcExpr').textContent(), '(3+4)×12,5');
await H.page.keyboard.press('Escape');                            // schließt ohne etwas zu übernehmen
await H.page.waitForFunction(() => !document.getElementById('calcOverlay').classList.contains('is-open'));
assert.equal(await H.page.locator('#guess').inputValue(), '77', 'Eingabe veränderte sich beim Schließen');
assert.equal(await H.page.evaluate(() => document.activeElement.id), 'calcBtn', 'Fokus kehrt nicht zum Taschenrechner-Button zurück');
await H.page.locator('#calcBtn').click(); await H.page.locator('#calcOverlay.is-open').waitFor();
await H.page.locator('#calcOverlay [data-k="C"]').click();
await H.page.keyboard.type('(3+4)*12.5'); await H.page.locator('#calcApply').click();
await H.page.waitForFunction(() => !document.getElementById('calcOverlay').classList.contains('is-open'));
assert.equal(await H.page.locator('#guess').inputValue(), '87,5', 'Ergebnis nicht übernommen');
assert.ok(await H.page.locator('#result.hidden').count(), 'Übernehmen hat die Antwort abgeschickt');
const adopted = await unitState(H.page), adoptedOpt = adopted.opts.find(o => o.key === adopted.key);
assert.equal(adopted.baseValue, 87.5 * adoptedOpt.mul / adoptedOpt.div, 'Basiswert nach Übernahme falsch');
console.log('✓ Taschenrechner: Rechnen, Klammern, Komma, Löschen/Zurücksetzen, Fehler, Tastatur, Ergebnis übernehmen ohne Abgabe');

global.__step = 'Abgabe + Daily-Ablauf ────────────────────────────────';
// ── Abgabe + Daily-Ablauf ─────────────────────────────────────────────────────────────────
await H.page.locator('#guess').fill(''); await H.page.locator('#guess').pressSequentially('1200');
await H.page.locator('#submitBtn').click();
await H.page.locator('#result:not(.hidden)').waitFor();
assert.match(await H.page.locator('#solution').textContent(), /=/, 'Rechenweg fehlt nach Abgabe');
assert.match(await H.page.locator('#factor').textContent(), /Punkte/);
await H.page.waitForTimeout(450);
await H.page.screenshot({ path: join(shotDir, 'estimation-daily-result-handy.png') });
await H.page.locator('#nextBtn').click();
await waitLabel(H.page, /Frage 2 von 3/);
const second = await q(H.page);
await H.page.reload(); await H.page.locator('#smLocal').click();
await waitLabel(H.page, /Frage 2 von 3/);
assert.equal(await q(H.page), second, 'Neuladen verändert die Daily-Frage');
await D.page.reload(); await D.page.locator('#smLocal').click(); await waitLabel(D.page, /Frage 1 von 3/);
for (let i = 0; i < 2; i++) {
  await H.page.locator('#guess').fill('500'); await H.page.locator('#submitBtn').click();
  await H.page.locator('#result:not(.hidden)').waitFor(); await H.page.locator('#nextBtn').click();
}
await H.page.locator('#dailyDone:not(.hidden)').waitFor();
assert.match(await H.page.locator('#dailyTotal').textContent(), /von 300 Punkten/);
await H.page.screenshot({ path: join(shotDir, 'estimation-daily-done-handy.png'), fullPage: true });
console.log('✓ Daily: gleiche Fragen auf zwei Geräten, Lösung erst nach Abgabe, Fortschritt nach Neuladen, Tagesabschluss');

global.__step = 'Gegeneinander (zwei Sitzungen, Login-Attrappe für das ';
// ── Gegeneinander (zwei Sitzungen, Login-Attrappe für das Online-Gate) ───────────────────
await H.page.goto(base + '/games/estimation/'); await D.page.goto(base + '/games/estimation/');
await fakeLogin(D.page, 'Dora'); await fakeLogin(H.page, 'Hans');
await D.page.locator('#smCreate').click();
await D.page.locator('#onlineLobby:not(.hidden)').waitFor();
const code = (await D.page.locator('#lobbyCode').textContent()).trim();
await H.page.locator('#smCode').fill(code); await H.page.locator('#smJoin').click();
await H.page.locator('#onlineLobby:not(.hidden)').waitFor();
// Host-Einstellungen funktionieren sofort und erscheinen bei allen; Gäste können sie nicht ändern
const t1 = Date.now();
await D.page.locator('#lobbyRounds [data-rounds="15"]').click();
assert.equal(await D.page.locator('#lobbyRounds [data-rounds="15"]').getAttribute('aria-pressed'), 'true');
console.log(`  Chip-Auswahl sichtbar nach ${Date.now() - t1} ms`);
await D.page.locator('#lobbyTimers [data-seconds="30"]').click();
await D.page.locator('#lobbyRounds [data-rounds="8"]').click();
await D.page.locator('#lobbyTimers [data-seconds="0"]').click();
await H.page.waitForFunction(() => document.querySelector('#lobbyRounds [data-rounds="8"]').getAttribute('aria-pressed') === 'true' && document.querySelector('#lobbyTimers [data-seconds="0"]').getAttribute('aria-pressed') === 'true', null, { timeout: 15000 });
assert.equal(await H.page.locator('#lobbyRounds [data-rounds="15"]').isDisabled(), true, 'Gast darf Runden ändern');
assert.ok(await H.page.locator('#settingsNote').isVisible(), 'Hinweis „Nur der Host ändert …“ fehlt für Gäste');
await H.page.screenshot({ path: join(shotDir, 'estimation-lobby-gast-handy.png') });
await D.page.screenshot({ path: join(shotDir, 'estimation-lobby-host-pc.png') });
await D.page.locator('#inviteBtn').click(); await D.page.locator('#inviteModal:not(.hidden)').waitFor();
await D.page.locator('#inviteShareToggle').click(); await D.page.locator('#inviteQr img').waitFor({ state: 'visible', timeout: 10000 });
assert.ok((await D.page.locator('#inviteQr').getAttribute('data-qr-text')).endsWith('/games/estimation/?join=' + code), 'QR-Link falsch');
await D.page.keyboard.press('Escape'); await D.page.locator('#inviteModal.hidden').waitFor({ state: 'attached' });
await D.page.waitForFunction(() => !document.getElementById('lobbyStart').disabled, null, { timeout: 15000 });
await D.page.locator('#lobbyStart').click();
for (const s of [H, D]) await waitLabel(s.page, /Runde 1/);
assert.equal(await q(H.page), await q(D.page), 'Teilnehmer sehen nicht dieselbe Frage');
const ou = await unitState(D.page);
// Host schätzt in der letzten angebotenen Einheit, Gast in der Basiseinheit mit demselben Wert
await D.page.locator('#guess').fill('');
if (ou.n > 1) { await D.page.locator('#unitSelect').selectOption(ou.opts[ou.opts.length - 1].key); }
const hostUnit = await unitState(D.page); const hostOpt = hostUnit.opts.find(o => o.key === hostUnit.key);
await D.page.locator('#guess').pressSequentially('3'); await D.page.locator('#submitBtn').click();
await D.page.locator('#waiting:not(.hidden)').waitFor();
await H.page.waitForTimeout(1600);
assert.ok(!(await H.page.content()).includes('3 ' + hostOpt.label), 'Schätzung des Hosts vor der Auflösung sichtbar');
const hostBase = 3 * hostOpt.mul / hostOpt.div;
const gs = await unitState(H.page), guestBaseUnit = gs.opts.find(o => o.key === gs.key);
const guestTyped = Number((hostBase / (guestBaseUnit.mul / guestBaseUnit.div)).toPrecision(12));
await H.page.locator('#guess').pressSequentially(String(guestTyped).replace('.', ',')); await H.page.locator('#submitBtn').click();
for (const s of [H, D]) await s.page.locator('#result:not(.hidden)').waitFor({ timeout: 15000 });
assert.equal(await H.page.locator('#resultBoard .result-row').count(), 2, 'Auflösung zeigt nicht beide Schätzungen');
const pts = await H.page.locator('#resultBoard .result-row b').allTextContents();
assert.equal(pts[0], pts[1], `Gleicher Wert in verschiedenen Einheiten wurde unterschiedlich bewertet (${pts})`);
const guesses = await H.page.locator('#resultBoard small').allTextContents();
assert.equal(guesses[0].split(' · ')[0], guesses[1].split(' · ')[0], 'Gespeicherte Schätzungen unterscheiden sich: ' + guesses);
await D.page.waitForTimeout(450);
// Ergebnis: Abweichung klar benannt, Rechenweg erst nach Klick sichtbar
assert.match(await D.page.locator('#factorDirection').textContent(), /Zu wenig|Zu viel|Volltreffer|Keine Schätzung/);
assert.match(await D.page.locator('#missDetail').textContent(), /zu wenig|zu viel|Genau richtig|keine Schätzung/);
assert.ok(await D.page.locator('#miss .miss-track').isVisible(), 'Abweichungsleiste fehlt');
assert.equal(await D.page.locator('#solution').isVisible(), false, 'Rechenweg ist ohne Klick sichtbar');
await D.page.locator('#explainSum').click();
assert.equal(await D.page.locator('#solution').isVisible(), true, 'Rechenweg erscheint nicht nach Klick');
assert.match(await D.page.locator('#explainSum').textContent(), /verbergen/);
await D.page.screenshot({ path: join(shotDir, 'estimation-online-result-pc.png') });
console.log(`✓ Gegeneinander: Einstellungen, Einladen (QR), gemeinsame Frage, verborgene Schätzungen, gleiche Wertung (${hostOpt.label} / ${guestBaseUnit.label}), Rechenweg erst nach Klick`);
for (const s of [H, D]) await s.page.locator('#nextBtn').click();
for (const s of [H, D]) await waitLabel(s.page, /Runde 2/);
await D.page.locator('#backLink').click(); await D.page.locator('.c-confirm [data-ok]').click();   // Pfeil oben links: Lobby verlassen (mit Warnung)
await D.page.locator('#smCreate').waitFor({ state: 'visible' });
assert.deepEqual([...H.errors, ...D.errors], [], 'Browserfehler');
// Reduzierte Bewegung: keine Übergangs-/Einblend-Animationen, Bedienung unverändert
{
  const R = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await R.addInitScript(id => { try { localStorage.setItem('sp-est-id', id); } catch (_) {} }, `qa-est-reduced-${run}`);
  const P = await R.newPage();
  await P.goto(base + '/games/estimation/'); await P.locator('#smLocal').click(); await waitLabel(P, /Frage 1 von 3/);
  const css = await P.evaluate(() => { const g = id => getComputedStyle(document.querySelector(id)); return { view: g('#play').animationName, sheet: g('.calc-sheet').transitionDuration, overlay: g('#calcOverlay').transitionDuration, chip: g('.chip').transitionDuration }; });
  assert.equal(css.view, 'none', 'Ansichtswechsel animiert trotz reduzierter Bewegung');
  const instant = v => v.split(',').every(x => parseFloat(x) <= 0.001);          // cartoon.css setzt 1e-6 s statt 0
  assert.ok(instant(css.sheet) && instant(css.overlay) && instant(css.chip), 'Übergänge laufen trotz reduzierter Bewegung: ' + JSON.stringify(css));
  await P.locator('#calcBtn').click(); await P.locator('#calcOverlay.is-open').waitFor();
  await R.close();
  console.log('✓ Reduzierte Bewegung: keine Animationen, Rechner öffnet trotzdem');
}
await browser.close();
console.log('Screenshots:', shotDir);
