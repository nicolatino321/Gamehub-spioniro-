/**
 * test-poker-ui.mjs – Poker im Browser: Bot-Match (Desktop + Handy) und Online-Tisch mit zwei Spielern.
 *   node scripts/serve-local.mjs 3100 &   node scripts/test-poker-ui.mjs [http://127.0.0.1:3100] [--no-mp]
 *   PW_CHANNEL=chrome nutzt das installierte Chrome statt des Playwright-Browsers. POKER_SHOTS=1 speichert Bilder.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3100').replace(/\/$/, '');
const withMp = !process.argv.includes('--no-mp');
const out = 'test-artifacts/poker';
const shots = !!process.env.POKER_SHOTS;
if (shots) mkdirSync(out, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 800 }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.touch ? 2 : 1 });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // Beta-Sperre prüft test-beta-access.mjs
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/poker/' + (opts.query != null ? opts.query : '?online=1'), { waitUntil: 'domcontentloaded' });   // ?online=1: Online-Tische freischalten (sonst „noch nicht fertig“)
  await page.waitForFunction(() => window.__poker && window.SpioniroStartMenu && window.SpioniroAccount);
  // Poker geht nur mit Konto: Anmeldung vortäuschen (Name kommt vom Konto), außer opts.guest
  if (!opts.guest) await page.evaluate(n => { const A = window.SpioniroAccount; A.isLoggedIn = () => true; A.getDisplayName = () => n; }, opts.name || 'Tester');
  return { ctx, page, errors };
}
/** Bis ich dran bin (oder die Hand vorbei ist) warten, dann sinnvoll handeln. */
async function playMyTurns(page, n) {
  for (let i = 0; i < n; i++) {
    const turn = await page.waitForFunction(() => { const v = window.__poker.view(); return v && (v.over || (window.PokerHoldem.legal(v, window.__poker.myId) && !document.getElementById('actions').hidden)); }, null, { timeout: 30000 }).then(() => true, () => false);
    if (!turn) { console.log('    (Stand: ' + await page.evaluate(() => { const v = window.__poker.view(); return JSON.stringify({ phase: v && v.phase, cur: v && v.cur, seq: v && v.seq, runout: v && v.runout, over: v && v.over, hidden: document.getElementById('actions').hidden, mode: window.__poker.mode }); }) + ')'); return false; }
    if (await page.evaluate(() => window.__poker.view().over)) return true;
    const L = await page.evaluate(() => window.PokerHoldem.legal(window.__poker.view(), window.__poker.myId));
    if (L.check) await page.click('#actCall');
    else if (L.toCall <= L.bet * 2) await page.click('#actCall');
    else await page.click(L.fold ? '#actFold' : '#actCall');
    await page.waitForTimeout(120);
  }
  return true;
}

/** Spielen, bis eine bestimmte Hand erreicht ist (beide Seiten handeln, wann immer sie dran sind). */
async function playUntilHand(page, hand, ms = 90000) {
  return page.evaluate(async ({ hand, ms }) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const v = window.__poker.view();
      if (v && (v.over || v.hand >= hand)) return true;
      const L = v && window.PokerHoldem.legal(v, window.__poker.myId);
      if (L && !document.getElementById('actions').hidden && !document.getElementById('actions').classList.contains('is-sent')) document.getElementById(L.check || L.toCall <= L.bet * 2 ? 'actCall' : (L.fold ? 'actFold' : 'actCall')).click();
      await new Promise(r => setTimeout(r, 200));
    }
    return false;
  }, { hand, ms });
}

console.log('Online noch gesperrt (Standard)');
{
  const P = await open({ query: '' });
  ok(await P.page.locator('#smCreate').getAttribute('aria-disabled') === 'true' && await P.page.locator('#smJoin').getAttribute('aria-disabled') === 'true', 'Match erstellen und Beitreten sind ausgegraut');
  ok(/noch nicht fertig/i.test(await P.page.locator('#smCreate').innerText()) && /noch nicht fertig/.test(await P.page.locator('#homeStatus').innerText()), 'Hinweis „noch nicht fertig“');
  await P.page.click('#smCreate', { force: true });
  await P.page.waitForTimeout(300);
  ok(await P.page.evaluate(() => window.__poker.mode === 'none' && !window.__poker.ST), 'Match erstellen tut nichts');
  ok(await P.page.locator('#smLocal').getAttribute('aria-disabled') === null, 'Bot-Match bleibt frei');
  await P.ctx.close();
  const Q = await open({ query: '?join=12345' });
  await Q.page.waitForTimeout(1200);
  ok(await Q.page.evaluate(() => window.__poker.mode === 'none'), 'Einladungslink führt nicht an einen Tisch');
  await Q.ctx.close();
}

