// Minesweeper: Live-Duelltest im Browser gegen das echte Backend mit zwei temporären Testkonten (werden danach gelöscht).
// Ablauf: Matchmaking (Warteschlange, Paarung) → synchroner Countdown → identisches Startfeld → Gegnerfortschritt →
// Aufgeben → Revanche → Neuladen mitten im Duell (Wiederaufnahme ohne Vorteil) → Lösen → Ergebnis → privates Duell per
// Einladungslink (Code), Schwierigkeit vom Host, Lobby verlassen = Aufgabe. Sichere Felder für die Klicks liest der Test
// per SSH aus der Datenbank (nur lesend), damit der Ablauf deterministisch ist.
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-minesweeper-live.mjs
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createTestAccount, removeTestAccounts, testRpc } from './live-test-accounts.mjs';

const base = process.env.SPIONIRO_TEST_URL || process.argv[2] || 'http://127.0.0.1:3100';
const PSQL = process.env.MINES_PSQL || 'ssh spioniro-pi docker exec -i supabase-db psql -U postgres -d postgres -At';
const OUT = 'test-artifacts/minesweeper';
await mkdir(OUT, { recursive: true });
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; console.log('  ✓ ' + m); };
const errors = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, msg, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { try { if (await fn()) return; } catch (_) {} await sleep(200); }
  throw new Error('Zeitüberschreitung: ' + msg);
}
function sql(q) {
  const [cmd, ...args] = PSQL.split(' ');
  const r = spawnSync(cmd, args, { input: q, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.trim();
}
// Aktueller Duell-Lauf eines Kontos: { mines, rev, w }
function runOf(username) {
  const out = sql(`select r.mines || '|' || r.rev || '|' || r.w from private.mines_runs r join public.accounts a on a.id = r.user_id
    where a.username = '${username}' and r.kind = 'duel' order by r.created_at desc limit 1;`);
  const [mines, rev, w] = out.split('|');
  return { mines, rev, w: +w };
}

const browser = await chromium.launch({ headless: true });
let A, B;
try {
  A = await createTestAccount('msa', 'Mina Test');
  B = await createTestAccount('msb', 'Bodo Test');
  async function player(acc, vp) {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, isMobile: !!vp.touch });
    await ctx.addInitScript(([u, c]) => { try { localStorage.setItem('spioniroAccountUsername', u); localStorage.setItem('spioniroAccountCode', c); localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} }, [acc.username, acc.code]);
    // Testkonten haben keine Dev-/Support-Rolle; die DevArena-Sperre ist hier nicht Prüfgegenstand
    await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${acc.username}: ${e.message}`));
    await page.goto(`${base}/games/minesweeper/`, { waitUntil: 'domcontentloaded' });
    await until(() => page.evaluate(() => !!(window.SpioniroAccount && window.SpioniroAccount.isLoggedIn())), 'Login ' + acc.username, 20000);
    return page;
  }
  const pa = await player(A, { width: 1280, height: 800 });
  const pb = await player(B, { width: 390, height: 844, touch: true });
  const viewOf = p => p.evaluate(() => document.getElementById('app').dataset.view);
  const openSet = p => p.evaluate(() => Array.from(document.querySelectorAll('.ms-grid .c.o')).map(c => +c.dataset.i).sort((a, b) => a - b).join(','));
  async function clickCell(p, i) {
    await p.evaluate(i => { const c = document.querySelector(`.ms-grid .c[data-i="${i}"]`); c.scrollIntoView({ block: 'center' }); }, i);
    const fits = await p.evaluate(i => { const v = document.getElementById('view').getBoundingClientRect(), r = document.querySelector(`.ms-grid .c[data-i="${i}"]`).getBoundingClientRect(); return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom; }, i);
    if (!fits) await p.locator('#zoomFit').click();
    const b = await p.locator(`.ms-grid .c[data-i="${i}"]`).boundingBox();
    await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  }
  async function safeHidden(p, username, n = 1) {
    const r = runOf(username), shown = new Set((await openSet(p)).split(',').filter(Boolean).map(Number)), out = [];
    for (let i = 0; i < r.mines.length && out.length < n; i++) if (r.mines[i] === '0' && r.rev[i] === '0' && !shown.has(i)) out.push(i);
    return out;
  }
  async function confirmOk(p) { await p.locator('.c-confirm [data-ok]').click(); }

  // ── Matchmaking ─────────────────────────────────────────────────────────────
  console.log('Matchmaking');
  await pa.locator('#smCreate').click();
  await pa.locator('#screenQueue:not(.hidden)').waitFor();
  await pa.locator('#queueDiffs [data-diff="beginner"]').click();
  await pa.locator('#queueGo').click();
  await until(async () => /Suche Gegner/.test(await pa.locator('#queueState').textContent()), 'A sucht');
  ok(await pa.locator('#queueCancel').isVisible(), 'Warteschlange: Status + Abbrechen sichtbar');
  await sleep(600);
  await pa.screenshot({ path: `${OUT}/live-queue-desktop.png` });
  // Abbrechen und neu suchen
  await pa.locator('#queueCancel').click();
  await until(async () => /abgebrochen/.test(await pa.locator('#queueInfo').textContent()), 'Abbrechen');
  ok(sql(`select count(*) from public.mines_queue q join public.accounts a on a.id = q.user_id where a.username = '${A.username}';`) === '0', 'Abbrechen entfernt aus der Warteschlange');
  await pa.locator('#queueGo').click();
  await pb.locator('#smCreate').click();
  await pb.locator('#queueDiffs [data-diff="beginner"]').click();
  await pb.locator('#queueGo').click();
  await until(async () => (await viewOf(pa)) === 'play' && (await viewOf(pb)) === 'play', 'beide im Duell', 20000);
  ok(true, 'Paarung: beide im Duell');
  ok(await pa.locator('#countdown:not(.hidden)').count() === 1 && await pb.locator('#countdown:not(.hidden)').count() === 1, 'synchroner Countdown bei beiden');
  await pb.screenshot({ path: `${OUT}/live-countdown-phone.png` });
  await until(async () => (await pa.locator('#countdown.hidden').count()) && (await pb.locator('#countdown.hidden').count()), 'Countdown vorbei', 12000);
  const sa = await openSet(pa), sb = await openSet(pb);
  ok(sa.length > 0 && sa === sb, 'identisches Startfeld bei beiden');
  ok(/Bodo/.test(await pa.locator('#duelBar').textContent()) && /Mina/.test(await pb.locator('#duelBar').textContent()), 'Gegnername in der Duell-Leiste');

  // Fortschritt: A deckt ein sicheres Feld auf → B sieht den Fortschritt
  const pctOpp = p => p.evaluate(() => +document.querySelector('.ms-pl.opp .ms-pl-pct').textContent.replace(/\D/g, ''));
  const before = await pctOpp(pb);
  const [safe1] = await safeHidden(pa, A.username);
  await clickCell(pa, safe1);
  await until(async () => (await pctOpp(pb)) > before, 'Gegnerfortschritt bei B', 8000);
  ok(true, `Gegnerfortschritt übertragen (${before} % → ${await pctOpp(pb)} %)`);
  await pa.screenshot({ path: `${OUT}/live-duel-desktop.png` });
  await pb.screenshot({ path: `${OUT}/live-duel-phone.png` });

  // ── Aufgeben ────────────────────────────────────────────────────────────────
  await pb.locator('#btnMenu').click();
  await pb.locator('#menuGiveUp').click();
  await confirmOk(pb);
  await until(async () => (await viewOf(pa)) === 'end' && (await viewOf(pb)) === 'end', 'Ergebnis nach Aufgabe', 15000);
  ok(/gewinnst/.test(await pa.locator('#endTitle').textContent()) && /aufgegeben/.test(await pa.locator('#endReason').textContent()), 'Aufgabe: A gewinnt, Grund angezeigt');
  ok(/Verloren/.test(await pb.locator('#endTitle').textContent()), 'Aufgabe: B verliert');
  await sleep(700);
  await pa.screenshot({ path: `${OUT}/live-end-desktop.png` });
  await pb.screenshot({ path: `${OUT}/live-end-phone.png` });

  // ── Revanche ────────────────────────────────────────────────────────────────
  const m1 = await pa.evaluate(() => window.MinesDuel.state.match.id);
  await pa.locator('#endRematch').click();
  await until(async () => /Revanche/.test(await pb.locator('#endStatus').textContent()), 'B sieht Revanche-Wunsch');
  ok(true, 'Revanche-Wunsch wird dem Gegner angezeigt');
  await pb.locator('#endRematch').click();
  await until(async () => (await viewOf(pa)) === 'play' && (await viewOf(pb)) === 'play', 'Revanche gestartet', 15000);
  const m2 = await pa.evaluate(() => window.MinesDuel.state.match.id);
  ok(m2 && m2 !== m1, 'Revanche = neues Match');
  await until(async () => (await pa.locator('#countdown.hidden').count()) && (await pb.locator('#countdown.hidden').count()), 'Countdown Revanche', 12000);
  ok(await openSet(pa) === await openSet(pb), 'Revanche: identisches Startfeld');

  // Neuladen mitten im Duell: B kommt zurück, ohne neue Information
  const bOpen = await openSet(pb);
  await pb.reload({ waitUntil: 'domcontentloaded' });
  await until(async () => (await viewOf(pb)) === 'play' && (await openSet(pb)) === bOpen, 'B nach Neuladen wieder im Duell', 20000);
  ok(true, 'Neuladen: zurück im laufenden Duell mit denselben offenen Feldern');
  ok(await pb.locator('.ms-grid .c.mine').count() === 0, 'Neuladen verrät keine Minen');

  // A löst das Feld
  for (let k = 0; k < 100; k++) {
    const [i] = await safeHidden(pa, A.username);
    if (i == null) break;
    await clickCell(pa, i);
    await sleep(80);
    if ((await viewOf(pa)) !== 'play' || await pa.locator('.ms-grid.is-won').count()) break;
  }
  await until(async () => (await viewOf(pa)) === 'end' && (await viewOf(pb)) === 'end', 'Ergebnis nach Lösen', 15000);
  ok(/gewinnst/.test(await pa.locator('#endTitle').textContent()) && /zuerst gelöst/.test(await pa.locator('#endReason').textContent()), 'Lösen: A gewinnt („zuerst gelöst“)');
  ok(/\d+,\d\d s/.test(await pa.locator('#endTable tbody').textContent()), 'Ergebnis zeigt die Spielzeit');
  ok(/100 %/.test(await pb.locator('#endTable tbody').textContent()), 'Ergebnis zeigt den Fortschritt');
  await sleep(700);
  await pa.screenshot({ path: `${OUT}/live-win-desktop.png` });
  await pb.screenshot({ path: `${OUT}/live-lose-phone.png` });

  // ── Privates Duell per Link ─────────────────────────────────────────────────
  await pa.locator('#endLobby').click();
  await until(async () => (await viewOf(pa)) === 'menu', 'A im Menü');
  await until(async () => /verlassen/.test(await pb.locator('#endStatus').textContent()), 'B sieht: Gegner hat verlassen');
  ok(await pb.locator('#endRematch').isDisabled(), 'Revanche gesperrt, wenn der Gegner gegangen ist');
  await pb.locator('#endLobby').click();
  await pa.locator('#smRoom').click();
  await pa.locator('#screenLobby:not(.hidden)').waitFor();
  const code = (await pa.locator('#lobbyCode').textContent()).trim();
  ok(/^[A-Z2-9]{6}$/.test(code), 'Raumcode ' + code);
  await pb.goto(`${base}/games/minesweeper/?join=${code}`, { waitUntil: 'domcontentloaded' });
  await until(async () => (await viewOf(pb)) === 'lobby', 'B in der Lobby per Link', 20000);
  await until(async () => (await pa.locator('#lobbyPlayers .lp:not(.is-empty)').count()) === 2, 'A sieht 2 Spieler');
  ok(true, 'Beitritt per Einladungslink');
  await pa.locator('#lobbyDiffs [data-d="intermediate"]').click();
  await until(async () => (await pb.locator('#lobbyDiffs .chip.is-on').textContent()) === 'Mittel', 'B sieht Schwierigkeit Mittel');
  ok(await pb.locator('#lobbyDiffs .chip').first().isDisabled(), 'nur der Host wählt die Schwierigkeit');
  await sleep(500);
  await pa.screenshot({ path: `${OUT}/live-lobby-desktop.png` });
  await pb.screenshot({ path: `${OUT}/live-lobby-phone.png` });
  await until(async () => !(await pa.locator('#lobbyStart').isDisabled()), 'Start freigegeben');
  await pa.locator('#lobbyStart').click();
  await until(async () => (await viewOf(pa)) === 'play' && (await viewOf(pb)) === 'play', 'Raum-Duell läuft', 15000);
  ok(await pa.locator('.ms-grid .c').count() === 256 && await pb.locator('.ms-grid .c').count() === 256, 'Raum-Duell: 16 × 16 bei beiden');
  await until(async () => (await pa.locator('#countdown.hidden').count()) && (await pb.locator('#countdown.hidden').count()), 'Countdown Raum', 12000);
  // A verlässt per Zurück → Aufgabe → B gewinnt
  await pa.locator('#backLink').click();
  await confirmOk(pa);
  await until(async () => (await viewOf(pb)) === 'end', 'B: Ergebnis', 15000);
  ok(/gewinnst/.test(await pb.locator('#endTitle').textContent()), 'Raum: Aufgabe des Gegners = Sieg');
  ok(/Zur Lobby/.test(await pb.locator('#endLobby').textContent()), 'Raum: „Zur Lobby“ führt zurück in den Raum');
  await pb.locator('#endLobby').click();
  await until(async () => (await viewOf(pb)) === 'lobby', 'B zurück in der Lobby');
  ok(true, 'zurück in der Raum-Lobby');

  // ── Statistik / Bestenliste ─────────────────────────────────────────────────
  const lb = await testRpc('mines_leaderboard', { p_username: A.username, p_code: A.code, p_board: 'duel_wins', p_scope: 'global', p_limit: 100, p_offset: 0 });
  ok(lb.me && Number(lb.me.value) >= 2, 'Duell-Siege in der Bestenliste (' + (lb.me && lb.me.value) + ')');
  ok(!errors.length, 'keine JavaScript-Fehler' + (errors.length ? ':\n' + errors.join('\n') : ''));
  console.log(`Minesweeper-Live: ${checks} Prüfungen bestanden.`);
} finally {
  await browser.close();
  try { await removeTestAccounts(); } catch (e) { console.error('Aufräumen fehlgeschlagen:', e.message); }
}
