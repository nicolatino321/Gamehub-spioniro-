import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser=await chromium.launch();
try{
  const ctx=await browser.newContext({serviceWorkers:'block'}),page=await ctx.newPage();
  await page.goto('http://127.0.0.1:3000/');
  const tile=page.locator('[data-game="solitaire"]');assert.equal(await tile.count(),1);assert.equal(await tile.getAttribute('aria-disabled'),'true');assert.equal(await tile.getAttribute('href'),null);assert.match(await tile.textContent(),/IN BEARBEITUNG/);
  await page.goto('http://127.0.0.1:3000/games/devarena/');assert.equal(await page.locator('a.card[href="/games/solitaire/"]').count(),1);assert.match(await page.locator('a.card[href="/games/solitaire/"]').textContent(),/Beta/);
  await page.goto('http://127.0.0.1:3000/games/solitaire/');await page.waitForSelector('#betaGuardOverlay');assert(await page.locator('#betaGuardOverlay').isVisible());assert.match(await page.title(),/Beta/);assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'),'noindex,nofollow');
  console.log('✓ Solitär auf der Startseite als in Bearbeitung und nicht anklickbar; interner Beta-Zugang bleibt bestehen; Direktaufruf für Gäste gesperrt.');
  await ctx.close();
}finally{await browser.close();}