console.log('Ohne Anmeldung');
{
  const P = await open({ guest: true });
  ok(/Account/.test(await P.page.locator('#homeStatus').innerText()), 'Hinweis im Menü: Poker nur mit Account');
  await P.page.click('#smLocal');
  await P.page.waitForSelector('.sa-overlay.show', { timeout: 4000 }).catch(() => {});
  ok(await P.page.locator('.sa-overlay.show').count() === 1 && /Poker nur mit Account/.test(await P.page.locator('.sa-overlay.show').innerText()), 'Bot-Match ohne Konto öffnet „Anmelden / Registrieren“');
  await P.page.evaluate(() => document.querySelector('.sa-overlay.show') && document.querySelector('.sa-overlay.show').classList.remove('show', 'visible'));
  if (await P.page.isVisible('#soloSetup [data-r="start"]')) await P.page.click('#soloSetup [data-r="start"]', { force: true });
  await P.page.waitForTimeout(400);
  ok(await P.page.evaluate(() => document.getElementById('game').classList.contains('hidden') && window.__poker.mode === 'none'), 'Bot-Match startet ohne Konto nicht');
  ok(await P.page.locator('.pk-name-input').count() === 0, 'kein Namensfeld');
  await P.ctx.close();
}

console.log('Bot-Match (Desktop)');
{
  const P = await open();
  ok(await P.page.isVisible('#smLocal') && await P.page.isVisible('#smCreate'), 'Startmenü: Bot-Match, Match erstellen, Code-Feld');
  await P.page.click('#smLocal');
  await P.page.waitForSelector('#soloSetup [data-r="start"]', { state: 'visible' });
  await P.page.click('#soloSetup [data-r="start"]');
  await P.page.waitForSelector('#game:not(.hidden)', { timeout: 5000 });
  const seats = await P.page.locator('.pk-seat').count();
  ok(seats >= 2 && seats <= 6, `Tisch mit ${seats} Plätzen`);
  ok(await P.page.evaluate(() => window.__poker.view().seats.some(x => x.name === 'Niklas' && x.bot)) && await P.page.evaluate(() => window.__poker.view().seats.some(x => x.name === 'Tester')), 'Bot „Niklas“ sitzt am Tisch, mein Name kommt vom Konto');
  // Rahmen wie in allen Spielen: oben links Zurück, oben rechts Freunde + Einstellungen – auch am Tisch
  const chrome = await P.page.evaluate(() => {
    const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const back = document.querySelector('#spChromeL #backLink'), right = document.getElementById('spChromeR');
    const r = e => e && e.getBoundingClientRect();
    return { back: vis(back), backLeft: back && r(back).left < 40 && r(back).top < 40, gear: vis(document.getElementById('spChromeSettings')), gearRight: !!document.getElementById('spChromeSettings') && innerWidth - r(document.getElementById('spChromeSettings')).right < 40, hud: r(document.querySelector('.pk-hud-pill')) , right: right && r(right) };
  });
  ok(chrome.back && chrome.backLeft, 'im Spiel: Zurück-Knopf sitzt oben links');
  ok(chrome.gear && chrome.gearRight, 'im Spiel: Einstellungen (Zahnrad) sitzen oben rechts');
  ok(chrome.right && chrome.hud && chrome.hud.right <= chrome.right.left + 1, 'Kopfzeile überdeckt die Knöpfe oben rechts nicht');
  ok(await P.page.locator('#deck').count() === 1, 'Kartenstapel in der Tischmitte');
  ok(await P.page.locator('#myCards .pk-card:not(.back)').count() === 2, 'eigene zwei Karten offen');
  ok(await P.page.locator('.pk-seat:not(.is-me) .pk-card.back').count() >= 2, 'Karten der Bots verdeckt');
  ok(await P.page.evaluate(() => !JSON.stringify(window.__poker.view()).includes('"deck"')), 'Ansicht ohne Deck');
  const played = await playMyTurns(P.page, 6);
  ok(played, 'mehrere Züge gegen Bots gespielt');
  if (shots) await P.page.screenshot({ path: `${out}/desktop.png` });
  // Erhöhen-Regler
  let t = false;
  for (let attempt = 0; attempt < 4 && !t; attempt++) {      // Stapel auffüllen, damit ein Erhöhen immer möglich ist (Zufallshände können kurz ohne Gelegenheit sein)
    await P.page.evaluate(() => { const G = window.__poker.G; G.over = false; G.seats.forEach(s => { s.stack = Math.max(s.stack, 800); s.out = false; }); });
    t = await P.page.waitForFunction(() => { const v = window.__poker.view(); const L = v && window.PokerHoldem.legal(v, window.__poker.myId); return L && L.raise; }, null, { timeout: 15000 }).then(() => true, () => false);
  }
  if (t) {
    const seq = await P.page.evaluate(() => window.__poker.view().seq);
    await P.page.click('#actRaise');
    ok(await P.page.isVisible('#raiseBox'), 'Erhöhen öffnet Regler mit Vorgaben');
    if (shots) await P.page.screenshot({ path: `${out}/desktop-raise.png` });
    await P.page.click('#actRaise');
    await P.page.waitForTimeout(200);
    const after = await P.page.evaluate(() => window.__poker.G.log.slice(-3).map(l => l.text).join(' | '));
    ok(await P.page.evaluate(s => window.__poker.view().seq > s, seq) && /erhöht|setzt|all-in/.test(after), 'Erhöhung ausgeführt: ' + after);
  } else { console.log('    (Stand: ' + await P.page.evaluate(() => { const v = window.__poker.view(); const L = v && window.PokerHoldem.legal(v, window.__poker.myId); return JSON.stringify({ phase: v && v.phase, hand: v && v.hand, over: v && v.over, cur: v && v.cur, L, stacks: v && v.seats.map(s => s.stack), mode: window.__poker.mode }); }) + ')'); ok(false, 'keine Gelegenheit zum Erhöhen'); }
  await P.page.click('#backLink');
  ok(await P.page.isVisible('#menu.is-open') && await P.page.evaluate(() => window.__poker.view() && document.getElementById('actions').hidden !== undefined), 'Zurück-Knopf oben links fragt im Spiel nach (Tisch verlassen?)');
  await P.page.click('#menuResume');
  ok(P.errors.length === 0, 'keine Seitenfehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

console.log('Bot-Match bis zum Ende (schnell)');
{
  const P = await open({ query: '?online=1&fast=1' });
  await P.page.click('#smLocal');
  await P.page.click('#soloSetup [data-r="start"]');
  await P.page.waitForSelector('#game:not(.hidden)');
  // Ich gehe immer all-in → Spiel endet schnell
  const end = await P.page.evaluate(async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 120000) {
      const v = window.__poker.view();
      if (v.over) return true;
      const L = window.PokerHoldem.legal(v, window.__poker.myId);
      if (L && !document.getElementById('actions').hidden) window.__poker.act({ type: 'allin' });
      await new Promise(r => setTimeout(r, 150));
    }
    return false;
  });
  ok(end, 'Spiel endet (einer hat alle Chips)');
  await P.page.waitForSelector('#end.is-open', { timeout: 5000 }).catch(() => {});
  ok(await P.page.isVisible('#endList') && await P.page.locator('#endList li').count() >= 2, 'Endergebnis mit Rangliste');
  if (shots) { await P.page.waitForTimeout(900); await P.page.screenshot({ path: `${out}/end.png` }); }
  await P.page.click('#endAgain');
  await P.page.waitForFunction(() => window.__poker.view() && !window.__poker.view().over && window.__poker.view().hand === 1);
  ok(true, 'Nochmal startet neues Spiel');
  ok(P.errors.length === 0, 'keine Seitenfehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

console.log('Handy (hochkant)');
{
  const P = await open({ viewport: { width: 390, height: 844 }, touch: true });
  await P.page.click('#smLocal');
  await P.page.click('#soloSetup [data-r="start"]');
  await P.page.waitForSelector('#game:not(.hidden)');
  await playMyTurns(P.page, 1);
  const fit = await P.page.evaluate(() => {
    const vw = innerWidth, vh = innerHeight, bad = [];
    for (const el of document.querySelectorAll('.pk-plate, #myCards, .pk-act:not([hidden]), .pk-board')) {
      if (!el.offsetParent) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -2 || r.right > vw + 2 || r.top < -2 || r.bottom > vh + 2) bad.push(el.className + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.right) + ',' + Math.round(r.bottom));
    }
    return bad;
  });
  ok(fit.length === 0, 'alles auf dem Bildschirm' + (fit.length ? ': ' + fit.join(' | ') : ''));
  const overlap = await P.page.evaluate(() => {
    const plates = [...document.querySelectorAll('.pk-plate')].map(e => e.getBoundingClientRect());
    let n = 0;
    for (let i = 0; i < plates.length; i++) for (let j = i + 1; j < plates.length; j++) { const a = plates[i], b = plates[j]; if (a.left < b.right - 4 && b.left < a.right - 4 && a.top < b.bottom - 4 && b.top < a.bottom - 4) n++; }
    return n;
  });
  ok(overlap === 0, 'Namensschilder überlappen nicht');
  if (shots) await P.page.screenshot({ path: `${out}/phone.png` });
  ok(P.errors.length === 0, 'keine Seitenfehler' + (P.errors.length ? ': ' + P.errors.slice(0, 3).join(' | ') : ''));
  await P.ctx.close();
}

