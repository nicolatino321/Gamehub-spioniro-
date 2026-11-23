// Minesweeper: private Räume (Kartenrennen · Minen auf Zeit) mit mehreren getrennten Browser-Clients.
//   node scripts/serve-local.mjs 3100 &   node scripts/test-minesweeper-room.mjs [http://127.0.0.1:3100] [--shots]
//   PW_CHANNEL=chrome nutzt das installierte Chrome. Braucht Supabase Realtime (sonst: übersprungen).
// Geprüft: Startseite/Solo-Menü (Reihenfolge, Fortsetzen), Raum über die normale Oberfläche erstellen/beitreten,
//   Einstellungen rechts/darunter, verzögert ladender Client, gemeinsamer Countdown und Zeitbasis, identischer Startbereich,
//   Kartenrennen (Sieg, Mine, Zeit ohne Sieger), Minen auf Zeit (Punkte, Fehler, Kartenfolge bei unterschiedlichem Tempo,
//   Zeitablauf, Gleichstand), Eingaben vor/nach Countdown und Zeitlimit, doppelte/verspätete Züge, gleiches Ergebnis überall.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('../games/minesweeper/logic.js');
const M = require('../games/minesweeper/match.js');

const base = (process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3100').replace(/\/$/, '');
const shots = process.argv.includes('--shots');
const OUT = 'test-artifacts/minesweeper-room';
if (shots) mkdirSync(OUT, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const errors = [];

async function open(name, vp = { width: 1280, height: 800 }, o = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!o.touch, isMobile: !!o.touch, deviceScaleFactor: 1 });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); localStorage.removeItem('sp-mines-room-cfg-v1'); } catch (_) {} });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(name + ': ' + e.message));
  await page.goto(base + '/games/minesweeper/' + (o.query != null ? o.query : '?rooms=1'), { waitUntil: 'domcontentloaded' });   // ?rooms=1: Räume freischalten (sonst „noch nicht fertig“)
  await page.waitForFunction(() => window.MinesRoom && window.MinesApp && window.SpioniroAccount && window.SpioniroStartMenu);
  if (!o.guest) await page.evaluate(n => { const A = window.SpioniroAccount; A.isLoggedIn = () => true; A.getDisplayName = () => n; A.getUsername = () => n; A.getCode = () => '0000'; }, name);
  return { ctx, page, name };
}
const dbg = (P, fn, arg) => P.page.evaluate(fn, arg);
const ST = P => dbg(P, () => window.MinesRoom.debug.ST && JSON.parse(JSON.stringify(window.MinesRoom.debug.ST)));
const waitPhase = (P, ph, ms = 30000) => P.page.waitForFunction(p => window.MinesRoom.debug.ST && window.MinesRoom.debug.ST.phase === p, ph, { timeout: ms }).then(() => true).catch(() => false);
const view = P => P.page.evaluate(() => document.getElementById('app').dataset.view);

/** Host erstellt über die Oberfläche einen Raum, Gast tritt über Code-Eingabe bei. */
async function room(vpHost, vpGuest, cfg, extraGuests = 0) {
  const A = await open('Anna', vpHost), B = await open('Ben', vpGuest, { touch: vpGuest && vpGuest.touch });
  await A.page.click('#smCreate');
  const code = await A.page.waitForFunction(() => window.MinesRoom.debug.ST && window.MinesRoom.debug.ST.code, null, { timeout: 20000 }).then(h => h.jsonValue()).catch(() => null);
  if (!code) return { A, B, code: null };
  await B.page.fill('#smCode', code); await B.page.click('#smJoin');
  await A.page.waitForFunction(() => window.MinesRoom.debug.ST.players.length === 2, null, { timeout: 20000 });
  const extra = [];
  for (let i = 0; i < extraGuests; i++) { const E = await open('Gast' + (i + 1)); await E.page.fill('#smCode', code); await E.page.click('#smJoin'); extra.push(E); }
  // Einstellungen wie der Host (über die Chips der Lobby)
  if (cfg) for (const [k, v] of Object.entries(cfg)) await A.page.click(`#lobby [data-key="${k}"] .chip[data-v="${v}"]`);
  return { A, B, code, extra };
}
async function startMatch(A, limit) {
  if (limit) await A.page.evaluate(l => window.MinesRoom.debug.setLimit(l), limit);
  await A.page.click('#lobby [data-r="start"]');
}
/** Karte des Spielers aus dem Seed nachrechnen (wie der Host), unabhängig vom Browser. */
const cardOf = (st, n) => M.makeCard(st.seed, st.cfg.diff, n);
const openSet = P => P.page.evaluate(() => Array.from(document.querySelectorAll('.ms-grid .c.o')).map(e => Number(e.dataset.i)).sort((a, b) => a - b));
const runState = P => dbg(P, () => { const r = window.MinesRoom.debug.run; return r && { card: r.card, pts: r.pts, total: r.total, cards: r.cards, errors: r.errors, status: r.status, opened: r.opened }; });
const endText = P => P.page.evaluate(() => ({ title: document.getElementById('endTitle').textContent, reason: document.getElementById('endReason').textContent, rows: Array.from(document.querySelectorAll('#endList .ms-res')).map(e => e.innerText.replace(/\s+/g, ' ').trim()) }));
const closeAll = async (...Ps) => { for (const P of Ps.flat()) if (P) await P.ctx.close(); };

