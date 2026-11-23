/**
 * Synchronität im Mehrspieler von Turbo Rush Evolution: gemeinsamer Start und gleichmäßige Fremdautos.
 * Zwei Browser auf demselben Rechner (gleiche Uhr), Host + Gast.
 *
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/test-turborush-evolution-sync.mjs http://127.0.0.1:3100
 *
 * Messwerte: Versatz der Rennuhren beim Countdown (ms) und beim Start („LOS“), Ruckeln der Fremdautos
 * (Streuung der Bildschritte relativ zur Sollgeschwindigkeit). Grenzen sind bewusst großzügig (Software-Renderer).
 */
import { chromium } from 'playwright';

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3100').replace(/\/$/, '');
let failures = 0;
const ok = (c, msg) => { if (c) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); } };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function player(name, slow = 0) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 560 } });
  await ctx.addInitScript(n => { try { localStorage.setItem('trevoProfile', JSON.stringify({ name: n, type: n === 'Host' ? 'coupe' : 'pickup', color: n === 'Host' ? 0 : 5 })); localStorage.setItem('trevoPrefs', JSON.stringify({ quality: 'low' })); } catch (_) {} }, name);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/games/turborush-evolution/?mock=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__evo && window.supabase, null, { timeout: 30000 });
  return { page, errors };
}
const A = await player('Host'), B = await player('Gast');
await A.page.click('#smCreate');
await A.page.waitForFunction(() => /^[A-Z2-9]{6}$/.test(document.querySelector('#lobby [data-r="code"]')?.textContent || ''), null, { timeout: 20000 });
const code = await A.page.evaluate(() => document.querySelector('#lobby [data-r="code"]').textContent.trim());
await B.page.fill('#smCode', code); await B.page.click('#smJoin');
await B.page.waitForFunction(() => document.querySelectorAll('#lobby .lp').length === 2, null, { timeout: 20000 });
await A.page.click('#lobby [data-key="bots"] [data-v="0"]');
await A.page.click('#lobby [data-key="length"] [data-v="0"]');
await B.page.waitForTimeout(3500);          // Uhrenabgleich läuft in der Lobby
const clk = await B.page.evaluate(() => window.__evo.net.clockReady); console.log('  Uhrenabgleich fertig (Gast): ' + clk);
await A.page.click('#lobby [data-r="start"]');

// Rennuhren während des Countdowns und nach dem Start vergleichen
const skew = P => P.page.evaluate(() => { const G = window.__evo.G; if (!G) return null; const now = performance.timeOrigin + performance.now(); return { t: G.race.t, ph: G.race.phase, s: G.race.t - now / 1000, now }; });
const samples = [];
const t0 = Date.now();
while (Date.now() - t0 < 16000) {
  const [a, b] = await Promise.all([skew(A), skew(B)]);
  if (a && b && a.ph === b.ph) samples.push({ ph: a.ph, dt: Math.abs(a.s - b.s) * 1000, t: a.t });
  await A.page.waitForTimeout(250);
}
const cd = samples.filter(x => x.ph === 'countdown' && x.t > -3.4 && x.t < -0.1), race = samples.filter(x => x.ph === 'race');
const max = l => l.reduce((m, x) => Math.max(m, x.dt), 0);
console.log(`  Messungen: ${cd.length} im Countdown, ${race.length} im Rennen`);
ok(cd.length >= 3, 'Beide zählen den Countdown gleichzeitig');
ok(max(cd) < 150, `Versatz der Rennuhren im Countdown: max ${max(cd).toFixed(0)} ms (< 150 ms)`);
ok(race.length >= 3 && max(race) < 150, `Versatz der Rennuhren im Rennen: max ${max(race).toFixed(0)} ms (< 150 ms)`);

// Genauigkeit: Der Gast zeigt das Auto des Hosts. Verglichen wird mit dem wahren Weg des Hosts (gemeinsame Uhr, beide Seiten
// zeichnen jedes Bild auf); bester Zeitversatz = Anzeigeverzögerung, Restfehler = Ruckeln/Abweichung der Übertragung.
for (const P of [A, B]) await P.page.keyboard.down('ArrowUp');
await A.page.waitForTimeout(2500);
const rec = (P, own) => P.page.evaluate(own => new Promise(res => {
  const G = window.__evo.G, r = own ? G.race.local : G.race.racers.find(x => x.id !== G.localId);
  const pts = [], t0 = performance.now();
  const tick = () => { pts.push([performance.timeOrigin + performance.now(), r.v.x, r.v.z, r.v.y]); if (performance.now() - t0 < 6000) requestAnimationFrame(tick); else res(pts); };
  requestAnimationFrame(tick);
}), own);
const [hostTrue, guestSees] = await Promise.all([rec(A, true), rec(B, false)]);
const at = (arr, t) => { // lineare Abfrage im Verlauf
  if (t < arr[0][0] || t > arr[arr.length - 1][0]) return null;
  let lo = 0, hi = arr.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m][0] <= t) lo = m; else hi = m; }
  const u = (t - arr[lo][0]) / Math.max(1e-6, arr[hi][0] - arr[lo][0]); return [arr[lo][1] + (arr[hi][1] - arr[lo][1]) * u, arr[lo][2] + (arr[hi][2] - arr[lo][2]) * u];
};
let best = { lag: 0, rms: 1e9, n: 0 };
for (let lag = 0; lag <= 450; lag += 10) {
  let sum = 0, n = 0;
  for (const [t, x, z] of guestSees) { const q = at(hostTrue, t - lag); if (q) { const e = Math.hypot(x - q[0], z - q[1]); if (e < 25) { sum += e * e; n++; } } }
  if (n > 20 && Math.sqrt(sum / n) < best.rms) best = { lag, rms: Math.sqrt(sum / n), n };
}
const sp = Math.hypot(hostTrue[hostTrue.length - 1][1] - hostTrue[0][1], hostTrue[hostTrue.length - 1][2] - hostTrue[0][2]) / 6;
console.log(`  Anzeige des Fremdautos: Verzögerung ${best.lag} ms, Restfehler ${best.rms.toFixed(2)} m (RMS, ${best.n} Bilder), Host Ø ${sp.toFixed(1)} m/s`);
ok(best.n > 20, 'genug Vergleichsbilder');
ok(best.lag <= 300, `Anzeigeverzögerung ${best.lag} ms (< 300 ms)`);
ok(best.rms < 1.2, `Restfehler ${best.rms.toFixed(2)} m < 1,2 m`);
ok(!A.errors.length && !B.errors.length, 'keine Fehler ' + [...A.errors, ...B.errors].slice(0, 2).join(' | '));
await browser.close();
console.log(failures ? `${failures} Prüfung(en) fehlgeschlagen.` : 'Alle Prüfungen bestanden.');
process.exit(failures ? 1 : 0);
