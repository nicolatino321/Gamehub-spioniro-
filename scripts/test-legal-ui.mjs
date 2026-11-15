import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { renderLegalHtml } from './render-legal-pages.mjs';
const require = createRequire(import.meta.url);
const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');
const paths = ['/imprint.html', '/datenschutz.html', '/nutzungsbedingungen.html', '/kontakt.html'];
const folder = new URL('../test-artifacts/legal/', import.meta.url);
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [], external = [];
    page.on('pageerror', e => errors.push(e.message));
    await ctx.route('**/*', route => {
      if (new URL(route.request().url()).origin !== new URL(base).origin) { external.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    for (const path of paths) {
      const response = await page.goto(base + path);
      assert.equal(response.status(), 200);
      await page.locator('h1').waitFor();
      assert.equal(await page.locator('[data-legal-draft], .legal-notice').count(), 0, path + ': Entwurfs-/Prüfhinweis muss entfernt sein');
      if (path === '/imprint.html') {
        assert.equal(await page.locator('[data-legal-phone] a').textContent(), '+49 170 5597364');
        assert.equal(await page.locator('[data-legal-phone] a').getAttribute('href'), 'tel:+491705597364');
        assert.doesNotMatch(await page.locator('main').textContent(), /Prüfung noch offen|gesondert zu prüfen|nicht hinterlegt|Telefonhotline/);
      }
      if (await page.locator('[data-legal-email]').count()) assert.ok(await page.locator('a[href^="mailto:support@spioniro.de"]').count() > 0, 'Bestätigte Kontakt-E-Mail fehlt');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, path + ' läuft über');
      assert.equal(await page.locator('footer nav a').count(), 4);
      assert.doesNotMatch(await page.locator('meta[name="viewport"]').getAttribute('content'), /maximum-scale|user-scalable\s*=\s*no/);
      assert.equal(await page.evaluate(() => localStorage.length), 0, 'Rechtsseite speichert ungefragt Daten');
      await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
      const violations = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] })).violations.map(v => v.id));
      assert.deepEqual(violations, [], path + ': Zugänglichkeitsbefunde');
      await page.screenshot({ path: new URL(path.slice(1, -5) + '-' + width + '.png', folder).pathname.replace(/^\/(.:)/, '$1'), fullPage: true });
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(external, [], 'Rechtsseiten dürfen keine fremden Skripte/Dienste starten');
    // Konfigurationswerte dürfen kein HTML ausführen.
    await ctx.route('**/legal-config.js*', route => route.fulfill({ contentType: 'text/javascript', body: 'window.SPIONIRO_LEGAL={operatorName:"<img src=x onerror=alert(1)>",email:"kontakt@example.invalid",phone:"javascript:alert(1)",reviewed:true}' }));
    await page.goto(base + '/datenschutz.html');
    assert.equal(await page.locator('[data-legal="operatorName"]').textContent(), '<img src=x onerror=alert(1)>');
    assert.equal(await page.locator('[data-legal="operatorName"] img').count(), 0);
    assert.match(await page.locator('[data-legal-email] a').first().getAttribute('href'), /^mailto:kontakt@example\.invalid\?subject=/);
    await page.goto(base + '/imprint.html');
    assert.equal(await page.locator('[data-legal-phone] a').getAttribute('href'), 'tel:+491705597364', 'Ungültige Telefonkonfiguration darf keinen ausführbaren Link erzeugen');
    await ctx.route('**/legal-config.js*', route => route.fulfill({ contentType: 'text/javascript', body: 'window.SPIONIRO_LEGAL={phone:"+49 (30) 1234567"}' }));
    await page.reload();
    assert.equal(await page.locator('[data-legal-phone] a').getAttribute('href'), 'tel:+49301234567');
    await ctx.close();
  }
  // Navigation auch bei direktem Spielaufruf ohne Online-Zugriff oder Anmeldung.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/env.js') return route.fulfill({ contentType: 'text/javascript', body: 'window.ENV={};' });
    if (url.origin !== new URL(base).origin) return route.fulfill({ contentType: 'text/javascript', body: '/* externe Dienste im Test deaktiviert */' });
    return route.continue();
  });
  const page = await ctx.newPage();
  for (const path of ['/', '/games/memory/', '/games/casino/blackjack/', '/games/blockboom/']) {
    await page.goto(base + path);
    await page.waitForFunction(() => !!window.SpioniroUI);
    assert.equal(await page.locator('.legal-access').count(), 0, 'Schwebender Datenschutz-Knopf muss entfernt sein');
    assert.equal(await page.locator('.privacy-dialog,[data-privacy-open]').count(), 0);
    if (path === '/') await page.locator('footer a[href="/imprint.html"]').first().click();
    else await page.goto(base + '/imprint.html');
    await page.waitForURL('**/imprint.html');
    assert.equal(await page.locator('h1').textContent(), 'Impressum');
  }
  await page.goto(base + '/');
  await page.waitForFunction(() => !!window.SpioniroAccountUI);
  await page.evaluate(() => SpioniroAccountUI.openRegister());
  await page.locator('#saRegBtn').waitFor();
  await page.waitForFunction(() => {
    const overlay = document.querySelector('.sa-overlay');
    return overlay && getComputedStyle(overlay).opacity === '1';
  });
  assert.equal(await page.locator('#saAuthBody a[href="/datenschutz.html"]').first().isVisible(), true, 'Datenschutzhinweise vor Registrierung fehlen');
  assert.match(await page.locator('#saAuthBody').textContent(), /automatische Anmeldung/);
  await page.locator('#saRegBtn').click({ trial: true });
  await page.screenshot({ path: new URL('registrierung-390.png', folder).pathname.replace(/^\/(.:)/, '$1') });
  await page.evaluate(() => { window.__registrations = 0; SpioniroAccount.register = async () => { window.__registrations++; return 'A1B2'; }; });
  await page.locator('#saRegUser').fill('test_rechtliches');
  await page.locator('#saRegDisplay').fill('Test');
  await page.locator('#saRegCode').fill('A1B2');
  assert.equal(await page.locator('#saRegLegal').isChecked(), false);
  await page.locator('#saRegBtn').click();
  assert.equal(await page.evaluate(() => window.__registrations), 0, 'Registrierung ohne Bestätigung ausgelöst');
  assert.match(await page.locator('#saRegErr').textContent(), /Spielregeln/);
  await page.locator('#saRegLegal').check();
  await page.locator('#saRegBtn').click();
  assert.equal(await page.evaluate(() => window.__registrations), 1);
  await ctx.close();
  // Statische Texte ohne JS und ohne Account/CDN-Abhängigkeit.
  const plain = await browser.newContext({ javaScriptEnabled: false });
  const p = await plain.newPage();
  for (const path of paths) {
    await p.goto(base + path);
    assert.equal(await p.locator('h1').isVisible(), true);
    assert.equal(await p.locator('[data-legal-draft], .legal-notice').count(), 0, 'Auch ohne JavaScript keine Entwurfshinweise');
    assert.equal(await p.locator('footer nav a[href="/datenschutz.html"]').isVisible(), true);
    if (path === '/imprint.html') assert.equal(await p.locator('[data-legal-phone] a').getAttribute('href'), 'tel:+491705597364');
  }
  await plain.close();
  const source = readFileSync(new URL('../imprint.html', import.meta.url), 'utf8');
  const fixture = { operatorName: '<b>Test & Name</b>', email: 'kontakt@example.invalid', phone: '+49 (30) 1234567', address: 'c/o Muster\nBeispielstraße 1' };
  const rendered = renderLegalHtml(source, fixture);
  assert.match(rendered, /&lt;b&gt;Test &amp; Name&lt;\/b&gt;/);
  assert.match(rendered, /href="mailto:kontakt@example.invalid"/);
  assert.match(rendered, /href="tel:\+49301234567"/);
  assert.equal(renderLegalHtml(rendered, fixture), rendered, 'Statisches Rendern muss wiederholbar sein');
  assert.doesNotMatch(renderLegalHtml(source, { phone: 'javascript:alert(1)' }), /href="javascript:/);
  const privacySource = readFileSync(new URL('../datenschutz.html', import.meta.url), 'utf8');
  assert.doesNotMatch(renderLegalHtml(privacySource, { reviewed: false }), /data-legal-draft|legal-notice/);
  console.log('Rechtsseiten: Mobil/Desktop, Zoom-fähige Layouts, WCAG-A/AA-Prüfung, keine externen Abrufe, keine Entwurfshinweise, sichere Konfiguration, statische Ausgabe, Direktlinks und Registrierung OK.');
} finally { await browser.close(); }
