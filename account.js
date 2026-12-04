/**
 * account.js – Spioniro Account-System.
 *
 * Login: Username + 4-Zeichen-Code (kein Mail, kein Passwort-im-Klartext).
 *        Code wird serverseitig bcrypt-gehasht.
 * Brute-Force-Schutz: 3 Fehlversuche → 10 Min Lock (serverseitig).
 *
 * Persistierung im Browser
 *   • Username + Code in localStorage (für Auto-Login).
 *   • Snapshot im Memory.
 *
 * API
 *   SpioniroAccount.isLoggedIn()
 *   SpioniroAccount.getUserId()
 *   SpioniroAccount.getUsername()
 *   SpioniroAccount.getDisplayName()
 *   SpioniroAccount.getSnapshot()
 *   SpioniroAccount.onChange(fn)            – fn(snapshot|null) wird gerufen
 *
 *   await SpioniroAccount.register(username, displayName) → code
 *   await SpioniroAccount.login(username, code)            → snapshot
 *   SpioniroAccount.logout()
 *
 *   await SpioniroAccount.save(patch)
 *   await SpioniroAccount.saveHighscore(game, score)
 *   await SpioniroAccount.topHighscores(game, limit?)
 *
 *   await SpioniroAccount.changeName(newDisplayName)
 *   await SpioniroAccount.changeCode()                     → new code
 *   await SpioniroAccount.deleteAccount()
 *
 * Hooks für Spiele
 *   Spiele können `SpioniroAccount.isLoggedIn()` prüfen und entweder:
 *     - Login fordern (Leaderboard)
 *     - silently saven (Casino-Balance / History / Highscores)
 *   Solange kein Account: alles bleibt lokal in localStorage.
 */