if (withMp) {
  console.log('Online-Tisch (zwei Spieler + 1 Bot)');
  const A = await open({ name: 'Host' }), B = await open({ viewport: { width: 420, height: 860 }, touch: true, name: 'Gast' });
  const canNet = await A.page.evaluate(() => { try { return !!(window.ENV || window.SUPABASE_URL) && window.PokerNet.available(); } catch (_) { return false; } });
  if (!canNet) { console.log('  – übersprungen (kein Supabase/Realtime konfiguriert)'); }
  else {
    await A.page.click('#smCreate');
    const code = await A.page.waitForFunction(() => window.__poker.ST && window.__poker.ST.code, null, { timeout: 20000 }).then(h => h.jsonValue()).catch(() => null);
    if (!code) { console.log('  – übersprungen (Realtime nicht erreichbar)'); }
    else {
      ok(/^\d{5}$/.test(code), 'Tisch-Code ' + code);
      await B.page.fill('#smCode', code);
      await B.page.click('#smJoin');
      await A.page.waitForFunction(() => window.__poker.ST.players.length === 2, null, { timeout: 20000 });
      ok(true, 'Gast ist am Tisch');
      // Host stellt 1 Bot ein und startet
      await A.page.evaluate(() => { window.__poker.ST.cfg.bots = 1; });
      await A.page.locator('#lobby [data-r="start"]').click();
      await Promise.all([A, B].map(P => P.page.waitForSelector('#game:not(.hidden)', { timeout: 15000 })));
      ok(true, 'beide sehen den Tisch');
      await B.page.waitForFunction(() => document.querySelectorAll('#myCards .pk-card:not(.back)').length === 2, null, { timeout: 15000 }).catch(() => {});
      ok(await B.page.locator('#myCards .pk-card:not(.back)').count() === 2, 'Gast entschlüsselt seine Karten');
      const leak = await B.page.evaluate(() => { const st = window.__poker.ST; const g = st.game; const others = g.seats.filter(s => s.id !== window.__poker.myId).map(s => s.id); return others.some(id => g.hole && g.hole[id]) || JSON.stringify(st).includes('"deck"'); });
      ok(!leak, 'Gast sieht weder fremde Karten noch das Deck');
      const hostCards = await A.page.evaluate(() => window.__poker.G.hole[Object.keys(window.__poker.G.hole).find(id => id !== window.__poker.myId && !id.startsWith('bot'))].join(','));
      const guestCards = await B.page.evaluate(() => window.__poker.view().hole[window.__poker.myId].join(','));
      ok(hostCards === guestCards, 'Gast-Karten stimmen mit dem Host überein');
      // ein paar Züge auf beiden Seiten
      const [ra, rb] = await Promise.all([playUntilHand(A.page, 3), playUntilHand(B.page, 3)]);
      ok(ra && rb, 'beide handeln abwechselnd');
      const hs = await Promise.all([A, B].map(P => P.page.evaluate(() => window.__poker.view().hand)));
      ok(hs[0] >= 3 && Math.abs(hs[0] - hs[1]) <= 1, `mehrere Hände gespielt (${hs.join('/')})`);
      if (shots) { await A.page.screenshot({ path: `${out}/mp-host.png` }); await B.page.screenshot({ path: `${out}/mp-guest.png` }); }
      // Gast verlässt → Host bekommt Meldung, Spiel läuft weiter
      await B.page.click('#backLink'); await B.page.click('#menuLeave');
      await A.page.waitForTimeout(1500);
      ok(await A.page.evaluate(() => window.__poker.G.seats.some(s => s.away)), 'Host merkt, dass der Gast weg ist');
    }
  }
  ok(A.errors.length + B.errors.length === 0, 'keine Seitenfehler' + ([...A.errors, ...B.errors].length ? ': ' + [...A.errors, ...B.errors].slice(0, 3).join(' | ') : ''));
  await A.ctx.close(); await B.ctx.close();
}

await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
