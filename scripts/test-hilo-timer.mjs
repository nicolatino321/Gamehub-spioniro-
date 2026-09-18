import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

await import(new URL('../games/casino/hilo/rules.js', import.meta.url));
const rules = globalThis.HiLoRules;
if (!rules || rules.probability(1, 'higher') !== 0 || rules.probability(1, 'lower') !== 12 / 13) {
  throw new Error('HiLo-Regeln behandeln das Ass nicht als höchste Karte.');
}
if (!rules.isCorrectGuess(13, 1, 'higher') || rules.isCorrectGuess(1, 13, 'higher')) {
  throw new Error('HiLo-Vergleich König/Ass ist falsch.');
}

const baseUrl = process.argv[2] || 'http://127.0.0.1:3000';
const artifacts = new URL('../test-artifacts/', import.meta.url);
await mkdir(artifacts, { recursive: true });

const browser = await chromium.launch({ headless: true });
try {
  for (const config of [
    { name: 'desktop', viewport: { width: 1280, height: 800 } },
    { name: 'mobile', viewport: { width: 390, height: 844 } },
  ]) {
    const context = await browser.newContext({
      viewport: config.viewport,
      hasTouch: config.name === 'mobile',
      serviceWorkers: 'block',
    });
    await context.addInitScript(() => {
      localStorage.setItem('spioniroAccountUsername', 'hilo-test');
      localStorage.setItem('spioniroAccountCode', 'AB12');
      localStorage.setItem('spioniroAccountSnapshot', JSON.stringify({
        user_id: '11111111-1111-4111-8111-111111111111',
        username: 'hilo-test', display_name: 'HiLo Test', role: 'support', highscores: {},
      }));
      const original = crypto.getRandomValues.bind(crypto);
      let cardRandomCalls = 0;
      Object.defineProperty(crypto, 'getRandomValues', {
        configurable: true,
        value(array) {
          if (array instanceof Uint32Array && array.length === 1 && cardRandomCalls < 4) {
            array[0] = 0;
            cardRandomCalls += 1;
            return array;
          }
          return original(array);
        },
      });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && !message.text().includes('Failed to load resource')) errors.push(message.text());
    });
    await page.route('**/*supabase-js@2*', route => route.fulfill({
      status: 200, contentType: 'application/javascript', body: 'window.supabase = undefined;',
    }));
    await page.goto(new URL('/games/casino/hilo/', baseUrl).href, { waitUntil: 'domcontentloaded' });

    if (await page.locator('#hlDecisionTimer, .hl-timer').count()) {
      throw new Error(`${config.name}: Entscheidungszeit ist noch vorhanden.`);
    }
    const start = page.locator('#hlBtnStart');
    await start.click();
    await page.getByText('Höher als A', { exact: true }).waitFor({ state: 'visible' });
    const higher = page.locator('#hlBtnHigher');
    const lower = page.locator('#hlBtnLower');
    if (!(await higher.isDisabled()) || await lower.isDisabled()) {
      throw new Error(`${config.name}: Beim Ass muss Höher gesperrt und Niedriger aktiv sein.`);
    }
    if ((await page.locator('#hlProbHigher').textContent()).trim() !== '0,00 %'
      || (await page.locator('#hlProbLower').textContent()).trim() !== '92,31 %') {
      throw new Error(`${config.name}: Ass-Wahrscheinlichkeiten sind falsch.`);
    }
    await page.waitForTimeout(1400);
    if (await start.isVisible() || await lower.isDisabled()) {
      throw new Error(`${config.name}: Runde endet ohne Timer trotzdem unerwartet.`);
    }
    await page.evaluate(() => document.querySelectorAll('.soc-toast').forEach(node => node.remove()));
    await page.screenshot({
      path: fileURLToPath(new URL(`hilo-ace-${config.name}.png`, artifacts)), fullPage: false,
    });

    if (config.name === 'desktop') {
      await page.locator('#btnSettings').click();
      const settings = page.locator('#settingsOverlay.visible');
      await settings.waitFor({ state: 'visible' });
      await page.waitForTimeout(300);
      const dimmer = await settings.evaluate(node => {
        const style = getComputedStyle(node);
        return { opacity: style.opacity, background: style.backgroundColor, backdrop: style.backdropFilter };
      });
      if (dimmer.opacity !== '1' || dimmer.background === 'rgba(0, 0, 0, 0)' || dimmer.backdrop === 'none') {
        throw new Error(`desktop: HiLo-Dimmer ist nicht sichtbar: ${JSON.stringify(dimmer)}`);
      }
    }
    if (errors.length) throw new Error(`${config.name}: Browserfehler: ${errors.join(' | ')}`);
    await context.close();
  }
} finally {
  await browser.close();
}

console.log('HiLo: Ass-hoch-Logik, deaktivierte Richtung, timerfreie Runde, Desktop, Mobile und Dimmer erfolgreich geprüft.');
