import { chromium } from 'playwright';

const baseUrl = (process.argv[2] || 'http://127.0.0.1:4173').replace(/\/$/, '');
const games = [
  ['blackjack', null],
  ['mines', '#mnBetInput'],
  ['plinko', '#plBetInput'],
  ['roulette', null],
  ['crash', '#crBetInput'],
  ['tower', '#twBetInput'],
  ['chicken', '#chBetInput'],
  ['craps', '#crBetInput'],
  ['horses', '#hrBetInput'],
  ['overunder', '#dcBetInput'],
  ['poker', null],
  ['wheel', '#whBetInput'],
  ['hilo', '#hlBetInput'],
  ['keno', '#knBetInput'],
];

const browser = await chromium.launch({ headless: true });
try {
  for (const [game, betSelector] of games) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    await page.goto(`${baseUrl}/games/casino/${game}/`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => window.CasinoBank && window.CasinoBank.snapshot);
    await page.waitForTimeout(100);

    // Keine sichtbaren Emojis mehr (eigene SVG-Icons); versteckte Original-Zeichen (.c-emo-src) zählen nicht.
    const emojiControls = await page.locator('button').evaluateAll(buttons => buttons
      .map(button => { const c = button.cloneNode(true); c.querySelectorAll('.c-emo-src').forEach(n => n.remove()); return { label: button.getAttribute('aria-label') || '', text: c.textContent.trim() }; })
      .filter(item => /\p{Extended_Pictographic}/u.test(item.text) && !/^[♠♣♥♦]/u.test(item.text)));
    if (emojiControls.length) {
      throw new Error(`${game}: Emojis sind noch in Steuerelementen: ${emojiControls.map(item => item.text).join(', ')}`);
    }
    const leaderboardButton = page.locator('#btnLeaderboard');
    if (await leaderboardButton.count()) {
      await leaderboardButton.locator('svg.ic-trophy').first().waitFor({ timeout: 5000 }).catch(() => {
        throw new Error(`${game}: Pokal-Icon am Leaderboard fehlt.`);
      });
    }

    const bank = await page.evaluate(() => ({
      start: window.CasinoBank.STARTING_BALANCE_CENTS,
      current: window.CasinoBank.snapshot().balance,
    }));
    if (bank.start !== 100_000 || bank.current !== 100_000) {
      throw new Error(`${game}: falsches Startguthaben ${JSON.stringify(bank)}`);
    }

    if (game === 'blackjack') {
      await page.evaluate(() => {
        window.CasinoBank.setBalanceFromAccount(100_000);
        const saved = JSON.parse(localStorage.getItem('casinoRunV1'));
        saved.ver = 2;
        localStorage.setItem('casinoRunV1', JSON.stringify(saved));
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.CasinoBank && window.CasinoBank.snapshot);
      const migrated = await page.evaluate(() => window.CasinoBank.snapshot().balance);
      if (migrated !== 100_000) {
        throw new Error(`Altbestand wurde nicht auf 1.000 Chips migriert: ${migrated}`);
      }
    }

    if (betSelector) {
      await page.evaluate(() => window.CasinoBank.setBalanceFromAccount(300_000_000));
      const input = page.locator(betSelector);
      await input.fill('2000000');
      await input.dispatchEvent('change');
      await input.blur();
      const acceptedBet = Number((await input.inputValue()).replace(/\./g, '').replace(',', '.'));
      if (acceptedBet !== 2_000_000) {
        throw new Error(`${game}: Einsatz wird noch bei ${acceptedBet} gedeckelt.`);
      }
    }
    await context.close();
  }
  console.log('Casino: 14 Spiele starten mit 1.000 Chips; Einsatzgrenze entfernt; Leaderboard-Trophäe vorhanden.');
} finally {
  await browser.close();
}
