#!/usr/bin/env node
// SEC-004: Netlify veröffentlicht das ganze Repo (publish = "."). Dieser Check sucht getrackte
// Dateien, die nur für die Entwicklung da sind, aber NICHT per 404-Regel in netlify.toml
// gesperrt sind – z. B. neue Doku, SQL, Skripte, Archive, Logs. Teil von npm run ci:check.
//   node scripts/check-public-files.mjs
// Doku: docs/SEO_UND_SICHERHEIT.md
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8');

// Alle erzwungenen 404-Regeln (from = "…", status = 404, force = true)
const blocks = [...toml.matchAll(/\[\[redirects\]\]([\s\S]*?)(?=\n\[\[|\n#|$)/g)]
  .map(m => m[1])
  .filter(b => /status\s*=\s*404/.test(b) && /force\s*=\s*true/.test(b))
  .map(b => b.match(/from\s*=\s*"([^"]+)"/)?.[1])
  .filter(Boolean);
const blocked = path => blocks.some(rule => rule.endsWith('/*') ? path.startsWith(rule.slice(0, -1)) : path === rule);

// Was gilt als intern?
const INTERNAL_DIRS = /^(supabase|scripts|server|docs|netlify|test-artifacts|test-results|dist|build|node_modules|\.claude|\.codex|\.supabase|\.vscode)\//;
const INTERNAL_EXT = /\.(md|sql|mjs|zip|log|py|ps1|sh|toml|ya?ml|lock|bak|env)$/i;
const INTERNAL_NAME = /(^|\/)(package(-lock)?\.json|\.gitignore|test[-.][^/]*\.html|test\.html)$/i;
// Bewusst öffentlich (Lizenzhinweise)
const ALLOW = /(^|\/)NOTICE\.md$/;

// getrackt + neu (noch nicht committet, aber nicht ignoriert)
const files = execFileSync('git', ['-c', 'safe.directory=*', 'ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\n').filter(Boolean).filter((f, i, a) => a.indexOf(f) === i);
const leaks = files.filter(f => (INTERNAL_DIRS.test(f) || INTERNAL_EXT.test(f) || INTERNAL_NAME.test(f)) && !ALLOW.test(f) && !blocked('/' + f));

// Gegenprobe: Dateien, die die Seite braucht, dürfen nicht gesperrt sein
const needed = ['/index.html', '/404.html', '/sw.js', '/env.js', '/legal-config.js', '/robots.txt', '/sitemap.xml', '/og-image.png', '/manifest.webmanifest'];
const wrong = needed.filter(blocked);

if (!blocks.length) { console.error('✗ Keine 404-Regeln in netlify.toml gefunden'); process.exit(1); }
if (leaks.length || wrong.length) {
  if (leaks.length) console.error('✗ Interne Dateien wären öffentlich – in netlify.toml (Abschnitt 1) sperren:\n  ' + leaks.join('\n  '));
  if (wrong.length) console.error('✗ Diese Dateien braucht die Seite, sie sind aber gesperrt:\n  ' + wrong.join('\n  '));
  process.exit(1);
}
console.log(`✓ Öffentliche Dateien: ${files.length} geprüft, ${blocks.length} Sperrregeln, nichts Internes offen.`);
