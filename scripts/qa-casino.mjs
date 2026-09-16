import { chromium } from 'playwright';

const baseUrl = process.argv[2] || 'http://127.0.0.1:3000';
const pages = ['games/casino/hilo/', 'games/casino/keno/', 'games/casino/roulette/'];
const viewports = [
  { name: 'small', width: 360, height: 740 },
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 900 },
];

const browser = await chromium.launch({ headless: true });
const results = [];

for (const vp of viewports) {
  for (const pagePath of pages) {
    const page = await browser.newPage({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.width < 800,
      hasTouch: vp.width < 800,
    });
    const logs = [];
    page.on('console', (msg) => {
      if (['error', 'warning'].includes(msg.type())) logs.push(`${msg.type()}: ${msg.text()}`);
    });
    page.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));

    await page.goto(`${baseUrl}/${pagePath}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForTimeout(800);
    const metrics = await page.evaluate(() => ({
      title: document.title,
      path: location.pathname,
      startingBalance: window.CasinoBank && window.CasinoBank.STARTING_BALANCE_CENTS,
      currentBalance: window.CasinoBank && window.CasinoBank.snapshot().balance,
      scrollW: document.documentElement.scrollWidth,
      bodyScrollW: document.body.scrollWidth,
      clientW: document.documentElement.clientWidth,
      overflow: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) > document.documentElement.clientWidth + 1,
    }));
    if (metrics.startingBalance !== 100_000 || metrics.currentBalance !== 100_000) {
      throw new Error(`${pagePath} startet nicht mit 1.000 Chips: ${JSON.stringify(metrics)}`);
    }

    if (pagePath.includes('keno') && vp.name === 'tablet') {
      await page.locator('.kn-cell[data-num="7"]').click({ timeout: 5000 });
      await page.waitForTimeout(100);
      metrics.kenoPicked = await page.locator('.kn-cell[data-num="7"]').getAttribute('aria-pressed');
    }

    const screenshot = `playwright-${vp.name}-${pagePath.replaceAll('/', '-')}.png`;
    await page.screenshot({ path: screenshot, fullPage: false });
    results.push({
      viewport: vp.name,
      page: pagePath,
      screenshot,
      ...metrics,
      logs: logs.filter((line) => !line.includes('Failed to load resource')).slice(0, 8),
    });
    await page.close();
  }
}

await browser.close();
console.log(JSON.stringify(results, null, 2));
