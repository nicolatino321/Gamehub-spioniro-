(function(){
  'use strict';
  const $=id=>document.getElementById(id);const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt=d=>d?new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'medium'}).format(new Date(d)):'–';
  const fromNow=d=>{const ms=Date.now()-new Date(d).getTime();if(ms<60000)return'gerade eben';if(ms<3600000)return`${Math.floor(ms/60000)} Min.`;if(ms<86400000)return`${Math.floor(ms/3600000)} Std.`;return`${Math.floor(ms/86400000)} Tg.`};
  const env=window.ENV||window.__SPIONIRO_ENV__||{};const db=window.supabase?.createClient(env.SUPABASE_URL||window.SUPABASE_URL,env.SUPABASE_PUBLISHABLE_KEY||window.SUPABASE_PUBLISHABLE_KEY);
  const TOKEN_KEY='spioniroAdminConsoleToken';let token=sessionStorage.getItem(TOKEN_KEY)||'';let data=null;let currentView='accounts';let refreshTimer=0;let keepAliveTimer=0;let keepAliveRequest=null;let latestSecretCode='';let latestSecretLabel='';let rewardDraft=null;let secretFormDirty=false;let secretBusy=false;
  function toast(message,bad=false){const e=$('toast');e.textContent=message;e.style.color=bad?'var(--red)':'var(--green)';e.classList.remove('hidden');clearTimeout(e._t);e._t=setTimeout(()=>e.classList.add('hidden'),3500)}
  function account(){return window.SpioniroAccount}function ensureDev(){const a=account();return a?.isLoggedIn?.()&&a?.getSnapshot?.()?.role==='dev'}
  async function rpc(name,args){if(!db)throw new Error('Supabase nicht erreichbar');const{data,error}=await db.rpc(name,args);if(error)throw error;return data}
  function localInput(date){const d=new Date(date);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
  function showAccess(msg=''){clearInterval(refreshTimer);clearInterval(keepAliveTimer);refreshTimer=0;keepAliveTimer=0;$('console').classList.add('hidden');$('accessPanel').classList.remove('hidden');$('logoutBtn').classList.add('hidden');$('actorPill').textContent=ensureDev()?`Dev: ${account().getUsername()}`:'Developer-Login erforderlich';$('accessError').textContent=msg}
  function isAdminSessionError(error){return /Admin-Sitzung.*(?:abgelaufen|fehlt|ung(?:u|ü)ltig)/i.test(error?.message||'')}
  function expireAdminSession(){token='';sessionStorage.removeItem(TOKEN_KEY);showAccess('Admin-Sitzung ist abgelaufen. Bitte erneut mit dem Admin-Schlüssel anmelden.')}
  function handleAdminError(error){if(!isAdminSessionError(error))return false;expireAdminSession();return true}
  async function keepSessionAlive(){
    if(!token||!ensureDev())return false;
    if(keepAliveRequest)return keepAliveRequest;
    keepAliveRequest=rpc('admin_console_dashboard',{p_token:token}).then(()=>true).catch(error=>{if(handleAdminError(error))return false;throw error}).finally(()=>{keepAliveRequest=null});
    return keepAliveRequest;
  }
  function startAdminTimers(){
    if(!refreshTimer)refreshTimer=setInterval(()=>{const active=document.activeElement;const editingReward=currentView==='rewards'&&(rewardDraft||active?.closest?.('#view-rewards'));const editingSecret=currentView==='secret-codes'&&(secretFormDirty||secretBusy||active?.closest?.('#view-secret-codes'));const editingAccount=currentView==='accounts'&&active?.closest?.('#view-accounts');if(document.visibilityState==='visible'&&!editingReward&&!editingSecret&&!editingAccount)load()},15000);
    if(!keepAliveTimer)keepAliveTimer=setInterval(()=>{if(document.visibilityState==='visible')keepSessionAlive().catch(()=>{})},5*60*1000);
  }
  async function load(){if(!token)return showAccess();if(!ensureDev())return showAccess('Bitte zuerst im Hub mit einem Developer-Account anmelden.');try{data=await rpc('admin_console_dashboard',{p_token:token});try{const accounts=await rpc('admin_console_accounts',{p_token:token});if(accounts?.accounts){data.accounts=accounts.accounts;data.generated_at=accounts.generated_at;data.stats={...data.stats,online_accounts:accounts.accounts.filter(a=>a.is_online).length}}}catch(e){if(handleAdminError(e))return;data.account_info_error='Erweiterte Accountdaten konnten nicht geladen werden: '+(e.message||'Unbekannter Fehler')}try{const secretData=await rpc('admin_console_secret_codes',{p_token:token});data.secret_codes=secretData?.codes||[]}catch(_){data.secret_codes=[]}try{const rewardData=await rpc('admin_console_rewards',{p_token:token});data.rewards=rewardData?.rewards||[]}catch(_){data.rewards=[]}try{const avatarData=await rpc('admin_console_custom_avatars',{p_token:token});data.custom_avatars=Array.isArray(avatarData)?avatarData:[]}catch(_){data.custom_avatars=null}try{data.feedback=await rpc('admin_console_feedback_list',{p_token:token,p_limit:300})}catch(e){if(handleAdminError(e))return;data.feedback=null}try{data.overview=await rpc('admin_console_overview',{p_token:token})}catch(e){if(handleAdminError(e))return;data.overview=null}try{data.lobbies=await rpc('admin_console_lobbies',{p_token:token,p_game:null,p_limit:400})}catch(e){if(handleAdminError(e))return;data.lobbies=null}$('accessPanel').classList.add('hidden');$('console').classList.remove('hidden');$('logoutBtn').classList.remove('hidden');$('actorPill').textContent=`Admin: ${data.actor}`;render();startAdminTimers()}catch(e){if(!handleAdminError(e)){sessionStorage.removeItem(TOKEN_KEY);token='';showAccess(e.message||'Sitzung abgelaufen')}}}
  function render(){renderStats();renderAccounts();renderLobbies();renderTournaments();renderRewards();renderSecretCodes();renderAvatars();renderFeedback();renderAudit();switchView(currentView)}
  function renderStats(){const s=data.stats||{};const open=(data.overview&&data.overview.open_lobbies)||{};const total=Object.values(open).reduce((a,n)=>a+Number(n||0),0);const top=Object.entries(open).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([g,n])=>`${gameName(g)} ${n}`).join(' · ');const items=[['Accounts',s.accounts,''],['Gerade online',s.online_accounts,''],['Gesperrt',s.locked_accounts,''],['Offene Lobbys',total,top||'alle Spiele']];$('stats').innerHTML=items.map(([k,v,sub])=>`<div class="stat"><b>${Number(v||0)}</b><span>${k}</span>${sub?`<small class="meta" style="display:block">${esc(sub)}</small>`:''}</div>`).join('')}
  function renderAccounts(){window.SpioniroAdminAccounts.render(data,{rpc,token,reload:load,toast,handleError:handleAdminError,setLock,modal,closeModal})}
  function renderTournaments(){const now=Date.now(),start=new Date(now+60000),end=new Date(now+16*60000);const cards=(data.tournaments||[]).map(t=>`<article class="card"><div class="row"><h3 class="grow">${esc(t.title)}</h3><span class="pill">${esc(t.status)}</span></div><p><b>${esc(t.prize_label)}</b></p><div class="kv"><span>Start</span><b>${esc(fmt(t.starts_at))}</b><span>Ende</span><b>${esc(fmt(t.ends_at))}</b><span>Teilnehmer</span><b>${Number(t.entries||0)}</b><span>Seed</span><b class="code">${esc(t.seed)}</b><span>Strecke</span><b>D${esc(t.difficulty)} · L${esc(t.track_length)} · ${esc(t.laps)} Runden</b></div>${new Date(t.ends_at)<=new Date()&&t.status!=='resolved'?`<button class="btn" data-resolve="${esc(t.id)}">Gewinner auflösen</button>`:''}</article>`).join('');$('view-tournaments').innerHTML=`<div class="panel" style="margin-bottom:14px"><h2 style="margin-top:0">Turbo-Rush-Turnier erstellen</h2><div class="form-grid"><div class="wide"><label>Titel</label><input id="tourTitle" value="15-Minuten Turbo Rush"></div><div><label>Gewinn</label><input id="tourPrize" value="5 € Gutschein"></div><div><label>Runden</label><select id="tourLaps"><option value="1">1</option><option value="3" selected>3</option><option value="5">5</option></select></div><div><label>Start (lokal)</label><input id="tourStart" type="datetime-local" value="${localInput(start)}"></div><div><label>Ende (lokal)</label><input id="tourEnd" type="datetime-local" value="${localInput(end)}"></div><div><label>Schwierigkeit</label><select id="tourDifficulty"><option value="1">Mittel</option><option value="2" selected>Schwer</option><option value="3">Extrem</option></select></div><div><label>Streckenlänge</label><select id="tourLength"><option value="0">Kurz</option><option value="1" selected>Mittellang</option><option value="2">Lang</option><option value="3">Extrem lang</option></select></div></div><button class="btn" id="createTour" style="margin-top:14px">Turnier erstellen</button><p class="note">Zeiten werden in Berlin angezeigt. Der schnellste gültige Lauf gewinnt erst nach dem Turnierende.</p></div><div class="cards">${cards||'<div class="panel empty">Noch keine Turniere.</div>'}</div>`;$('createTour').onclick=createTournament;document.querySelectorAll('[data-resolve]').forEach(b=>b.onclick=()=>resolveTournament(b.dataset.resolve))}
  function renderRewards(){const rows=data.rewards||[];const draft=rewardDraft||{target:'',title:'Amazon-Gutschein',description:'',code:'',url:''};const accountOptions=(data.accounts||[]).map(a=>`<option value="${esc(a.username)}">${esc(a.display_name)}</option>`).join('');const cards=rows.map(r=>{const done=Number(r.confirmation_count)>=2;return`<article class="card"><div class="row"><h3 class="grow">${esc(r.title)}</h3><span class="pill">${done?'Eingelöst':`${Number(r.confirmation_count||0)}/2 bestätigt`}</span></div><div class="kv"><span>Empfänger</span><b>${esc(r.display_name)} <span class="code meta">@${esc(r.username)}</span></b><span>Code</span><b>${r.has_code?'Hinterlegt':'–'}</b><span>Link</span><b>${r.reward_url?'Hinterlegt':'–'}</b><span>Vergeben</span><b>${esc(fmt(r.created_at))}</b>${r.redeemed_at?`<span>Eingelöst</span><b>${esc(fmt(r.redeemed_at))}</b>`:''}</div></article>`}).join('');$('view-rewards').innerHTML=`<div class="panel" style="margin-bottom:14px"><h2 style="margin-top:0">Persönliche Belohnung vergeben</h2><div class="form-grid"><div><label>Username</label><input id="rewardTarget" list="rewardAccounts" placeholder="username" autocomplete="off" value="${esc(draft.target)}"><datalist id="rewardAccounts">${accountOptions}</datalist></div><div><label>Titel</label><input id="rewardTitle" value="${esc(draft.title)}"></div><div class="wide"><label>Kurze Beschreibung</label><input id="rewardDescription" maxlength="500" placeholder="Danke fürs Mitmachen!" value="${esc(draft.description)}"></div><div><label>Gutschein- oder Belohnungscode</label><input id="rewardCode" class="code" maxlength="200" placeholder="ABCD-EFGH-IJKL" value="${esc(draft.code)}"></div><div><label>HTTPS-Link (optional)</label><input id="rewardUrl" type="url" maxlength="500" placeholder="https://…" value="${esc(draft.url)}"></div></div><button class="btn" id="grantReward" style="margin-top:14px">Belohnung vergeben</button><p class="note">Der Empfänger muss seinen Login-Code jedes Mal erneut eingeben, bevor Code oder Link angezeigt werden.</p></div><div class="cards">${cards||'<div class="panel empty">Noch keine Belohnungen vergeben.</div>'}</div>`;const saveDraft=()=>{rewardDraft={target:$('rewardTarget').value,title:$('rewardTitle').value,description:$('rewardDescription').value,code:$('rewardCode').value,url:$('rewardUrl').value}};['rewardTarget','rewardTitle','rewardDescription','rewardCode','rewardUrl'].forEach(id=>$(id).oninput=saveDraft);$('grantReward').onclick=grantReward}
  function renderSecretCodes(){
    const rows=data.secret_codes||[];
    const latest=latestSecretCode?`<div class="panel" style="margin-bottom:14px;border-color:var(--green)"><h3 style="margin-top:0">Code erstellt – nur jetzt vollständig sichtbar</h3><div class="row wrap"><input id="latestSecretCode" class="code grow" readonly value="${esc(latestSecretCode)}"><button class="btn" id="copySecretCode">Kopieren</button></div><p class="note">${esc(latestSecretLabel)} · Danach wird nur noch das Ende des Codes angezeigt.</p></div>`:'';
    const cards=rows.map(c=>{
      const reward=c.reward||{};
      const expired=c.expires_at&&new Date(c.expires_at)<=new Date();
      const status=!c.active?'Deaktiviert':expired?'Abgelaufen':c.redemption_count>=c.max_redemptions?'Aufgebraucht':'Aktiv';
      return`<article class="card"><div class="row"><h3 class="grow">${esc(c.label)}</h3><span class="pill">${esc(status)}</span></div><div class="kv"><span>Code</span><b class="code">••••-${esc(c.code_hint)}</b><span>Extra</span><b class="code">${esc(reward.entitlement_key||'–')}</b><span>Spiel / Art</span><b>${esc(reward.game||'global')} · ${esc({ball_skin:'Minigolf-Ball',avatar:'Profilbild'}[reward.kind]||reward.kind||'extra')}</b>${reward.skin?`<span>Ball</span><b><i style="display:inline-block;width:14px;height:14px;border-radius:50%;vertical-align:-2px;background:${esc(reward.skin.base)};border:3px solid ${esc(reward.skin.accent||reward.skin.base)}"></i> ${esc(reward.skin.name||'')} · ${esc(reward.skin.pattern||'')}</b>`:''}<span>Nutzungen</span><b>${Number(c.redemption_count||0)} / ${Number(c.max_redemptions||0)}</b><span>Ablauf</span><b>${esc(c.expires_at?fmt(c.expires_at):'Kein Ablauf')}</b>${reward.has_asset?`<span>Bild</span><b>Privat hinterlegt</b>`:''}</div><button class="btn ${c.active?'danger':'secondary'} small" data-secret-toggle="${esc(c.id)}" data-secret-active="${!c.active}">${c.active?'Deaktivieren':'Aktivieren'}</button></article>`;
    }).join('');
    $('view-secret-codes').innerHTML=`${latest}<div class="panel" style="margin-bottom:14px"><h2 style="margin-top:0">Secret-Code erstellen</h2><div class="secret-layout"><div class="secret-form"><div class="form-grid"><div class="wide"><label for="secretPreset">Belohnungs-Vorlage</label><select id="secretPreset"><option value="custom">Eigene Belohnung</option><option value="background">Privater Hintergrund</option><option value="suika67">Suika: 67-Früchte</option><option value="ball">Minigolf: eigener Ball</option><option value="avatar">Eigenes Profilbild</option></select></div><div class="wide"><label for="secretLabel">Bezeichnung</label><input id="secretLabel" maxlength="80" placeholder="Name der Belohnung"></div><div><label for="secretKey">Freischaltungs-Schlüssel</label><input id="secretKey" class="code" maxlength="80" placeholder="z. B. background.name"></div><div><label>Eigener Code (optional)</label><input id="secretCustom" class="code" maxlength="39" placeholder="Wird sonst erzeugt"></div><div class="generic-only"><label>Spiel</label><select id="secretGame"><option value="global">Global</option><option value="suika">Suika</option><option value="uno">UNO</option><option value="turborush">Turbo Rush</option><option value="memory">Memory</option></select></div><div class="generic-only"><label>Art</label><select id="secretKind"><option value="background">Privater Hintergrund</option><option value="cosmetic">Kosmetik</option><option value="skin">Skin</option><option value="badge">Badge</option><option value="image_skin">Bild-Skin</option></select></div><div class="wide generic-only"><label for="secretAssetFile">Privates Bild (nur für Bild-Belohnungen; PNG, JPG oder WebP; maximal 5 MB)</label><input id="secretAssetFile" type="file" accept="image/png,image/jpeg,image/webp"></div><div class="wide ball-only hidden"><div class="form-grid"><div><label for="ballName">Name des Balls</label><input id="ballName" maxlength="24" placeholder="z. B. Lila Blitz"></div><div><label for="ballPattern">Muster</label><select id="ballPattern">${PATTERNS.map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select></div><div><label for="ballBase">Grundfarbe</label><input id="ballBase" type="color" value="#9b6bff"></div><div><label for="ballAccent">Akzentfarbe (für Muster)</label><input id="ballAccent" type="color" value="#ffd23f"></div><div class="wide"><label for="ballDecal">Bild als Aufdruck (optional, PNG/JPG/WebP – wird vorne auf den Ball gedruckt)</label><input id="ballDecal" type="file" accept="image/png,image/jpeg,image/webp"></div></div></div><div class="wide avatar-only hidden"><label for="avatarFile">Profilbild (PNG/JPG/WebP – wird rund auf 256 × 256 zugeschnitten)</label><input id="avatarFile" type="file" accept="image/png,image/jpeg,image/webp"></div><div><label>Maximale Nutzungen</label><input id="secretUses" type="number" min="1" max="100000" value="1"></div><div><label>Ablauf (optional, lokal)</label><input id="secretExpiry" type="datetime-local"></div></div><button class="btn" id="createSecretCode" style="margin-top:14px">Code erstellen</button><p class="note">Kosmetik wird direkt freigeschaltet. Private Bilder bleiben im geschützten Speicher. Eigene Bälle und Profilbilder sind für alle Mitspieler sichtbar.</p></div><aside class="secret-preview" id="secretPreview"></aside></div></div><div class="cards">${cards||'<div class="panel empty">Noch keine Secret-Codes.</div>'}</div>`;
    $('createSecretCode').onclick=createSecretCode;
    $('secretPreset').onchange=()=>{
      const preset=$('secretPreset').value;
      if(preset==='suika67'){
        $('secretLabel').value='67-Früchte';$('secretKey').value='suika.fruits.67';$('secretGame').value='suika';$('secretKind').value='cosmetic';$('secretAssetFile').value='';
      }else if(preset==='ball'){
        if(!/^minigolf\.ball\./.test($('secretKey').value))$('secretKey').value='minigolf.ball.';$('secretKey').focus();
      }else if(preset==='avatar'){
        if(!/^avatar\./.test($('secretKey').value))$('secretKey').value='avatar.';$('secretKey').focus();
      }else if(preset==='background'){
        if(!/^background\./.test($('secretKey').value))$('secretKey').value='background.';$('secretGame').value='global';$('secretKind').value='background';$('secretKey').focus();
      }
      secretFormDirty=true;syncSecretForm();
    };
    syncSecretForm();
    $('ballDecal').onchange=async e=>{try{decalUrl=await prepareImage(e.target.files[0],'contain')}catch(err){decalUrl='';toast(err.message,true)}schedulePreview()};
    $('avatarFile').onchange=async e=>{try{avatarUrl=await prepareImage(e.target.files[0],'cover')}catch(err){avatarUrl='';toast(err.message,true)}schedulePreview()};
    // Eingaben merken: der 15-s-Refresh darf das Formular (inkl. gewählter Datei) nicht überschreiben
    $('view-secret-codes').querySelectorAll('.form-grid input,.form-grid select').forEach(el=>{el.addEventListener('input',()=>{secretFormDirty=true;schedulePreview()});el.addEventListener('change',()=>{secretFormDirty=true;schedulePreview()})});
    if($('copySecretCode'))$('copySecretCode').onclick=async()=>{await navigator.clipboard.writeText(latestSecretCode);toast('Code kopiert')};
    document.querySelectorAll('[data-secret-toggle]').forEach(b=>b.onclick=()=>setSecretCodeActive(b.dataset.secretToggle,b.dataset.secretActive==='true'));
  }
  // Selbst gemalte Profilbilder: Vorschau + Löschen (Moderation). null = Migration fehlt.
  function renderAvatars(){const rows=data.custom_avatars;const view=$('view-avatars');if(rows===null){view.innerHTML='<div class="panel empty">Profilbilder sind auf dem Server noch nicht eingerichtet (Migration 20261106130000_custom_avatars.sql).</div>';return}
    const safeImg=u=>/^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(String(u||''))?u:'';
    view.innerHTML=rows.length?`<div class="table-wrap"><table><thead><tr><th>Bild</th><th>Account</th><th>Stand</th><th>Größe</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr><td><img src="${esc(safeImg(r.data_url))}" alt="Profilbild von ${esc(r.username)}" width="64" height="64" style="border-radius:50%;border:2px solid var(--line,#444);background:#fff;display:block"></td><td><b>${esc(r.display_name||r.username)}</b><br><span class="code">@${esc(r.username)}</span>${r.active?'':' <span class="pill">nicht aktiv</span>'}</td><td>${esc(fmt(r.updated_at))}<br><span class="code">v${Number(r.version)||0}</span></td><td>${Math.round((Number(r.bytes)||0)/1024)} KB</td><td><button class="btn danger" data-avatar-delete="${esc(r.username)}">Löschen</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="panel empty">Noch keine selbst gemalten Profilbilder.</div>';
    view.querySelectorAll('[data-avatar-delete]').forEach(b=>b.onclick=()=>deleteAvatar(b.dataset.avatarDelete));
  }
  async function deleteAvatar(username){if(!confirm(`Profilbild von @${username} wirklich löschen? Der Account bekommt wieder einen Standard-Avatar.`))return;try{await rpc('admin_console_delete_custom_avatar',{p_token:token,p_target_username:username});toast('Profilbild gelöscht');await load()}catch(e){toast(e.message,true)}}
  // Feedback von der Startseite (anonym, Name nur wenn der Absender es wollte). null = Migration fehlt.
  const FB_KIND={idea:'Idee',bug:'Fehler',other:'Sonstiges'};let fbFilter='new';
  function renderFeedback(){
    const f=data.feedback,view=$('view-feedback'),tab=document.querySelector('[data-view="feedback"]');
    if(f===null||f===undefined){tab.textContent='Feedback';view.innerHTML='<div class="panel empty">Feedback ist auf dem Server noch nicht eingerichtet (Migration 20261123120000_feedback.sql).</div>';return}
    const n=Number(f.new_count)||0;tab.textContent='Feedback'+(n?` (${n})`:'');
    const rows=(f.items||[]).filter(r=>fbFilter==='all'||r.status==='new');
    view.innerHTML=`<div class="toolbar"><button class="btn small ${fbFilter==='new'?'':'secondary'}" data-fb-filter="new">Neu (${n})</button><button class="btn small ${fbFilter==='all'?'':'secondary'}" data-fb-filter="all">Alle (${Number(f.total)||0})</button></div>`+(rows.length?rows.map(r=>`<article class="card" style="margin-bottom:10px"><div class="row"><span class="pill">${esc(FB_KIND[r.kind]||r.kind)}</span><span class="pill">${esc(fmt(r.created_at))}</span><span class="pill">${r.author_name?esc(r.author_name):'Anonym'}</span><span class="spacer grow"></span>${r.status==='new'?'<span class="pill" style="color:var(--green)">neu</span>':r.status==='done'?'<span class="pill">erledigt</span>':'<span class="pill">gelesen</span>'}</div><p style="white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0">${esc(r.message)}</p><div class="row wrap">${r.status!=='read'?`<button class="btn secondary small" data-fb-set="read" data-id="${r.id}">Gelesen</button>`:''}${r.status!=='done'?`<button class="btn secondary small" data-fb-set="done" data-id="${r.id}">Erledigt</button>`:''}${r.status!=='new'?`<button class="btn secondary small" data-fb-set="new" data-id="${r.id}">Wieder neu</button>`:''}<button class="btn danger small" data-fb-del="${r.id}">Löschen</button></div></article>`).join(''):`<div class="panel empty">${fbFilter==='new'?'Keine neuen Nachrichten.':'Noch kein Feedback eingegangen.'}</div>`);
    view.querySelectorAll('[data-fb-filter]').forEach(b=>b.onclick=()=>{fbFilter=b.dataset.fbFilter;renderFeedback()});
    view.querySelectorAll('[data-fb-set]').forEach(b=>b.onclick=()=>fbSet(+b.dataset.id,b.dataset.fbSet));
    view.querySelectorAll('[data-fb-del]').forEach(b=>b.onclick=()=>fbDelete(+b.dataset.fbDel));
  }
  async function fbSet(id,status){try{await rpc('admin_console_feedback_set',{p_token:token,p_id:id,p_status:status});await load()}catch(e){if(!handleAdminError(e))toast(e.message,true)}}
  async function fbDelete(id){if(!confirm('Diese Nachricht endgültig löschen?'))return;try{await rpc('admin_console_feedback_delete',{p_token:token,p_id:id});toast('Gelöscht');await load()}catch(e){if(!handleAdminError(e))toast(e.message,true)}}
  function renderAudit(){const rows=data.audit||[];$('view-audit').innerHTML=`<div class="table-wrap"><table><thead><tr><th>Zeit</th><th>Admin</th><th>Ziel</th><th>Aktion</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(fmt(r.created_at))}</td><td class="code">${esc(r.admin_username)}</td><td class="code">${esc(r.target_username)}</td><td>${esc(r.action)}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">Kein Protokoll.</td></tr>'}</tbody></table></div>`}
  function switchView(name){currentView=name;document.querySelectorAll('.view').forEach(v=>v.classList.toggle('hidden',v.id!==`view-${name}`));document.querySelectorAll('.tab').forEach(t=>t.classList.toggle('active',t.dataset.view===name))}
  async function setLock(username,locked){if(!confirm(`${username} wirklich ${locked?'sperren':'entsperren'}?`))return;try{await rpc('admin_console_set_account_lock',{p_token:token,p_target_username:username,p_locked:locked});toast(locked?'Account gesperrt':'Account entsperrt');await load()}catch(e){toast(e.message,true)}}
  async function closeLobby(kind,code){if(!confirm(`Lobby ${code} wirklich schließen? Alle Spieler werden getrennt.`))return;try{await rpc('admin_console_close_lobby',{p_token:token,p_kind:kind,p_code:code});toast('Lobby geschlossen');await load()}catch(e){toast(e.message,true)}}
  async function createTournament(){try{const start=new Date($('tourStart').value),end=new Date($('tourEnd').value);if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime()))throw new Error('Start und Ende fehlen');await rpc('admin_console_create_tournament',{p_token:token,p_title:$('tourTitle').value,p_prize_label:$('tourPrize').value,p_starts_at:start.toISOString(),p_ends_at:end.toISOString(),p_difficulty:+$('tourDifficulty').value,p_track_length:+$('tourLength').value,p_track_type:'classic',p_obstacle_count:10,p_laps:+$('tourLaps').value});toast('Turnier erstellt');await load()}catch(e){toast(e.message,true)}}
  async function resolveTournament(id){if(!confirm('Gewinner jetzt endgültig feststellen?'))return;try{const r=await rpc('admin_console_resolve_tournament',{p_token:token,p_tournament_id:id});toast(r?.display_name?`Gewinner: ${r.display_name}`:'Turnier ohne Teilnehmer beendet');await load()}catch(e){toast(e.message,true)}}
  async function grantReward(){try{const result=await rpc('admin_console_grant_reward',{p_token:token,p_target_username:$('rewardTarget').value,p_title:$('rewardTitle').value,p_description:$('rewardDescription').value||null,p_reward_code:$('rewardCode').value||null,p_reward_url:$('rewardUrl').value||null});rewardDraft=null;toast(`Belohnung an ${result.display_name||result.username} vergeben`);await load()}catch(e){toast(e.message,true)}}
  async function fileToBase64(file){
    const bytes=new Uint8Array(await file.arrayBuffer());
    let binary='';
    for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(binary);
  }
  async function uploadSecretAsset(file){
    if(!file) return null;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Bitte PNG, JPG oder WebP auswählen');
    if(file.size>5*1024*1024)throw new Error('Das Bild darf höchstens 5 MB groß sein');
    const apiBase=env.SUPABASE_URL||window.SUPABASE_URL||'';
    const functionsBase=env.SUPABASE_FUNCTIONS_URL||(apiBase?apiBase.replace(/\/$/,'')+'/functions/v1':'');
    if(!functionsBase)throw new Error('Privater Bilddienst ist nicht konfiguriert');
    const response=await fetch(functionsBase.replace(/\/$/,'')+'/secret-assets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'upload',admin_token:token,file_name:file.name,mime_type:file.type,data_base64:await fileToBase64(file)})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok){
      const rawMessage=String(result?.error||result?.msg||'');
      if(isAdminSessionError({message:rawMessage})){
        const sessionIsValid=await keepSessionAlive().catch(()=>false);
        if(sessionIsValid)throw new Error('Der Bilddienst ist mit einem anderen Supabase-Projekt verbunden. Bitte den aktuellen Bilddienst bereitstellen.');
      }
      if(response.status>=500||/worker boot error|entrypoint/i.test(rawMessage))throw new Error('Der private Bilddienst ist noch nicht bereitgestellt.');
      throw new Error(rawMessage||'Bild konnte nicht privat gespeichert werden');
    }
    if(!result?.asset_path)throw new Error(result?.error||'Bild konnte nicht privat gespeichert werden');
    return result.asset_path;
  }
  function syncSecretForm(){
    const preset=$('secretPreset')?.value,special=preset==='ball'||preset==='avatar';
    document.querySelectorAll('#view-secret-codes .generic-only').forEach(el=>el.classList.toggle('hidden',special));
    document.querySelectorAll('#view-secret-codes .ball-only').forEach(el=>el.classList.toggle('hidden',preset!=='ball'));
    document.querySelectorAll('#view-secret-codes .avatar-only').forEach(el=>el.classList.toggle('hidden',preset!=='avatar'));
    schedulePreview();
  }
  async function createSecretCode(){
    const preset=$('secretPreset')?.value;
    if(preset==='ball')return createRewardCode('ball_skin');
    if(preset==='avatar')return createRewardCode('avatar');
    const button=$('createSecretCode');
    try{
      const expiry=$('secretExpiry').value?new Date($('secretExpiry').value):null;
      if(expiry&&!Number.isFinite(expiry.getTime()))throw new Error('Ablaufzeit ist ungültig');
      // Alle Werte VOR dem ersten await lesen: Während des Uploads darf nichts mehr aus dem DOM kommen.
      const form={label:$('secretLabel').value.trim(),key:$('secretKey').value.trim(),kind:$('secretKind').value,game:$('secretGame').value,uses:+$('secretUses').value,custom:$('secretCustom').value.trim()||null};
      const kind=form.kind;
      const file=$('secretAssetFile').files?.[0]||null;
      if(!form.label)throw new Error('Gib eine Bezeichnung ein');
      if(!/^[a-z0-9][a-z0-9._-]{2,79}$/i.test(form.key))throw new Error('Freischaltungs-Schlüssel: 3–80 Zeichen (a–z, 0–9, Punkt, Bindestrich, Unterstrich)');
      if(kind==='background'&&!file)throw new Error('Wähle das private Hintergrundbild aus');
      secretBusy=true;
      button.disabled=true;button.textContent=file?'Bild wird privat hochgeladen…':'Code wird erstellt…';
      if(!await keepSessionAlive())return;
      const assetPath=await uploadSecretAsset(file);
      const result=await rpc('admin_console_create_secret_code',{p_token:token,p_label:form.label,p_entitlement_key:form.key,p_kind:kind,p_game:form.game,p_asset_path:assetPath,p_max_redemptions:form.uses,p_expires_at:expiry?expiry.toISOString():null,p_custom_code:form.custom});
      latestSecretCode=result.secret_code;latestSecretLabel=result.label;secretFormDirty=false;secretBusy=false;toast('Secret-Code erstellt');await load();
    }catch(e){if(!handleAdminError(e))toast(e.message,true)}
    finally{secretBusy=false;if(button?.isConnected){button.disabled=false;button.textContent='Code erstellen'}}
  }
  // ── Fenster (Account-Details, Lobby-Details) ─────────────────────────────────
  let modalClose=null;
  function modal(html,onClose){const m=$('modal');$('modalBody').innerHTML=html;modalClose=onClose||null;m.classList.remove('hidden');document.body.classList.add('modal-open');$('modalX').focus({preventScroll:true});return $('modalBody')}
  function closeModal(){const m=$('modal');if(m.classList.contains('hidden'))return;m.classList.add('hidden');document.body.classList.remove('modal-open');$('modalBody').innerHTML='';const f=modalClose;modalClose=null;if(f)f()}
  $('modalX').onclick=closeModal;$('modal').addEventListener('click',e=>{if(e.target===$('modal'))closeModal()});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal').classList.contains('hidden'))closeModal()});

  // ── Lobbys: alle Spiele, offen + Archiv (30 Tage) ───────────────────────────
  const GAME_NAMES={turborush:'Turbo Rush',uno:'UNO',spioniro:'Imposter',chess:'Schach',battleships:'Schiffe versenken',billiard:'Billard',oiam:'One in a Million',poker:'Poker',minesweeper:'Minesweeper',minigolf:'Minigolf',memory:'Memory',draw:'Zeichnen & Raten','stille-post':'Bilderpost',tel:'Bilderpost',geo:'GeoGuessr',estimation:'Schätzfragen',connect4:'4 Gewinnt','connect-four':'4 Gewinnt',spy:'Imposter'};
  const CLOSE_KIND={turborush:'turborush',uno:'colorclash',spioniro:'party'};
  const gameName=g=>GAME_NAMES[g]||g;
  let lobbyGame='',lobbyStatus='open';
  function deepFind(o,key,depth=0){if(!o||typeof o!=='object'||depth>5)return undefined;if(Object.prototype.hasOwnProperty.call(o,key)&&o[key]!=null&&typeof o[key]!=='object')return o[key];for(const v of Object.values(o)){const r=deepFind(v,key,depth+1);if(r!==undefined)return r}return undefined}
  const playerNames=l=>(l.players||[]).map(p=>typeof p==='string'?p:(p&&(p.name||p.player_name||p.n||p.display_name)))||[];
  function renderLobbies(){
    const view=$('view-lobbies');const rows=data.lobbies;const counts=(data.overview&&data.overview.open_lobbies)||{};
    if(rows===null){view.innerHTML='<div class="panel empty">Das Lobby-Archiv ist erst nach dem Server-Update verfügbar (89_admin_konsole.sql).</div>';return}
    const total=Object.values(counts).reduce((a,n)=>a+Number(n||0),0);
    const games=Array.from(new Set([...Object.keys(counts),...rows.map(r=>r.game)])).sort((a,b)=>(counts[b]||0)-(counts[a]||0)||gameName(a).localeCompare(gameName(b),'de'));
    const shown=rows.filter(r=>(!lobbyGame||r.game===lobbyGame)&&(lobbyStatus==='all'||r.open));
    const chip=(g,label,n)=>`<button class="tab${lobbyGame===g?' active':''}" data-lobby-game="${esc(g)}">${esc(label)} <b>${n}</b></button>`;
    view.innerHTML=`<div class="toolbar wrap" style="flex-wrap:wrap"><nav class="tabs" style="margin:0;flex:1">${chip('','Alle Spiele',total)}${games.map(g=>chip(g,gameName(g),counts[g]||0)).join('')}</nav>
      <select id="lobbyStatus" style="width:auto"><option value="open"${lobbyStatus==='open'?' selected':''}>Nur offene</option><option value="all"${lobbyStatus==='all'?' selected':''}>Offen + Archiv (30 Tage)</option></select>
      <button class="btn secondary" id="refreshLobbies">Aktualisieren</button></div>
      <p class="note">Zahl = gerade offene Lobbys (in den letzten 15 Minuten aktiv). Klick auf „Ansehen“ zeigt Seed, Spieler, Einstellungen und den kompletten Stand.</p>
      <div class="table-wrap"><table><thead><tr><th>Spiel</th><th>Code</th><th>Status</th><th>Spieler</th><th>Seed</th><th>Phase</th><th>Erstellt · zuletzt aktiv</th><th></th></tr></thead><tbody>${shown.map(l=>{const names=playerNames(l).filter(Boolean);return`<tr>
        <td>${esc(gameName(l.game))}</td><td class="code">${esc(l.code||'–')}</td>
        <td class="${l.open?'live':''}">${l.open?'Offen':l.closed_at?'Geschlossen':'Inaktiv'}</td>
        <td>${names.length}${names.length?`<br><span class="meta">${esc(names.slice(0,4).join(', '))}${names.length>4?' …':''}</span>`:''}</td>
        <td class="code">${esc(l.seed??'–')}</td><td>${esc(l.phase||'–')}</td>
        <td>${esc(fmt(l.first_seen))}<br><span class="meta">vor ${esc(fromNow(l.last_seen))}</span></td>
        <td><button class="btn secondary small" data-lobby-open="${esc(l.game)}|${esc(l.ref)}">Ansehen</button></td></tr>`}).join('')||`<tr><td colspan="8" class="empty">${lobbyStatus==='open'?'Gerade keine offenen Lobbys.':'Keine Lobbys im Archiv.'}</td></tr>`}</tbody></table></div>`;
    view.querySelectorAll('[data-lobby-game]').forEach(b=>b.onclick=()=>{lobbyGame=b.dataset.lobbyGame;renderLobbies()});
    $('lobbyStatus').onchange=e=>{lobbyStatus=e.target.value;renderLobbies()};
    $('refreshLobbies').onclick=load;
    view.querySelectorAll('[data-lobby-open]').forEach(b=>b.onclick=()=>{const [g,...r]=b.dataset.lobbyOpen.split('|');openLobby(g,r.join('|'))});
  }
  async function openLobby(game,ref){
    const body=modal(`<p class="note">Lade Lobby …</p>`);
    try{
      const l=await rpc('admin_console_lobby',{p_token:token,p_game:game,p_ref:ref});
      const snap=l.snapshot||{},st=snap.state||{};const seed=deepFind(snap,'seed');
      const names=(Array.isArray(l.members)&&l.members.length?l.members:Array.isArray(st.players)?st.players:[]);
      const settings=st.settings||st.cfg||st.opts||snap.settings||null;
      const json=JSON.stringify(snap,null,2);
      body.innerHTML=`<h2 style="margin:0 40px 4px 0">${esc(gameName(game))} · <span class="code">${esc(l.code||'–')}</span></h2>
        <p class="meta">${l.open?'<b class="live">Offen</b>':l.closed_at?'Geschlossen '+esc(fmt(l.closed_at)):'Inaktiv'} · erstellt ${esc(fmt(l.first_seen))} · zuletzt aktiv ${esc(fmt(l.last_seen))}</p>
        <div class="kv"><span>Seed</span><b class="code">${esc(seed??'–')}${seed!=null?` <button class="btn secondary small" id="copySeed">Kopieren</button>`:''}</b>
          <span>Phase</span><b>${esc(st.phase||st.status||'–')}</b><span>Spieler</span><b>${names.length}</b><span>Interne ID</span><b class="code">${esc(l.ref)}</b></div>
        ${names.length?`<h3>Spieler</h3><div class="table-wrap"><table style="min-width:0"><thead><tr><th>Name</th><th>ID</th><th>Zuletzt gesehen</th></tr></thead><tbody>${names.map(p=>`<tr><td>${esc(p.name||p.player_name||p.n||p)}${p.host||p.isHost?' <span class="pill">Host</span>':''}</td><td class="code meta">${esc(p.id||p.player_id||'–')}</td><td>${esc(p.last_seen?fmt(p.last_seen):'–')}</td></tr>`).join('')}</tbody></table></div>`:''}
        ${settings?`<h3>Einstellungen</h3><div class="kv">${Object.entries(settings).map(([k,v])=>`<span>${esc(k)}</span><b class="code">${esc(typeof v==='object'?JSON.stringify(v):v)}</b>`).join('')}</div>`:''}
        <div class="row wrap" style="margin:14px 0 8px"><h3 class="grow" style="margin:0">Kompletter Stand</h3><button class="btn secondary small" id="copyLobbyJson">JSON kopieren</button>${l.open&&CLOSE_KIND[game]?`<button class="btn danger small" id="closeLobbyBtn">Lobby schließen</button>`:''}</div>
        <pre class="json">${esc(json.length>200000?json.slice(0,200000)+'\n…':json)}</pre>`;
      if($('copySeed'))$('copySeed').onclick=async()=>{await navigator.clipboard.writeText(String(seed));toast('Seed kopiert')};
      $('copyLobbyJson').onclick=async()=>{await navigator.clipboard.writeText(json);toast('JSON kopiert')};
      if($('closeLobbyBtn'))$('closeLobbyBtn').onclick=async()=>{await closeLobby(CLOSE_KIND[game],l.code);closeModal()};
    }catch(e){if(!handleAdminError(e))body.innerHTML=`<p class="error">${esc(e.message)}</p>`}
  }

  // ── Secret-Codes: Vorschau, eigene Minigolf-Bälle (3D), Profilbilder ───────
  const PATTERNS=[['solid','Einfarbig'],['stripes','Streifen'],['bands','Bänder'],['dots','Punkte'],['check','Zielflagge'],['swirl','Wirbel'],['rainbow','Regenbogen'],['galaxy','Galaxie'],['lava','Lava'],['candy','Zuckerstange'],['gold','Gold']];
  let ballPreview=null,previewTimer=0,decalUrl='',avatarUrl='';
  function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('Laden fehlgeschlagen: '+src));document.head.appendChild(s)})}
  async function ballPreviewSetup(host){
    if(!window.THREE)await loadScript('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js');
    const M=await import('/games/minigolf/js/render/ballskins.js');
    const THREE=window.THREE,W=220,H=220;
    const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(2,devicePixelRatio||1));renderer.setSize(W,H);
    const scene=new THREE.Scene(),cam=new THREE.PerspectiveCamera(35,1,0.1,50);cam.position.set(0,0.4,3.1);cam.lookAt(0,0,0);
    scene.add(new THREE.HemisphereLight(0xffffff,0x40406a,0.85));const sun=new THREE.DirectionalLight(0xffffff,0.85);sun.position.set(-2,3,3);scene.add(sun);
    const mat=new THREE.MeshPhongMaterial({color:0xffffff,specular:0x9a9a9a,shininess:70,emissive:0xffffff,emissiveIntensity:0.08});
    const ball=new THREE.Mesh(new THREE.SphereGeometry(1,48,32),mat);scene.add(ball);
    let raf=0;const tick=()=>{if(!renderer.domElement.isConnected){cancelAnimationFrame(raf);ballPreview=null;return}ball.rotation.y+=0.012;ball.rotation.x=Math.sin(performance.now()/1800)*0.25;renderer.render(scene,cam);raf=requestAnimationFrame(tick)};
    host.innerHTML='';host.appendChild(renderer.domElement);tick();
    return{M,set(def){const key=M.customSkin(def,decalUrl||undefined,false);mat.map=M.golfBaseTexture(key);mat.needsUpdate=true;return key}};
  }
  function ballDef(){return{id:'vorschau',name:($('ballName')?.value||$('secretLabel')?.value||'Eigener Ball').slice(0,24),base:$('ballBase')?.value||'#ff5fa2',accent:$('ballAccent')?.value||'#ffffff',pattern:$('ballPattern')?.value||'solid'}}
  async function updatePreview(){
    const preset=$('secretPreset')?.value,host=$('secretPreview');if(!host)return;
    if(preset==='ball'){
      if(!ballPreview||!$('ballCanvas')?.firstChild){host.innerHTML=`<div class="pv-title">So sieht der Ball im Spiel aus</div><div id="ballCanvas" class="pv-ball">Lade 3D-Vorschau …</div><div class="pv-row"><img id="ballFlat" width="56" height="56" alt=""><span class="meta">So erscheint er in Lobby und Ballauswahl.<br>Der Name: <b id="ballFlatName"></b></span></div>`;try{ballPreview=await ballPreviewSetup($('ballCanvas'))}catch(e){$('ballCanvas').textContent='3D-Vorschau nicht verfügbar: '+e.message;return}}
      const key=ballPreview.set(ballDef());$('ballFlat').src=ballPreview.M.ballImage(key,56);$('ballFlatName').textContent=ballDef().name;
      setTimeout(()=>{if($('ballFlat')&&ballPreview)$('ballFlat').src=ballPreview.M.ballImage(key,56)},400);   // nach Laden des Aufdrucks
    }else if(preset==='avatar'){
      host.innerHTML=`<div class="pv-title">So sieht das Profilbild aus</div>${avatarUrl?`<div class="pv-avatars"><img src="${avatarUrl}" class="pv-av" style="width:120px;height:120px" alt=""><img src="${avatarUrl}" class="pv-av" style="width:56px;height:56px" alt=""><img src="${avatarUrl}" class="pv-av" style="width:30px;height:30px" alt=""></div><p class="meta">Groß im Profil, mittel in Lobbys, klein in Bestenlisten. Spieler wählen es nach dem Einlösen unter „Profilbild ändern“.</p>`:'<p class="meta">Bild auswählen – es wird rund zugeschnitten (256 × 256).</p>'}`;
    }else{
      const label=$('secretLabel')?.value||'Name der Belohnung',kind=$('secretKind')?.selectedOptions?.[0]?.textContent||'',game=$('secretGame')?.selectedOptions?.[0]?.textContent||'';
      const file=$('secretAssetFile')?.files?.[0];const img=file?URL.createObjectURL(file):'';
      host.innerHTML=`<div class="pv-title">So sieht der Spieler es nach dem Einlösen</div><div class="pv-card">${img?`<img src="${img}" alt="" class="pv-bg">`:''}<b>Freigeschaltet: ${esc(label)}</b><span class="meta">${esc(kind)} · ${esc(game)}</span><span class="meta">Erscheint unter Einstellungen → Extras.</span></div>`;
    }
  }
  function schedulePreview(){clearTimeout(previewTimer);previewTimer=setTimeout(()=>updatePreview().catch(()=>{}),120)}
  // Bild für Ball-Aufdruck (einpassen, transparent) bzw. Profilbild (rund zuschneiden): 256 px, WebP/PNG, ≤ 96 KB
  async function prepareImage(file,mode){
    if(!file)return'';
    if(!/^image\//.test(file.type))throw new Error('Bitte ein Bild auswählen');
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('Bild konnte nicht gelesen werden'));i.src=URL.createObjectURL(file)});
    for(const size of[256,224,192,160,128]){
      const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');
      if(mode==='cover'){const k=Math.max(size/img.width,size/img.height);x.drawImage(img,(size-img.width*k)/2,(size-img.height*k)/2,img.width*k,img.height*k)}
      else{const k=Math.min(size/img.width,size/img.height);x.drawImage(img,(size-img.width*k)/2,(size-img.height*k)/2,img.width*k,img.height*k)}
      for(const q of[0.9,0.8,0.7]){const url=c.toDataURL('image/webp',q);if(url.length*0.75<96000)return url;if(!url.startsWith('data:image/webp'))break}
      const png=c.toDataURL('image/png');if(png.length*0.75<96000)return png;
    }
    throw new Error('Bild ist zu groß – bitte ein einfacheres Bild wählen');
  }
  async function createRewardCode(kind){
    const button=$('createSecretCode');
    try{
      const expiry=$('secretExpiry').value?new Date($('secretExpiry').value):null;
      if(expiry&&!Number.isFinite(expiry.getTime()))throw new Error('Ablaufzeit ist ungültig');
      const label=$('secretLabel').value.trim();if(!label)throw new Error('Gib eine Bezeichnung ein');
      const key=$('secretKey').value.trim().toLowerCase();if(!/^[a-z0-9][a-z0-9._-]{2,79}$/.test(key))throw new Error('Freischaltungs-Schlüssel: 3–80 Zeichen (a–z, 0–9, Punkt, Bindestrich, Unterstrich)');
      const image=kind==='ball_skin'?decalUrl:avatarUrl;if(kind==='avatar'&&!image)throw new Error('Wähle das Profilbild aus');
      const def=ballDef();
      secretBusy=true;button.disabled=true;button.textContent='Code wird erstellt…';
      if(!await keepSessionAlive())return;
      const result=await rpc('admin_console_create_reward_code',{p_token:token,p_label:label,p_entitlement_key:key,p_kind:kind,p_reward:kind==='ball_skin'?{name:def.name,base:def.base,accent:def.accent,pattern:def.pattern}:{},p_image_base64:image||null,p_max_redemptions:+$('secretUses').value,p_expires_at:expiry?expiry.toISOString():null,p_custom_code:$('secretCustom').value.trim()||null});
      latestSecretCode=result.secret_code;latestSecretLabel=result.label;secretFormDirty=false;secretBusy=false;decalUrl='';avatarUrl='';toast('Secret-Code erstellt');await load();
    }catch(e){if(!handleAdminError(e))toast(e.message,true)}
    finally{secretBusy=false;if(button?.isConnected){button.disabled=false;button.textContent='Code erstellen'}}
  }
  async function setSecretCodeActive(id,active){if(!confirm(`Secret-Code wirklich ${active?'aktivieren':'deaktivieren'}?`))return;try{await rpc('admin_console_set_secret_code_active',{p_token:token,p_code_id:id,p_active:active});toast(active?'Code aktiviert':'Code deaktiviert');await load()}catch(e){toast(e.message,true)}}
  async function login(setup){const a=account();$('accessError').textContent='';if(!ensureDev())return showAccess('Bitte zuerst im Hub mit einem Developer-Account anmelden.');const key=$('adminKey').value;if(key.length<12)return $('accessError').textContent='Der Admin-Schlüssel braucht mindestens 12 Zeichen.';try{if(setup)await rpc('admin_console_setup_key',{p_admin_username:a.getUsername(),p_admin_code:a.getCode(),p_new_key:key});const r=await rpc('admin_console_login',{p_admin_username:a.getUsername(),p_admin_code:a.getCode(),p_key:key});if(!r?.ok)throw new Error(r?.message||'Anmeldung fehlgeschlagen');token=r.token;sessionStorage.setItem(TOKEN_KEY,token);$('adminKey').value='';await load()}catch(e){$('accessError').textContent=e.message||'Anmeldung fehlgeschlagen'}}
  $('loginBtn').onclick=()=>login(false);$('setupBtn').onclick=()=>login(true);$('adminKey').onkeydown=e=>{if(e.key==='Enter')login(false)};$('logoutBtn').onclick=async()=>{try{await rpc('admin_console_logout',{p_token:token})}catch(_){}token='';sessionStorage.removeItem(TOKEN_KEY);showAccess()};$('tabs').onclick=e=>{const b=e.target.closest('[data-view]');if(b)switchView(b.dataset.view)};
  setInterval(()=>{$('berlinClock').textContent=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(new Date())+' Berlin'},1000);
  let tries=0;const boot=setInterval(()=>{tries++;if(window.SpioniroAccount?.getSnapshot?.()||tries>30){clearInterval(boot);load()}},100);
})();
