(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const SOURCES={
    de:[{url:'https://raw.githubusercontent.com/darwinbecker/wordle/master/src/config/database/mysql_words.txt',format:'sql',solutionsUrl:'https://raw.githubusercontent.com/darwinbecker/wordle/master/src/config/Wordlist.ts'}],
    en:[{url:'https://raw.githubusercontent.com/tabatkins/wordle-list/main/words',format:'lines'}]
  };
  const rows={de:['QWERTZUIOP','ASDFGHJKL','YXCVBNM'],en:['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']};
  let lang=localStorage.getItem('sp-wordle-lang')==='en'?'en':'de';
  let mode='daily',words=[],solutions=[],answer='',guesses=[],current='',ended=false,resultSent=false,revealing=false,revealed=0;
  const UI=window.SpioniroUI||null;const sfx=n=>{try{UI&&UI.sfx(n)}catch(_){}};const reduced=()=>!!(UI&&UI.reducedMotion&&UI.reducedMotion());
  function progressKey(){return 'sp-wordle-daily:'+lang+':'+day()}
  function saveProgress(){if(mode!=='daily')return;try{localStorage.setItem(progressKey(),JSON.stringify({sourceVersion:2,answer:answer,guesses:guesses,ended:ended,solved:ended&&guesses.at(-1)===answer}))}catch(_){}}
  function currentSource(saved){return lang!=='de'||saved?.sourceVersion===2}
  function completedProgress(){if(mode!=='daily')return null;try{const saved=JSON.parse(localStorage.getItem(progressKey())||'null');if(!currentSource(saved)||!saved?.ended||typeof saved.answer!=='string'||!/^[A-Z]{5}$/.test(saved.answer)||!Array.isArray(saved.guesses)||saved.guesses.length<1||saved.guesses.length>6||!saved.guesses.every(guess=>typeof guess==='string'&&/^[A-Z]{5}$/.test(guess)))return null;return saved}catch(_){return null}}
  function restoreProgress(){if(mode!=='daily')return false;try{const saved=JSON.parse(localStorage.getItem(progressKey())||'null');if(!currentSource(saved)||!saved||!Array.isArray(saved.guesses))return false;const valid=saved.guesses.length<=6&&saved.guesses.every(guess=>typeof guess==='string'&&/^[A-Z]{5}$/.test(guess)&&words.includes(guess));if(!valid)return false;guesses=saved.guesses;ended=!!saved.ended;return !!saved.solved&&ended&&guesses.at(-1)===answer}catch(_){return false}}

  function normalize(value){
    return String(value||'').trim().toLocaleUpperCase(lang==='de'?'de-DE':'en-US')
      .replace(/Ä/g,'A').replace(/Ö/g,'O').replace(/Ü/g,'U').replace(/ẞ|ß/g,'SS');
  }
  function hash(value){let h=2166136261;for(const c of value)h=Math.imul(h^c.charCodeAt(0),16777619);return h}
  function day(){return new Date().toISOString().slice(0,10)}
  async function fetchWords(){
    let lastError;
    for(const source of SOURCES[lang]){
      try{
        const response=await fetch(source.url,{cache:'force-cache'});
        if(!response.ok)throw Error('HTTP '+response.status);
        const text=await response.text();
        const entries=source.format==='sql'?[...text.matchAll(/^insert into words values \(default, "([^"]+)"/gm)].map(match=>match[1]):text.split(/\r?\n/);
        const list=[...new Set(entries.map(normalize).filter(word=>/^[A-Z]{5}$/.test(word)))];
        if(list.length<500)throw Error('Zu wenige Wörter');
        let answerList=list;
        if(source.solutionsUrl){
          try{
            const solutionResponse=await fetch(source.solutionsUrl,{cache:'force-cache'});
            if(!solutionResponse.ok)throw Error('HTTP '+solutionResponse.status);
            const solutionText=await solutionResponse.text();
            const block=solutionText.match(/const WORDLIST\s*=\s*\[([\s\S]*?)\]/);
            if(!block)throw Error('Ungültige Lösungsliste');
            const validWords=new Set(list);
            const curated=[...new Set([...block[1].matchAll(/^\s*['"]([^'"]+)['"]\s*,?\s*$/gm)].map(match=>normalize(match[1])).filter(word=>validWords.has(word)))];
            if(curated.length>=500)answerList=curated;
          }catch(_){/* The full external German dictionary remains usable if this source is unavailable. */}
        }
        return {list,answerList};
      }catch(error){lastError=error}
    }
    throw lastError||Error('Wortdatenbank nicht erreichbar');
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
    ended=false;resultSent=false;guesses=[];current='';answer='';revealing=false;revealed=0;inputQueue=[];revealingRow=-1;
    const badge=$('#modeBadge');if(badge){badge.textContent=mode==='daily'?'Daily':'Freeplay';badge.classList.toggle('practice',mode!=='daily')}
    $('#newBtn').classList.add('hidden');
    $('#showResultsBtn').classList.add('hidden');
    $('#dailyModeBtn').classList.toggle('hidden',mode==='daily');
    $('#practiceModeBtn').classList.toggle('hidden',mode==='practice');
    say('Wort wird geladen…');
    $('#language').value=lang;
    $('#friendsPanel').classList.add('hidden');
    render();
    const cached=completedProgress();
    if(cached){answer=cached.answer;guesses=cached.guesses;ended=true;revealed=guesses.length;const solved=guesses.at(-1)===answer;say(solved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.',solved?'win':'');render();showDailyResult(solved);submitDailyResult(solved);return}
    try{
      const [wordData,priorResult]=await Promise.all([fetchWords(),priorDailyResult()]);
      ({list:words,answerList:solutions}=wordData);
      const seed=mode==='daily'?hash(day()+lang):Math.floor(Math.random()*2147483647);
      answer=solutions[Math.abs(seed)%solutions.length];
      const dailySolved=restoreProgress();
      revealed=guesses.length;
      if(priorResult&&!ended){ended=true;guesses=[];revealed=0;say('Daily heute bereits gespielt.');render();showDailyResult(!!priorResult.solved,priorResult);return}
      say(ended?(dailySolved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.'):'',dailySolved?'win':'');
      if(mode==='daily'&&ended){showDailyResult(dailySolved);submitDailyResult(dailySolved)}
      render();
    }catch(_){
      say('Die externe Wortdatenbank ist gerade nicht erreichbar.','error');
      $('#newBtn').textContent='Erneut laden';$('#newBtn').classList.remove('hidden');
    }
  }
  function feedback(guess){
    const out=Array(5).fill('absent'),remain={};
    for(let i=0;i<5;i++)if(guess[i]===answer[i])out[i]='correct';else remain[answer[i]]=(remain[answer[i]]||0)+1;
    for(let i=0;i<5;i++)if(out[i]!=='correct'&&remain[guess[i]]){out[i]='present';remain[guess[i]]--}
    return out;
  }
  function submit(){
    if(ended||!answer||revealing)return;
    if(current.length!==5){shakeRow(guesses.length);return say(lang==='de'?'Bitte fünf Buchstaben eingeben.':'Enter five letters.','error',1600)}
    if(!words.includes(current)){shakeRow(guesses.length);return say(lang==='de'?'Wort ist nicht in der Datenbank.':'Word is not in the database.','error',1800)}
    guesses.push(current);
    const won=current===answer,row=guesses.length-1;current='';
    if(won)ended=true;
    else if(guesses.length===6)ended=true;
    saveProgress();
    say('');
    revealRow(row,()=>{
      revealed=guesses.length;renderKeyboard(true);
      if(won){say(lang==='de'?'Geschafft in '+guesses.length+'/6!':'Solved in '+guesses.length+'/6!','win');bounceRow(row);sfx('win');if(UI&&UI.confetti)UI.confetti(90);if(UI&&UI.buzz)UI.buzz([20,40,20])}
      else if(guesses.length===6){say((lang==='de'?'Gesucht war ':'The word was ')+answer+'.','error');sfx('lose')}
      if(ended){
        if(mode==='practice'){$('#newBtn').textContent='🎲 Neues Random Wort';$('#newBtn').classList.remove('hidden')}
        else{submitDailyResult(won);setTimeout(()=>showDailyResult(won),reduced()?0:(won?1700:1100))}
      }
    });
  }
  let inputQueue=[],revealingRow=-1;
  function input(key){
    // Buchstaben/Löschen werden IMMER sofort angenommen – auch während eine
    // Reihe aufgedeckt wird. Nur ENTER wartet, bis die Animation fertig ist.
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
    rows[lang].forEach((row,index)=>{
      const line=document.createElement('div');line.className='key-row';
      const keys=index===2?['ENTER',...row,'BACK']:[...row];
      keys.forEach(key=>{
        const button=document.createElement('button');
        const st=states[key]||'';
        button.className='key '+(key.length>1?'wide ':'')+(key==='ENTER'?'enter ':'')+st;
        if(highlight&&st&&prev[key]!==st&&!reduced())button.classList.add('just');
        button.dataset.key=key;button.dataset.state=st;
        button.textContent=key==='BACK'?'⌫':key==='ENTER'?(lang==='de'?'OK':'ENTER'):key;
        button.setAttribute('aria-label',key);button.title=key==='BACK'?(lang==='de'?'Löschen':'Delete'):key==='ENTER'?(lang==='de'?'Eingabe':'Enter'):'';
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
    renderGrid();
    if(reduced()){revealed=row+1;renderGrid();done();return}
    const result=feedback(guesses[row]);
    revealing=true;revealingRow=row;
    const step=260;
    for(let c=0;c<5;c++){
      const t=tileAt(row,c);
      setTimeout(()=>{
        t.classList.add('flip-out');sfx('flip');
        setTimeout(()=>{t.classList.remove('flip-out');t.classList.add(result[c],'flip-in');setTimeout(()=>t.classList.remove('flip-in'),280)},220);
      },c*step);
    }
    setTimeout(()=>{revealing=false;revealingRow=-1;revealed=row+1;renderGrid();done();const q=inputQueue.splice(0);q.forEach(k=>input(k))},4*step+520);
  }
  function bounceRow(row){
    if(reduced())return;
    for(let c=0;c<5;c++){const t=tileAt(row,c);setTimeout(()=>{t.classList.add('jump');setTimeout(()=>t.classList.remove('jump'),720)},c*110)}
  }
  function showDailyResult(solved,recorded){
    $('#dailyResultSummary').textContent=recorded?(solved?'Heute geschafft in '+recorded.attempts+' von 6 Versuchen.':'Heute nicht gelöst.'):(solved?'Geschafft in '+guesses.length+' von 6 Versuchen.':'Nicht gelöst · '+answer+' war das Wort.');
    $('#friendsList').innerHTML='<div class="notice">Freundesergebnisse werden geladen…</div>';
    $('#friendsPanel').classList.remove('hidden');$('#showResultsBtn').classList.remove('hidden');
    loadFriends();$('#closeResults').focus();
  }
  async function submitDailyResult(solved){
    if(resultSent)return;resultSent=true;
    const account=window.SpioniroAccount;
    if(!account?.getUsername?.()||!account?.getCode?.())return;
    try{
      await SpioniroRoomNet.rpc('wordle_daily_submit',{p_username:account.getUsername(),p_code:account.getCode(),p_day:day(),p_language:lang,p_attempts:solved?guesses.length:7,p_solved:solved});
      await loadFriends();
    }catch(_){}
  }
  async function loadFriends(){
    const list=$('#friendsList'),account=window.SpioniroAccount;
    if(!account?.getUsername?.()||!account?.getCode?.()){list.innerHTML='<div class="notice">Melde dich an, um die Versuche deiner Freunde zu sehen.</div>';return}
    try{
      const data=await SpioniroRoomNet.rpc('wordle_daily_friends',{p_username:account.getUsername(),p_code:account.getCode(),p_day:day(),p_language:lang});
      const entries=Array.isArray(data)?data:(data?[data]:[]);
      entries.sort((a,b)=>Number(b.solved)-Number(a.solved)||Number(a.attempts)-Number(b.attempts)||String(a.display_name).localeCompare(String(b.display_name),'de'));
      list.innerHTML=entries.length?entries.map((item,index)=>'<div class="friend-result"><span class="friend-rank">'+(index+1)+'.</span><span class="friend-name"'+(window.SpioniroPlayerIdentity?.profileAttrs(item)||'')+'>'+escapeHtml(item.display_name)+(item.is_me?' · Du':'')+'</span><b>'+(item.solved?item.attempts+'/6':'–')+'</b><span class="friend-crown" aria-label="'+(index===0&&item.solved?'Erster Platz':'')+'">'+(index===0&&item.solved?'👑':'')+'</span></div>').join(''):'<div class="notice">Noch kein Freund hat heute gespielt.</div>';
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
  document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||event.altKey)return;if(event.target&&/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName))return;if(!$('#friendsPanel').classList.contains('hidden')){if(event.key==='Escape')closeResults();return}if(!$('#settingsPanel').classList.contains('hidden')){if(event.key==='Escape')closeSettings();return}if(event.key==='Enter'){event.preventDefault();input('ENTER')}else if(event.key==='Backspace'){event.preventDefault();input('BACK')}else{const k=normalize(event.key);if(/^[A-Z]$/.test(k)&&event.key.length===1){event.preventDefault();input(k)}}});
  $('#settingsBtn').onclick=()=>{$('#settingsPanel').classList.remove('hidden');$('#settingsBtn').setAttribute('aria-expanded','true');$('#closeSettings').focus()};
  $('#closeSettings').onclick=closeSettings;
  $('#settingsCloseBtn').onclick=closeSettings;
  $('#settingsPanel').onclick=event=>{if(event.target===$('#settingsPanel'))closeSettings()};
  $('#closeResults').onclick=closeResults;
  $('#showResultsBtn').onclick=()=>{$('#friendsPanel').classList.remove('hidden');loadFriends();$('#closeResults').focus()};
  $('#freeplayBtn').onclick=()=>{mode='practice';load()};
  $('#language').onchange=event=>{lang=event.target.value==='en'?'en':'de';localStorage.setItem('sp-wordle-lang',lang);mode='daily';closeSettings();load()};
  $('#practiceModeBtn').onclick=()=>{mode='practice';closeSettings();load()};
  $('#dailyModeBtn').onclick=()=>{mode='daily';closeSettings();load()};
  $('#newBtn').onclick=load;
  render();load();
})();
