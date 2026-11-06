// Lesbarkeit & Kopfzeilen: Kontrast (axe-core, WCAG AA 4,5:1) inkl. Einstellungs-/Info-
// Fenstern + abgeschnittene Kopfzeilen + Notch (Safe-Area-Emulation) für alle fertigen Spiele
// auf PC, iPad (hoch/quer/Pro) und Handy.
// Aufruf: node scripts/test-readability.mjs [baseUrl]   (Umgebung: ONLY=hub,uno  VPS=pc,handy  NOSTATES=1  SHOT=<ordner>)
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3001').replace(/\/$/, '');
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const outFile = process.env.OUT || 'test-artifacts/readability.json';
const AXE = readFileSync(axePath, 'utf8');
const CASINO = ['blackjack', 'roulette', 'plinko', 'mines', 'crash', 'tower', 'chicken', 'craps', 'horses', 'overunder', 'poker', 'wheel', 'keno'];
const PAGES = [['hub', '/'], ['spion', '/games/spioniro/'], ['uno', '/games/uno/'], ['wordle', '/games/wordle/'], ['memory', '/games/memory/'],
  ['turborush', '/games/turborush/'], ['suika', '/games/suika/'], ['chess', '/games/chess/'], ['casino', '/games/casino/'], ...CASINO.map(c => ['casino-' + c, '/games/casino/' + c + '/'])];
