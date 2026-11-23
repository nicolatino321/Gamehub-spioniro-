/**
 * Alpha-Spiele (Minigolf, Turbo Rush Evolution) in allen Bildschirmformaten durchklicken (Entwicklungswerkzeug).
 *   node scripts/serve-local.mjs 3100 &
 *   node scripts/alpha-ui-formats.mjs [http://127.0.0.1:3100] [minigolf,turborush-evolution] [formate,komma]
 * Je Format und Bildschirm ein Bild (test-artifacts/alpha-ui/) plus automatische Prüfung:
 * waagrechtes Überlaufen, Bedienelemente außerhalb des Bildes, sich überdeckende Bedienelemente,
 * abgeschnittene Beschriftungen, zu kleine Tasten auf Touch-Geräten, Seitenfehler.
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';

const base = (process.argv[2] || 'http://127.0.0.1:3100').replace(/\/$/, '');
const games = (process.argv[3] || 'minigolf,turborush-evolution').split(',');
const FORMATS = {
  'handy-hoch': { width: 390, height: 844, touch: true },
  'handy-klein': { width: 360, height: 640, touch: true },
  'handy-quer': { width: 844, height: 390, touch: true },
  'tablet-hoch': { width: 820, height: 1180, touch: true },
  'pc': { width: 1366, height: 768, touch: false },
};
const formats = (process.argv[4] || Object.keys(FORMATS).join(',')).split(',');
const out = 'test-artifacts/alpha-ui';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const findings = [];
const shots = [];

/** Prüft den sichtbaren Bildschirm (läuft im Browser). */
function audit(touch) {
  const W = innerWidth, H = innerHeight, res = [];
  const vis = el => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false;
    for (let p = el; p; p = p.parentElement) { if (p.hidden) return false; const c = getComputedStyle(p); if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity === 0) return false; }
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  };
  const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '')) + (el.textContent ? ' „' + el.textContent.trim().replace(/\s+/g, ' ').slice(0, 24) + '“' : '');
  if (document.documentElement.scrollWidth > W + 1) res.push(`waagrechter Überlauf ${document.documentElement.scrollWidth} > ${W}`);
  // Bedienelemente
  const ctrls = [...document.querySelectorAll('button, a[href], input, select, [role="button"], .lp, label.seg, [data-r]')].filter(vis);
  // in einem scrollbaren Bereich liegende Elemente dürfen außerhalb liegen (man kann hinscrollen)
  const inScroller = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); if (/(auto|scroll)/.test(c.overflowY + c.overflowX) && (p.scrollHeight > p.clientHeight + 2 || p.scrollWidth > p.clientWidth + 2)) return true; } return false; };
  // Großflächige Ebenen (Dialoge, Menüs) decken absichtlich ab: Was darunter liegt, wird nicht geprüft
  const big = el => { const r = el.getBoundingClientRect(); return r.width * r.height > W * H * 0.3; };
  const topAt = (x, y) => { let t = document.elementFromPoint(x, y); return t; };
  const reachable = el => { const r = el.getBoundingClientRect(); const t = topAt(Math.min(W - 1, Math.max(0, r.left + r.width / 2)), Math.min(H - 1, Math.max(0, r.top + r.height / 2))); if (!t) return false; if (el.contains(t) || t.contains(el)) return true; for (let p = t; p; p = p.parentElement) if (big(p) && !p.contains(el)) return false; return true; };
  for (const el of ctrls) {
    const r = el.getBoundingClientRect();
    const fullyOut = r.left >= W || r.right <= 0 || r.top >= H || r.bottom <= 0;   // eingeklapptes Seitenpanel o. ä.
    if (!fullyOut && (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1) && !inScroller(el)) res.push(`abgeschnitten am Rand: ${name(el)} [${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}]`);
    if (touch && (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') && (r.width < 30 || r.height < 30) && r.width * r.height > 0) res.push(`kleine Taste ${Math.round(r.width)}×${Math.round(r.height)}: ${name(el)}`);
    // abgeschnittene Beschriftung
    if ((el.tagName === 'BUTTON' || el.tagName === 'A') && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== 'visible') res.push(`abgeschnitten: ${name(el)} (${el.scrollWidth}>${el.clientWidth})`);
  }
  // Überdeckung: Bedienelemente und schwebende Anzeigen (fixed/absolute) untereinander
  const floaters = [...document.querySelectorAll('body *')].filter(el => { const p = getComputedStyle(el).position; return (p === 'fixed' || p === 'absolute') && vis(el) && el.children.length < 40 && (el.textContent.trim() || el.tagName === 'BUTTON' || el.tagName === 'CANVAS'); });
  // Nur kleine Elemente (Tasten, Anzeigen) gegeneinander; große Ebenen sind Dialoge/Hintergründe
  const items = [...new Set([...ctrls, ...floaters])].filter(el => el.id !== 'glc' && !big(el) && reachable(el));
  const rects = items.map(el => ({ el, r: el.getBoundingClientRect() }));
  const seen = new Set();
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const A = rects[i], B = rects[j];
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    const ix = Math.min(A.r.right, B.r.right) - Math.max(A.r.left, B.r.left), iy = Math.min(A.r.bottom, B.r.bottom) - Math.max(A.r.top, B.r.top);
    if (ix <= 2 || iy <= 2) continue;
    // Treffertest in der Mitte der Schnittfläche: Welches liegt oben?
    const cx = Math.max(A.r.left, B.r.left) + ix / 2, cy = Math.max(A.r.top, B.r.top) + iy / 2;
    const topEl = document.elementFromPoint(cx, cy);
    if (!topEl) continue;
    const upper = A.el.contains(topEl) ? A : B.el.contains(topEl) ? B : null;
    if (!upper) continue;
    const lower = upper === A ? B : A;
    // gemeldet wird, wenn von der unteren Anzeige/Taste ein spürbarer Teil verdeckt ist
    if (ix * iy < lower.r.width * lower.r.height * 0.12) continue;
    const key = name(lower.el) + '|' + name(upper.el);
    if (seen.has(key)) continue; seen.add(key);
    res.push(`überdeckt: ${name(lower.el)} von ${name(upper.el)} (${Math.round(100 * ix * iy / (lower.r.width * lower.r.height))} %)`);
  }
  return res;
}

