/* ============================================================================
 * Skyward Defense – Fortschritt, Erfolge, Statistik, Spielstände
 * ----------------------------------------------------------------------------
 * Dauerhafter Fortschritt liegt als Kontodokument „skyward“ in
 * account_game_states (games/shared/account-game-sync.js): offline-fähig,
 * geräteübergreifend, konfliktfrei zusammengeführt (Zähler per Differenz,
 * Bestwerte per Maximum, Erfolge per Vereinigung).
 * Laufende Missionen werden zwischen den Wellen lokal gesichert.
 * ========================================================================== */
(function (root) {
  'use strict';
  const MAPS = root.SkyMaps.MAPS, TW = root.SkyTowers;
  const DIFFS = ['easy', 'normal', 'hard', 'extreme'];
  const STAT_KEYS = ['games', 'wins', 'losses', 'waves', 'kills', 'bossKills', 'camoKills', 'frozen', 'placed', 'upgrades', 'abilities', 'earned', 'playSec'];

  const ACH = [
    { id: 'firstWin', name: 'Erster Sieg', desc: 'Gewinne eine Mission.', icon: 'trophy' },
    { id: 'tier5', name: 'Meisterwerk', desc: 'Bringe einen Turm auf Stufe 5.', icon: 'star' },
    { id: 'allTowers', name: 'Volle Besetzung', desc: 'Setze 8 verschiedene Verteidiger in einer Mission ein.', icon: 'crown' },
    { id: 'noLeak', name: 'Makellos', desc: 'Gewinne eine Mission ohne ein Leben zu verlieren.', icon: 'heart' },
    { id: 'hard', name: 'Veteran der Wolken', desc: 'Gewinne auf „Schwer“.', icon: 'shield' },
    { id: 'extreme', name: 'Unbezwingbar', desc: 'Gewinne auf „Extrem“.', icon: 'skull' },
    { id: 'allMaps', name: 'Weltenbummler', desc: 'Gewinne auf allen 6 Karten.', icon: 'globe' },
    { id: 'boss3', name: 'Zeppelinbrecher', desc: 'Zerstöre insgesamt 3 Zeppeline.', icon: 'bomb' },
    { id: 'frozen500', name: 'Eiszeit', desc: 'Friere insgesamt 500 Gegner ein.', icon: 'snow' },
    { id: 'camo300', name: 'Nebeljäger', desc: 'Zerstöre insgesamt 300 getarnte Schichten.', icon: 'eye' },
    { id: 'support', name: 'Chefetage', desc: 'Bringe die Ingenieurin auf Stufe 5.', icon: 'gear' },
    { id: 'endless40', name: 'Endlos-Legende', desc: 'Erreiche im Endlosmodus Welle 85.', icon: 'hourglass' },
    { id: 'rich', name: 'Schatzmeister', desc: 'Besitze in einer Mission 5.000 Münzen gleichzeitig.', icon: 'coins' },
    { id: 'kills10k', name: 'Rußfeger', desc: 'Zerstöre insgesamt 100.000 Schichten.', icon: 'target' },
    { id: 'challenge', name: 'Herausforderer', desc: 'Gewinne mit mindestens einer Herausforderung.', icon: 'flag' },
    { id: 'allChallenges', name: 'Eiserner Wille', desc: 'Gewinne mit allen vier Herausforderungen gleichzeitig.', icon: 'fire' },
    { id: 'abilities50', name: 'Spezialist', desc: 'Setze insgesamt 50 Fähigkeiten ein.', icon: 'bolt' }
  ];

  function defaults() {
    const maps = {};
    for (const m of MAPS) maps[m.id] = { easy: 0, normal: 0, hard: 0, extreme: 0, endless: 0, chal: [] };
    const stats = {}; for (const k of STAT_KEYS) stats[k] = 0;
    // skins bleibt als leeres Objekt erhalten: Die Server-Prüfung (Schema 71) erwartet das Feld.
    return { v: 1, maps, ach: {}, stats, skins: {}, prefs: { sfx: 0.8, sfxOn: true, fx: 'high', speed: 1, autoWave: false, tips: true } };
  }

  let state = load();
  const listeners = new Set();
  let cloud = null;

  function sanitize(s) {
    const d = defaults();
    if (!s || typeof s !== 'object') return d;
    for (const m of MAPS) {
      const src = s.maps && s.maps[m.id] || {};
      for (const k of DIFFS) d.maps[m.id][k] = src[k] ? 1 : 0;
      d.maps[m.id].endless = Math.max(0, Math.min(9999, src.endless | 0));
      d.maps[m.id].chal = Array.isArray(src.chal) ? src.chal.filter(c => typeof c === 'string').slice(0, 8) : [];
    }
    if (s.ach && typeof s.ach === 'object') for (const a of ACH) if (s.ach[a.id]) d.ach[a.id] = Number(s.ach[a.id]) || 1;
    if (s.stats) for (const k of STAT_KEYS) d.stats[k] = Math.max(0, Number(s.stats[k]) || 0);
    if (s.prefs) {
      const p = s.prefs;
      if (typeof p.sfxOn === 'boolean') d.prefs.sfxOn = p.sfxOn;
      if (typeof p.sfx === 'number') d.prefs.sfx = Math.max(0, Math.min(1, p.sfx));
      if (p.fx === 'low' || p.fx === 'high') d.prefs.fx = p.fx;
      if ([1, 2, 3].includes(p.speed)) d.prefs.speed = p.speed;
      if (typeof p.autoWave === 'boolean') d.prefs.autoWave = p.autoWave;
      if (typeof p.tips === 'boolean') d.prefs.tips = p.tips;
      if (typeof p.hero === 'string' && /^hero_[a-z]{1,6}$/.test(p.hero)) d.prefs.hero = p.hero;
    }
    return d;
  }
  function load() {
    try { return sanitize(JSON.parse(localStorage.getItem('skyward2.progress'))); } catch (_) { return defaults(); }
  }
  function persist() {
    try { localStorage.setItem('skyward2.progress', JSON.stringify(state)); } catch (_) {}
    if (cloud) cloud.change(state);
    listeners.forEach(fn => { try { fn(state); } catch (_) {} });
  }

  /* Zusammenführen zweier Geräte-Stände */
  function merge(remote, base, local) {
    const r = sanitize(remote), b = sanitize(base), l = sanitize(local);
    const out = sanitize(r);
    for (const m of MAPS) {
      const o = out.maps[m.id], L = l.maps[m.id];
      for (const k of DIFFS) o[k] = Math.max(o[k], L[k]);
      o.endless = Math.max(o.endless, L.endless);
      o.chal = Array.from(new Set(o.chal.concat(L.chal))).slice(0, 8);
    }
    for (const a of ACH) if (l.ach[a.id] && !out.ach[a.id]) out.ach[a.id] = l.ach[a.id];
    for (const k of STAT_KEYS) out.stats[k] = r.stats[k] + Math.max(0, l.stats[k] - b.stats[k]);
    const G = root.AccountGameSync;
    const ignore = [];
    out.skins = {};
    out.prefs = G ? G.merge(r.prefs, b.prefs, l.prefs, ['prefs'], ignore) : l.prefs;
    return sanitize(out);
  }

  function mountCloud() {
    if (cloud || !root.AccountGameSync) return;
    try {
      cloud = root.AccountGameSync.create({
        game: 'skyward', defaults, initial: state,
        apply(s) { state = sanitize(s); try { localStorage.setItem('skyward2.progress', JSON.stringify(state)); } catch (_) {} listeners.forEach(fn => { try { fn(state); } catch (_) {} }); },
        merge: (remote, base, local) => merge(remote, base, local),
        notice: msg => root.SpioniroUI && root.SpioniroUI.toast && root.SpioniroUI.toast(msg)
      });
    } catch (_) { cloud = null; }
  }

  /* ---------------------------------------------------------- Freischaltungen */
  function mapsWon() { return MAPS.filter(m => DIFFS.some(k => state.maps[m.id][k])).length; }
  function mapUnlocked(id) {
    const i = MAPS.findIndex(m => m.id === id);
    return i <= 1 || mapsWon() >= i - 1;
  }
  function mapUnlockText(id) { const i = MAPS.findIndex(m => m.id === id); return `Gewinne auf ${i - 1} verschiedenen Karten (${mapsWon()}/${i - 1}).`; }
  function diffUnlocked(mapId, diff) {
    if (diff !== 'extreme') return true;
    const m = state.maps[mapId];
    return !!(m.normal || m.hard || m.extreme);
  }
  function towerUnlocked(id) { return !!TW.TOWERS[id]; }
  function setPref(k, v) { state.prefs[k] = v; persist(); }

  /* ---------------------------------------------------------- Erfolge */
  function grant(id, out) {
    if (state.ach[id]) return;
    state.ach[id] = Date.now();
    const a = ACH.find(x => x.id === id);
    if (a && out) out.push(a);
  }
  function checkLive(api, out) {
    const sim = api.sim;
    if (sim.money >= 5000) grant('rich', out);
    if (sim.towers.some(t => !TW.TOWERS[t.type].hero && Math.max(t.paths.a, t.paths.b, t.paths.c) >= 5)) grant('tier5', out);   // der Held steigt automatisch auf und zählt nicht
    if (sim.towers.some(t => t.type === 'ingenieur' && Math.max(t.paths.a, t.paths.b, t.paths.c) >= 5)) grant('support', out);
    const kinds = new Set(sim.towers.map(t => t.type).concat(sim._typesUsed || []).filter(id => !TW.TOWERS[id].hero));
    if (kinds.size >= 8) grant('allTowers', out);
    if (out.length) persist();
  }

  /* Missionsende verbuchen */
  function recordMission(api, info) {
    const sim = api.sim, out = [];
    const m = state.maps[sim.map.id];
    const s = state.stats;
    // Fortsetzung im Endlosmodus nach einem Kampagnensieg: nur die Differenz seit dem Sieg zählen
    const b = info.base || null, d = k => Math.max(0, (sim.stats[k] || 0) - (b ? b[k] || 0 : 0));
    if (!b) s.games++;
    s.waves += Math.max(0, sim.wave - (b ? b.wave : 0)); s.kills += d('kills'); s.bossKills += d('bossKills'); s.camoKills += d('camoKills');
    s.frozen += d('frozen'); s.placed += d('placed'); s.upgrades += d('upgrades'); s.abilities += d('abilities');
    s.earned += d('earned'); s.playSec += Math.round(info.playSec || 0);
    const chals = Object.keys(sim.chal).filter(k => sim.chal[k]);
    if (info.victory) {
      s.wins++;
      m[sim.diff.id] = 1;
      grant('firstWin', out);
      if (sim.stats.leaked === 0) grant('noLeak', out);
      if (sim.diff.id === 'hard' || sim.diff.id === 'extreme') grant('hard', out);
      if (sim.diff.id === 'extreme') grant('extreme', out);
      if (chals.length) { grant('challenge', out); for (const c of chals) if (!m.chal.includes(c)) m.chal.push(c); }
      if (chals.length >= 4) grant('allChallenges', out);
      if (MAPS.every(mm => DIFFS.some(k => state.maps[mm.id][k]))) grant('allMaps', out);
    } else if (!b) s.losses++;
    if (sim.mode === 'endless') { m.endless = Math.max(m.endless, sim.wave); if (sim.wave >= 85) grant('endless40', out); }
    if (s.bossKills >= 3) grant('boss3', out);
    if (s.frozen >= 500) grant('frozen500', out);
    if (s.camoKills >= 300) grant('camo300', out);
    if (s.kills >= 100000) grant('kills10k', out);
    if (s.abilities >= 50) grant('abilities50', out);
    persist();
    return out;
  }

  /* ---------------------------------------------------------- Missionsspeicher */
  const owner = () => { try { return (root.SpioniroAccount && root.SpioniroAccount.getUsername && root.SpioniroAccount.getUsername() || 'guest').toLowerCase(); } catch (_) { return 'guest'; } };
  const mKey = () => 'skyward2.mission.' + owner();
  function saveMission(data) { try { if (data) localStorage.setItem(mKey(), JSON.stringify({ at: Date.now(), data })); } catch (_) {} }
  function loadMission() { try { const v = JSON.parse(localStorage.getItem(mKey())); return v && v.data && v.data.v === 3 ? v : null; } catch (_) { return null; } }
  function clearMission() { try { localStorage.removeItem(mKey()); } catch (_) {} }

  root.SkyProgress = {
    ACH, DIFFS, STAT_KEYS, get state() { return state; }, defaults, sanitize, merge, mountCloud,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    mapsWon, mapUnlocked, mapUnlockText, diffUnlocked, towerUnlocked, setPref,
    checkLive, recordMission, saveMission, loadMission, clearMission, persist
  };
})(typeof window !== 'undefined' ? window : globalThis);
