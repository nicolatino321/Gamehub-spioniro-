(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const lang='de';
  const rows=['QWERTZUIOP','ASDFGHJKL','YXCVBNM'];
  try{localStorage.removeItem('sp-wordle-lang')}catch(_){}
  let mode='daily',words=new Set(),solutions=[],answer='',guesses=[],current='',ended=false,resultSent=false,revealing=false,revealed=0;
  const UI=window.SpioniroUI||null;const sfx=n=>{try{UI&&UI.sfx(n)}catch(_){}};const reduced=()=>!!(UI&&UI.reducedMotion&&UI.reducedMotion());
  const Daily=window.WordleDaily;
  let gameDay=Daily.day(),loadId=0,loading=false,priorRecord=null;
  function saveProgress(){if(mode!=='daily')return;Daily.write(lang,gameDay,{sourceVersion:2,answer,guesses:[...guesses],ended,solved:ended&&guesses.at(-1)===answer});Daily.sync(lang,gameDay)}
  function restoreProgress(){if(mode!=='daily')return false;const saved=Daily.read(lang,gameDay);if(!saved)return false;answer=saved.answer;guesses=[...saved.guesses];ended=guesses.at(-1)===answer||guesses.length===6||!!saved.ended;return ended&&guesses.at(-1)===answer}

  function normalize(value){
    return String(value||'').trim().toLocaleUpperCase('de-DE')
      .replace(/Ä/g,'AE').replace(/Ö/g,'OE').replace(/Ü/g,'UE').replace(/ẞ|ß/g,'SS');
  }
  // Einheitliche Regel (wie scripts/wordle-words-lib.mjs): Ä/Ö/Ü → AE/OE/UE, ß → SS. Lösungen enthalten nie Umlaute.
  function day(){return gameDay}
  async function fetchWords(){
    const result=await WordleWords.load();
    const count=$('#wordCount');if(count)count.textContent=result.allowed.size.toLocaleString('de-DE')+' deutsche Wörter';
    return result;
  }
  async function priorDailyResult(){
    const account=window.SpioniroAccount;
    if(mode!=='daily'||!account?.getUsername?.()||!account?.getCode?.())return null;
    try{
      const data=await SpioniroRoomNet.rpc('wordle_daily_friends',{p_username:account.getUsername(),p_code:account.getCode(),p_day:day(),p_language:lang});
      return (Array.isArray(data)?data:[data]).find(item=>item?.is_me)||null;
    }catch(_){return null}
  }
  async function load(){
    const id=++loadId;loading=true;gameDay=Daily.day();priorRecord=null;
    ended=false;resultSent=false;guesses=[];current='';answer='';revealing=false;revealed=0;inputQueue=[];revealingRow=-1;
    const badge=$('#modeBadge');if(badge){badge.textContent=mode==='daily'?'Daily':'Freeplay';badge.classList.toggle('practice',mode!=='daily')}
    $('#newBtn').classList.add('hidden');
    $('#showResultsBtn').classList.add('hidden');
    $('#dailyModeBtn').classList.toggle('hidden',mode==='daily');
    $('#practiceModeBtn').classList.toggle('hidden',mode==='practice');
    say('Wort wird geladen…');
    $('#friendsPanel').classList.add('hidden');
    render();
    if(mode==='daily')await Daily.sync(lang,gameDay);
    if(id!==loadId)return;
    const cached=mode==='daily'?Daily.read(lang,gameDay):null;
    if(cached?.ended){answer=cached.answer;guesses=cached.guesses;ended=true;loading=false;revealed=guesses.length;const solved=guesses.at(-1)===answer;say(solved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.',solved?'win':'');render();showDailyResult(solved);submitDailyResult(solved);return}
    try{
      const [wordData,priorResult]=await Promise.all([fetchWords(),priorDailyResult()]);
      if(id!==loadId)return;loading=false;
      words=wordData.allowed;solutions=wordData.answers;
      answer=mode==='daily'?WordleWords.answerForDay(wordData.data,gameDay):solutions[Math.floor(Math.random()*solutions.length)];
      const dailySolved=restoreProgress();
      revealed=guesses.length;
      if(priorResult&&!ended){ended=true;priorRecord=priorResult;say('Daily heute bereits gespielt.');render();showDailyResult(!!priorResult.solved,priorResult);return}
      say(ended?(dailySolved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.'):'',dailySolved?'win':'');
      if(mode==='daily'&&ended){showDailyResult(dailySolved);submitDailyResult(dailySolved)}
      render();
    }catch(_){
      if(id!==loadId)return;loading=false;
      say('Die deutsche Wortliste ist gerade nicht erreichbar.','error');
      $('#newBtn').textContent='Erneut laden';$('#newBtn').classList.remove('hidden');
    }
  }
  function feedback(guess){return WordleScore.scoreGuess(guess,answer)}
  function submit(){
    if(loading||ended||!answer||revealing)return;
    if(current.length!==5){shakeRow(guesses.length);return say('Bitte fünf Buchstaben eingeben.','error',1600)}
    if(!words.has(current)&&current!==answer){shakeRow(guesses.length);return say('Wort ist nicht in der deutschen Wortliste.','error',1800)}
    guesses.push(current);
    const won=current===answer,row=guesses.length-1;current='';
    if(won)ended=true;
    else if(guesses.length===6)ended=true;
    saveProgress();
    say('');
    revealRow(row,()=>{
      revealed=guesses.length;renderKeyboard(true);
      if(won){say('Geschafft in '+guesses.length+'/6!','win');bounceRow(row);sfx('win');if(UI&&UI.confetti)UI.confetti(90);if(UI&&UI.buzz)UI.buzz([20,40,20])}
      else if(guesses.length===6){say('Gesucht war '+answer+'.','error');sfx('lose')}
      if(ended){
        if(mode==='practice'){$('#newBtn').textContent='🎲 Neues Zufallswort';$('#newBtn').classList.remove('hidden')}
        else{submitDailyResult(won);const id=loadId;setTimeout(()=>{if(id===loadId&&mode==='daily'&&ended)showDailyResult(won)},reduced()?0:(won?1700:1100))}
      }
    });
  }
  let inputQueue=[],revealingRow=-1;
  function input(key){
    // Buchstaben/Löschen werden IMMER sofort angenommen – auch während eine
    // Reihe aufgedeckt wird. Nur ENTER wartet, bis die Animation fertig ist.
    if(mode==='daily'&&gameDay!==Daily.day()){load();return}if(loading)return;
    pressKey(key);
    // Ist bereits ein ENTER vorgemerkt, alles danach geordnet einreihen (Reihenfolge bleibt erhalten).
    if(revealing&&inputQueue.length){if(inputQueue.length<60)inputQueue.push(key);return}
    if(key==='ENTER'){if(revealing){inputQueue.push('ENTER');return}return submit()}
    if(key==='BACK'){if(current.length){current=current.slice(0,-1);renderGrid()}return}
    if(!ended&&/^[A-Z]$/.test(key)&&current.length<5){
      current+=key;renderGrid();
      const t=tileAt(guesses.length,current.length-1);
      if(t&&!reduced()){t.classList.remove('pop');void t.offsetWidth;t.classList.add('pop')}
      sfx('tick');
    }
  }
  /* ---------- Rendering (inkrementell, damit Animationen laufen können) ---------- */
  let tiles=[];
  function ensureGrid(){
    const grid=$('#grid');
    if(tiles.length===30&&grid.children.length===30)return;
    grid.innerHTML='';tiles=[];
    for(let i=0;i<30;i++){const t=document.createElement('div');t.className='tile';grid.append(t);tiles.push(t)}
  }
  function tileAt(row,col){return tiles[row*5+col]}
  // „pop" nach dem Ablauf entfernen – sonst blockiert die Klasse später andere Animationen desselben Felds
  $('#grid').addEventListener('animationend',e=>{if(e.animationName==='w-pop')e.target.classList.remove('pop')});
  function renderGrid(){
    ensureGrid();
    for(let row=0;row<6;row++){
      if(row===revealingRow)continue;
      const isGuess=row<guesses.length,word=isGuess?guesses[row]:(row===guesses.length?current:'');
      const result=isGuess&&row<revealed?feedback(guesses[row]):[];
      for(let col=0;col<5;col++){
        const t=tileAt(row,col),ch=word[col]||'';
        if(t.textContent!==ch)t.textContent=ch;
        const state=result[col]||'';
        t.className='tile'+(ch?' filled':'')+(state?' '+state:'');
      }
    }
  }
  function renderKeyboard(highlight){
    const states={};
    guesses.slice(0,revealed).forEach(guess=>feedback(guess).forEach((state,index)=>{const rank={absent:1,present:2,correct:3};if(!states[guess[index]]||rank[state]>rank[states[guess[index]]])states[guess[index]]=state}));
    const keyboard=$('#keyboard');
    const prev={};keyboard.querySelectorAll('.key[data-key]').forEach(b=>{prev[b.dataset.key]=b.dataset.state||''});
    keyboard.innerHTML='';
    rows.forEach((row,index)=>{
      const line=document.createElement('div');line.className='key-row';
      const keys=index===2?['ENTER',...row,'BACK']:[...row];
      keys.forEach(key=>{
        const button=document.createElement('button');
        const st=states[key]||'';
        button.className='key '+(key.length>1?'wide ':'')+(key==='ENTER'?'enter ':'')+st;
        if(highlight&&st&&prev[key]!==st&&!reduced())button.classList.add('just');
        button.dataset.key=key;button.dataset.state=st;
        button.textContent=key==='BACK'?'⌫':key==='ENTER'?'OK':key;
        button.setAttribute('aria-label',key);button.title=key==='BACK'?'Löschen':key==='ENTER'?'Eingabe':'';
        button.type='button';button.tabIndex=-1;
        button.addEventListener('pointerdown',e=>{if(e.button>0)return;e.preventDefault();button._pd=true;input(key)});
        button.addEventListener('click',()=>{if(button._pd){button._pd=false;return}input(key)});
        line.append(button);
      });
      keyboard.append(line);
    });
  }
  function render(){renderGrid();renderKeyboard(false)}
  function pressKey(key){const b=document.querySelector('.key[data-key="'+key+'"]');if(!b)return;b.classList.add('pressed');setTimeout(()=>b.classList.remove('pressed'),110)}
  function shakeRow(row){
    sfx('error');if(UI&&UI.buzz)UI.buzz(30);
    if(reduced())return;
    for(let c=0;c<5;c++){const t=tileAt(row,c);if(!t)continue;t.classList.remove('pop','w-row-shake');void t.offsetWidth;t.classList.add('w-row-shake');setTimeout(()=>t.classList.remove('w-row-shake'),480)}
  }
  function revealRow(row,done){
    const id=loadId;
    renderGrid();
    if(reduced()){revealed=row+1;renderGrid();done();return}
    const result=feedback(guesses[row]);
    revealing=true;revealingRow=row;
    const step=260;
    for(let c=0;c<5;c++){
      const t=tileAt(row,c);
      setTimeout(()=>{
        if(id!==loadId)return;
        t.classList.add('flip-out');sfx('flip');
        setTimeout(()=>{if(id!==loadId)return;t.classList.remove('flip-out');t.classList.add(result[c],'flip-in');setTimeout(()=>{if(id===loadId)t.classList.remove('flip-in')},280)},220);
      },c*step);
    }
    setTimeout(()=>{if(id!==loadId)return;revealing=false;revealingRow=-1;revealed=row+1;renderGrid();done();const q=inputQueue.splice(0);q.forEach(k=>input(k))},4*step+520);
  }
  function bounceRow(row){
    if(reduced())return;
    for(let c=0;c<5;c++){const t=tileAt(row,c);setTimeout(()=>{t.classList.add('jump');setTimeout(()=>t.classList.remove('jump'),720)},c*110)}
  }
  function showDailyResult(solved,recorded){
    if(mode!=='daily'||!ended)return;
    $('#dailyResultSummary').textContent=recorded?(solved?'Heute geschafft in '+recorded.attempts+' von 6 Versuchen.':'Heute nicht gelöst.'):(solved?'Geschafft in '+guesses.length+' von 6 Versuchen.':'Nicht gelöst · '+answer+' war das Wort.');
    $('#friendsList').innerHTML='<div class="notice">Freundesergebnisse werden geladen…</div>';
    $('#friendsPanel').classList.remove('hidden');$('#showResultsBtn').classList.remove('hidden');
    loadFriends();$('#closeResults').focus();
  }
  async function submitDailyResult(solved){
    if(resultSent||mode!=='daily'||!ended||!guesses.length)return;
    const account=window.SpioniroAccount;
    if(!account?.getUsername?.()||!account?.getCode?.())return;
    const id=loadId,language=lang,date=gameDay,attempts=solved?guesses.length:7,username=account.getUsername(),code=account.getCode();
    resultSent=true;
    try{
      await Daily.sync(language,date);
      await SpioniroRoomNet.rpc('wordle_daily_submit',{p_username:username,p_code:code,p_day:date,p_language:language,p_attempts:attempts,p_solved:solved});
      if(id===loadId)await loadFriends();
    }catch(_){if(id===loadId)resultSent=false}
  }
  async function loadFriends(){
    if(mode!=='daily'||!ended)return;
    const list=$('#friendsList'),account=window.SpioniroAccount;
    if(!account?.getUsername?.()||!account?.getCode?.()){list.innerHTML='<div class="notice">Melde dich an, um die Versuche deiner Freunde zu sehen.</div>';return}
    try{
      const data=await SpioniroRoomNet.rpc('wordle_daily_friends',{p_username:account.getUsername(),p_code:account.getCode(),p_day:day(),p_language:lang});
      const entries=Array.isArray(data)?data:(data?[data]:[]);
      entries.sort((a,b)=>Number(b.solved)-Number(a.solved)||Number(a.attempts)-Number(b.attempts)||String(a.display_name).localeCompare(String(b.display_name),'de'));
      let rank=0,prev='';
      const rows=entries.map((item,index)=>{
        const key=item.solved?'s'+item.attempts:'x';
        if(key!==prev){rank=index+1;prev=key}
        const medal=item.solved&&rank<=3;
        const who=window.SpioniroPlayerIdentity?.render?window.SpioniroPlayerIdentity.render(item,{link:true}):escapeHtml(item.display_name);
        return '<div class="w-lb-row'+(medal?' top top'+rank:'')+(item.is_me?' me':'')+(item.solved?'':' out')+'"><span class="w-rank'+(medal?' medal':'')+'">'+rank+'</span><span class="w-lb-who">'+who+(item.is_me?'<em class="w-you">Du</em>':'')+'</span><span class="w-lb-score"><b>'+(item.solved?item.attempts+'/6':'–')+'</b><small>'+(item.solved?'Versuche':'nicht gelöst')+'</small></span></div>';
      });
      list.innerHTML=rows.length?rows.join(''):'<div class="notice">Noch kein Freund hat heute gespielt.</div>';
    }catch(_){list.innerHTML='<div class="notice">Freundesergebnisse sind nach dem Datenbank-Update verfügbar.</div>'}
  }
  function escapeHtml(value){return String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
  let sayTimer=0;
  function say(text,kind,ms){
    const el=$('#status');clearTimeout(sayTimer);
    el.textContent=text||'';
    el.classList.toggle('is-error',kind==='error');el.classList.toggle('is-win',kind==='win');
    el.classList.toggle('is-on',!!text);
    if(ms)sayTimer=setTimeout(()=>el.classList.remove('is-on'),ms);
  }
  function closeResults(){$('#friendsPanel').classList.add('hidden');$('#showResultsBtn').focus()}
  function closeSettings(){$('#settingsPanel').classList.add('hidden');$('#settingsBtn').setAttribute('aria-expanded','false');$('#settingsBtn').focus()}
  document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||event.altKey)return;if(event.target&&/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName))return;if(!$('#friendsPanel').classList.contains('hidden')){if(event.key==='Escape')closeResults();return}if(!$('#settingsPanel').classList.contains('hidden')){if(event.key==='Escape')closeSettings();return}if(event.key==='Enter'){event.preventDefault();input('ENTER')}else if(event.key==='Backspace'){event.preventDefault();input('BACK')}else if(event.key.length===1){const k=normalize(event.key);if(/^[A-Z]{1,2}$/.test(k)){event.preventDefault();for(const ch of k)input(ch)}}});
  $('#settingsBtn').onclick=()=>{$('#settingsPanel').classList.remove('hidden');$('#settingsBtn').setAttribute('aria-expanded','true');$('#closeSettings').focus()};
  $('#closeSettings').onclick=closeSettings;
  $('#settingsCloseBtn').onclick=closeSettings;
  $('#settingsPanel').onclick=event=>{if(event.target===$('#settingsPanel'))closeSettings()};
  $('#closeResults').onclick=closeResults;
  $('#showResultsBtn').onclick=()=>showDailyResult(priorRecord?!!priorRecord.solved:guesses.at(-1)===answer,priorRecord);
  $('#freeplayBtn').onclick=()=>{mode='practice';load()};
  $('#practiceModeBtn').onclick=()=>{mode='practice';closeSettings();load()};
  $('#dailyModeBtn').onclick=()=>{mode='daily';closeSettings();load()};
  $('#newBtn').onclick=load;
  async function refreshDaily(){
    if(mode!=='daily'||loading||revealing)return;
    if(gameDay!==Daily.day())return load();
    const id=loadId,signature=JSON.stringify([answer,guesses,ended]);
    const saved=await Daily.sync(lang,gameDay);
    if(id!==loadId||revealing||signature!==JSON.stringify([answer,guesses,ended]))return;
    if(saved&&JSON.stringify([saved.answer,saved.guesses,!!saved.ended])!==signature)return load();
    if(ended&&!priorRecord)submitDailyResult(guesses.at(-1)===answer);
  }
  window.addEventListener('online',refreshDaily);window.addEventListener('focus',refreshDaily);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshDaily()});
  window.addEventListener('storage',e=>{if(e.key?.startsWith('sp-wordle-daily:'))refreshDaily()});
  let lastOwner=window.SpioniroAccount?.getUsername?.()||'';
  window.SpioniroAccount?.onChange?.(()=>{const next=window.SpioniroAccount?.getUsername?.()||'';if(next!==lastOwner){lastOwner=next;load()}else refreshDaily()});
  setInterval(refreshDaily,15000);
  render();load();
})();
