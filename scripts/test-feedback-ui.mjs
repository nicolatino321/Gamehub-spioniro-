// Feedback auf der Startseite: Knopf oben links, anonym senden, Name nur auf Wunsch, Admin-Liste (Reiter „Eingegangen“).
//   node scripts/serve-local.mjs 3100 &   node scripts/test-feedback-ui.mjs [http://127.0.0.1:3100] [--shots]
//   PW_CHANNEL=chrome nutzt das installierte Chrome. Der Server wird nachgebaut (Routen), die echte Datenbank bleibt unberührt.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = (process.argv.find(a => a.startsWith('http')) || 'http://127.0.0.1:3100').replace(/\/$/, '');
const shots = process.argv.includes('--shots');
const OUT = 'test-artifacts/feedback';
if (shots) mkdirSync(OUT, { recursive: true });
let failures = 0, checks = 0;
const ok = (c, m) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m); } };
const browser = await chromium.launch(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {});
const errors = [];

/** Nachgebauter Server: speichert wie 83_feedback.sql (anonym, Name nur bei share). */
function fakeServer() {
  const db = { rows: [], seq: 0, calls: [] };
  const handler = async route => {
    const url = new URL(route.request().url()), name = url.pathname.split('/').pop();
    const a = JSON.parse(route.request().postData() || '{}');
    db.calls.push({ name, a });
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (db.missing) return json({ message: 'Could not find the function public.' + name }, 404);
    if (name === 'feedback_submit') {
      if (String(a.p_message || '').trim().length < 3) return json({ message: 'Bitte schreib etwas mehr.' }, 400);
      if (a.p_share_name && !a.p_username) return json({ message: 'account not found' }, 400);
      db.rows.push({ id: ++db.seq, created_at: new Date().toISOString(), kind: a.p_kind, message: a.p_message.trim(), author_name: a.p_share_name ? 'Anna' : null, status: 'new' });
      return json(null);
    }
    if (name === 'feedback_list') {
      if (a.p_username !== 'boss') return json({ message: 'Keine Berechtigung' }, 400);
      const items = db.rows.filter(r => !a.p_status || r.status === a.p_status).slice().reverse();
      return json({ new_count: db.rows.filter(r => r.status === 'new').length, total: db.rows.length, items });
    }
    if (name === 'feedback_set_status') { const r = db.rows.find(x => x.id === a.p_id); if (r) r.status = a.p_status; return json(null); }
    if (name === 'feedback_delete') { db.rows = db.rows.filter(x => x.id !== a.p_id); return json(null); }
    return route.fallback();
  };
  return { db, handler };
}
async function open(vp, srv, who) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: !!vp.touch, isMobile: !!vp.touch });
  await ctx.addInitScript(() => { try { localStorage.setItem('spioniro-privacy-choice', JSON.stringify({ v: 1 })); } catch (_) {} });
  await ctx.route('**/rest/v1/rpc/feedback_*', srv.handler);
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#hubFeedbackBtn');
  await page.waitForFunction(() => window.SpioniroFeedback && window.SpioniroAccount && window.SpioniroAccount.onChange, null, { timeout: 20000 });
  if (who) await page.evaluate(w => {
    const A = window.SpioniroAccount;
    A.isLoggedIn = () => true; A.getUsername = () => w.u; A.getCode = () => w.c; A.getSnapshot = () => ({ role: w.role || null, username: w.u });
  }, who);
  return { ctx, page };
}

