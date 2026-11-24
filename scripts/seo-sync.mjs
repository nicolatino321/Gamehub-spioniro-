#!/usr/bin/env node
// SEO-Sync (Doku: docs/SEO_UND_SICHERHEIT.md). Quelle: scripts/seo-pages.mjs + GAMES/CATEGORIES in index.html.
//
//   node scripts/seo-sync.mjs           schreibt alle Seiten + sitemap.xml
//   node scripts/seo-sync.mjs --check   prüft nur (Exit 1 bei Abweichung) – Teil von npm run ci:check
//
// Pro Seite verwaltet das Skript genau zwei markierte Blöcke (nie von Hand ändern):
//   <!-- seo:head --> … <!-- /seo:head -->   description, robots, canonical, Open Graph, Twitter, JSON-LD
//   <!-- seo:body --> … <!-- /seo:body -->   unsichtbare <h1> (falls die Seite keine hat) + <noscript>-Hinweis
// Im Hub zusätzlich <!-- seo:hub --> … <!-- /seo:hub -->: statische Spieleliste mit Links (ohne JavaScript
// lesbar; das Hub-Script ersetzt sie beim Start durch die Kacheln).
// Außerdem setzt es <title> und entfernt doppelte description/robots/canonical/og-Tags außerhalb des Blocks.
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { SITE, PAGES, BLOCKED_HTML } from './seo-pages.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const read = f => readFileSync(join(ROOT, f), 'utf8');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const abs = p => SITE.origin + p;
const problems = [];
const changed = [];

// ── Hub-Spieleliste aus index.html lesen (eine Quelle der Wahrheit) ─────────
function hubConfig(html) {
  const grab = name => {
    const m = html.match(new RegExp(`const ${name}=(\\[[\\s\\S]*?\\n\\s*\\]);`));
    if (!m) throw new Error(`${name} in index.html nicht gefunden`);
    return vm.runInNewContext('(' + m[1] + ')', {});
  };
  return { categories: grab('CATEGORIES'), games: grab('GAMES') };
}

// ── Blöcke bauen ────────────────────────────────────────────────────────────
function jsonLd(page, hubGames) {
  const publisher = { '@type': 'Organization', name: SITE.name, url: SITE.origin + '/', logo: abs('/logo-512.png') };
  if (page.type === 'hub') {
    return {
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'WebSite', '@id': SITE.origin + '/#website', name: SITE.name, url: SITE.origin + '/', inLanguage: 'de-DE', description: page.description, publisher },
        { '@type': 'ItemList', name: 'Spiele auf Spioniro', itemListElement: hubGames.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(g.url), name: g.name })) },
      ],
    };
  }
  return {
    '@context': 'https://schema.org', '@type': 'VideoGame',
    name: page.name, description: page.description, url: abs(page.path), image: abs(SITE.image),
    inLanguage: 'de', genre: page.genre, gamePlatform: 'Webbrowser', applicationCategory: 'Game', operatingSystem: 'Webbrowser',
    isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    publisher, isPartOf: { '@id': SITE.origin + '/#website' },
  };
}

function headBlock(page, hubGames) {
  const lines = [
    `<meta name="description" content="${esc(page.description)}">`,
    // Anzeigename des Spiels für page-chrome.js (gameTitle) – unabhängig vom SEO-Titel
    ...(page.type === 'game' ? [`<meta name="spioniro-game" content="${esc(page.name)}">`] : []),
    `<meta name="robots" content="${page.index ? 'index,follow,max-image-preview:large' : 'noindex,follow'}">`,
  ];
  if (page.index) {
    const url = abs(page.path);
    lines.push(
      `<link rel="canonical" href="${url}">`,
      `<meta property="og:type" content="website">`,
      `<meta property="og:site_name" content="${SITE.name}">`,
      `<meta property="og:locale" content="de_DE">`,
      `<meta property="og:title" content="${esc(page.title)}">`,
      `<meta property="og:description" content="${esc(page.description)}">`,
      `<meta property="og:url" content="${url}">`,
      `<meta property="og:image" content="${abs(SITE.image)}">`,
      `<meta property="og:image:width" content="1200">`,
      `<meta property="og:image:height" content="630">`,
      `<meta property="og:image:alt" content="${esc(SITE.imageAlt)}">`,
      `<meta name="twitter:card" content="summary_large_image">`,
      `<script type="application/ld+json">${JSON.stringify(jsonLd(page, hubGames)).replace(/</g, '\\u003c')}</script>`,
    );
  }
  return `<!-- seo:head (generiert: scripts/seo-sync.mjs) -->\n  ${lines.join('\n  ')}\n  <!-- /seo:head -->`;
}

const SR_ONLY = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0';
const NOSCRIPT_BOX = 'display:block;max-width:560px;margin:24px auto;padding:18px 20px;border:3px solid #150f2b;border-radius:16px;background:#fff7ea;color:#24183f;font:16px/1.5 system-ui,sans-serif';

