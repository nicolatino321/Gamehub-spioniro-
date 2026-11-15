import assert from 'node:assert/strict';
import { mkdirSync,readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createAnalysisAccount,FOOLS_PGN } from './chess-analysis-test-helpers.mjs';
import { removeTestAccounts } from './live-test-accounts.mjs';
const base=(process.argv[2]||'http://127.0.0.1:3108').replace(/\/$/,'');
const browser=await chromium.launch(),errors=[];
mkdirSync('test-artifacts/chess-analysis',{recursive:true});
try{
  const account=await createAnalysisAccount(),normal=await createAnalysisAccount('normal');
  const sdk=await(await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')).text();
  async function device(a,width=1280){
    const ctx=await browser.newContext({serviceWorkers:'block',viewport:{width,height:900},reducedMotion:'reduce'});
    await ctx.addInitScript(a=>{localStorage.setItem('spioniroAccountUsername',a.username);localStorage.setItem('spioniroAccountCode',a.code);localStorage.setItem('spioniroAccountSnapshot',JSON.stringify(a.snapshot));},a);
    await ctx.route('**/*supabase-js@2*',r=>r.fulfill({contentType:'text/javascript',body:sdk}));
    await ctx.route(/https:\/\/fonts\./,r=>r.abort());
    const page=await ctx.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));return{ctx,page};
  }
  const a=await device(account),p=a.page;
  await p.goto(base+'/games/chess-analysis/');await p.locator('#workspace:not([hidden])').waitFor();await p.locator('#serverStatus.ready').waitFor();
  await p.locator('#demoShort').click();await p.locator('#startBtn').click();await p.locator('#review:not([hidden])').waitFor();
  assert.equal(await p.locator('#board .square').count(),64);assert.equal(await p.locator('#movesList [data-ply]').count(),4);
  assert.match(await p.locator('#reportMeta').textContent(),/Stockfish 19/);assert.equal(await p.locator('script[src*="bot-engine"]').count(),0);
  await p.locator('#nextProblem').click();assert.match(await p.locator('#moveLabel').textContent(),/Patzer|Fehler|Ungenauigkeit|Verpasste Chance/);
  await p.locator('#showBest').click();assert.equal(await p.locator('#bestArrow').evaluate(el=>!el.hasAttribute('hidden')&&getComputedStyle(el).display!=='none'),true);
  await p.locator('[data-variation="1"]').click();assert.match(await p.locator('#board').getAttribute('aria-label'),/Schritt 1/);
  await p.locator('#returnGame').click();assert.equal(await p.locator('#variation').isVisible(),false);
  const before=await p.locator('#board .square').first().getAttribute('data-square');await p.locator('#flipBoard').click();assert.notEqual(await p.locator('#board .square').first().getAttribute('data-square'),before);assert.equal(await p.locator('#blackName').textContent(),'Weiß');await p.locator('#flipBoard').click();
  await p.locator('#firstMove').click();assert.equal(await p.locator('#prevMove').isDisabled(),true);await p.keyboard.press('ArrowRight');assert.equal(await p.locator('#timeline').inputValue(),'1');
  await p.locator('#lastMove').click();assert.match(await p.locator('#moveExplanation').textContent(),/schachmatt/);assert.match(await p.locator('#moveEval').textContent(),/Schwarz/);
  await p.locator('#nextProblem').click();
  assert.equal(await p.locator('.soc-panel.open').count(),0,'friends panel must stay closed during review');
  for(const width of [320,390,768,1280]){await p.setViewportSize({width,height:900});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow at '+width);}
  await p.screenshot({path:'test-artifacts/chess-analysis/desktop.png',fullPage:true});
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:'test-artifacts/chess-analysis/mobile.png',fullPage:true});
  assert.equal(await p.locator('.soc-panel.open').count(),0);
  // A separate browser gets the same completed report from the account, not local storage.
  const b=await device(account,390);await b.page.goto(base+'/games/chess-analysis/');await b.page.locator('#review:not([hidden])').waitFor();assert.equal(await b.page.locator('#movesList [data-ply]').count(),4);
  await p.locator('#newReview').click();await p.locator('#pgnFile').setInputFiles({name:'partie.pgn',mimeType:'text/plain',buffer:Buffer.from(FOOLS_PGN)});assert.equal(await p.locator('#pgn').inputValue(),FOOLS_PGN);
  await a.ctx.route('**/functions/v1/chess-analysis/jobs/*/read',r=>r.fulfill({status:404,contentType:'application/json',body:JSON.stringify({error:'Diese Analyse ist abgelaufen.'})}));
  await p.locator('#startBtn').click();await p.locator('#formError').filter({hasText:/abgelaufen/}).waitFor();assert.equal(await p.locator('#startBtn').isDisabled(),false,'expired server job must allow a fresh analysis');assert.equal(await p.locator('#progressCard').isVisible(),false);
  await p.evaluate(()=>SpioniroAccount.logout());await p.locator('#gate:not([hidden])').waitFor();assert.equal(await p.locator('#board').textContent(),'');assert.equal(await p.locator('#pgn').inputValue(),'');
  const denied=await device(normal,390);await denied.page.goto(base+'/games/chess-analysis/');await denied.page.waitForFunction(()=>SpioniroAccount.isLoggedIn());assert.equal(await denied.page.locator('#workspace').isVisible(),false);
  await denied.page.goto(base+'/games/devarena/');await denied.page.locator('#gate.show').waitFor();assert.equal(await denied.page.locator('a[href="/games/chess-analysis/"]').isVisible(),false);
  assert.equal(readFileSync('index.html','utf8').includes('/games/chess-analysis/'),false,'normal hub is unchanged');
  await a.ctx.close();await b.ctx.close();await denied.ctx.close();assert.deepEqual(errors,[]);
  console.log('Analysis UI: real server report, best-line replay, arrows, flip, mate, keyboard, PGN file, responsive layouts, cross-device restore and role/account isolation passed.');
}finally{await browser.close();await removeTestAccounts();}