window.SpioniroAccount = (function () {
  'use strict';

  const KEY_USER = 'spioniroAccountUsername';
  const KEY_CODE = 'spioniroAccountCode';
  const KEY_SNAP = 'spioniroAccountSnapshot';   // gecachter letzter Server-Snapshot

  let supa = null;
  let snapshot = null;
  let secretRewardsCache = null;
  let lockedInfo = null;          // { reason } – Account wurde komplett gesperrt (Login scheitert mit „Account gesperrt“)
  let banUiRequested = false;
  const listeners = new Set();

  function getSupabase() {
    if (supa) return supa;
    if (!window.supabase || typeof window.supabase.createClient !== 'function') return null;
    const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
    const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    supa = window.supabase.createClient(url, key);
    return supa;
  }

  function getUsername() {
    try { return localStorage.getItem(KEY_USER); } catch (_) { return null; }
  }
  function getCode() {
    try { return localStorage.getItem(KEY_CODE); } catch (_) { return null; }
  }
  function setCreds(username, code) {
    try {
      if (username && code) {
        localStorage.setItem(KEY_USER, username);
        localStorage.setItem(KEY_CODE, code);
      } else {
        localStorage.removeItem(KEY_USER);
        localStorage.removeItem(KEY_CODE);
        localStorage.removeItem(KEY_SNAP);
      }
    } catch (_) {}
  }
  // Gecachten Snapshot lesen/schreiben. Damit ist man beim Seiten-Neuladen
  // SOFORT als eingeloggt sichtbar (optimistisch), noch bevor der Server
  // antwortet – kein „kurz abgemeldet"-Flackern mehr.
  function readCachedSnapshot() {
    try {
      const raw = localStorage.getItem(KEY_SNAP);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return (obj && typeof obj === 'object') ? obj : null;
    } catch (_) { return null; }
  }
  function writeCachedSnapshot(snap) {
    try {
      if (snap && typeof snap === 'object') localStorage.setItem(KEY_SNAP, JSON.stringify(snap));
      else localStorage.removeItem(KEY_SNAP);
    } catch (_) {}
  }
  function isLoggedIn() { return !!(getUsername() && getCode() && snapshot); }
  function getSnapshot() { return snapshot; }
  function getUserId() {
    return (snapshot && (snapshot.user_id || snapshot.id)) || getUsername() || null;
  }
  function getDisplayName() {
    if (snapshot && snapshot.display_name) return snapshot.display_name;
    return getUsername() || null;
  }
  function getAvatar() {
    const avatar = (snapshot && snapshot.avatar) || '';
    return window.SpioniroPlayerIdentity?.avatarFor
      ? window.SpioniroPlayerIdentity.avatarFor(avatar, getUserId() || getUsername())
      : (avatar || '👤');
  }

  function normalizeBadges(source) {
    const payload = source || snapshot || {};
    if (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.normalizeBadges) {
      return window.SpioniroPlayerIdentity.normalizeBadges(payload);
    }
    const arr = Array.isArray(payload.badges) ? payload.badges : [];
    const out = new Set(arr.map(b => String(b || '').toLowerCase().trim()).filter(Boolean));
    const role = payload.role ? String(payload.role).toLowerCase().trim() : '';
    if (role === 'dev') { out.add('developer'); out.add('verified'); }
    else if (role === 'support') { out.add('support'); out.add('verified'); }
    else if (role === 'verified') out.add('verified');
    return Array.from(out);
  }
  function getBadges() {
    return normalizeBadges(snapshot || {});
  }

  function onChange(fn) {
    listeners.add(fn);
    try { fn(snapshot); } catch (_) {}
    return () => listeners.delete(fn);
  }
  function emit() {
    listeners.forEach(fn => { try { fn(snapshot); } catch (_) {} });
    if (lockedInfo || (snapshot && (snapshot.ban_name || snapshot.ban_leaderboard))) loadBanUi();
  }

  // ── Bann-System (Server: supabase/schema/77_account_bans.sql, Oberfläche: ban-ui.js) ──
  //   locked      komplett gesperrt → Sperrbildschirm
  //   name        Name unzulässig → Sperrbildschirm „Name ändern“, bis der Name geändert ist
  //   leaderboard aus den Bestenlisten ausgeschlossen → nur ein Hinweis
  // ban-ui.js wird erst bei Bedarf nachgeladen (normale Spieler laden nichts zusätzlich).
  function getBan() {
    const s = snapshot || {};
    return {
      locked: !!lockedInfo,
      name: !!s.ban_name,
      namePrev: s.ban_name_prev || '',
      leaderboard: !!s.ban_leaderboard,
      reason: (lockedInfo && lockedInfo.reason) || s.ban_reason || '',
      displayName: s.display_name || getUsername() || '',
      blocked: !!lockedInfo || !!s.ban_name,      // Seite ist nicht benutzbar
    };
  }
  function loadBanUi() {
    if (banUiRequested || window.SpioniroBanUI || typeof document === 'undefined') return;
    banUiRequested = true;
    const s = document.createElement('script');
    s.src = '/ban-ui.js?v=1';
    s.async = true;
    s.onerror = () => { banUiRequested = false; };
    (document.head || document.documentElement).appendChild(s);
  }

  // ── Register ──────────────────────────────────────────────────────────
  // Spieler legt seinen 4-Zeichen-Code selbst fest. Akzeptiert werden
  // 4 Ziffern oder 4 Großbuchstaben/Ziffern (A-Z, 0-9). Normalisiert zu
  // Upper-Case, damit Login-Eingabe case-insensitive bleibt.
  function normalizeCode(raw) {
    return String(raw || '').toUpperCase().trim();
  }
  function isValidCode(code) {
    return /^[A-Z0-9]{4}$/.test(code);
  }
  async function register(username, displayName, code) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!username || username.length < 2) throw new Error('Benutzername mind. 2 Zeichen');
    if (!displayName || displayName.length < 2) throw new Error('Anzeigename mind. 2 Zeichen');
    const k = normalizeCode(code);
    if (!isValidCode(k)) throw new Error('Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)');
    const u = username.toLowerCase().trim();
    const { data, error } = await c.rpc('account_register', {
      p_username: u, p_display_name: displayName, p_code: k,
    });
    if (error) throw error;
    // Server bestätigt den Code zurück (so wissen wir, was wirklich gespeichert wurde)
    const finalCode = data || k;
    await login(u, finalCode);
    return finalCode;
  }

  // ── Login ─────────────────────────────────────────────────────────────
  async function login(username, code) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const u = String(username || '').toLowerCase().trim();
    const k = String(code || '').toUpperCase().trim();
    if (!u || !k) throw new Error('Username und Code nötig');
    const { data, error } = await c.rpc('account_login', { p_username: u, p_code: k });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Login fehlgeschlagen');
    setCreds(u, k);
    snapshot = row;
    lockedInfo = null;
    secretRewardsCache = null;
    writeCachedSnapshot(row);
    emit();
    // Nach erfolgreichem Login offene Rekorde automatisch hochladen
    // (z.B. Rekord wurde ausgeloggt erzielt → jetzt anmelden → trägt ein).
    try { flushPending(); } catch (_) {}
    return row;
  }

  function logout() {
    setCreds(null, null);
    snapshot = null;
    lockedInfo = null;
    secretRewardsCache = null;
    writeCachedSnapshot(null);
    emit();
  }

  // ── Save (debounced) ─────────────────────────────────────────────────
  let pendingPatch = null;
  let saveTimer = 0;
  function save(patch) {
    if (!isLoggedIn() || !patch) return Promise.resolve();
    pendingPatch = pendingPatch ? mergePatch(pendingPatch, patch) : { ...patch };
    return new Promise((resolve, reject) => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        const p = pendingPatch; pendingPatch = null;
        try {
          const c = getSupabase(); if (!c) throw new Error('no supabase');
          const { error } = await c.rpc('account_save', {
            p_username: getUsername(), p_code: getCode(), p_patch: p,
          });
          if (error) throw error;
          // Snapshot lokal updaten
          if (snapshot) {
            if (p.highscores) snapshot.highscores = { ...snapshot.highscores, ...p.highscores };
            for (const k of Object.keys(p)) if (k !== 'highscores') snapshot[k] = p[k];
            writeCachedSnapshot(snapshot);
            emit();
          }
          resolve();
        } catch (e) { console.warn('[Account.save]', e); reject(e); }
      }, 500);
    });
  }
  function mergePatch(a, b) {
    const out = { ...a };
    for (const k of Object.keys(b)) {
      if (k === 'highscores' && a.highscores && typeof b.highscores === 'object') {
        out.highscores = { ...a.highscores, ...b.highscores };
      } else { out[k] = b[k]; }
    }
    return out;
  }

  function saveHighscore(game, score) {
    if (!game || !Number.isFinite(+score) || +score <= 0) return Promise.resolve();
    return save({ highscores: { [game]: Math.floor(+score) } });
  }

  // ── Pending Records: Auto-Upload + Nachträglich-Eintragen ─────────────────
  // Zentraler Mechanismus für ALLE Spiele mit Rekorden (Suika, Casino, …):
  //   • rememberRecord(game, score): merkt den besten erreichten Rekord lokal –
  //     auch wenn man NICHT eingeloggt ist. Ist man eingeloggt, wird er sofort
  //     (automatisch) hochgeladen.
  //   • Loggt man sich später ein, werden alle noch offenen Rekorde automatisch
  //     hochgeladen (siehe onChange-Hook unten) und ein Event gefeuert, damit
  //     das Spiel eine Benachrichtigung/Toast zeigen kann.
  //   • Jedes Spiel registriert seinen Upload-Weg per registerUploader(game, fn).
  //     fn(score) → Promise. Suika ruft saveHighscore, Casino den Verified-RPC.
  //   • getPendingRecord(game) liefert {score, uploaded} – damit das Spiel unter
  //     einem nicht hochgeladenen Rekord einen „Hochladen"-Knopf zeigen kann.
  const KEY_PENDING = 'spioniroPendingRecords';
  const uploaders = {};            // game → async (score) => void

  function readPending() {
    try {
      const raw = localStorage.getItem(KEY_PENDING);
      const obj = raw ? JSON.parse(raw) : null;
      return (obj && typeof obj === 'object') ? obj : {};
    } catch (_) { return {}; }
  }
  function writePending(map) {
    try { localStorage.setItem(KEY_PENDING, JSON.stringify(map || {})); } catch (_) {}
  }

  function fireRecordEvent(name, detail) {
    try {
      if (typeof window !== 'undefined' && window.dispatchEvent) {
        window.dispatchEvent(new CustomEvent(name, { detail }));
      }
    } catch (_) {}
  }

  function registerUploader(game, fn) {
    if (game && typeof fn === 'function') uploaders[game] = fn;
    // Sobald ein Uploader bereitsteht UND wir eingeloggt sind, offene Rekorde
    // dieses Spiels gleich abarbeiten (Reihenfolge-unabhängig vom Script-Load).
    if (isLoggedIn()) flushPending(game);
  }

  function getPendingRecord(game) {
    const map = readPending();
    const e = map[game];
    return e ? { score: e.score | 0, uploaded: !!e.uploaded } : null;
  }

  /**
   * rememberRecord(game, score) – einen erreichten Rekord registrieren.
   * Speichert nur, wenn er den bisher gemerkten Wert übersteigt. Liefert ein
   * Promise<{remembered, uploaded}>:
   *   • eingeloggt → sofortiger Upload-Versuch.
   *   • ausgeloggt → nur lokal gemerkt; Upload erfolgt automatisch nach Login.
   */
  async function rememberRecord(game, score) {
    score = Math.floor(+score || 0);
    if (!game || score <= 0) return { remembered: false, uploaded: false };
    const map = readPending();
    const prev = map[game];
    // Höheren Wert behalten. Ein bereits hochgeladener, niedrigerer Stand wird
    // durch den neuen Rekord ersetzt (uploaded:false → wird neu hochgeladen).
    if (!prev || score > (prev.score | 0)) {
      map[game] = { score, uploaded: false, at: Date.now() };
      writePending(map);
    }
    if (isLoggedIn()) {
      const ok = await flushPending(game);
      return { remembered: true, uploaded: ok };
    }
    return { remembered: true, uploaded: false };
  }

  /**
   * flushPending(game?) – lädt offene Rekorde hoch (alle oder nur eins).
   * Nur wenn eingeloggt UND ein Uploader registriert ist. Bei Erfolg wird das
   * Event 'spioniro:record-uploaded' gefeuert (für Toast/Benachrichtigung).
   */
  async function flushPending(game) {
    if (!isLoggedIn()) return false;
    const map = readPending();
    const games = game ? [game] : Object.keys(map);
    let anyUploaded = false;
    for (const g of games) {
      const entry = map[g];
      if (!entry || entry.uploaded) continue;
      const up = uploaders[g];
      if (!up) continue;                       // Uploader noch nicht registriert → später
      try {
        await up(entry.score | 0);
        entry.uploaded = true;
        writePending(map);
        anyUploaded = true;
        fireRecordEvent('spioniro:record-uploaded', { game: g, score: entry.score | 0 });
      } catch (e) {
        console.warn('[Account.flushPending]', g, e);
        // bleibt uploaded:false → nächster Versuch (Login/registerUploader)
      }
    }
    return anyUploaded;
  }

  /**
   * saveImmediate(patch) – wie save(), aber OHNE Debounce. Wird bei
   * sicherheitsrelevanten Updates aufgerufen (Geld setzen, Geld verlieren),
   * damit der Spieler nicht durch Tab-Close den Stand zurückrollen kann.
   * Auch flush()-t ein etwaiges pending debounced save zuerst.
   */
  async function saveImmediate(patch) {
    if (!isLoggedIn() || !patch) return;
    // Erst pending debounced save mergen
    pendingPatch = pendingPatch ? mergePatch(pendingPatch, patch) : { ...patch };
    const p = pendingPatch; pendingPatch = null;
    clearTimeout(saveTimer);
    try {
      const c = getSupabase(); if (!c) throw new Error('no supabase');
      const { error } = await c.rpc('account_save', {
        p_username: getUsername(), p_code: getCode(), p_patch: p,
      });
      if (error) throw error;
      if (snapshot) {
        if (p.highscores) snapshot.highscores = { ...snapshot.highscores, ...p.highscores };
        for (const k of Object.keys(p)) if (k !== 'highscores') snapshot[k] = p[k];
        writeCachedSnapshot(snapshot);
        emit();
      }
    } catch (e) { console.warn('[Account.saveImmediate]', e); }
  }

  /**
   * saveBeacon – fire-and-forget Save via fetch + keepalive. Funktioniert
   * auch wenn der Tab gerade geschlossen wird (= Browser garantiert das
   * Senden). Im Gegensatz zu sendBeacon kann fetch+keepalive Custom-Header
   * setzen (Supabase braucht apikey + Authorization).
   *
   * Wird typischerweise im 'pagehide'-Handler aufgerufen, kombiniert mit
   * pending debounced saves.
   */
  function saveBeacon(patch) {
    if (!isLoggedIn() || !patch) return;
    if (pendingPatch) {
      patch = mergePatch(pendingPatch, patch);
      pendingPatch = null;
      clearTimeout(saveTimer);
    }
    try {
      const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
      const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) return;
      const body = JSON.stringify({
        p_username: getUsername(), p_code: getCode(), p_patch: patch,
      });
      fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/account_save', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'apikey': key,
        },
        body,
      }).catch(() => {});
    } catch (_) {}
  }

  /**
   * onlineHighscore(game) – liest den eigenen, online gespeicherten Highscore
   * für ein Spiel aus dem Snapshot (oder 0). Nur sinnvoll wenn eingeloggt.
   */
  function onlineHighscore(game) {
    if (!snapshot || !snapshot.highscores) return 0;
    const v = snapshot.highscores[game];
    return Number.isFinite(+v) ? Math.floor(+v) : 0;
  }

  /**
   * hasUnsyncedRecord(game) – true, wenn ein lokal gemerkter Rekord existiert,
   * der höher ist als der online gespeicherte Stand und (noch) nicht hochgeladen
   * wurde. Spiele nutzen das, um beim Öffnen des Leaderboards eine Nachfrage
   * ("Möchtest du deinen neuen Highscore hochladen?") anzuzeigen.
   */
  function hasUnsyncedRecord(game) {
    const pend = getPendingRecord(game);
    if (!pend || pend.uploaded) return false;
    const local = pend.score | 0;
    if (local <= 0) return false;
    if (!isLoggedIn()) return true;          // ausgeloggt: muss erst rein
    return local > onlineHighscore(game);    // eingeloggt: nur wenn lokal höher
  }

  async function topHighscores(game, limit) {
    const c = getSupabase(); if (!c) return [];
    const { data, error } = await c.rpc('account_highscores_top', {
      p_game: game, p_limit: limit || 50,
    });
    if (error) { console.warn('[Account.topHighscores]', error); return []; }
    return data || [];
  }

  // ── Settings: Name/Code ändern, Account löschen ──────────────────────
  async function changeName(newDisplay) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const { error } = await c.rpc('account_change_name', {
      p_username: getUsername(), p_code: getCode(), p_new_display: newDisplay,
    });
    if (error) throw error;
    if (snapshot) {
      snapshot.display_name = newDisplay; snapshot.last_name_change_at = new Date().toISOString();
      // Der Server hebt einen Namensbann mit der Änderung auf
      if (snapshot.ban_name) { snapshot.ban_name = false; snapshot.ban_name_prev = null; if (!snapshot.ban_leaderboard) snapshot.ban_reason = null; }
      writeCachedSnapshot(snapshot); emit();
    }
  }
  /**
   * changeCode(newCode?) – Code ändern.
   *   • Mit newCode: Spieler setzt den Code selbst (4 Zeichen, A-Z/0-9).
   *   • Ohne newCode: Server würfelt einen zufälligen aus (Legacy-Modus).
   * Server prüft 7-Tage-Cooldown.
   */
  async function changeCode(newCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    let k = null;
    if (newCode != null && newCode !== '') {
      k = normalizeCode(newCode);
      if (!isValidCode(k)) throw new Error('Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)');
    }
    const { data, error } = await c.rpc('account_change_code', {
      p_username: getUsername(), p_code: getCode(), p_new_code: k,
    });
    if (error) throw error;
    // Lokal speichern – sonst ist der nächste save kaputt
    setCreds(getUsername(), data);
    if (snapshot) { snapshot.last_code_change_at = new Date().toISOString(); emit(); }
    return data;     // tatsächlich gespeicherten Code zurückgeben
  }
  async function deleteAccount() {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const { error } = await c.rpc('account_delete', {
      p_username: getUsername(), p_code: getCode(),
    });
    if (error) throw error;
    logout();
  }

  // ── Secret-Codes und exklusive Extras ───────────────────────────────
  function normalizeSecretCode(raw) {
    return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  async function getSecretRewards(force) {
    if (!isLoggedIn()) return [];
    if (!force && Array.isArray(secretRewardsCache)) return secretRewardsCache;
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const { data, error } = await c.rpc('account_secret_rewards', {
      p_username: getUsername(), p_code: getCode(),
    });
    if (error) throw error;
    secretRewardsCache = Array.isArray(data) ? data : [];
    return secretRewardsCache;
  }
  async function redeemSecretCode(rawCode) {
    if (!isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const secretCode = normalizeSecretCode(rawCode);
    if (secretCode.length < 8 || secretCode.length > 32) {
      throw new Error('Secret-Code muss 8 bis 32 Zeichen lang sein');
    }
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const { data, error } = await c.rpc('account_redeem_secret_code', {
      p_username: getUsername(), p_code: getCode(), p_secret_code: secretCode,
    });
    if (error) throw error;
    await getSecretRewards(true);
    try {
      window.dispatchEvent(new CustomEvent('spioniro:secret-reward', { detail: data || {} }));
    } catch (_) {}
    return data || {};
  }
  async function getSecretAssetUrl(entitlementKey) {
    if (!isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const wanted = String(entitlementKey || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._-]{2,79}$/.test(wanted)) throw new Error('Hintergrund ist ungültig');
    const apiBase = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL || '';
    const base = (window.ENV && window.ENV.SUPABASE_FUNCTIONS_URL)
      || (apiBase ? apiBase.replace(/\/$/, '') + '/functions/v1' : '');
    if (!base) throw new Error('Privater Bilddienst ist nicht konfiguriert');
    const response = await fetch(base.replace(/\/$/, '') + '/secret-assets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sign',
        username: getUsername(),
        code: getCode(),
        entitlement_key: wanted,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data?.error || 'Privater Hintergrund nicht verfügbar');
      err.status = response.status;
      throw err;
    }
    if (!data?.signed_url) throw new Error(data?.error || 'Privater Hintergrund nicht verfügbar');
    let signedUrl = String(data.signed_url);
    try {
      const parsed = new URL(signedUrl, apiBase || location.origin);
      if (/^(kong|supabase-kong|edge-runtime|localhost|127\.0\.0\.1)$/i.test(parsed.hostname)) {
        const publicApi = new URL(apiBase || location.origin);
        signedUrl = publicApi.origin + parsed.pathname + parsed.search + parsed.hash;
      } else if (!/^https?:\/\//i.test(signedUrl)) {
        const publicApi = (apiBase || location.origin).replace(/\/$/, '');
        signedUrl = parsed.pathname.startsWith('/storage/v1/')
          ? publicApi + parsed.pathname + parsed.search
          : publicApi + '/storage/v1' + parsed.pathname + parsed.search;
      } else signedUrl = parsed.toString();
    } catch (_) {
      throw new Error('Die private Bildadresse ist ungültig');
    }
    return { ...data, signed_url: signedUrl };
  }
  // ── Eigenes Profilbild (selbst gemalt) ─────────────────────────────
  function canDrawAvatar() {
    return isLoggedIn() && ['verified', 'support', 'dev'].includes(getSnapshot()?.role);
  }
  // Speichert ein WebP/PNG (Data-URL oder Base64, max. 64 KB). accounts.avatar
  // wird serverseitig auf "custom:<account_id>:<version>" gesetzt.
  async function saveCustomAvatar(imageDataUrl) {
    if (!isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    if (!canDrawAvatar()) throw new Error('Eigene Profilbilder benötigen mindestens die Rolle Beta-Tester');
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const { data, error } = await c.rpc('social_custom_avatar_set', {
      p_username: getUsername(), p_code: getCode(), p_image_base64: String(imageDataUrl || ''),
    });
    if (error) throw error;
    await login(getUsername(), getCode());
    return data || {};
  }
  async function deleteCustomAvatar() {
    if (!isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const { data, error } = await c.rpc('social_custom_avatar_delete', { p_username: getUsername(), p_code: getCode() });
    if (error) throw error;
    await login(getUsername(), getCode());
    return data || {};
  }
  // Öffentlich lesbar (auch für Gäste): Bilddaten zu Account-IDs.
  async function fetchCustomAvatars(ids) {
    const list = Array.from(new Set((ids || []).filter(id => /^[0-9a-f-]{36}$/i.test(String(id))))).slice(0, 50);
    if (!list.length) return [];
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    const { data, error } = await c.rpc('custom_avatars_get', { p_ids: list });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  function hasEntitlement(key) {
    const wanted = String(key || '').toLowerCase().trim();
    if (wanted && isLoggedIn() && getSnapshot()?.role === 'dev') return true;   // Admins haben jedes Extra
    return !!wanted && Array.isArray(secretRewardsCache)
      && secretRewardsCache.some(item => item && item.entitlement_key === wanted);
  }

  /**
   * adminSetCode(targetUsername, newCode) – Dev-only: setzt den Code eines
   * anderen Nutzers neu. Der alte Code wird NIE im Klartext sichtbar (er ist
   * bcrypt-gehasht). Serverseitig wird geprüft, dass der Aufrufer die Rolle
   * 'dev' hat. Schreibt einen Audit-Log-Eintrag (ohne Klartext-Code).
   *
   * Alle Admin-Methoden akzeptieren ein optionales `adminCode`-Argument. Wenn
   * nicht angegeben, wird der gespeicherte Code (getCode()) benutzt — Aufrufer
   * sollten aber den frisch eingegebenen Re-Auth-Code übergeben.
   */
  async function adminSetCode(targetUsername, newCode, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    const k = normalizeCode(newCode);
    if (!t) throw new Error('Benutzername fehlt');
    if (!isValidCode(k)) throw new Error('Code muss aus 4 Zeichen bestehen (A-Z oder 0-9)');
    const { error } = await c.rpc('account_admin_set_code', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_new_code: k,
    });
    if (error) throw error;
  }

  /**
   * adminSetRole(target, role, adminCode) – setzt die Rolle eines anderen
   * Nutzers. role ∈ {'dev','support','verified', null/''}.
   */
  async function adminSetRole(targetUsername, role, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const r = role ? String(role).toLowerCase().trim() : null;
    const { error } = await c.rpc('account_admin_set_role', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_role: r,
    });
    if (error) throw error;
  }

  /**
   * adminList(adminCode) – liefert die Liste aller Accounts (Username,
   * Anzeigename, Rolle, last_seen, erstellt_am). Nur Dev.
   */
  async function adminList(adminCode) {
    const c = getSupabase(); if (!c) return [];
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const { data, error } = await c.rpc('account_admin_list', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
    });
    if (error) throw error;
    return data || [];
  }

  async function adminOverview(adminCode) {
    const c = getSupabase(); if (!c || !isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const { data, error } = await c.rpc('account_admin_overview', {
      p_admin_username: getUsername(), p_admin_code: adminCode || getCode(),
    });
    if (error) throw error;
    return data;
  }
  // Aktivität (Schnellansicht): ohne Ziel gesamt + offene Lobbys, mit Ziel eine Person (supabase/schema/89_admin_konsole.sql)
  async function adminActivity(targetUsername, adminCode) {
    const c = getSupabase(); if (!c || !isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const { data, error } = await c.rpc('account_admin_activity', {
      p_admin_username: getUsername(), p_admin_code: adminCode || getCode(),
      p_target_username: targetUsername ? String(targetUsername).toLowerCase().trim() : null,
    });
    if (error) throw error;
    return data;
  }
  // Bilder aus Secret-Code-Belohnungen (Ball-Aufdrucke, Profilbilder) – öffentlich, als data:-URL, zwischengespeichert
  const rewardImageCache = new Map();
  async function rewardImages(ids) {
    const want = Array.from(new Set((ids || []).filter(id => /^[0-9a-f-]{36}$/i.test(String(id || '')))));
    const missing = want.filter(id => !rewardImageCache.has(id));
    if (missing.length) {
      const c = getSupabase();
      const req = c ? c.rpc('reward_images_get', { p_ids: missing.slice(0, 20) }).then(({ data, error }) => {
        if (error) throw error;
        const out = {}; (data || []).forEach(r => { out[r.id] = `data:${r.mime};base64,${r.data}`; }); return out;
      }) : Promise.resolve({});
      missing.forEach(id => rewardImageCache.set(id, req.then(m => m[id] || null).catch(() => { rewardImageCache.delete(id); return null; })));
    }
    const out = {};
    await Promise.all(want.map(async id => { out[id] = await rewardImageCache.get(id); }));
    return out;
  }
  // Freigeschaltetes Belohnungs-Profilbild als eigenes Profilbild verwenden
  async function useRewardAvatar(entitlementKey) {
    const c = getSupabase(); if (!c || !isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const { data, error } = await c.rpc('account_reward_avatar_use', { p_username: getUsername(), p_code: getCode(), p_entitlement_key: entitlementKey });
    if (error) throw error;
    return data;
  }

  async function adminInspect(targetUsername, adminCode) {
    const c = getSupabase(); if (!c || !isLoggedIn()) throw new Error('Bitte zuerst anmelden');
    const { data, error } = await c.rpc('account_admin_inspect', {
      p_admin_username: getUsername(), p_admin_code: adminCode || getCode(),
      p_target_username: String(targetUsername || '').toLowerCase().trim(),
    });
    if (error) throw error;
    return data;
  }

  /**
   * adminGet(targetUsername, adminCode) – liefert das ganze Profil eines
   * Nutzers (Highscores, Balance, Rolle, Sperre, Casino-Leaderboard-Eintrag).
   * Nur Dev. Liefert ein einzelnes Objekt (oder null, wenn nicht gefunden).
   */
  async function adminGet(targetUsername, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const { data, error } = await c.rpc('account_admin_get', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t,
    });
    if (error) throw error;
    return Array.isArray(data) ? (data[0] || null) : (data || null);
  }

  /**
   * adminSetHighscore(target, game, score, adminCode) – setzt den Highscore
   * eines Spiels. score = null oder < 0 ⇒ Highscore entfernen. Nur Dev.
   */
  async function adminSetHighscore(targetUsername, game, score, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const g = String(game || '').trim();
    if (!g) throw new Error('Spiel fehlt');
    const s = (score == null || score === '') ? null : Math.floor(+score);
    const { error } = await c.rpc('account_admin_set_highscore', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_game: g, p_score: s,
    });
    if (error) throw error;
  }

  /**
   * adminSetBalance(target, balanceCents, adminCode) – setzt die Casino-Balance
   * (in Cent) eines Nutzers. Nur Dev.
   */
  async function adminSetBalance(targetUsername, balanceCents, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const b = Math.floor(+balanceCents);
    if (!Number.isFinite(b) || b < 0) throw new Error('Ungültiger Betrag');
    const { error } = await c.rpc('account_admin_set_balance', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_balance: b,
    });
    if (error) throw error;
  }

  /**
   * adminSetCasino(target, action, adminCode) – schaltet den Casino-Leaderboard-
   * Eintrag eines Nutzers. action ∈ {'public','private','delete'}. Nur Dev.
   */
  async function adminSetCasino(targetUsername, action, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const a = String(action || '').toLowerCase().trim();
    if (!['public', 'private', 'delete'].includes(a)) throw new Error('Ungültige Aktion');
    const { error } = await c.rpc('account_admin_set_casino', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_action: a,
    });
    if (error) throw error;
  }

  /**
   * adminSetLock(target, locked, adminCode) – sperrt/entsperrt einen Account.
   * Gesperrte Accounts können sich nicht mehr anmelden und nichts speichern.
   * Nur Dev.
   */
  async function adminSetLock(targetUsername, locked, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const t = String(targetUsername || '').toLowerCase().trim();
    if (!t) throw new Error('Benutzername fehlt');
    const { error } = await c.rpc('account_admin_set_lock', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_target_username: t, p_locked: !!locked,
    });
    if (error) throw error;
  }

  /**
   * adminSetRealtimeOverloaded(on, adminCode) – setzt den globalen Schalter,
   * wenn die Supabase-Realtime-Layer überlastet ist. Die Clients lesen das
   * Flag aus system_flags und reduzieren ihre Live-Funktionen.
   */
  async function adminSetRealtimeOverloaded(on, adminCode) {
    const c = getSupabase(); if (!c) throw new Error('Supabase nicht verfügbar');
    if (!isLoggedIn()) throw new Error('Nicht angemeldet');
    const { error } = await c.rpc('admin_set_realtime_overloaded', {
      p_admin_username: getUsername(),
      p_admin_code: adminCode || getCode(),
      p_on: !!on,
    });
    if (error) throw error;
  }

  /**
   * verifyOwnCode(code) – prüft den Dev-Code per Try-and-Catch über einen
   * Admin-Endpoint, ohne tatsächlich etwas zu ändern. Liefert ein Objekt
   * { ok: bool, error?: string } damit das UI die echte Fehlerursache zeigen
   * kann ("Code falsch" vs "Keine Berechtigung" vs "Account nicht gefunden").
   */
  async function verifyOwnCode(code) {
    try { await adminList(code); return { ok: true }; }
    catch (e) {
      const msg = (e && e.message) ? String(e.message) : String(e);
      return { ok: false, error: msg };
    }
  }

  /**
   * getRealtimeOverloaded() – liest das aktuelle Flag aus system_flags.
   * Ergebnis wird gecached; aufrufer können force=true setzen um zu refreshen.
   */
  let _rtFlagCache = null;
  let _rtFlagAt = 0;
  async function getRealtimeOverloaded(force) {
    if (!force && _rtFlagCache !== null && Date.now() - _rtFlagAt < 30_000) return _rtFlagCache;
    const c = getSupabase(); if (!c) return false;
    try {
      const { data, error } = await c.from('system_flags').select('value').eq('key', 'realtime_overloaded').single();
      if (error) return _rtFlagCache || false;
      _rtFlagCache = !!(data && data.value && data.value.on);
      _rtFlagAt = Date.now();
      return _rtFlagCache;
    } catch (_) { return _rtFlagCache || false; }
  }

  // ── Pagehide-Hook: pending save als Beacon raus ──────────────────────
  // Wenn der User den Tab schließt während ein debounced save pending ist,
  // schicken wir es synchron raus (fetch+keepalive). So geht KEIN Stand
  // verloren, auch nicht "schnell schließen vor 500ms Debounce".
  function flushOnPagehide() {
    if (!isLoggedIn()) return;
    if (pendingPatch) {
      const p = pendingPatch; pendingPatch = null;
      clearTimeout(saveTimer);
      saveBeacon(p);
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushOnPagehide);
    window.addEventListener('beforeunload', flushOnPagehide);
    // visibilitychange auf 'hidden' (Mobile-Tab-Switch)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushOnPagehide();
    });
  }

  // ── Auto-Login beim Page-Load ────────────────────────────────────────
  // Robust gegen „beim erneuten Öffnen plötzlich abgemeldet":
  //   1. Optimistisch: gecachten Snapshot SOFORT setzen → man ist sofort
  //      sichtbar eingeloggt, kein Flackern. Der Server-Refresh läuft danach.
  //   2. Auf Supabase warten (CDN-Script lädt evtl. erst kurz nach uns).
  //   3. Re-Login mit Retry/Backoff. Ausgeloggt wird NUR bei einem eindeutigen
  //      Auth-Fehler vom Server ("Benutzername oder Code falsch").
  //      Alles andere (Timeout, leeres Resultat, Netzwerk, Supabase fehlt) →
  //      Creds + gecachten Snapshot behalten, niemals stillschweigend ausloggen.
  //      Auch die Fehlversuch-Sperre ("Zu viele falsche Codes …", SEC-001) meldet
  //      NICHT ab – sonst könnte ein Angreifer Spieler gezielt rauswerfen.

  // Liste echter Auth-Fehler (genau die raise exception aus account_login).
  // Nur DIESE rechtfertigen das Löschen der Creds.
  function isDefiniteAuthError(e) {
    const msg = ((e && e.message) || String(e || '')).toLowerCase();
    return msg.includes('benutzername oder code falsch') ||
           msg.includes('benutzername unbekannt') ||   // alte Server-Meldung
           msg.includes('code falsch') ||
           msg.includes('account not found') ||
           msg.includes('nicht gefunden');
  }

  // Warte bis das Supabase-CDN-Script geladen ist (max. ~10s, sanft pollend).
  function waitForSupabase(maxMs) {
    return new Promise((resolve) => {
      if (getSupabase()) { resolve(true); return; }
      const deadline = Date.now() + (maxMs || 10000);
      const tick = () => {
        if (getSupabase()) return resolve(true);
        if (Date.now() > deadline) return resolve(false);
        setTimeout(tick, 200);
      };
      tick();
    });
  }

  async function autoInit() {
    const u = getUsername(), k = getCode();
    if (!u || !k) return;

    // (1) Optimistisch aus Cache einloggen, damit das UI sofort „angemeldet"
    // zeigt. Wird nach dem Server-Refresh mit echten Daten überschrieben.
    if (!snapshot) {
      const cached = readCachedSnapshot();
      if (cached) { snapshot = cached; emit(); }
    }

    // (2) Auf Supabase warten – ohne Client kann der Re-Login gar nicht
    // gelingen, und ein Fehlschlag hier darf NIE ausloggen.
    const ok = await waitForSupabase(10000);
    if (!ok) {
      console.warn('[Account.autoInit] Supabase nicht geladen, behalte Login aus Cache.');
      return;
    }

    // (3) Re-Login mit bis zu 4 Versuchen (Backoff). Nur ein eindeutiger
    // Auth-Fehler loggt aus; transiente Fehler behalten den Login.
    const delays = [0, 800, 2000, 4000];
    for (let i = 0; i < delays.length; i++) {
      if (delays[i]) await new Promise(r => setTimeout(r, delays[i]));
      try {
        await login(u, k);
        return;                       // Erfolg
      } catch (e) {
        // Komplett gesperrt: kein Wiederholen, Sperrbildschirm zeigen (Anmeldedaten bleiben, bis „Abmelden“)
        if (/gesperrt/i.test((e && e.message) || '')) {
          lockedInfo = { reason: (e && e.details) || '' };
          emit();
          return;
        }
        if (isDefiniteAuthError(e)) {
          console.warn('[Account.autoInit] Echter Auth-Fehler, Creds gelöscht:', e.message);
          logout();
          return;
        }
        // Transient → nächster Versuch (oder am Ende: Login aus Cache behalten)
        console.warn(`[Account.autoInit] Versuch ${i + 1} fehlgeschlagen (transient):`, e.message);
      }
    }
    console.warn('[Account.autoInit] Re-Login nach Retries nicht möglich – Login aus Cache bleibt erhalten.');
  }

  if (typeof window !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
    else setTimeout(autoInit, 0);
    // Wenn der Tab wieder in den Vordergrund kommt und wir (laut Cache)
    // eingeloggt sein sollten, der Server-Snapshot aber fehlt → still neu
    // verbinden. Fängt den Fall ab, dass der erste autoInit transient scheiterte.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && getUsername() && getCode()
          && (!snapshot || lockedInfo || snapshot.ban_name)) {
        autoInit();             // auch nach einem Bann neu prüfen (Bann kann inzwischen aufgehoben sein)
      }
    });
  }

  // ── Badges (Verifiziert-Stil, blauer Haken wie bei Instagram) ─────────
  // Eine Account-Zeile bekommt server-seitig optional `role` = 'dev' | 'support' (= „Verifiziert“); Beta-Tester
  // (Rolle 'verified') haben kein sichtbares Abzeichen.
  // badgeHtml(role) liefert ein kleines Verifiziert-Häkchen, das überall dort
  // neben den Namen gerendert werden kann, wo Account-Daten angezeigt werden
  // (Leaderboard, Account-Modal, Casino-Topbar, …). Inline-Styles, damit das
  // ohne extra CSS funktioniert – konsumierender Code muss nichts laden.
  function badgeRole() {
    const badges = getBadges();
    if (badges.includes('developer')) return 'developer';
    if (badges.includes('verified')) return 'verified';
    return (snapshot && snapshot.role) ? String(snapshot.role).toLowerCase() : null;
  }
  // Wird im eigenen Konto und in der Konto-Verwaltung genutzt → vollständige
  // Profil-Anzeige inkl. Verifiziert-Häkchen (anderswo blendet render() es aus).
  function badgeHtml(source) {
    const payload = Array.isArray(source) ? { badges: source }
      : typeof source === 'string' ? { role: source }
      : source || snapshot || {};
    if (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.badgesHtml) {
      return window.SpioniroPlayerIdentity.badgesHtml(payload, { profile: true });
    }
    const all = normalizeBadges(payload), staff = all.includes('developer') || all.includes('support');
    return all.filter(b => b !== 'support' && (b !== 'verified' || staff)).map(b => {
      const text = b === 'developer' ? 'ADMIN' : '✓';
      const color = b === 'developer' ? '#7c5cfc' : '#0095f6';
      return '<span class="sa-badge sa-badge-' + b + '" style="display:inline-flex;align-items:center;justify-content:center;height:1.45em;min-width:1.45em;padding:0 .34em;border-radius:999px;font-size:.64em;line-height:1;margin-left:.25em;font-weight:900;vertical-align:.05em;flex-shrink:0;background:' + color + ';color:#fff;">' + text + '</span>';
    }).join('');
  }
  function identityHtml(user, opts) {
    const payload = user || snapshot || {};
    if (window.SpioniroPlayerIdentity && window.SpioniroPlayerIdentity.render) {
      return window.SpioniroPlayerIdentity.render(payload, opts || {});
    }
    const name = payload.display_name || payload.name || payload.username || 'Anon';
    return String(name).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) + badgeHtml(payload);
  }

  return {
    isLoggedIn, getUserId, getUsername, getCode, getSnapshot, getDisplayName, getAvatar, getBadges, onChange, getBan,
    register, login, logout,
    save, saveImmediate, saveBeacon, saveHighscore, topHighscores,
    rememberRecord, registerUploader, getPendingRecord, flushPending,
    onlineHighscore, hasUnsyncedRecord,
    changeName, changeCode, deleteAccount,
    normalizeSecretCode, getSecretRewards, redeemSecretCode, getSecretAssetUrl, hasEntitlement, rewardImages, useRewardAvatar, adminActivity,
    canDrawAvatar, saveCustomAvatar, deleteCustomAvatar, fetchCustomAvatars,
    adminSetCode, adminSetRole, adminList, adminOverview, adminInspect, adminSetRealtimeOverloaded,
    adminGet, adminSetHighscore, adminSetBalance, adminSetCasino, adminSetLock,
    verifyOwnCode, getRealtimeOverloaded,
    isValidCode, normalizeCode,
    badgeRole, badgeHtml, identityHtml,
  };
})();
