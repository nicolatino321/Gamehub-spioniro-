/**
 * audio.js – synthetisierte Klänge (WebAudio, keine Dateien): Schlag, Banden je Material,
 * Rollgeräusch je Untergrund, Einlochen, Wasser, Teleporter, Countdown, Rundenende, Sieg.
 * Eine Hauptlautstärke; Klänge sind bewusst kurz und dezent.
 */
export function createAudio() {
  let ctx = null, master = null, roll = null, rollGain = null, rollFilter = null, vol = 0.7;
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = vol; master.connect(ctx.destination);
    // Rauschpuffer für Rollen/Wasser
    const len = ctx.sampleRate * 1.5, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    ctx._noise = buf;
    roll = ctx.createBufferSource(); roll.buffer = buf; roll.loop = true;
    rollFilter = ctx.createBiquadFilter(); rollFilter.type = 'lowpass'; rollFilter.frequency.value = 600;
    rollGain = ctx.createGain(); rollGain.gain.value = 0;
    roll.connect(rollFilter); rollFilter.connect(rollGain); rollGain.connect(master); roll.start();
    return ctx;
  }
  const unlock = () => { const c = ensure(); if (c && c.state === 'suspended') c.resume(); };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  function tone(freq, dur, type = 'sine', gain = 0.3, slide = 0, delay = 0) {
    if (!ctx || vol <= 0) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, freq, gain = 0.3, q = 1, type = 'bandpass', delay = 0) {
    if (!ctx || vol <= 0) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = ctx._noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }
  return {
    setVolume(v) { vol = v; if (master) master.gain.value = v; },
    putt(p) { noise(0.06, 2400, 0.25 + p * 0.3, 2); tone(520 + p * 200, 0.08, 'triangle', 0.18 + p * 0.15, 0.6); },
    hit(v, kind) {
      const g = Math.min(0.45, 0.06 + v * 0.05);
      if (kind === 'bumper') { tone(300, 0.18, 'square', 0.16, 2.2); tone(600, 0.12, 'sine', 0.12, 1.5, 0.02); return; }
      if (kind === 'spring') { tone(190, 0.26, 'triangle', 0.2, 3.2); tone(380, 0.16, 'sine', 0.1, 2.4, 0.03); return; }
      if (kind === 'rock') { noise(0.08, 900, g, 3); return; }
      if (kind === 'post' || kind === 'windmill' || kind === 'gate') { tone(880, 0.09, 'triangle', g * 0.7, 0.8); noise(0.04, 3000, g * 0.5, 4); return; }
      noise(0.07, 600 + v * 80, g, 2.5); tone(180 + v * 20, 0.06, 'sine', g * 0.6, 0.7);
    },
    land(v) { noise(0.08, 400, Math.min(0.35, 0.05 + v * 0.06), 1.5); },
    rolling(speed, surf, air) {
      if (!ctx || !rollGain) return;
      const target = air ? 0 : Math.min(0.12, speed * 0.018) * (surf === 1 ? 1.5 : surf === 2 ? 0.5 : 1);
      rollGain.gain.setTargetAtTime(target, ctx.currentTime, 0.05);
      rollFilter.frequency.setTargetAtTime(surf === 1 ? 380 : surf === 2 ? 2600 : surf === 3 ? 900 : 520 + speed * 50, ctx.currentTime, 0.05);
    },
    holed() { noise(0.12, 1800, 0.3, 6); [0, 1, 2].forEach(k => tone(330 * (k + 1) * 0.9, 0.09, 'triangle', 0.14, 1, 0.08 + k * 0.07)); tone(784, 0.3, 'sine', 0.22, 1, 0.3); tone(1047, 0.45, 'sine', 0.2, 1, 0.42); },
    water() { noise(0.5, 700, 0.4, 0.8, 'lowpass'); tone(200, 0.25, 'sine', 0.15, 0.4); },
    fall() { tone(500, 0.5, 'sine', 0.16, 0.25); },
    tele() { tone(300, 0.35, 'sine', 0.18, 4); tone(1200, 0.3, 'triangle', 0.08, 0.3, 0.05); },
    boost() { noise(0.3, 1200, 0.22, 1.2, 'bandpass'); tone(400, 0.25, 'sawtooth', 0.06, 2.5); },
    count(final) { tone(final ? 880 : 440, final ? 0.4 : 0.15, 'square', 0.12); },
    roundEnd() { [523, 659, 784].forEach((f, k) => tone(f, 0.22, 'triangle', 0.14, 1, k * 0.11)); },
    win() { [523, 659, 784, 1047, 784, 1047].forEach((f, k) => tone(f, 0.26, 'triangle', 0.16, 1, k * 0.13)); },
    click() { tone(1200, 0.03, 'square', 0.05); },
    penalty() { tone(220, 0.25, 'sawtooth', 0.1, 0.6); },
  };
}
