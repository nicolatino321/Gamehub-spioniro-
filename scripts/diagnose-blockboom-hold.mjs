// Diagnose, kein Produktfix. Testet Halten und einen kontrollierten Pointer-Capture-Ausfall.
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const src = readFileSync('games/blockboom/input.js', 'utf8').replace('get busy() {', 'get diagnostic() { return {snapping, drag:drag&&{slot:drag.slot,pointerId:drag.pointerId},locked:o.isLocked()}; },\n    get busy() {');
try {
  for (const kind of process.argv[2] ? [process.argv[2]] : ['pc', 'phone', 'ipad', 'capture-failure']) {
    const touch = kind === 'phone' || kind === 'ipad';
    const ctx = await browser.newContext({ ...(kind === 'phone' ? devices['iPhone 13'] : kind === 'ipad' ? devices['iPad (gen 7)'] : { viewport: { width:1280,height:900 } }), serviceWorkers:'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/games/blockboom/input.js*', r => r.fulfill({contentType:'text/javascript',body:src}));
    await page.goto('http://127.0.0.1:3000/games/blockboom/');
    await page.waitForFunction(()=>window.BlockBoomGame?.save?.gameId);
    await page.waitForTimeout(250);
    if(kind==='capture-failure') await page.evaluate(()=>{Element.prototype.setPointerCapture=function(){throw new DOMException('Controlled diagnostic failure','InvalidStateError');};});
    const p=await page.evaluate(touch=>{
      const g=BlockBoomGame,L=BlockBoomLogic,m=g.metrics(),slot=0,id=g.state.hand[slot],sh=L.SHAPES[id],at=L.placements(g.state.board,id)[0];
      const b=document.querySelector('#tray [data-slot="0"] .bb-piece').getBoundingClientRect(),gw=sh.w*m.cell+(sh.w-1)*m.gap,gh=sh.h*m.cell+(sh.h-1)*m.gap;
      return {start:{x:b.x+b.width/2,y:b.y+b.height/2},end:{x:m.originX+at[1]*m.pitch+gw/2,y:m.originY+at[0]*m.pitch+gh*(touch?1:.5)+(touch?m.cell*.95:0)}};
    },touch);
    let cdp;
    if(touch){cdp=await ctx.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p.start]});}
    else {await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();}
    await page.waitForTimeout(2700);
    for(let i=1;i<=12;i++){
      const pos={x:p.start.x+(p.end.x-p.start.x)*i/12,y:p.start.y+(p.end.y-p.start.y)*i/12};
      if(touch)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[pos]});else await page.mouse.move(pos.x,pos.y);
      await page.waitForTimeout(12);
    }
    if(touch)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.mouse.up();
    await page.waitForTimeout(350);
    const result=await page.evaluate(()=>({input:BlockBoomInput.diagnostic,moves:BlockBoomGame.state.moves,busy:BlockBoomInput.busy,ghost:!document.querySelector('#ghost').classList.contains('hidden')}));
    assert.equal(result.moves,1);assert.equal(result.busy,false);assert.equal(result.ghost,false);
    if(kind==='capture-failure'){await page.click('#btnMenu');assert(await page.locator('#menuDialog.on').isVisible());}
    console.log(JSON.stringify({kind,...result,errors}));
    await ctx.close();
  }
}finally{await browser.close();}
