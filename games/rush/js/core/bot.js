/**
 * bot.js – Autopilot für Tests und Vorführung (?bot=1): plant alle DEC Sekunden mit dem Löser aus
 * validate.js einen Weg ~1,8 s voraus und führt dessen erste Aktion aus.
 * Läuft im Takt der Physikschritte (run.R.auto), damit Plan und Ausführung unabhängig von der Bildrate
 * übereinstimmen. Rückgabe: Funktion für run.R.auto (je Physikschritt aufgerufen → Aktion oder null).
 */
import { clonePlayer } from './sim.js';
import { findPath, DEC, lookAhead } from './validate.js';

const TICKS = Math.round(DEC * 60);

export function createBot(run, look = null) {
  let n = 0;
  const decide = function () {
    if (n++ % TICKS !== 0) return null;
    const P = run.P;
    if (P.dead || P.jet > 0) return null;
    const S = clonePlayer(P); S.buf = null;
    const res = findPath(run.gen.track, S, P.d + (look || lookAhead(run.mode, P.d) + 4), { budget: 2500 });
    return res.ok && res.path[1] ? res.path[1].a || null : null;
  };
  run.R.auto = decide;
  return decide;
}
