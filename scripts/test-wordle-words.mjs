import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import vm from 'node:vm';
import { chromium } from 'playwright';
import { dailyAnswer, normalizeWord, wordHash } from './wordle-words-lib.mjs';
import { ANSWER_EXCLUSIONS } from './wordle-answer-review.mjs';

const data=JSON.parse(readFileSync(new URL('../games/wordle/data/words.de.json',import.meta.url),'utf8'));
assert.equal(data.schema,2);
assert.ok(data.allowed.length>=8000&&data.answers.length>=1000);
const allowedSet=new Set(data.allowed),answerSet=new Set(data.answers);
for(const word of ['APFEL','BLUME','TISCH','WOLKE','PARTY','HOBBY','SPORT'])assert.ok(answerSet.has(word),'Lösung fehlt: '+word);
for(const word of ['KAESE','MUEDE','GRUSS'])assert.ok(allowedSet.has(word),'Eingabe fehlt: '+word);
// Keine Scheinwörter aus Umlaut-Zusammenfall und keine reinen Englischwörter als Lösung.
for(const word of ['HORER','KUCHE','MUHLE','ZWOLF','GUTIG','KASE'])assert.ok(!allowedSet.has(word),'Scheinwort erlaubt: '+word);
for(const word of ['VOICE','FIGHT','FIRST','LIGHT','DILDO','ARSCH'])assert.ok(!answerSet.has(word),'ungeeignete Lösung: '+word);
for(const word of data.answers)assert.ok(!ANSWER_EXCLUSIONS.has(word));
assert.equal(normalizeWord('Grüße'),'GRUESSE');
assert.equal(normalizeWord('Käse'),'KAESE');
assert.equal(normalizeWord('straße'),'STRASSE');
for(const key of ['allowed','answers'])assert.equal(wordHash(data[key]),data.checksums[key]);
const cycle=Array.from({length:data.answers.length},(_,i)=>new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10));
assert.equal(new Set(cycle.map(day=>dailyAnswer(data,day))).size,data.answers.length,'No repeated daily answer within one cycle');
assert.equal(dailyAnswer(data,data.transition.day),data.transition.answer,'Keep the previous daily on the transition day');

// Auswertung mehrfach vorkommender Buchstaben (dieselbe Funktion wie im Spiel).
const sandbox={};vm.runInNewContext(readFileSync(new URL('../games/wordle/score.js',import.meta.url),'utf8'),sandbox);
const score=(g,a)=>sandbox.WordleScore.scoreGuess(g,a).map(s=>s==='correct'?'G':s==='present'?'Y':'-').join('');
const cases=[
  ['APFEL','APFEL','GGGGG'],
  ['EIMER','LEBEN','Y--G-'],   // E zweimal geraten, einmal grün (Pos. 4), das andere E gelb (LEBEN hat zwei E)
  ['EEEEE','LEBEN','-G-G-'],   // nur so viele E markiert, wie es gibt: beide grün, Rest grau
  ['ESSEN','LEBEN','Y--GG'],
  ['KAKAO','KASSE','GG---'],   // K und A je nur einmal in KASSE
  ['SEELE','LESEN','YGYY-'],  // drittes E grau: LESEN hat nur zwei E, eines davon schon grün,
  ['STAAT','TASSE','YYY--'],
  ['ALLEE','LEBEN','-Y-GY'],  // zweites L grau, E einmal grün + einmal gelb,
  ['PAPPE','APFEL','YY--Y'],  // P nur einmal gelb,
  ['MAMMA','KOMMA','--GGG'],
];
for(const [guess,answer,expected] of cases)assert.equal(score(guess,answer),expected,guess+' → '+answer);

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
  await page.clock.install({time:new Date(data.transition.day+'T12:00:00Z')});
  await page.goto(base+'/games/wordle/');
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='');
  assert.equal(await page.locator('#language').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('sp-wordle-lang')),null);
  assert.equal(await page.evaluate(()=>WordleDaily.read('en')),null);
  assert.equal(await page.locator('#wordCount').textContent(),data.allowed.length.toLocaleString('de-DE')+' deutsche Wörter');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  // Physische Umlaut-Eingabe: Ä wird zu AE.
  await page.keyboard.type('K');await page.evaluate(()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'ä',bubbles:true,cancelable:true})));await page.keyboard.type('SE');
  await page.waitForFunction(()=>document.querySelector('#grid').textContent==='KAESE');
  await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');await page.keyboard.press('Backspace');
  await page.keyboard.type(data.transition.answer);await page.keyboard.press('Enter');
  await page.locator('#friendsPanel:not(.hidden)').waitFor();
  assert.equal(await page.evaluate(()=>WordleDaily.read('de').answer),data.transition.answer);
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
  console.log('German Wordle: '+data.answers.length+' answers / '+data.allowed.length+' guesses, umlaut rule, '+cases.length+' duplicate-letter cases, bundled vocabulary, repeat-free daily cycle, transition day, German-only UI and legacy saved answers passed.');
}finally{await browser?.close();server.kill();}
