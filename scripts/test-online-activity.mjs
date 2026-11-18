// Online-Aktivität im Freunde-Panel: Balkendiagramm nach Uhrzeit aus den echten Server-Daten (online_activity_overview).
// Prüft den Endpunkt (nur Summen), das Diagramm (24 Std / Ø Woche), Bedienung per Tippen, Lesbarkeit auf Desktop und Handy.
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-online-activity.mjs [--shots]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.env.SPIONIRO_TEST_URL || process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3100';
const SHOTS = process.argv.includes('--shots');
const OUT = 'test-artifacts/online';
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const errors = [];

try {
  for (const vp of [{ name: 'desktop', width: 1440, height: 900 }, { name: 'handy', width: 390, height: 844, touch: true }, { name: 'handy-quer', width: 844, height: 390, touch: true }]) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.touch, isMobile: !!vp.touch });
    await ctx.addInitScript(() => {
      // angemeldet simulieren: das Panel lädt die Aktivität nur für angemeldete Spieler (kein echtes Konto nötig, es werden nur Summen gelesen)
      const iv = setInterval(() => {
        const a = window.SpioniroAccount; if (!a) return;
        a.isLoggedIn = () => true; a.getUsername = () => 'testgast'; a.getCode = () => '0000';
        clearInterval(iv);
      }, 10);
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${vp.name}: ${e.message}`));
    const rpcs = [];
    page.on('request', r => { if (/online_activity_overview/.test(r.url())) rpcs.push(r.postData()); });
    await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
    await page.locator('.soc-launch').first().waitFor({ state: 'attached', timeout: 20000 });
    await page.waitForTimeout(1200);
    await page.evaluate(() => document.querySelector('.soc-launch').click());
    await page.locator('.soc-activity:not([hidden]) .soc-act-bar').first().waitFor({ timeout: 20000 });
    ok(rpcs.length >= 1 && (rpcs[0] === '{}' || rpcs[0] == null || rpcs[0] === ''), `${vp.name}: Es wird nur die Summen-Funktion ohne Zugangsdaten aufgerufen (${JSON.stringify(rpcs[0])})`);
    const box = page.locator('.soc-activity');
    ok(await box.isVisible() && /Online-Aktivität/.test(await box.textContent()), `${vp.name}: Aktivitätsübersicht im unteren Bereich des Online-Panels`);
    const inside = await page.evaluate(() => { const p = document.querySelector('.soc-panel').getBoundingClientRect(), a = document.querySelector('.soc-activity').getBoundingClientRect(); return { pb: p.bottom, ab: a.bottom, at: a.top, ph: p.height, vh: innerHeight }; });
    ok(inside.ab <= inside.pb + 1 && inside.at > inside.ph * 0.3, `${vp.name}: Diagramm sitzt unten im Panel (${Math.round(inside.at)}–${Math.round(inside.ab)})`);
    // 24 Balken, Beschriftung nach Uhrzeit
    ok(await page.locator('.soc-act-bar').count() === 24, `${vp.name}: 24 Balken (eine Stunde je Balken)`);
    const labels = await page.locator('.soc-act-bar span').allTextContents();
    ok(labels.filter(Boolean).length >= 4 && labels.filter(Boolean).every(l => /^\d\d$/.test(l)), `${vp.name}: Uhrzeit-Beschriftung (${labels.filter(Boolean).join(' ')})`);
    // Werte stammen aus dem Server (Vergleich mit dem Rohergebnis)
    const check = await page.evaluate(async () => {
      const env = window.ENV, r = await fetch(env.SUPABASE_URL + '/rest/v1/rpc/online_activity_overview', { method: 'POST', headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json();
      const map = new Map(d.hours.map(h => [h.t, h.n]));
      const nowH = Math.floor(d.now / 3600) * 3600; const exp = [];
      for (let i = 23; i >= 0; i--) { const t = nowH - i * 3600; exp.push(d.first_hour != null && t >= d.first_hour && map.has(t) ? map.get(t) : null); }
      const labels = [...document.querySelectorAll('.soc-act-bar')].map(b => b.getAttribute('aria-label'));
      const max = Math.max(3, ...exp.filter(v => v != null));
      const heights = [...document.querySelectorAll('.soc-act-bar i')].map(i => parseFloat(i.style.height));
      let bad = 0; exp.forEach((v, i) => { if (v == null) { if (!/noch keine Daten/.test(labels[i])) bad++; } else { if (!new RegExp(`${v} gleichzeitig`).test(labels[i])) bad++; if (Math.abs(heights[i] - Math.max(v > 0 ? 4 : 0, Math.round(v / max * 100))) > 1) bad++; } });
      return { bad, keys: Object.keys(d).sort().join(','), nonum: JSON.stringify(d).includes('username') || JSON.stringify(d).includes('account_id'), anyPos: exp.some(v => v > 0), first: d.first_hour };
    });
    ok(check.bad === 0, `${vp.name}: Balkenhöhen und Beschriftungen entsprechen den erfassten Werten (${check.bad} Abweichungen)`);
    ok(check.keys === 'first_hour,hours,now,online_now' && !check.nonum, `${vp.name}: Server liefert nur Summen, keine Namen oder IDs (${check.keys})`);
    // Zeiten vor der Erfassung werden nicht erfunden
    const none = await page.locator('.soc-act-bar.none').count();
    const noneOk = await page.evaluate(() => [...document.querySelectorAll('.soc-act-bar.none')].every(b => /noch keine Daten/.test(b.getAttribute('aria-label'))));
    ok(noneOk, `${vp.name}: Zeiten ohne Erfassung sind als „noch keine Daten“ markiert (${none} Balken), nichts erfunden`);
    ok(/erfasst seit \d\d\.\d\d\./.test(await page.locator('.soc-act-note').textContent()) || /Noch keine/.test(await page.locator('.soc-act-note').textContent()), `${vp.name}: Hinweis nennt den Beginn der Erfassung`);
    // Aktuelle Stunde hervorgehoben, Anzeige „Jetzt“
    ok(await page.locator('.soc-act-bar.now').count() === 1 && /Jetzt/.test(await page.locator('.soc-act-read').textContent()) && /gerade online/.test(await page.locator('.soc-act-read').textContent()), `${vp.name}: Aktuelle Stunde hervorgehoben, „gerade online“ angezeigt`);
    // Antippen eines Balkens zeigt Uhrzeit und Anzahl
    const bar = page.locator('.soc-act-bar').nth(10);
    if (vp.touch) await bar.tap(); else await bar.click();
    const rd = await page.locator('.soc-act-read').textContent();
    ok(/\d\d–\d\d Uhr/.test(rd) && (/gleichzeitig/.test(rd) || /noch keine Daten/.test(rd)), `${vp.name}: Antippen eines Balkens zeigt Uhrzeit und Anzahl (${rd.trim()})`);
    // Bedienbarkeit: Balken groß genug zum Antippen
    const bb = await bar.boundingBox();
    ok(bb.width >= (vp.touch ? 9 : 8) && bb.height >= 40, `${vp.name}: Balken sind tippbar (${Math.round(bb.width)} × ${Math.round(bb.height)} px)`);
    // Wochenprofil
    if (vp.touch) await page.locator('[data-act-range="week"]').tap(); else await page.locator('[data-act-range="week"]').click();
    ok(await page.locator('.soc-act-bar').count() === 24 && await page.locator('[data-act-range="week"].on').count() === 1, `${vp.name}: Wochenprofil (Ø je Uhrzeit) mit 24 Balken`);
    const wl = await page.locator('.soc-act-bar').nth(14).getAttribute('aria-label');
    ok(/14–15 Uhr/.test(wl), `${vp.name}: Wochenprofil beschriftet nach Uhrzeit (${wl})`);
    if (SHOTS) await page.screenshot({ path: `${OUT}/${vp.name}-woche.png` });
    if (vp.touch) await page.locator('[data-act-range="day"]').tap(); else await page.locator('[data-act-range="day"]').click();
    if (SHOTS) await page.screenshot({ path: `${OUT}/${vp.name}-24h.png` });
    // Kein Überlauf im Panel
    const ov = await page.evaluate(() => { const a = document.querySelector('.soc-activity'); const p = document.querySelector('.soc-panel'); return { aw: a.scrollWidth - a.clientWidth, pw: p.scrollWidth - p.clientWidth }; });
    ok(ov.aw <= 1 && ov.pw <= 1, `${vp.name}: Kein seitliches Überlaufen`);
    await ctx.close();
  }
  ok(errors.length === 0, 'Keine JS-Fehler:\n' + errors.join('\n'));
  console.log(`Online-Aktivität: ${checks} Prüfungen bestanden.`);
} catch (e) {
  console.error(e.message);
  if (errors.length) console.error('Fehler:\n' + errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
