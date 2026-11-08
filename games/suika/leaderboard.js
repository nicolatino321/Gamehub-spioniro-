/**
 * leaderboard.js - Suika Leaderboards.
 *
 * Aktuelle Rankings sind getrennt:
 *   - Account: ein Bestscore pro accounts.id, Submit nur via Username+Code-RPC.
 *   - Guest: anonyme Gaeste mit manuellem Anzeigenamen, mehrere gleiche Namen erlaubt.
 *   - Legacy: alte suika_scores, nur noch lesbare Historie.
 */
window.SuikaLeaderboard = (function(){
  'use strict';

  let client = null;
  function getClient() {
    if (client) return client;
    if (!window.supabase || !window.ENV || !window.ENV.SUPABASE_URL) return null;
    try {
      client = window.supabase.createClient(window.ENV.SUPABASE_URL, window.ENV.SUPABASE_PUBLISHABLE_KEY);
    } catch (e) { client = null; }
    return client;
  }

  const BAD = [
    'scheiss','scheisse','scheisser','arsch','arschloch','fick','ficker','wichs','wichser',
    'fotze','hure','hurensohn','nutte','spast','schlampe','kanake','neger','nigga',
    'jude','judensau','kacke','pisser','fuck','fucker','shit','bitch','bastard',
    'asshole','cunt','retard','faggot','nigger','hitler','nsdap','nazi','heilhitler',
    'sieghitler','hakenkreuz','swastika','porno','porn','sex','dildo','blowjob'
  ];

  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e')
      .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
      .replace(/@/g, 'a').replace(/\$/g, 's').replace(/!/g, 'i')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function containsBadWord(name) {
    const n = normalize(name);
    if (!n) return false;
    return BAD.some(w => w && n.includes(w));
  }

  function cleanName(raw) {
    let s = String(raw || '').trim().replace(/\s+/g, ' ');
    if (s.length > 14) s = s.slice(0, 14);
    if (containsBadWord(s)) return '???';
    return s;
  }

  function safeScore(score) {
    return Math.max(0, Math.min(50_000_000, Math.floor(Number(score) || 0)));
  }

  async function fetchAccountTop(limit) {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c.rpc('suika_account_scores_top', { p_limit: limit || 50 });
    if (error) {
      const acc = window.SpioniroAccount;
      if (acc && acc.topHighscores) {
        const rows = await acc.topHighscores('suika', limit || 50);
        return (rows || []).map(r => ({
          type: 'account',
          user_id: r.user_id || null,
          username: r.username || null,
          display_name: r.display_name || 'Anon',
          avatar: r.avatar || null,
          badges: Array.isArray(r.badges) ? r.badges : [],
          score: Number(r.score) || 0,
        }));
      }
      throw error;
    }
    return (data || []).map(r => ({
      type: 'account',
      user_id: r.user_id || null,
      username: r.username || null,
      display_name: r.display_name || 'Anon',
      avatar: r.avatar || null,
      badges: Array.isArray(r.badges) ? r.badges : [],
      role: r.role || null,
      score: Number(r.best_score) || Number(r.score) || 0,
      updated_at: r.updated_at || null,
    }));
  }

  async function fetchGuestTop(limit) {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c
      .from('suika_guest_scores')
      .select('display_name, score, created_at')
      .order('score', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(limit || 50);
    if (error) throw error;
    return (data || []).map(r => ({
      type: 'guest',
      display_name: r.display_name || 'Gast',
      score: Number(r.score) || 0,
      created_at: r.created_at || null,
    }));
  }

  async function fetchLegacyTop(limit) {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c
      .from('suika_scores')
      .select('name, score, created_at')
      .order('score', { ascending: false })
      .limit(limit || 50);
    if (error) throw error;
    return (data || []).map(r => ({
      type: 'legacy',
      display_name: r.name || 'Alt',
      score: Number(r.score) || 0,
      created_at: r.created_at || null,
    }));
  }

  const fetchTop = fetchAccountTop;
  const fetchClassicTop = fetchLegacyTop;

  // Rekord eintragen. account_save legt den Wert in accounts.highscores ab und behält serverseitig den höheren
  // (die frühere RPC suika_account_score_submit gibt es im Backend nicht). Der Wert wird zusätzlich lokal im
  // Account-Snapshot nachgezogen, damit „Rekord bleibt …“ beim nächsten Mal stimmt.
  async function submitAccount(score) {
    const c = getClient();
    if (!c) throw new Error('supabase-unavailable');
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn || !acc.isLoggedIn()) throw new Error('account-required');
    const finalScore = safeScore(score);
    const previous = acc.onlineHighscore ? acc.onlineHighscore('suika') : 0;
    const { error } = await c.rpc('account_save', {
      p_username: acc.getUsername(),
      p_code: acc.getCode(),
      p_patch: { highscores: { suika: finalScore } },
    });
    if (error) throw error;
    if (acc.saveHighscore) { try { await acc.saveHighscore('suika', finalScore); } catch (_) {} }
    return {
      updated: finalScore > previous,
      best_score: Math.max(previous, finalScore),
    };
  }

  // Freunde: eigener Rekord + bestätigte Freunde (RPC suika_friends_top). Nur mit Account.
  async function fetchFriendsTop(limit) {
    const c = getClient();
    if (!c) throw new Error('supabase-unavailable');
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn || !acc.isLoggedIn()) throw new Error('account-required');
    const { data, error } = await c.rpc('suika_friends_top', {
      p_username: acc.getUsername(), p_code: acc.getCode(), p_limit: limit || 50,
    });
    if (error) throw error;
    return (data || []).map(r => ({
      type: 'account',
      user_id: r.user_id || null,
      username: r.username || null,
      display_name: r.display_name || 'Anon',
      avatar: r.avatar || null,
      badges: Array.isArray(r.badges) ? r.badges : [],
      role: r.role || null,
      score: Number(r.score) || 0,
    }));
  }

  async function submitGuest(name, score) {
    const c = getClient();
    if (!c) throw new Error('supabase-unavailable');
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn()) throw new Error('guest-disabled-for-account');
    const cleaned = cleanName(name);
    if (cleaned.length < 2) throw new Error('name-too-short');
    const finalScore = safeScore(score);
    const { error } = await c.rpc('suika_guest_score_submit', {
      p_display_name: cleaned,
      p_score: finalScore,
    });
    if (error) throw error;
    try { localStorage.setItem('suikaName', cleaned); } catch (_) {}
    return { updated: true, best_score: finalScore, name: cleaned };
  }

  async function submit(name, score) {
    const acc = window.SpioniroAccount;
    if (acc && acc.isLoggedIn && acc.isLoggedIn()) return submitAccount(score);
    return submitGuest(name, score);
  }

  function renderName(row) {
    if (row && row.type === 'account') {
      if (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.render) {
        return window.SpioniroPlayerIdentity.render(row, { avatar: true, link: true });
      }
      if (window.SpioniroAccount && window.SpioniroAccount.identityHtml) {
        return window.SpioniroAccount.identityHtml(row, { avatar: true });
      }
    }
    const name = row && (row.display_name || row.name) || 'Gast';
    return (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.escapeHtml)
      ? window.SpioniroPlayerIdentity.escapeHtml(name)
      : String(name).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  return {
    fetchTop, fetchAccountTop, fetchFriendsTop, fetchGuestTop, fetchLegacyTop, fetchClassicTop,
    submit, submitAccount, submitGuest, cleanName, renderName, _badList: BAD
  };
})();
