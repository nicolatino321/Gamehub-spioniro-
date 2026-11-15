import assert from 'node:assert/strict';
import { readFileSync,readdirSync,mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { createAnalysisAccount } from './chess-analysis-test-helpers.mjs';
import { removeTestAccounts } from './live-test-accounts.mjs';
const base=(process.argv[2]||'http://127.0.0.1:3108').replace(/\/$/,'');
const hashes=()=>Object.fromEntries(readdirSync('games/chess',{withFileTypes:true}).filter(d=>d.isFile()).map(({name})=>[name,createHash('sha256').update(readFileSync('games/chess/'+name)).digest('hex')]));
const before=hashes(),browser=await chromium.launch(),errors=[],forbidden=[],serverCalls=[];
const KEY_LABELS=['Brillant','Großartig','Fehler','Patzer','Verpasste Chance'];
mkdirSync('test-artifacts/chess-lab',{recursive:true});
try{
  const account=await createAnalysisAccount(),normal=await createAnalysisAccount('normal');
  const sdk=await(await fetch('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2')).text();
  async function device(a,width=1280,height=900){
    const context=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce',viewport:{width,height}});
    await context.addInitScript(a=>{localStorage.setItem('spioniroAccountUsername',a.username);localStorage.setItem('spioniroAccountCode',a.code);localStorage.setItem('spioniroAccountSnapshot',JSON.stringify(a.snapshot));localStorage.setItem('chessBoard','wood');localStorage.setItem('chessTimeMin','3');localStorage.setItem('chessBotWins','{"milo":4}');},a);
    await context.route('**/*supabase-js@2*',r=>r.fulfill({contentType:'text/javascript',body:sdk}));
    await context.route(/https:\/\/fonts\./,r=>r.abort());
    const page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/functions\/v1\/chess-analysis/.test(r.url()))serverCalls.push(r.url());if(/\/rpc\/(chess_create_room|chess_join_room|chess_set_state|chess_bot_progress_sync)|\/rest\/v1\/chess_rooms/.test(r.url()))forbidden.push(r.url());});
    return{context,page};
  }
  const state=p=>p.evaluate(()=>ChessLabReview.state());
  const inViewport=(p,sel)=>p.locator(sel).evaluate(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.top>=0&&r.bottom<=innerHeight+1;});
  const a=await device(account),p=a.page;
  await p.goto(base+'/games/chess-lab/');await p.waitForFunction(()=>document.documentElement.classList.contains('lab-authorized'));
  assert.equal(await p.locator('#smCreate').count(),0,'Dev copy must not offer production rooms');

  // Laufende Bot-Partie: keine Analyse während des Spiels
  assert.equal(await p.locator('#smBot').isVisible(),true);await p.locator('#smBot').click();await p.locator('#botOverlay.show').waitFor();assert.ok(await p.locator('#botGrid [data-bot]').count()>=4);
  await p.locator('#botColor [data-color="w"]').click();await p.locator('#botStart').click();await p.locator('#game.on').waitFor();assert.equal(await p.locator('#board .sqr').count(),64);
  await p.locator('#board .sqr[data-r="6"][data-c="4"]').click();await p.locator('#board .sqr[data-r="4"][data-c="4"]').click();
  await p.waitForFunction(()=>ChessUI.snapshot().plies>=2&&!ChessUI.snapshot().thinking);
  assert.equal((await state(p)).job,null,'no analysis may start during a running game');
  assert.equal(await p.locator('#labAnalyse').count(),0,'no analysis button during a running game');
  assert.equal(await p.locator('#labEnd').isVisible(),false,'unfinished game must not gain an end view');
  await p.evaluate(()=>ChessUI.move([7,6],[5,5]));await p.waitForFunction(()=>ChessUI.snapshot().plies>=4&&!ChessUI.snapshot().thinking);
  assert.equal(await p.evaluate(()=>localStorage.getItem('chessBoard')),'wood');assert.equal(await p.evaluate(()=>localStorage.getItem('chessTimeMin')),'3');
  await p.evaluate(()=>ChessBotProgress.record(ChessBots.list[0].id));assert.equal(await p.evaluate(()=>localStorage.getItem('chessBotWins')),'{"milo":4}','practice win must not change real bot progress');

  // Match beenden → Kurzauswertung unter dem Brett → drei Aktionen
  await p.evaluate(()=>ChessUI.backToMenu());await p.locator('#smLocal').click();await p.locator('#startLocalBtn').click();
  for(const[from,to]of[['f2','f3'],['e7','e5'],['g2','g4'],['d8','h4']])await p.evaluate(([f,t])=>ChessUI.move(ChessEngine.fromSq(f),ChessEngine.fromSq(t)),[from,to]);
  await p.locator('#labEnd:not([hidden])').waitFor();
  assert.equal(await p.locator('#endOverlay.show').count(),0,'end view replaces the dialog');
  assert.equal(await p.locator('#leTitle').textContent(),'Schwarz gewinnt!');assert.equal(await p.locator('#leText').textContent(),'durch Schachmatt');
  assert.deepEqual(await p.locator('#labEnd .le-actions button').allTextContents(),['Analyse','Revanche','Zur Lobby']);
  assert.equal(await p.locator('#labEnd .le-player').count(),2);
  await p.locator('#labEnd .le-kinds').waitFor({timeout:90000});
  {const s=await state(p);assert.equal(s.mode,'end');assert.equal(s.job,null);assert.deepEqual(s.ending,{quick:true,standard:false},'only the quick summary runs after the game');}
  assert.equal(await p.locator('#labEnd .le-kind').count(),7);assert.equal(await p.locator('#labEnd .le-kind .lr-ic').count(),7,'quick analysis shows symbols');
  assert.match(await p.locator('#labEnd .le-acc').first().textContent(),/%/,'computed accuracy shown');
  assert.match(await p.locator('#labEnd .le-foot').textContent(),/Stockfish 19 Lite/,'quick analysis runs in the browser');
  for(const sel of['.lab-end','#leAnalyse','#leRematch','#leLobby','#leClose'])assert.ok(await inViewport(p,sel),sel+' visible in end popup');
  const originalBoard=await p.locator('#board').elementHandle(),originalGame=await p.evaluate(()=>JSON.stringify(ChessLabGame.source().game));
  assert.match(await p.evaluate(()=>ChessLabReview.exportPgn()),/1\. f3 e5 2\. g4 Qh4# 0-1/);
  await p.screenshot({path:'test-artifacts/chess-lab/end-desktop.png'});
  await p.setViewportSize({width:390,height:844});await p.waitForTimeout(250);
  for(const sel of['.lab-end','#leAnalyse','#leRematch','#leLobby'])assert.ok(await inViewport(p,sel),sel+' visible in end popup on phone');
  await p.screenshot({path:'test-artifacts/chess-lab/end-mobile.png'});await p.setViewportSize({width:1280,height:900});

  // Brett ansehen → Zurück ins Menü gut erreichbar; Auswertung wieder öffnen
  await p.keyboard.press('Escape');await p.locator('#labView:not([hidden])').waitFor();
  assert.equal(await p.locator('#labEnd').isVisible(),false);assert.equal(await p.locator('#labPanel').isVisible(),false,'board view has no analysis UI');
  assert.ok(await inViewport(p,'#lvMenu'),'back-to-menu button is reachable');assert.equal(await p.locator('#lvMenu').textContent(),'Zurück ins Menü');
  await p.locator('#movesBody [data-ply="2"]').click();assert.equal(await p.locator('#board .sqr.last').count(),2,'move history stays usable');
  await p.screenshot({path:'test-artifacts/chess-lab/board-view-desktop.png'});
  await p.locator('#lvResult').click();await p.locator('#labEnd:not([hidden])').waitFor();

  // Analyse erst auf Klick; Zugfolge sofort sichtbar, Ladezustand
  await p.locator('#leAnalyse').click();
  assert.equal(await p.locator('#lrMoves [data-ply]').count(),4,'full move list before results');
  assert.equal(await p.locator('#lrMoves .lr-ic').count(),0,'no classification before it is computed');
  assert.ok((await state(p)).job?.profile==='standard'||(await state(p)).cached.includes('standard'),'detailed analysis starts on click');
  await p.locator('#lrComment:not([hidden])').waitFor({timeout:120000});
  assert.equal(await originalBoard.evaluate(el=>el===document.querySelector('#board')),true,'review uses the same board');
  assert.equal(await p.locator('#lrMoves [data-ply]').count(),4);assert.equal(await p.locator('#lrMoves .lr-ic').count(),4,'each move shows its classification');assert.equal(await p.locator('#board .sqr').count(),64);
  await p.locator('#lrMoves [data-ply="3"]').click();assert.match(await p.locator('#lrMove').textContent(),/^2\. g4/);
  assert.equal(await p.locator('#labArrows').count(),1,'better move arrow appears without a click');
  await p.locator('#lrMoves [data-ply="4"]').click();assert.equal(await p.locator('#labArrows').count(),0,'no arrow when the best move was played');
  // „Nächster“ springt chronologisch durch die wichtigsten Momente
  await p.locator('#lrFirst').click();const seen=[];
  for(let i=0;i<3;i++){await p.locator('#lrMoment').click();seen.push([(await state(p)).ply,await p.locator('#lrLabel').textContent()]);}
  for(const[,label]of seen)assert.ok(KEY_LABELS.includes(label),'key moment: '+label);
  const plies=seen.map(([ply])=>ply);assert.ok(plies[0]>0,'first moment after the start');
  for(let i=1;i<plies.length;i++)assert.ok(plies[i]>plies[i-1]||plies[i]===Math.min(...plies),'moments are chronological (wrapping to the first): '+plies);
  assert.equal(await p.locator('#lrBest').count(),0,'no separate continuation button');
  await p.locator('#lrLast').click();assert.match(await p.locator('#lrExplanation').textContent(),/schachmatt/);await p.locator('#lrFlip').click();await p.locator('#lrFlip').click();
  await p.evaluate(()=>ChessUI.move([7,1],[5,2]));assert.equal(await p.evaluate(()=>JSON.stringify(ChessLabGame.source().game)),originalGame,'review is read-only');
  {const m=await p.locator('#lrMeter').boundingBox(),l=await p.locator('#lrMeterLabel').boundingBox();
   assert.ok(l&&l.width>0&&l.x>=m.x-1&&l.x+l.width<=m.x+m.width+1&&l.height<20,'evaluation number is horizontal and inside the bar');
   const css=await p.locator('#lrMeterLabel').evaluate(el=>{const s=getComputedStyle(el);return{size:parseFloat(s.fontSize),mode:s.writingMode};});assert.ok(css.size>=11&&css.mode==='horizontal-tb','readable evaluation number');}

  // Darstellung: iPad ohne Seiten-Scrollen, Handy mit großem Brett
  for(const[width,height,name]of[[1280,800,'desktop'],[1180,820,'ipad-landscape'],[1024,768,'ipad-landscape-small'],[820,1180,'ipad-portrait'],[768,1024,'ipad-portrait-small']]){
    await p.setViewportSize({width,height});await p.waitForTimeout(300);
    const m=await p.evaluate(()=>({sh:document.documentElement.scrollHeight,sw:document.documentElement.scrollWidth}));
    assert.ok(m.sh<=height+1,`page must not scroll at ${name} (${m.sh}>${height})`);assert.ok(m.sw<=width+1,'overflow at '+name);
    for(const sel of['#board','#lrMoves','#lrMoment','#lrFirst','#lrBack'])assert.ok(await inViewport(p,sel),sel+' visible at '+name);
    const b=await p.locator('#board').boundingBox();assert.ok(Math.abs(b.width-b.height)<2&&b.width>=360,'board size at '+name);
    if(['desktop','ipad-portrait'].includes(name))await p.screenshot({path:`test-artifacts/chess-lab/review-${name}.png`});
  }
  const navBox=await p.locator('#lrFirst').boundingBox(),momentBox=await p.locator('#lrMoment').boundingBox();assert.ok(navBox.x<momentBox.x,'arrows left, Nächster right');
  for(const width of[320,390]){await p.setViewportSize({width,height:844});await p.waitForTimeout(300);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);
    const b=await p.locator('#board').boundingBox();assert.ok(b.width>=width-60,'phone board is large at '+width);
    for(const sel of['#lrFirst','#lrMoment'])assert.ok((await p.locator(sel).boundingBox()).height>=44,'touch target '+sel);}
  const mobileShot=await p.screenshot({path:'test-artifacts/chess-lab/review-mobile.png',fullPage:true});assert.equal(mobileShot.readUInt32BE(16),390,'mobile full-page screenshot width');
  await p.setViewportSize({width:1280,height:900});await p.waitForTimeout(200);

  // Zurück → Abschlussansicht nutzt jetzt die ausführliche Analyse; erneutes Öffnen ohne neuen Auftrag
  await p.locator('#lrBack').click();await p.locator('#labEnd:not([hidden])').waitFor();assert.equal(await p.evaluate(()=>ChessUI.snapshot().status),'checkmate');assert.equal(await p.locator('#board .sqr').count(),64);
  assert.match(await p.locator('#labEnd .le-foot').textContent(),/ausführlichen/);
  await p.locator('#leAnalyse').click();assert.equal(await p.locator('#lrComment').isVisible(),true,'cached report is reused');assert.equal((await state(p)).job,null,'no second job on reopen');
  await p.locator('#lrBack').click();await p.locator('#leRematch').click();
  assert.equal(await p.evaluate(()=>ChessUI.snapshot().plies),0,'rematch starts a new game');assert.equal((await state(p)).mode,'idle');assert.equal(await p.locator('#labEnd').isVisible(),false);
  await p.evaluate(()=>ChessUI.backToMenu());await p.locator('#menu.on').waitFor();

  // Menü ohne PGN-Import/Demo/Letzte Analyse, Analyse im Browser, Kontowechsel, Sperre
  assert.equal(await p.locator('#smImport,#smDemo,#labImport').count(),0,'PGN import and demo are removed');
  assert.equal(await p.evaluate(()=>typeof ChessLabReview.demo+typeof ChessLabReview.openImport),'undefinedundefined');
  assert.equal(await p.locator('#smLastAnalysis').count(),0,'last analysis is removed');assert.equal(await p.evaluate(()=>typeof ChessLabReview.last),'undefined');
  assert.deepEqual(serverCalls,[],'analysis runs in the browser without the server');
  // Messung: längere Partie (zufällige legale Züge) im Browser analysieren
  const bench=await p.evaluate(async()=>{const E=ChessEngine,g=E.createGame(),moves=[];let seed=7;const rnd=n=>(seed=(seed*16807)%2147483647)%n;
    while(moves.length<80&&!['checkmate','stalemate','draw'].includes(g.status)){const list=E.allLegalMoves(g,g.turn),mv=list[rnd(list.length)];E.applyMove(g,mv);moves.push({from:mv.from,to:mv.to,promotion:mv.flags.promotion||null});}
    const src={initialFen:E.START_FEN,names:{w:'A',b:'B'},moves,result:'*'},out={plies:moves.length};
    for(const profile of['quick','standard']){const t=performance.now(),r=await ChessLabLocal.review(src,profile,{});out[profile]=Math.round((performance.now()-t)/100)/10;out[profile+'Rows']=r.rows.length;out[profile+'Kinds']=[...new Set(r.rows.map(x=>x.kind))].join(',');}
    return out;});
  assert.equal(bench.quickRows,bench.plies);assert.equal(bench.standardRows,bench.plies);
  console.log('Browser-Analyse '+bench.plies+' Halbzüge: schnell '+bench.quick+' s, ausführlich '+bench.standard+' s ('+bench.standardKinds+')');
  await p.evaluate(()=>SpioniroAccount.logout());await p.waitForFunction(()=>!document.documentElement.classList.contains('lab-authorized'));assert.equal(await p.evaluate(()=>ChessLabGame.source()),null);assert.deepEqual((await state(p)).cached,[],'reports are dropped on logout');
  const denied=await device(normal,390);await denied.page.goto(base+'/games/chess-lab/');await denied.page.waitForFunction(()=>SpioniroAccount.isLoggedIn());assert.equal(await denied.page.locator('.wrap').isVisible(),false);assert.equal(await denied.page.locator('#labGate').isVisible(),true);
  assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[]);assert.deepEqual(hashes(),before,'original chess source remains unchanged');
  for(const file of['engine.js','pieces.js','bots.js','bot-engine.js','bot-worker.js'])assert.equal(readFileSync('games/chess/'+file,'utf8'),readFileSync('games/chess-lab/'+file,'utf8'),'copied core '+file);
  await a.context.close();await denied.context.close();
  console.log('Chess Lab: end view with quick summary, board view, on-demand analysis with cached reuse, key-moment navigation, iPad/phone layouts, browser engine, no PGN/demo/last analysis, private gate and production isolation passed.');
}finally{await browser.close();await removeTestAccounts();}
