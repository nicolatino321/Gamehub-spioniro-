// Schiffe versenken (Bot): Platzieren per Ziehen (Maus + echter Touch), Drehen per
// Antippen, Verschieben per erneutem Ziehen, ungültige Aktionen, Sperre nach „Bereit“,
// Schießen mit Effekten (ohne Wiederholung beim Neuzeichnen), Feldwechsel.
// Aufruf: node scripts/test-battleships-ui.mjs http://127.0.0.1:3000
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// Screenshots NICHT ins Repo schreiben: ein Live-Server würde sonst die Seite neu laden.
const shotDir = process.env.SHOT_DIR || tmpdir();

const base = (process.argv[2] || process.env.SPIONIRO_TEST_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
const browser = await chromium.launch({ headless: true });
const fails = [];

// Zeiger-Abstraktion: Maus (Desktop) oder echte Touch-Events über CDP (Handy/Tablet).
function pointer(page, cdp) {
  if (!cdp) return {
    down: async (x, y) => { await page.mouse.move(x, y); await page.mouse.down(); },
    move: async (x, y, steps = 8) => { await page.mouse.move(x, y, { steps }); await page.waitForTimeout(30); },
    up: async () => page.mouse.up(),
  };
  let last = null;
  return {
    down: async (x, y) => { last = { x, y }; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); },
    move: async (x, y, steps = 8) => {
      for (let i = 1; i <= steps; i++) {
        const px = last.x + (x - last.x) * i / steps, py = last.y + (y - last.y) * i / steps;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: px, y: py }] });
      }
      last = { x, y };
      await page.waitForTimeout(60);   // Pointer-Moves werden pro Frame gebündelt
    },
    up: async () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }),
  };
}
const center = b => [b.x + b.width / 2, b.y + b.height / 2];

