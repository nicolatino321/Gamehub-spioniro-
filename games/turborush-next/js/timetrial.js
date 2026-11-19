/**
 * timetrial.js – Time-Trial-Zeiträume (3 Stunden, täglich, 7 Tage) nach
 * Europe/Berlin, wie im bisherigen Turbo Rush.
 *
 * Alle Spieler fahren im selben Zeitraum dieselbe Strecke: Der Seed wird aus
 * Zeitraum und Schlüssel abgeleitet. Die Online-Bestenliste der neuen Version
 * startet erst mit dem Umstieg (bis dahin persönliche Bestzeit + eigener Geist).
 */
import { fnv1a } from './core/util.js';

export const PERIODS = {
  three_hour: { id: 'three_hour', name: '3 Stunden', difficulty: 2, length: 1, layout: 'auto' },
  daily: { id: 'daily', name: 'Täglich', difficulty: 2, length: 1, layout: 'auto' },
  weekly: { id: 'weekly', name: '7 Tage', difficulty: 3, length: 2, layout: 'auto' },
};

const fmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
function berlin(date) {
  const r = {};
  for (const p of fmt.formatToParts(date)) if (p.type !== 'literal') r[p.type] = Number(p.value);
  return r;
}
const pad = n => String(n).padStart(2, '0');

/** ISO-Kalenderwoche eines (Berliner) Datums. */
function isoWeek(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(dt.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((dt - firstThu) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
  return { year: dt.getUTCFullYear(), week };
}

/** Aktueller Schlüssel, Seed und Restzeit (s) eines Zeitraums. */
export function currentPeriod(id, now = new Date()) {
  const P = PERIODS[id];
  const b = berlin(now);
  let key, left;
  const secOfDay = b.hour * 3600 + b.minute * 60 + b.second;
  if (id === 'three_hour') {
    const slot = Math.floor(b.hour / 3) * 3;
    key = `${b.year}-${pad(b.month)}-${pad(b.day)}T${pad(slot)}`;
    left = (slot + 3) * 3600 - secOfDay;
  } else if (id === 'daily') {
    key = `${b.year}-${pad(b.month)}-${pad(b.day)}`;
    left = 86400 - secOfDay;
  } else {
    const w = isoWeek(b.year, b.month, b.day);
    key = `${w.year}-W${pad(w.week)}`;
    const dow = (new Date(Date.UTC(b.year, b.month - 1, b.day)).getUTCDay() + 6) % 7; // Mo = 0
    left = (7 - dow) * 86400 - secOfDay;
  }
  const seed = (fnv1a(`trn-tt:${id}:${key}`) >>> 0) || 1;
  return { ...P, key, seed, left: Math.max(0, left) };
}

export function formatLeft(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)} T ${h % 24} Std`;
  return h ? `${h} Std ${m} Min` : `${m} Min`;
}
