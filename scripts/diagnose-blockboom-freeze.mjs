// Reine Diagnose: instrumentiert nur ausgelieferte Testantworten, ändert keine Spieldateien.
import {chromium,devices} from 'playwright';
import {readFileSync} from 'node:fs';
const browser=await chromium.launch(),errors=[];
try{
const ctx=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block'}),page=await ctx.newPage();
await page.route('**/games/blockboom/input.js*',r=>r.fulfill({contentType:'text/javascript',body:readFileSync('games/blockboom/input.js','utf8').replace('get busy() {','get diagnostic() { return {snapping, snapAt, drag: drag && {slot:drag.slot,pointerId:drag.pointerId,t0:drag.t0,tl:drag.tl}, locked:o.isLocked(), selected}; },\n    get busy() {')}));
page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:3000/games/blockboom/');await page.waitForFunction(()=>window.BlockBoomGame?.save?.gameId);await page.waitForTimeout(250);
const cdp=await ctx.newCDPSession(page);
async function plan(){return page.evaluate(()=>{const g=BlockBoomGame,L=BlockBoomLogic,m=g.metrics();for(let slot=0;slot<3;slot++){const id=g.state.hand[slot];if(id<0)continue;const sh=L.SHAPES[id],p=L.placements(g.state.board,id)[0];if(!p)continue;const b=document.querySelector(`#tray [data-slot="${slot}"] .bb-piece`).getBoundingClientRect(),gw=sh.w*m.cell+(sh.w-1)*m.gap,gh=sh.h*m.cell+(sh.h-1)*m.gap;return {slot,start:{x:b.x+b.width/2,y:b.y+b.height/2},end:{x:m.originX+p[1]*m.pitch+gw/2,y:m.originY+p[0]*m.pitch+gh+m.cell*.95},moves:g.state.moves};}return null;});}
async function drag(p,mode){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...p.start,id:1}]});
for(let i=1;i<=6;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:p.start.x+(p.end.x-p.start.x)*i/6,y:p.start.y+(p.end.y-p.start.y)*i/6,id:1}]});await page.waitForTimeout(5);}
if(mode===1)await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});else if(mode===2){await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}else await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
for(let i=0;i<36;i++){
  if(await page.evaluate(()=>BlockBoomGame.state.over)){await page.click('#overNew');await page.waitForTimeout(250);}
  const p=await plan();if(!p)break;
  await drag(p,i%7===0?1:i%11===0?2:0);await page.waitForTimeout(300);
  const d=await page.evaluate(()=>({input:BlockBoomInput.diagnostic,moves:BlockBoomGame.state.moves,over:BlockBoomGame.state.over,ghost:!document.querySelector('#ghost').classList.contains('hidden')}));
  if(d.input.snapping||d.input.drag||d.input.locked&&!d.over){console.log('BLOCKED',JSON.stringify({i,...d}));break;}
  if(i%7!==0&&i%11!==0&&d.moves===p.moves)console.log('NO MOVE',JSON.stringify({i,...d}));
}
console.log('RESULT',JSON.stringify({errors,state:await page.evaluate(()=>({moves:BlockBoomGame.state.moves,over:BlockBoomGame.state.over,input:BlockBoomInput.diagnostic}))}));
await ctx.close();
}finally{await browser.close();}
