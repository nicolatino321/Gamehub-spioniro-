import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base=(process.argv[2]||process.env.SPIONIRO_TEST_URL||'http://127.0.0.1:3001').replace(/\/$/,'');
const browser=await chromium.launch({headless:true});
const widths=[320,375,414,768];
const fakeWordList=Array.from({length:700},(_,n)=>{let x=n,s='';for(let i=0;i<5;i++){s=String.fromCharCode(65+x%26)+s;x=Math.floor(x/26)}return s});
const fixtureAnswer=day=>fakeWordList[Math.floor(Date.parse(day+'T00:00:00Z')/86400000)%fakeWordList.length];
const displayNames=new Intl.DisplayNames(['de'],{type:'region',fallback:'code'});
const countryCodes=Array.from({length:676},(_,index)=>String.fromCharCode(65+Math.floor(index/26),65+index%26)).filter(code=>displayNames.of(code)!==code).slice(0,120);
const indicatorRows=code=>countryCodes.map(id=>({country:{id},countryiso3code:'T'+id,date:'2023',value:1000000}));
async function mockExternal(page){
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.route('https://cdn.jsdelivr.net/**',route=>route.fulfill({contentType:'text/javascript',body:'window.supabase={createClient:()=>({})};'}));
  await page.route('**/games/wordle/data/words.de.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({schema:1,language:'de',allowed:fakeWordList,answers:fakeWordList})}));
  await page.route('**/api/estimation-data',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({rows:{'SP.POP.TOTL':indicatorRows('SP.POP.TOTL'),'AG.SRF.TOTL.K2':indicatorRows('AG.SRF.TOTL.K2')}})}));
  await page.route('https://api.worldbank.org/**',route=>{const code=route.request().url().includes('SP.POP.TOTL')?'SP.POP.TOTL':'AG.SRF.TOTL.K2';return route.fulfill({contentType:'application/json',body:JSON.stringify([{page:1,pages:1},indicatorRows(code)])})});
}
// Online nur mit Account (online-gate.js): Login-Attrappe wie in test-online-gate.mjs
async function fakeLogin(page){
  await page.evaluate(()=>{const real=window.SpioniroAccount||{};const snap={user_id:'u1',username:'nico',display_name:'Nico'};
    window.SpioniroAccount=Object.assign({},real,{isLoggedIn:()=>true,getSnapshot:()=>snap,getUsername:()=>'nico',getCode:()=>'AB12',getDisplayName:()=>'Nico',getUserId:()=>'u1',onChange:()=>()=>{}});
    window.SpioniroOnlineGate&&window.SpioniroOnlineGate.refresh()});
}
async function mockRoomNet(page,game){
  await page.evaluate(game=>{
    const room={version:1,state:game==='connect4'?{phase:'lobby',board:Array(42).fill(0),turn:1,round:1}:{phase:'lobby',round:0,total:5,scores:{}}};
    const ownId=game==='estimation'?(window.SpioniroPlayerIdentity?.getId?.()||localStorage.getItem('sp-est-id')||'host'):'host';
    const people=[{player_id:ownId,player_name:'Nico',is_host:true},{player_id:'guest',player_name:'Alex',is_host:false}];
    let callback=()=>{};
    window.SpioniroRoomNet.create=async()=>({room_id:'test-room',room_code:'G5BB2C',version:room.version});
    window.SpioniroRoomNet.subscribe=(_id,onChange)=>{callback=onChange;queueMicrotask(()=>callback(room,people));return()=>{callback=()=>{}}};
    window.SpioniroRoomNet.update=async(_id,_pid,_version,state)=>{room.version++;room.state=state;queueMicrotask(()=>callback(room,people));return room.version};
    window.SpioniroRoomNet.leave=async()=>{};
    if(game==='estimation'){
      window.__testEstGuestGuess=guess=>{room.version++;room.state.guesses={...(room.state.guesses||{}),guest:guess};callback(room,people)};
      window.__testEstGuestReady=()=>{room.version++;room.state.ready={...(room.state.ready||{}),guest:true};callback(room,people)};
      window.__testEstExpire=()=>{room.version++;room.state.deadline=Date.now()-100;callback(room,people)};
      window.__testEstLastRound=()=>{room.version++;room.state.round=8;callback(room,people)};
    }
    if(game==='connect4')window.__testConnectGuestMove=col=>{const state=structuredClone(room.state);for(let row=5;row>=0;row--)if(!state.board[row*7+col]){state.board[row*7+col]=2;break}state.turn=1;room.version++;room.state=state;callback(room,people)};
  },game);
}
try{
  for(const width of widths){
    const context=await browser.newContext({viewport:{width:width,height:900},serviceWorkers:'block'}),page=await context.newPage();
    await mockExternal(page);
    for(const path of ['/games/connect-four/','/games/estimation/','/games/wordle/']){
      await page.goto(base+path,{waitUntil:'domcontentloaded'});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
      assert.ok(overflow<=1,path+' hat bei '+width+'px horizontalen Overflow ('+overflow+'px)');
      if(path==='/games/connect-four/'||path==='/games/estimation/'){
        if(path==='/games/connect-four/'){
          await page.locator('#smLocal').click();   // Startmenü im UNO-Stil – startet sofort
          const playOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
          assert.ok(playOverflow<=1,path+' Spielfeld hat bei '+width+'px Overflow ('+playOverflow+'px)');
          await page.locator('#backLink').click();
        }
        await mockRoomNet(page,path.includes('connect-four')?'connect4':'estimation');
        if(path.includes('connect-four')){
          // „Zurück“ aus dem Spiel führt direkt auf den Startbildschirm (keine Namensabfrage dazwischen)
          await page.locator('.sm-card').waitFor({state:'visible'});
          await fakeLogin(page);
          await page.locator('#smCreate').click();
        }else{
          await fakeLogin(page);
          await page.locator('#smCreate').click();
        }
        await page.locator(path.includes('connect-four')?'#lobby':'#onlineLobby').waitFor({state:'visible'});
        const lobbyOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
        assert.ok(lobbyOverflow<=1,path+' Lobby hat bei '+width+'px Overflow ('+lobbyOverflow+'px)');
      }
    }
    await page.goto(base+'/games/party/',{waitUntil:'domcontentloaded'});await page.waitForURL('**/games/spioniro/');
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(overflow<=1,'/games/spioniro/ hat bei '+width+'px horizontalen Overflow ('+overflow+'px)');
    assert.equal(await page.getByText('Fake Frage',{exact:true}).count(),0);
    await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
    // Schätzfragen v2: nur noch Daily und Gegeneinander (Fragen aus dem Backend, siehe test-estimation-ui.mjs)
    // Startmenü im Memory-Muster: Daily + Gegeneinander (Lobby) + Code-Eingabe
    assert.equal(await page.locator('#smLocal').isVisible(),true);assert.equal(await page.locator('#smCreate').isVisible(),true);assert.equal(await page.locator('#smCode').isVisible(),true);
    assert.equal(await page.locator('#dailyBtn, #onlineBtn, #offlineBtn').count(),0);
    const homeOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(homeOverflow<=1,'Schätzfragen-Start hat bei '+width+'px horizontalen Overflow ('+homeOverflow+'px)');
    await context.close();
  }

  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();
  await mockExternal(page);
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  // Neuer Cartoon-Hub: Kacheln kommen aus dem GAMES-Konfigurations-Array.
  assert.equal(await page.locator('a.tile[href="/games/party/"]').count(),0);
  assert.equal(await page.locator('a.tile[href="/games/spioniro/"]').count(),1);
  assert.equal(await page.locator('a.tile[href="/games/wordle/"]').count(),1);
  // Schätzfragen: Daily-Banner rechts neben „Wort des Tages“ (links), beide zeigen, ob heute schon gespielt wurde
  // Oben: „Daily Schätzfragen“ führt direkt ins Daily; als Partyspiel steht Schätzfragen weiter mit Menü (Daily + Gegeneinander) in der Liste
  assert.equal(await page.locator('a#estBanner[href="/games/estimation/?daily=1"]').count(),1);
  assert.match(await page.locator('#estBanner .daily-title').textContent(),/Daily Schätzfragen/);
  assert.equal(await page.locator('#cat-party + .cat-grid a.tile[data-game="estimation"][href="/games/estimation/"]').count(),1);
  assert.equal(await page.locator('.tile.is-off[data-game="estimation"]').count(),0);
  for(const [w,h] of [[390,844],[1280,800]]){
    await page.setViewportSize({width:w,height:h});
    const b=await page.evaluate(()=>{const a=document.getElementById('dailyBanner').getBoundingClientRect(),e=document.getElementById('estBanner').getBoundingClientRect();return{aL:a.left,aT:a.top,eL:e.left,eT:e.top}});
    assert.ok(b.eL>b.aL+50,'Schätzfragen-Banner steht nicht rechts neben Wordle bei '+w+'px');assert.ok(Math.abs(b.eT-b.aT)<4,'Banner stehen nicht auf einer Höhe bei '+w+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Hub hat Überlauf bei '+w+'px');
  }
  await page.setViewportSize({width:390,height:844});
  assert.match(await page.locator('#dailyState').textContent(),/Noch offen/);
  // Old English preferences/results are ignored; only the German daily counts.
  const berlin=await page.evaluate(()=>WordleDaily.day());
  await page.evaluate(d=>{localStorage.setItem('sp-wordle-lang','en');localStorage.setItem('sp-wordle-daily:en:'+d,JSON.stringify({sourceVersion:2,answer:'NURSE',guesses:['NURSE'],ended:true,solved:true}));location.reload()},berlin);
  await page.waitForLoadState('domcontentloaded');
  assert.match(await page.locator('#dailyState').textContent(),/Noch offen/);
  await page.evaluate(d=>{WordleDaily.write('de',d,{sourceVersion:2,answer:'APFEL',guesses:['BLUME','APFEL'],ended:true,solved:true});dispatchEvent(new Event('pageshow'))},berlin);
  assert.match(await page.locator('#dailyState').textContent(),/geschafft/);
  await page.evaluate(d=>{localStorage.removeItem('sp-wordle-daily:de:'+d);localStorage.removeItem('sp-wordle-daily:en:'+d)},berlin);
  await page.reload();await page.waitForLoadState('domcontentloaded');
  const today=await page.evaluate(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date()));
  await page.evaluate(d=>{localStorage.setItem('sp-est-daily',JSON.stringify({day:d,answered:1,total:3,points:80}));dispatchEvent(new Event('pageshow'))},today);
  assert.match(await page.locator('#estState').textContent(),/1 von 3 beantwortet/);
  await page.evaluate(d=>{localStorage.setItem('sp-est-daily',JSON.stringify({day:d,answered:3,total:3,points:240}));dispatchEvent(new Event('pageshow'))},today);
  assert.match(await page.locator('#estState').textContent(),/Heute geschafft/);assert.match(await page.locator('#estCount').textContent(),/240\/300 Punkte/);
  await page.evaluate(()=>{localStorage.setItem('sp-est-daily',JSON.stringify({day:'2000-01-01',answered:3,total:3,points:240}));dispatchEvent(new Event('pageshow'))});
  assert.match(await page.locator('#estState').textContent(),/Noch offen/,'Stand von gestern darf heute nicht als erledigt gelten');
  await page.evaluate(()=>localStorage.removeItem('sp-est-daily'));
  // Unveröffentlichte Spiele sind komplett entfernt (Kacheln, Texte, Szenen)
  assert.equal(await page.locator('[data-game="wwe"], [data-game="nie"], [data-game="wop"]').count(),0);
  for(const name of ['Wer würde eher','Ich hab noch nie','Wahrheit oder Pflicht'])assert.equal(await page.getByText(name).count(),0,name+' steht noch im Hub');
  assert.equal(await page.locator('#dailyBanner[href="/games/wordle/"]').count(),1);
  await page.goto(base+'/games/devarena/',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('a.card[href="/games/connect-four/"]').count(),0);   // veröffentlicht → nur noch im Hub
  assert.equal(await page.locator('a.card[href="/games/estimation/"]').count(),0);   // veröffentlicht → nur noch im Hub
  for(const name of ['Wer würde eher','Ich hab noch nie','Wahrheit oder Pflicht'])assert.equal(await page.getByText(name).count(),0,name+' steht noch in der DevArena');
  // Veröffentlichte Spiele stehen im Hub, nicht mehr in der DevArena.
  for(const href of ['/games/wordle/','/games/spioniro/','/games/chess/'])assert.equal(await page.locator('a.card[href="'+href+'"]').count(),0);

  await page.goto(base+'/games/connect-four/',{waitUntil:'domcontentloaded'});
  await page.locator('#smLocal svg.ic-users').waitFor({timeout:5000}); // SVG-Icon statt Emoji
  await page.locator('#smCreate svg.ic-globe').waitFor({timeout:5000});
  assert.equal(await page.locator('#onlineBox').isVisible(),false); // alte Online-Box bleibt versteckt
  await page.locator('#smLocal').click();
  assert.equal(await page.locator('#localBox').isVisible(),false); // lokal ohne Namensabfrage
  assert.equal(await page.locator('#game').isVisible(),true);
  const slots=page.locator('.slot');assert.equal(await slots.count(),42);
  // Fallanimation: während ein Stein fällt, sind Züge gesperrt → erst nach der Landung weiterklicken
  const settle=()=>page.waitForFunction(()=>!document.querySelector('.slot.drop'),null,{timeout:5000});
  await page.locator('.slot[data-col="3"]').last().click();
  await page.locator('.slot[data-col="4"]').last().click(); // sofortiger Zweitklick während des Falls
  assert.equal(await page.locator('.slot.red,.slot.yellow').count(),1,'Klick während der Fallanimation darf keinen Zug auslösen');
  await settle();
  await page.locator('#startLocalBtn').evaluate(b=>b.click());
  for(const col of [0,1,0,1,0,1,0]){await settle();await page.locator('.slot[data-col="'+col+'"]').last().click();}
  assert.match(await page.locator('#turn').innerText(),/Rot gewinnt/);
  await page.locator('#endOverlay').waitFor({state:'visible'});
  assert.equal(await page.locator('#resetBtn').count(),0);
  assert.equal(await page.locator('#modeLabel').count(),0);
  assert.match(await page.locator('#endText').innerText(),/Rot gewinnt/);
  await page.locator('#endReview').click();
  assert.equal(await page.locator('#endOverlay').isVisible(),false);
  await page.locator('#backLink').click();
  await page.locator('#menu').waitFor({state:'visible'});
  await mockRoomNet(page,'connect4');
  await fakeLogin(page);
  await page.locator('.sm-card').waitFor({state:'visible'});   // direkt zurück auf den Startbildschirm
  await page.locator('#smCreate').click();
  await page.locator('#lobby').waitFor({state:'visible'});
  assert.equal(await page.locator('#lobbyCode').innerText(),'G5BB2C');
  assert.match(await page.locator('#lobbyPlayers').innerText(),/Nico/);
  await page.locator('#lobbyStart').click();
  await page.locator('#game').waitFor({state:'visible'});
  assert.equal(await page.locator('#turn').innerText(),'Nico ist dran');
  assert.equal(await page.locator('#players, .connect-seat').count(),0);
  for(let move=0;move<4;move++){
    await page.waitForFunction(()=>!document.querySelector('.slot.drop'),null,{timeout:5000});
    await page.locator('.slot').nth(35).click();
    if(move<3)await page.evaluate(()=>window.__testConnectGuestMove(1));
  }
  await page.locator('#endOverlay').waitFor({state:'visible'});
  assert.match(await page.locator('#endText').innerText(),/Nico gewinnt/);
  await page.locator('#endRematch').click();
  await page.waitForFunction(()=>document.querySelectorAll('#board .slot.red').length===0);
  assert.equal(await page.locator('#endOverlay').isVisible(),false);

  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  await mockRoomNet(page,'estimation');
  await fakeLogin(page);
  await page.locator('#smCreate').click();
  await page.locator('#onlineLobby').waitFor({state:'visible'});
  assert.equal(await page.locator('#lobbyCode').innerText(),'G5BB2C');
  assert.match(await page.locator('#lobbyPlayers').innerText(),/Nico/);
  await page.evaluate(()=>{
    window.SpioniroAccount={isLoggedIn:()=>true};
    window.__sentEstimationInvites=[];
    window.SpioniroSocial={
      FriendService:{getFriends:async()=>[
        {user_id:'offline',display_name:'Offline Alex',relationship:'accepted',presence:{status:'OFFLINE'}},
        {user_id:'online',display_name:'Online Sam',avatar:'🐱',relationship:'accepted',presence:{status:'ONLINE'}},
        {user_id:'pending',display_name:'Pending Bea',relationship:'pending',presence:{status:'ONLINE'}}
      ]},
      InviteService:{sendInvite:async(id,context)=>window.__sentEstimationInvites.push({id,context})},
      setGameContext:async()=>{},clearGameContext:async()=>{}
    };
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.__copiedEstimationLink=value}}});
    window.QRCode=class{static CorrectLevel={M:0};constructor(element,config){element.dataset.qrText=config.text;const canvas=document.createElement('canvas');element.append(canvas)}};
  });
  await page.locator('#inviteBtn').click();
  assert.equal(await page.locator('#inviteOnline .invite-person').count(),1);
  assert.equal(await page.locator('#inviteOffline .invite-person').count(),1);
  assert.match(await page.locator('#inviteOnline').innerText(),/Online Sam/);
  assert.equal(await page.locator('#inviteOnline .invite-avatar').innerText(),'🐱');
  assert.equal(await page.locator('#inviteModal').getByText('Pending Bea').count(),0);
  await page.locator('#inviteOnline [data-invite-user="online"]').click();
  assert.equal((await page.evaluate(()=>window.__sentEstimationInvites))[0].context.gameId,'estimation');
  await page.locator('#inviteShareToggle').click();
  assert.equal(await page.locator('#inviteQr canvas').count(),1);
  assert.match(await page.locator('#inviteQr').getAttribute('data-qr-text'),/^https:\/\/spioniro\.de\/games\/estimation\/\?join=G5BB2C$/);
  assert.equal(await page.locator('#inviteNativeShare').isVisible(),true);
  await page.locator('#inviteCopyButton').click();
  assert.equal(await page.evaluate(()=>window.__copiedEstimationLink),'https://spioniro.de/games/estimation/?join=G5BB2C');
  await page.locator('#inviteClose').click();
  const deepJoinRoute=route=>route.fulfill({contentType:'text/javascript',body:`window.SpioniroRoomNet={join:async ({code})=>{window.__deepJoinCode=code;return {room_id:'deep-room',room_code:code,version:1}},subscribe:(_id,callback)=>{queueMicrotask(()=>callback({version:1,state:{phase:'lobby',round:0,total:8,scores:{}}},[{player_id:'guest',player_name:'Gast',is_host:false}]));return()=>{}},leave:async()=>{}};`});
  await page.route('**/games/shared/room-net.js*',deepJoinRoute);
  // Einladungslink: Online-Gate wartet auf den Login → Account vor dem Laden simulieren
  await page.addInitScript(()=>{if(!location.pathname.startsWith('/games/estimation'))return;let acct;Object.defineProperty(window,'SpioniroAccount',{configurable:true,get:()=>acct,set:v=>{acct=Object.assign({},v,{isLoggedIn:()=>true,getUsername:()=>'nico',getCode:()=>'AB12',getDisplayName:()=>'Nico',getSnapshot:()=>({user_id:'u1',username:'nico'}),onChange:()=>()=>{}})}})});
  await page.goto(base+'/games/estimation/?join=G5BB2C',{waitUntil:'domcontentloaded'});
  await page.locator('#onlineLobby').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>window.__deepJoinCode),'G5BB2C');
  await page.unroute('**/games/shared/room-net.js*',deepJoinRoute);

  await page.evaluate(()=>localStorage.setItem('sp-wordle-daily:de:'+new Date().toISOString().slice(0,10),JSON.stringify({answer:'NURSE',guesses:['NURSE'],ended:true,solved:true})));
  await page.goto(base+'/games/wordle/',{waitUntil:'domcontentloaded'});
  await page.locator('.tile').first().waitFor({state:'visible'});assert.equal(await page.locator('.tile').count(),30);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='');
  assert.equal(await page.locator('#friendsPanel').isVisible(),false);
  assert.equal(await page.locator('#modeBadge, #puzzleLabel').count(),0);
  assert.equal(await page.locator('#friendsPanel').isVisible(),false);
  assert.equal(await page.getByText('Wordle',{exact:true}).count(),1);
  // Einheitlicher Seitenrahmen (page-chrome.js): runder Zurück-Knopf oben links, Beschriftung per aria-label.
  const back=page.locator('#spChromeL .sp-chrome-back');
  assert.equal(await back.getAttribute('href'),'/');
  assert.ok((await back.getAttribute('aria-label')).length>0);
  const bb=await back.boundingBox();assert.ok(bb.x<=20&&bb.y<=20&&bb.height<=48);
  assert.equal(await page.locator('script[src^="/no-zoom.js"]').count(),1);
  assert.equal(await page.locator('#backToDailyBtn').count(),0);
  await page.getByRole('button',{name:'Wordle-Einstellungen'}).click();
  assert.equal(await page.locator('#language').count(),0);
  assert.equal(await page.getByRole('button',{name:'Zufallswort'}).isVisible(),true);
  assert.equal(await page.locator('#settingsPanel').isVisible(),true);
  await page.locator('#closeSettings').click();
  for(const letter of 'NURSE')await page.locator('#keyboard button[aria-label="'+letter+'"]').click();
  await page.locator('#keyboard button[aria-label="ENTER"]').click();
  assert.match(await page.locator('#status').innerText(),/nicht in der deutschen Wortliste/);
  for(let index=0;index<5;index++)await page.locator('#keyboard button[aria-label="BACK"]').click();
  const dailyAnswer=fixtureAnswer(await page.evaluate(()=>WordleDaily.day()));
  for(const letter of dailyAnswer)await page.locator('#keyboard button[aria-label="'+letter+'"]').click();
  await page.locator('#keyboard button[aria-label="ENTER"]').click();
  // Das Aufdecken ist animiert (Flip je Buchstabe) – auf das Ergebnis warten.
  await page.locator('#status').filter({hasText:/Geschafft/}).waitFor({state:'visible'});
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  assert.equal(await page.locator('#freeplayBtn').isVisible(),true);
  const blockWordSource=route=>route.abort();
  await page.route('**/games/wordle/data/words.de.json',blockWordSource);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  await page.unroute('**/games/wordle/data/words.de.json',blockWordSource);
  await page.locator('#freeplayBtn').click();
  assert.equal(await page.locator('#modeBadge').count(),0);
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),false);
  await page.locator('#settingsBtn').click();
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),true);
  await page.locator('#dailyModeBtn').click();
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  await page.locator('#closeResults').click();
  assert.equal(await page.locator('#showResultsBtn').isVisible(),true);
  await page.evaluate(()=>{window.SpioniroAccount={getUsername:()=> 'Nico',getCode:()=> 'test-code'};window.SpioniroRoomNet.rpc=async (name,args)=>name==='wordle_daily_friends'&&args?.p_language==='de'?[{display_name:'Nico',attempts:5,solved:true,is_me:true},{display_name:'Alex',attempts:3,solved:true,is_me:false}]:[]});
  await page.locator('#showResultsBtn').click();
  await page.locator('#friendsList').getByText('Alex').waitFor({state:'visible'});
  assert.match(await page.locator('#friendsList').innerText(),/3\/6/);
  // Bestenlisten-Zeilen im selben Design wie die anderen Spiele: Rang/Medaille, Profilbild + Name, Ergebnis rechts
  assert.match(await page.locator('#friendsList .w-lb-row').first().innerText(),/Alex/);
  assert.equal(await page.locator('#friendsList .w-lb-row').first().evaluate(el=>el.classList.contains('top1')),true,'Platz 1 hervorgehoben');
  assert.equal(await page.locator('#friendsList .w-lb-row.top1 .w-rank.medal').count(),1,'Medaille für Platz 1');
  assert.equal(await page.locator('#friendsList .w-lb-row.me .w-you').count(),1,'Eigene Zeile mit „Du“');
  assert.equal(await page.locator('#friendsList .w-lb-row .spi-avatar').count(),2,'Profilbild je Zeile');
  await page.locator('#closeResults').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#practiceModeBtn').click();
  assert.equal(await page.locator('#modeBadge').count(),0);
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),false);
  await page.locator('#settingsBtn').click();
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),true);
  await page.locator('#dailyModeBtn').click();
  assert.equal(await page.locator('#modeBadge').count(),0);
  await page.evaluate(()=>{
    localStorage.removeItem(WordleDaily.key('de'));
    window.SpioniroRoomNet.rpc=async name=>name==='wordle_daily_friends'?[{display_name:'Nico',attempts:3,solved:true,is_me:true}]:null;
  });
  await page.locator('#closeResults').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#practiceModeBtn').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#dailyModeBtn').click();
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  assert.match(await page.locator('#dailyResultSummary').innerText(),/Heute geschafft in 3/);
  assert.match(await page.locator('#status').innerText(),/bereits gespielt/);

  await page.goto(base+'/games/party/',{waitUntil:'domcontentloaded'});await page.waitForURL('**/games/spioniro/');
  assert.equal(await page.getByText('Fake Frage',{exact:true}).count(),0);assert.equal(await page.locator('#screen-setup').count(),1);
  await context.close();

  const lossContext=await browser.newContext({viewport:{width:375,height:812},serviceWorkers:'block'}),lossPage=await lossContext.newPage();
  await mockExternal(lossPage);
  await lossPage.goto(base+'/games/wordle/',{waitUntil:'domcontentloaded'});
  await lossPage.waitForFunction(()=>document.querySelector('#status').textContent==='');
  const lossAnswer=fixtureAnswer(await lossPage.evaluate(()=>WordleDaily.day()));
  for(const guess of fakeWordList.filter(word=>word!==lossAnswer).slice(0,6)){
    for(const letter of guess)await lossPage.locator('#keyboard button[aria-label="'+letter+'"]').click();
    await lossPage.locator('#keyboard button[aria-label="ENTER"]').click();
  }
  await lossPage.locator('#dailyResultSummary').filter({hasText:/Nicht gelöst/}).waitFor({state:'visible',timeout:20000});
  await lossPage.reload({waitUntil:'domcontentloaded'});
  await lossPage.locator('#friendsPanel').waitFor({state:'visible'});
  assert.equal(await lossPage.locator('#grid .tile').count(),30);
  await lossContext.close();
  console.log('Neue Spiele: responsive Layouts und Kernabläufe OK');
}finally{await browser.close()}
