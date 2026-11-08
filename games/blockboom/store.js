/**
 * store.js – Block Boom: Spielstand speichern (lokal sofort, Server im Hintergrund) und abgleichen.
 *
 * Speicherformat (localStorage „blockboom:save:v1:<username|guest>“, fmt = 1):
 *   { fmt, owner, gameId, seed, official, moves[], synced, status, snap{board, hand, lastSet, rng, score, combo,
 *     streak, lines, maxCombo, perfects, placed, moves, over}, best, playMs, startedAt, updatedAt,
 *     next{id, seed}, outbox[], player{…}, abandonedId, ignoreServer }
 *   • moves = vollständige Zugliste (Quelle der Wahrheit), snap = daraus abgeleiteter Zustand für schnelles Laden.
 *   • synced = vom Server bestätigte Version (Anzahl Züge). Alles dahinter wird nachgeschickt.
 *   • official = Partie mit Server-Seed (zählt für die Bestenliste). Gast-/Offline-Partien bleiben lokal.
 *
 * reconcile(local, reply) ist reine Logik (Node-Test: scripts/test-blockboom-logic.mjs) und entscheidet,
 * ob der lokale Stand bleibt, nachgeschickt, durch den Server ersetzt oder dem Spieler als Konflikt gezeigt wird.
 * Es wird nie stillschweigend ein Stand verworfen, der Züge enthält, die der andere nicht kennt.
 */
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockBoomStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var FMT = 1;
  var KEY_PREFIX = 'blockboom:save:v1:';

  function isPrefix(a, b) {           // a ist Präfix von b
    if (!a || !b || a.length > b.length) return false;
    for (var i = 0; i < a.length; i++) if (Number(a[i]) !== Number(b[i])) return false;
    return true;
  }

  // ── Abgleich lokal ↔ Server (rein) ──────────────────────────────────────────
  // reply: Antwort von blockboom_state/blockboom_sync ({ game, current, player }).
  // Ergebnis.action: none | keep | push (ab from) | adopt (game) | conflict (server, reason) | orphan
  function reconcile(local, reply) {
    reply = reply || {};
    var cur = reply.current || null;
    var next = reply.player && reply.player.next_game_id;
    if (!local || !local.gameId) return cur ? { action: 'adopt', game: cur } : { action: 'none' };
    var L = local.moves || [];

    if (!local.official) {
      // Gast-/Offline-Partie: kann nicht hochgeladen werden.
      if (local.status === 'over' || !L.length) return cur ? { action: 'adopt', game: cur } : { action: 'keep' };
      if (cur && cur.status === 'active' && cur.id !== local.abandonedId && local.ignoreServer !== cur.id + '@' + cur.version) {
        return { action: 'conflict', server: cur, reason: 'offline' };
      }
      return { action: 'keep' };
    }

    var same = null;
    [reply.game, cur].forEach(function (g) { if (!same && g && g.id === local.gameId && Array.isArray(g.moves)) same = g; });
    if (same) {
      var S = same.moves;
      var extra = isPrefix(S, L) ? L.length - S.length : -1;
      if (same.status === 'abandoned' && cur && cur.id !== same.id) {
        if (extra === 0 || isPrefix(L, S)) return { action: 'adopt', game: cur };
        return { action: 'conflict', server: cur, reason: 'replaced' };
      }
      if (extra === 0) return { action: 'keep', version: S.length };
      if (extra > 0) return same.status === 'over' ? { action: 'adopt', game: same } : { action: 'push', from: S.length };
      if (isPrefix(L, S)) return { action: 'adopt', game: same };
      return { action: 'conflict', server: same, reason: 'diverged' };
    }
    if (next && local.gameId === next) return L.length ? { action: 'push', from: 0 } : { action: 'keep', version: 0 };
    if ((local.synced || 0) >= L.length) return cur ? { action: 'adopt', game: cur } : { action: 'keep', version: local.synced || 0 };
    return { action: 'orphan', server: cur };
  }

  // ── Lokaler Speicher ────────────────────────────────────────────────────────
  var memory = {};                     // Fallback, falls localStorage gesperrt ist (privater Modus)
  function keyFor(owner) { return KEY_PREFIX + (owner || 'guest'); }
  function read(owner) {
    var raw = null;
    try { raw = root.localStorage.getItem(keyFor(owner)); } catch (_) { raw = memory[keyFor(owner)] || null; }
    if (!raw) raw = memory[keyFor(owner)] || null;
    if (!raw) return null;
    try {
      var s = JSON.parse(raw);
      if (!s || s.fmt !== FMT || !Array.isArray(s.moves)) return null;
      return s;
    } catch (_) { return null; }
  }
  function write(owner, save) {
    var raw = JSON.stringify(save);
    memory[keyFor(owner)] = raw;
    try { root.localStorage.setItem(keyFor(owner), raw); return true; } catch (_) { return false; }
  }
  function remove(owner) {
    delete memory[keyFor(owner)];
    try { root.localStorage.removeItem(keyFor(owner)); } catch (_) {}
  }

  // ── Synchronisierung (Browser) ──────────────────────────────────────────────
  // create({ getSave, persist, onStatus(status, detail), onReply(reply, kind), onMismatch(reply) })
  function createSync(o) {
    var Net = root.BlockBoomNet;
    var inflight = false, again = false, timer = 0, retryTimer = 0, backoff = 0, status = 'idle', stopped = false;

    function setStatus(s, d) { if (s !== status || d) { status = s; o.onStatus && o.onStatus(s, d); } }
    function kick(delay) {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(run, delay == null ? 300 : delay);
    }
    function scheduleRetry() {
      clearTimeout(retryTimer);
      backoff = Math.min(backoff ? backoff * 2 : 2000, 30000);
      retryTimer = setTimeout(function () { kick(0); }, backoff);
    }

    async function run() {
      if (stopped) return;
      if (inflight) { again = true; return; }
      var save = o.getSave();
      if (!Net || !Net.creds()) { setStatus(save ? 'guest' : 'idle'); return; }
      if (!save) { setStatus('idle'); return; }
      // 1) Ausstehende Züge älterer Partien (z. B. offline neue Partie gestartet)
      if (save.outbox && save.outbox.length) {
        var job = save.outbox[0];
        inflight = true; setStatus('saving');
        try {
          await Net.sync({ gameId: job.gameId, base: job.base, moves: job.moves, playMs: job.playMs });
          save = o.getSave(); save.outbox.shift(); o.persist();
          backoff = 0;
        } catch (e) {
          inflight = false;
          if (e.offline) { setStatus('offline'); scheduleRetry(); return; }
          if (e.auth) { setStatus('auth'); return; }
          save = o.getSave(); save.outbox.shift(); o.persist();      // vom Server abgelehnt → verwerfen
        }
        inflight = false;
        kick(0);
        return;
      }
      if (!save.official) { setStatus('local'); return; }
      var pending = save.moves.length - (save.synced || 0);
      if (pending <= 0 && !save.dirtyMeta) { setStatus('saved'); return; }

      inflight = true; setStatus('saving');
      var gameId = save.gameId, sentLen = save.moves.length;
      try {
        var reply = await Net.sync({ gameId: gameId, base: save.synced || 0, moves: save.moves.slice(save.synced || 0), playMs: save.playMs });
        backoff = 0;
        var cur = o.getSave();
        o.onReply && o.onReply(reply, 'sync');
        if (reply && reply.status === 'ok') {
          if (cur && cur.gameId === gameId) {
            cur.synced = Math.max(cur.synced || 0, Math.min(sentLen, reply.game ? reply.game.version : sentLen));
            cur.dirtyMeta = false;
            o.persist();
          }
          setStatus(cur && cur.moves.length > (cur.synced || 0) ? 'saving' : 'saved', reply.record ? 'record' : null);
        } else {
          setStatus('checking');
          o.onMismatch && o.onMismatch(reply);
        }
      } catch (e) {
        if (e.offline) { setStatus('offline'); scheduleRetry(); }
        else if (e.auth) setStatus('auth');
        else { setStatus('error', e.message); scheduleRetry(); }
      } finally {
        inflight = false;
        var after = o.getSave();
        var blocked = status === 'offline' || status === 'auth' || status === 'error' || status === 'checking';
        if (again || (!blocked && after && after.official && after.moves.length > (after.synced || 0))) {
          again = false; kick(blocked ? 1500 : 0);
        }
      }
    }

    // Beim Verlassen der Seite: letzte Züge mit keepalive senden (Antwort wird nicht mehr verarbeitet).
    function flushOnExit() {
      var save = o.getSave();
      if (!Net || !Net.creds() || !save || !save.official) return;
      if (save.moves.length <= (save.synced || 0)) return;
      try { Net.sync({ gameId: save.gameId, base: save.synced || 0, moves: save.moves.slice(save.synced || 0), playMs: save.playMs }, { keepalive: true }).catch(function () {}); } catch (_) {}
    }

    return {
      kick: kick, flushOnExit: flushOnExit,
      get status() { return status; },
      get busy() { return inflight; },
      stop: function () { stopped = true; clearTimeout(timer); clearTimeout(retryTimer); },
      resume: function () { stopped = false; backoff = 0; kick(0); },
    };
  }

  return { FMT: FMT, KEY_PREFIX: KEY_PREFIX, isPrefix: isPrefix, reconcile: reconcile, read: read, write: write, remove: remove, createSync: createSync };
});
