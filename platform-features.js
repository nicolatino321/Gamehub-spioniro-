/** Shared optional features: monochrome theme and entitlement-gated backgrounds. */
(function(){
  'use strict';
  const root=document.documentElement;
  const BG_KEY='spioniroSecretBackground';
  const IS_HOME_PAGE=/^\/(?:index\.html)?$/i.test(location.pathname);
  let activeTimer=0;
  let activeBackgroundKey='';
  let restoreTimer=0;
  let restorePending=false;

  function setBlackTheme(){
    root.setAttribute('data-theme','black');
    window.__SPIONIRO_BLACK_REQUESTED__=true;
    try{
      localStorage.setItem('spyMode','dark');
      localStorage.setItem('spyFamily','black');
      localStorage.setItem('spyTheme','black');
    }catch(_){}
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content','#080808');
    document.querySelectorAll('[data-family]').forEach(b=>b.classList.toggle('active',b.dataset.family==='black'));
    document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('on',b.dataset.mode==='dark'));
  }
  function addBlackChoices(){
    const existing=document.querySelectorAll('[data-family="black"]');
    if(!existing.length){
      const groups=new Set();
      document.querySelectorAll('[data-family]').forEach(chip=>groups.add(chip.parentElement));
      groups.forEach(group=>{
        const b=document.createElement('button');
        b.type='button';
        b.className=(group.querySelector('[data-family]')?.className)||'theme-chip';
        b.dataset.family='black';
        b.innerHTML='<span class="theme-dot" style="background:linear-gradient(135deg,#080808 0 50%,#f5f5f1 50%)"></span>Black';
        group.appendChild(b);
      });
    }
    if(window.__SPIONIRO_BLACK_REQUESTED__)setBlackTheme();
  }
  document.addEventListener('click',e=>{
    const chip=e.target.closest&&e.target.closest('[data-family]');
    if(!chip)return;
    if(chip.dataset.family==='black'){
      e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();setBlackTheme();
    }else window.__SPIONIRO_BLACK_REQUESTED__=false;
  },true);

  function safeCssUrl(url){return 'url("'+String(url).replace(/["\\\n\r]/g,'')+'")';}
  function clearBackgroundVisual(){
    clearTimeout(activeTimer);
    clearTimeout(restoreTimer);
    root.style.setProperty('--secret-bg-image','none');
    root.style.setProperty('--secret-bg-opacity','0');
    root.classList.remove('secret-background-active');
  }
  function clearBackground(forget){
    clearBackgroundVisual();
    activeBackgroundKey='';
    if(forget){try{localStorage.removeItem(BG_KEY)}catch(_){}}
    window.dispatchEvent(new CustomEvent('spioniro:secret-background-change',{detail:{key:null}}));
  }
  function preloadBackground(url){
    return new Promise((resolve,reject)=>{
      const image=new Image();
      const timeout=setTimeout(()=>{image.src='';reject(new Error('Der private Hintergrund konnte nicht geladen werden.'))},12000);
      image.onload=()=>{clearTimeout(timeout);resolve()};
      image.onerror=()=>{clearTimeout(timeout);reject(new Error('Der private Hintergrund konnte nicht geladen werden.'))};
      image.src=url;
    });
  }
  async function activate(entitlementKey,persist){
    const api=window.SpioniroAccount;
    if(!api?.isLoggedIn?.())throw new Error('Melde dich zuerst an.');
    const key=String(entitlementKey||'').trim();
    if(!key)throw new Error('Hintergrund fehlt.');
    if(!IS_HOME_PAGE){
      clearBackgroundVisual();
      activeBackgroundKey=key;
      if(persist!==false){try{localStorage.setItem(BG_KEY,key)}catch(_){}}
      window.dispatchEvent(new CustomEvent('spioniro:secret-background-change',{detail:{key,homepageOnly:true}}));
      return {homepage_only:true};
    }
    const result=await api.getSecretAssetUrl(key);
    if(!result?.signed_url)throw new Error('Der private Hintergrund ist nicht verfügbar.');
    await preloadBackground(result.signed_url);
    root.style.setProperty('--secret-bg-image',safeCssUrl(result.signed_url));
    root.style.setProperty('--secret-bg-opacity','1');
    root.classList.add('secret-background-active');
    activeBackgroundKey=key;
    if(persist!==false){try{localStorage.setItem(BG_KEY,key)}catch(_){}}
    window.dispatchEvent(new CustomEvent('spioniro:secret-background-change',{detail:{key}}));
    clearTimeout(activeTimer);
    activeTimer=setTimeout(()=>activate(key,false).catch(()=>scheduleRestore()),70000);
    return result;
  }
  function scheduleRestore(){
    clearTimeout(restoreTimer);
    restoreTimer=setTimeout(restore,15000);
  }
  function restore(){
    let key='';try{key=localStorage.getItem(BG_KEY)||''}catch(_){}
    if(!key){clearBackground(false);return}
    if(!IS_HOME_PAGE){
      clearBackgroundVisual();
      activeBackgroundKey=key;
      return;
    }
    // account.js loads after this shared script. Keep the choice until the account is ready.
    if(!window.SpioniroAccount?.isLoggedIn?.())return;
    if(restorePending)return;
    restorePending=true;
    activate(key,false).catch(()=>scheduleRestore()).finally(()=>{restorePending=false});
  }
  function bindAccount(attempt){
    const api=window.SpioniroAccount;
    if(api?.onChange){
      api.onChange(snapshot=>snapshot?restore():clearBackground(false));
      return;
    }
    if((attempt||0)<80)setTimeout(()=>bindAccount((attempt||0)+1),100);
  }
  window.SpioniroSecretBackground={setActive:key=>activate(key,true),disable:()=>clearBackground(true),getActive:()=>activeBackgroundKey};
  window.addEventListener('spioniro:account',restore);
  window.addEventListener('spioniro:secret-reward',restore);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&root.classList.contains('secret-background-active'))restore()});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>{addBlackChoices();restore();bindAccount(0)});
  else{addBlackChoices();restore();bindAccount(0)}
})();