try {
  /* ───── Räume noch nicht freigegeben ───── */
  console.log('Räume gesperrt (Standard)');
  {
    const P = await open('Tester', { width: 1280, height: 800 }, { query: '' });
    ok(await P.page.locator('#smCreate').getAttribute('aria-disabled') === 'true' && await P.page.locator('#smJoin').getAttribute('aria-disabled') === 'true', 'Raum erstellen und Raum beitreten sind ausgegraut');
    ok(/noch nicht fertig/i.test(await P.page.locator('#smCreate').innerText()), 'Hinweis „noch nicht fertig“ am Knopf');
    ok(/noch nicht fertig/.test(await P.page.locator('#homeStatus').innerText()), 'Hinweis im Startmenü');
    await P.page.click('#smCreate', { force: true });
    await P.page.waitForTimeout(300);
    ok(await view(P) === 'menu' && await P.page.evaluate(() => !window.MinesRoom.debug.ST && window.MinesRoom.debug.mode === 'none'), 'Raum erstellen tut nichts (kein Raum, kein Wechsel)');
    await P.page.fill('#smCode', '12345', { force: true }); await P.page.click('#smJoin', { force: true });
    await P.page.waitForTimeout(300);
    ok(await P.page.evaluate(() => window.MinesRoom.debug.mode === 'none'), 'Beitreten tut nichts');
    ok(await P.page.locator('#smLocal').getAttribute('aria-disabled') === null, 'Solo bleibt frei');
    if (shots) await P.page.screenshot({ path: `${OUT}/start-ohne-raeume.png` });
    await closeAll(P);
    const Q = await open('Tester', { width: 1280, height: 800 }, { query: '?join=12345' });
    await Q.page.waitForTimeout(1500);
    ok(await Q.page.evaluate(() => window.MinesRoom.debug.mode === 'none') && await view(Q) === 'menu', 'Einladungslink führt nicht in einen Raum');
    await closeAll(Q);
  }

  /* ───── Startseite und Solo-Menü ───── */
  console.log('Startseite und Solo-Menü');
  {
    const P = await open('Tester', { width: 1280, height: 800 });
    const y = id => P.page.locator(id).boundingBox().then(b => b.y);
    const [ys, yc, yj] = [await y('#smLocal'), await y('#smCreate'), await y('#smJoin')];
    ok(ys < yc && yc < yj, 'Reihenfolge von oben: Solo, Raum erstellen, Raum beitreten');
    ok((await P.page.locator('#smJoin').innerText()).includes('Raum beitreten'), 'Beschriftung „Raum beitreten“');
    ok(await P.page.locator('#smRoom, #smQueue, #queueGo').count() === 0, 'keine öffentliche Gegnersuche / kein Matchmaking');
    ok(await P.page.locator('#btnBoard, #soloBoard, #soloStats, #menuBoard, #menuStats, #boardDialog, #statsDialog').count() === 0, 'keine Statistik, keine Bestenliste');
    await P.page.click('#smLocal');
    await P.page.waitForSelector('#screenSolo:not(.hidden)');
    ok(await P.page.locator('#soloResume').isHidden(), 'ohne Spielstand kein „Fortsetzen“');
    // vorhandener Spielstand: „Fortsetzen“ als eigene Aktion, „Neues Spiel“ mit Abstand darunter
    await P.page.evaluate(() => {
      const N = window.MinesNet;
      N.creds = () => ({ u: 'x', c: '0000' }); N.available = () => true;
      N.profile = async () => ({ solo: { id: 'r1', token: 't1', status: 'playing', difficulty: 'intermediate' } });
      N.runState = async () => ({ status: 'playing', difficulty: 'intermediate', cells: [[0, 0], [1, 1], [2, 1]], elapsed_ms: 7000 });
      N.act = async () => ({ status: 'playing', cells: [], revealed: 3, safe_total: 216 });
    });
    await P.page.waitForTimeout(2500);          // eine eventuell noch laufende echte Profil-Abfrage (Testkonto ist ungültig) abwarten
    await P.page.evaluate(() => window.MinesApp.loadProfile());
    await P.page.waitForSelector('#soloResume:not(.hidden)', { timeout: 5000 });
    await P.page.waitForTimeout(500);
    const rb = await P.page.locator('#soloResumeBtn').boundingBox(), nb = await P.page.locator('#soloStart').boundingBox();
    ok(rb && nb && rb.y + rb.height + 20 < nb.y, `„Fortsetzen“ steht über „Neues Spiel“ mit Abstand (${Math.round(nb.y - rb.y - rb.height)} px)`);
    ok((await P.page.locator('#soloResumeInfo').innerText()).includes('Mittel'), 'Fortsetzen nennt die Runde (Mittel)');
    if (shots) await P.page.screenshot({ path: `${OUT}/solo-fortsetzen.png` });
    await P.page.click('#soloResumeBtn');
    await P.page.waitForSelector('#screenPlay:not(.hidden)');
    await P.page.waitForTimeout(300);
    ok(await P.page.locator('.ms-grid .c').count() === 256 && await P.page.locator('.ms-grid .c.o').count() === 3, 'alter Spielstand wird fortgesetzt (16 × 16, 3 offene Felder)');
    const t0 = await P.page.locator('#timeValue').innerText();
    ok(/^[0-9]+,[0-9]{2}$/.test(t0) && Number(t0.replace(',', '.')) >= 7, 'Zeit läuft ab dem gespeicherten Stand weiter (' + t0 + ')');
    await closeAll(P);
  }

  /* ───── Raum über die normale Oberfläche ───── */
  console.log('Raum erstellen und beitreten (Oberfläche)');
  const probe = await open('Anna'); const canNet = await probe.page.evaluate(() => { try { return !!(window.ENV || window.SUPABASE_URL) && window.MinesNet.available(); } catch (_) { return false; } }); await closeAll(probe);
  if (!canNet) { console.log('  – übersprungen (kein Supabase/Realtime konfiguriert)'); }
  else {
    let { A, B, code } = await room({ width: 1280, height: 800 }, { width: 390, height: 844, touch: true });
    if (!code) { console.log('  – übersprungen (Realtime nicht erreichbar)'); await closeAll(A, B); }
    else {
      ok(/^\d{5}$/.test(code), 'Raumcode ' + code);
      await B.page.waitForFunction(() => document.getElementById('app').dataset.view === 'lobby' && /Anna/.test(document.getElementById('lobby').innerText), null, { timeout: 8000 }).catch(() => {});
      ok(await view(A) === 'lobby' && await view(B) === 'lobby', 'beide sehen die Lobby');
      ok((await A.page.locator('#lobby .lobby-list .lp').allInnerTexts()).join('|').includes('Ben'), 'Host sieht, wer beigetreten ist');
      ok((await B.page.locator('#lobby .lobby-list .lp').allInnerTexts()).join('|').includes('Anna'), 'Gast sieht die Mitspieler');
      ok(await A.page.locator('#lobby .room-code').innerText().then(t => t.includes(code)), 'Code in der Lobby, per Tipp kopierbar');
      ok(await A.page.locator('#lobby [data-r="invite"]').count() === 1, 'Einladen (Link/QR/Freunde) vorhanden');
      // Einstellungen: Desktop rechts neben der Lobby, Handy darunter
      const pos = async P => P.page.evaluate(() => { const r = e => e.getBoundingClientRect(); const s = r(document.querySelector('#lobby .settings')), pp = r(document.querySelector('#lobby [data-r="playerspanel"]')); return { sx: s.left, sy: s.top, px: pp.left, pw: pp.width, py: pp.top, ph: pp.height }; });
      const pa = await pos(A), pb = await pos(B);
      ok(pa.sx >= pa.px + pa.pw - 2, 'Desktop: Einstellungen rechts neben der Lobby');
      ok(pb.sy >= pb.py + pb.ph - 2 && Math.abs(pb.sx - pb.px) < 8, 'Handy: Einstellungen unter der Lobby');
      ok(await B.page.locator('#lobby [data-r="start"]').isHidden(), 'Gast hat keinen Start-Knopf');
      const chips = await A.page.locator('#lobby .chips [data-v]').evaluateAll(es => es.map(e => e.textContent.trim()));
      ok(['Kartenrennen', 'Minen auf Zeit', 'Anfänger', 'Mittel', 'Experte', '1 Min.', '5 Min.'].every(x => chips.includes(x)) && !chips.some(x => /6 Min|10 Min/.test(x)), 'Schwierigkeit, Zeitlimit (höchstens 5 Min.) und genau zwei Spielziele');
      await A.page.click('#lobby [data-key="goal"] .chip[data-v="time"]');
      ok((await A.page.locator('#lobby [data-desc]').allInnerTexts()).some(t => /meisten bestätigten Minen/.test(t)), 'Modusauswahl nennt in einem Satz, wer gewinnt (Minen auf Zeit)');
      await A.page.click('#lobby [data-key="goal"] .chip[data-v="race"]');
      ok((await A.page.locator('#lobby [data-desc]').allInnerTexts()).some(t => /zuerst alle sicheren Felder/.test(t)), 'Modusauswahl nennt in einem Satz, wer gewinnt (Kartenrennen)');
      await B.page.waitForFunction(() => window.MinesRoom.debug.ST.cfg.goal === 'race');
      if (shots) { await A.page.screenshot({ path: `${OUT}/lobby-desktop.png` }); await B.page.screenshot({ path: `${OUT}/lobby-phone.png` }); }

      /* ───── Kartenrennen: verzögert ladender Client, Countdown, Startbereich, Sieg ───── */
      console.log('Kartenrennen');
      await B.page.evaluate(() => window.MinesRoom.debug.setLoadDelay(3500));
      const tStart = Date.now();
      await startMatch(A, 40);
      await A.page.waitForFunction(() => window.MinesRoom.debug.ST.phase === 'loading', null, { timeout: 5000 });
      await A.page.waitForTimeout(2000);
      let st = await ST(A);
      ok(st.phase === 'loading', 'Host wartet, solange ein Client die Karte noch lädt (Phase: ' + st.phase + ')');
      ok(await A.page.locator('#countdown').innerText().then(t => /Karte wird geladen/.test(t)), 'Anzeige „Karte wird geladen“ mit Bereit-Zähler');
      ok(await waitPhase(A, 'countdown', 15000), 'nach dem Laden aller beginnt der gemeinsame Countdown');
      ok(Date.now() - tStart >= 3300, 'Countdown erst nach dem langsamsten Client (' + (Date.now() - tStart) + ' ms)');
      st = await ST(A);
      const exp = cardOf(st, 0);
      const openA = await openSet(A), openB = await openSet(B);
      ok(JSON.stringify(openA) === JSON.stringify(openB) && openA.length === exp.open.length && openA.length > 1, `identischer, sicherer Startbereich bei allen (${openA.length} Felder)`);
      ok(openA.every(i => !exp.mines[i]), 'Startbereich enthält keine Mine');
      // Zeitbasis: beide Uhren stimmen überein
      const skew = await Promise.all([A, B].map(P => P.page.evaluate(() => window.MinesRoom.debug.hostNow()))).then(([a, b]) => Math.abs(a - b));
      ok(skew < 400, `Host- und Gast-Uhr liegen zusammen (${skew} ms Abstand)`);
      const cdA = await A.page.locator('#countdown').innerText(), cdB = await B.page.locator('#countdown').innerText();
      ok(/[123]/.test(cdA) && /[123]/.test(cdB), 'Countdown läuft bei beiden');
      if (shots) { await A.page.screenshot({ path: `${OUT}/countdown-desktop.png` }); await B.page.screenshot({ path: `${OUT}/countdown-phone.png` }); }
      // Eingabe vor dem Start (nach Anzeige des Countdowns): wirkungslos
      const safeCell = i => { const c = exp; return i; };
      const hidden = []; for (let i = 0; i < exp.total; i++) if (!exp.mines[i] && !openA.includes(i)) hidden.push(i);
      await A.page.evaluate(c => window.MinesRoom.debug.move('reveal', c), hidden[0]);
      await B.page.evaluate(c => window.MinesRoom.debug.move('reveal', c), hidden[0]);
      ok((await openSet(A)).length === openA.length && (await openSet(B)).length === openA.length, 'Eingaben vor dem Startzeitpunkt werden ignoriert');
      ok(await waitPhase(A, 'play', 10000) && await waitPhase(B, 'play', 10000), 'beide wechseln zum selben Startzeitpunkt ins Spiel');
      await A.page.waitForTimeout(250);
      // erster echter Klick per Maus bei A
      const cellB = await A.page.locator(`.ms-grid .c[data-i="${hidden[0]}"]`).boundingBox();
      await A.page.mouse.click(cellB.x + cellB.width / 2, cellB.y + cellB.height / 2);
      await A.page.waitForTimeout(300);
      ok((await openSet(A)).length > openA.length, 'direkt nach dem Start nimmt das Feld Eingaben an (Mausklick)');
      // B löst die Karte: alle sicheren Felder
      for (const c of hidden) await B.page.evaluate(c2 => window.MinesRoom.debug.move('reveal', c2), c);
      ok(await waitPhase(A, 'end', 10000) && await waitPhase(B, 'end', 10000), 'Sieg beendet die Runde sofort bei allen');
      await A.page.waitForSelector('#screenEnd:not(.hidden)'); await B.page.waitForSelector('#screenEnd:not(.hidden)');
      const eA = await endText(A), eB = await endText(B);
      ok(eB.title === 'Du hast gewonnen!' && eA.title === 'Ben gewinnt!', `Ergebnis: „${eA.title}“ / „${eB.title}“`);
      ok(JSON.stringify(eA.rows.map(r => r.replace(/\s*\(Du\)\s*/, ' '))) === JSON.stringify(eB.rows.map(r => r.replace(/\s*\(Du\)\s*/, ' '))) && eA.rows.length === 2, 'gleiche Rangliste auf beiden Geräten');
      ok(eA.rows[0].includes('Ben'), 'Sieger steht auf Platz 1');
      ok(await B.page.locator('#endRematch').isHidden() && await A.page.locator('#endRematch').isVisible(), 'nur der Host startet eine neue Runde');
      if (shots) { await A.page.screenshot({ path: `${OUT}/end-race-desktop.png` }); await B.page.screenshot({ path: `${OUT}/end-race-phone.png` }); }

      // Revanche: Mine auslösen, beide ausgeschieden → kein Sieger
      await A.page.click('#endRematch');
      ok(await waitPhase(A, 'countdown', 20000) && await waitPhase(B, 'countdown', 20000), 'Revanche startet einen neuen Countdown');
      st = await ST(A);
      const c2 = cardOf(st, 0);
      ok(c2.mines.some((m, i) => m) && JSON.stringify(Array.from(c2.mines)) !== JSON.stringify(Array.from(exp.mines)), 'neuer Seed → neue Karte');
      await waitPhase(A, 'play', 10000);
      const mineAt = L.mineList(c2.mines)[0];
      await A.page.evaluate(c => window.MinesRoom.debug.move('reveal', c), mineAt);
      await A.page.waitForTimeout(500);
      st = await ST(A);
      ok(st.phase === 'play' && st.players.find(p => p.name === 'Anna').st === 'dead', 'Mine ausgelöst: nur Anna scheidet aus, das Match läuft weiter');
      await B.page.evaluate(c => window.MinesRoom.debug.move('reveal', c), mineAt);
      ok(await waitPhase(A, 'end', 8000) && await waitPhase(B, 'end', 8000), 'alle ausgeschieden → Runde endet');
      const e2 = await endText(B);
      ok(e2.title === 'Niemand gewinnt' && /ausgeschieden/.test(e2.reason), `ohne Sieger: „${e2.title}“ – ${e2.reason}`);

      /* ───── Kartenrennen: Zeit läuft ab ───── */
      await A.page.click('#endLobby');
      ok(await waitPhase(B, 'lobby', 10000) && await view(B) === 'lobby', 'Host holt alle zurück in die Lobby');
      await startMatch(A, 9);
      ok(await waitPhase(A, 'end', 40000) && await waitPhase(B, 'end', 40000), 'Zeitablauf ohne gelöste Karte beendet die Runde');
      const e3 = await endText(A);
      ok(e3.title === 'Niemand gewinnt' && /Zeit abgelaufen/.test(e3.reason), `Zeit ohne Sieger: „${e3.title}“`);

      /* ───── Minen auf Zeit ───── */
      console.log('Minen auf Zeit');
      await A.page.click('#endLobby'); await waitPhase(B, 'lobby', 10000);
      await A.page.click('#lobby [data-key="goal"] .chip[data-v="time"]');
      await B.page.evaluate(() => window.MinesRoom.debug.setLoadDelay(0));
      await startMatch(A, 14);
      ok(await waitPhase(A, 'countdown', 20000), 'Countdown');
      st = await ST(A);
      ok(st.cfg.goal === 'time' && st.limitSec === 14, 'Match im Modus „Minen auf Zeit“');
      ok(await A.page.locator('#modeFlag').innerText().then(t => /Mine markieren/.test(t)) && await A.page.locator('#modeReveal').innerText().then(t => /Aufdecken/.test(t)), 'klare Beschriftung: „Aufdecken“ und „Mine markieren“');
      ok(/Fehler/.test(await A.page.locator('#helpLine').innerText()), 'Hilfezeile erklärt Aufdecken, Markieren und Fehler');
      await waitPhase(A, 'play', 10000); await A.page.waitForTimeout(300);
      // A: Karte 1 lösen, Karte 2 teilweise; B: nur Karte-1-Punkte, dann Fehler
      const mv = (P, a, c) => P.page.evaluate(([a2, c2]) => window.MinesRoom.debug.move(a2, c2), [a, c]);
      const c0 = cardOf(st, 0), mines0 = L.mineList(c0.mines);
      for (const m of mines0.slice(0, 3)) await mv(A, 'flag', m);
      let ra = await runState(A);
      ok(ra.pts === 3 && ra.total === 0, 'Punkte der aktuellen Karte sofort sichtbar (3), Gesamtstand 0');
      ok(await A.page.locator('#roomInfo').innerText().then(t => /3 von 10 Minen/.test(t)), 'Anzeige „3 von 10 Minen bestätigt“');
      await mv(A, 'flag', mines0[0]);
      ok((await runState(A)).pts === 3, 'dieselbe Mine zweimal bringt keinen zweiten Punkt');
      for (const m of mines0.slice(3)) await mv(A, 'flag', m);
      ra = await runState(A);
      ok(ra.card === 1 && ra.total === 10 && ra.pts === 0, 'Karte gelöst: 10 Punkte fest übernommen, Karte 2 geladen');
      // B: langsamer – gleiche Karte 1, dann Fehler nach 2 Punkten
      for (const m of mines0.slice(0, 2)) await mv(B, 'flag', m);
      const sane = []; for (let i = 0; i < c0.total; i++) if (!c0.mines[i] && !(c0.open.some(o => o[0] === i))) sane.push(i);
      await mv(B, 'flag', sane[0]);
      let rb = await runState(B);
      ok(rb.card === 1 && rb.pts === 0 && rb.total === 0 && rb.errors === 1, 'Fehler: Punkte der Karte weg, direkt Karte 2');
      const mB = await B.page.evaluate(() => Array.from(window.MinesRoom.debug.run.c.mines).join('')), mA = await A.page.evaluate(() => Array.from(window.MinesRoom.debug.run.c.mines).join(''));
      ok(mA === mB && mA === Array.from(cardOf(st, 1).mines).join(''), 'Karte 2 ist für beide gleich – trotz unterschiedlichem Tempo');
      const tl1 = await A.page.locator('#timeValue').innerText();
      ok(/^0:[0-9]{2}$/.test(tl1), 'Restzeit läuft weiter, wird beim Kartenwechsel nicht zurückgesetzt (' + tl1 + ')');
      // verspäteter / doppelter Zug für Karte 1 per Rohnachricht (Gast B)
      await A.page.waitForFunction(() => { const p = window.MinesRoom.debug.ST.players.find(q => q.name === 'Ben'); return p && p.ack >= 3; }, null, { timeout: 8000 }).catch(() => {});
      const before = (await ST(A)).players.find(p => p.name === 'Ben');
      await B.page.evaluate(([m]) => { const d = window.MinesRoom.debug; d.sendRaw({ t: 'mv', from: d.myId, seq: d.seq, card: 0, a: 'flag', c: m, ct: Math.round(d.hostNow()) }); d.sendRaw({ t: 'mv', from: d.myId, seq: d.seq + 1, card: 0, a: 'flag', c: m, ct: Math.round(d.hostNow()) }); }, [mines0[5]]);
      await A.page.waitForTimeout(1200);
      const after = (await ST(A)).players.find(p => p.name === 'Ben');
      ok(after.pts === before.pts && after.total === before.total && after.card === before.card, 'verspätete und doppelte Eingaben der alten Karte vergeben nichts und landen nicht auf Karte 2');
      // A: Karte 2 teilweise (2 Punkte), dann läuft die Zeit ab
      const mines1 = L.mineList(cardOf(st, 1).mines);
      for (const m of mines1.slice(0, 2)) await mv(A, 'flag', m);
      // direkt vor Ablauf des Zeitlimits: der Zug zählt noch
      await A.page.waitForFunction(() => { const d = window.MinesRoom.debug; return d.ST.endAt - d.hostNow() < 400; }, null, { timeout: 30000 });
      await mv(A, 'flag', mines1[2]);
      ok((await runState(A)).pts === 3, 'Zug direkt vor Ablauf des Zeitlimits wird angenommen');
      ok(await waitPhase(A, 'settling', 25000), 'Zeitlimit läuft ab (Nachfrist beginnt)');
      // direkt nach Ablauf: lokal gesperrt …
      await mv(A, 'flag', mines1[3]);
      ok((await runState(A)).pts === 3, 'Eingaben nach Ablauf des Zeitlimits sind gesperrt');
      // … und vom Host abgelehnt, auch wenn sie als Rohnachricht mit späterem Zeitstempel ankommen; ein Zug mit Zeitstempel VOR dem Ende,
      // der erst in der Nachfrist eintrifft, zählt noch
      await B.page.evaluate(([m1, m2]) => {
        const d = window.MinesRoom.debug, me = d.ST.players.find(p => p.id === d.myId), end = d.ST.endAt;
        d.sendRaw({ t: 'mv', from: d.myId, seq: me.ack + 1, card: me.card, a: 'flag', c: m1, ct: end + 400 });
        d.sendRaw({ t: 'mv', from: d.myId, seq: me.ack + 2, card: me.card, a: 'flag', c: m2, ct: end - 50 });
      }, [mines1[0], mines1[1]]);
      ok(await waitPhase(A, 'end', 15000) && await waitPhase(B, 'end', 15000), 'Ergebnis steht nach der Nachfrist fest');
      const f1 = await endText(A), f2 = await endText(B);
      ok(f1.title === 'Du hast gewonnen!' && f2.title === 'Anna gewinnt!', `Sieger nach Punkten: „${f1.title}“ / „${f2.title}“`);
      const stEnd = await ST(A), rowA = stEnd.result.rows.find(r => r.name === 'Anna'), rowB = stEnd.result.rows.find(r => r.name === 'Ben');
      ok(rowA.score === 13 && rowB.score === 1, `Endstand: Anna 13 (10 gesichert + 3 laufende Karte), Ben 1 – der verspätet eingetroffene Zug vor Zeitende zählt, der nach Zeitende nicht (${rowA.score}/${rowB.score})`);
      ok(JSON.stringify(f1.rows.map(r => r.replace(/\s*\(Du\)\s*/, ' '))) === JSON.stringify(f2.rows.map(r => r.replace(/\s*\(Du\)\s*/, ' '))), 'gleiches Ergebnis auf beiden Geräten');
      ok(rowA.cards === 1, 'abgeschlossene Karten werden mitgezählt, entscheiden aber nicht');
      if (shots) { await A.page.screenshot({ path: `${OUT}/end-time-desktop.png` }); await B.page.screenshot({ path: `${OUT}/end-time-phone.png` }); }

      // Gleichstand: beide ohne Punkte
      await A.page.click('#endLobby'); await waitPhase(B, 'lobby', 10000);
      await startMatch(A, 6);
      ok(await waitPhase(A, 'end', 40000) && await waitPhase(B, 'end', 40000), 'Match ohne Punkte endet');
      const tie = await endText(B);
      ok(tie.title === 'Unentschieden!', `Gleichstand: „${tie.title}“`);
      ok(await A.page.locator('#endLeave').isVisible(), 'Raum verlassen möglich');
      await B.page.click('#endLeave');
      ok(await B.page.waitForFunction(() => document.getElementById('app').dataset.view === 'menu', null, { timeout: 5000 }).then(() => true).catch(() => false), 'Gast verlässt den Raum über die Oberfläche');
      await closeAll(A, B);
    }
  }

  /* ───── Spielfeld auf allen Größen (Minen auf Zeit, Experte) ───── */
  console.log('Bildschirmgrößen');
  if (canNet) {
    const VPS = [
      { name: 'pc', width: 1440, height: 900 }, { name: 'ipad-hoch', width: 820, height: 1180, touch: true }, { name: 'ipad-quer', width: 1180, height: 820, touch: true },
      { name: 'handy-hoch', width: 390, height: 844, touch: true }, { name: 'handy-quer', width: 844, height: 390, touch: true },
    ];
    for (const vp of VPS) {
      const { A, B, code } = await room({ width: vp.width, height: vp.height, touch: vp.touch }, { width: 800, height: 600 }, { goal: 'time', diff: 'expert' });
      if (!code) { console.log('  – übersprungen'); await closeAll(A, B); break; }
      const noScroll = async lbl => { const r = await A.page.evaluate(() => ({ sw: document.scrollingElement.scrollWidth, w: innerWidth })); ok(r.sw <= r.w + 1, `${vp.name} ${lbl}: kein seitliches Scrollen`); };
      await noScroll('Lobby');
      if (shots) await A.page.screenshot({ path: `${OUT}/lobby-${vp.name}.png` });
      await startMatch(A, 20);
      await waitPhase(A, 'countdown', 20000);
      await A.page.waitForTimeout(500);
      if (shots) await A.page.screenshot({ path: `${OUT}/countdown-${vp.name}.png` });
      await waitPhase(A, 'play', 10000); await A.page.waitForTimeout(600);
      const lay = await A.page.evaluate(() => {
        const r = s => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.getBoundingClientRect() : null; };
        const view = r('#view'), bar = r('#roomBar'), hud = r('#hud'), info = r('#roomInfo'), cell = r('.ms-grid .c');
        const over = (a, b) => a && b && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        return { view: view && [view.width, view.height], cellW: cell && cell.width, overBar: over(view, bar), overHud: over(view, hud), overInfo: over(view, info), timerIn: !!hud && hud.top >= 0 && hud.bottom <= innerHeight, barTop: bar && bar.top, scroll: document.scrollingElement.scrollWidth <= innerWidth + 1 };
      });
      ok(lay.view && lay.view[0] > 200 && lay.view[1] > 120, `${vp.name}: Spielfläche hat Platz (${lay.view && lay.view.map(Math.round).join('×')})`);
      ok(!lay.overBar && !lay.overHud && !lay.overInfo, `${vp.name}: Timer, Punktestand und Spielerleiste verdecken das Feld nicht`);
      ok(lay.cellW >= (vp.touch ? 12 : 17), `${vp.name}: Experten-Feld bedienbar (Feldgröße ${lay.cellW && lay.cellW.toFixed(1)} px, Zoom/Verschieben möglich)`);
      ok(lay.scroll, `${vp.name}: kein seitliches Scrollen im Spiel`);
      if (shots) await A.page.screenshot({ path: `${OUT}/play-${vp.name}.png` });
      if (vp.touch) {
        // Aufdecken und Markieren per Touch unterscheiden: Tippen im Modus „Aufdecken“ deckt auf, Markieren braucht den Modus-Schalter
        const cdp = await A.ctx.newCDPSession(A.page);
        const tap = async p => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 0 }] }); await A.page.waitForTimeout(40); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await A.page.waitForTimeout(150); };
        const long = async p => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 0 }] }); await A.page.waitForTimeout(560); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await A.page.waitForTimeout(150); };
        const target = await A.page.evaluate(() => { const r = window.MinesRoom.debug.run; for (let i = 0; i < r.n; i++) if (!r.rev[i] && !r.c.mines[i]) { const e = document.querySelector(`.ms-grid .c[data-i="${i}"]`); const b = e.getBoundingClientRect(); const v = document.getElementById('view').getBoundingClientRect(); if (b.left > v.left + 4 && b.right < v.right - 4 && b.top > v.top + 4 && b.bottom < v.bottom - 4) return { i, x: b.left + b.width / 2, y: b.top + b.height / 2 }; } return null; });
        if (target) {
          await long({ x: target.x, y: target.y });
          ok((await runState(A)).errors === 0 && (await runState(A)).pts === 0, `${vp.name}: langes Drücken markiert in „Minen auf Zeit“ nie aus Versehen`);
          await tap({ x: target.x, y: target.y });
          await A.page.waitForTimeout(200);
          ok(await A.page.evaluate(i => !!document.querySelector(`.ms-grid .c[data-i="${i}"].o`), target.i), `${vp.name}: Tippen im Modus „Aufdecken“ deckt das Feld auf`);
        }
      }
      await closeAll(A, B);
    }
  }
} catch (e) { failures++; console.log('✗ Testabbruch: ' + (e && e.stack || e)); }

ok(errors.length === 0, 'keine Seitenfehler' + (errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''));
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
