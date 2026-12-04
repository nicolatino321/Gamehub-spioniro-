// Abzeichen-Sichtbarkeit (Stand 01.12.2026): Rolle verified = „Beta-Tester" → nirgends ein Abzeichen (nur das eigene Konto
// zeigt die Rolle in den Einstellungen); Rolle support = „Verifiziert" → blauer Instagram-Haken überall; Admin: ADMIN-Abzeichen + Haken.
// Prüft player-identity.js (render/badgesHtml) und SpioniroAccount.badgeHtml (eigenes Konto).
// Aufruf: SPIONIRO_TEST_URL=http://127.0.0.1:3100 node scripts/test-badge-visibility.mjs
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const base = process.env.SPIONIRO_TEST_URL || process.argv[2] || 'http://127.0.0.1:3100';
const browser = await chromium.launch({ headless: true });
let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/games/minesweeper/`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.SpioniroPlayerIdentity && window.SpioniroAccount && window.SpioniroSocial);
  const r = await page.evaluate(() => {
    const P = window.SpioniroPlayerIdentity;
    const has = (html, cls) => html.includes(cls);
    const row = badges => ({ user_id: '00000000-0000-4000-8000-000000000001', display_name: 'Lia', badges });
    const out = {};
    const cases = {
      verified: ['verified'], support: ['support', 'verified'], dev: ['developer', 'verified'], none: [],
    };
    for (const [k, b] of Object.entries(cases)) {
      const list = P.render(row(b), { link: true });
      const prof = P.render(row(b), { profile: true });
      out[k] = {
        listCheck: has(list, 'spi-badge-verified'), listDev: has(list, 'spi-badge-developer'),
        profCheck: has(prof, 'spi-badge-verified'), profDev: has(prof, 'spi-badge-developer'),
        badgeCount: (prof.match(/class="spi-badge /g) || []).length,
        undef: /undefined/.test(list + prof),
      };
    }
    out.roleSupport = has(P.render({ name: 'x', role: 'support' }), 'spi-badge-verified');
    out.roleVerified = has(P.render({ name: 'x', role: 'verified' }), 'spi-badge-verified');
    out.roleDev = has(P.render({ name: 'x', role: 'dev' }), 'spi-badge-developer');
    out.accountOwn = has(window.SpioniroAccount.badgeHtml(['verified']), 'spi-badge-verified');
    out.accountRole = has(window.SpioniroAccount.badgeHtml('verified'), 'spi-badge-verified');
    out.accountSupport = has(window.SpioniroAccount.badgeHtml('support'), 'spi-badge-verified');
    out.blueSvg = /fill="#0095f6"/.test(P.render(row(['support', 'verified']), { link: true })) && /<svg/.test(P.render(row(['support', 'verified']), { link: true }));
    return out;
  });
  ok(!r.verified.listCheck && !r.verified.profCheck && r.verified.badgeCount === 0, 'Beta-Tester: kein Abzeichen, weder in Listen noch im Profil');
  ok(r.support.listCheck && r.support.profCheck, 'Verifiziert (support): Haken überall');
  ok(r.support.badgeCount === 1, 'Support-Markierung wird nicht gezeichnet');
  ok(r.blueSvg, 'Haken ist das blaue Instagram-Zeichen (SVG, #0095f6)');
  ok(r.dev.listCheck && r.dev.listDev && r.dev.profCheck && r.dev.profDev, 'Dev: DEV + Häkchen überall');
  ok(!r.none.listCheck && !r.none.profCheck, 'Ohne Rolle: nichts');
  ok(Object.values(r).every(v => typeof v !== 'object' || !v.undef), 'kein „undefined“ im HTML');
  ok(r.roleSupport && !r.roleVerified && r.roleDev, 'Rollen-Fallback (z. B. Casino) richtig');
  ok(!r.accountOwn && !r.accountRole, 'Eigenes Konto als Beta-Tester: kein Abzeichen (die Rolle steht in den Einstellungen)');
  ok(r.accountSupport, 'Eigenes Konto als Verifiziert: blauer Haken');
  ok(errors.length === 0, 'keine Seitenfehler: ' + errors.join(' | '));
  console.log(`✓ Abzeichen-Sichtbarkeit: ${checks} Prüfungen bestanden`);
} finally {
  await browser.close();
}
