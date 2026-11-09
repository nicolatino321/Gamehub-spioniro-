import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { solve } from './solitaire-test-helpers.mjs';
const base=process.argv[2]||'http://127.0.0.1:3000', browser=await chromium.launch();
mkdirSync('test-artifacts/solitaire',{recursive:true});
const errors=[];
async function open(opts={},initial=null){
  const context=await browser.newContext({...opts,serviceWorkers:'block'});
  await context.addInitScript(s=>{if(s)localStorage.setItem('solitaire:v1:guest',JSON.stringify(s));},initial);
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  // Mechanikprüfung im isolierten Kontext; der echte Beta-Zugang wird separat geprüft.
  await page.route('**/beta-guard.js*',route=>route.fulfill({contentType:'text/javascript',body:''}));
  await page.goto(base+'/games/solitaire/',{waitUntil:'load'});await page.waitForFunction(()=>window.SolitaireGame);return {context,page};
}
const snapshot=page=>page.evaluate(()=>({state:SolitaireGame.state,save:SolitaireGame.save}));
try {
  for(const [name,opts] of [['desktop',{viewport:{width:1440,height:1000}}],['phone',{...devices['iPhone 13']}],['small',{viewport:{width:320,height:640},isMobile:true,hasTouch:true,deviceScaleFactor:1}],['ipad',{...devices['iPad (gen 7)']}],['ipad-landscape',{viewport:{width:1080,height:810},isMobile:true,hasTouch:true}],['phone-landscape',{viewport:{width:844,height:390},isMobile:true,hasTouch:true}]]){
    const {page,context}=await open(opts);
    const metrics=await page.evaluate(()=>{const b=document.querySelector('#board').getBoundingClientRect();const cols=[...document.querySelectorAll('.sol-slot.tableau')].map(el=>el.getBoundingClientRect().toJSON());return {w:innerWidth,scroll:document.documentElement.scrollWidth,b:b.toJSON(),cols,cards:document.querySelectorAll('#cards>.sol-card').length};});
    assert.equal(metrics.cards,52);assert.equal(metrics.cols.length,7);assert(metrics.scroll<=metrics.w+1,`${name}: horizontaler Überlauf`);assert(metrics.cols.every(c=>c.x>=0&&c.right<=metrics.w),`${name}: Spalten abgeschnitten`);
    await page.screenshot({path:`test-artifacts/solitaire/${name}.png`,fullPage:true});
    const before=await snapshot(page);await page.locator('.sol-card[data-pile="stock"]').last().click({force:true});await page.waitForTimeout(220);
    assert.equal((await snapshot(page)).state.waste.length,1);
    await page.getByRole('button',{name:'Rückgängig',exact:true}).click();assert.deepEqual((await snapshot(page)).state,before.state);
    await page.keyboard.press('n');await page.keyboard.press('n');const saved=await snapshot(page);await page.reload();await page.waitForFunction(()=>window.SolitaireGame);assert.deepEqual((await snapshot(page)).state,saved.state);
    if(await page.locator('#pauseDialog').isVisible())await page.getByRole('button',{name:'Weiterspielen',exact:true}).click();
    await page.getByRole('button',{name:'Spiel pausieren'}).click();assert(await page.locator('#pauseDialog').isVisible());assert(await page.locator('#board').evaluate(el=>getComputedStyle(el).visibility==='hidden'));
    const time=(await snapshot(page)).save.elapsed;await page.waitForTimeout(650);assert.equal((await snapshot(page)).save.elapsed,time);await page.getByRole('button',{name:'Weiterspielen',exact:true}).click();
    await page.getByRole('button',{name:'Einstellungen',exact:true}).click();assert(await page.locator('#settingsDialog').isVisible());await page.getByRole('button',{name:'Schließen',exact:true}).click();
    console.log('✓ Layout, Nachziehen, Undo, Reload und Pause: '+name);await context.close();
  }
  // Deterministische Verteilung mit legalem Folgezug: echte Maus und echte Touch-Ereignisse.
  const E=(await import('../games/solitaire/engine.js')).default;
  let chosen;
  for(let seed=1;seed<1000&&!chosen;seed++){const state=E.create(seed),a=E.legalMoves(state).find(a=>a.from.pile==='tableau'&&a.to.pile==='tableau');if(a)chosen={seed,a};}
  for(const touch of [false,true]){
    const initial={fmt:1,id:crypto.randomUUID(),seed:chosen.seed,mode:1,events:[],elapsed:0,paused:false,official:false,synced:0};
    const {page,context}=await open(touch?devices['iPhone 13']:{viewport:{width:1280,height:900}},initial);
    const state=(await snapshot(page)).state, a=chosen.a, id=state.tableau[a.from.index][a.from.card].id;
    const rect=await page.locator(`.sol-card[data-id="${id}"]`).boundingBox(), dst=await page.locator(`.sol-slot.tableau[data-index="${a.to.index}"]`).boundingBox();
    const x=rect.x+rect.width*.5,y=rect.y+Math.min(10,rect.height*.15),tx=dst.x+dst.width*.5,ty=dst.y+10;
    if(touch){const cdp=await context.newCDPSession(page);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=12;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(tx-x)*i/12,y:y+(ty-y)*i/12}]});}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
    else {await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(tx,ty,{steps:12});await page.mouse.up();}
    await page.waitForTimeout(240);assert.deepEqual((await snapshot(page)).state,E.apply(state,a),touch?'Touch-Zug falsch':'Maus-Zug falsch');assert.equal(await page.evaluate(()=>scrollY),0);assert.equal(await page.locator('.sol-ghost').count(),0);
    console.log('✓ Echtes Drag-and-drop: '+(touch?'Touch':'Maus'));await context.close();
  }
  const {page,context}=await open({viewport:{width:390,height:844}});
  await page.evaluate(()=>{for(let i=0;i<80;i++)SolitaireGame.act({type:'draw'});});assert(await page.evaluate(()=>SolitaireEngine.valid(SolitaireGame.state)));assert.equal((await snapshot(page)).state.moves,80);
  await page.keyboard.press('h');assert(await page.locator('.is-hint').count()>0);await page.getByRole('button',{name:'Statistiken und Bestenliste'}).click();assert(await page.locator('#statsDialog').isVisible());
  await page.getByRole('button',{name:'Schließen',exact:true}).click();
  await page.getByRole('button',{name:'Einstellungen',exact:true}).click();await page.locator('#mode3').click();
  await page.locator('.c-confirm [data-cancel]').click();assert.equal((await snapshot(page)).state.mode,1);assert(await page.locator('#settingsDialog').isVisible());
  await page.waitForTimeout(200);await page.locator('#mode3').click();await page.locator('.c-confirm [data-ok]').click();await page.waitForFunction(()=>SolitaireGame.state.mode===3);
  await page.waitForTimeout(200);await page.keyboard.press('n');assert.equal((await snapshot(page)).state.waste.length,3);
  console.log('✓ Moduswechsel bestätigt/abgebrochen; Draw 3 zieht drei Karten');await context.close();
  let won;let winSeed=1;while(!won&&winSeed<100){won=solve(winSeed,1,12000);if(!won)winSeed++;}assert(won);
  let near=E.create(winSeed),prefix=[];for(const a of won.events){if(E.finishPlan(near))break;near=E.apply(near,a);prefix.push(a);}assert(E.finishPlan(near));
  const end=await open({...devices['iPhone 13']},{fmt:1,id:crypto.randomUUID(),seed:winSeed,mode:1,events:prefix,elapsed:100000,paused:false,official:false,synced:0});
  await end.page.getByRole('button',{name:'Automatisch beenden'}).click();await end.page.waitForSelector('#winDialog[open]');
  assert((await snapshot(end.page)).state.won);assert.equal((await snapshot(end.page)).state.foundations.flat().length,52);
  await end.page.screenshot({path:'test-artifacts/solitaire/win-phone.png',fullPage:true});await end.context.close();console.log('✓ Sicheres Auto-Finish mit Animation und vollständiger Gewinnübersicht');
  assert.deepEqual(errors,[]);console.log('✓ Schnelle Eingaben, Tipps, Statistik, keine JavaScript-Fehler');
} finally { await browser.close(); }
