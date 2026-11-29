import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=(process.argv[2]||'http://127.0.0.1:3100').replace(/\/$/,'');
const own='11111111-1111-4111-8111-111111111111',peer='22222222-2222-4222-8222-222222222222';

function sdkStub(){
  const own='11111111-1111-4111-8111-111111111111',peer='22222222-2222-4222-8222-222222222222';
  const me={user_id:own,username:'profile_test',display_name:'Profil Test',avatar:'🦊',highscores:{},role:'support'};
  let friends=[],room=null,people=[],version=0;const callbacks=[];
  window.__requests=0;window.__rowClicks=0;window.__rpcCalls=[];
  const notify=()=>callbacks.filter(c=>c.filter.table==='chess_rooms').forEach(c=>c.fn({eventType:'UPDATE',new:structuredClone(room)}));
  window.__updateChess=(phase)=>{room.state.phase=phase;room.version++;room.updated_at=new Date().toISOString();notify()};
  const rpc=async(name,args={})=>{
    window.__rpcCalls.push({name,args});let data=[];
    if(name==='account_login')data=[me];
    // Levelsystem: Alex trägt den Gold-Rahmen (player-identity.js zeigt ihn an jedem Profilbild)
    if(name==='progress_frames')data=Object.fromEntries((args.p_ids||[]).filter(id=>id===peer).map(id=>[id,'frame.gold']));
    if(name==='social_profile_get')data=args.p_target_user_id===peer?{user_id:peer,username:'alex',display_name:'Alex',avatar:'🐼',highscores:{},badges:[],is_self:false,is_friend:false}:{...me,is_self:true,settings:{}};
    if(name==='social_friends_get')data=friends;
    if(name==='social_friend_request'){window.__requests++;friends=[{user_id:peer,display_name:'Alex',username:'alex',relationship:'pending',direction:'outgoing',friendship_id:'f1'}];data='f1'}
    if(name==='room_code_new')data='ABC234';
    if(['chess_create_room','battleships_create_room','game_room_create','draw_create','tel_create','spy_create'].includes(name)){
      const pid=args.p_player_id,prefix=pid.startsWith('u:')?'u:':'account:';
      people=[{player_id:pid,player_name:'Profil Test',is_host:true,last_seen:new Date().toISOString()},{player_id:prefix+peer,player_name:'Alex',is_host:false,last_seen:new Date().toISOString()}];
      const players=people.map((p,i)=>({id:p.player_id,name:p.player_name,color:i?'b':'w',seat:i,ready:false,lastSeen:Math.floor(Date.now()/1000),ships:[],shots:[]}));
      room={id:'33333333-3333-4333-8333-333333333333',code:'ABC234',version:++version,updated_at:new Date().toISOString(),host_player_id:pid,
        state:{...(args.p_state||{}),phase:name==='chess_create_room'?'ready':'lobby',players,profiles:Object.fromEntries(people.map(p=>[p.player_id,{n:p.player_name,a:'🐼'}])),settings:{rounds:3,drawTime:60,choices:3,steps:0,hints:true},scores:{},ready:{},order:players.map(p=>p.id),turn:0}};
      data={room_id:room.id,room_code:room.code,member_token:'44444444-4444-4444-8444-444444444444',version:room.version};
    }
    if(name==='chess_set_state'){room.state=args.p_new_state;room.version++;data=room.version;setTimeout(notify,10)}
    if(name==='uno_room_create'){room={code:args.p_code,state:args.p_state,updated_at:new Date().toISOString()};room.state.players.push({id:'account:'+peer,name:'Alex',isBot:false,connected:true,emoji:'🐼',seat:1});}
    if(name==='uno_room_save'&&room){room.state=args.p_state;room.updated_at=new Date().toISOString();data=room.updated_at}
    if(name==='draw_sync'||name==='tel_sync'||name==='spy_sync')data={now:Date.now()};
    if(name==='draw_get_custom')data='';
    return {data,error:null};
  };
  function from(table){let single=false,write=null;const q={
    select(){return this},eq(){return this},gt(){return this},in(){return this},order(){return this},limit(){return this},
    maybeSingle(){single=true;return this},single(){single=true;return this},
    insert(value){write=value;return this},upsert(){return this},update(){return this},delete(){return this},
    then(resolve){
      if(table==='uno_rooms'&&write){room={...write,updated_at:new Date().toISOString()};room.state.players.push({id:'account:'+peer,name:'Alex',isBot:false,connected:true,emoji:'🐼',seat:1});}
      const data=table==='game_room_members'?people:['chess_rooms','battleships_rooms','game_rooms','uno_rooms'].includes(table)?(single?room:room?[room]:[]):single?null:[];
      resolve({data,error:null});
    }
  };return q}
  function channel(){const handlers=[];let tracked=null;const ch={
    on(type,filter,fn){handlers.push({type,filter,fn});callbacks.push({type,filter,fn});return this},
    subscribe(fn){setTimeout(()=>fn?.('SUBSCRIBED'),0);return this},
    async track(value){tracked=value;handlers.filter(h=>h.type==='presence'&&h.filter.event==='sync').forEach(h=>h.fn())},
    presenceState(){return{self:tracked?[tracked]:[],peer:[{id:'account:'+peer,name:'Alex',emoji:'🐼',host:false,joinedAt:Date.now()}]}},
    send:async()=>{},untrack:async()=>{},unsubscribe:async()=>{}
  };return ch}
  window.supabase={createClient:()=>({rpc,from,channel,removeChannel(){},getChannels:()=>[]})};
}
const browser=await chromium.launch();const errors=[];const frameGames=[],noAvatar=[];
try{
  // Auswahl: node scripts/test-player-profiles.mjs <url> --games=uno,memory
  const only=(process.argv.find(a=>a.startsWith('--games='))||'').slice(8).split(',').filter(Boolean);
  for(const [game,create]of[['chess','#smCreate'],['battleships','#smCreate'],['connect-four','#smCreate'],['estimation','#smCreate'],['draw','#smCreate'],['stille-post','#smCreate'],['memory','#smCreate'],['uno','#btnHost'],['spioniro','#smCreate']].filter(([g])=>!only.length||only.includes(g))){
    const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
    await ctx.addInitScript(()=>{localStorage.setItem('spioniroAccountUsername','profile_test');localStorage.setItem('spioniroAccountCode','A1B2')});
    await ctx.route('**/*supabase-js@2*',r=>r.fulfill({contentType:'text/javascript',body:`(${sdkStub.toString()})()`}));
    const page=await ctx.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(game+': '+e.message));
    await page.goto(base+'/games/'+game+'/');
    await page.waitForFunction(()=>window.SpioniroAccount?.isLoggedIn?.()&&window.SpioniroSocial);
    await page.locator(create).click();
    const add=page.locator(`[data-add-friend-id="${peer}"]`).filter({visible:true}).first();
    await add.waitFor({state:'visible',timeout:10000});
    assert.equal(await add.textContent(),'','Lobby-Symbol enthält ausgeschriebenen Text');
    // Profilrahmen: Alex' Profilbild in der Lobby bekommt den Gold-Ring (falls die Lobby Profilbilder zeigt)
    const avatars=await page.evaluate(id=>[...document.querySelectorAll('svg.c-av')].filter(s=>{const r=s.getBoundingClientRect();return r.width>0&&(s.closest('[data-profile-id]')?.getAttribute('data-profile-id')===id||s.closest('[data-frame-id]')?.dataset.frameId===id)}).length,peer);
    if(avatars){
      await page.waitForFunction(()=>document.querySelector('.spi-ring')?.dataset.spiRing?.startsWith('frame.gold'),null,{timeout:5000});
      frameGames.push(game);
    } else noAvatar.push(game);
    assert.equal(await page.locator(`[data-add-friend-id="${own}"]`).count(),0,'Sich selbst als Freund hinzufügen');
    const name=page.locator(`[data-add-friend-id="${peer}"]`).locator('..').filter({visible:true}).first().locator(`[data-profile-id="${peer}"]`).first();
    await name.click();await page.locator('.soc-profile-hero h2').waitFor();
    assert.match(await page.locator('.soc-profile-hero h2').textContent(),/Alex/);
    assert.equal(await page.locator('.soc-profile-actions').getByRole('button',{name:'Freund hinzufügen',exact:true}).isVisible(),true,'Profil-Aktion nicht ausgeschrieben');
    await page.waitForFunction(()=>{const r=document.querySelector('.soc-panel').getBoundingClientRect();return r.right<=innerWidth+1&&r.bottom<=innerHeight+1});
    const front=await page.locator('.soc-panel').evaluate(el=>{
      const r=el.getBoundingClientRect(),top=document.elementFromPoint(r.left+30,r.top+100);return el.contains(top);
    });
    if(!front){console.log(await page.locator('.soc-panel').evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+30,r.top+100);return{rect:r.toJSON(),z:getComputedStyle(el).zIndex,hit:hit?.outerHTML.slice(0,500),rootStyle:el.parentElement.style.cssText}}));await page.screenshot({path:'test-artifacts/profile-layer-debug.png'});}
    assert.ok(front,'Profil liegt hinter der Lobby');
    await page.locator('.soc-close').click();
    await add.click();
    await page.waitForFunction(()=>window.__requests===1);
    await page.waitForFunction(id=>[...document.querySelectorAll('[data-add-friend-id]')].filter(e=>e.dataset.addFriendId===id).every(e=>e.disabled),peer);
    assert.equal(await add.isVisible(),false,'Offene Anfrage zeigt kein Statussymbol in der Lobby');
    assert.equal(await add.locator('svg').count(),0,'Kein Haken oder Uhrsymbol nach der Anfrage');
    assert.equal(await page.evaluate(()=>window.__requests),1,'Doppelte Freundschaftsanfrage');
    await name.click();await page.locator('.soc-profile-actions').getByRole('button',{name:'Freundschaftsanfrage gesendet'}).waitFor();
    await page.locator('.soc-close').click();
    await page.evaluate(id=>{SpioniroSocial.getState().friends=[{user_id:id,relationship:'accepted'}];document.dispatchEvent(new Event('spioniro:social-update'))},peer);
    assert.equal(await add.isVisible(),false,'Befreundete Person zeigt keinen Knopf');
    assert.equal(await add.locator('svg').count(),0,'Befreundete Person zeigt keinen Haken');
    await page.evaluate(()=>{SpioniroSocial.getState().friends=[];document.dispatchEvent(new Event('spioniro:social-update'))});
    assert.equal(await add.isVisible(),true,'Nach Entfernen erscheint Hinzufügen ohne Lobby-Neuaufbau');
    if(game==='chess'){
      // Online-Matt: Heartbeats und Gegner-Abgang dürfen die Brettansicht nicht verlassen.
      await page.evaluate(()=>window.__updateChess('playing'));
      await page.waitForTimeout(100);
      await page.evaluate(()=>{ChessUI.setPosition('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1');return ChessUI.move([7,0],[0,0])});
      await page.locator('#mateBanner').waitFor();
      await page.locator('#endOverlay.show').waitFor();await page.locator('#endReview').click();
      await page.evaluate(()=>window.__updateChess('over'));await page.waitForTimeout(1700);
      assert.equal(await page.locator('#endOverlay.show').count(),0,'Online-Heartbeat öffnet Ergebnis erneut');
      await page.evaluate(()=>window.__updateChess('left'));await page.waitForTimeout(200);
      assert.equal(await page.locator('#game.on').count(),1,'Gegner-Abgang verlässt die Ansicht');
      assert.equal(await page.locator('#menu.on,#discOverlay.show').count(),0,'Gegner-Abgang öffnet Menü/Abbruchdialog');
      assert.equal(await page.evaluate(()=>ChessUI.snapshot().status),'checkmate');
    }
    await page.screenshot({path:`test-artifacts/profiles-${game}-mobile.png`});
    await ctx.close();console.log('✓ '+game+': Profil in Lobby, Symbol/Text, Anfragezustand'+(game==='chess'?', stabile Online-Matt-Ansicht':''));
  }
  // Gemeinsames Lobby-Modul (games/shared/mp-lobby.js: Minigolf, One in a Million, Billard, Minesweeper, Poker …):
  // Profil per Klick auf Bild/Name, „Freund hinzufügen“, Profilrahmen am Bild – nicht bei sich selbst, nicht bei Gästen.
  if(!only.length||only.includes('mp-lobby')){
    const ctx=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
    await ctx.addInitScript(()=>{localStorage.setItem('spioniroAccountUsername','profile_test');localStorage.setItem('spioniroAccountCode','A1B2')});
    await ctx.route('**/*supabase-js@2*',r=>r.fulfill({contentType:'text/javascript',body:`(${sdkStub.toString()})()`}));
    const page=await ctx.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push('mp-lobby: '+e.message));
    await page.goto(base+'/games/billiard/');
    await page.waitForFunction(()=>window.SpioniroAccount?.isLoggedIn?.()&&window.SpioniroSocial&&window.SpioniroMpLobby);
    await page.evaluate(({own,peer})=>{
      const root=document.createElement('div');root.id='testLobby';root.style.cssText='position:fixed;inset:0;z-index:50;overflow:auto;background:var(--c-bg,#2b2152)';document.body.appendChild(root);
      const ui=SpioniroMpLobby.create({root,title:'Lobby',gameId:'billiard',gameName:'Billard',settings:[]});
      ui.render({code:'ABC234',isHost:true,cfg:{},players:[{id:'0',uid:own,name:'Profil Test',avatar:'🦊',host:true,me:true},{id:'1',uid:peer,name:'Alex',avatar:'🐼'},{id:'2',name:'Gast',avatar:'🐸'}]});
    },{own,peer});
    assert.equal(await page.locator(`#testLobby [data-add-friend-id="${peer}"]`).count(),1,'mp-lobby: Freund-Knopf für Mitspieler');
    assert.equal(await page.locator(`#testLobby [data-add-friend-id="${own}"]`).count(),0,'mp-lobby: kein Knopf für sich selbst');
    assert.equal(await page.locator('#testLobby .lp').nth(2).locator('[data-add-friend-id],[data-profile-id]').count(),0,'mp-lobby: Gast ohne Profil/Knopf');
    await page.waitForFunction(id=>{const r=document.querySelector(`#testLobby [data-frame-id="${id}"]`);return r&&r.classList.contains('spi-ring')&&r.dataset.spiRing.startsWith('frame.gold')},peer,{timeout:5000});
    assert.equal(await page.locator('#testLobby .lp').nth(2).locator('.spi-ring').count(),0,'mp-lobby: Gast ohne Rahmen');
    await page.screenshot({path:'test-artifacts/profiles-mp-lobby-mobile.png'});
    await page.locator(`#testLobby .lp-name[data-profile-id="${peer}"]`).click();
    await page.locator('.soc-profile-hero h2').waitFor();
    assert.match(await page.locator('.soc-profile-hero h2').textContent(),/Alex/);
    await ctx.close();console.log('✓ mp-lobby: Profil per Klick, Freund-Knopf, Profilrahmen, Gäste/eigene Zeile ausgenommen');
  }
  // Profilklick in einem Spielknopf darf dessen Spielaktion nicht auslösen.
  const page=await browser.newPage();await page.goto(base+'/games/sudoku/');
  await page.evaluate(({own,peer})=>{
    window.SpioniroAccount={isLoggedIn:()=>true,getUserId:()=>own};
    window.__opened=[];window.SpioniroSocial={openProfile:id=>window.__opened.push(id)};
    const row=document.createElement('button');row.id='profileActionRow';row.onclick=()=>window.__rowAction=true;
    row.innerHTML=SpioniroPlayerIdentity.render({user_id:peer,display_name:'Alex'});document.body.appendChild(row);
  },{own,peer});
  await page.locator('#profileActionRow [data-profile-id]').click();
  assert.deepEqual(await page.evaluate(()=>window.__opened),[peer]);assert.equal(await page.evaluate(()=>!!window.__rowAction),false);
  await page.locator('#profileActionRow [data-profile-id]').focus();await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>window.__opened.length),2);
  assert.deepEqual(errors,[],'Browserfehler');
  console.log('✓ Profilrahmen am Profilbild in der Lobby: '+(frameGames.join(', ')||'–'));
  if(noAvatar.length)console.log('  (Lobby ohne Profilbild des Mitspielers: '+noAvatar.join(', ')+')');
}finally{await browser.close()}