function bodyBlock(page, needsH1) {
  const parts = [];
  if (needsH1) parts.push(`<h1 style="${SR_ONLY}">${esc(page.h1 || page.name)}</h1>`);
  if (page.type === 'game') {
    parts.push(`<noscript><div style="${NOSCRIPT_BOX}"><p style="margin:0 0 8px"><strong>${esc(page.name)}</strong> – ${esc(page.description)}</p>` +
      `<p style="margin:0">Dieses Spiel braucht JavaScript. Bitte aktiviere es in deinem Browser. <a href="/" style="color:#7e22ce">Zum Spielehub</a></p></div></noscript>`);
  }
  if (!parts.length) return '';
  return `<!-- seo:body (generiert: scripts/seo-sync.mjs) -->\n  ${parts.join('\n  ')}\n  <!-- /seo:body -->`;
}

function hubBlock(categories, hubGames, pagesByPath) {
  const sections = categories.map(c => {
    const list = hubGames.filter(g => g.category === c.id);
    if (!list.length) return '';
    const items = list.map(g => {
      const p = pagesByPath.get(g.url);
      const desc = p ? p.description : (g.desc || '');
      return `<li><a href="${esc(g.url)}">${esc(g.name)}</a>${desc ? ' – ' + esc(desc) : ''}</li>`;
    }).join('\n        ');
    return `<section class="cat-section seo-static" aria-labelledby="seo-cat-${c.id}">\n      <h2 class="cat-head" id="seo-cat-${c.id}">${esc(c.label)}</h2>\n      <ul class="seo-list">\n        ${items}\n      </ul>\n    </section>`;
  }).filter(Boolean).join('\n    ');
  return `<!-- seo:hub (generiert: scripts/seo-sync.mjs) -->\n    ${sections}\n    <!-- /seo:hub -->`;
}

// ── Einfügen/Ersetzen ───────────────────────────────────────────────────────
const between = (html, tag) => new RegExp(`[ \\t]*<!-- ${tag}[^>]*-->[\\s\\S]*?<!-- /${tag} -->\\r?\\n?`);

