/**
 * bankpot.js – Casino "Bank-Pot"-Counter (global + lokal).
 *
 * Was er macht:
 *   • Hält einen GLOBALEN Counter über Supabase: Wie viel Geld haben Spieler
 *     weltweit insgesamt an die Bank verloren. +1.000 € pro Pleite-Reset
 *     (Bank.softReset oder Bank.resetRun).
 *   • Liest den Wert beim Start aus Supabase und alle 30 Sekunden neu
 *     (Polling – kein Realtime, spart Quota, 30s reicht für einen Counter).
 *   • addBankrupt() schickt ein atomares Increment via RPC und aktualisiert
 *     lokal sofort (optimistic update), damit die UI nicht 30s wartet.
 *   • Fallback ohne Supabase: lokaler Counter pro Browser (alte Logik).
 *
 * API:
 *   BankPot.get()           → cents (number)
 *   BankPot.subscribe(fn)   → fn(cents) bei jeder Änderung; liefert Unsubscribe
 *   BankPot.addBankrupt()   → +1.000 €, weltweit
 *   BankPot.reset()         → lokal auf 0 (greift NICHT global; nur Dev)
 */
window.CasinoBankPot = (function () {
  'use strict';

  const STORAGE_KEY = 'casinoBankPotV1';         // lokaler Fallback-Cache
  const STARTING_BALANCE_CENTS = 100_000;        // 1.000 € pro Pleite
  const POLL_INTERVAL_MS = 30_000;               // alle 30s neu lesen

  let value = 0;
  const listeners = new Set();
  let loaded = false;
  let supa = null;
  let pollTimer = 0;

  // ── Supabase-Client (lazy, gleicher wie der Rest des Casinos) ──────────
  function getSupabase() {
    if (supa !== null) return supa || null;
    try {
      if (!window.supabase || typeof window.supabase.createClient !== 'function') {
        supa = false; return null;
      }
      const url = (window.ENV && window.ENV.SUPABASE_URL) || window.SUPABASE_URL;
      const key = (window.ENV && window.ENV.SUPABASE_PUBLISHABLE_KEY) || window.SUPABASE_PUBLISHABLE_KEY;
      if (!url || !key) { supa = false; return null; }
      supa = window.supabase.createClient(url, key);
      return supa;
    } catch (_) { supa = false; return null; }
  }

  function readLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const n = raw ? parseInt(raw, 10) : 0;
      return Number.isFinite(n) && n >= 0 ? n : 0;
    } catch (_) { return 0; }
  }

  function persistLocal() {
    try { localStorage.setItem(STORAGE_KEY, String(value)); } catch (_) {}
  }

  function emit() {
    listeners.forEach(fn => { try { fn(value); } catch (_) {} });
  }

  function setValue(n) {
    n = Number(n);
    if (!Number.isFinite(n) || n < 0) return;
    if (n === value) return;
    value = n;
    persistLocal();
    emit();
  }

  // ── Global read (Supabase) ─────────────────────────────────────────────
  async function fetchGlobal() {
    const c = getSupabase();
    if (!c) { console.warn('[BankPot] no supabase client'); return null; }
    try {
      const { data, error } = await c
        .from('casino_bankpot')
        .select('cents')
        .eq('id', 1)
        .maybeSingle();
      if (error) { console.warn('[BankPot] fetch error', error.message, error); return null; }
      if (!data) { console.warn('[BankPot] no row returned (RLS?)'); return null; }
      // cents kommt als String (numeric); parsen, aber 53-bit-Risiko ignorieren
      const n = typeof data.cents === 'string' ? parseInt(data.cents, 10) : Number(data.cents);
      console.info('[BankPot] global =', n, 'cents');
      return Number.isFinite(n) ? n : null;
    } catch (e) { console.warn('[BankPot] fetch exception', e); return null; }
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      const n = await fetchGlobal();
      if (n !== null) setValue(n);
      schedulePoll();
    }, POLL_INTERVAL_MS);
  }

  async function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    // Sofort: lokaler Cache (kein Flash auf 0)
    value = readLocal();
    emit();
    // Dann: globaler Wert von Supabase
    const n = await fetchGlobal();
    if (n !== null) setValue(n);
    // Polling starten
    schedulePoll();
  }

  function get() { ensureLoaded(); return value; }

  function subscribe(fn) {
    ensureLoaded();
    listeners.add(fn);
    try { fn(value); } catch (_) {}
    return () => listeners.delete(fn);
  }

  // ── addBankrupt: globales Increment per RPC ────────────────────────────
  async function addBankrupt() {
    // Optimistic local update – UI reagiert sofort, kein Spinner
    setValue(value + STARTING_BALANCE_CENTS);
    const c = getSupabase();
    if (!c) return value;
    try {
      const { data, error } = await c.rpc('increment_bankpot', { delta_cents: STARTING_BALANCE_CENTS });
      if (error) { console.warn('[BankPot] RPC error', error.message); return value; }
      if (data !== null && data !== undefined) {
        const n = typeof data === 'string' ? parseInt(data, 10) : Number(data);
        if (Number.isFinite(n)) setValue(n);
      }
    } catch (e) { console.warn('[BankPot] RPC exception', e); }
    return value;
  }

  function reset() {
    if (value === 0) return;
    value = 0;
    persistLocal();
    emit();
  }

  return { get, subscribe, addBankrupt, reset };
})();
