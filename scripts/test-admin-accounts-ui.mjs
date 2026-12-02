import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/,'');
const browser = await chromium.launch({headless:true});
const errors = [];
function sdkStub(role) {
  window.__rpcCalls = [];
  const now = new Date().toISOString();
  const users = [
    {username:'admin_test',display_name:'Admin Test',role:'dev',is_online:true},
    {username:'verified_test',display_name:'Verified Test',role:'verified',is_online:false},
    {username:'player_test',display_name:'<img src=x onerror="window.__xss=true">',role:null,is_online:false},
  ].map((a,i) => ({...a,user_id:`11111111-1111-4111-8111-${String(i+1).padStart(12,'0')}`,avatar:'🦊',
    last_seen_at:i ? '2026-10-01T10:22:33Z' : now,created_at:'2026-09-01T08:00:00Z',highscore_count:2,
    balance_cents:123450,can_draw_avatar:!!a.role,can_access_alpha:a.role==='dev',presence_status:a.is_online?'IN_GAME':'OFFLINE',game_id:a.is_online?'sudoku':null}));
  const snap = {...users[0],role,highscores:{suika:4567}};
  const detail = username => ({...users.find(a=>a.username===username),highscores:{suika:4567,wordle:12},
    last_name_change_at:'2026-10-02T14:15:16Z',last_code_change_at:null,
    activity:[{started_at:'2026-10-31T12:00:00Z',last_seen_at:'2026-10-31T12:14:30Z',last_game_id:'sudoku'}],
    audit:[{admin_username:'admin_test',action:'set_role:verified',created_at:now}]});
  const rpc = async (name,args={}) => {
    window.__rpcCalls.push({name,args});
    let data=[];
    if(name==='account_login') data=[snap];
    if(name==='social_profile_get') data={...snap,settings:{}};
    if(name==='account_admin_list') data=users;
    if(name==='account_admin_overview'||name==='admin_console_accounts') data={accounts:users,generated_at:now};
    if(name==='account_admin_inspect'||name==='admin_console_account_detail') data=detail(args.p_target_username);
    if(name==='account_admin_set_role'||name==='admin_console_set_account_role') {
      const a=users.find(a=>a.username===args.p_target_username);
      a.role=args.p_role; a.can_draw_avatar=['dev','support','verified'].includes(a.role); a.can_access_alpha=['dev','support'].includes(a.role);
    }
    if(name==='admin_console_dashboard') data={actor:'admin_test',generated_at:now,stats:{accounts:users.length},accounts:users};
    if(name==='social_custom_avatar_set') data={avatar:`custom:${snap.user_id}:1`,version:1};
    return {data,error:null};
  };
  const chain = {on(){return this},subscribe(){return this},unsubscribe(){},track:async()=>{},send:async()=>{},untrack:async()=>{},
    select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[],error:null}),single:async()=>({data:null,error:null}),maybeSingle:async()=>({data:null,error:null})};
  window.supabase={createClient:()=>({rpc,channel:()=>Object.create(chain),removeChannel(){},from:()=>Object.create(chain)})};
}
async function context(role,width=1280) {
  const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  await ctx.addInitScript(()=>{
    localStorage.setItem('spioniroAccountUsername','admin_test');
    localStorage.setItem('spioniroAccountCode','A1B2');
    sessionStorage.setItem('spioniroAdminConsoleToken','admin-session-token');
  });
  await ctx.route('https://cdn.jsdelivr.net/**',route=>route.fulfill({contentType:'text/javascript',body:`(${sdkStub.toString()})(${JSON.stringify(role)})`}));
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  return {ctx,page};
}
try {
  for(const role of [null,'verified','support','dev']) {
    const {ctx,page}=await context(role);
    await page.goto(base+'/games/sudoku/');
    await page.waitForFunction(()=>window.SpioniroAccount?.getSnapshot());
    assert.equal(await page.evaluate(()=>window.SpioniroAccount.canDrawAvatar()),!!role,`${role}: Zeichenrecht falsch`);
    await page.evaluate(()=>window.SpioniroAccountUI.openSettings('profil'));
    await page.locator('#saSettings [data-sa-edit="avatar"]').click();
    await page.locator('#peCancel').waitFor();
    assert.equal(await page.locator('#peDraw').count(),role?1:0,`${role}: Mal-Button falsch`);
    if(role) {
      await page.locator('#peDraw').click();await page.locator('.sad-stage canvas').waitFor();
      assert.equal(await page.locator('.sad').isVisible(),true);
    } else {
      await page.addScriptTag({url:base+'/avatar-draw.js'});
      assert.equal(await page.evaluate(()=>window.SpioniroAvatarDraw.open()),false,'Spieler öffnet Werkzeug direkt');
      assert.match(await page.evaluate(async()=>{try{await window.SpioniroAccount.saveCustomAvatar('data:image/png;base64,AAAA');return ''}catch(e){return e.message}}),/Beta-Tester/);
      assert.equal(await page.evaluate(()=>window.__rpcCalls.filter(c=>c.name==='social_custom_avatar_set').length),0);
    }
    await page.goto(base+'/games/devarena/');
    if(role==='dev'||role==='support') await page.waitForFunction(()=>!document.querySelector('#gate')||getComputedStyle(document.querySelector('#gate')).display==='none');
    else {
      await page.waitForTimeout(5500);
      assert.equal(await page.locator('#grid').isVisible(),false,`${role}: Alpha-Bereich zugänglich`);
    }
    await page.goto(base+'/games/sudoku/');
    await page.waitForFunction(()=>window.SpioniroAccount?.getSnapshot());
    await page.addScriptTag({url:base+'/beta-guard.js'});
    assert.equal(await page.locator('#betaGuardOverlay').isVisible(),role!=='dev'&&role!=='support',`${role}: Alpha-Direktlink falsch geschützt`);
    await ctx.close();
  }
  console.log('✓ Rollen: Spieler gesperrt, Beta-Tester/Verifiziert/Admin dürfen zeichnen; Alpha nur für Verifiziert/Admin');

  for(const width of [390,1280]) {
    const {ctx,page}=await context('dev',width);
    page.on('dialog',d=>d.accept());
    await page.goto(base+'/games/sudoku/');
    await page.waitForFunction(()=>window.SpioniroAccountUI&&window.SpioniroAccount?.getSnapshot());
    await page.evaluate(()=>window.SpioniroAccountUI.openDev());
    await page.locator('#devReauthCode').fill('A1B2');await page.locator('#devReauthBtn').click();
    await page.locator('#devAccList [data-open-user]').first().waitFor();
    assert.match(await page.locator('#devAccList').textContent(),/01\.10\.26, 12:22:33/);
    await page.locator('#devAccSearch').fill('Verified');
    assert.equal(await page.locator('#devAccList [data-open-user]').count(),1);
    assert.equal(await page.evaluate(()=>window.__rpcCalls.filter(c=>c.name==='account_admin_overview').length),1,'Suche lädt alle Accounts erneut');
    await page.locator('[data-open-user="verified_test"]').click();
    await page.locator('[data-set-role="verified"]').waitFor();
    assert.match(await page.locator('#saBox').textContent(),/Aktivitätsphasen/);
    assert.match(await page.locator('#saBox').textContent(),/31\.10\.26, 13:14:30/);
    assert.ok(await page.locator('#saBox').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Schnellansicht läuft seitlich über');
    await page.locator('[data-set-role="support"]').click();
    await page.waitForFunction(()=>window.__rpcCalls.some(c=>c.name==='account_admin_set_role'&&c.args.p_role==='support'));
    await page.screenshot({path:`test-artifacts/admin-quick-${width}.png`});

    await page.goto(base+'/admin/');await page.locator('#console:not(.hidden)').waitFor();
    await page.locator('#accountSearch').fill('Verified');
    assert.equal(await page.locator('#accountRows tr').count(),1);
    assert.equal(await page.locator('#accountSearch').inputValue(),'Verified');
    await page.locator('#accountRows [data-account="verified_test"]').last().click();
    await page.locator('#accountRoleSave').waitFor();
    assert.match(await page.locator('#accountDetail').textContent(),/Aktivitätsphasen/);
    await page.locator('#accountRole').selectOption('support');
    await page.locator('#accountRoleSave').click();
    await page.waitForFunction(()=>window.__rpcCalls.some(c=>c.name==='admin_console_set_account_role'&&c.args.p_role==='support'));
    await page.waitForFunction(()=>document.querySelector('#accountRole')?.value==='support');
    assert.equal(await page.locator('#accountSearch').inputValue(),'Verified','Filter beim Speichern verloren');
    await page.locator('#accountDetailClose').click();
    await page.locator('#accountSearch').fill('player');
    assert.equal(await page.locator('#accountRows img').count(),0,'Name als HTML interpretiert');
    assert.equal(await page.evaluate(()=>!!window.__xss),false);
    await page.locator('#accountSearch').fill('');
    await page.locator('[data-account="verified_test"]').last().click();await page.locator('#accountRoleSave').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Admin-Konsole läuft seitlich über');
    await page.screenshot({path:`test-artifacts/admin-accounts-${width}.png`,fullPage:true});
    await ctx.close();
  }
  assert.deepEqual(errors,[],'Browserfehler');
  console.log('✓ Admin mobil/desktop: Suche, genaue Uhrzeiten, Aktivitätsphasen, Rollenvergabe, Filtererhalt und sichere Namen');
} finally {await browser.close()}
