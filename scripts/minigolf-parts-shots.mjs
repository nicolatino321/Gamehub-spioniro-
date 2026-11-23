// Minigolf: Aufnahmen der neuen Teile (Drehscheibe, Ventilator, Federbande, Steilkurve, Tunnel) – node scripts/minigolf-parts-shots.mjs [teile,komma] [welt]
// (Tunnel: Umgebungsvariable K verschiebt den Seed, um andere Tunnel zu sehen)
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const out = 'test-artifacts/minigolf/parts';
mkdirSync(out, { recursive: true });
const want = (process.argv[2] || 'turn,wind,spring,banked').split(',');
const biome = process.argv[3] || 'forest';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const files = [];
for (const part of want) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
  await ctx.addInitScript(([b]) => { localStorage.setItem('mgPrefs', JSON.stringify({ quality: 'medium' })); localStorage.setItem('mgProfile', JSON.stringify({ name: 'T', color: 0 })); localStorage.setItem('mgSolo', JSON.stringify({ diff: 1, holes: 2, biome: b, maxStrokes: 'auto', timeLimit: 0 })); localStorage.setItem('portraitOk', '1'); }, [biome]);
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:3100/games/minigolf/?mock=1${part === 'banked' || part === 'tunnel' ? '&arch=' + part : ''}${process.env.K ? '&k=' + process.env.K : ''}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__mg);
  const seed = await page.evaluate(async ([part, biome]) => {
    const I = await import('/games/minigolf/js/course/index.js');
    for (let s = 1; s < 600; s++) {
      const plan = I.planMatch(s, { diff: 1, holes: 2, biome, mix: false, maxStrokes: 9, timeLimit: 0 });
      if (part === 'banked') return s;
      if (part === 'tunnel') return s + (+(new URLSearchParams(location.search).get('k')) || 0);
      const h = I.generateHole({ ...plan[0] });
      if (!h) continue;
      if (part === 'spring' ? h.spec.obst.some(o => o.t === 'spring') : h.spec.zones.some(z => z.t === part)) return s;
    }
    return null;
  }, [part, biome]);
  if (seed == null) { console.log(part, 'kein Seed gefunden'); await ctx.close(); continue; }
  await page.click('#smLocal');
  await page.evaluate(v => { window.__mg.seed = v; }, String(seed));
  await page.click('#soloSetup [data-r="start"]');
  await page.waitForFunction(() => window.__mg.G && window.__mg.G.world && window.__mg.S.ph === 'play', null, { timeout: 90000 });
  await page.evaluate(() => { document.querySelectorAll('#hud').forEach(e => e.style.visibility = 'hidden'); });
  const views = await page.evaluate(part => {
    const C = window.__mg.G.C, v = [];
    const add = (p, yaw, pitch, dist, name) => v.push({ t: p, yaw, pitch, dist, name });
    if (part === 'turn' || part === 'wind') {
      const z = C.zones.find(z => z.t === part), q = C.pointAt(z.s, z.u), f = C.frame(z.s);
      const yaw0 = Math.atan2(-f.tx, -f.tz);
      add([q[0], q[2], q[1]], yaw0, 0.75, 4.5, part + '-oben'); add([q[0], q[2], q[1]], yaw0 + 1.2, 0.35, 3.6, part + '-seite');
    } else if (part === 'spring') {
      const o = C.obst.find(o => o.t === 'spring'), f = C.frame(C.spec.obst.find(o => o.t === 'spring').s);
      const p = [(o.a[0] + o.b[0]) / 2, o.h, (o.a[1] + o.b[1]) / 2], yaw0 = Math.atan2(-f.tx, -f.tz);
      add(p, yaw0, 0.55, 3.2, 'spring-vorn'); add(p, yaw0 + 2.2, 0.4, 3, 'spring-schräg');
    } else if (part === 'banked') {
      let bi = 0; C.S.forEach((p, i) => { if (Math.abs(p.bk) > Math.abs(C.S[bi].bk)) bi = i; });
      const p = C.S[bi], yaw0 = Math.atan2(-p.tx, -p.tz);
      add([p.x, p.h, p.z], yaw0, 0.35, 4.2, 'banked-fahrt'); add([p.x, p.h, p.z], yaw0 + Math.PI / 2 * Math.sign(p.bk || 1), 0.3, 4.5, 'banked-quer'); add([p.x, p.h, p.z], yaw0 - Math.PI / 2 * Math.sign(p.bk || 1), 0.45, 5, 'banked-aussen');
    } else if (part === 'tunnel') {
      const idx = []; C.fl.forEach((f, i) => { if (f & 16) idx.push(i); });
      if (!idx.length) return v;
      const a = C.S[idx[0]], m = C.S[idx[idx.length >> 1]], e = C.S[idx[idx.length - 1] + 1];
      const yA = Math.atan2(-a.tx, -a.tz), yM = Math.atan2(-m.tx, -m.tz);
      add([m.x, m.h + 0.8, m.z], yM + Math.PI / 2, 0.3, 7, 'tunnel-seite-l'); add([m.x, m.h + 0.8, m.z], yM - Math.PI / 2, 0.3, 7, 'tunnel-seite-r');
      add([a.x, a.h + 0.5, a.z], yA, 0.25, 5, 'tunnel-einfahrt'); add([m.x, m.h, m.z], yM + 0.6, 0.85, 9, 'tunnel-oben');
      add([e.x, e.h + 0.5, e.z], Math.atan2(e.tx, e.tz), 0.25, 5, 'tunnel-ausfahrt'); add([m.x, m.h + 0.8, m.z], yM + Math.PI / 2, 0.08, 6, 'tunnel-flach');
      for (const [p, nm] of [[a, 'ecke-ein'], [e, 'ecke-aus']]) for (const sd of [1, -1]) add([p.x + p.nx * sd * (p.w / 2 + 0.6), p.h, p.z + p.nz * sd * (p.w / 2 + 0.6)], Math.atan2(p.nx * sd, p.nz * sd) + (nm === 'ecke-ein' ? -0.6 : 0.6) * sd, 0.3, 3.2, 'tunnel-' + nm + (sd > 0 ? '-l' : '-r'));
    }
    return v;
  }, part);
  for (const w of views) {
    await page.evaluate(w => { const m = window.__mg; m.cam.setMode('overview', m.G.C.bounds); m.cam.st.want.set(...w.t); m.cam.st.target.set(...w.t); m.cam.st.distW = m.cam.st.dist = w.dist; m.cam.st.pitchW = m.cam.st.pitch = w.pitch; m.cam.st.yawW = m.cam.st.yaw = w.yaw; }, w);
    await page.waitForTimeout(500);
    const f = `${out}/${biome}-${w.name}.png`; await page.screenshot({ path: f }); files.push(f);
  }
  console.log(part, 'Seed', seed, views.length, 'Bilder');
  await ctx.close();
}
const p = await browser.newPage({ viewport: { width: 1288, height: Math.ceil(files.length / 2) * 404 } });
await p.setContent(`<body style="margin:0;background:#222;display:grid;grid-template-columns:640px 640px;gap:4px">${files.map(f => `<div style="position:relative"><img src="data:image/png;base64,${readFileSync(f).toString('base64')}" width=640><span style="position:absolute;left:4px;top:2px;color:#fff;background:#0009;font:13px sans-serif">${f.split('/').pop()}</span></div>`).join('')}</body>`);
await p.screenshot({ path: `${out}/bogen-${biome}.png` });
await browser.close();
