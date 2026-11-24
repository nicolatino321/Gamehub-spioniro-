import { chromium, devices } from 'playwright';
// Aufruf: npm run serve (Port 3000), dann npm run test:smoke [basis-url]
const BASE=(process.argv[2]||'http://127.0.0.1:3000').replace(/\/$/,'');
const b=await chromium.launch();
const p=await (await b.newContext({...devices['iPhone 12']})).newPage();
const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
async function beta(){const x=p.locator('#betaConfirm');if(await x.isVisible().catch(()=>0)){await x.click().catch(()=>{});await p.waitForTimeout(250);}}
async function go(u){await p.goto(BASE+u,{waitUntil:'load'});await p.waitForTimeout(700);await beta();}
function y(s){return p.evaluate(sel=>{const e=document.querySelector(sel);return e?Math.round(e.getBoundingClientRect().top):-1;},s);}
const R=[];
async function chk(u,mainSel,btnSel,statsSel,label){
  await go(u);
  const my=await y(mainSel), by=await y(btnSel);
  let ok=my>=0&&by>=0&&my<by, extra='';
  if(statsSel){const sy=await y(statsSel); ok=ok&&sy>=0&&by<sy; extra=` stats=${sy}`;}
  R.push(`${label}: main=${my} btn=${by}${extra} -> ${ok?'OK':'FAIL'}`);
}
await chk('/games/casino/crash/','.cr-main','#crBtnBet','.cr-stats','CRASH');
await chk('/games/casino/mines/','.mn-main','#mnBtnStart','.mn-stats','MINES');
await chk('/games/casino/tower/','.tw-main','#twBtnStart','.tw-stats','TOWER');
await chk('/games/casino/overunder/','.dc-main','#dcBtnPlay','.dc-stats','OVERUNDER');
await chk('/games/casino/horses/','.hr-main','#hrBtnStart','.hr-stats','HORSES');
await chk('/games/casino/hilo/','.hl-main','#hlBtnStart','.hl-stats','HILO');
await chk('/games/casino/craps/','.cr-main','#crBtnPlay','.cr-stats','CRAPS');
await go('/games/casino/plinko/');
{const my=await y('.pl-main'), by=await y('#plManualSection'); R.push(`PLINKO order: main=${my} bet=${by} -> ${my<by?'OK':'FAIL'}`);}
await go('/games/casino/crash/');
{const cw=await p.evaluate(()=>Math.round(document.querySelector('#crStage').getBoundingClientRect().width)); const vw=await p.evaluate(()=>window.innerWidth); R.push(`CRASH width=${cw} vw=${vw} -> ${cw>vw*0.85?'OK':'FAIL'}`);}
await go('/games/casino/plinko/');
{const pw=await p.evaluate(()=>Math.round(document.querySelector('.pl-stage').getBoundingClientRect().width)); const ph=await p.evaluate(()=>{const c=document.querySelector('#plCanvas');return c?Math.round(c.getBoundingClientRect().height):-1;}); R.push(`PLINKO stageW=${pw}(<=320) canvasH=${ph} -> ${pw<=320?'OK':'FAIL'}`);}
await go('/games/casino/blackjack/');
{const t=await p.locator('.casino-dock-cashout .lbl').textContent().catch(()=>''); R.push(`DOCK label="${t}" -> ${/Cashout/.test(t)?'OK':'FAIL'}`);}
R.push('JS-Errors: '+JSON.stringify(errs.filter(e=>!/404|CasinoBank|not loaded|Leaderboard/i.test(e))));
await b.close();
console.log(R.join('\n'));
if (R.some(line => /FAIL/.test(line)) || /JS-Errors: \[.+\]/.test(R[R.length - 1])) process.exitCode = 1;