for (const [name, vp, touch] of [['pc', { width: 1280, height: 800 }, false], ['ipad', { width: 1024, height: 768 }, true], ['handy', { width: 390, height: 844 }, true]]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: name === 'handy', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const P = pointer(page, cdp);
  const shipCells = () => page.locator('#placeBoard .cell.ship').count();
  const shipArea = n => page.locator(`#placeBoard .ship-el[data-name="${n}"]`).getAttribute('style');
  const cell = (r, c) => page.locator(`#placeBoard .cell[data-r="${r}"][data-c="${c}"]`);
  try {
    await page.goto(base + '/games/battleships/', { waitUntil: 'domcontentloaded' });
    await page.locator('#smLocal').click();   // Startmenü: „Gegen Computer“ → Einrichtung
    await page.locator('#localSetup [data-r="start"]').click();
    await page.locator('#screenPlace:not(.hidden)').waitFor();

    // Seitenrahmen wie überall: Zurück-Knopf fest oben links, kein waagerechtes Scrollen
    const top = await page.evaluate(() => ({ back: !!document.querySelector('#spChromeL #backBtn'), sw: document.documentElement.scrollWidth, vw: innerWidth }));
    assert.ok(top.back, `${name}: Zurück-Knopf nicht im Seitenrahmen`);
    assert.ok(top.sw <= top.vw + 1, `${name}: waagerechter Überlauf`);

    // Scroll-Schutz: Flotte und Schiffe sperren Touch-Scrollen
    assert.equal(await page.locator('.ship-chip').first().evaluate(e => getComputedStyle(e).touchAction), 'none', `${name}: Chip ohne touch-action:none`);

    // 1) Ziehen aus der Flotte: Schlachtschiff (5) mit Mitte auf C1 → belegt A1–E1
    const chip = page.locator('.ship-chip').first();
    const [cx, cy] = center(await chip.boundingBox());
    const [tx, ty] = center(await cell(0, 2).boundingBox());
    const scroll0 = await page.evaluate(() => scrollY);
    await P.down(cx, cy);
    await P.move(cx + 30, cy + 30, 4);
    await P.move(tx, ty, 10);
    assert.ok(await page.locator('#placeBoard .ship-preview.ok').count() === 1, `${name}: keine gültige Vorschau beim Ziehen`);
    if (touch) assert.equal(await page.evaluate(() => scrollY), scroll0, `${name}: Seite scrollt beim Ziehen`);
    await P.up();
    await page.waitForTimeout(80);
    assert.equal(await shipCells(), 5, `${name}: Schiff nicht per Ziehen platziert`);
    assert.ok(await cell(0, 0).evaluate(e => e.classList.contains('ship')) && await cell(0, 4).evaluate(e => e.classList.contains('ship')), `${name}: Schiff nicht korrekt eingerastet`);

    // 2) ungültige Vorschau: Kreuzer auf das Schlachtschiff ziehen → rot, Loslassen platziert nicht
    const chip2 = page.locator('.ship-chip').nth(1);
    const [c2x, c2y] = center(await chip2.boundingBox());
    const [bx, by] = center(await cell(0, 3).boundingBox());
    await P.down(c2x, c2y); await P.move(c2x + 30, c2y + 20, 4); await P.move(bx, by, 10);
    assert.equal(await page.locator('#placeBoard .ship-preview.bad').count(), 1, `${name}: ungültige Lage nicht rot markiert`);
    await P.up(); await page.waitForTimeout(80);
    assert.equal(await shipCells(), 5, `${name}: ungültig abgelegt`);

    // 3) Antippen eines platzierten Schiffs dreht es um 90° (um die Mitte, bleibt im Feld)
    const before = await shipArea('Schlachtschiff');
    const [sx, sy] = center(await page.locator('#placeBoard .ship-el[data-name="Schlachtschiff"]').boundingBox());
    if (touch) { await P.down(sx, sy); await P.up(); } else await page.mouse.click(sx, sy);
    await page.waitForTimeout(80);
    const after = await shipArea('Schlachtschiff');
    assert.notEqual(after, before, `${name}: Antippen dreht nicht`);
    assert.match(after, /span 5\s*\/\s*span 1/, `${name}: nach Drehen nicht senkrecht (${after})`);
    assert.equal(await shipCells(), 5, `${name}: Drehen verliert Felder`);

    // 4) Verschieben per Ziehen auf freie Stelle (H6) – gegriffenes Segment bleibt unter dem Finger
    const ship = page.locator('#placeBoard .ship-el[data-name="Schlachtschiff"]');
    const sb = await ship.boundingBox();
    const [mx, my] = center(await cell(5, 7).boundingBox());
    await P.down(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await P.move(sb.x + sb.width / 2 + 20, sb.y + sb.height / 2, 3);
    await P.move(mx, my, 10);
    await P.up(); await page.waitForTimeout(80);
    assert.ok(await cell(5, 7).evaluate(e => e.classList.contains('ship')), `${name}: Verschieben klappt nicht`);
    assert.equal(await shipCells(), 5, `${name}: Verschieben verliert Felder`);
    const placedArea = await shipArea('Schlachtschiff');

    // 5) Verschieben aus dem Feld heraus → letzte gültige Position bleibt
    const sb2 = await ship.boundingBox();
    await P.down(sb2.x + sb2.width / 2, sb2.y + sb2.height / 2);
    await P.move(sb2.x + sb2.width / 2, sb2.y - 400 > 5 ? sb2.y - 400 : 5, 12);
    await P.up(); await page.waitForTimeout(80);
    assert.equal(await shipArea('Schlachtschiff'), placedArea, `${name}: ungültiges Ablegen verändert Position`);

    // 6) Drehen an der Kante, wo es nicht passt, ist abgesichert (bleibt gültig)
    await page.locator('#btnRandom').click();
    assert.equal(await shipCells(), 17, `${name}: Zufällig platziert nicht alle 17 Felder`);
    for (const n of ['Schlachtschiff', 'Kreuzer', 'Zerstörer', 'U-Boot', 'Patrouillenboot']) {
      const el = page.locator(`#placeBoard .ship-el[data-name="${n}"]`);
      const [ex, ey] = center(await el.boundingBox());
      if (touch) { await P.down(ex, ey); await P.up(); } else await page.mouse.click(ex, ey);
      await page.waitForTimeout(40);
      assert.equal(await shipCells(), 17, `${name}: Drehen von ${n} erzeugt ungültige Flotte`);
    }
    await page.screenshot({ path: join(shotDir, `battleships-place-${name}.png`) });

    // 7) Nach „Bereit“ ist nichts mehr veränderbar
    await page.locator('#btnReady').click();
    await page.locator('#screenGame:not(.hidden)').waitFor();
    assert.equal(await page.locator('#bigBoard .ship-el.pickable, #miniBoard .ship-el.pickable').count(), 0, `${name}: Schiffe nach Bereit noch verschiebbar`);

    // 8) Spiel: warten bis ich dran bin, dann schießen; Effekte erscheinen, ohne sich bei Re-Render zu wiederholen
    await page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 15000 });
    assert.equal(await page.locator('#bigTitle').textContent(), 'Feld von Computer', `${name}: großes Feld ist nicht das Gegnerfeld`);
    assert.ok(await page.locator('#miniBoard .ship-el').count() === 5, `${name}: eigene Schiffe fehlen im kleinen Feld`);
    assert.equal(await page.locator('#bigBoard .ship-el').count(), 0, `${name}: Gegnerschiffe sichtbar`);
    let swapped = false, sawFx = false;
    for (let i = 0; i < 60 && !swapped; i++) {
      const open = page.locator('#bigBoard .cell.open');
      if (!(await open.count())) break;
      await open.nth(Math.floor(Math.random() * await open.count())).click();
      await page.waitForTimeout(60);
      if (await page.locator('#bigWrap .bs-fx .fx').count()) sawFx = true;
      if (await page.locator('#bigBoard .mark.miss').count() && await page.locator('#bigBoard.is-target').count() === 0) {
        await page.waitForFunction(() => document.getElementById('bigTitle').textContent === 'Dein Feld', null, { timeout: 4000 });
        swapped = true;
      }
    }
    assert.ok(sawFx, `${name}: keine Trefferanimation gesehen`);
    assert.ok(swapped, `${name}: Felder werden nach Fehlschuss nicht getauscht`);
    assert.equal(await page.locator('#miniTitle').textContent(), 'Feld von Computer', `${name}: kleines Feld nach Wechsel falsch`);
    assert.ok(await page.locator('#bigBoard .ship-el').count() === 5, `${name}: eigene Schiffe im großen Feld fehlen`);
    await page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 20000 });
    await page.waitForTimeout(1300);   // laufende Effekte abklingen lassen
    // Re-Render ohne neuen Schuss darf keine Effekte erneut abspielen
    const fxBefore = await page.locator('#bigWrap .bs-fx .fx').count();
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.locator('#bigBoard .cell.open').first().hover().catch(() => {});
    assert.equal(fxBefore, 0, `${name}: Effekte bleiben hängen`);
    await page.screenshot({ path: join(shotDir, `battleships-myturn-${name}.png`) });
    assert.deepEqual(errors, [], `${name}: Browserfehler`);
  } catch (e) { fails.push(`${name}: ${e.message.split('\n')[0]}${errors.length ? ' | JS-Fehler: ' + errors.join(' ; ') : ''}`); }
  await ctx.close();
}

