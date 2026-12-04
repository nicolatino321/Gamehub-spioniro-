/**
 * progress.js – Levelsystem im Frontend (window.SpioniroProgress). Server: supabase/schema/88_progression.sql.
 *
 * XP, Level, Streak und Freischaltungen rechnet nur der Server. Dieses Modul zeigt sie dezent an und verwaltet
 * die Ausrüstung (Profilrahmen, Minigolf-Ballspur, Billard-Queue).
 *
 *   SpioniroProgress.me(force)              → eigener Stand (gecacht; null ohne Konto)
 *   SpioniroProgress.cached()               → letzter bekannter eigener Stand (sofort, ohne Netz)
 *   SpioniroProgress.profile(userId)        → Level/Streak/Rahmen eines anderen Profils
 *   SpioniroProgress.equip(slot, key)       → 'frame' | 'trail' | 'cue', key = '' für keinen
 *   SpioniroProgress.has(key)               → freigeschaltet? (z. B. 'ball.galaxy')
 *   SpioniroProgress.minigolfStart(match, holes) / minigolfFinish(match)
 *   SpioniroProgress.frameClass(key)        → CSS-Klassen für einen Rahmen um ein rundes Profilbild
 *   SpioniroProgress.lineHtml(data)         → kleine Zeile „Level 7 · Streak 4“
 *   SpioniroProgress.renderOwn(host)        → Kachel „Level & Belohnungen“ (Einstellungen → Profil) mit „Ansehen“
 *   SpioniroProgress.openPass(track)        → Battle-Pass-Fenster: Belohnungen je Mission der Reihe nach, Ausrüsten
 *   SpioniroProgress.toggleFramePicker(card, btn) → Rahmen-Auswahl unter dem Profilkopf der Einstellungen
 *   SpioniroProgress.nextHint(kind)         → Text zur nächsten Belohnung einer Art (z. B. 'ball')
 *   document-Event 'spioniro:progress'      → detail = neuer eigener Stand
 * Neu Freigeschaltetes meldet ein kurzer Hinweis (einmal je Gerät).
 */
