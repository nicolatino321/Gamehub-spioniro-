#!/usr/bin/env node
/**
 * Spioniro Platform – CI Health Check
 * Validates: Supabase connectivity, env vars, Netlify config
 * Usage: node scripts/ci-check.js
 * 
 * SECURITY: Tokens are never logged. Only existence/validity is checked.
 */

'use strict';

const https = require('https');
const fs    = require('fs');
const path  = require('path');

// ── Result tracking ───────────────────────────────────
let failed = false;
const results = [];

function pass(label) {
  results.push({ ok: true, label });
  console.log(`  ✅  ${label}`);
}

function fail(label, reason) {
  failed = true;
  results.push({ ok: false, label, reason });
  console.error(`  ❌  ${label}`);
  console.error(`       → ${reason}`);
}

function section(title) {
  console.log(`\n── ${title} ──`);
}

// ── HTTP helper (no external deps) ────────────────────
function httpGet(url, headers = {}) {
  return new Promise((resolve, reject) => {
    try {
      const u = new URL(url);
      const opts = { hostname: u.hostname, path: u.pathname + u.search, method: 'GET', headers };
      const req = https.request(opts, res => {
        let body = '';
        res.on('data', d => { body += d; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.on('error', reject);
      req.setTimeout(8000, () => { req.destroy(); reject(new Error('timeout')); });
      req.end();
    } catch (e) { reject(e); }
  });
}

// ── 1. Environment Variables ───────────────────────────
function checkEnvVars() {
  section('Environment Variables');

  const required = ['SUPABASE_URL', 'SUPABASE_ANON_KEY'];
  const optional = ['NETLIFY_SITE_ID', 'NETLIFY_AUTH_TOKEN'];

  let allRequired = true;
  required.forEach(key => {
    const val = process.env[key];
    if (!val || val.trim() === '') {
      fail(`ENV: ${key}`, `${key} is missing or empty`);
      allRequired = false;
    } else {
      pass(`ENV: ${key} is set (${val.length} chars)`);
    }
  });

  optional.forEach(key => {
    const val = process.env[key];
    if (!val || val.trim() === '') {
      console.log(`  ⚠️   ENV: ${key} not set (optional)`);
    } else {
      pass(`ENV: ${key} is set`);
    }
  });

  // Validate SUPABASE_URL format (never log the value)
  const supaUrl = process.env.SUPABASE_URL || '';
  if (supaUrl && !supaUrl.startsWith('https://')) {
    fail('SUPABASE_URL format', 'Must start with https://');
    allRequired = false;
  }
  if (supaUrl && !supaUrl.includes('supabase.co') && !supaUrl.includes('supabase.io')) {
    console.log('  ⚠️   SUPABASE_URL: does not look like a standard Supabase URL');
  }

  // Validate SUPABASE_ANON_KEY is a JWT (3 parts)
  const anonKey = process.env.SUPABASE_ANON_KEY || '';
  if (anonKey && anonKey.split('.').length !== 3) {
    fail('SUPABASE_ANON_KEY format', 'Does not look like a JWT (expected 3 dot-separated parts)');
    allRequired = false;
  }

  return allRequired;
}

// ── 2. Supabase Connectivity ───────────────────────────
async function checkSupabase() {
  section('Supabase Connectivity');

  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_ANON_KEY || '';

  if (!url || !key) {
    fail('Supabase check skipped', 'Missing env vars (see above)');
    return;
  }

  // Health endpoint
  try {
    const res = await httpGet(`${url}/rest/v1/`, {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
    });
    if (res.status >= 200 && res.status < 400) {
      pass(`Supabase REST reachable (HTTP ${res.status})`);
    } else if (res.status === 401) {
      fail('Supabase REST', `HTTP 401 – SUPABASE_ANON_KEY may be invalid`);
    } else {
      fail('Supabase REST', `Unexpected HTTP ${res.status}`);
    }
  } catch (e) {
    fail('Supabase REST', `Request failed: ${e.message}`);
    return;
  }

  // Auth endpoint (anonymous sign-in availability)
  try {
    const body = JSON.stringify({});
    const res = await new Promise((resolve, reject) => {
      const u = new URL(`${url}/auth/v1/token?grant_type=anonymous`);
      const opts = {
        hostname: u.hostname, path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'apikey': key,
        }
      };
      const req = https.request(opts, r => {
        let d = '';
        r.on('data', c => { d += c; });
        r.on('end', () => resolve({ status: r.statusCode, body: d }));
      });
      req.on('error', reject);
      req.setTimeout(8000, () => { req.destroy(); reject(new Error('timeout')); });
      req.write(body);
      req.end();
    });

    if (res.status === 200) {
      pass('Supabase Anonymous Auth available');
    } else {
      let detail = `HTTP ${res.status}`;
      try {
        const j = JSON.parse(res.body);
        if (j.error) detail += ` – ${j.error}`;
        if (j.error_description) detail += `: ${j.error_description}`;
      } catch {}
      if (res.status === 422 || (res.body && res.body.includes('anonymous'))) {
        fail('Supabase Anonymous Auth', `Anonymous sign-in not enabled. Enable in Supabase → Authentication → Providers. (${detail})`);
      } else {
        fail('Supabase Auth', detail);
      }
    }
  } catch (e) {
    fail('Supabase Auth check', `Request failed: ${e.message}`);
  }

  // Check lobbies table exists (read-only, no data needed)
  try {
    const res = await httpGet(`${url}/rest/v1/lobbies?select=code&limit=1`, {
      'apikey': key,
      'Authorization': `Bearer ${key}`,
    });
    if (res.status === 200 || res.status === 206) {
      pass('Supabase table "lobbies" exists and readable');
    } else if (res.status === 401 || res.status === 403) {
      fail('Supabase "lobbies" table', `Access denied (HTTP ${res.status}) – check RLS policies`);
    } else if (res.status === 404 || (res.body && res.body.includes('does not exist'))) {
      fail('Supabase "lobbies" table', 'Table not found – run the SQL setup scripts');
    } else {
      console.log(`  ⚠️   Supabase "lobbies" table: HTTP ${res.status} (may be RLS or table missing)`);
    }
  } catch (e) {
    fail('Supabase "lobbies" table', `Request failed: ${e.message}`);
  }
}

// ── 3. File / Build checks ─────────────────────────────
function checkFiles() {
  section('Project Files');

  const required = [
    'index.html',
    'games/spioniro/index.html',
    'env.js',
    'netlify.toml',
    'sw.js',
    'manifest.webmanifest',
  ];

  const root = path.resolve(__dirname, '..');
  required.forEach(f => {
    const full = path.join(root, f);
    if (fs.existsSync(full)) {
      pass(`File exists: ${f}`);
    } else {
      fail(`File missing: ${f}`, `Expected at ${full}`);
    }
  });

  // env.js must not contain hardcoded real keys in production
  const envJs = path.join(root, 'env.js');
  if (fs.existsSync(envJs)) {
    const content = fs.readFileSync(envJs, 'utf8');
    // warn if it contains actual supabase URL but no placeholder
    if (content.includes('supabase.co') && content.includes('SUPABASE_URL')) {
      console.log('  ⚠️   env.js: Contains a Supabase URL – ensure this is safe for your setup');
    }
    if (content.includes('YOUR-ANON-KEY') || content.includes('placeholder')) {
      console.log('  ⚠️   env.js: Still contains placeholder values – update before deploying');
    }
  }

  // Netlify toml must have publish = "."
  const toml = path.join(root, 'netlify.toml');
  if (fs.existsSync(toml)) {
    const content = fs.readFileSync(toml, 'utf8');
    if (content.includes('publish = "."') || content.includes("publish = '.'")) {
      pass('netlify.toml: publish directory is set');
    } else {
      fail('netlify.toml', 'publish directory not set to "."');
    }

    // Check redirect for SPA routing
    if (content.includes('[[redirects]]') || content.includes('/games/')) {
      pass('netlify.toml: redirect rules present');
    } else {
      console.log('  ⚠️   netlify.toml: No [[redirects]] found – deep links to /games/* may 404');
    }
  }
}

// ── 4. Smoke Test: Game files validity ─────────────────
function checkGameFiles() {
  section('Game File Validation');

  const root = path.resolve(__dirname, '..');
  const gameHtml = path.join(root, 'games', 'spioniro', 'index.html');

  if (!fs.existsSync(gameHtml)) {
    fail('Spioniro HTML', 'File not found at games/spioniro/index.html');
    return;
  }

  const content = fs.readFileSync(gameHtml, 'utf8');

  // Check for required elements
  const checks = [
    { test: content.includes('supabase'), label: 'Supabase SDK import' },
    { test: content.includes('window.ENV'), label: 'env.js ENV usage' },
    { test: content.includes('screen-setup'), label: 'Setup screen present' },
    { test: content.includes('screen-lobby'), label: 'Lobby screen present' },
    { test: content.includes('screen-game'), label: 'Game screen present' },
    { test: content.includes('joinRealtime'), label: 'Realtime join function' },
  ];

  checks.forEach(c => {
    if (c.test) pass(c.label);
    else fail(c.label, 'Not found in game HTML');
  });

  // Must not have hardcoded API keys (basic check – anon keys are public anyway)
  if (content.includes('service_role') || content.includes('secret')) {
    fail('Secret key check', 'Possible secret/service_role key found in HTML – REMOVE IMMEDIATELY');
  } else {
    pass('No service_role/secret keys in game HTML');
  }
}

// ── Main ───────────────────────────────────────────────
async function main() {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║  Spioniro Platform – CI Health Check ║');
  console.log('╚══════════════════════════════════════╝');

  const envOk = checkEnvVars();
  if (envOk) {
    await checkSupabase();
  } else {
    console.log('\n  ⏭️   Skipping Supabase connectivity (env vars missing)');
  }
  checkFiles();
  checkGameFiles();

  // Summary
  const passed = results.filter(r => r.ok).length;
  const total  = results.length;

  console.log('\n── Summary ──');
  console.log(`  ${passed}/${total} checks passed`);

  if (failed) {
    console.error('\n  ❌  CI CHECK FAILED – see above for details\n');
    process.exit(1);
  } else {
    console.log('\n  ✅  All checks passed\n');
    process.exit(0);
  }
}

main().catch(e => {
  console.error('CI check crashed:', e.message);
  process.exit(1);
});
