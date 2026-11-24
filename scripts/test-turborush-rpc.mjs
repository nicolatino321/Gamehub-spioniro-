// Turbo Rush Multiplayer schreibt nur noch per RPC (supabase/schema/85_sicherheit.sql).
// Startet die echte Seite mit einer Supabase-Attrappe und prüft: Lobby anlegen, Bereit-Status
// (Optimistic Concurrency über race_lobby_update), Positions-Snapshot, Verlassen – ohne
// insert/update/upsert/delete auf Tabellen.
//   npm run serve   (Port 3000)   dann: node scripts/test-turborush-rpc.mjs [http://127.0.0.1:3000]
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');

function sdkStub() {
  const log = window.__sbLog = [];
  let lobby = null;
  const rpc = async (name, args = {}) => {
    log.push({ kind: 'rpc', name, args });
    let data = null;
    if (name === 'room_code_new') data = 'RACE22';
    if (name === 'race_lobby_create') lobby = { code: args.p_code, state: args.p_state, updated_at: '2026-11-24T10:00:00.000001+00:00' };
    if (name === 'race_lobby_update') {
      if (lobby && args.p_expected === lobby.updated_at) {
        lobby = { ...lobby, state: args.p_state, updated_at: new Date().toISOString() };
        data = { state: lobby.state, updated_at: lobby.updated_at };
      }
    }
    if (name === 'race_lobby_delete_if_empty' && lobby && !(lobby.state.players || []).length) lobby = null;
    const res = { data, error: null };
    // supabase-js: rpc(...) ist thenable UND hat maybeSingle()
    return Object.assign(Promise.resolve(res), { maybeSingle: () => Promise.resolve(res) });
  };
  const rpcSync = (name, args) => {
    const p = rpc(name, args);
    const out = { then: (a, b) => p.then(r => r).then(a, b), maybeSingle: () => p.then(r => r) };
    return out;
  };
  function from(table) {
    let sel = null;
    const q = {
      select(s) { sel = s; return this; }, eq() { return this; }, order() { return this; }, limit() { return this; },
      maybeSingle() { return this; }, single() { return this; },
      insert() { log.push({ kind: 'write', table, op: 'insert' }); return this; },
      update() { log.push({ kind: 'write', table, op: 'update' }); return this; },
      upsert() { log.push({ kind: 'write', table, op: 'upsert' }); return this; },
      delete() { log.push({ kind: 'write', table, op: 'delete' }); return this; },
      then(resolve) {
        const data = table === 'race_lobbies' && lobby ? { state: lobby.state, updated_at: lobby.updated_at } : null;
        resolve({ data, error: null });
      },
    };
    return q;
  }
  function channel() {
    const ch = {
      on() { return this; },
      subscribe(fn) { setTimeout(() => fn && fn('SUBSCRIBED'), 0); return this; },
      track: async () => {}, untrack: async () => {}, send: async () => {}, unsubscribe: async () => {},
      presenceState: () => ({}),
    };
    return ch;
  }
  window.supabase = { createClient: () => ({ rpc: rpcSync, from, channel, removeChannel() {}, getChannels: () => [] }) };
}

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*supabase-js@2*', r => r.fulfill({ contentType: 'text/javascript', body: `(${sdkStub.toString()})()` }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(base + '/games/turborush/');
  await page.waitForFunction(() => window.MultiplayerManager && window.MultiplayerManager.init());

  await page.evaluate(() => window.MultiplayerManager.createLobby('Tester', 1, '', {}));
  await page.evaluate(() => window.MultiplayerManager.setReady(false));
  await page.evaluate(() => window.MultiplayerManager.startSync({ state: { x: 1, z: 2, yaw: 0.5, speed: 10, lap: 1, hasFinished: false } }));
  await page.waitForFunction(() => window.__sbLog.some(e => e.name === 'race_position_upsert'), null, { timeout: 5000 });
  await page.evaluate(() => window.MultiplayerManager.stopSync());
  await page.evaluate(() => window.MultiplayerManager.leave());

  const log = await page.evaluate(() => window.__sbLog);
  const names = log.filter(e => e.kind === 'rpc').map(e => e.name);
  const writes = log.filter(e => e.kind === 'write');
  assert.deepEqual(writes, [], 'keine direkten Tabellen-Schreibzugriffe: ' + JSON.stringify(writes));
  for (const n of ['race_lobby_create', 'race_lobby_update', 'race_position_upsert', 'race_position_delete', 'race_lobby_delete_if_empty']) {
    assert.ok(names.includes(n), `RPC ${n} aufgerufen (gesehen: ${names.join(', ')})`);
  }
  const create = log.find(e => e.name === 'race_lobby_create');
  assert.equal(create.args.p_code, 'RACE22');
  assert.equal(create.args.p_state.players[0].host, true, 'Host steht im Startzustand');
  const pos = log.find(e => e.name === 'race_position_upsert');
  assert.deepEqual([pos.args.p_x, pos.args.p_z, pos.args.p_lap], [1, 2, 1], 'Position wird übertragen');
  console.log('✓ Turbo Rush: Lobby, Bereit, Position, Verlassen nur über RPCs (' + names.length + ' Aufrufe)');
} finally {
  await browser.close();
}
