import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base=(process.argv[2]||process.env.SPIONIRO_TEST_URL||'http://127.0.0.1:3001').replace(/\/$/,'');
const browser=await chromium.launch({headless:true});
const widths=[320,375,414,768];
const fakeWordList=Array.from({length:700},(_,n)=>{let x=n,s='';for(let i=0;i<5;i++){s=String.fromCharCode(65+x%26)+s;x=Math.floor(x/26)}return s});
const fakeWords=fakeWordList.join('\n');
const fakeGermanSql=fakeWordList.map(word=>'insert into words values (default, "'+word+'", "NURSE ist nur Beschreibung");').join('\n');
const fakeGermanSolutions='const WORDLIST = [\n'+fakeWordList.map(word=>'  "'+word+'",').join('\n')+'\n];';
function hash(value){let h=2166136261;for(const c of value)h=Math.imul(h^c.charCodeAt(0),16777619);return h}
const displayNames=new Intl.DisplayNames(['de'],{type:'region',fallback:'code'});
const countryCodes=Array.from({length:676},(_,index)=>String.fromCharCode(65+Math.floor(index/26),65+index%26)).filter(code=>displayNames.of(code)!==code).slice(0,120);
const indicatorRows=code=>countryCodes.map(id=>({country:{id},countryiso3code:'T'+id,date:'2023',value:1000000}));
async function mockExternal(page){
  await page.route('https://fonts.googleapis.com/**',route=>route.abort());
  await page.route('https://fonts.gstatic.com/**',route=>route.abort());
  await page.route('https://cdn.jsdelivr.net/**',route=>route.fulfill({contentType:'text/javascript',body:'window.supabase={createClient:()=>({})};'}));
  await page.route('https://raw.githubusercontent.com/**',route=>route.fulfill({contentType:'text/plain',body:route.request().url().includes('mysql_words.txt')?fakeGermanSql:route.request().url().includes('Wordlist.ts')?fakeGermanSolutions:fakeWords}));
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
          await page.locator('#smLocal').click();   // Startmenü im UNO-Stil
          await page.locator('#startLocalBtn').click();
          const playOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
          assert.ok(playOverflow<=1,path+' Spielfeld hat bei '+width+'px Overflow ('+playOverflow+'px)');
          await page.locator('#backLink').click();
        }
        await mockRoomNet(page,path.includes('connect-four')?'connect4':'estimation');
        if(path.includes('connect-four')){
          await page.locator('.sm-back').click();
          await fakeLogin(page);
          await page.locator('#smCreate').click();
        }else{
          await page.locator('#onlineBtn').click();
          await page.locator('#onlineSetup').waitFor({state:'visible'});
          await page.locator('#createBtn').click();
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
    await page.locator('#offlineBtn').click();await page.locator('#offlineStart').click();
    await page.waitForFunction(()=>!document.querySelector('#submitBtn').disabled);
    assert.equal(await page.locator('#numberPad').isVisible(),true);
    await page.locator('#guess').fill('500000');await page.locator('#submitBtn').click();
    const resultOverflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
    assert.ok(resultOverflow<=1,'Schätzfragen-Ergebnis hat bei '+width+'px horizontalen Overflow ('+resultOverflow+'px)');
    await context.close();
  }

  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();
  await mockExternal(page);
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  // Neuer Cartoon-Hub: Kacheln kommen aus dem GAMES-Konfigurations-Array.
  assert.equal(await page.locator('a.tile[href="/games/party/"]').count(),0);
  assert.equal(await page.locator('a.tile[href="/games/spioniro/"]').count(),1);
  assert.equal(await page.locator('a.tile[href="/games/wordle/"]').count(),1);
  assert.equal(await page.locator('#dailyBanner[href="/games/wordle/"]').count(),1);
  await page.goto(base+'/games/devarena/',{waitUntil:'domcontentloaded'});
  for(const href of ['/games/connect-four/','/games/estimation/'])assert.equal(await page.locator('a.card[href="'+href+'"]').count(),1);
  // Veröffentlichte Spiele stehen im Hub, nicht mehr in der DevArena.
  for(const href of ['/games/wordle/','/games/spioniro/','/games/chess/'])assert.equal(await page.locator('a.card[href="'+href+'"]').count(),0);

  await page.goto(base+'/games/connect-four/',{waitUntil:'domcontentloaded'});
  await page.locator('#smLocal svg.ic-users').waitFor({timeout:5000}); // SVG-Icon statt Emoji
  await page.locator('#smCreate svg.ic-globe').waitFor({timeout:5000});
  assert.equal(await page.locator('#onlineBox').isVisible(),false); // alte Online-Box bleibt versteckt
  await page.locator('#smLocal').click();
  assert.equal(await page.locator('#localBox').isVisible(),true);
  await page.locator('#redName').fill('Alex');
  await page.locator('#startLocalBtn').click();
  const slots=page.locator('.slot');assert.equal(await slots.count(),42);
  for(const col of [0,1,0,1,0,1,0])await page.locator('.slot[data-col="'+col+'"]').last().click();
  assert.match(await page.locator('#turn').innerText(),/Alex gewinnt/);
  await page.locator('#endOverlay').waitFor({state:'visible'});
  assert.equal(await page.locator('#resetBtn').count(),0);
  assert.equal(await page.locator('#modeLabel').count(),0);
  assert.match(await page.locator('#endText').innerText(),/Alex gewinnt/);
  await page.locator('#endReview').click();
  assert.equal(await page.locator('#endOverlay').isVisible(),false);
  await page.locator('#backLink').click();
  await page.locator('#menu').waitFor({state:'visible'});
  await mockRoomNet(page,'connect4');
  await fakeLogin(page);
  await page.locator('.sm-back').click();
  await page.locator('#smCreate').click();
  await page.locator('#lobby').waitFor({state:'visible'});
  assert.equal(await page.locator('#lobbyCode').innerText(),'G5BB2C');
  assert.match(await page.locator('#lobbyPlayers').innerText(),/Nico/);
  await page.locator('#lobbyStart').click();
  await page.locator('#game').waitFor({state:'visible'});
  assert.match(await page.locator('#turn').innerText(),/Nico ist am Zug/);
  assert.equal(await page.locator('#players .connect-seat').count(),2);
  for(let move=0;move<4;move++){
    await page.locator('.slot').nth(35).click();
    if(move<3)await page.evaluate(()=>window.__testConnectGuestMove(1));
  }
  await page.locator('#endOverlay').waitFor({state:'visible'});
  assert.match(await page.locator('#endText').innerText(),/Nico gewinnt/);
  await page.locator('#endRematch').click();
  await page.waitForFunction(()=>document.querySelectorAll('#board .slot.red').length===0);
  assert.equal(await page.locator('#endOverlay').isVisible(),false);

  const creativeRoute=route=>route.fulfill({contentType:'application/json',body:JSON.stringify({rows:{'SP.POP.TOTL':indicatorRows('SP.POP.TOTL')},questions:[{id:'wikidata:stadium:Q123',question:'Wie viele Menschen fasst das Stadion Beispiel maximal?',answer:45000,unit:'Plätze',text:'Wikidata'}]})});
  await page.route('**/api/estimation-data',creativeRoute);
  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  await page.locator('#offlineBtn').click();await page.locator('#offlineStart').click();
  await page.waitForFunction(()=>document.querySelector('#submitBtn').disabled===false);
  assert.match(await page.locator('#question').innerText(),/Stadion Beispiel/);
  assert.equal(await page.locator('#numberPad').isVisible(),true);
  for(const digit of '1000')await page.locator('#numberPad [data-key="'+digit+'"]').click();
  assert.equal(await page.locator('#guess').inputValue(),'1.000');
  await page.unroute('**/api/estimation-data',creativeRoute);

  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Solo spielen'}).click();
  assert.equal(await page.locator('#home').isVisible(),false);
  assert.equal(await page.locator('#offlineSetup').isVisible(),true);
  await page.getByRole('button',{name:'Solo starten'}).click();
  await page.waitForFunction(()=>document.querySelector('#submitBtn').disabled===false);
  assert.match(await page.locator('#question').innerText(),/Wie (viele|groß)/);
  await page.locator('#guess').fill('500000');await page.getByRole('button',{name:'Antwort abgeben'}).click();
  assert.equal(await page.locator('#factor').innerText(),'2×');assert.equal(await page.locator('#resultChart .result-bar').count(),17);
  assert.match(await page.locator('#resultBoard').innerText(),/Du/);
  await page.locator('#nextBtn').click();await page.waitForFunction(()=>document.querySelector('#submitBtn').disabled===false);
  await page.locator('#guess').fill('10000000');await page.getByRole('button',{name:'Antwort abgeben'}).click();
  assert.equal(await page.locator('#factor').innerText(),'10×');
  await page.locator('#backBtn').click();
  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  let directCalls=0;page.on('request',request=>{if(request.url().startsWith('https://api.worldbank.org/'))directCalls++});
  const noFunction=route=>route.abort();
  await page.route('**/api/estimation-data',noFunction);
  await page.getByRole('button',{name:'Solo spielen'}).click();
  await page.getByRole('button',{name:'Solo starten'}).click();
  await page.waitForFunction(()=>document.querySelector('#submitBtn').disabled===false);
  assert.match(await page.locator('#question').innerText(),/Wie (viele|groß)/);
  assert.ok(directCalls>0,'Direkter API-Fallback wurde nicht versucht');
  await page.unroute('**/api/estimation-data',noFunction);
  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  const noWorldBank=route=>route.abort();
  await page.route('**/api/estimation-data',noFunction);
  await page.route('https://api.worldbank.org/**',noWorldBank);
  await page.getByRole('button',{name:'Solo spielen'}).click();
  await page.getByRole('button',{name:'Solo starten'}).click();
  await page.getByText('Frage konnte nicht geladen werden.').waitFor({state:'visible'});
  assert.equal(await page.locator('#submitBtn').innerText(),'Erneut laden');
  await page.unroute('**/api/estimation-data',noFunction);
  await page.unroute('https://api.worldbank.org/**',noWorldBank);
  await page.locator('#submitBtn').click();
  await page.waitForFunction(()=>document.querySelector('#submitBtn').textContent==='Antwort abgeben');
  await page.goto(base+'/games/estimation/',{waitUntil:'domcontentloaded'});
  await mockRoomNet(page,'estimation');
  await page.locator('#onlineBtn').click();
  assert.equal(await page.locator('#onlineSetup .field').count(),0);
  await page.locator('#createBtn').click();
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
  await page.locator('#lobbyRounds [data-rounds="8"]').click();
  await page.locator('#lobbyTimers [data-seconds="30"]').click();
  await page.locator('#lobbyStart').click();
  await page.locator('#play').waitFor({state:'visible'});
  await page.locator('#guess').fill('1000000');await page.locator('#submitBtn').click();
  await page.locator('#waiting').waitFor({state:'visible'});
  assert.match(await page.locator('#readyPlayers').innerText(),/Nico\s+✓ Fertig/);
  assert.match(await page.locator('#readyPlayers').innerText(),/Alex\s+Wartet/);
  await page.evaluate(()=>window.__testEstGuestGuess(2000000));
  await page.locator('#result').waitFor({state:'visible'});
  assert.equal(await page.locator('#chartBlock').isVisible(),false);
  assert.equal(await page.locator('#resultBoard .result-row').count(),2);
  await page.locator('#nextBtn').click();
  await page.evaluate(()=>window.__testEstGuestReady());
  await page.waitForFunction(()=>document.querySelector('#roundLabel').textContent.includes('Runde 2'));
  await page.evaluate(()=>window.__testEstExpire());
  await page.locator('#result').waitFor({state:'visible'});
  assert.match(await page.locator('#resultBoard').innerText(),/Alex.*–/s);
  await page.evaluate(()=>window.__testEstLastRound());
  await page.locator('#nextBtn').click();
  await page.evaluate(()=>window.__testEstGuestReady());
  await page.locator('#final').waitFor({state:'visible'});
  assert.match(await page.locator('#finalBoard .result-row').first().innerText(),/👑.*Nico.*1\.000\.001×/s);

  const deepJoinRoute=route=>route.fulfill({contentType:'text/javascript',body:`window.SpioniroRoomNet={join:async ({code})=>{window.__deepJoinCode=code;return {room_id:'deep-room',room_code:code,version:1}},subscribe:(_id,callback)=>{queueMicrotask(()=>callback({version:1,state:{phase:'lobby',round:0,total:8,scores:{}}},[{player_id:'guest',player_name:'Gast',is_host:false}]));return()=>{}},leave:async()=>{}};`});
  await page.route('**/games/shared/room-net.js',deepJoinRoute);
  await page.goto(base+'/games/estimation/?join=G5BB2C',{waitUntil:'domcontentloaded'});
  await page.locator('#onlineLobby').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>window.__deepJoinCode),'G5BB2C');
  await page.unroute('**/games/shared/room-net.js',deepJoinRoute);

  await page.evaluate(()=>localStorage.setItem('sp-wordle-daily:de:'+new Date().toISOString().slice(0,10),JSON.stringify({answer:'NURSE',guesses:['NURSE'],ended:true,solved:true})));
  await page.goto(base+'/games/wordle/',{waitUntil:'domcontentloaded'});
  await page.locator('.tile').first().waitFor({state:'visible'});assert.equal(await page.locator('.tile').count(),30);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='');
  assert.equal(await page.locator('#friendsPanel').isVisible(),false);
  assert.equal(await page.locator('#modeBadge, #puzzleLabel').count(),0);
  assert.equal(await page.locator('#friendsPanel').isVisible(),false);
  assert.equal(await page.getByText('Wordle',{exact:true}).count(),1);
  assert.equal(await page.locator('.wordle-topbar .back').getAttribute('href'),'/');
  assert.equal((await page.locator('.wordle-topbar .back').innerText()).trim(),'← Start');
  assert.ok((await page.locator('.wordle-topbar .back').boundingBox()).height<=36);
  assert.equal(await page.locator('script[src^="/no-zoom.js"]').count(),1);
  assert.equal(await page.locator('#backToDailyBtn').count(),0);
  await page.getByRole('button',{name:'Wordle-Einstellungen'}).click();
  assert.equal(await page.locator('#language').inputValue(),'de');
  assert.equal(await page.getByRole('button',{name:'Random Wort'}).isVisible(),true);
  assert.equal(await page.locator('#settingsPanel').isVisible(),true);
  await page.locator('#closeSettings').click();
  for(const letter of 'NURSE')await page.locator('#keyboard button[aria-label="'+letter+'"]').click();
  await page.locator('#keyboard button[aria-label="ENTER"]').click();
  assert.match(await page.locator('#status').innerText(),/nicht in der Datenbank/);
  for(let index=0;index<5;index++)await page.locator('#keyboard button[aria-label="BACK"]').click();
  const dailyAnswer=fakeWordList[Math.abs(hash(new Date().toISOString().slice(0,10)+'de'))%fakeWordList.length];
  for(const letter of dailyAnswer)await page.locator('#keyboard button[aria-label="'+letter+'"]').click();
  await page.locator('#keyboard button[aria-label="ENTER"]').click();
  // Das Aufdecken ist animiert (Flip je Buchstabe) – auf das Ergebnis warten.
  await page.locator('#status').filter({hasText:/Geschafft/}).waitFor({state:'visible'});
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  assert.equal(await page.locator('#freeplayBtn').isVisible(),true);
  const blockWordSource=route=>route.abort();
  await page.route('https://raw.githubusercontent.com/**',blockWordSource);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#friendsPanel').waitFor({state:'visible'});
  await page.unroute('https://raw.githubusercontent.com/**',blockWordSource);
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
  assert.match(await page.locator('#friendsList .friend-result').first().innerText(),/Alex/);
  assert.match(await page.locator('#friendsList .friend-result').first().innerText(),/👑/);
  await page.locator('#closeResults').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#language').selectOption('en');
  assert.equal(await page.locator('#settingsPanel').isVisible(),false);
  assert.equal(await page.locator('#language').inputValue(),'en');
  assert.equal(await page.locator('#friendsPanel').isVisible(),false);
  await page.locator('#settingsBtn').click();
  await page.locator('#practiceModeBtn').click();
  assert.equal(await page.locator('#modeBadge').count(),0);
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),false);
  await page.locator('#settingsBtn').click();
  assert.equal(await page.locator('#dailyModeBtn').isVisible(),true);
  await page.locator('#dailyModeBtn').click();
  assert.equal(await page.locator('#modeBadge').count(),0);
  await page.evaluate(()=>{
    localStorage.removeItem('sp-wordle-daily:de:'+new Date().toISOString().slice(0,10));
    window.SpioniroRoomNet.rpc=async name=>name==='wordle_daily_friends'?[{display_name:'Nico',attempts:3,solved:true,is_me:true}]:null;
  });
  await page.locator('#settingsBtn').click();
  await page.locator('#language').selectOption('de');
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
  const lossAnswer=fakeWordList[Math.abs(hash(new Date().toISOString().slice(0,10)+'de'))%fakeWordList.length];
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