const VPS = [['pc', 1280, 800], ['ipad-hoch', 768, 1024], ['ipad-quer', 1024, 768], ['ipad-pro', 1366, 1024], ['handy', 390, 844]];
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const vpOnly = process.env.VPS ? process.env.VPS.split(',') : null;
const fakeSupabase = 'window.supabase={createClient:()=>({channel:()=>({on(){return this},subscribe(){return this},track:async()=>{},send:async()=>{},untrack(){}}),removeChannel(){},from:()=>({select(){return this},eq(){return this},order(){return this},limit:async()=>({data:[],error:null}),maybeSingle:async()=>({data:null,error:null})}),rpc:async()=>({data:[],error:null})})};';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
const result = {};
for (const [vn, w, h] of VPS) {
  if (vpOnly && !vpOnly.includes(vn)) continue;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: vn !== 'pc', serviceWorkers: 'block' });
  for (const [pn, path] of PAGES) {
    if (only && !only.includes(pn)) continue;
    const page = await ctx.newPage();
    const inset = vn === 'handy' ? 47 : (vn.startsWith('ipad') ? 24 : 0);
    if (inset) { try { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: inset, bottom: vn === 'handy' ? 34 : 20, left: 0, right: 0 } }); } catch (e) { console.log('safe-area emu n/a', e.message.slice(0, 80)); } }
    await page.route('https://cdn.jsdelivr.net/npm/@supabase/**', r => r.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
    await page.route('https://unpkg.com/@supabase/**', r => r.fulfill({ contentType: 'text/javascript', body: fakeSupabase }));
    try {
      await page.goto(base + path, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(1600);
      if (pn === 'chess') { try { await page.locator('#betaConfirm').click({ timeout: 1500 }); } catch (_) {} await page.waitForTimeout(400); }
      // Animationen anhalten (axe misst sonst Zwischenzustände)
      await page.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}' });
      await page.waitForTimeout(200);
      await page.addScriptTag({ content: AXE });
      const contrast = await page.evaluate(async () => {
        const r = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] }, resultTypes: ['violations'] });
        const v = r.violations[0];
        return v ? v.nodes.map(n => ({ sel: n.target.join(' '), html: n.html.slice(0, 140), msg: (n.any[0] && n.any[0].message || '').slice(0, 160), data: n.any[0] && n.any[0].data })) : [];
      });
      // Kopfzeile: Elemente im oberen Bereich, die über den Viewport ragen oder abgeschnitten sind
      await page.addStyleTag({ content: `:root{--audit-inset:${inset}}` });
      const header = await page.evaluate(() => {
        const out = [];
        const vw = document.documentElement.clientWidth;
        const hiddenAnc = el => !!el.closest('[aria-hidden="true"], .soc-panel:not(.open), .hidden, [hidden], .sa-overlay:not(.show)');
        const notch = Number(getComputedStyle(document.documentElement).getPropertyValue('--audit-inset')) || 0;
        const cand = [...document.querySelectorAll('header, .topbar, .top-bar, .app-header, .header, .hdr, .casino-topbar, .casino-header, [class*="topbar"], [class*="header"], nav')]
          .filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.height > 0 && r.top < 140 && cs.display !== 'none' && cs.visibility !== 'hidden' && !hiddenAnc(e); });
        for (const hdr of cand) {
          const hr = hdr.getBoundingClientRect();
          if (hr.top < -1) out.push({ el: hdr.className || hdr.tagName, issue: 'oben abgeschnitten', top: Math.round(hr.top) });
          for (const c of hdr.querySelectorAll('button, a, .icon-btn, .c-btn, span, div, h1, h2')) {
            const r = c.getBoundingClientRect(); const cs = getComputedStyle(c);
            if (!r.width || !r.height || cs.visibility === 'hidden' || cs.display === 'none' || hiddenAnc(c)) continue;
            if (notch && /^(BUTTON|A)$/.test(c.tagName) && r.top < notch - 1 && r.bottom > 0) out.push({ el: (c.id ? '#' + c.id : c.className || c.tagName).toString().slice(0, 60), issue: 'liegt in der Notch', top: Math.round(r.top), notch });
            if (r.right > vw + 1 || r.left < -1) out.push({ el: (c.id ? '#' + c.id : c.className || c.tagName).toString().slice(0, 60), issue: 'ragt aus dem Bild', l: Math.round(r.left), r: Math.round(r.right), vw });
            else if ((c.tagName === 'BUTTON' || c.tagName === 'A' || /title|name|label/i.test(c.className)) && c.scrollWidth > c.clientWidth + 2 && cs.overflow !== 'visible' && c.textContent.trim()) out.push({ el: (c.id ? '#' + c.id : c.className || c.tagName).toString().slice(0, 60), issue: 'Text abgeschnitten', text: c.textContent.trim().slice(0, 40) });
          }
        }
        const sw = document.documentElement.scrollWidth;
        if (sw > vw + 1) out.push({ el: 'document', issue: 'horizontaler Scroll', sw, vw });
        return out.slice(0, 12);
      });
      const extra = [];
      if (!process.env.NOSTATES && vn !== 'ipad-quer' && vn !== 'ipad-pro') {
        const triggers = ['#hubSettingsBtn', '#btnSettings', '#settingsBtn', '#btnInfo', '#rulesBtn', '#btnLeaderboard'];
        for (const t of triggers) {
          const el = page.locator(t).first();
          if (!(await el.count()) || !(await el.isVisible().catch(() => false))) continue;
          await el.click({ force: true, timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(500);
          const tabSel = '.is-open [data-pane], .show [data-tab], .open [data-tab], .visible [data-tab], :not(.hidden) > .tabs [data-tab], #settingsTabs [data-tab], #setTabs [data-tab], .overlay:not(.hidden) [data-tab]';
          const tabs = await page.locator(tabSel).evaluateAll(els => els.filter(e => e.offsetParent).map((e, i) => i)).catch(() => []);
          const runAxe = async label => {
            const v = await page.evaluate(async () => { const r = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] }, resultTypes: ['violations'] }); const x = r.violations[0]; return x ? x.nodes.map(n => ({ sel: n.target.join(' '), html: n.html.slice(0, 140), data: n.any[0] && n.any[0].data })) : []; });
            v.forEach(n => extra.push({ ...n, state: label }));
          };
          await runAxe(t);
          for (const i of tabs.slice(0, 6)) { await page.locator(tabSel).nth(i).click({ force: true, timeout: 1500 }).catch(() => {}); await page.waitForTimeout(300); await runAxe(t + ' tab' + i); }
          if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${pn}-${vn}-${t.replace('#', '')}.png` });
          await page.keyboard.press('Escape').catch(() => {});
          await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(1200);
          if (pn === 'chess') { try { await page.locator('#betaConfirm').click({ timeout: 1500 }); } catch (_) {} }
          await page.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}' });
          await page.addScriptTag({ content: AXE });
        }
      }
      const seen = new Set(contrast.map(c => c.sel));
      for (const e of extra) if (!seen.has(e.sel)) { seen.add(e.sel); contrast.push(e); }
      result[`${vn}|${pn}`] = { contrast, header };
      if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${pn}-${vn}.png` });
    } catch (e) { result[`${vn}|${pn}`] = { error: e.message.split('\n')[0] }; }
    await page.close();
  }
  await ctx.close();
}
await browser.close();
writeFileSync(outFile, JSON.stringify(result, null, 1));
let total = 0; const byPage = {};
for (const [k, v] of Object.entries(result)) {
  const n = (v.contrast || []).length; total += n;
  const [vn, pn] = k.split('|');
  byPage[pn] = byPage[pn] || {}; byPage[pn][vn] = (v.error ? 'ERR' : n) + ((v.header || []).length ? `/H${v.header.length}` : '');
}
const headerIssues = Object.values(result).reduce((n, v) => n + (v.header || []).length, 0);
const errors = Object.entries(result).filter(([, v]) => v.error).map(([k, v]) => k + ': ' + v.error);
console.table(byPage);
if (total || headerIssues || errors.length) {
  console.error(`FEHLER: ${total} Kontrast-Verstöße, ${headerIssues} Kopfzeilen-Probleme, ${errors.length} Ladefehler – Details in ${outFile}`);
  errors.forEach(e => console.error(' ', e));
  process.exit(1);
}
console.log('Lesbarkeit: WCAG-AA-Kontrast und Kopfzeilen (inkl. Notch) auf allen Seiten und Größen OK');
