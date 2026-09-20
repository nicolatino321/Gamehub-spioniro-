import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const baseUrl = process.argv[2] || process.env.SPIONIRO_TEST_URL;
if (!baseUrl) throw new Error('Bitte eine Test-URL angeben.');

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${baseUrl.replace(/\/$/, '')}/games/uno/`, { waitUntil: 'domcontentloaded' });
  await page.locator('#screen-setup:not(.hidden)').waitFor({ state: 'visible' });

  await page.evaluate(() => {
    state.myPlayerId = 'test-me';
    state.game = createGame({
      players: [
        { id: 'test-me', name: 'Ich', seat: 0 },
        { id: 'test-next', name: 'Nächster Spieler', seat: 1 },
        { id: 'test-third', name: 'Dritter Spieler', seat: 2 },
      ],
      mode: 'online',
      roomCode: 'TEST',
      hostId: 'test-me',
    });
    state.game.currentIndex = 0;
    switchTo('game', true);
    render();
  });

  const nextBadge = page.locator('#opponentsArea .opp-badge.next');
  assert.equal(await nextBadge.count(), 1, 'Genau ein Gegner muss als Nächstes markiert sein');
  assert.equal((await nextBadge.innerText()).toLocaleLowerCase('de-DE'), 'als nächstes');
  assert.match(await nextBadge.locator('..').innerText(), /Nächster/);
  const badgeBounds = await nextBadge.evaluate(node => {
    const badge = node.getBoundingClientRect();
    const pill = node.parentElement.getBoundingClientRect();
    return { badgeLeft: badge.left, badgeRight: badge.right, pillLeft: pill.left, pillRight: pill.right };
  });
  assert.ok(badgeBounds.badgeLeft >= badgeBounds.pillLeft && badgeBounds.badgeRight <= badgeBounds.pillRight,
    'Die Als-Nächstes-Pille darf nicht abgeschnitten werden');
  assert.doesNotMatch(await page.locator('#turnBanner').innerText(), /Danach:/);

  await page.evaluate(() => {
    state.game.currentIndex = 2;
    render();
  });
  assert.equal(await page.locator('#meStatus').isVisible(), true);
  assert.equal(await page.locator('#meStatusText').innerText(), 'Als Nächstes');
  assert.equal(await page.locator('#meStatus').evaluate(node => node.classList.contains('next')), true);

  console.log('UNO UI tests: OK');
} finally {
  await browser.close();
}
