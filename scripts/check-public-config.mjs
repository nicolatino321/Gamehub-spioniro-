import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const textExtensions = new Set([
  '', '.css', '.html', '.js', '.json', '.md', '.mjs', '.sql', '.toml', '.txt', '.webmanifest', '.yml', '.yaml',
]);
const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(Boolean)
  .filter((file) => textExtensions.has(extname(file).toLowerCase()));
const forbidden = [
  { label: 'JWT', pattern: /eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/ },
  { label: 'Supabase Secret Key', pattern: /sb_secret_[A-Za-z0-9_-]{8,}/ },
  { label: 'privater Schlüssel', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];
const findings = [];

for (const file of files) {
  const source = await readFile(file, 'utf8').catch(() => '');
  for (const rule of forbidden) {
    if (rule.pattern.test(source)) findings.push(`${file}: ${rule.label}`);
  }
}

if (findings.length) {
  console.error(`Nicht öffentliche Zugangsdaten gefunden:\n${findings.join('\n')}`);
  process.exit(1);
}

console.log(`Sicherheitscheck: ${files.length} getrackte Textdateien ohne JWTs, Secret Keys oder private Schlüssel.`);
