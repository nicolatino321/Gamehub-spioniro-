import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { dailyAnswer, normalizeWord, wordHash } from './wordle-words-lib.mjs';

const data=JSON.parse(readFileSync(new URL('../games/wordle/data/words.de.json',import.meta.url),'utf8'));
assert.ok(data.allowed.length>=8000&&data.answers.length>=2000);
for(const word of ['APFEL','BLUME','TISCH','WOLKE'])assert.ok(data.allowed.includes(word),word);
assert.equal(normalizeWord('Grüße'),'GRUSSE');
assert.equal(normalizeWord('Käfer'),'KAFER');
for(const key of ['allowed','answers'])assert.equal(wordHash(data[key]),data.checksums[key]);
const cycle=Array.from({length:data.answers.length},(_,i)=>new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10));
assert.equal(new Set(cycle.map(day=>dailyAnswer(data,day))).size,data.answers.length,'No repeated daily answer within one cycle');
assert.equal(dailyAnswer(data,'2026-11-12'),'KAESE','Keep the previous German daily on the transition day');

const port=Number(process.env.WORDLE_WORDS_TEST_PORT||3111),base='http://127.0.0.1:'+port;
const server=spawn(process.execPath,['scripts/serve-local.mjs',String(port)],{stdio:'ignore'});
let browser;
try{
  for(let i=0;i<50;i++){try{if((await fetch(base+'/games/wordle/')).ok)break;}catch(_){}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch();
  const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width:375,height:812}});
  const externalWords=[],errors=[];
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base){if(/github|wordlist/i.test(url.href))externalWords.push(url.href);return route.fulfill({body:''});}
    return route.continue();
  });
  await context.addInitScript(()=>localStorage.setItem('sp-wordle-lang','en'));
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.clock.install({time:new Date('2026-11-12T12:00:00Z')});
  await page.goto(base+'/games/wordle/');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='');
  assert.equal(await page.locator('#language').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('sp-wordle-lang')),null);
  assert.equal(await page.evaluate(()=>WordleDaily.read('en')),null);
  assert.equal(await page.locator('#wordCount').textContent(),'10.497 deutsche Wörter');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.keyboard.type('KAESE');await page.keyboard.press('Enter');
  await page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.equal(await page.evaluate(()=>WordleDaily.read('de').answer),'KAESE');
  // The deployed vocabulary must not make an older in-progress saved answer unplayable.
  assert.equal(data.allowed.includes('QXZQX'),false);
  await page.evaluate(()=>WordleDaily.write('de',WordleDaily.day(),{sourceVersion:2,answer:'QXZQX',guesses:['BLUME'],ended:false,solved:false}));
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#grid').textContent==='BLUME');
  await page.keyboard.type('QXZQX');await page.keyboard.press('Enter');
  await page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.equal(await page.evaluate(()=>WordleDaily.read('de').solved),true);
  assert.deepEqual(externalWords,[]);assert.deepEqual(errors,[]);
  await context.close();
  console.log('German Wordle: bundled vocabulary, repeat-free daily cycle, transition day, German-only UI and legacy saved answers passed.');
}finally{await browser?.close();server.kill();}
