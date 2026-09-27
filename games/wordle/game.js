(function(){
  'use strict';
  const $=s=>document.querySelector(s);
  const SOURCES={
    de:[{url:'https://raw.githubusercontent.com/darwinbecker/wordle/master/src/config/database/mysql_words.txt',format:'sql',solutionsUrl:'https://raw.githubusercontent.com/darwinbecker/wordle/master/src/config/Wordlist.ts'}],
    en:[{url:'https://raw.githubusercontent.com/tabatkins/wordle-list/main/words',format:'lines'}]
  };
  const rows={de:['QWERTZUIOP','ASDFGHJKL','YXCVBNM'],en:['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']};
  let lang=localStorage.getItem('sp-wordle-lang')==='en'?'en':'de';
  let mode='daily',words=[],solutions=[],answer='',guesses=[],current='',ended=false,resultSent=false;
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
    ended=false;resultSent=false;guesses=[];current='';answer='';
    $('#newBtn').classList.add('hidden');
    $('#showResultsBtn').classList.add('hidden');
    $('#dailyModeBtn').classList.toggle('hidden',mode==='daily');
    $('#practiceModeBtn').classList.toggle('hidden',mode==='practice');
    $('#status').textContent='Wort wird geladen…';
    $('#language').value=lang;
    $('#friendsPanel').classList.add('hidden');
    render();
    const cached=completedProgress();
    if(cached){answer=cached.answer;guesses=cached.guesses;ended=true;const solved=guesses.at(-1)===answer;$('#status').textContent=solved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.';render();showDailyResult(solved);submitDailyResult(solved);return}
    try{
      const [wordData,priorResult]=await Promise.all([fetchWords(),priorDailyResult()]);
      ({list:words,answerList:solutions}=wordData);
      const seed=mode==='daily'?hash(day()+lang):Math.floor(Math.random()*2147483647);
      answer=solutions[Math.abs(seed)%solutions.length];
      const dailySolved=restoreProgress();
      if(priorResult&&!ended){ended=true;guesses=[];$('#status').textContent='Daily heute bereits gespielt.';render();showDailyResult(!!priorResult.solved,priorResult);return}
      $('#status').textContent=ended?(dailySolved?'Geschafft in '+guesses.length+'/6!':'Gesucht war '+answer+'.'):'';
      if(mode==='daily'&&ended){showDailyResult(dailySolved);submitDailyResult(dailySolved)}
      render();
    }catch(_){
      $('#status').textContent='Die externe Wortdatenbank ist gerade nicht erreichbar.';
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
    if(ended||!answer)return;
    if(current.length!==5)return say(lang==='de'?'Bitte fünf Buchstaben eingeben.':'Enter five letters.');
    if(!words.includes(current))return say(lang==='de'?'Wort ist nicht in der Datenbank.':'Word is not in the database.');
    guesses.push(current);
    const won=current===answer;current='';
    if(won){ended=true;say(lang==='de'?'Geschafft in '+guesses.length+'/6!':'Solved in '+guesses.length+'/6!')}
    else if(guesses.length===6){ended=true;say((lang==='de'?'Gesucht war ':'The word was ')+answer+'.')}
    if(ended){
      if(mode==='practice'){$('#newBtn').textContent='Neues Random Wort';$('#newBtn').classList.remove('hidden')}
      else{showDailyResult(won);submitDailyResult(won)}
    }
    saveProgress();
    render();
  }
  function input(key){
    if(key==='ENTER')return submit();
    if(key==='BACK'){current=current.slice(0,-1);return render()}
    if(!ended&&/^[A-Z]$/.test(key)&&current.length<5){current+=key;render()}
  }
  function render(){
    const grid=$('#grid');grid.innerHTML='';
    for(let row=0;row<6;row++){
      const word=guesses[row]||(row===guesses.length?current:'');
      const result=guesses[row]?feedback(guesses[row]):[];
      for(let col=0;col<5;col++){const tile=document.createElement('div');tile.className='tile '+(result[col]||'');tile.textContent=word[col]||'';grid.append(tile)}
    }
    const states={};
    guesses.forEach(guess=>feedback(guess).forEach((state,index)=>{const rank={absent:1,present:2,correct:3};if(!states[guess[index]]||rank[state]>rank[states[guess[index]]])states[guess[index]]=state}));
    const keyboard=$('#keyboard');keyboard.innerHTML='';
    rows[lang].forEach((row,index)=>{
      const line=document.createElement('div');line.className='key-row';
      const keys=index===2?['ENTER',...row,'BACK']:[...row];
      keys.forEach(key=>{const button=document.createElement('button');button.className='key '+(key.length>1?'wide ':'')+(states[key]||'');button.textContent=key==='BACK'?'⌫':key;button.setAttribute('aria-label',key);button.onclick=()=>input(key);line.append(button)});
      keyboard.append(line);
    });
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
      list.innerHTML=entries.length?entries.map((item,index)=>'<div class="friend-result"><span class="friend-rank">'+(index+1)+'.</span><span class="friend-name">'+escapeHtml(item.display_name)+(item.is_me?' · Du':'')+'</span><b>'+(item.solved?item.attempts+'/6':'–')+'</b><span class="friend-crown" aria-label="'+(index===0&&item.solved?'Erster Platz':'')+'">'+(index===0&&item.solved?'👑':'')+'</span></div>').join(''):'<div class="notice">Noch kein Freund hat heute gespielt.</div>';
    }catch(_){list.innerHTML='<div class="notice">Freundesergebnisse sind nach dem Datenbank-Update verfügbar.</div>'}
  }
  function escapeHtml(value){return String(value||'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))}
  function say(text){$('#status').textContent=text}
  function closeResults(){$('#friendsPanel').classList.add('hidden');$('#showResultsBtn').focus()}
  function closeSettings(){$('#settingsPanel').classList.add('hidden');$('#settingsBtn').setAttribute('aria-expanded','false');$('#settingsBtn').focus()}
  document.addEventListener('keydown',event=>{if(!$('#friendsPanel').classList.contains('hidden')){if(event.key==='Escape')closeResults();return}if(!$('#settingsPanel').classList.contains('hidden')){if(event.key==='Escape')closeSettings();return}if(event.key==='Enter')input('ENTER');else if(event.key==='Backspace')input('BACK');else input(normalize(event.key))});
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
