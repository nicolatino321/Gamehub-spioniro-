// Regression des Zieh-Lebenszyklus. Keine Konten oder Datenbankänderungen.
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
const browser=await chromium.launch();
const base=process.argv[2]||'http://127.0.0.1:3000';
const errors=[];
async function plan(page,touch=false){return page.evaluate(touch=>{
  const g=BlockBoomGame,L=BlockBoomLogic,m=g.metrics();
  for(let slot=0;slot<3;slot++){
    const id=g.state.hand[slot];if(id<0)continue;const sh=L.SHAPES[id],at=L.placements(g.state.board,id)[0];if(!at)continue;
    const b=document.querySelector(`#tray [data-slot="${slot}"] .bb-piece`).getBoundingClientRect(),gw=sh.w*m.cell+(sh.w-1)*m.gap,gh=sh.h*m.cell+(sh.h-1)*m.gap;
    return {slot,row:at[0],col:at[1],start:{x:b.x+b.width/2,y:b.y+b.height/2},end:{x:m.originX+at[1]*m.pitch+gw/2,y:m.originY+at[0]*m.pitch+gh*(touch?1:.5)+(touch?m.cell*.95:0)}};
  }
  throw new Error('Kein Zug verfügbar');
},touch);}
async function idle(page){await page.waitForTimeout(280);assert.equal(await page.evaluate(()=>BlockBoomInput.busy),false);assert(await page.locator('#ghost').evaluate(el=>el.classList.contains('hidden')));assert.equal(await page.locator('#tray .lifting').count(),0);}
async function fresh(page){await page.evaluate(()=>BlockBoomGame.newGame());await page.waitForTimeout(40);}
async function mouseDrop(page,p){await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();await page.mouse.move(p.end.x,p.end.y,{steps:9});await page.mouse.up();}
async function pointer(page,type,p,id=71){await page.evaluate(({type,p,id})=>document.querySelector('#tray').dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'mouse',isPrimary:true,buttons:type==='pointerup'?0:1,button:0,clientX:p.x,clientY:p.y,bubbles:true,cancelable:true})),{type,p,id});}
try{
  const ctx=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/games/blockboom/');await page.waitForFunction(()=>window.BlockBoomGame?.save?.gameId);await page.waitForTimeout(250);
  await page.evaluate(()=>{window.__originalCapture=Element.prototype.setPointerCapture;Element.prototype.setPointerCapture=function(){throw new DOMException('Simulierter Capture-Ausfall','InvalidStateError');};});
  let p=await plan(page);await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Capture-Ausfall: echtes Maus-Ziehen verlässt Ablage, setzt Block einmal und gibt Eingabe frei');
  // Loslassen mit Endkoordinaten, ohne zuvor einen letzten pointermove auszulösen.
  await fresh(page);p=await plan(page);
  await page.locator(`#tray [data-slot="${p.slot}"]`).dispatchEvent('pointerdown',{pointerId:71,pointerType:'mouse',isPrimary:true,buttons:1,button:0,clientX:p.start.x,clientY:p.start.y});
  await pointer(page,'pointerup',p.end);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Release-Koordinaten werden auch ohne letzten Bewegungs-Frame ausgewertet');
  await fresh(page);p=await plan(page);await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();await page.mouse.move(p.end.x,p.end.y,{steps:5});
  await page.evaluate(()=>{window.__eatUp=e=>{e.stopImmediatePropagation();window.removeEventListener('pointerup',window.__eatUp,true);};window.addEventListener('pointerup',window.__eatUp,true);});
  await page.mouse.up();await page.mouse.move(p.end.x+3,p.end.y+3);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),0);
  p=await plan(page);await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Verlorenes Loslassen: Hover mit buttons=0 räumt auf; nächster Zug funktioniert ohne Reload');
  await fresh(page);p=await plan(page);await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();await page.mouse.move(p.end.x,p.end.y,{steps:5});
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),0);
  p=await plan(page);await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Fokusverlust während des Haltens bricht sicher ab, anschließend direkt weiterspielbar');
  await fresh(page);p=await plan(page);
  await page.evaluate(()=>{window.__originalTimeout=window.setTimeout;window.setTimeout=function(fn,ms,...args){if(ms===90)return window.__originalTimeout(()=>{},0);return window.__originalTimeout(fn,ms,...args);};});
  await mouseDrop(page,p);await page.waitForTimeout(1350);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),0);
  await page.evaluate(()=>{window.setTimeout=window.__originalTimeout;});p=await plan(page);await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Ausgefallener Abschluss-Timer: unabhängige Freigabe entfernt Sperre und Geist ohne Zugverlust');
  await fresh(page);p=await plan(page);await mouseDrop(page,p);await page.evaluate(()=>BlockBoomGame.newGame());await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),0);
  console.log('✓ Neue Partie während des Einrastens: alter Timer setzt keinen Block in der neuen Partie');
  await fresh(page);p=await plan(page);
  await page.evaluate(()=>Object.defineProperty(document.querySelector('#ghostInner'),'innerHTML',{configurable:true,set(){throw new Error('Simulierter Darstellungsfehler');}}));
  await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();await page.mouse.up();await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),0);
  await page.evaluate(()=>{delete document.querySelector('#ghostInner').innerHTML;});p=await plan(page);await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Fehler beim Anheben hinterlässt weder Ziehsperre noch versteckten Block');
  // Ohne Capture darf ein anderes Element das Loslassen in der Bubble-Phase stoppen.
  await fresh(page);p=await plan(page);await page.evaluate(()=>document.querySelector('#board').addEventListener('pointerup',e=>e.stopPropagation()));await mouseDrop(page,p);await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Dokument-Capture erfasst Loslassen trotz stopPropagation am Spielfeld');
  await page.evaluate(()=>{Element.prototype.setPointerCapture=window.__originalCapture;});
  await fresh(page);p=await plan(page);await page.mouse.move(p.start.x,p.start.y);await page.mouse.down();await page.waitForTimeout(2500);assert.equal(await page.evaluate(()=>BlockBoomInput.busy),true);await page.mouse.move(p.end.x,p.end.y,{steps:8});await page.mouse.up();await idle(page);assert.equal(await page.evaluate(()=>BlockBoomGame.state.moves),1);
  console.log('✓ Längeres bewusstes Halten bleibt möglich; reguläres Capture funktioniert');
  await ctx.close();
  for(const [name,device] of [['Handy',devices['iPhone 13']],['iPad',devices['iPad (gen 7)']]]){
    const touchCtx=await browser.newContext({...device,serviceWorkers:'block'}),t=await touchCtx.newPage();t.on('pageerror',e=>errors.push(e.message));await t.goto(base+'/games/blockboom/');await t.waitForFunction(()=>window.BlockBoomGame?.save?.gameId);await t.waitForTimeout(250);
    const cdp=await touchCtx.newCDPSession(t);
    async function touchDrag(q,cancel=false){await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...q.start,id:1}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:q.start.x+(q.end.x-q.start.x)*i/8,y:q.start.y+(q.end.y-q.start.y)*i/8,id:1}]});await t.waitForTimeout(12);}await cdp.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});await idle(t);}
    p=await plan(t,true);await touchDrag(p,true);assert.equal(await t.evaluate(()=>BlockBoomGame.state.moves),0);
    for(let i=0;i<5;i++){p=await plan(t,true);await touchDrag(p);assert.equal(await t.evaluate(()=>BlockBoomGame.state.moves),i+1);}
    // Antippen + Zielfeld muss nach der Umstellung weiter funktionieren.
    p=await plan(t,true);await t.touchscreen.tap(p.start.x,p.start.y);await idle(t);assert.equal(await t.evaluate(()=>BlockBoomInput.selected),p.slot);
    const target=await t.evaluate(p=>{const m=BlockBoomGame.metrics(),sh=BlockBoomLogic.SHAPES[BlockBoomGame.state.hand[p.slot]];return {x:m.originX+(p.col+Math.floor((sh.w-1)/2))*m.pitch+m.cell/2,y:m.originY+(p.row+Math.floor((sh.h-1)/2))*m.pitch+m.cell/2};},p);
    await t.touchscreen.tap(target.x,target.y);await idle(t);assert.equal(await t.evaluate(()=>BlockBoomGame.state.moves),6);
    console.log('✓ '+name+': echter Touch-Abbruch, Folgezüge und Antippen + Zielfeld');await touchCtx.close();
  }
  assert.deepEqual(errors,[]);console.log('✓ Keine unbehandelten JavaScript-Fehler');
}finally{await browser.close();}
