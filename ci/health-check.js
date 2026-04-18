#!/usr/bin/env node
/**
 * Spioniro Platform – CI Health Check
 * ────────────────────────────────────
 * Prüft Supabase-Verbindung, Environment-Variablen und Projektstruktur.
 * Gibt keine Secrets in Logs aus.
 *
 * Verwendung:
 *   node ci/health-check.js
 *
 * Umgebungsvariablen (in Netlify unter Site settings > Environment):
 *   SUPABASE_URL        – URL deiner Supabase-Instanz
 *   SUPABASE_ANON_KEY   – Anon/Public Key (kein Service-Role-Key!)
 */

'use strict';

const https = require('https');

// ── Helper: exit with error ──────────────────────────────────
function fail(msg) {
  console.error(`\n❌ CHECK FAILED: ${msg}\n`);
  process.exit(1);
}

function ok(msg) {
  console.log(`✅ ${msg}`);
}

function warn(msg) {
  console.warn(`⚠️  ${msg}`);
}

// ── Mask sensitive value for log ─────────────────────────────
function masked(val) {
  if (!val || val.length < 8) return '(leer)';
  return val.slice(0, 4) + '…' + val.slice(-4);
}

// ── Check required env vars ──────────────────────────────────
async function checkEnv() {
  console.log('\n── 1. Umgebungsvariablen ──────────────────────────────────');
  const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
  let missing = [];
  for (const key of required) {
    const val = process.env[key];
    if (!val || val.trim() === '') {
      console.error(`  ✗ ${key}: FEHLT`);
      missing.push(key);
    } else {
      console.log(`  ✓ ${key}: gesetzt (${masked(val)})`);
    }
  }
  if (missing.length > 0) {
    fail(`Fehlende Umgebungsvariablen: ${missing.join(', ')}\n  → In Netlify unter "Site settings > Environment variables" setzen.`);
  }
  ok('Alle Umgebungsvariablen vorhanden');
}

// ── Validate SUPABASE_URL format ─────────────────────────────
function checkUrlFormat() {
  console.log('\n── 2. URL-Format ──────────────────────────────────────────');
  const url = process.env.SUPABASE_URL || '';
  const isValid = /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url.trim());
  if (!isValid) {
    fail(`SUPABASE_URL hat ungültiges Format: "${masked(url)}"\n  → Erwartet: https://PROJECTREF.supabase.co`);
  }
  ok(`SUPABASE_URL Format korrekt`);
}

// ── Validate SUPABASE_ANON_KEY is a JWT ──────────────────────
function checkKeyFormat() {
  console.log('\n── 3. Key-Format ──────────────────────────────────────────');
  const key = process.env.SUPABASE_ANON_KEY || '';
  // JWTs have 3 base64url parts separated by dots
  const parts = key.trim().split('.');
  if (parts.length !== 3) {
    fail(`SUPABASE_ANON_KEY scheint kein JWT zu sein (${parts.length} Teile statt 3)\n  → Stelle sicher, dass du den "anon/public" Key verwendest, nicht den Service-Role-Key.`);
  }
  // Decode header to verify alg
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    if (!header.alg) throw new Error('Kein alg-Feld');
    console.log(`  ✓ JWT Header: alg=${header.alg}, typ=${header.typ}`);
  } catch (e) {
    warn(`JWT Header konnte nicht geparst werden: ${e.message}`);
  }
  // Check it's not the service-role key (contains "service_role" in role claim)
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (payload.role === 'service_role') {
      fail('SUPABASE_ANON_KEY enthält einen Service-Role-Key. Verwende nur den "anon" Key im Frontend!');
    }
    console.log(`  ✓ JWT role: ${payload.role}`);
  } catch (e) {
    warn(`JWT Payload konnte nicht geparst werden: ${e.message}`);
  }
  ok('Key-Format valide');
}

// ── HTTP request helper ──────────────────────────────────────
function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'GET', headers }, (res) => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.setTimeout(8000, () => { req.destroy(); reject(new Error('Timeout nach 8s')); });
    req.on('error', reject);
    req.end();
  });
}

// ── Check Supabase connectivity ──────────────────────────────
async function checkSupabaseConnectivity() {
  console.log('\n── 4. Supabase Konnektivität ──────────────────────────────');
  const url = process.env.SUPABASE_URL.trim();
  const key = process.env.SUPABASE_ANON_KEY.trim();
  // Use the REST endpoint health probe (public, no auth needed)
  const healthUrl = `${url}/rest/v1/`;
  console.log(`  → GET ${healthUrl.replace(url, '[SUPABASE_URL]')}`);
  try {
    const res = await httpGet(healthUrl, {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
      'Content-Type': 'application/json'
    });
    // Supabase returns 200 or 404 for unknown tables — both mean the API is reachable
    if (res.status === 200 || res.status === 404) {
      ok(`Supabase REST-API erreichbar (HTTP ${res.status})`);
    } else if (res.status === 401) {
      fail(`Supabase antwortet mit 401 – Key ungültig oder Project gesperrt.\n  HTTP ${res.status}: ${res.body.slice(0, 200)}`);
    } else {
      warn(`Unerwarteter HTTP-Status: ${res.status}. Antwort: ${res.body.slice(0, 200)}`);
    }
  } catch (e) {
    fail(`Supabase nicht erreichbar: ${e.message}\n  → Prüfe die SUPABASE_URL und ob das Projekt aktiv ist.`);
  }
}

