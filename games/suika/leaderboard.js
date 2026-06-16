/**
 * leaderboard.js – Suika öffentliches Highscore-Board.
 *
 * Speichert {name, score} in der Supabase-Tabelle `suika_scores`. Lesen
 * ist anonym (RLS allows select). Insert ist anonym mit Check-Constraint
 * auf Score (0..50_000_000) und Name-Länge (2..14 Zeichen).
 *
 * Wortfilter (DE/EN, strikt + Leetspeak-Normalisierung) maskiert
 * erkannte Begriffe zu '???'. Wird BEIM EINTRAGEN angewandt, damit auch
 * in der Datenbank nichts Anstößiges landet.
 *
 * Fallback: wenn Supabase nicht erreichbar ist (Offline, kein ENV),
 * funktioniert das Spiel trotzdem – Highscore wird lokal gehalten,
 * Leaderboard-UI zeigt einen Hinweis.
 */

window.SuikaLeaderboard = (function(){
  'use strict';

  let client = null;
  function getClient() {
    if (client) return client;
    if (!window.supabase || !window.ENV || !window.ENV.SUPABASE_URL) return null;
    try {
      client = window.supabase.createClient(window.ENV.SUPABASE_URL, window.ENV.SUPABASE_ANON_KEY);
    } catch (e) { client = null; }
    return client;
  }

  // ── Wortfilter ──────────────────────────────────────────────────────────
  // Konservative Liste, primär DE + häufige EN-Begriffe. Lieber etwas zu
  // viel maskieren als beleidigende Namen zulassen. Liste lässt sich
  // ergänzen ohne Logik-Änderung.
  const BAD = [
    // DE klassisch
    'scheiss','scheisse','scheisser','scheissdreck','scheisskerl','scheisser','schiess','schweinerei',
    'arsch','arschloch','arschgesicht','arschkriecher',
    'fick','ficker','fickerei','fickfehler',
    'wichs','wichser','wichserin','wichsen',
    'fotze','fotzen','fotzengesicht',
    'hure','huren','hurensohn','hurensohne','huerensohn',
    'mistkerl','miststueck','misststueck',
    'nutte','nutten','nuttensohn',
    'spast','spasti','spastiker','spasten',
    'schlampe','schlampen',
    'penner','penna',
    'kanake','kanaken',
    'neger','nigga',
    'jude','juden','judensau',
    'kacke','kacker','kackerei',
    'pisser','piss','pissen',
    // EN
    'fuck','fucking','fucker','motherfucker','shit','bitch','bastard','asshole','dickhead',
    'cock','cunt','pussy','slut','whore','retard','retarded','faggot','nigger','niglet',
    // NSDAP/extrem
    'hitler','nsdap','nazi','heilhitler','heilhiter','sieghitler','hakenkreuz','swastika','blut und ehre',
    // Sexuell explizit
    'porno','porn','sex','sextoy','dildo','blowjob','rimjob','handjob','milf',
    // Sonstiges
    'ngga','nigg','phaggot',
  ];

  // Leet/Diakritik-Normalisierung, damit "h1tl3r" / "schéiße" auch greift.
  function normalize(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')   // Diakritika weg
      .replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e')
      .replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't')
      .replace(/@/g, 'a').replace(/\$/g, 's').replace(/!/g, 'i')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z]/g, ' ')        // alles Nicht-Buchstabige als Trenner
      .replace(/\s+/g, ' ').trim();
  }

  function containsBadWord(name) {
    const n = normalize(name);
    if (!n) return false;
    // Ganzwort-Match ODER Substring-Match (strikt). Beides nötig, damit
    // sowohl "fuck" als auch "schfucker" erkannt wird.
    for (const w of BAD) {
      if (!w) continue;
      if (n.includes(w)) return true;
    }
    return false;
  }

  /**
   * cleanName – maskiert beleidigende Eingaben zu '???'. Wenn der Name
   * sauber ist, wird er nur getrimmt + auf 14 Zeichen begrenzt.
   */
  function cleanName(raw) {
    let s = String(raw || '').trim().replace(/\s+/g, ' ');
    if (s.length > 14) s = s.slice(0, 14);
    if (containsBadWord(s)) return '???';
    return s;
  }

  // ── Supabase API ────────────────────────────────────────────────────────
  async function fetchTop(limit) {
    const c = getClient();
    if (!c) return [];
    const acc = window.SpioniroAccount;
    if (acc && acc.topHighscores) {
      const rows = await acc.topHighscores('suika', limit || 50);
      return (rows || []).map(r => ({ name: r.display_name || 'Anon', score: Number(r.score) || 0, verified: true }));
    }
    return [];
  }

  async function fetchClassicTop(limit) {
    const c = getClient();
    if (!c) return [];
    const { data, error } = await c
      .from('suika_scores')
      .select('name, score, created_at')
      .order('score', { ascending: false })
      .limit(limit || 50);
    if (error) throw error;
    return (data || []).map(r => ({ name: r.name, score: r.score | 0, verified: false }));
  }

  async function submit(name, score) {
    const c = getClient();
    if (!c) throw new Error('supabase-unavailable');
    const cleaned = cleanName(name);
    const safeScore = Math.max(0, Math.min(50_000_000, score | 0));
    const acc = window.SpioniroAccount;
    if (!acc || !acc.isLoggedIn || !acc.isLoggedIn()) throw new Error('account-required');
    await acc.saveHighscore('suika', safeScore);
    return true;
  }

  // Zentralen Pending-Record-Uploader registrieren: damit ein ausgeloggt
  // erzielter Suika-Rekord nach dem Login automatisch eingetragen wird.
  // account.js lädt per defer evtl. erst nach diesem Script – darum warten.
  (function registerSuikaUploader() {
    const tryReg = () => {
      const acc = window.SpioniroAccount;
      if (acc && acc.registerUploader) {
        acc.registerUploader('suika', (score) => {
          const safe = Math.max(0, Math.min(50_000_000, score | 0));
          return acc.saveHighscore('suika', safe);
        });
        return true;
      }
      return false;
    };
    if (tryReg()) return;
    const iv = setInterval(() => { if (tryReg()) clearInterval(iv); }, 200);
    setTimeout(() => clearInterval(iv), 10000);
  })();

  return { fetchTop, fetchClassicTop, submit, cleanName, _badList: BAD };
})();
