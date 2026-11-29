// Solitär mit Konto gegen den echten Server (Port 3000 + env.js): gewertete Partie, Gerätewechsel, Offline-Verzweigung,
// gleiche Karten neu. Legt ein temporäres Testkonto an und löscht es am Ende wieder.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, devices } from 'playwright';
const base = process.argv[2] || 'http://127.0.0.1:3000';
const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8'), API = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1], KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const auth = { p_username: 'qsolui' + Date.now().toString(36), p_code: 'QS3C' };
async function rpc(name, args) { const r = await fetch(API + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); const t = await r.text(), b = t ? JSON.parse(t) : null; if (!r.ok) throw new Error(b?.message || t); return b; }
const browser = await chromium.launch(), errors = []; let registered = false;
async function open(opts) {
  const ctx = await browser.newContext({ ...opts, serviceWorkers: 'block' });
  await ctx.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));   // Beta-Sperre: Mechanik im Test ohne Rollenkonto
  await ctx.addInitScript(a => { localStorage.setItem('spioniroAccountUsername', a.p_username); localStorage.setItem('spioniroAccountCode', a.p_code); }, auth);
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/games/solitaire/');
  await p.waitForFunction(() => window.SolitaireGame?.save?.official, null, { timeout: 20000 });
  await p.evaluate(() => SolitaireGame.showGame());
  return { ctx, p };
}
const snap = p => p.evaluate(() => ({ save: SolitaireGame.save, state: SolitaireGame.state }));
const synced = p => p.waitForFunction(() => SolitaireGame.save.synced === SolitaireGame.save.events.length, null, { timeout: 15000 });
try {
  auth.p_code = await rpc('account_register', { ...auth, p_display_name: 'QA Solitaire UI' }); registered = true;
  const a = await open({ viewport: { width: 1440, height: 1000 } });
  await a.p.evaluate(() => { for (let i = 0; i < 3; i++) SolitaireGame.act({ type: 'draw' }); const m = SolitaireLogic.legalMoves(SolitaireGame.state)[0]; if (m) SolitaireGame.act(m); });
  await synced(a.p);
  const b = await open(devices['iPad (gen 7)']);
  assert.equal((await snap(b.p)).save.id, (await snap(a.p)).save.id, 'Gerätewechsel: andere Partie');
  assert.deepEqual((await snap(b.p)).state, (await snap(a.p)).state, 'Gerätewechsel: anderer Stand');
  console.log('✓ Gewertete Partie vom Server, Gerätewechsel setzt exakt fort');

  await a.ctx.setOffline(true);
  await a.p.evaluate(() => SolitaireGame.act({ type: 'draw' }));
  await b.p.evaluate(() => SolitaireGame.act({ type: 'undo' }));
  await synced(b.p);
  await a.ctx.setOffline(false);
  await a.p.evaluate(() => window.dispatchEvent(new Event('online')));
  await a.p.waitForFunction(ev => JSON.stringify(SolitaireGame.save.events) === ev, JSON.stringify((await snap(b.p)).save.events), { timeout: 15000 });
  assert.deepEqual((await snap(a.p)).state, (await snap(b.p)).state, 'Konflikt: Serverstand nicht übernommen');
  console.log('✓ Offline-Verzweigung: der Serverstand gewinnt, beide Geräte gleich');

  const seed = (await snap(a.p)).save.seed;
  await a.p.locator('#btnMenu').click(); await a.p.locator('#mRestart').click(); await a.p.locator('.c-confirm [data-ok]').click();
  await a.p.waitForFunction(() => SolitaireGame.state.moves === 0 && SolitaireGame.save.official);
  assert.equal((await snap(a.p)).save.seed, seed, 'gleiche Karten neu: anderer Seed');
  assert.equal((await rpc('solitaire_state', auth)).game.id, (await snap(a.p)).save.id, 'Neustart nicht beim Server');
  console.log('✓ Gleiche Karten neu bleibt eine gewertete Partie mit derselben Verteilung');
  await a.ctx.close(); await b.ctx.close();
  assert.deepEqual(errors, []);
} finally { await browser.close(); if (registered) await rpc('account_delete', auth); }
console.log('✓ Keine JavaScript-Fehler; Testkonto entfernt');
