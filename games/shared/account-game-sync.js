/* Own-account documents with optimistic concurrency, offline outbox and recoverable conflicts. */
(function () {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  function equal(a,b) {
    if(a===b)return true;
    if(a===null||b===null||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
    const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.prototype.hasOwnProperty.call(b,k)&&equal(a[k],b[k]));
  }
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function merge(remote, base, local, path = [], conflicts = []) {
    if (equal(local,base)) return remote;
    if (equal(remote,base) || equal(remote,local)) return local;
    if (object(remote) && object(local) && (object(base) || base === undefined)) {
      const result = Object.create(null);
      for (const key of new Set([...Object.keys(base || {}),...Object.keys(remote),...Object.keys(local)])) {
        const value = merge(remote[key],base?.[key],local[key],[...path,key],conflicts);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    conflicts.push(path.join('.')); return local;
  }
  function mergeSet(remote,base,local) {
    if (equal(local,base)) return remote;
    if (equal(remote,base)) return local;
    const id = value => JSON.stringify(value), removed = new Set(base.filter(v => !local.some(x => id(x)===id(v))).map(id));
    const result = remote.filter(v => !removed.has(id(v)));
    for (const value of local) if (!base.some(v=>id(v)===id(value)) && !result.some(v=>id(v)===id(value))) result.push(value);
    return result;
  }
  function create(config) {
    const prefix='sp-account-game:v1:'+config.game+':', memory=new Map(), volatile=new Set();
    const account=()=>window.SpioniroAccount, currentOwner=()=>account()?.getUsername?.()?.toLowerCase()||null;
    const key=user=>prefix+(user?'user:'+user:'guest');
    const read=k=>{if(volatile.has(k))return memory.get(k)||null;try{return localStorage.getItem(k);}catch(_){return memory.get(k)||null;}};
    const write=(k,v)=>{memory.set(k,v);try{localStorage.setItem(k,v);volatile.delete(k);}catch(_){volatile.add(k);}};
    const defaults=()=>copy(typeof config.defaults==='function'?config.defaults():config.defaults);
    let user=currentOwner(),box,busy=null,again=false,timer=0,applying=false,epoch=0,historyDialog=null;
    function readBox(owner) {
      try {const saved=JSON.parse(read(key(owner)));if(saved&&object(saved.state)&&object(saved.base)&&Number.isSafeInteger(saved.revision))return saved;}catch(_){}
      const state=defaults();return {state,base:copy(state),revision:0};
    }
    const save=()=>write(key(user),JSON.stringify(box));
    const different=(a,b)=>!equal(a,b);
    function apply() {applying=true;try{config.apply(copy(box.state));}finally{applying=false;}}
    function change(state) {
      if(applying)return;box.state=copy(state);save();clearTimeout(timer);timer=setTimeout(sync,350);
    }
    function history() {try{return JSON.parse(read(key(user)+':backups')||'[]');}catch(_){return [];}}
    function backup(state,label) {
      const list=history();if(list.some(v=>equal(v.state,state)))return;
      list.unshift({state:copy(state),label,at:Date.now()});write(key(user)+':backups',JSON.stringify(list.slice(0,6)));
      if(historyButton){historyButton.hidden=false;historyButton.style.display='';}
    }
    function combine(remote,base,local) {
      const conflicts=[];
      const state=config.merge?config.merge(copy(remote),copy(base),copy(local),conflicts):merge(remote,base,local,[],conflicts);
      if(conflicts.length){backup(local,'Mein vorheriger Stand');backup(remote,'Stand vom anderen Gerät');config.notice?.('Gleichzeitige Änderungen: Vorherige Stände sind in den Einstellungen gesichert.');}
      return state;
    }
    async function request(args,keepalive=false) {
      const e=window.ENV||{},url=e.SUPABASE_URL||window.SUPABASE_URL,k=e.SUPABASE_PUBLISHABLE_KEY||window.SUPABASE_PUBLISHABLE_KEY;
      if(!url||!k)throw Error('Offline');
      const body=JSON.stringify(args),options={method:'POST',headers:{apikey:k,Authorization:'Bearer '+k,'Content-Type':'application/json'},body};
      let timer;if(keepalive&&new Blob([body]).size<60000)options.keepalive=true;else{const abort=new AbortController();options.signal=abort.signal;timer=setTimeout(()=>abort.abort(),10000);}
      try{const response=await fetch(url.replace(/\/$/,'')+'/rest/v1/rpc/account_game_state_sync',options);if(!response.ok)throw Error('Synchronisierung nicht erreichbar');return await response.json();}finally{clearTimeout(timer);}
    }
    function sync(keepalive=false) {
      if(busy){again=true;return busy;}
      if(!user||!account()?.getCode?.()||config.ready?.()===false)return Promise.resolve(copy(box.state));
      const owner=user,token=epoch,code=account().getCode();
      busy=(async()=>{
        try{
          for(let attempt=0;attempt<4;attempt++){
            if(token!==epoch||currentOwner()!==owner)return;
            if(config.capture&&!applying){box.state=copy(config.capture());save();}
            const sent=copy(box.state),base=copy(box.base),dirty=different(sent,base);
            const reply=await request({p_username:owner,p_code:code,p_game:config.game,p_revision:box.revision,p_state:dirty?sent:null},keepalive===true);
            if(token!==epoch||currentOwner()!==owner)return;
            if(!reply||!Number.isSafeInteger(reply.revision)||reply.state!==null&&!object(reply.state))throw Error('Ungültiger Serverstand');
            const remote=reply.state||defaults(),latest=copy(box.state);
            const merged=combine(remote,reply.conflict?base:(dirty?sent:base),latest);
            box={state:merged,base:copy(remote),revision:reply.revision};save();
            if(different(latest,merged))apply();
            if(!different(box.state,box.base))break;
          }
        }catch(_){/* The local document and its acknowledged base remain available offline. */}
        return copy(box.state);
      })().finally(()=>{busy=null;if(again){again=false;clearTimeout(timer);timer=setTimeout(sync,50);}});
      return busy;
    }
    let historyButton=null;
    function showHistory() {
      historyDialog?.remove();const dialog=document.createElement('dialog'),owner=user;
      dialog.style.cssText='max-width:440px;width:calc(100% - 32px);max-height:80dvh;overflow:auto;padding:22px;border:3px solid #150f2b;border-radius:22px;background:#3d2f73;color:#fff7ea;';
      const title=document.createElement('h2');title.textContent='Gesicherte Stände';dialog.append(title);
      for(const item of history()){
        const button=document.createElement('button');button.className='btn';button.style.cssText='display:block;width:100%;margin:10px 0;white-space:normal;';
        button.textContent=item.label+' · '+new Date(item.at).toLocaleString('de-DE');
        button.onclick=()=>{if(user!==owner)return;backup(box.state,'Vor Wiederherstellung');change(item.state);apply();dialog.close();sync();};dialog.append(button);
      }
      const close=document.createElement('button');close.className='btn secondary';close.textContent='Schließen';close.onclick=()=>dialog.close();dialog.append(close);document.body.append(dialog);historyDialog=dialog;dialog.showModal();
    }
    function load(owner) {
      user=owner;box=readBox(owner);
      const marker=prefix+'legacy-owner';
      if(read(marker)===null){box.state=copy(config.initial);write(marker,owner||'(guest)');save();}
      if(owner){const guest=readBox(null);if(different(guest.state,guest.base)){box.state=combine(box.state,defaults(),guest.state);write(key(null),JSON.stringify({state:defaults(),base:defaults(),revision:0}));save();}}
      apply();if(historyButton){historyButton.hidden=!history().length;historyButton.style.display=history().length?'':'none';}
    }
    load(user);
    const mount=config.historyMount?document.querySelector(config.historyMount):null;
    if(mount){historyButton=document.createElement('button');historyButton.type='button';historyButton.className='btn secondary';historyButton.textContent='Gesicherte Stände ansehen';historyButton.hidden=!history().length;historyButton.style.display=history().length?'':'none';historyButton.onclick=showHistory;mount.append(historyButton);}
    account()?.onChange?.(()=>{
      const next=currentOwner();if(next!==user){config.beforeSwitch?.();epoch++;clearTimeout(timer);historyDialog?.close();load(next);}sync();
    });
    window.addEventListener('online',()=>sync());window.addEventListener('focus',()=>sync());
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
    window.addEventListener('storage',e=>{if(e.key===key(user)&&!busy){box=readBox(user);apply();sync();}});
    window.addEventListener('pagehide',()=>sync(true));
    setInterval(()=>{if(!document.hidden)sync();},8000);
    const api={change,sync,showHistory,get state(){return copy(box.state);},get owner(){return user;}};
    sync();return api;
  }
  window.AccountGameSync={create,merge,mergeSet,equal,copy};
})();
