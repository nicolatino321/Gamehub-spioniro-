// Profilrahmen dürfen beim Neuzeichnen von Listen nicht aufblitzen/verschwinden (player-identity.js, ringAdded).
//   npm run serve (Port 3000) · node scripts/test-frame-flicker.mjs [http://127.0.0.1:3000]
// Das Levelsystem-RPC progress_frames wird im Browser durch einen Stub ersetzt (kein Server nötig).
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const ID = '22222222-2222-4222-8222-222222222222';
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, serviceWorkers: 'block' });
await ctx.route('**/@supabase/supabase-js**', r => r.fulfill({ contentType: 'text/javascript', body: `window.supabase={createClient:()=>({rpc:async()=>({data:{'${ID}':'frame.gold'},error:null}),auth:{onAuthStateChange(){return{data:{subscription:{unsubscribe(){}}}}},getSession:async()=>({data:{session:null}})},channel(){const c={on(){return c},subscribe(){return c}};return c},from(){return{select(){return this}}},removeChannel(){}})}` }));
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(base + '/games/wordle/', { waitUntil: 'load' });
await page.waitForFunction(() => window.SpioniroPlayerIdentity);
const res = await page.evaluate(async id => {
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:50px;top:50px;z-index:9999'; document.body.appendChild(host);
  const draw = () => { host.innerHTML = `<ul><li><span class="av" data-frame-id="${id}" style="display:inline-block;width:40px;height:40px;border-radius:50%;overflow:hidden"><svg class="c-av" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#fa0"/></svg></span></li></ul>`; };
  const ringed = () => !!host.querySelector('.spi-ring');
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  draw(); await sleep(1500);
  const out = { initial: ringed(), frames: 0, missing: 0 };
  let stop = false;
  (function loop() { if (stop) return; out.frames++; if (!ringed()) { out.missing++; (out.at = out.at || []).push(out.frames); } if (!stop) requestAnimationFrame(loop); })();
  for (let i = 0; i < 5; i++) { draw(); await sleep(500); }
  stop = true;
  // Rahmen-Kennung erst nachträglich gesetzt (decorateLobby): ebenfalls sofort beringen
  host.innerHTML = '<span class="av" style="display:inline-block;width:40px;height:40px;border-radius:50%"><svg class="c-av" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="20"/></svg></span>';
  await sleep(300);
  host.querySelector('.av').dataset.frameId = id;
  await Promise.resolve(); await sleep(0);
  out.lateAttr = ringed();
  return out;
}, ID);
assert.ok(res.initial, 'Rahmen erscheint nach dem ersten Zeichnen');
assert.equal(res.missing, 0, `Rahmen fehlt nach dem Neuzeichnen in ${res.missing} von ${res.frames} Bildern (Bild ${res.at})`);
assert.ok(res.lateAttr, 'nachträglich gesetzte data-frame-id bekommt den Rahmen sofort');
assert.deepEqual(errors, [], 'keine Seitenfehler');
console.log(`Profilrahmen: kein Aufblitzen beim Neuzeichnen (${res.frames} Bilder geprüft, 0 ohne Rahmen).`);
await browser.close();
