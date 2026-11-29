(function(){
  'use strict';
  const $=selector=>document.querySelector(selector),boardEl=$('#board');
  let board=Array(42).fill(0),turn=1,over=false,online=null,stopSync=null,resultKey='';
  let pid=(()=>{try{return window.SpioniroPlayerIdentity?.getId?.()||localStorage.getItem('sp-connect-id')||(localStorage.setItem('sp-connect-id',crypto.randomUUID()),localStorage.getItem('sp-connect-id'))}catch(_){return crypto.randomUUID()}})();
  function empty(){return Array(42).fill(0)}
  function winner(cells){const directions=[[1,0],[0,1],[1,1],[1,-1]];for(let row=0;row<6;row++)for(let col=0;col<7;col++){const value=cells[row*7+col];if(!value)continue;for(const[dx,dy]of directions){const matched=[];for(let step=0;step<4;step++){const x=col+dx*step,y=row+dy*step;if(x<0||x>6||y<0||y>5||cells[y*7+x]!==value)break;matched.push(y*7+x)}if(matched.length===4)return{player:value,cells:matched}}}return cells.every(Boolean)?{player:0,cells:[]}:null}
  function esc(value){return String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
  function closeEnd(){ $('#endOverlay').classList.add('hidden');document.querySelector('main').inert=false }
  function show(section){for(const id of ['menu','lobby','game'])$('#'+id).classList.toggle('hidden',id!==section);if(section!=='game')closeEnd()}
  function playerNames(){if(!online)return[$('#redName').value.trim()||'Rot',$('#yellowName').value.trim()||'Gelb'];return[true,false].map(isHost=>(online.people||[]).find(player=>!!player.is_host===isHost)?.player_name?.trim()||(online.isHost===isHost?online.name:'')||(isHost?'Host':'Gast'))}
  function turnText(names){return`${names[turn-1]} ist dran`}
  // Vorschau: Zielfeld der Spalte unter Zeiger/Fokus in der Farbe des Spielers am Zug.
  let previewCol=-1;
  function landingIndex(col){for(let row=5;row>=0;row--)if(!board[row*7+col])return row*7+col;return-1}
  function renderPreview(){for(const b of boardEl.children)b.classList.remove('preview');if(previewCol<0||over||isFalling())return;if(online&&(online.phase!=='playing'||online.color!==turn))return;const index=landingIndex(previewCol);if(index>=0)boardEl.children[index]?.classList.add('preview')}
  function renderLobby(){if(!online)return;$('#lobbyPlayers').innerHTML=(online.people||[]).map((player,index)=>`<div class="player"><span class="lobby-who"><i class="lobby-stone ${index?'yellow':'red'}" aria-label="${index?'Gelb':'Rot'}"></i>${window.SpioniroPlayerIdentity?.render(player)||esc(player.player_name)}</span>${window.SpioniroPlayerIdentity?.friendButton(player)||''}<span>${player.is_host?'<small class="host">Host</small>':''} ${player.player_id===pid?'<small class="host">Du</small>':''}</span></div>`).join('')||'<div class="notice">Spieler werden geladen…</div>';$('#lobbyStart').classList.toggle('hidden',!online.isHost);$('#lobbyStart').disabled=(online.people||[]).length<2;$('#lobbyWait').classList.toggle('hidden',online.isHost)}
  function render(){
    const win=winner(board),names=playerNames();over=!!win;
    // Neu gefallener Stein (genau einer mehr als vorher) → Fall-Animation + Ton
    const fresh=prevBoard&&board.filter(Boolean).length===prevBoard.filter(Boolean).length+1?board.findIndex((v,i)=>v&&!prevBoard[i]):-1;
    if(fresh>=0)ui('sfx',win?'win':'card');else if(win&&!prevWin)ui('sfx','win');
    prevBoard=board.slice();prevWin=!!win;
    // Brett-Buttons bleiben bestehen (nur Klassen ändern sich) → ein laufender
    // Fall wird durch erneutes Rendern (z.B. Realtime-Echo) nicht abgebrochen.
    if(boardEl.children.length!==42){boardEl.innerHTML='';for(let index=0;index<42;index++){const button=document.createElement('button');button.type='button';button.dataset.col=index%7;button.onclick=()=>drop(index%7);button.addEventListener('pointerenter',event=>{if(event.pointerType==='touch')return;previewCol=index%7;renderPreview()});button.addEventListener('focus',()=>{previewCol=index%7;renderPreview()});button.addEventListener('animationend',event=>{if(event.animationName!=='c4Land')return;button.classList.remove('drop');if(dropping===index)dropping=-1;renderPreview()});boardEl.append(button)}boardEl.addEventListener('pointerleave',()=>{previewCol=-1;renderPreview()});boardEl.addEventListener('focusout',event=>{if(!boardEl.contains(event.relatedTarget)){previewCol=-1;renderPreview()}})}
    if(fresh>=0)dropping=fresh; // neuer Stein ersetzt einen evtl. noch fallenden (Klasse wandert mit)
    const locked=over||!!online&&(online.phase!=='playing'||online.color!==turn);
    board.forEach((value,index)=>{const button=boardEl.children[index];const cls='slot '+(value===1?'red':value===2?'yellow':'')+(win?.cells.includes(index)?' win':'')+(index===dropping&&value?' drop':'');if(button.className!==cls)button.className=cls;button.setAttribute('aria-label',value?`Stein von ${names[value-1]}`:`Spalte ${index%7+1}`);button.disabled=locked});
    if(dropping>=0&&!board[dropping])dropping=-1;
    if(fresh>=0)startDrop(fresh);
    window.SpioniroPlayerIdentity?.decorate($('#turn'),online?(online.people||[]).find(p=>!!p.is_host===(turn===1)):null);
    $('#turn').textContent=win?(win.player?`${names[win.player-1]} gewinnt!`:'Unentschieden'):turnText(names);
    const mine=!win&&(!online||online.color===turn);
    boardEl.classList.toggle('turn-red',!win&&turn===1);boardEl.classList.toggle('turn-yellow',!win&&turn===2);boardEl.classList.toggle('my-turn',mine&&!locked);
    $('.game-head').classList.toggle('turn-red',!win&&turn===1);$('.game-head').classList.toggle('turn-yellow',!win&&turn===2);$('.game-head').classList.toggle('my-turn',!!online&&mine);
    $('#turnDot').classList.toggle('yellow',turn===2);$('#turnDot').classList.toggle('hidden',!!win);renderPreview();
    if(!win){resultKey='';closeEnd();return}
    const key=board.join('');if(key===resultKey)return;
    const wait=dropEndsAt-performance.now();if(wait>0){clearTimeout(endTimer);endTimer=setTimeout(render,wait+40);return}
    resultKey=key;
    $('#endEmoji').textContent=win.player?'🏆':'🤝';$('#endTitle').textContent=win.player?'4 Gewinnt!':'Unentschieden';
    $('#endText').textContent=win.player?`${names[win.player-1]} gewinnt mit vier Steinen in einer Reihe.`:'Das Spielfeld ist voll.';
    // 1 gegen 1: gemeinsamer Endstand (games/shared/versus-end.js) – links Sieger springt mit Krone, rechts Verlierer weint
    const vs=$('#endVs'),VS=window.SpioniroVersusEnd,hasVs=!!(VS&&win.player);
    if(hasVs){
      const w=win.player,l=w===1?2:1,col={1:'#ff5d72',2:'#ffd74f'},mine=online?online.color:0,count=v=>board.filter(x=>x===v).length;
      const side=(p,won)=>({avatar:VS.stone(col[p]),name:names[p-1],me:mine===p,pts:String(count(p)),ptsLabel:count(p)===1?'Stein':'Steine',stat:won?'Vier in einer Reihe':'',tag:won?'Sieg':'Niederlage'});
      vs.innerHTML=VS.html({winner:side(w,true),loser:side(l,false)});
      $('#endTitle').textContent=online?(mine===w?'Du hast gewonnen!':'Knapp daneben!'):`${names[w-1]} gewinnt!`;
    }
    vs.classList.toggle('hidden',!hasVs);$('#endEmoji').classList.toggle('hidden',hasVs);$('#endText').classList.toggle('hidden',hasVs);
    $('.connect-end-card').classList.toggle('is-vs',hasVs);
    if(hasVs&&(!online||online.color===win.player))ui('confetti',120);
    $('#endRematch').classList.toggle('hidden',!!online&&!online.isHost);
    $('#endOverlay').classList.remove('hidden');document.querySelector('main').inert=true;$('#endReview').focus();
  }
  let prevBoard=null,prevWin=false,dropping=-1,dropEndsAt=0,endTimer=0;
  const reduceMotion=window.matchMedia?matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};
  // Fallanimation starten: Strecke exakt vom oberen Brettrand bis zum Zielfeld.
  function startDrop(index){
    if(reduceMotion.matches){dropping=-1;dropEndsAt=0;return}
    const button=boardEl.children[index];if(!button)return;
    const row=Math.floor(index/7),slotBox=button.getBoundingClientRect(),boardBox=boardEl.getBoundingClientRect(),from=Math.round(slotBox.bottom-boardBox.top);
    button.style.setProperty('--fall',row+1);button.style.setProperty('--drop-from',`-${Math.max(from,slotBox.height)}px`);
    button.classList.remove('drop');void button.offsetWidth;button.classList.add('drop');dropping=index;
    dropEndsAt=performance.now()+(200+(row+1)*70+320);
  }
  // Während ein Stein fällt, sind weitere Züge gesperrt (keine Doppelzüge).
  function isFalling(){return dropping>=0&&performance.now()<dropEndsAt}
  function ui(fn,arg){try{window.SpioniroUI&&window.SpioniroUI[fn]&&window.SpioniroUI[fn](arg)}catch(_){}}
  function drop(col){if(isFalling())return;if(over||online&&(online.phase!=='playing'||online.color!==turn))return;let index=-1;for(let row=5;row>=0;row--)if(!board[row*7+col]){index=row*7+col;break}if(index<0)return;board[index]=turn;turn=turn===1?2:1;render();if(online)push()}
  function startLocal(){online=null;dropping=-1;dropEndsAt=0;prevBoard=null;board=empty();turn=1;over=false;$('#gameStatus').textContent='';show('game');render()}
  function initState(){return{phase:'lobby',board:empty(),turn:1,round:1}}
  function showOnlineError(error){const box=$('#onlineStatus');box.textContent=error?.message||'Verbindung fehlgeschlagen.';box.className='status error'}
  function syncSocialRoom(){if(!online||!window.SpioniroSocial)return;window.SpioniroSocial.setGameContext({gameId:'connect4',lobbyId:online.roomId,matchId:online.roomId,joinUrl:window.SpioniroSocial.buildJoinUrl('connect4',online.code),status:online.phase==='lobby'?'IN_LOBBY':'IN_GAME',lateJoin:online.phase==='lobby',capacity:2,size:(online.people||[]).length||1}).catch(()=>{})}
  function setBusy(value){$('#createBtn').disabled=value;$('#joinBtn').disabled=value}
  function accName(){try{const a=window.SpioniroAccount;return a&&a.isLoggedIn()?(a.getDisplayName()||a.getUsername()||''):''}catch(_){return''}}
  async function create(){pid=window.SpioniroPlayerIdentity?.onlineId(pid)||pid;try{setBusy(true);const name=$('#playerName').value.trim()||accName()||'Host';const row=await SpioniroRoomNet.create({game:'connect4',playerId:pid,playerName:name,state:initState(),maxPlayers:2});enter({roomId:row.room_id||row.id,code:row.room_code||row.code,isHost:true,color:1,version:Number(row.version)||0,name})}catch(error){showOnlineError(error)}finally{setBusy(false)}}
  async function join(){pid=window.SpioniroPlayerIdentity?.onlineId(pid)||pid;try{setBusy(true);const name=$('#playerName').value.trim()||accName()||'Gast',row=await SpioniroRoomNet.join({game:'connect4',code:$('#code').value,playerId:pid,playerName:name});enter({roomId:row.room_id||row.id,code:row.room_code||$('#code').value.toUpperCase(),isHost:false,color:2,version:Number(row.version)||0,name})}catch(error){showOnlineError(error)}finally{setBusy(false)}}
  function enter(info){online={...info,phase:'lobby',state:initState()};$('#lobbyCode').textContent=info.code;show('lobby');syncSocialRoom();stopSync=SpioniroRoomNet.subscribe(info.roomId,(room,people)=>{if(!online||!room)return;online.version=Number(room.version)||0;online.state=room.state||initState();online.phase=online.state.phase||'playing';online.people=people;{const me=(people||[]).find(player=>player.player_id===pid);if(me){online.isHost=!!me.is_host;online.color=me.is_host?1:2}}board=Array.isArray(online.state.board)?online.state.board:empty();turn=Number(online.state.turn)||1;renderLobby();syncSocialRoom();if(online.phase==='lobby')show('lobby');else{show('game');render()}});renderLobby()}
  async function startOnline(){if(!online?.isHost||(online.people||[]).length<2)return;$('#lobbyStart').disabled=true;try{const state={...online.state,phase:'playing',board:empty(),turn:1};online.version=await SpioniroRoomNet.update(online.roomId,pid,online.version,state)}catch(error){$('#lobbyStatus').textContent=error.message||'Spiel konnte nicht gestartet werden.';$('#lobbyStart').disabled=false}}
  async function push(){if(!online)return;try{online.version=Number(await SpioniroRoomNet.update(online.roomId,pid,online.version,{...online.state,phase:winner(board)?'finished':'playing',board,turn}))||online.version+1}catch(_){$('#gameStatus').textContent='Synchronisierung wird wiederholt…';const room=await SpioniroRoomNet.fetchRoom(online.roomId).catch(()=>null);if(room){online.version=room.version;online.state=room.state||online.state;board=online.state.board||empty();turn=online.state.turn||1;render()}}}
  async function rematch(){if(!online)return startLocal();if(!online.isHost)return;$('#endRematch').disabled=true;try{online.version=await SpioniroRoomNet.update(online.roomId,pid,online.version,{...online.state,phase:'playing',board:empty(),turn:1,round:(Number(online.state.round)||1)+1});$('#gameStatus').textContent=''}catch(error){$('#gameStatus').textContent=error.message||'Neues Spiel konnte nicht gestartet werden.'}finally{$('#endRematch').disabled=false}}
  async function leave(){const room=online;stopSync?.();stopSync=null;online=null;window.SpioniroSocial?.clearGameContext({finished:true}).catch(()=>{});closeEnd();show('menu');selectMode('local');try{window.__c4Menu?.reset?.()}catch(_){}if(room)try{await SpioniroRoomNet.leave(room.roomId,pid)}catch(_){}}
  function selectMode(which){const isOnline=which==='online';$('#localBtn').classList.toggle('active',!isOnline);$('#onlineBtn').classList.toggle('active',isOnline);$('#localBox').classList.toggle('hidden',isOnline);$('#onlineBox').classList.toggle('hidden',!isOnline);$('#startLocalBtn').classList.toggle('hidden',isOnline)}
  $('#localBtn').onclick=()=>selectMode('local');$('#onlineBtn').onclick=()=>selectMode('online');$('#startLocalBtn').onclick=startLocal;$('#createBtn').onclick=create;$('#joinBtn').onclick=join;$('#lobbyStart').onclick=startOnline;$('#lobbyCode').onclick=()=>navigator.clipboard?.writeText(online?.code||'').then(()=>{$('.lobby-hint').textContent='Code kopiert'}).catch(()=>{});$('#backLink').onclick=async event=>{if($('#menu').classList.contains('hidden')){event.preventDefault();if(online&&$('#endOverlay').classList.contains('hidden')){const lobby=!$('#lobby')?.classList.contains('hidden');const ok=await window.SpioniroUI.confirm(lobby?{title:'Lobby verlassen?',text:'Du kehrst zur Startseite zurück. Über den Code kannst du wieder beitreten.',ok:'Verlassen',cancel:'Bleiben'}:{title:'Partie verlassen?',text:'Wenn du jetzt gehst, gibst du die Partie auf.',ok:'Verlassen',cancel:'Weiterspielen'});if(!ok)return}leave()}};$('#endReview').onclick=()=>{closeEnd();boardEl.focus()};$('#endRematch').onclick=rematch;$('#endMenu').onclick=leave;
  document.addEventListener('keydown',event=>{if($('#endOverlay').classList.contains('hidden'))return;if(event.key==='Escape'){event.preventDefault();$('#endReview').click()}else if(event.key==='Tab'){const buttons=[...$('#endOverlay').querySelectorAll('button:not(.hidden):not(:disabled)')],first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}});render();
  const requestedJoin=new URLSearchParams(location.search).get('join');if(requestedJoin&&/^[A-Z0-9]{6}$/.test(requestedJoin.toUpperCase())){$('#code').value=requestedJoin.toUpperCase();const go=()=>{selectMode('online');join()};if(window.SpioniroOnlineGate)SpioniroOnlineGate.run(go,{invite:true});else go()}
})();