try {
  const srv = fakeServer();
  console.log('Gast (anonym)');
  {
    const { ctx, page } = await open({ width: 1280, height: 800 }, srv, null);
    const b = await page.locator('#hubFeedbackBtn').boundingBox(), pill = await page.locator('#hubOnlinePill').boundingBox().catch(() => null);
    ok(b && b.x < 400 && b.y < 80, 'Feedback-Knopf sitzt oben links in der Leiste');
    ok(!pill || pill.x + pill.width <= b.x + 1, 'Knopf überdeckt die Online-Anzeige nicht');
    await page.click('#hubFeedbackBtn');
    await page.waitForSelector('#fbModal.is-open');
    ok(await page.locator('#fbShareBox').isDisabled(), 'ohne Anmeldung: „Namen mitsenden“ ist nicht wählbar');
    ok(/anonym/i.test(await page.locator('.fb-privacy').innerText()), 'Hinweis: standardmäßig anonym');
    ok(await page.locator('.fb-tabs').isHidden(), 'Gäste sehen keinen Reiter „Eingegangen“');
    await page.click('#fbSend');
    ok(/mehr/.test(await page.locator('#fbMsg').innerText()), 'leere Nachricht wird abgelehnt');
    await page.click('[data-kind="bug"]');
    await page.fill('#fbText', 'Beim Poker hängt manchmal die Karte.');
    ok(/^37 \/ 1000$|^\d+ \/ 1000$/.test(await page.locator('#fbCount').innerText()), 'Zeichenzähler');
    if (shots) await page.screenshot({ path: `${OUT}/formular-desktop.png` });
    await page.click('#fbSend');
    await page.waitForFunction(() => /Danke/.test(document.getElementById('fbMsg').textContent), null, { timeout: 5000 });
    ok(true, 'Danke-Meldung nach dem Senden');
    const call = srv.db.calls.find(c => c.name === 'feedback_submit');
    ok(call && call.a.p_share_name === false && !('p_username' in call.a) && !('p_code' in call.a), 'gesendet ohne Name, ohne Benutzername, ohne Code');
    ok(call && call.a.p_kind === 'bug' && call.a.p_client && call.a.p_client.length >= 16, 'Art „Fehler“ und Geräte-Schlüssel nur für die Spam-Bremse');
    ok(srv.db.rows.length === 1 && srv.db.rows[0].author_name === null, 'auf dem Server anonym gespeichert');
    ok(await page.locator('#fbText').inputValue() === '', 'Feld ist nach dem Senden leer');
    srv.db.missing = true;
    await page.fill('#fbText', 'Noch eine Idee für später'); await page.click('#fbSend');
    await page.waitForFunction(() => /noch nicht eingerichtet/.test(document.getElementById('fbMsg').textContent), null, { timeout: 5000 });
    ok(true, 'fehlt die Datenbank-Einrichtung, kommt eine verständliche Meldung');
    srv.db.missing = false;
    await page.keyboard.press('Escape');
    ok(await page.locator('#fbModal.is-open').count() === 0, 'Escape schließt das Fenster');
    await ctx.close();
  }

  console.log('Angemeldet (Name auf Wunsch)');
  {
    const { ctx, page } = await open({ width: 390, height: 844, touch: true }, srv, { u: 'anna', c: 'ABCD' });
    const b = await page.locator('#hubFeedbackBtn').boundingBox();
    ok(b && b.width >= 40 && b.height >= 40 && b.x < 200, 'Handy: Knopf als Symbol oben links, gut tippbar');
    await page.click('#hubFeedbackBtn');
    await page.waitForSelector('#fbModal.is-open');
    ok(await page.locator('#fbShareBox').isEnabled() && !(await page.locator('#fbShareBox').isChecked()), 'angemeldet: Namen-Schalter wählbar, standardmäßig AUS');
    await page.fill('#fbText', 'Mehr Skins für die Minigolf-Bälle bitte!');
    await page.click('#fbSend');
    await page.waitForFunction(() => /Danke/.test(document.getElementById('fbMsg').textContent), null, { timeout: 5000 });
    let call = srv.db.calls.filter(c => c.name === 'feedback_submit').pop();
    ok(call.a.p_share_name === false && !('p_username' in call.a), 'angemeldet, Schalter aus: trotzdem anonym gesendet');
    await page.fill('#fbText', 'Bitte mit meinem Namen: der Chat ist super.');
    await page.locator('#fbShare').click();
    ok(await page.locator('#fbShareBox').isChecked(), 'Schalter „Meinen Namen mitsenden“');
    if (shots) await page.screenshot({ path: `${OUT}/formular-handy.png` });
    await page.click('#fbSend');
    await page.waitForFunction(() => /mit deinem Namen/.test(document.getElementById('fbMsg').textContent), null, { timeout: 5000 });
    call = srv.db.calls.filter(c => c.name === 'feedback_submit').pop();
    ok(call.a.p_share_name === true && call.a.p_username === 'anna' && call.a.p_code === 'ABCD', 'mit Wunsch: Name wird mitgesendet');
    ok(srv.db.rows.some(r => r.author_name === 'Anna') && srv.db.rows.filter(r => r.author_name === null).length === 2, 'Server: genau ein Eintrag mit Namen, die anderen anonym');
    ok(await page.locator('.fb-tabs').isHidden(), 'normale Konten sehen keine Liste');
    await ctx.close();
  }

  console.log('Admin sieht alles');
  {
    const { ctx, page } = await open({ width: 1280, height: 800 }, srv, { u: 'boss', c: 'WXYZ', role: 'dev' });
    await page.evaluate(() => window.SpioniroFeedback.refreshCount());
    await page.waitForFunction(() => { const b = document.querySelector('#hubFeedbackBtn .fb-badge'); return b && !b.hidden && b.textContent === '3'; }, null, { timeout: 5000 });
    ok(true, 'am Knopf steht die Zahl neuer Nachrichten (3)');
    await page.click('#hubFeedbackBtn');
    await page.waitForSelector('#fbModal.is-open');
    ok(await page.locator('.fb-tabs').isVisible(), 'Admin hat den Reiter „Eingegangen“');
    await page.click('[data-fb-tab="inbox"]');
    await page.waitForSelector('.fb-item');
    const items = await page.locator('.fb-item').allInnerTexts();
    ok(items.length === 3, 'alle 3 neuen Nachrichten stehen in der Liste');
    ok(items.filter(t => /Anonym/.test(t)).length === 2 && items.filter(t => /Anna/.test(t)).length === 1, 'zwei „Anonym“, eine mit Namen „Anna“');
    ok(items.some(t => /Fehler/.test(t) && /Poker/.test(t)), 'Art und Text sichtbar');
    if (shots) await page.screenshot({ path: `${OUT}/admin-liste.png` });
    await page.locator('.fb-item [data-act="read"]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.fb-item').length === 2, null, { timeout: 5000 });
    ok(srv.db.rows.filter(r => r.status === 'read').length === 1, 'als gelesen markieren (verschwindet aus „Neu“)');
    await page.click('[data-filter="all"]');
    await page.waitForFunction(() => document.querySelectorAll('.fb-item').length === 3, null, { timeout: 5000 });
    ok(true, '„Alle“ zeigt auch Gelesene');
    await page.locator('.fb-item [data-act="delete"]').first().click();
    await page.locator('[data-ok]').click({ timeout: 4000 });       // Rückfrage „Löschen?“ liegt sichtbar über dem Fenster
    await page.waitForFunction(() => document.querySelectorAll('.fb-item').length === 2, null, { timeout: 5000 }).catch(() => {});
    ok(srv.db.rows.length === 2, 'Löschen entfernt die Nachricht');
    await ctx.close();
  }
} catch (e) { failures++; console.log('✗ Testabbruch: ' + (e && e.stack || e)); }

ok(errors.length === 0, 'keine Seitenfehler' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
await browser.close();
console.log(`\n${checks - failures}/${checks} Prüfungen bestanden`);
process.exit(failures ? 1 : 0);
