/**
 * Browser-Test: Zugang zu den Beta-Spielen aus dem Hub-Bereich „Beta-Spiele“ je Konto-Rolle.
 *
 *   node scripts/serve-local.mjs 3000 &
 *   node scripts/test-beta-access.mjs http://127.0.0.1:3000
 *
 * Das Konto wird per Netzwerk-Abfang durch eine Attrappe ersetzt (account.js), damit jede Rolle ohne echte
 * Anmeldung geprüft werden kann.
 *  • Beta-Spiele (Minesweeper, Turbo Rush Evolution, Poker): verifizierte, Support- und Dev-Konten kommen rein,
 *    normale Konten und Gäste sehen die Sperre.
 *  • Billard ist freigegeben: für alle offen, nicht mehr im Beta-Bereich.
 *  • Casino: die Poker-Kachel sehen nur verifizierte, Support- und Dev-Konten.
 */
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
let failures = 0, checks = 0;
const ok = (c, msg) => { checks++; if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };

const BETA = [
  { name: 'Minesweeper', path: '/games/minesweeper/' },
  { name: 'Turbo Rush Evolution', path: '/games/turborush-evolution/' },
  { name: 'Poker', path: '/games/poker/' },
];
const ALLOWED = ['verified', 'support', 'dev'], DENIED = ['user', null];
const label = r => r || 'Gast';
const ACCOUNT = role => `window.SpioniroAccount = {
  getSnapshot: () => (${JSON.stringify(role)} ? { loggedIn: true, role: ${JSON.stringify(role)}, username: 'test' } : { loggedIn: false, role: null }),
  isLoggedIn: () => !!${JSON.stringify(role)}, onChange(fn) { setTimeout(fn, 50); },   // wie account.js: meldet sich nach dem Laden
  getDisplayName: () => 'Test', getUserId: () => 'u-test', getAvatar: () => '',
};`;

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function visit(path, role, fn) {
  const ctx = await browser.newContext();
  await ctx.route(/\/account\.js(\?|$)/, r => r.fulfill({ contentType: 'text/javascript', body: ACCOUNT(role) }));
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} });
  const page = await ctx.newPage();
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(fn);
  await ctx.close();
  return r;
}
const locked = (path, role) => visit(path, role, () => { const o = document.getElementById('betaGuardOverlay'); return !!o && getComputedStyle(o).display !== 'none'; });

for (const g of BETA) {
  console.log(g.name);
  for (const role of ALLOWED) ok(!(await locked(g.path, role)), `${label(role)}: Zugang`);
  for (const role of DENIED) ok(await locked(g.path, role), `${label(role)}: gesperrt`);
}

console.log('Billard (freigegeben)');
for (const role of [...ALLOWED, ...DENIED]) ok(!(await locked('/games/billiard/', role)), `${label(role)}: Zugang`);
const hub = await visit('/', 'verified', () => [...document.querySelectorAll('a[data-beta]')].map(a => a.getAttribute('href')));
ok(hub.length >= 3 && !hub.includes('/games/billiard/'), `Beta-Bereich im Hub ohne Billard (${hub.join(', ')})`);

console.log('Casino: Poker-Kachel');
const tile = () => { const a = document.querySelector('a.casino-tile[href="/games/poker/"]'); return !!a && getComputedStyle(a).display !== 'none'; };
for (const role of ALLOWED) ok(await visit('/games/casino/', role, tile), `${label(role)}: Kachel sichtbar`);
for (const role of DENIED) ok(!(await visit('/games/casino/', role, tile)), `${label(role)}: Kachel ausgeblendet`);

await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