// Reduzierte Bewegung: keine Effekt-Knoten
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  try {
    await page.goto(base + '/games/battleships/', { waitUntil: 'domcontentloaded' });
    await page.locator('#smLocal').click();
    await page.locator('#localSetup [data-r="start"]').click();
    await page.locator('#btnRandom').click();
    await page.locator('#btnReady').click();
    await page.waitForFunction(() => document.querySelector('#bigBoard.is-target'), null, { timeout: 15000 });
    await page.locator('#bigBoard .cell.open').first().click();
    await page.waitForTimeout(60);
    assert.equal(await page.locator('#bigWrap .bs-fx .fx').count(), 0, 'reduced-motion: Effekte trotzdem erzeugt');
  } catch (e) { fails.push(`reduced-motion: ${e.message.split('\n')[0]}`); }
  await ctx.close();
}
// Einrichtung „Gegen Computer“: Items-Schalter (Lobby-Baustein), ohne Leiste „Gegner: Computer“
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.route('**/beta-guard.js*', r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  try {
    for (const items of [false, true]) {
      await page.goto(base + '/games/battleships/', { waitUntil: 'domcontentloaded' });
      await page.locator('#smLocal').click();
      const sw = page.locator('#localSetup .switch');
      await sw.waitFor();
      if ((await sw.getAttribute('aria-checked') === 'true') !== items) await sw.click();
      assert.equal(await sw.getAttribute('aria-checked'), String(items), 'Schalter reagiert nicht');
      await page.locator('#localSetup [data-r="start"]').click();
      await page.locator('#btnRandom').click(); await page.locator('#btnReady').click();
      await page.locator('#screenGame:not(.hidden)').waitFor();
      assert.equal(await page.locator('#screenGame .room-info').isVisible(), false, 'Leiste „Gegner: Computer“ noch sichtbar');
      assert.equal(await page.locator('#screenPlace .room-info').isVisible(), false, 'Leiste beim Aufstellen gegen den Computer sichtbar');
      assert.equal(await page.evaluate(() => window.__bs.local.items), items, 'Items-Einstellung nicht übernommen');
      assert.equal(await page.locator('[data-items]:not([hidden])').count() > 0, items, 'Items-Leiste passt nicht zur Einstellung');
    }
  } catch (e) { fails.push(`Einrichtung/Items: ${e.message.split('\n')[0]}`); }
  await ctx.close();
}
await browser.close();
if (fails.length) { console.error('FEHLER:\n' + fails.join('\n')); process.exit(1); }
console.log('✓ Schiffe versenken: Platzieren/Drehen/Verschieben/Effekte auf PC, iPad, Handy (Screenshots: ' + shotDir + ')');