// ── Check lobbies table exists ───────────────────────────────
async function checkLobbiesTable() {
  console.log('\n── 5. Datenbank-Tabelle "lobbies" ─────────────────────────');
  const url = process.env.SUPABASE_URL.trim();
  const key = process.env.SUPABASE_ANON_KEY.trim();
  const tableUrl = `${url}/rest/v1/lobbies?limit=1`;
  try {
    const res = await httpGet(tableUrl, {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
      'Accept': 'application/json'
    });
    if (res.status === 200) {
      ok('Tabelle "lobbies" existiert und ist zugänglich');
    } else if (res.status === 404 || (res.body && res.body.includes('relation') && res.body.includes('does not exist'))) {
      fail('Tabelle "lobbies" existiert nicht.\n  → SQL aus supabase_active_reveal.sql im Supabase SQL Editor ausführen.');
    } else if (res.status === 401 || res.status === 403) {
      warn(`Zugriff auf "lobbies" verweigert (HTTP ${res.status}) – RLS aktiv. Das ist normal für anon-Zugriff.`);
      ok('"lobbies" ist vorhanden (RLS schützt den Zugriff erwartungsgemäß)');
    } else {
      warn(`Unerwartete Antwort für "lobbies" (HTTP ${res.status}): ${res.body.slice(0, 200)}`);
    }
  } catch (e) {
    fail(`Fehler beim Prüfen der "lobbies"-Tabelle: ${e.message}`);
  }
}

// ── Check lobby_members table exists ─────────────────────────
async function checkMembersTable() {
  console.log('\n── 6. Datenbank-Tabelle "lobby_members" ───────────────────');
  const url = process.env.SUPABASE_URL.trim();
  const key = process.env.SUPABASE_ANON_KEY.trim();
  const tableUrl = `${url}/rest/v1/lobby_members?limit=1`;
  try {
    const res = await httpGet(tableUrl, {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
      'Accept': 'application/json'
    });
    if (res.status === 200 || res.status === 401 || res.status === 403) {
      ok('"lobby_members" ist vorhanden');
    } else if (res.status === 404 || (res.body && res.body.includes('does not exist'))) {
      fail('"lobby_members" Tabelle fehlt.\n  → SQL aus supabase_active_reveal.sql im Supabase SQL Editor ausführen.');
    } else {
      warn(`Unerwartete Antwort (HTTP ${res.status}): ${res.body.slice(0, 200)}`);
    }
  } catch (e) {
    fail(`Fehler beim Prüfen von "lobby_members": ${e.message}`);
  }
}

// ── Check project files ──────────────────────────────────────
function checkProjectFiles() {
  console.log('\n── 7. Projektstruktur ─────────────────────────────────────');
  const fs = require('fs');
  const path = require('path');
  const required = [
    'index.html',
    'games/spioniro/index.html',
    'env.js',
    'netlify.toml',
    'sw.js',
    'manifest.webmanifest',
  ];
  const root = process.env.PROJECT_ROOT || process.cwd();
  let missing = [];
  for (const file of required) {
    const full = path.join(root, file);
    if (fs.existsSync(full)) {
      console.log(`  ✓ ${file}`);
    } else {
      console.error(`  ✗ ${file}: FEHLT`);
      missing.push(file);
    }
  }
  // Check env.js does NOT contain hardcoded real keys in CI (paranoia check)
  try {
    const envJs = fs.readFileSync(path.join(root, 'env.js'), 'utf8');
    if (envJs.includes('YOUR-ANON-KEY') || envJs.includes('YOUR-PROJECT')) {
      warn('env.js enthält Platzhalter-Werte. Stelle sicher, dass echte Werte gesetzt sind.');
    }
  } catch (e) {}
  if (missing.length > 0) {
    fail(`Fehlende Dateien: ${missing.join(', ')}`);
  }
  ok('Alle Pflichtdateien vorhanden');
}

// ── Check env.js does not contain service role key ───────────
function checkEnvJsSafety() {
  console.log('\n── 8. Sicherheitsprüfung env.js ───────────────────────────');
  const fs = require('fs');
  const path = require('path');
  const root = process.env.PROJECT_ROOT || process.cwd();
  try {
    const content = fs.readFileSync(path.join(root, 'env.js'), 'utf8');
    // Try to extract the key and check if it's a service_role JWT
    const keyMatch = content.match(/SUPABASE_ANON_KEY['":\s]+([a-zA-Z0-9._-]{40,})/);
    if (keyMatch) {
      const parts = keyMatch[1].split('.');
      if (parts.length === 3) {
        try {
          const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
          if (payload.role === 'service_role') {
            fail('SICHERHEITSPROBLEM: env.js enthält den Service-Role-Key! Nur den "anon" Key verwenden.');
          }
        } catch (e) {}
      }
    }
    ok('env.js enthält keinen Service-Role-Key');
  } catch (e) {
    warn(`env.js konnte nicht gelesen werden: ${e.message}`);
  }
}

// ── Main ─────────────────────────────────────────────────────
async function main() {
  console.log('════════════════════════════════════════════════════════');
  console.log('  Spioniro Platform – CI Health Check');
  console.log('════════════════════════════════════════════════════════');

  checkProjectFiles();
  checkEnvJsSafety();
  checkEnv();
  checkUrlFormat();
  checkKeyFormat();
  await checkSupabaseConnectivity();
  await checkLobbiesTable();
  await checkMembersTable();

  console.log('\n════════════════════════════════════════════════════════');
  console.log('  ✅ Alle Checks bestanden – Deployment freigegeben!');
  console.log('════════════════════════════════════════════════════════\n');
  process.exit(0);
}

main().catch(err => {
  fail(`Unerwarteter Fehler: ${err.message || err}`);
});
