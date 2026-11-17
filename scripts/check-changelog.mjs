#!/usr/bin/env node
// Prüft den Versionsverlauf (changelog.js): oberster Eintrag = Version des Service Workers (sw.js), absteigend sortiert, gültige Arten/Daten.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const swVersion = Number((sw.match(/const CACHE = 'spy-platform-v(\d+)'/) || [])[1]);
assert.ok(swVersion > 0, 'sw.js: CACHE-Version nicht gefunden');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'changelog.js'), 'utf8'), sandbox);
const cl = sandbox.window.SpioniroChangelog;
assert.ok(cl && Array.isArray(cl.entries) && cl.entries.length, 'changelog.js: keine Einträge');

const kinds = new Set(['neu', 'update', 'fix', 'beta']);
let prev = Infinity;
for (const e of cl.entries) {
  assert.ok(Number.isInteger(e.v) && e.v < prev, `Version ${e.v}: nicht absteigend sortiert oder doppelt`);
  assert.ok(e.from == null || (Number.isInteger(e.from) && e.from <= e.v), `Version ${e.v}: "from" ungültig`);
  assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `Version ${e.v}: Datum ungültig`);
  assert.ok(e.title && e.items.length, `Version ${e.v}: Titel/Einträge fehlen`);
  for (const [kind, text] of e.items) assert.ok(kinds.has(kind) && String(text).trim().length > 5, `Version ${e.v}: ungültiger Eintrag (${kind})`);
  prev = e.from != null ? e.from : e.v;
}
assert.equal(cl.entries[0].v, swVersion, `Oberster Changelog-Eintrag (v${cl.entries[0].v}) ≠ sw.js (v${swVersion}) – bitte Eintrag in changelog.js ergänzen`);
assert.ok(/'\/changelog\.js'/.test(sw), 'sw.js: /changelog.js fehlt im PRECACHE');
console.log(`Changelog OK: ${cl.entries.length} Einträge, aktuelle Version ${swVersion}.`);
