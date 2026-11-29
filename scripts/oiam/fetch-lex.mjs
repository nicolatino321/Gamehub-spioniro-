#!/usr/bin/env node
// One in a Million – Lexikon für scripts/build-oiam-catalog.mjs nach .cache/oiam/lex laden (npm run db:oiam-lex).
//   nouns.csv    deutsche Nomen aus dem Wiktionary (github.com/gambolputty/german-nouns, CC BY-SA 4.0)
//   de_full.txt  Worthäufigkeiten aus OpenSubtitles 2018 (github.com/hermitdave/FrequencyWords, CC BY-SA 4.0)
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.cache', 'oiam', 'lex');
const FILES = {
  'nouns.csv': 'https://raw.githubusercontent.com/gambolputty/german-nouns/main/german_nouns/nouns.csv',
  'de_full.txt': 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/de/de_full.txt',
};
mkdirSync(DIR, { recursive: true });
for (const [name, url] of Object.entries(FILES)) {
  const out = join(DIR, name);
  if (existsSync(out) && !process.argv.includes('--force')) { console.log(`vorhanden: ${name}`); continue; }
  const res = await fetch(url, { headers: { 'User-Agent': 'SpielhubQuizDataBuild/1.0' } });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log(`geladen: ${name}`);
}
