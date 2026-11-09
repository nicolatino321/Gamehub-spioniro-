(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SolitaireStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const prefix = 'solitaire:v1:';
  const key = owner => prefix + (owner || 'guest');
  function read(owner, storage = localStorage) {
    const raw = storage.getItem(key(owner));
    if (!raw) return null;
    const save = JSON.parse(raw);
    if (save.fmt !== 1 || typeof save.id !== 'string' || ![1, 3].includes(save.mode) || !Array.isArray(save.events) || !Number.isFinite(save.elapsed) || save.elapsed < 0) throw new Error('Spielstand beschädigt');
    return save;
  }
  function write(owner, save, storage = localStorage) {
    try { storage.setItem(key(owner), JSON.stringify(save)); return true; } catch (_) { return false; }
  }
  function result(owner, save, state, engine, storage = localStorage) {
    const k = key(owner) + ':results';
    let results; try { results = JSON.parse(storage.getItem(k) || '{}'); } catch (_) { results = {}; }
    results[save.id] = { id: save.id, mode: save.mode, won: state.won, score: engine.score(state), elapsed: save.elapsed, moves: state.moves, ended: Date.now() };
    try { storage.setItem(k, JSON.stringify(results)); } catch (_) {}
    return results;
  }
  function stats(owner, mode, storage = localStorage, remote = [], active = null) {
    let records; try { records = JSON.parse(storage.getItem(key(owner) + ':results') || '{}'); } catch (_) { records = {}; }
    for (const r of remote) records[r.id] = r;
    if (active && !records[active.id]) records[active.id] = active;
    const results = Object.values(records).filter(r => r.mode === mode).sort((a, b) => a.ended - b.ended);
    const wins = results.filter(r => r.won); let streak = 0, longest = 0;
    results.filter(r => !r.active).forEach(r => { streak = r.won ? streak + 1 : 0; longest = Math.max(longest, streak); });
    return { games: results.length, wins: wins.length, best: Math.max(0, ...wins.map(r => r.score)), fastest: wins.length ? Math.min(...wins.map(r => r.elapsed)) : null, average: results.length ? results.reduce((n, r) => n + r.elapsed, 0) / results.length : 0, streak, longest };
  }
  function relation(local, remote) {
    if (!remote) return 'local';
    if (!local) return 'remote';
    if (local.id !== remote.id) return local.events.length ? 'conflict' : 'remote';
    const n = Math.min(local.events.length, remote.events.length);
    const samePlace = (a, b) => a && b && a.pile === b.pile && a.index === b.index && a.card === b.card;
    for (let i = 0; i < n; i++) {
      const a = local.events[i], b = remote.events[i];
      if (a.type !== b.type || a.type === 'move' && (!samePlace(a.from, b.from) || !samePlace(a.to, b.to))) return 'conflict';
    }
    return local.events.length > remote.events.length ? 'local' : 'remote';
  }
  return { key, read, write, result, stats, relation };
});
