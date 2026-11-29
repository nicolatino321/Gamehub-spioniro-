import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium, devices } from 'playwright';
const base=process.argv[2]||'http://127.0.0.1:3000',browser=await chromium.launch(),errors=[];
mkdirSync('test-artifacts/pencil-hint',{recursive:true});
const used='spioniro:pen-used:v1',dismissed='spioniro:pen-hint-dismissed:v1';
async function open(opts,init={}){
  const ctx=await browser.newContext({...opts,serviceWorkers:'block'});
  await ctx.addInitScript(({init,used})=>{if(init.mac){Object.defineProperty(navigator,'platform',{get:()=> 'MacIntel'});Object.defineProperty(navigator,'maxTouchPoints',{get:()=>5});}if(init.seen)sessionStorage.setItem(used,'1');if(init.reduced)localStorage.setItem('spCartoonPrefs',JSON.stringify({motion:'reduced'}));},{init,used});
  const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/games/stille-post/');await page.waitForFunction(()=>window.SpioniroPencilHint);return {ctx,page};
}
const pen=page=>page.evaluate(()=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'pen'})));
const gone=async page=>{await page.waitForTimeout(80);assert.equal(await page.locator('#pencilHint:visible').count(),0);};
try{
  const {ctx,page}=await open(devices['iPad (gen 7)']);await gone(page);
  for(const pointerType of ['touch','mouse'])await page.evaluate(pointerType=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType})),pointerType);
  await gone(page);
  const uncancelled=await page.evaluate(()=>{const input=document.createElement('input');input.id='phFocusTest';document.querySelector('#home').appendChild(input);input.focus();return input.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerType:'pen'}));});
  assert(uncancelled,'Stifthinweis verhindert normale Eingabe');await page.waitForSelector('#pencilHint:visible');assert.equal(await page.evaluate(()=>document.activeElement.id),'phFocusTest');
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),used),'1');assert.match(await page.locator('#pencilHint').textContent(),/Kritzeln/);
  assert.equal(await page.locator('#pencilHint').getAttribute('aria-modal'),null);
  await page.locator('#pencilHint .ph-how').click();assert(await page.locator('#pencilHintHelp').isVisible());
  assert.equal(await page.locator('#pencilHintHelp li').count(),3);assert.match(await page.locator('.ph-demo-switch').evaluate(el=>getComputedStyle(el).animationName),/ph-switch/);
  const box=await page.locator('#pencilHint').boundingBox(),vp=page.viewportSize();assert(box.x>=0&&box.y>=0&&box.x+box.width<=vp.width&&box.y+box.height<=vp.height);
  await page.screenshot({path:'test-artifacts/pencil-hint/ipad-help.png'});
  console.log('✓ iPad: erst nach Stiftnutzung, nicht nach Finger/Maus; keine Eingabe blockiert, kein Fokusdiebstahl; animierte Anleitung');
  await page.evaluate(()=>{document.querySelector('#home').classList.add('hidden');document.querySelector('#play').classList.remove('hidden');});await gone(page);
  await pen(page);await gone(page);
  await page.evaluate(()=>{document.querySelector('#play').classList.add('hidden');document.querySelector('#lobby').classList.remove('hidden');});await page.waitForSelector('#pencilHint:visible');
  await page.getByRole('button',{name:'Verstanden',exact:true}).click();await gone(page);assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),dismissed),'1');
  await page.reload();await page.waitForFunction(()=>window.SpioniroPencilHint);await gone(page);
  console.log('✓ Verschwindet bei Spielbeginn; bleibt nach Schließen und Reload für diese Sitzung geschlossen');
  await page.goto(base+'/');await page.waitForFunction(()=>window.SpioniroPencilHint);await gone(page);
  await page.locator('#hubSettingsBtn').click();await page.locator('.set-side [data-pane="aussehen"]').click();
  const pref=page.locator('input[data-pencil-hints]');assert(await pref.isChecked());await pref.uncheck();assert.equal(await page.evaluate(()=>SpioniroUI.prefs.pencilHints),false);
  await page.goto(base+'/games/stille-post/');await page.waitForFunction(()=>window.SpioniroPencilHint);await gone(page);
  await page.goto(base+'/');await page.waitForFunction(()=>window.SpioniroPencilHint);await page.locator('#hubSettingsBtn').click();await page.locator('.set-side [data-pane="aussehen"]').click();await page.locator('input[data-pencil-hints]').check();
  await page.goto(base+'/games/stille-post/');await page.waitForSelector('#pencilHint:visible');
  console.log('✓ Globale Einstellung gespeichert; erneutes Aktivieren gibt den Hinweis wieder frei; Stiftnutzung über Seitenwechsel gemerkt');
  await page.evaluate(()=>SpioniroUI.setPref('pencilHints',false));await gone(page);
  await page.evaluate(()=>SpioniroAccountUI.openSettings('spiel'));await page.waitForSelector('#saSettings.is-open');
  const gamePref=page.locator('#saSettings input[data-pencil-hints]');assert.equal(await gamePref.isChecked(),false);
  await gamePref.check();await gone(page); // Der Hinweis bleibt hinter den offenen Einstellungen geschlossen.
  await page.evaluate(()=>SpioniroAccountUI.closeSettings());await page.waitForSelector('#pencilHint:visible');
  console.log('✓ Gemeinsame Spieleinstellungen: gespeicherter Schalter korrekt, Hinweis erst nach Schließen wieder sichtbar');
  await ctx.close();
  const pc=await open({viewport:{width:1280,height:900}});await pen(pc.page);await gone(pc.page);await pc.ctx.close();console.log('✓ Kein Apple-Pencil-Hinweis auf Windows-/Desktop-Stifteingabe');
  const mac=await open({viewport:{width:1024,height:768},userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',hasTouch:true},{mac:true});await gone(mac.page);await pen(mac.page);await mac.page.waitForSelector('#pencilHint:visible');await mac.ctx.close();console.log('✓ iPad mit Desktop-Browserkennung erkannt; keine bloße Verbindungsbehauptung');
  const reduced=await open(devices['iPad (gen 7)'],{seen:true,reduced:true});await reduced.page.waitForSelector('#pencilHint:visible');await reduced.page.locator('#pencilHint .ph-how').click();
  assert.equal(await reduced.page.locator('#pencilHint').evaluate(el=>getComputedStyle(el).animationName),'none');assert.equal(await reduced.page.locator('.ph-demo-switch').evaluate(el=>getComputedStyle(el).animationName),'none');await reduced.ctx.close();console.log('✓ Globale reduzierte Animationen respektiert');
  const legacy=await open(devices['iPad (gen 7)']);await legacy.page.evaluate(()=>{const e=new Event('touchstart',{bubbles:true,cancelable:true});Object.defineProperty(e,'changedTouches',{value:[{touchType:'stylus'}]});document.body.dispatchEvent(e);});await legacy.page.waitForSelector('#pencilHint:visible');await legacy.ctx.close();console.log('✓ iPad-Stift-Erkennung über Touch-API als Fallback');
  const lobbies=await open(devices['iPad (gen 7)'],{seen:true});
  for(const game of ['draw','memory','uno','spioniro','estimation','connect-four','chess']){
    await lobbies.page.goto(base+'/games/'+game+'/');await lobbies.page.waitForSelector('#pencilHint:visible');
    if(game==='chess'){
      await lobbies.page.evaluate(()=>{document.querySelector('#menu').classList.remove('on');document.querySelector('#waitOverlay').classList.add('show');});await lobbies.page.waitForTimeout(50);
      assert(await lobbies.page.locator('#pencilHint').isVisible());
      const top=await lobbies.page.locator('#pencilHint .ph-close').evaluate(el=>{const r=el.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('#pencilHint')!==null;});assert(top,'Wartelobby verdeckt den Hinweis');
      await lobbies.page.evaluate(()=>document.querySelector('#waitOverlay').classList.remove('show'));await gone(lobbies.page);
    }
  }
  await lobbies.page.goto(base+'/games/blockboom/');await lobbies.page.waitForFunction(()=>window.SpioniroPencilHint);await gone(lobbies.page);
  await lobbies.page.goto(base+'/games/solitaire/');await lobbies.page.waitForSelector('#betaGuardOverlay');await gone(lobbies.page);await lobbies.ctx.close();
  console.log('✓ Vorhandene Mehrspieler-Menüs und Schach-Wartelobby; kein Hinweis in Solo-Spielen oder über einer Zugangssperre');
  assert.deepEqual(errors,[]);console.log('✓ Keine JavaScript-Fehler');
}finally{await browser.close();}
