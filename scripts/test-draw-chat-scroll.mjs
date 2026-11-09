import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`<style>
    #chat { height:200px; width:260px; overflow-y:auto; overflow-anchor:none;
      display:flex; flex-direction:column; gap:3px; }
    #chat p { margin:0; flex-shrink:0; min-height:28px; }
  </style><div id="chat" tabindex="0"></div>`);
  await page.addScriptTag({ path: 'games/draw/chat-scroll.js' });
  await page.evaluate(() => {
    window.list = document.querySelector('#chat');
    window.chat = window.DrawChatScroll.create(list);
    window.add = (n = 1) => {
      for (let i = 0; i < n; i++) {
        const node = document.createElement('p');
        node.textContent = 'Nachricht ' + window.serial++;
        chat.append(node);
      }
    };
    window.serial = 0;
    add(40);
  });
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  const state = () => page.evaluate(() => ({ top:list.scrollTop,
    distance:list.scrollHeight-list.clientHeight-list.scrollTop, count:list.children.length }));
  await settle();
  assert.ok((await state()).distance <= 2, 'Initialer Verlauf folgt dem Ende');
  await page.evaluate(() => add());
  await settle();
  assert.ok((await state()).distance <= 2, 'Neue Nachricht bleibt sichtbar');

  await page.locator('#chat').hover();
  await page.mouse.wheel(0, -30);
  await page.waitForFunction(() => list.scrollHeight-list.clientHeight-list.scrollTop > 20);
  await settle();
  const paused = (await state()).top;
  await page.evaluate(() => add(3));
  await settle();
  assert.ok(Math.abs((await state()).top-paused) <= 1, 'Schon leichtes Hochscrollen pausiert');

  await page.evaluate(() => { chat.beforeLayout(); list.style.height='120px'; chat.afterLayout(); });
  await settle();
  assert.ok(Math.abs((await state()).top-paused) <= 1, 'Tastatur-/Größenänderung bewahrt Leseposition');
  await page.evaluate(() => { chat.beforeLayout(); list.style.display='none'; chat.afterLayout(); add(3); });
  await settle();
  await page.evaluate(() => { chat.beforeLayout(); list.style.display='flex'; chat.afterLayout(); });
  await settle();
  assert.ok(Math.abs((await state()).top-paused) <= 1, 'Mobiler Chat kehrt zur Leseposition zurück');

  await page.evaluate(() => { list.scrollTop=list.scrollHeight; });
  await settle();
  await page.evaluate(() => add(2));
  await settle();
  assert.ok((await state()).distance <= 2, 'Am Ende wird das Folgen wieder aktiviert');
  await page.evaluate(() => { chat.beforeLayout(); list.style.height='280px'; chat.afterLayout(); });
  await settle();
  assert.ok((await state()).distance <= 2, 'Folgen bleibt bei Größenänderung aktiv');
  await page.evaluate(() => { list.lastElementChild.textContent += ' längere Nachricht'.repeat(20); });
  await settle();
  assert.ok((await state()).distance <= 2, 'Nachträglicher Zeilenumbruch folgt dem Ende');

  await page.evaluate(() => { add(160); list.scrollTop=900; });
  await settle();
  const anchor = await page.evaluate(() => {
    const row=Array.from(list.children).find(n=>n.offsetTop>=list.scrollTop+list.offsetTop);
    window.anchor=row;
    return row.getBoundingClientRect().top;
  });
  await page.evaluate(() => add(4));
  await settle();
  const anchorAfter = await page.evaluate(() => anchor.getBoundingClientRect().top);
  assert.ok(Math.abs(anchorAfter-anchor)<=1, 'Begrenzung auf 160 Nachrichten verschiebt gelesenen Text nicht');
  assert.equal((await state()).count,160);
  await page.evaluate(() => { list.replaceChildren(); chat.reset(); add(40); });
  await settle();
  assert.ok((await state()).distance <= 2, 'Neuer Raum startet mit automatischem Folgen');
  console.log('✓ Chat: Folgen, Hochscrollen, Fortsetzen, Tastatur, Umbruch und Verlaufsbegrenzung');
} finally {
  await browser.close();
}
