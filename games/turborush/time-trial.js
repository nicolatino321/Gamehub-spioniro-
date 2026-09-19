/** Daily/3-hour/Weekly Time Trial client. Maps are derived from UTC period keys. */
window.TurboTimeTrial = (function () {
  'use strict';

  let client = null;

  function getClient() {
    if (client) return client;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const env = window.ENV || window.__SPIONIRO_ENV__ || {};
    const url = env.SUPABASE_URL || window.SUPABASE_URL;
    const key = env.SUPABASE_ANON_KEY || window.SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    client = window.supabase.createClient(url, key);
    return client;
  }

  function isoDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function periodKey(type, now = new Date()) {
    const utc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    if (type === 'three_hour') {
      const slotHour = Math.floor(now.getUTCHours() / 3) * 3;
      return `${isoDate(utc)}T${String(slotHour).padStart(2, '0')}:00Z`;
    }
    if (type === 'weekly') {
      const day = utc.getUTCDay() || 7;
      utc.setUTCDate(utc.getUTCDate() - day + 1);
    }
    return isoDate(utc);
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

  function challenge(type, now = new Date()) {
    const normalized = type === 'weekly' ? 'weekly' : type === 'three_hour' ? 'three_hour' : 'daily';
    const key = periodKey(normalized, now);
    const isWeekly = normalized === 'weekly';
    const isThreeHour = normalized === 'three_hour';
    return {
      type: normalized,
      key,
      seed: seedFor(normalized, key),
      difficulty: isWeekly ? 3 : 2,
      difficultyLabel: isWeekly ? 'Extrem' : 'Schwer',
      length: isWeekly ? 2 : 1,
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

  async function submit(type, timeMs, ghostData) {
    const account = window.SpioniroAccount;
    if (!account?.isLoggedIn?.()) throw new Error('Melde dich für die Bestenliste an.');
    const c = getClient();
    if (!c) throw new Error('Bestenliste ist gerade nicht erreichbar.');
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
      response = await c.rpc('turborush_time_trial_submit', {
        p_username: account.getUsername(),
        p_code: account.getCode(),
        p_period_type: type,
        p_time_ms: Math.round(timeMs),
      });
    }
    if (response.error) throw response.error;
    return response.data && response.data[0] || null;
  }

  function formatTime(ms) {
    const total = Math.max(0, Number(ms) || 0);
    const minutes = Math.floor(total / 60000);
    const seconds = ((total % 60000) / 1000).toFixed(3).padStart(6, '0');
    return minutes ? `${minutes}:${seconds}` : `${seconds}s`;
  }

  return { periodKey, seedFor, challenge, leaderboard, submit, formatTime };
})();