function stripDuplicates(head) {
  return head
    .replace(/[ \t]*<meta\s+name=["'](?:description|robots|twitter:[^"']*)["'][^>]*>[ \t]*\r?\n?/gi, '')
    .replace(/[ \t]*<meta\s+property=["']og:[^"']*["'][^>]*>[ \t]*\r?\n?/gi, '')
    .replace(/[ \t]*<link\s+rel=["']canonical["'][^>]*>[ \t]*\r?\n?/gi, '')
    .replace(/[ \t]*<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>[ \t]*\r?\n?/gi, '');
}

function apply(html, page, hubGames, categories, pagesByPath) {
  const nl = html.includes('\r\n') ? '\r\n' : '\n';
  html = html.replace(/\r\n/g, '\n');
  // alte Blöcke raus
  html = html.replace(between(html, 'seo:head'), '').replace(between(html, 'seo:body'), '');
  // <title>
  if (page.title) {
    if (!/<title>[\s\S]*?<\/title>/i.test(html)) problems.push(`${page.file}: kein <title>`);
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${esc(page.title)}</title>`);
  }
  // Kopf: Duplikate entfernen, Block vor </head>
  const headEnd = html.search(/<\/head>/i);
  if (headEnd < 0) { problems.push(`${page.file}: kein </head>`); return html; }
  let head = stripDuplicates(html.slice(0, headEnd));
  if (!/\n$/.test(head)) head += '\n';
  html = head + '  ' + headBlock(page, hubGames) + '\n' + html.slice(headEnd);
  // Hub: statische Liste in #gameSections
  if (page.type === 'hub') {
    const re = /(<div id="gameSections">)[\s\S]*?(<\/div>\s*\n\s*<footer)/;
    if (!re.test(html)) problems.push(`${page.file}: <div id="gameSections"> nicht gefunden`);
    html = html.replace(re, (m, a, b) => `${a}\n    ${hubBlock(categories, hubGames, pagesByPath)}\n    ${b.replace(/^<\/div>\s*/, '</div>\n\n    ')}`);
  }
  // Body: H1 + noscript direkt nach <body>
  if (page.index) {
    const visibleH1 = (html.match(/<h1[\s>]/gi) || []).length;
    const block = bodyBlock(page, visibleH1 === 0);
    if (block) html = html.replace(/(<body[^>]*>)\n?/i, `$1\n  ${block}\n`);
  }
  return html.replace(/\n/g, nl);
}

// ── Prüfungen ───────────────────────────────────────────────────────────────
function validate(page, html) {
  const h = html.replace(/\r\n/g, '\n');
  const count = re => (h.match(re) || []).length;
  if (page.untouched) {
    if (!/<meta\s+name=["']robots["'][^>]*noindex/i.test(h)) problems.push(`${page.file}: muss noindex haben`);
    return;
  }
  if (count(/<meta\s+name=["']description["']/gi) !== 1) problems.push(`${page.file}: description ${count(/<meta\s+name=["']description["']/gi)}×`);
  if (count(/<meta\s+name=["']robots["']/gi) !== 1) problems.push(`${page.file}: robots ${count(/<meta\s+name=["']robots["']/gi)}×`);
  const d = page.description || '';
  if (d.length < 40 || d.length > 165) problems.push(`${page.file}: description ${d.length} Zeichen (40–165)`);
  if (page.index) {
    const h1 = count(/<h1[\s>]/gi);
    if (h1 !== 1) problems.push(`${page.file}: ${h1} <h1> (genau 1 nötig)`);
    if (count(/rel=["']canonical["']/gi) !== 1) problems.push(`${page.file}: canonical fehlt/doppelt`);
    if (!page.title || page.title.length > 70) problems.push(`${page.file}: title fehlt oder > 70 Zeichen`);
    const ld = h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    try { JSON.parse(ld[1]); } catch { problems.push(`${page.file}: JSON-LD ungültig`); }
  }
}

function lastmod(file) {
  try {
    const dirty = execFileSync('git', ['-c', 'safe.directory=*', 'status', '--porcelain', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (!dirty) {
      const d = execFileSync('git', ['-c', 'safe.directory=*', 'log', '-1', '--format=%cs', '--', file], { cwd: ROOT, encoding: 'utf8' }).trim();
      if (d) return d;
    }
  } catch {}
  return statSync(join(ROOT, file)).mtime.toISOString().slice(0, 10);
}

function sitemap(previous) {
  const old = new Map([...(previous || '').matchAll(/<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>/g)].map(m => [m[1], m[2]]));
  const urls = PAGES.filter(p => p.index).map(p => {
    const loc = abs(p.path);
    // Im Prüfmodus das gespeicherte Datum übernehmen – sonst schlägt der Check nach jedem Commit fehl
    const date = CHECK && old.has(loc) ? old.get(loc) : lastmod(p.file);
    return `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${date}</lastmod>\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- generiert: scripts/seo-sync.mjs (Quelle scripts/seo-pages.mjs) -->\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

// ── Lauf ────────────────────────────────────────────────────────────────────
const { categories, games } = hubConfig(read('index.html'));
const hubGames = games.filter(g => g.url && !g.gate && g.status !== 'wip' && g.status !== 'soon');
const pagesByPath = new Map(PAGES.map(p => [p.path, p]));
for (const g of hubGames) if (!pagesByPath.get(g.url)?.index) problems.push(`Hub-Spiel ${g.name} (${g.url}) fehlt in seo-pages.mjs oder ist noindex`);
const titles = new Map();
for (const p of PAGES.filter(p => p.title)) {
  if (titles.has(p.title)) problems.push(`Titel doppelt: ${p.title}`);
  titles.set(p.title, p.file);
}

// Jede öffentliche HTML-Datei muss konfiguriert sein
const tracked = execFileSync('git', ['-c', 'safe.directory=*', 'ls-files', '*.html'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
  .concat(['404.html']);
const known = new Set(PAGES.map(p => p.file).concat(BLOCKED_HTML));
for (const f of new Set(tracked)) {
  if (/^(docs|supabase|scripts|server|test-artifacts|test-results|dist|build|netlify)\//.test(f)) continue;
  if (!known.has(f)) problems.push(`${f}: fehlt in scripts/seo-pages.mjs (index oder noindex eintragen)`);
}

for (const page of PAGES) {
  const before = read(page.file);
  const after = page.untouched ? before : apply(before, page, hubGames, categories, pagesByPath);
  validate(page, after);
  if (after !== before) { changed.push(page.file); if (!CHECK) writeFileSync(join(ROOT, page.file), after); }
}
const smBefore = read('sitemap.xml');
const smAfter = sitemap(smBefore);
if (smAfter !== smBefore) { changed.push('sitemap.xml'); if (!CHECK) writeFileSync(join(ROOT, 'sitemap.xml'), smAfter); }

if (problems.length) { console.error('SEO-Probleme:\n  ' + problems.join('\n  ')); process.exitCode = 1; }
if (CHECK) {
  if (changed.length) { console.error('Nicht synchron (npm run seo:sync ausführen):\n  ' + changed.join('\n  ')); process.exitCode = 1; }
  else if (!problems.length) console.log(`✓ SEO: ${PAGES.length} Seiten, ${PAGES.filter(p => p.index).length} in der Sitemap – alles aktuell.`);
} else {
  console.log(`SEO-Sync: ${changed.length} Datei(en) aktualisiert${changed.length ? ':\n  ' + changed.join('\n  ') : ''}`);
}
