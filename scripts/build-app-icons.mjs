// Rebuild the approved Spioniro S icon family: node scripts/build-app-icons.mjs
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = new URL('../', import.meta.url);
const letter = 'M91 27Q75 15 53 20Q30 24 31 44Q32 61 60 64L72 66Q83 70 74 77Q63 86 39 73L29 93Q52 109 78 101Q104 94 101 74Q99 56 73 52L59 50Q49 48 54 42Q63 34 82 45Z';
const star = 'M100 13L104 23L115 27L104 31L100 42L96 31L85 27L96 23Z';
const mark = `<path d="${letter}" fill="#150f2b" stroke="#150f2b" stroke-width="9" stroke-linejoin="round" transform="translate(0 5)"/><path d="${letter}" fill="#ff5fa2" stroke="#150f2b" stroke-width="5" stroke-linejoin="round"/><path d="${star}" fill="#ffd23f" stroke="#150f2b" stroke-width="3" stroke-linejoin="round"/>`;
const svg = (maskable = false) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="Spioniro"><rect width="128" height="128" rx="${maskable ? 0 : 30}" fill="#2b2152"/>${maskable ? `<g transform="translate(20.48 20.48) scale(.68)">${mark}</g>` : mark}</svg>\n`;
const regular = svg();
const maskable = svg(true);
await writeFile(new URL('favicon.svg', root), regular);
await writeFile(new URL('logo.svg', root), regular);
await writeFile(new URL('icon-maskable.svg', root), maskable);
// Safari pinned tabs need a monochrome silhouette, without the square background.
await writeFile(new URL('favicon-mask.svg', root), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><path d="${letter}"/><path d="${star}"/></svg>\n`);

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, size, source] of [
    ['favicon-16.png', 16, regular], ['favicon-32.png', 32, regular],
    ['apple-touch-icon.png', 180, regular],
    ['logo-192.png', 192, regular], ['logo-512.png', 512, regular],
    ['icon-maskable-192.png', 192, maskable], ['icon-maskable-512.png', 512, maskable],
  ]) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;width:100%;height:100%;background:transparent}svg{display:block;width:100%;height:100%}</style>${source}`);
    await page.screenshot({ path: fileURLToPath(new URL(name, root)), omitBackground: true });
    console.log(`${name}: ${size}×${size}`);
  }
} finally {
  await browser.close();
}
