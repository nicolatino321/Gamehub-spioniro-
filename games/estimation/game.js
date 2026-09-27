(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  let mode='offline',round=0,total=5,endless=false,seconds=0,current=null,scores={},online=null,stop=null,questionBank=null,revealPending=false,advancePending=false,playedQuestions=0,lastTopic='',socialRoomSignature='';
  const usedQuestions=new Set(),number=new Intl.NumberFormat('de-DE');
  const pid=(()=>{try{return window.SpioniroPlayerIdentity?.getId?.()||localStorage.getItem('sp-est-id')||(localStorage.setItem('sp-est-id',crypto.randomUUID()),localStorage.getItem('sp-est-id'))}catch(_){return crypto.randomUUID()}})();
  const dateKey=()=>new Date().toISOString().slice(0,10);
  function hash(value){let h=2166136261;for(const char of value)h=Math.imul(h^char.charCodeAt(0),16777619);return h}
  async function getWorldBank(code){const response=await fetch(`https://api.worldbank.org/v2/country/all/indicator/${code}?date=2023&format=json&per_page=500`,{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('HTTP '+response.status);const body=await response.json();if(!Array.isArray(body)||!Array.isArray(body[1]))throw Error('Ungültige Weltbank-Antwort');return body[1]}
  async function getQuestionData(codes){
    try{
      const response=await fetch('/api/estimation-data',{signal:AbortSignal.timeout(9500)});
      if(!response.ok)throw Error('Fragen-Endpunkt HTTP '+response.status);
      const data=await response.json();
      const hasRows=Object.values(data?.rows||{}).some(rows=>Array.isArray(rows)&&rows.length);
      if(!hasRows&&!(Array.isArray(data?.questions)&&data.questions.length))throw Error('Keine Zahlenfragen');
      return{rows:data.rows||{},questions:Array.isArray(data.questions)?data.questions:[]};
    }catch(_){
      // VS Code Live Server cannot run Netlify Functions. Use the deployed public endpoint when previewing locally.
      if(['localhost','127.0.0.1'].includes(location.hostname)){
        try{
          const response=await fetch('https://spioniro.de/api/estimation-data',{signal:AbortSignal.timeout(6000)});
          if(response.ok){const data=await response.json();if(codes.some(code=>data?.rows?.[code]?.length)||data?.questions?.length)return{rows:data.rows||{},questions:data.questions||[]}}
        }catch(_){}
      }
      // The World Bank is the last fallback if the local and deployed proxies are unavailable.
      const results=await Promise.allSettled(codes.map(getWorldBank));
      return{rows:Object.fromEntries(codes.map((code,index)=>[code,results[index].status==='fulfilled'?results[index].value:[]])),questions:[]};
    }
  }
  async function loadQuestionBank(){
    if(questionBank)return questionBank;
    questionBank=(async()=>{
      const indicators=[{code:'SP.POP.TOTL',unit:'Einwohner',min:100000,question:(country,year)=>`Wie viele Menschen lebten ${year} in ${country}?`,source:'Bevölkerung'},{code:'AG.SRF.TOTL.K2',unit:'km²',min:100,question:(country)=>`Wie groß ist die Fläche von ${country} in km²?`,source:'Fläche'},{code:'IS.AIR.PSGR',unit:'Fluggäste',min:1000,question:(country,year)=>`Wie viele Fluggäste wurden ${year} in ${country} befördert?`,source:'Luftverkehr'},{code:'IT.NET.USER.ZS',unit:'%',min:1,max:100,question:(country,year)=>`Wie viel Prozent der Menschen in ${country} nutzten ${year} das Internet?`,source:'Internetnutzung'}];
      const {rows,questions}=await getQuestionData(indicators.map(item=>item.code));
      const countryNames=new Intl.DisplayNames(['de'],{type:'region',fallback:'code'});
      const facts=[];
      // Die bestehende Daily-RPC verlangt noch den Präfix "wiki:"; die tatsächliche Quelle ist die Weltbank.
      indicators.forEach(indicator=>{for(const row of rows[indicator.code]||[]){const code=row.country?.id?.toUpperCase(),country=code&&/^[A-Z]{2}$/.test(code)?countryNames.of(code):null,value=Number(row.value);if(!country||country===code||!Number.isFinite(value)||value<indicator.min||indicator.max&&value>indicator.max)continue;facts.push({answer:Math.round(value),unit:indicator.unit,question:indicator.question(country,row.date),text:`Weltbank · ${indicator.source}${indicator.code==='SP.POP.TOTL'?' '+row.date:''}`,id:`wiki:worldbank:${indicator.code}:${row.countryiso3code}:2023`})}});
      for(const item of questions||[]){if(typeof item.question==='string'&&item.question.length>12&&Number(item.answer)>0&&Number.isFinite(Number(item.answer)))facts.push({id:item.id,question:item.question,answer:Number(item.answer),unit:item.unit||'',text:item.text||'Externe Datenquelle'})}
      facts.sort((a,b)=>a.id.localeCompare(b.id));
      if(facts.length<20)throw Error('Zu wenige Zahlenfragen verfügbar');
      return facts;
    })().catch(error=>{questionBank=null;throw error});
    return questionBank;
  }
  async function fetchFact(daily=false){
    const facts=await loadQuestionBank();
    if(daily){const stable=facts.filter(item=>item.id.startsWith('wiki:'));if(!stable.length)throw Error('Daily-Frage ist nicht verfügbar');return stable[Math.abs(hash(dateKey()))%stable.length]}
    if(usedQuestions.size>=facts.length)usedQuestions.clear();
    const unused=facts.filter(item=>!usedQuestions.has(item.id));
    const creative=unused.filter(item=>item.id.startsWith('trivia:')||item.id.startsWith('wikidata:'));
    const available=creative.length?creative:unused;
    const topic=item=>item.id.startsWith('wikidata:')?item.id.split(':')[1]:item.id.startsWith('wiki:worldbank:')?item.id.split(':')[2]:'trivia';
    const topics=[...new Set(available.map(topic))],different=topics.filter(name=>name!==lastTopic);
    const selectedTopic=(different.length?different:topics)[Math.floor(Math.random()*(different.length||topics.length))];
    const matching=available.filter(item=>topic(item)===selectedTopic),choice=matching[Math.floor(Math.random()*matching.length)];
    usedQuestions.add(choice.id);playedQuestions++;lastTopic=selectedTopic;return choice;
  }
  function questionText(fact){return fact.question}
  function show(id){['home','offlineSetup','onlineSetup','onlineLobby','play','result','waiting','final'].forEach(name=>$('#'+name).classList.toggle('hidden',name!==id&&!(['result','waiting'].includes(id)&&name==='play')));$('#play').inert=['result','waiting'].includes(id)}
  async function start(kind){
    mode=kind;round=0;endless=kind==='offline'&&$('#rounds').value==='endless';total=kind==='daily'?1:endless?0:Number($('#rounds').value);scores={};usedQuestions.clear();playedQuestions=0;lastTopic='';
    show('play');$('.side-panel').classList.toggle('hidden',kind!=='online');$('#roomCodeWrap').classList.toggle('hidden',kind!=='online');await nextQuestion();
  }
  async function nextQuestion(){
    show('play');
    round++;$('#roundLabel').textContent=mode==='daily'?'Daily · '+dateKey():'Runde '+round+(endless?' · Endlos':' von '+total);
    $('#question').textContent='Zahlenfrage wird geladen…';$('#submitBtn').disabled=true;$('#guess').value='';status('');
    try{current=await fetchFact(mode==='daily');$('#question').textContent=questionText(current);$('#submitBtn').textContent='Antwort abgeben';$('#submitBtn').disabled=false;
      if(mode==='daily'){
        try{const entries=await dailyEntries(),mine=entries.find(item=>item.is_me);if(mine){showResult(Number(mine.guess),calc(Number(mine.guess),Number(mine.answer)),entries);return}}catch(_){}
      }
      $('#guess').focus()}
    catch(error){current=null;$('#question').textContent='Frage konnte nicht geladen werden.';status('Die Weltbank-Daten sind gerade nicht erreichbar. Bitte erneut versuchen.',true);$('#submitBtn').textContent='Erneut laden';$('#submitBtn').disabled=false}
  }
  function calc(guess,answer){
    const ratio=guess!==null&&answer>0?guess/answer:0;
    const factor=ratio>0?Math.max(ratio,1/ratio):Infinity;
    return{ratio,factor,distance:ratio>0?Math.abs(Math.log(ratio)):Infinity};
  }
  function formatFactor(factor){return Number.isFinite(factor)?new Intl.NumberFormat('de-DE',{maximumFractionDigits:2}).format(factor)+'×':'∞×'}
  function formatScore(value){return new Intl.NumberFormat('de-DE',{minimumFractionDigits:0,maximumFractionDigits:2}).format(value)+'×'}
  function scoreValue(guess,answer){return Math.min(1000000,calc(guess,answer).factor)}
  function readGuess(){const value=$('#guess').value.replace(/\D/g,'');return value===''?null:Number(value)}
  function formatGuessInput(){const input=$('#guess'),digits=input.value.replace(/\D/g,'').slice(0,15);input.value=digits===''?'':number.format(Number(digits))}
  function resultEntries(entries){
    return entries.map(item=>({name:item.name||item.player_name||'Spieler',guess:item.guess===null||item.guess===undefined?null:Number(item.guess),answer:Number(item.answer)||current.answer,isMe:!!item.isMe||!!item.is_me})).filter(item=>(item.guess===null||Number.isFinite(item.guess))&&item.answer>0);
  }
  function renderResultData(raw){
    const entries=resultEntries(raw).sort((a,b)=>calc(a.guess,a.answer).distance-calc(b.guess,b.answer).distance);
    $('#resultBoard').innerHTML=entries.length?entries.slice(0,50).map((item,index)=>'<div class="result-row'+(item.isMe?' is-me':'')+'"><span>'+(index+1)+'.</span><span>'+esc(item.name)+(item.isMe?' · Du':'')+'</span><b>'+(item.guess===null?'–':formatFactor(calc(item.guess,item.answer).factor))+'</b></div>').join(''):'<p class="result-empty">Noch keine Schätzungen.</p>';
    $('#chartBlock').classList.toggle('hidden',mode==='online');
    const guesses=entries.filter(item=>item.guess!==null);
    const chart=$('#resultChart'),bins=Array(17).fill(0),myBins=new Set();
    const logs=guesses.map(item=>item.guess>0?Math.log10(item.guess/item.answer):-6);
    const extent=Math.max(1,...logs.map(value=>Math.abs(value)));
    logs.forEach((value,index)=>{const bin=Math.max(0,Math.min(16,Math.round((value/extent+1)*8)));bins[bin]++;if(guesses[index].isMe)myBins.add(bin)});
    const max=Math.max(1,...bins);
    chart.innerHTML=bins.map((count,index)=>'<span class="result-bar'+(myBins.has(index)?' is-you':index===8?' is-answer':'')+'" style="height:'+Math.max(3,Math.round(count/max*100))+'%" title="'+count+' Schätzung'+(count===1?'':'en')+'"></span>').join('');
    chart.setAttribute('aria-label',guesses.length+' echte Schätzungen. Mitte: richtige Antwort. Hervorgehobener Balken: deine Schätzung.');
    $('#chartNote').textContent=guesses.length===1?'Bisher liegt nur deine Schätzung vor. Weitere Balken erscheinen, sobald andere mitspielen.':guesses.length+' Schätzungen · logarithmische Skala nach Faktor · umrandet = du';
  }
  async function submit(){
    if(mode==='online')return submitOnline();
    if(!current)return nextQuestion();
    const guess=readGuess();if(guess===null||!Number.isFinite(guess)||guess<0)return status('Bitte eine gültige Zahl eingeben.',true);
    const result=calc(guess,current.answer);showResult(guess,result);
    if(mode==='daily')await submitDaily(guess);scores[pid]=(scores[pid]||0)+scoreValue(guess,current.answer);renderPlayers();
  }
  function showResult(guess,result,entries){
    $('#answer').textContent=number.format(current.answer);$('#answerUnit').textContent=current.unit||'';$('#fact').textContent=current.text;$('#yourGuess').textContent=guess===null?'Keine Antwort':number.format(guess);
    $('#factor').textContent=formatFactor(result.factor);
    $('#factorDirection').textContent=guess===null?'Zeit abgelaufen':result.factor===1?'Genau richtig':result.ratio<1?'weniger':'mehr';
    renderResultData(entries||[{name:playerName(),guess,answer:current.answer,isMe:true}]);
    show('result');$('#nextBtn').textContent=mode==='online'?'Bereit':!endless&&round>=total?'Endergebnis':'Nächste Runde';$('#stopEndlessBtn').classList.toggle('hidden',!endless||mode==='daily'||mode==='online'&&!online?.isHost);$('#closeResult').classList.toggle('hidden',mode==='online');$('#backBtn').textContent=mode==='online'?'Lobby verlassen':'Zurück zur Auswahl';(mode==='online'?$('#nextBtn'):$('#closeResult')).focus();
  }
  async function submitDaily(guess){
    try{
      const name=localStorage.getItem('spioniroAccountUsername')||localStorage.getItem('spyUsername')||'Gast';
      await SpioniroRoomNet.rpc('estimation_daily_submit_v2',{p_player_id:pid,p_player_name:name,p_guess:guess,p_answer:current.answer,p_source_id:current.id,p_day:dateKey()});
      await loadDaily();
    }catch(_){$('#resultBoard').innerHTML='<p class="result-empty">Daily-Rangliste ist nach dem Datenbank-Update verfügbar.</p>'}
  }
  async function dailyEntries(){const data=await SpioniroRoomNet.rpc('estimation_daily_leaderboard_v2',{p_day:dateKey(),p_player_id:pid});return Array.isArray(data)?data:(data?[data]:[])}
  async function loadDaily(){renderResultData(await dailyEntries())}
  function status(text,error=false){$('#playStatus').textContent=text;$('#playStatus').className='status '+(error?'error':'')}
  function renderPlayers(){
    if(!online){$('#players').innerHTML=mode==='daily'?'<div class="player">Eine Chance pro Tag</div>':'';return}
    $('#players').innerHTML=(online.people||[]).map(player=>'<div class="player"><span>'+esc(player.player_name)+'</span>'+(player.is_host?'<small class="host">Host</small>':'')+'</div>').join('');
  }
  function playerName(){return(localStorage.getItem('spioniroAccountUsername')||localStorage.getItem('spyUsername')||'Spieler').slice(0,18)}
  function joinPath(){return '/games/estimation/?join='+encodeURIComponent(online?.code||'')}
  function shareUrl(){const origin=['localhost','127.0.0.1'].includes(location.hostname)?'https://spioniro.de':location.origin;return origin+joinPath()}
  function syncSocialRoom(){
    if(!online||!window.SpioniroSocial)return;
    const phase=online.state.phase||'lobby',size=(online.people||[]).length||1,signature=online.roomId+'|'+phase+'|'+size;
    if(signature===socialRoomSignature)return;socialRoomSignature=signature;
    window.SpioniroSocial.setGameContext({gameId:'estimation',lobbyId:online.roomId,matchId:online.roomId,joinUrl:joinPath(),status:phase==='lobby'?'IN_LOBBY':'IN_GAME',lateJoin:phase==='lobby',capacity:8,size}).catch(()=>{});
  }
  function setInviteStatus(message,error=false){$('#inviteStatus').textContent=message;$('#inviteStatus').classList.toggle('error',error)}
  function inviteFriendRow(friend){
    const name=String(friend.display_name||friend.username||'Spieler');
    const avatar=window.SpioniroPlayerIdentity?.avatarFor?.(friend.avatar,friend.user_id||friend.username)||friend.avatar||'👤';
    return '<div class="invite-person"><span class="invite-avatar" aria-hidden="true">'+esc(avatar)+'</span><span class="invite-name">'+esc(name)+'</span><button type="button" data-invite-user="'+esc(friend.user_id)+'">Einladen</button></div>';
  }
  async function openInvite(){
    if(!online)return;
    $('#inviteModal').classList.remove('hidden');$('#inviteFriendsView').classList.remove('hidden');$('#inviteShareView').classList.add('hidden');$('#inviteShareToggle').textContent='Teilen';$('#inviteShareToggle').classList.remove('active');setInviteStatus('');$('#inviteClose').focus();
    if(!window.SpioniroAccount?.isLoggedIn()||!window.SpioniroSocial){$('#inviteOnline').innerHTML='<p class="invite-empty">Melde dich an, um Freunde einzuladen.</p>';$('#inviteOffline').innerHTML='<p class="invite-empty">Du kannst den Lobby-Link auch ohne Account teilen.</p>';return}
    $('#inviteOnline').innerHTML='<p class="invite-empty">Freunde werden geladen…</p>';$('#inviteOffline').innerHTML='';
    try{
      const data=await window.SpioniroSocial.FriendService.getFriends();
      if($('#inviteModal').classList.contains('hidden'))return;
      const friends=(Array.isArray(data)?data:[]).filter(friend=>friend.relationship==='accepted');
      const onlineFriends=friends.filter(friend=>friend.presence?.status&&friend.presence.status!=='OFFLINE');
      const offlineFriends=friends.filter(friend=>!onlineFriends.includes(friend));
      $('#inviteOnline').innerHTML=onlineFriends.length?onlineFriends.map(inviteFriendRow).join(''):'<p class="invite-empty">Gerade ist niemand online.</p>';
      $('#inviteOffline').innerHTML=offlineFriends.length?offlineFriends.map(inviteFriendRow).join(''):'<p class="invite-empty">Keine weiteren Freunde.</p>';
    }catch(error){setInviteStatus(error.message||'Freunde konnten nicht geladen werden.',true);$('#inviteOnline').innerHTML='<p class="invite-empty">Freunde konnten nicht geladen werden.</p>'}
  }
  function closeInvite(){$('#inviteModal').classList.add('hidden');setInviteStatus('')}
  function renderQr(){
    const target=$('#inviteQr');target.replaceChildren();
    if(!window.QRCode){target.textContent='QR-Code ist gerade nicht verfügbar. Nutze den Link darunter.';return}
    try{new window.QRCode(target,{text:shareUrl(),width:196,height:196,colorDark:'#0a0a0f',colorLight:'#ffffff',correctLevel:window.QRCode.CorrectLevel.M})}catch(_){target.textContent='QR-Code konnte nicht erstellt werden.'}
  }
  function toggleInviteShare(){
    const sharing=$('#inviteShareView').classList.contains('hidden');$('#inviteShareView').classList.toggle('hidden',!sharing);$('#inviteFriendsView').classList.toggle('hidden',sharing);$('#inviteShareToggle').classList.toggle('active',sharing);$('#inviteShareToggle').textContent=sharing?'Freunde':'Teilen';$('#inviteCopy').textContent=shareUrl();setInviteStatus('');if(sharing)renderQr();
  }
  async function copyInviteLink(){try{await navigator.clipboard.writeText(shareUrl());setInviteStatus('Link kopiert.')}catch(_){setInviteStatus('Kopieren nicht verfügbar. Halte den Link gedrückt.',true)}}
  async function nativeShare(){if(!navigator.share)return copyInviteLink();try{await navigator.share({title:'Schätzfragen-Lobby',text:'Spiel mit mir Schätzfragen!',url:shareUrl()})}catch(error){if(error.name!=='AbortError')setInviteStatus('Teilen nicht möglich. Nutze „Link kopieren“.',true)}}
  async function sendFriendInvite(button){
    if(!online)return;button.disabled=true;setInviteStatus('');
    try{syncSocialRoom();await window.SpioniroSocial.InviteService.sendInvite(button.dataset.inviteUser,{gameId:'estimation',lobbyId:online.roomId,matchId:online.roomId,joinUrl:joinPath()});button.textContent='Gesendet';setInviteStatus('Einladung gesendet.')}
    catch(error){button.disabled=false;setInviteStatus(error.message||'Einladung konnte nicht gesendet werden.',true)}
  }
  async function create(){try{$('#createBtn').disabled=true;const row=await SpioniroRoomNet.create({game:'estimation',playerId:pid,playerName:playerName(),state:{phase:'lobby',round:0,total:8,endless:false,seconds:0,scores:{}},maxPlayers:8});enter(row,true)}catch(error){onlineError(error)}finally{$('#createBtn').disabled=false}}
  async function join(){try{$('#joinBtn').disabled=true;const row=await SpioniroRoomNet.join({game:'estimation',code:$('#code').value,playerId:pid,playerName:playerName()});enter(row,false)}catch(error){onlineError(error)}finally{$('#joinBtn').disabled=false}}
  function enter(row,isHost){
    online={roomId:row.room_id||row.id,code:row.room_code||row.code||$('#code').value.toUpperCase(),version:Number(row.version)||0,isHost:isHost,state:{}};
    mode='online';round=0;total=8;endless=false;seconds=0;usedQuestions.clear();playedQuestions=0;lastTopic='';show('onlineLobby');$('.side-panel').classList.remove('hidden');$('#lobbyCode').textContent=online.code;$('#roomCode').textContent=online.code;$('#roomCodeWrap').classList.remove('hidden');current=null;
    syncSocialRoom();
    stop=SpioniroRoomNet.subscribe(online.roomId,onOnlineSync);
  }
  function renderLobby(){
    if(!online)return;
    $('#lobbyPlayers').innerHTML=(online.people||[]).map(player=>`<div class="lobby-player"><span class="lobby-avatar" aria-hidden="true">${player.is_host?'👑':'👤'}</span><span class="lobby-player-name">${esc(player.player_name)}</span>${player.player_id===pid?'<small class="host">Du</small>':''}${player.is_host?'<small class="host">Host</small>':''}</div>`).join('')||'<div class="notice">Spieler werden geladen…</div>';
    document.querySelectorAll('#lobbyRounds .round-chip').forEach(button=>{button.classList.toggle('active',button.dataset.rounds===(endless?'endless':String(total)));button.disabled=!online.isHost});
    document.querySelectorAll('#lobbyTimers .timer-chip').forEach(button=>{button.classList.toggle('active',Number(button.dataset.seconds)===seconds);button.disabled=!online.isHost});
    $('#lobbyStart').classList.toggle('hidden',!online.isHost);$('#lobbyStart').disabled=(online.people||[]).length<2;
    $('#lobbyWait').classList.toggle('hidden',online.isHost);
  }
  function renderWaiting(){
    if(!online)return;
    const guesses=online.state.guesses||{};
    $('#readyPlayers').innerHTML=(online.people||[]).map(player=>'<div class="ready-player"><span>'+esc(player.player_name)+'</span><b>'+(Object.hasOwn(guesses,player.player_id)?'✓ Fertig':'Wartet')+'</b></div>').join('');
  }
  function updateTimer(){
    const deadline=online?.state.phase==='guess'?Number(online.state.deadline)||0:0;
    const remaining=deadline?Math.max(0,Math.ceil((deadline-Date.now())/1000)):0;
    const label=deadline?'Noch '+remaining+' s':'';
    $('#roundTimer').textContent=label;$('#waitingTimer').textContent=label;
    if(deadline&&remaining===0&&online?.isHost)revealOnline();
  }
  setInterval(updateTimer,500);
  function renderFinal(){
    const entries=online?(online.people||[]).map(player=>({name:player.player_name,id:player.player_id,isMe:player.player_id===pid})):[{name:playerName(),id:pid,isMe:true}];
    entries.sort((a,b)=>(scores[a.id]??Infinity)-(scores[b.id]??Infinity));
    $('#finalBoard').innerHTML=entries.map((item,index)=>'<div class="result-row'+(item.isMe?' is-me':'')+'"><span>'+(index===0?'👑':index+1+'.')+'</span><span>'+esc(item.name)+(item.isMe?' · Du':'')+'</span><b>'+formatScore(scores[item.id]||0)+'</b></div>').join('');
  }
  function showFinal(){renderFinal();show('final')}
  function onOnlineSync(roomData,people){
    if(!online||!roomData||Number(roomData.version)<online.version)return;const previousRound=round;online.people=people;online.version=Number(roomData.version)||0;online.state=roomData.state||{};scores=online.state.scores||{};round=Number(online.state.round)||0;total=Number(online.state.total)||8;endless=!!online.state.endless;seconds=Number(online.state.seconds)||0;renderPlayers();renderLobby();syncSocialRoom();
    if(online.state.phase==='lobby'){show('onlineLobby');return}
    if(online.state.phase==='guess'){
      advancePending=false;revealPending=false;if(round!==previousRound)$('#guess').value='';current={answer:Number(online.state.answer),text:online.state.fact,unit:online.state.unit};$('#roundLabel').textContent='Runde '+round+(endless?' · Endlos':' von '+total);$('#question').textContent=online.state.question;
      const done=Object.hasOwn(online.state.guesses||{},pid);$('#submitBtn').textContent=done?'Antwort gesendet':'Antwort abgeben';$('#submitBtn').disabled=done;status('');renderWaiting();show(done?'waiting':'play');updateTimer();
      if(online.isHost&&Object.keys(online.state.guesses||{}).length>=people.length&&people.length>1)revealOnline();
    }else if(online.state.phase==='result'){
      revealPending=false;current={answer:Number(online.state.answer),text:online.state.fact,unit:online.state.unit};const guesses=online.state.guesses||{},mine=Object.hasOwn(guesses,pid)?Number(guesses[pid]):null;
      const entries=people.map(player=>({name:player.player_name,guess:Object.hasOwn(guesses,player.player_id)?Number(guesses[player.player_id]):null,answer:current.answer,isMe:player.player_id===pid}));
      showResult(mine,calc(mine,current.answer),entries);const ready=online.state.ready||{};$('#nextBtn').disabled=!!ready[pid];$('#nextBtn').textContent=ready[pid]?'Warte auf die anderen…':'Bereit';
      if(online.isHost&&people.length>0&&people.every(player=>ready[player.player_id]))advanceOnline();
    }else if(online.state.phase==='final'){advancePending=false;showFinal()}
  }
  async function updateStateWith(change){
    for(let attempt=0;attempt<3;attempt++){
      const state=structuredClone(online.state),next=change(state);if(!next)return;
      try{online.version=await SpioniroRoomNet.update(online.roomId,pid,online.version,next);online.state=next;return}
      catch(error){if(!String(error.message||'').includes('STATE_CONFLICT')||attempt===2)throw error;const fresh=await SpioniroRoomNet.fetchRoom(online.roomId);online.state=fresh.state;online.version=Number(fresh.version)||0}
    }
  }
  async function setLobbyRounds(value){if(!online?.isHost||online.state.phase!=='lobby')return;try{await updateStateWith(state=>({...state,total:value==='endless'?8:Number(value),endless:value==='endless'}));total=Number(online.state.total)||8;endless=!!online.state.endless;renderLobby()}catch(_){$('#lobbyWait').textContent='Rundenzahl konnte nicht geändert werden.'}}
  async function setLobbyTimer(value){if(!online?.isHost||online.state.phase!=='lobby')return;try{await updateStateWith(state=>({...state,seconds:value}));seconds=Number(online.state.seconds)||0;renderLobby()}catch(_){$('#lobbyWait').textContent='Zeit konnte nicht geändert werden.'}}
  async function startOnlineRound(){if(!online?.isHost)return;try{$('#lobbyStart').disabled=true;status('Zahlenfrage wird geladen…');const fact=await fetchFact(false);await updateStateWith(state=>({...state,phase:'guess',round:(Number(state.round)||0)+1,question:questionText(fact),answer:fact.answer,unit:fact.unit,fact:fact.text,guesses:{},ready:{},deadline:Number(state.seconds)>0?Date.now()+Number(state.seconds)*1000:0}))}catch(error){status(error.message||'Runde konnte nicht gestartet werden.',true);advancePending=false;$('#lobbyStart').disabled=false}}
  async function submitOnline(){if(!current||!online||online.state.phase!=='guess')return;const guess=readGuess();if(guess===null||!Number.isFinite(guess)||guess<0)return status('Bitte eine gültige Zahl eingeben.',true);if(online.state.deadline&&Date.now()>=Number(online.state.deadline))return status('Die Zeit ist abgelaufen.',true);try{await updateStateWith(state=>{if(state.phase!=='guess'||Object.hasOwn(state.guesses||{},pid))return null;state.guesses={...(state.guesses||{}),[pid]:guess};return state});$('#submitBtn').disabled=true;renderWaiting();show('waiting')}catch(_){status('Bitte noch einmal senden.',true)}}
  async function revealOnline(){if(!online?.isHost||online.state.phase!=='guess'||revealPending)return;revealPending=true;try{await updateStateWith(state=>{if(state.phase!=='guess')return null;state.phase='result';state.ready={};state.scores={...(state.scores||{})};for(const player of online.people||[]){const guess=Object.hasOwn(state.guesses||{},player.player_id)?Number(state.guesses[player.player_id]):null;state.scores[player.player_id]=(Number(state.scores[player.player_id])||0)+scoreValue(guess,Number(state.answer))}return state})}catch(_){revealPending=false}}
  async function markReady(){if(!online||online.state.phase!=='result')return;$('#nextBtn').disabled=true;try{await updateStateWith(state=>{if(state.phase!=='result')return null;state.ready={...(state.ready||{}),[pid]:true};return state})}catch(_){$('#nextBtn').disabled=false}}
  async function advanceOnline(){if(advancePending||!online?.isHost)return;advancePending=true;if(!endless&&round>=total)await finishOnline();else await startOnlineRound()}
  async function finishOnline(){if(!online?.isHost)return;try{await updateStateWith(state=>state.phase==='result'?{...state,phase:'final'}:null)}catch(_){advancePending=false}}
  function onlineError(error){$('#onlineStatus').textContent=error.message||'Verbindung fehlgeschlagen';$('#onlineStatus').className='status error'}
  async function leaveLobby(){if(!online){show('home');return}const room=online;closeInvite();stop?.();stop=null;online=null;current=null;mode='offline';socialRoomSignature='';show('home');window.SpioniroSocial?.clearGameContext({finished:true}).catch(()=>{});await SpioniroRoomNet.leave(room.roomId,pid)}
  function esc(value){return String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
  $('#dailyBtn').onclick=()=>start('daily');
  $('#offlineBtn').onclick=()=>show('offlineSetup');
  $('#onlineBtn').onclick=()=>show('onlineSetup');
  $('#offlineBack').onclick=()=>show('home');
  $('#onlineBack').onclick=()=>show('home');
  $('#lobbyCode').onclick=()=>navigator.clipboard?.writeText(online?.code||'').then(()=>{$('.lobby-hint').textContent='Code kopiert'}).catch(()=>{});
  $('#inviteBtn').onclick=openInvite;$('#inviteClose').onclick=closeInvite;$('#inviteShareToggle').onclick=toggleInviteShare;$('#inviteCopy').onclick=copyInviteLink;$('#inviteCopyButton').onclick=copyInviteLink;$('#inviteNativeShare').onclick=nativeShare;
  $('#inviteModal').onclick=event=>{if(event.target===$('#inviteModal'))closeInvite();const button=event.target.closest('[data-invite-user]');if(button)sendFriendInvite(button)};
  $('#lobbyRounds').onclick=event=>{const button=event.target.closest('[data-rounds]');if(button)setLobbyRounds(button.dataset.rounds)};
  $('#lobbyTimers').onclick=event=>{const button=event.target.closest('[data-seconds]');if(button)setLobbyTimer(Number(button.dataset.seconds))};
  $('#lobbyStart').onclick=startOnlineRound;$('#lobbyLeave').onclick=leaveLobby;
  $('#offlineStart').onclick=()=>start('offline');$('#submitBtn').onclick=submit;$('#guess').oninput=formatGuessInput;$('#guess').onkeydown=event=>{if(event.key==='Enter')submit()};
  $('#numberPad').onclick=event=>{const button=event.target.closest('[data-key]');if(!button)return;const input=$('#guess'),raw=input.value.replace(/\D/g,'');input.value=button.dataset.key==='clear'?'':button.dataset.key==='back'?raw.slice(0,-1):raw+button.dataset.key;formatGuessInput()};
  $('#nextBtn').onclick=()=>{if(mode==='online')return markReady();if(!endless&&round>=total)return showFinal();nextQuestion()};
  $('#stopEndlessBtn').onclick=()=>{if(mode==='online')finishOnline();else showFinal()};
  $('#waitingLeave').onclick=leaveLobby;$('#finalBack').onclick=()=>online?leaveLobby():show('home');
  $('#backBtn').onclick=()=>{if(mode==='online')return leaveLobby();show('home')};$('#createBtn').onclick=create;$('#joinBtn').onclick=join;
  $('#closeResult').onclick=()=>$('#backBtn').click();
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('#inviteModal').classList.contains('hidden'))return closeInvite();if(event.key==='Escape'&&mode!=='online'&&!$('#result').classList.contains('hidden'))$('#backBtn').click()});
  const requestedJoin=new URLSearchParams(location.search).get('join');if(requestedJoin&&/^[A-Z0-9]{6}$/.test(requestedJoin.toUpperCase())){$('#code').value=requestedJoin.toUpperCase();show('onlineSetup');join()}
})();
