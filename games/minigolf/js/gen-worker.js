/**
 * gen-worker.js – erzeugt und prüft Bahnen im Hintergrund (Löser-Simulationen blockieren so nie
 * das Bild). Antwort: { id, info, fp } oder { id, error }.
 */
import { generateHole } from './course/index.js';

self.onmessage = e => {
  const { id, req } = e.data || {};
  try {
    const r = generateHole(req);
    self.postMessage({ id, info: r.info, fp: r.fp });
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
