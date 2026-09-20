/** Daily/3-hour/Weekly Time Trial client. All periods follow Europe/Berlin. */
window.TurboTimeTrial = (function () {
  'use strict';

  let client = null;
  const PENDING_RUNS_KEY = 'turborushTimeTrialPendingRunsV1';
  const BERLIN_TIME_ZONE = 'Europe/Berlin';
  const berlinFormatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: BERLIN_TIME_ZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  });

  function getClient() {
    if (client) return client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const env = window.ENV || window.__SPIONIRO_ENV__ || {};
    const url = env.SUPABASE_URL || window.SUPABASE_URL;
    const key = env.SUPABASE_PUBLISHABLE_KEY || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    client = window.supabase.createClient(url, key);
    return client;
  }

  function berlinParts(date) {
    const result = {};
    berlinFormatter.formatToParts(date).forEach(part => {
      if (part.type !== 'literal') result[part.type] = Number(part.value);
    });
    return result;
  }

  function localDateKey(parts) {
    return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
  }

  function shiftLocalDate(parts, days) {
    const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
    return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
  }

  function berlinLocalTimestamp(parts) {
    const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour || 0, parts.minute || 0, parts.second || 0);
    let candidate = target;
    for (let i = 0; i < 3; i++) {
      const rendered = berlinParts(new Date(candidate));
      const renderedAsUtc = Date.UTC(rendered.year, rendered.month - 1, rendered.day, rendered.hour, rendered.minute, rendered.second);
      candidate += target - renderedAsUtc;
    }
    return candidate;
  }

  function periodKey(type, now = new Date()) {
    const local = berlinParts(now);
    if (type === 'three_hour') {
      const slotHour = Math.floor(local.hour / 3) * 3;
      return `${localDateKey(local)}T${String(slotHour).padStart(2, '0')}:00`;
    }
    if (type === 'weekly') {
      const day = new Date(Date.UTC(local.year, local.month - 1, local.day)).getUTCDay() || 7;
      return localDateKey(shiftLocalDate(local, -day + 1));
    }
    return localDateKey(local);
  }

  function seedFor(type, key) {
    const value = `turborush:v2:${type}:${key}`;
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function periodEnd(type, key) {
    const normalized = type === 'weekly' ? 'weekly' : type === 'three_hour' ? 'three_hour' : 'daily';
    if (normalized === 'three_hour' && key.endsWith('Z')) {
      const legacyStart = Date.parse(key);
      return Number.isFinite(legacyStart) ? legacyStart + 3 * 3600000 : 0;
    }
    const match = normalized === 'three_hour'
      ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):00$/.exec(key)
      : /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!match) return 0;
    let local = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    if (normalized === 'three_hour') {
      local.hour = Number(match[4]) + 3;
      if (local.hour >= 24) {
        local = { ...shiftLocalDate(local, 1), hour: local.hour - 24 };
      }
    } else {
      local = { ...shiftLocalDate(local, normalized === 'weekly' ? 7 : 1), hour: 0 };
    }
    return berlinLocalTimestamp(local);
  }

  function challenge(type, now = new Date()) {
    const normalized = type === 'weekly' ? 'weekly' : type === 'three_hour' ? 'three_hour' : 'daily';
    const key = periodKey(normalized, now);
    const isWeekly = normalized === 'weekly';
    const isThreeHour = normalized === 'three_hour';
    // Die aktuell am 19.09.2026 laufenden Strecken bleiben unverändert.
    // Erst die jeweils nächste Daily-/Weekly-Periode nutzt die neuen Längen.
    const length = isThreeHour
      ? 1
      : isWeekly ? (key >= '2026-09-21' ? 3 : 2) : (key >= '2026-09-20' ? 2 : 1);
    return {
      type: normalized,
      key,
      endsAt: periodEnd(normalized, key),
      seed: seedFor(normalized, key),
      difficulty: isWeekly ? 3 : 2,
      difficultyLabel: isWeekly ? 'Extrem' : 'Schwer',
      length,
      lengthLabel: length === 3 ? 'Extrem lang' : length === 2 ? 'Lang' : 'Mittellang',
      trackType: 'classic',
      obstacleCount: isWeekly ? 12 : isThreeHour ? 10 : 8,
      trackVersion: 16,
      laps: 3,
      label: isWeekly ? '7-Tage-Strecke' : isThreeHour ? '3-Stunden-Strecke' : 'Tägliche Strecke',
    };
  }

  async function leaderboard(type, limit = 20) {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c.rpc('turborush_time_trial_leaderboard', {
      p_period_type: type,
      p_limit: limit,
    });
    if (error) throw error;
    return data || [];
  }

  async function activeTournaments() {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c.rpc('turborush_active_tournaments');
    if (error) {
      if (error.code === 'PGRST202' || /could not find the function|schema cache/i.test(error.message || '')) return [];
      throw error;
    }
    return data || [];
  }

  async function tournamentLeaderboard(tournamentId, limit = 20) {
    const c = getClient();
    if (!c || !tournamentId) return [];
    const { data, error } = await c.rpc('turborush_tournament_leaderboard', {
      p_tournament_id: tournamentId,
      p_limit: limit,
    });
    if (error) throw error;
    return data || [];
  }

  async function submitTournament(tournamentId, timeMs, ghostData) {
    const account = window.SpioniroAccount;
    if (!account?.isLoggedIn?.()) throw new Error('Melde dich für das Turnier an.');
    const c = getClient();
    if (!c) throw new Error('Turnier ist gerade nicht erreichbar.');
    const { data, error } = await c.rpc('turborush_tournament_submit', {
      p_username: account.getUsername(),
      p_code: account.getCode(),
      p_tournament_id: tournamentId,
      p_time_ms: Math.round(timeMs),
      p_ghost: ghostData && typeof ghostData === 'object' ? ghostData : null,
    });
    if (error) throw error;
    return data && data[0] || null;
  }

  async function submit(type, timeMs, ghostData) {
    const account = window.SpioniroAccount;
    if (!account?.isLoggedIn?.()) throw new Error('Melde dich für die Bestenliste an.');
    const c = getClient();
    if (!c) throw new Error('Bestenliste ist gerade nicht erreichbar.');
    let ghostSaved = true;
    let response = await c.rpc('turborush_time_trial_submit', {
      p_username: account.getUsername(),
      p_code: account.getCode(),
      p_period_type: type,
      p_time_ms: Math.round(timeMs),
      p_ghost: ghostData && typeof ghostData === 'object' ? ghostData : null,
    });
    // Keep score submission working during a rolling deployment where the
    // database still exposes the older four-argument function.
    if (response.error && (
      response.error.code === 'PGRST202'
      || /could not find the function|schema cache/i.test(response.error.message || '')
    )) {
      ghostSaved = false;
      response = await c.rpc('turborush_time_trial_submit', {
        p_username: account.getUsername(),
        p_code: account.getCode(),
        p_period_type: type,
        p_time_ms: Math.round(timeMs),
      });
    }
    if (response.error) throw response.error;
    const result = response.data && response.data[0] || null;
    return result ? { ...result, ghost_saved: ghostSaved } : null;
  }

  function readPendingRuns() {
    try {
      const parsed = JSON.parse(localStorage.getItem(PENDING_RUNS_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writePendingRuns(runs) {
    try { localStorage.setItem(PENDING_RUNS_KEY, JSON.stringify(runs || {})); } catch (_) {}
  }

  function pendingRunId(type, key) {
    return `${type}:${key}`;
  }

  // A finished run must survive a transient network/account problem. Otherwise
  // the score can reach the leaderboard without its replay, or disappear
  // completely when the result screen is left.
  function rememberRun(type, key, timeMs, ghostData) {
    const normalized = type === 'weekly' ? 'weekly' : type === 'three_hour' ? 'three_hour' : 'daily';
    const duration = Math.round(Number(timeMs));
    if (!key || !Number.isFinite(duration) || duration < 1000 || !ghostData) return false;
    const runs = readPendingRuns();
    const id = pendingRunId(normalized, key);
    const previous = runs[id];
    if (!previous || duration <= Number(previous.time_ms || Infinity)) {
      runs[id] = {
        period_type: normalized,
        period_key: key,
        time_ms: duration,
        ghost_data: ghostData,
        saved_at: Date.now(),
      };
      writePendingRuns(runs);
    }
    return true;
  }

  function forgetRun(type, key, timeMs) {
    const runs = readPendingRuns();
    const id = pendingRunId(type, key);
    const run = runs[id];
    if (run && (!Number.isFinite(Number(timeMs)) || Number(run.time_ms) === Number(timeMs))) {
      delete runs[id];
      writePendingRuns(runs);
    }
  }

  async function flushPendingRuns() {
    const account = window.SpioniroAccount;
    if (!account?.isLoggedIn?.()) return [];
    const runs = readPendingRuns();
    const uploaded = [];
    let changed = false;
    for (const [id, run] of Object.entries(runs)) {
      const current = challenge(run.period_type);
      // A finished event cannot accept late results. Remove it instead of ever
      // submitting its time under the next event's seed.
      if (run.period_key !== current.key) {
        delete runs[id];
        changed = true;
        continue;
      }
      try {
        const result = await submit(run.period_type, run.time_ms, run.ghost_data);
        if (result?.ghost_saved !== false) {
          delete runs[id];
          changed = true;
        }
        uploaded.push({ ...run, result });
      } catch (_) {
        // Kept locally; the next login, Time Trial screen or page load retries.
      }
    }
    if (changed) writePendingRuns(runs);
    return uploaded;
  }

  function formatTime(ms) {
    const total = Math.max(0, Number(ms) || 0);
    const minutes = Math.floor(total / 60000);
    const seconds = ((total % 60000) / 1000).toFixed(3).padStart(6, '0');
    return minutes ? `${minutes}:${seconds}` : `${seconds}s`;
  }

  return {
    periodKey, periodEnd, seedFor, challenge, leaderboard, submit, formatTime,
    activeTournaments, tournamentLeaderboard, submitTournament,
    rememberRun, forgetRun, flushPendingRuns,
  };
})();
