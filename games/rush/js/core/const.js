/**
 * const.js – Spioniro Rush: Spielkonstanten, Tempo- und Punkteformel.
 *
 * WICHTIG: speedAt/minTime/multAt/distPoints/scoreOf sind 1:1 in supabase/schema/82_rush.sql
 * nachgebaut (private.rush_*). Wer hier etwas ändert, ändert es dort mit (Test: npm run test:rush).
 */
export const GEN_VERSION = 1;

/* Spuren */
export const LANES = 3;
export const LANE_W = 2.2;                 // Abstand der Spurmitten (m)
export const laneX = l => (l - 1) * LANE_W;

/* Spieler */
export const P_HALF_D = 0.3;               // halbe Tiefe des Spielers (Fahrtrichtung)
export const P_HALF_W = 0.34;              // halbe Breite
export const P_H = 1.72;                   // Höhe stehend
export const P_H_SLIDE = 0.72;             // Höhe beim Rutschen
export const OBS_HALF_W = 0.92;            // halbe Breite eines Hindernisses in seiner Spur
export const LC_TIME = 0.16;               // Dauer eines Spurwechsels (s)
export const GRAV = 33;                    // Schwerkraft (m/s²)
export const JUMP_H = 1.5;                 // Sprunghöhe normal (m)
export const SUPER_H = 4.3;                // Sprunghöhe mit Super-Sprung
export const SLIDE_T = 0.66;               // Rutschdauer (s)
export const JET_Y = 7.2;                  // Flughöhe mit Jetpack
export const STEP_UP = 0.6;                // so weit „schnappt“ der Spieler auf eine Oberfläche hoch

/* Power-ups (Dauer in s) */
export const POWER = {
  magnet: { id: 'magnet', name: 'Magnet', dur: 12, icon: 'magnet', color: 0xff4d5e },
  shield: { id: 'shield', name: 'Schutzschild', dur: 22, icon: 'shield', color: 0x3fa7ff },
  jetpack: { id: 'jetpack', name: 'Jetpack', dur: 7.5, icon: 'rocket', color: 0xff8f3d },
  boost: { id: 'boost', name: 'Punkte ×2', dur: 12, icon: 'star', color: 0xffd23f },
  superjump: { id: 'superjump', name: 'Super-Sprung', dur: 12, icon: 'bolt', color: 0x3ddc84 },
};
export const POWER_IDS = Object.keys(POWER);
export const POWER_MIN_GAP = 160;          // Mindestabstand zweier Power-ups (m) – Server deckelt damit die Anzahl

/* Modi: Starttempo, Höchsttempo, Strecke bis zum Höchsttempo, Hindernisdichte */
export const MODES = {
  easy: { id: 'easy', name: 'Entspannt', v0: 9, vmax: 20, dcap: 6000, dens: 0.72, desc: 'Gemütliches Tempo, mehr Luft zwischen den Hindernissen.' },
  normal: { id: 'normal', name: 'Normal', v0: 11, vmax: 26, dcap: 7000, dens: 1, desc: 'Das klassische Rush-Gefühl – wird mit jedem Meter schneller.' },
  hard: { id: 'hard', name: 'Turbo', v0: 15, vmax: 31, dcap: 5000, dens: 1.2, desc: 'Schnell ab dem Start, dichte Kombinationen. Für Profis.' },
  daily: { id: 'daily', name: 'Tagesstrecke', v0: 11, vmax: 26, dcap: 7000, dens: 1, desc: 'Für alle dieselbe Strecke – jeden Tag neu. Eigene Tages-Bestenliste.' },
};
export const MODE_IDS = Object.keys(MODES);

export function speedAt(mode, d) {
  const M = MODES[mode] || MODES.normal;
  return Math.min(M.vmax, M.v0 + (M.vmax - M.v0) * Math.max(0, d) / M.dcap);
}
/** Mindestzeit (s), um d Meter zu laufen – Gegenprobe des Servers. */
export function minTime(mode, d) {
  const M = MODES[mode] || MODES.normal;
  const a = (M.vmax - M.v0) / M.dcap;
  if (d <= M.dcap) return Math.log((M.v0 + a * d) / M.v0) / a;
  return Math.log(M.vmax / M.v0) / a + (d - M.dcap) / M.vmax;
}

/* Punkte: Tempo-Multiplikator steigt alle 500 m (max ×8). Punkte je Meter = Multiplikator. */
export const MULT_STEP = 500;
export const MULT_MAX = 8;
export const COIN_PTS = 5;
export const multAt = d => Math.min(MULT_MAX, 1 + Math.floor(Math.max(0, d) / MULT_STEP));
/** Summe der Multiplikatoren über alle vollen Meter 0..d (ganzzahlig, wie im SQL). */
export function distPoints(dist) {
  let d = Math.max(0, Math.floor(dist)), pts = 0, m = 1;
  while (d > 0) {
    const take = m < MULT_MAX ? Math.min(d, MULT_STEP) : d;
    pts += take * m; d -= take; m = Math.min(MULT_MAX, m + 1);
  }
  return pts;
}
export const scoreOf = ({ dist, coins, boostPts }) => distPoints(dist) + Math.max(0, boostPts | 0) + Math.max(0, coins | 0) * COIN_PTS;

/* Welten */
export const WORLD_LEN = 950;              // Länge einer Themenwelt (m)
export const TRANS_HALF = 40;              // halbe Länge der Übergangszone (ohne Hindernisse)
export const WORLD_IDS = ['city', 'tropic', 'snow', 'neon', 'desert'];

/* Darstellung */
export const VIEW_AHEAD = 175;             // so weit voraus werden Objekte erzeugt (m)
export const VIEW_BEHIND = 14;

/** Datum (Europe/Berlin) als JJJJ-MM-TT – Schlüssel der Tagesstrecke. */
export function berlinDay(t = Date.now()) {
  try {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  } catch (_) { return new Date(t).toISOString().slice(0, 10); }
}