window.SpioniroProgress = (function () {
  'use strict';
  const KIND = { ball: 'Minigolfball', trail: 'Ballspur', cue: 'Billard-Queue', frame: 'Profilrahmen' };
  const UNIT = { level: 'Level', minigolf_rounds: 'Minigolf-Runden online', billiard_games: 'Billard-Partien online', streak_best: 'Werktage Streak', oiam_games: 'One-in-a-Million-Partien' };
  let client = null, data = null, loading = null;

  const acc = () => window.SpioniroAccount;
  const logged = () => !!(acc() && acc().isLoggedIn && acc().isLoggedIn());
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = n => Number(n || 0).toLocaleString('de-DE');
  const storeKey = () => 'spProgress:' + ((acc() && acc().getUsername && acc().getUsername()) || '');

  function getClient() {
    if (client) return client;
    const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
    const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key || !window.supabase || !window.supabase.createClient) return null;
    client = window.supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    return client;
  }
  async function rpc(name, params) {
    if (!logged()) throw new Error('Nicht angemeldet');
    const c = getClient(); if (!c) throw new Error('Keine Verbindung');
    const { data: res, error } = await c.rpc(name, { p_username: acc().getUsername(), p_code: acc().getCode(), ...(params || {}) });
    if (error) throw new Error(error.message || 'Fehler');
    return res;
  }

  function cached() {
    if (!logged()) return null;
    if (data) return data;
    try { data = JSON.parse(localStorage.getItem(storeKey()) || 'null'); } catch (_) { data = null; }
    return data;
  }
  function set(d) {
    if (!d || typeof d !== 'object') return d;
    data = d;
    try { localStorage.setItem(storeKey(), JSON.stringify(d)); } catch (_) {}
    announceNew(d);
    try { document.dispatchEvent(new CustomEvent('spioniro:progress', { detail: d })); } catch (_) {}
    return d;
  }
  async function me(force) {
    if (!logged()) return null;
    if (data && !force && !loading) return data;
    if (loading && !force) return loading;
    loading = rpc('progress_me').then(set).finally(() => { loading = null; });
    return loading;
  }
  const has = key => { const d = cached(); return !!(d && Array.isArray(d.unlocks) && d.unlocks.some(u => u.key === key)); };
  const unlockedOf = kind => { const d = cached(); return d && Array.isArray(d.unlocks) ? d.unlocks.filter(u => u.kind === kind) : []; };
  const equipped = slot => { const d = cached(); return (d && d.equipped && d.equipped[slot]) || ''; };

  // Neu Freigeschaltetes einmal je Gerät melden. Beim allerersten Laden nichts melden (Bestand).
  function announceNew(d) {
    if (!Array.isArray(d.unlocks)) return;
    const k = storeKey() + ':seen';
    let seen = null;
    try { seen = JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) {}
    const keys = d.unlocks.map(u => u.key);
    try { localStorage.setItem(k, JSON.stringify(keys)); } catch (_) {}
    if (!Array.isArray(seen)) return;
    const fresh = d.unlocks.filter(u => !seen.includes(u.key));
    if (!fresh.length || !window.SpioniroUI || !window.SpioniroUI.toast) return;
    const names = fresh.slice(0, 3).map(u => (u.kind === 'ball' ? 'Ball „' + u.label + '“' : u.label)).join(', ');
    window.SpioniroUI.toast('Freigeschaltet: ' + names + (fresh.length > 3 ? ' …' : ''), 4200);
    if (window.SpioniroUI.sfx) window.SpioniroUI.sfx('win');
  }

  async function profile(userId) { return rpc('progress_profile', { p_target_user_id: userId || null }); }
  async function equip(slot, key) { return set(await rpc('progress_equip', { p_slot: slot, p_key: key || '' })); }
  // info: Seed, Einstellungen, Spieler → Lobby-Archiv der Admin-Konsole
  async function minigolfStart(match, holes, info) { if (!logged()) return null; try { return await rpc('minigolf_round_start', { p_match: match, p_holes: holes, p_info: info || null }); } catch (_) { return null; } }
  async function minigolfFinish(match) {
    if (!logged()) return null;
    try { const r = await rpc('minigolf_round_finish', { p_match: match }); if (r && r.progress) set(r.progress); return r; } catch (_) { return null; }
  }

  // ── Darstellung ──────────────────────────────────────────────────────────
  function css() {
    if (document.getElementById('sp-progress-css')) return;
    const s = document.createElement('style');
    s.id = 'sp-progress-css';
    s.textContent = `
.sp-framed{position:relative;isolation:isolate}
.sp-framed::after{content:'';position:absolute;inset:-7px;border-radius:50%;padding:5px;background:var(--sp-fr);pointer-events:none;z-index:2;
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude;
  filter:drop-shadow(0 2px 0 rgba(21,15,43,.85))}
/* dunkle Außenlinie: Rahmen heben sich auf jedem Hintergrund ab */
.sp-framed::before{content:'';position:absolute;inset:-9px;border-radius:50%;border:2px solid var(--c-ink,#150f2b);pointer-events:none;z-index:1}
.sp-fr-bronze{--sp-fr:conic-gradient(#f2c28a,#8a5226,#e0a060,#6e3e18,#f2c28a)}
.sp-fr-silver{--sp-fr:conic-gradient(#ffffff,#8a93a6,#e9edf5,#6f7890,#ffffff)}
.sp-fr-gold{--sp-fr:conic-gradient(#fff3b0,#c98a12,#ffe27a,#a8700a,#fff3b0)}
.sp-fr-gold::after{filter:drop-shadow(0 2px 0 rgba(21,15,43,.85)) drop-shadow(0 0 6px rgba(255,210,63,.7))}
.sp-fr-rare{--sp-fr:conic-gradient(#efe4ff,#9a6af5,#d4b8ff,#7448d8,#efe4ff)}
.sp-fr-rarity{--sp-fr:conic-gradient(#7cf0d0,#3fb7ff,#b98cff,#ff7ac4,#7cf0d0)}
.sp-fr-million{--sp-fr:conic-gradient(#ff5a5f,#ffd23f,#6ee07a,#3fb7ff,#b98cff,#ff5a5f)}
.sp-fr-million::after{animation:sp-spin 6s linear infinite}
@keyframes sp-spin{to{transform:rotate(1turn)}}
@media (prefers-reduced-motion:reduce){.sp-fr-million::after{animation:none}}
.sp-lvl{display:inline-flex;align-items:center;gap:6px;margin-top:3px;font-size:12px;color:var(--c-muted,#9292aa);font-variant-numeric:tabular-nums}
.sp-lvl b{font-weight:700;color:inherit}
.sp-lvl-bar{display:inline-block;width:46px;height:5px;border-radius:9px;background:rgba(127,127,160,.28);overflow:hidden;vertical-align:middle}
.sp-lvl-bar i{display:block;height:100%;background:currentColor;border-radius:inherit;opacity:.75}
.soc-profile-hero .soc-profile-id{flex:1 1 auto;min-width:0}
.soc-profile-level{flex:0 0 auto;align-self:center;display:grid;justify-items:end;gap:4px;padding-left:8px;text-align:right;color:var(--c-muted,#9292aa);font-size:12px;font-variant-numeric:tabular-nums}
.soc-profile-level b{font-size:15px;color:var(--c-text,#f3f3ff)}
.soc-profile-level .sp-lvl-bar{width:64px}
.soc-profile-level.is-self{cursor:pointer;border-radius:10px;padding:4px 6px;margin-right:-6px}
.soc-profile-level.is-self:hover,.soc-profile-level.is-self:focus-visible{background:rgba(255,255,255,.07);outline:none}
.soc-profile-level .sp-lvl-xp{font-size:11px;white-space:nowrap}
.soc-profile-level.is-self::after{content:'›';position:absolute;right:-6px;top:50%;transform:translateY(-50%);font-size:16px;opacity:.6}
.soc-profile-level.is-self{position:relative;padding-right:12px}
.sa-progress-tile{margin:0 0 14px}
.sp-tile{cursor:default}
.sp-tile-text{display:grid;gap:4px;min-width:0;flex:1}
.sp-tile-text small b{color:var(--c-text,#fff7ea)}
.sp-tile .sp-lvl-bar{width:min(220px,100%);height:7px;color:var(--c-yellow,#ffd23f)}
.sp-tile .sp-lvl-bar i{opacity:1}
.sa-progress-tile{display:grid;gap:12px}
/* mit Rahmen wippt das Bild nicht (sonst liefe es aus dem Rahmen bzw. die Stifte wackelten mit) */
.profile-ava-wrap.sp-framed .profile-ava{animation:none}
.profile-ava-wrap.sp-framed .profile-edit{z-index:3}
.sp-frame-pick{width:100%;max-width:440px;padding:12px 10px;border:var(--c-line,3px) solid var(--c-ink,#150f2b);border-radius:var(--c-r,18px);background:var(--c-surface,#3d2f73);box-shadow:var(--c-shadow-sm,0 3px 0 #150f2b);animation:sp-pop .18s ease-out}
@keyframes sp-pop{from{opacity:0;transform:translateY(-6px)}}
@media (prefers-reduced-motion:reduce){.sp-frame-pick{animation:none}}
.sp-frame-opts{display:flex;flex-wrap:wrap;justify-content:center;gap:6px}
.sp-frame-opt{display:grid;justify-items:center;align-content:start;gap:6px;width:70px;padding:8px 2px 6px;border:0;border-radius:14px;background:none;cursor:pointer;color:var(--c-text,#fff7ea);font:inherit}
.sp-frame-opt small{font-size:11px;font-weight:700;line-height:1.2;color:var(--c-muted,#c8bdec);text-shadow:none;overflow-wrap:anywhere}
.sp-frame-opt .sp-art-frame{width:40px;height:40px}
.sp-frame-opt .sp-art-frame.sp-framed::after{inset:-5px;padding:4px}
.sp-frame-opt .sp-art-frame.sp-framed::before{inset:-7px}
.sp-frame-none{display:block;width:40px;height:40px;border-radius:50%;border:3px dashed var(--c-muted,#c8bdec);position:relative}
.sp-frame-none::after{content:'';position:absolute;left:50%;top:-4px;bottom:-4px;width:3px;background:var(--c-muted,#c8bdec);transform:translateX(-50%) rotate(45deg);border-radius:2px}
.sp-frame-opt:hover{background:rgba(255,255,255,.06)}
.sp-frame-opt.is-on{background:rgba(255,210,63,.16);box-shadow:inset 0 0 0 3px var(--c-yellow,#ffd23f)}
.sp-frame-opt.is-on small{color:var(--c-yellow,#ffd23f)}
.sp-frame-opt:focus-visible{outline:3px solid var(--c-blue,#3fa7ff);outline-offset:1px}
.sp-frame-opt:disabled{opacity:.6;cursor:default}
.sp-frame-empty{margin:0;font-size:13px;line-height:1.4;color:var(--c-muted,#c8bdec);text-shadow:none}
.c-modal.sp-pass{z-index:9850;padding:14px;background:rgba(14,9,32,.62)}
.sp-pass-box{font-family:'Nunito',ui-rounded,system-ui,sans-serif;width:min(100%,720px);max-height:min(92vh,760px);display:flex;flex-direction:column;padding:0;overflow:hidden}
.sp-pass-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 16px 6px}
.sp-pass-head h2{margin:0;font:700 22px var(--c-font-display,'Fredoka'),system-ui,sans-serif}
.sp-pass-x svg{width:20px;height:20px}
.sp-pass-body{overflow:auto;padding:4px 16px 18px;display:grid;gap:12px}
.sp-pass-sum{display:flex;align-items:center;gap:14px;padding:12px 14px;border:var(--c-line,3px) solid var(--c-ink,#150f2b);border-radius:var(--c-r,18px);background:var(--c-surface-2,#4a3a85);box-shadow:var(--c-shadow-sm,0 3px 0 #150f2b)}
.sp-pass-lvl{display:grid;place-items:center;min-width:64px;height:64px;border-radius:50%;border:var(--c-line,3px) solid var(--c-ink,#150f2b);background:var(--c-yellow,#ffd23f);color:#24183f;line-height:1}
.sp-pass-lvl b{display:block;font:700 34px/1 var(--c-font-display,'Fredoka'),system-ui,sans-serif;text-align:center;transform:translateY(1px)}
.sp-pass-xp{display:grid;gap:5px;flex:1;min-width:0;font-size:13px;color:var(--c-muted,#c8bdec)}
.sp-pass-xp .sp-lvl-bar{width:100%;height:10px;color:var(--c-yellow,#ffd23f);border:2px solid var(--c-ink,#150f2b)}
.sp-pass-xp .sp-lvl-bar i{opacity:1}
.sp-pass-tabs{position:relative;display:flex;gap:8px;overflow-x:auto;padding:2px 2px 6px;scrollbar-width:thin}
.sp-pass-tab{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border:var(--c-line,3px) solid var(--c-ink,#150f2b);border-radius:999px;background:var(--c-surface,#3d2f73);color:var(--c-text,#fff7ea);font:700 14px var(--c-font-display,'Fredoka'),system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 0 var(--c-ink,#150f2b)}
.sp-pass-tab svg{width:18px;height:18px}
.sp-pass-tab small{font:700 11px system-ui,sans-serif;opacity:.75}
.sp-pass-tab.is-on{background:var(--c-yellow,#ffd23f);color:#24183f}
.sp-pass-how{margin:0;font-size:13px;line-height:1.45;color:var(--c-muted,#c8bdec)}
.sp-pass-track{position:relative;list-style:none;margin:0;padding:6px 2px 10px;display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin}
.sp-node{flex:0 0 132px;scroll-snap-align:center;display:grid;justify-items:center;align-content:start;gap:4px;text-align:center}
.sp-node-seg{width:calc(100% + 10px);height:8px;margin-left:-10px;border-radius:9px;background:rgba(127,127,160,.3);overflow:hidden}
.sp-node:first-child .sp-node-seg{width:100%;margin-left:0}
.sp-node-seg i{display:block;height:100%;background:var(--c-yellow,#ffd23f);border-radius:inherit}
.sp-node-step{font:700 13px var(--c-font-display,'Fredoka'),system-ui,sans-serif;color:var(--c-muted,#c8bdec)}
.sp-node.is-done .sp-node-step,.sp-node.is-next .sp-node-step{color:var(--c-text,#fff7ea)}
.sp-node-card{position:relative;display:grid;place-items:center;width:96px;height:96px;border:var(--c-line,3px) solid var(--c-ink,#150f2b);border-radius:var(--c-r,18px);background:var(--c-surface-2,#4a3a85);box-shadow:var(--c-shadow-sm,0 3px 0 #150f2b)}
.sp-node.is-next .sp-node-card{background:var(--c-paper,#fff7ea);outline:3px solid var(--c-yellow,#ffd23f);outline-offset:2px}
.sp-node.is-locked .sp-node-card .sp-art{filter:grayscale(.85) brightness(.75)}
.sp-node.is-worn .sp-node-card{outline:3px solid var(--c-green,#3ddc84);outline-offset:2px}
.sp-node-badge{position:absolute;right:-8px;top:-8px;display:grid;place-items:center;width:26px;height:26px;border-radius:50%;border:2px solid var(--c-ink,#150f2b);background:var(--c-surface,#3d2f73);color:var(--c-text,#fff7ea)}
.sp-node-badge svg{width:15px;height:15px}
.sp-node.is-done .sp-node-badge{background:var(--c-green,#3ddc84);color:#0d2a1a}
.sp-node strong{font:700 14px var(--c-font-display,'Fredoka'),system-ui,sans-serif;line-height:1.2}
.sp-node>small{font-size:11px;color:var(--c-muted,#c8bdec)}
.sp-node .sp-node-note{font-size:11px;font-weight:700;color:var(--c-text,#fff7ea);opacity:.85}
.sp-node .sp-node-on{color:var(--c-green,#3ddc84);font-weight:800}
.sp-node-btn{margin-top:2px}
.sp-art{display:grid;place-items:center;width:64px;height:64px}
.sp-art-ball img{width:56px;height:56px}
.sp-art-mystery{width:54px;height:54px;border-radius:50%;border:3px dashed var(--c-muted,#c8bdec);font:700 28px var(--c-font-display,'Fredoka'),system-ui,sans-serif;color:var(--c-muted,#c8bdec)}
.sp-node.is-next .sp-art-mystery{color:#6a5aa0;border-color:#6a5aa0}
.sp-art-trail{display:flex;align-items:center;justify-content:center;gap:0}
.sp-art-trail i{display:block;width:calc(18px - var(--i) * 2.6px);height:calc(18px - var(--i) * 2.6px);margin-left:-3px;border-radius:50%;border:2px solid rgba(21,15,43,.5);opacity:calc(1 - var(--i) * .14)}
.sp-art-cue{position:relative;width:76px;height:64px}
.sp-art-cue i{position:absolute;left:4px;top:28px;width:70px;height:9px;border:2px solid var(--c-ink,#150f2b);border-radius:2px 6px 6px 2px;transform:rotate(-28deg);background:linear-gradient(90deg,var(--d) 0 4%,var(--c) 4% 56%,var(--b) 56% 62%,var(--a) 62% 100%)}
.sp-art-frame{width:58px;height:58px}
.sp-art-frame i{display:block;width:100%;height:100%;border-radius:50%;background:var(--c-surface,#3d2f73);border:2px solid var(--c-ink,#150f2b)}
@media (max-width:520px){.sp-node{flex-basis:118px}.sp-node-card{width:86px;height:86px}.sp-pass-head h2{font-size:19px}}
`;
    document.head.appendChild(s);
  }
  const FRAMES = ['bronze', 'silver', 'gold', 'rare', 'rarity', 'million'];
  function frameClass(key) {
    const id = String(key || '').replace(/^frame\./, '');
    if (!FRAMES.includes(id)) return '';
    css();
    return 'sp-framed sp-fr-' + id;
  }
  function applyFrame(el, key) {
    if (!el) return;
    el.classList.remove('sp-framed', ...FRAMES.map(f => 'sp-fr-' + f));
    const c = frameClass(key);
    if (c) el.classList.add(...c.split(' '));
  }
  function bar(v, from, to) {
    const p = to > from ? Math.max(0, Math.min(100, Math.round((v - from) / (to - from) * 100))) : 0;
    return `<span class="sp-lvl-bar" aria-hidden="true"><i style="width:${p}%"></i></span>`;
  }
  /** Kleiner Block fürs geöffnete Profil (rechts neben Name und Online-Status): Level, XP-Balken, Streak */
  function levelBoxHtml(d, self) {
    if (!d || !d.level) return '';
    css();
    const title = `${fmt(d.xp)} XP · nächstes Level bei ${fmt(d.xp_to)} XP`;
    return `<b title="${esc(title)}">Level ${esc(d.level)}</b>${bar(d.xp, d.xp_from, d.xp_to)}${d.streak > 0 ? `<span>Streak ${esc(d.streak)}</span>` : ''}`
      + (self ? `<small class="sp-lvl-xp" hidden>${fmt(d.xp - d.xp_from)} / ${fmt(d.xp_to - d.xp_from)} XP</small>` : '');
  }
  function lineHtml(d) {
    if (!d || !d.level) return '';
    css();
    const title = `${fmt(d.xp)} XP · nächstes Level bei ${fmt(d.xp_to)} XP`;
    return `<span class="sp-lvl" title="${esc(title)}"><b>Level ${esc(d.level)}</b>${bar(d.xp, d.xp_from, d.xp_to)}${d.streak > 0 ? `<span>· Streak ${esc(d.streak)}</span>` : ''}</span>`;
  }
  function nextText(x) {
    const left = Math.max(0, x.threshold - x.value);
    if (x.kind === 'ball') return x.track === 'level' ? `Neuer Minigolfball ab Level ${x.threshold}` : `Neuer Minigolfball in ${left} ${left === 1 ? 'Runde' : 'Runden'} online`;
    if (x.track === 'level') return `${x.label} ab Level ${x.threshold}`;
    return `${x.label} · ${x.value}/${x.threshold} ${UNIT[x.track] || ''}`;
  }
  function nextHint(kind) {
    const d = cached(); if (!d || !Array.isArray(d.next)) return '';
    const list = d.next.filter(x => x.kind === kind);
    if (!list.length) return '';
    list.sort((a, b) => (a.threshold - a.value) / Math.max(1, a.threshold) - (b.threshold - b.value) / Math.max(1, b.threshold));
    return list.map(nextText).join(' · ');
  }
  function streakText(d) {
    if (!(d.streak > 0)) return d.weekend ? 'Streak: keine – am Montag geht’s los' : 'Streak: keine – spiel heute eine Daily';
    let t = `Streak: ${d.streak} ${d.streak === 1 ? 'Werktag' : 'Werktage'}`;
    if (d.streak_today) t += ' · heute gezählt';
    else if (d.streak_until) {
      const u = new Date(d.streak_until);
      t += ' · läuft bis ' + u.toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    }
    return t;
  }

  // ── Kachel in den Profileinstellungen + Battle-Pass-Fenster ─────────────────
  const MISSIONS = [
    { track: 'level', name: 'Level', icon: 'star', step: t => 'Level ' + t,
      how: 'XP bekommst du für jede abgeschlossene Daily (40 XP, einmal am Tag je Spiel – auch am Wochenende) und für neue persönliche Rekorde in Block Boom und 2048 (25 XP, einmal am Tag je Spiel).' },
    { track: 'streak_best', name: 'Streak', icon: 'fire', step: t => t + (t === 1 ? ' Tag' : ' Tage'),
      how: 'Spiel an Werktagen (Mo–Fr) mindestens eine Daily. Am Wochenende hält die Streak. Sie reißt erst, wenn 48 Werktagsstunden lang keine Daily kommt. Zählt deine längste Streak.' },
    { track: 'minigolf_rounds', name: 'Minigolf', icon: 'flag', step: t => t + (t === 1 ? ' Runde' : ' Runden'),
      how: 'Spiel Minigolf online mit mindestens einem weiteren Konto und spiel alle Bahnen zu Ende. Pro Tag zählen höchstens 30 Runden.' },
    { track: 'billiard_games', name: 'Billard', icon: 'billiard', step: t => t + ' Partien',
      how: 'Spiel Billard online. Jede Partie, die regulär mit der Acht endet, zählt – Aufgeben nicht.' },
    { track: 'oiam_games', name: 'One in a Million', icon: 'gem', step: t => t + ' Partien',
      how: 'Spiel One in a Million zu Ende – Daily, Unlimited oder in der Lobby.' },
  ];
  const TRAIL_DOTS = { spark: ['#ffd23f', '#ff9a3c', '#fff1a8', '#ff5a5f', '#ffd23f'], rainbow: ['#ff5a5f', '#ffd23f', '#6ee07a', '#3fb7ff', '#b98cff'], stardust: ['#ffffff', '#b98cff', '#7cf0d0', '#fff1a8', '#ffffff'] };
  const CUE_COLORS = { wood: ['#4a2412', '#d9b26a', '#c98a4b', '#2f7fe0'], neon: ['#1a1446', '#2ee6c9', '#ff5fa2', '#ffd23f'], gold: ['#8a5a0a', '#fff3b0', '#ffc933', '#fff7ea'] };
  const ic = n => (window.SpioniroIcons ? window.SpioniroIcons.svg(n) : '');
  const xpLeftText = d => `noch ${fmt(d.xp_to - d.xp)} XP bis Level ${d.level + 1}`;

  // Rahmen-Auswahl direkt am Profilbild (Einstellungen → Profil, Stift unten links am Bild): klappt unter dem
  // Profilkopf eine Reihe mit allen freigeschalteten Rahmen und „Kein Rahmen“ auf. Antippen trägt den Rahmen sofort.
  const shortFrame = l => String(l || '').replace(/-Rahmen$/, '');
  function framePickHtml(d) {
    const frames = (Array.isArray(d.unlocks) ? d.unlocks : []).filter(u => u.kind === 'frame' && u.key);
    const cur = (d.equipped && d.equipped.frame) || '';
    if (!frames.length) {
      const first = t => Math.min(...(Array.isArray(d.catalog) ? d.catalog : []).filter(r => r.kind === 'frame' && r.track === t).map(r => r.threshold));
      const st = first('streak_best'), o = first('oiam_games');
      const how = Number.isFinite(st) && Number.isFinite(o) ? ` Rahmen gibt es ab ${st} Werktagen Streak oder ${o} One-in-a-Million-Partien.` : '';
      return `<p class="sp-frame-empty">Noch kein Profilrahmen freigeschaltet.${esc(how)}</p>`;
    }
    const opt = (key, label, art) => `<button type="button" class="sp-frame-opt${cur === key ? ' is-on' : ''}" role="radio" aria-checked="${cur === key}" data-sp-frame="${esc(key)}" aria-label="${esc(label)}">${art}<small>${esc(label)}</small></button>`;
    return `<div class="sp-frame-opts" role="radiogroup" aria-label="Profilrahmen">
      ${opt('', 'Kein Rahmen', '<span class="sp-frame-none" aria-hidden="true"></span>')}
      ${frames.map(f => opt(f.key, shortFrame(f.label), `<span class="sp-art-frame ${frameClass(f.key)}" aria-hidden="true"><i></i></span>`)).join('')}
    </div>`;
  }
  /** Rahmen-Auswahl unter dem Profilkopf auf- bzw. zuklappen. card = .profile-card, btn = Stift (für aria-expanded) */
  function toggleFramePicker(card, btn) {
    if (!card || !logged()) return;
    css();
    let el = card.querySelector('.sp-frame-pick');
    const setOpen = on => { if (btn) btn.setAttribute('aria-expanded', String(on)); };
    if (el) { el.remove(); setOpen(false); return; }
    el = document.createElement('div');
    el.className = 'sp-frame-pick';
    card.appendChild(el);
    setOpen(true);
    const draw = d => {
      if (!el.isConnected || !d) return;
      el.innerHTML = framePickHtml(d);
      el.querySelectorAll('[data-sp-frame]').forEach(b => b.addEventListener('click', async () => {
        if (b.getAttribute('aria-checked') !== 'true') {
          el.querySelectorAll('[data-sp-frame]').forEach(x => { x.disabled = true; });
          try { await equip('frame', b.dataset.spFrame); if (window.SpioniroUI) window.SpioniroUI.sfx('pop'); }
          catch (e) { if (window.SpioniroUI) window.SpioniroUI.toast(e.message || 'Fehler'); draw(cached()); return; }
        }
        el.remove(); setOpen(false);
        if (btn && btn.focus) btn.focus({ preventScroll: true });
      }));
    };
    const c = cached();
    if (c) draw(c); else el.innerHTML = '<p class="sp-frame-empty">Wird geladen …</p>';
    me(true).then(draw).catch(() => { if (!c && el.isConnected) el.innerHTML = '<p class="sp-frame-empty">Gerade nicht verfügbar.</p>'; });
  }

  async function renderOwn(host) {
    if (!host) return;
    css();
    if (!logged()) { host.innerHTML = ''; return; }
    const draw = d => {
      if (!host.isConnected || !d) return;
      host.innerHTML = `<div class="set-row sp-tile">
        <div class="sp-tile-text"><strong>Level &amp; Belohnungen</strong>
          <small><b>Level ${esc(d.level)}</b> · ${esc(xpLeftText(d))}</small>
          ${bar(d.xp, d.xp_from, d.xp_to)}</div>
        <button class="c-btn c-btn--primary c-btn--sm" type="button" data-sp-open>Ansehen</button>
      </div>`;
      host.querySelector('[data-sp-open]').addEventListener('click', () => openPass());
    };
    // Änderungen von anderswo (z. B. im Battle-Pass-Fenster getragen) sofort übernehmen
    const onUpdate = e => { if (!host.isConnected) { document.removeEventListener('spioniro:progress', onUpdate); return; } draw(e.detail); };
    document.addEventListener('spioniro:progress', onUpdate);
    const c = cached();
    if (c) draw(c); else host.innerHTML = '<div class="set-row sp-tile"><div><strong>Level &amp; Belohnungen</strong><small>Wird geladen …</small></div></div>';
    try { draw(await me(true)); } catch (e) { if (!c) host.innerHTML = '<div class="set-row sp-tile"><div><strong>Level &amp; Belohnungen</strong><small>Gerade nicht verfügbar.</small></div></div>'; }
  }

  // Minigolf-Bälle als Bild (gleiches Zeichnen wie im Spiel); Modul erst bei Bedarf
  let ballMod = null;
  const loadBalls = () => ballMod || (ballMod = import('/games/minigolf/js/render/ballskins.js').catch(() => null));

  function artHtml(r) {
    const id = String(r.key || '').replace(/^[a-z]+\./, '');
    if (r.kind === 'ball') return r.key ? `<span class="sp-art sp-art-ball" data-ball="${esc(id)}"></span>` : '<span class="sp-art sp-art-ball sp-art-mystery" aria-hidden="true">?</span>';
    if (r.kind === 'trail') return `<span class="sp-art sp-art-trail" aria-hidden="true">${(TRAIL_DOTS[id] || []).map((c, i) => `<i style="background:${c};--i:${i}"></i>`).join('')}</span>`;
    if (r.kind === 'cue') { const k = CUE_COLORS[id] || CUE_COLORS.wood; return `<span class="sp-art sp-art-cue" aria-hidden="true" style="--a:${k[0]};--b:${k[1]};--c:${k[2]};--d:${k[3]}"><i></i></span>`; }
    if (r.kind === 'frame') return `<span class="sp-art sp-art-frame ${frameClass(r.key)}" aria-hidden="true"><i></i></span>`;
    return '<span class="sp-art"></span>';
  }
  const rewardName = r => (r.kind === 'ball' && !r.label ? 'Überraschungsball' : r.label || '');

  let passEl = null, passTrack = 'level', passReturn = null;
  function closePass() {
    if (!passEl) return;
    passEl.remove(); passEl = null;
    window.removeEventListener('keydown', passKey, true);
    if (passReturn && passReturn.focus) passReturn.focus({ preventScroll: true });
  }
  function passKey(e) { if (e.key === 'Escape' && passEl) { e.stopPropagation(); e.preventDefault(); closePass(); } }

  function drawPass(d) {
    if (!passEl || !d) return;
    const vals = d.counters || {};
    const levelPos = d.level + (d.xp_to > d.xp_from ? (d.xp - d.xp_from) / (d.xp_to - d.xp_from) : 0);
    const valueOf = t => (t === 'level' ? levelPos : Number(vals[t]) || 0);
    const cat = Array.isArray(d.catalog) ? d.catalog : [];
    const mission = MISSIONS.find(m => m.track === passTrack) || MISSIONS[0];
    const items = cat.filter(r => r.track === mission.track).sort((a, b) => a.threshold - b.threshold);
    const v = valueOf(mission.track);
    const nextIdx = items.findIndex(r => !r.unlocked);
    const worn = d.equipped || {};
    const tabs = MISSIONS.map(m => {
      const list = cat.filter(r => r.track === m.track), done = list.filter(r => r.unlocked).length;
      return `<button type="button" role="tab" class="sp-pass-tab${m === mission ? ' is-on' : ''}" aria-selected="${m === mission}" data-sp-track="${m.track}">${ic(m.icon)}<span>${esc(m.name)}</span><small>${done}/${list.length}</small></button>`;
    }).join('');
    const nodes = items.map((r, i) => {
      const prev = i ? items[i - 1].threshold : (mission.track === 'level' ? 1 : 0);
      const fill = r.unlocked ? 100 : Math.max(0, Math.min(100, Math.round((v - prev) / Math.max(1e-9, r.threshold - prev) * 100)));
      const state = r.unlocked ? 'is-done' : i === nextIdx ? 'is-next' : 'is-locked';
      // Ballspuren wählt man im Minigolf (Stift an der Ball-Anzeige), hier gibt es dafür keinen Knopf
      const equippable = r.unlocked && r.key && (r.kind === 'frame' || r.kind === 'cue');
      const on = r.unlocked && r.key && worn[r.kind] === r.key;
      let foot = '';
      if (equippable) foot = `<button type="button" class="c-btn c-btn--sm ${on ? 'c-btn--ghost' : 'c-btn--primary'} sp-node-btn" data-sp-equip="${esc(r.kind)}" data-sp-key="${on ? '' : esc(r.key)}">${on ? 'Abnehmen' : 'Tragen'}</button>`;
      else if (r.unlocked && (r.kind === 'ball' || r.kind === 'trail')) foot = '<small class="sp-node-note">im Minigolf wählbar</small>';
      else if (state === 'is-next') foot = `<small class="sp-node-note">${mission.track === 'level' ? `noch ${fmt(Math.max(0, levelXp(r.threshold) - d.xp))} XP` : `${fmt(Math.floor(v))} / ${fmt(r.threshold)}`}</small>`;
      return `<li class="sp-node ${state}${on ? ' is-worn' : ''}">
        <span class="sp-node-seg" aria-hidden="true"><i style="width:${fill}%"></i></span>
        <span class="sp-node-step">${esc(mission.step(r.threshold))}</span>
        <span class="sp-node-card">${artHtml(r)}<span class="sp-node-badge" aria-hidden="true">${r.unlocked ? ic('check') : ic('lock')}</span></span>
        <strong>${esc(rewardName(r))}</strong><small>${esc(KIND[r.kind] || '')}</small>${on ? '<small class="sp-node-on">Getragen</small>' : ''}
        ${foot}
      </li>`;
    }).join('');
    const box = passEl.querySelector('.sp-pass-body');
    const scroller = box.querySelector('.sp-pass-track');
    const keepScroll = scroller && scroller.dataset.track === mission.track ? scroller.scrollLeft : null;
    box.innerHTML = `
      <div class="sp-pass-sum">
        <div class="sp-pass-lvl" role="img" aria-label="Level ${esc(d.level)}"><b aria-hidden="true">${esc(d.level)}</b></div>
        <div class="sp-pass-xp">${bar(d.xp, d.xp_from, d.xp_to)}<small>${fmt(d.xp - d.xp_from)} / ${fmt(d.xp_to - d.xp_from)} XP · ${esc(xpLeftText(d))}</small><small>${esc(streakText(d))}</small></div>
      </div>
      <nav class="sp-pass-tabs" role="tablist" aria-label="Missionen">${tabs}</nav>
      <p class="sp-pass-how">${esc(mission.how)}</p>
      ${items.length ? `<ol class="sp-pass-track" data-track="${mission.track}">${nodes}</ol>` : '<p class="sp-pass-how">Hier gibt es noch keine Belohnungen.</p>'}`;
    box.querySelectorAll('[data-sp-track]').forEach(b => b.addEventListener('click', () => { passTrack = b.dataset.spTrack; drawPass(cached()); if (window.SpioniroUI) window.SpioniroUI.sfx('pop'); }));
    box.querySelectorAll('[data-sp-equip]').forEach(b => b.addEventListener('click', async () => {
      box.querySelectorAll('[data-sp-equip]').forEach(x => { x.disabled = true; });
      try { drawPass(await equip(b.dataset.spEquip, b.dataset.spKey)); if (window.SpioniroUI) window.SpioniroUI.sfx('pop'); }
      catch (e) { if (window.SpioniroUI) window.SpioniroUI.toast(e.message || 'Fehler'); drawPass(cached()); }
      document.dispatchEvent(new CustomEvent('spioniro:progress-equip', { detail: cached() }));
    }));
    const track = box.querySelector('.sp-pass-track');
    if (track) {
      if (keepScroll != null) track.scrollLeft = keepScroll;
      else {
        // zuletzt Freigeschaltetes + Nächstes ganz zeigen
        const next = track.querySelector('.is-next'), cur = next ? (next.previousElementSibling || next) : track.querySelector('.sp-node:last-child');
        if (cur) track.scrollLeft = Math.max(0, cur.offsetLeft - 4);
      }
    }
    const onTab = box.querySelector('.sp-pass-tab.is-on'), tabBar = box.querySelector('.sp-pass-tabs');
    if (onTab && tabBar) tabBar.scrollLeft = Math.max(0, onTab.offsetLeft - (tabBar.clientWidth - onTab.offsetWidth) / 2);
    const balls = box.querySelectorAll('[data-ball]');
    if (balls.length) loadBalls().then(M => {
      if (!M) return;
      balls.forEach(el => { const i = M.BALL_SKINS.findIndex(s => s.id === el.dataset.ball); if (i >= 0 && !el.firstChild) el.innerHTML = `<img src="${M.ballImage(i, 56)}" alt="" width="56" height="56" draggable="false">`; });
    });
  }

  /** Battle-Pass-Fenster: alle Belohnungen je Mission der Reihe nach */
  async function openPass(track) {
    if (!logged()) return;
    css();
    if (track) passTrack = track;
    closePass();
    passReturn = document.activeElement;
    passEl = document.createElement('div');
    passEl.className = 'c-modal sp-pass is-open';
    passEl.innerHTML = `<div class="c-modal-box c-panel sp-pass-box" role="dialog" aria-modal="true" aria-labelledby="spPassTitle">
      <header class="sp-pass-head"><h2 id="spPassTitle">Level &amp; Belohnungen</h2><button type="button" class="c-btn c-iconbtn sp-pass-x" aria-label="Schließen">${ic('close')}</button></header>
      <div class="sp-pass-body"><p class="sp-pass-how">Wird geladen …</p></div></div>`;
    passEl.addEventListener('click', e => { if (e.target === passEl) closePass(); });
    passEl.querySelector('.sp-pass-x').addEventListener('click', closePass);
    document.body.appendChild(passEl);
    window.addEventListener('keydown', passKey, true);
    passEl.querySelector('.sp-pass-x').focus({ preventScroll: true });
    if (window.SpioniroUI) window.SpioniroUI.sfx('pop');
    const c = cached();
    if (c && Array.isArray(c.catalog)) drawPass(c);
    try {
      const d = await me(true);
      if (!Array.isArray(d && d.catalog)) { passEl.querySelector('.sp-pass-body').innerHTML = '<p class="sp-pass-how">Die Belohnungsübersicht ist gleich verfügbar – der Server wird gerade aktualisiert.</p>'; return; }
      drawPass(d);
    } catch (e) {
      if (passEl && !(c && c.catalog)) passEl.querySelector('.sp-pass-body').innerHTML = '<p class="sp-pass-how">Gerade nicht verfügbar.</p>';
    }
  }

  // Gesamt-XP am Beginn von Level L (gleiche Formel wie private.prog_level)
  function levelXp(L) { let x = 0; for (let k = 1; k < L; k++) x += 100 + 25 * (k - 1); return x; }

  if (acc() && acc().onChange) acc().onChange(() => { data = null; });

  return { me, cached, profile, equip, has, unlockedOf, equipped, minigolfStart, minigolfFinish, frameClass, applyFrame, lineHtml, levelBoxHtml, renderOwn, openPass, toggleFramePicker, nextHint };
})();