async function shot(page, game, fmt, step, touch) {
  await page.waitForTimeout(450);
  const f = `${out}/${game}-${fmt}-${step}.png`;
  await page.screenshot({ path: f });
  shots.push({ f, game, fmt, step });
  const r = await page.evaluate(audit, touch);
  for (const x of r) findings.push(`${game} ${fmt} ${step}: ${x}`);
}

for (const game of games) for (const fmt of formats) {
  const F = FORMATS[fmt];
  const ctx = await browser.newContext({ viewport: { width: F.width, height: F.height }, isMobile: F.touch, hasTouch: F.touch, deviceScaleFactor: F.touch ? 2 : 1 });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'low' }));
      localStorage.setItem('mgProfile', JSON.stringify({ name: 'Maximilian', color: 3 }));
      localStorage.setItem('mgSolo', JSON.stringify({ diff: 1, holes: 2, biome: 'forest', maxStrokes: 'auto', timeLimit: 0 }));
      localStorage.setItem('portraitOk', '1');
    } catch (_) {}
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|supabase|Failed to load resource|net::ERR|AudioContext|GPU stall|swiftshader|GL Driver/i.test(m.text())) errs.push('console ' + m.text().slice(0, 160)); });
  const click = async sel => { if (F.touch) await page.tap(sel); else await page.click(sel); };
  try {
    await page.goto(`${base}/games/${game}/?mock=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#smLocal', { timeout: 30000 });
    await shot(page, game, fmt, '1-start', F.touch);
    await click('#smLocal');
    await shot(page, game, fmt, '2-solo', F.touch);
    await page.goto(`${base}/games/${game}/?mock=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#smCreate', { timeout: 30000 });
    await click('#smCreate');
    await page.waitForSelector('#lobby:not([hidden])', { timeout: 30000 });
    await page.waitForTimeout(800);
    await shot(page, game, fmt, '3-lobby', F.touch);
    if (game === 'minigolf') {
      await page.goto(`${base}/games/minigolf/?mock=1`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#smLocal', { timeout: 30000 });
      await click('#smLocal');
      await page.evaluate(() => { window.__mg.seed = '4242'; });
      await click('#soloSetup [data-r="start"]');
      await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play' && window.__mg.canShoot(), null, { timeout: 90000 });
      await page.waitForTimeout(2500);                       // „Los!“ ausblenden lassen
      if (await page.isVisible('#portraitOk')) await click('#portraitOk');
      await shot(page, game, fmt, '4-spiel', F.touch);
      await click('#btnMenu');
      await shot(page, game, fmt, '5-menue', F.touch);
      await click('#menuSettings');
      await shot(page, game, fmt, '6-einstellungen', F.touch);
      await click('#settingsClose');
      await page.evaluate(() => window.__mg.pause(false));
      if (await page.isVisible('#boardToggle')) { await click('#boardToggle'); await shot(page, game, fmt, '7-wertung', F.touch); await click('#boardToggle'); }
      // Bahn per Autopilot zu Ende spielen → Zwischenwertung
      for (let k = 0; k < 14; k++) {
        await page.waitForFunction(() => window.__mg.G.done || window.__mg.canShoot() || window.__mg.S.ph !== 'play', null, { timeout: 60000 });
        if (await page.evaluate(() => window.__mg.G.done || window.__mg.S.ph !== 'play')) break;
        await page.evaluate(async () => {
          const V = await import('/games/minigolf/js/course/validate.js');
          const { DIFFS } = await import('/games/minigolf/js/core/const.js');
          const G = window.__mg.G;
          const sol = V.solveCourse(G.C, DIFFS[G.info.diff], { start: G.ball, t0: window.__mg.gameTime() + 0.05, limit: 6, maxSims: 1200 });
          if (sol.ok) { const s = sol.line[0]; window.__mg.shootV(s.dx, s.dz, s.v); } else { const fr = G.C.frame(G.ball.s + 3); window.__mg.shootV(fr.x - G.ball.x, fr.z - G.ball.z, 5); }
        });
        await page.waitForTimeout(250);
        await page.waitForFunction(() => { const G = window.__mg.G; return !G.ball || G.ball.rest || G.ball.holed || G.done; }, null, { timeout: 60000 });
      }
      try { await page.waitForSelector('#holeEnd', { state: 'visible', timeout: 15000 }); await shot(page, game, fmt, '8-zwischenwertung', F.touch); } catch (_) { findings.push(`${game} ${fmt}: Zwischenwertung nicht erreicht`); }
    } else {
      await page.goto(`${base}/games/turborush-evolution/?mock=1&autostart=1&seed=424242&bots=5&difficulty=1&length=0&quality=low`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__evo && window.__evo.G && window.__evo.G.race.phase === 'race', null, { timeout: 90000 });
      await page.waitForTimeout(1500);
      await shot(page, game, fmt, '4-rennen', F.touch);
      await click('#btnPause');
      await shot(page, game, fmt, '5-pause', F.touch);
      await click('#pauseSettings');
      await shot(page, game, fmt, '6-einstellungen', F.touch);
      await click('#settingsClose');
      if (await page.isVisible('#pauseResume')) await click('#pauseResume');
      await page.evaluate(async () => {
        const G = window.__evo.G, r = G.race; const { createDriver } = await import('/games/turborush-evolution/js/physics/ai.js');
        r.local.bot = true; r.local.driver = createDriver(G.track, r.plan, r.local.v, { skill: 1 });
        for (let i = 0; i < 120 * 600 && !r.local.finished; i++) r.step(r.DT, null);
      });
      try { await page.waitForSelector('#results', { state: 'visible', timeout: 20000 }); await page.waitForTimeout(800); await shot(page, game, fmt, '8-ergebnis', F.touch); } catch (_) { findings.push(`${game} ${fmt}: Ergebnis nicht erreicht`); }
    }
  } catch (e) {
    findings.push(`${game} ${fmt}: Ablauf abgebrochen: ${e.message.split('\n')[0]}`);
    await page.screenshot({ path: `${out}/${game}-${fmt}-fehler.png` }).catch(() => {});
  }
  for (const e of errs) findings.push(`${game} ${fmt}: ${e}`);
  console.log(game, fmt, 'fertig');
  await ctx.close();
}

// Kontaktbögen je Spiel und Format
for (const game of games) for (const fmt of formats) {
  const list = shots.filter(s => s.game === game && s.fmt === fmt);
  if (!list.length) continue;
  const F = FORMATS[fmt], sc = F.width > 900 ? 0.5 : F.height > 900 ? 0.4 : 0.6, w = Math.round(F.width * sc), h = Math.round(F.height * sc), cols = Math.min(list.length, Math.max(2, Math.floor(1900 / (w + 4))));
  const rows = Math.ceil(list.length / cols);
  const p = await browser.newPage({ viewport: { width: cols * (w + 4), height: rows * (h + 4) } });
  await p.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:repeat(${cols},${w}px);gap:4px">${list.map(s => `<div style="position:relative;width:${w}px;height:${h}px"><img src="data:image/png;base64,${readFileSync(s.f).toString('base64')}" style="width:${w}px;height:${h}px"><span style="position:absolute;left:2px;top:2px;color:#fff;background:#000a;font:11px sans-serif">${s.step}</span></div>`).join('')}</body>`);
  await p.screenshot({ path: `${out}/bogen-${game}-${fmt}.png` });
  await p.close();
}
await browser.close();
console.log('\nBefunde (' + findings.length + '):');
for (const f of findings) console.log(' - ' + f);
