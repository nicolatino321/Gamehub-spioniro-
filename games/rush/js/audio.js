/**
 * audio.js – Klänge und Musik von Spioniro Rush, komplett synthetisiert (WebAudio, keine Dateien).
 *
 * Effekte: Schritte (im Takt der Laufanimation), Sprung, Rutschen, Münzen (Tonhöhe steigt in Serien),
 * Power-ups, Stolpern, Aufprall, Rekord, Menüklicks. Umgebung je Welt (gefiltertes Rauschen: Stadtbrummen,
 * Wellen, Wind, Neonsummen, Wüstenwind). Musik: kleiner Schrittsequenzer (Bass, Akkorde, Hi-Hats) mit
 * eigener Tonart je Welt. Getrennte Lautstärken für Musik und Effekte. Start erst nach Nutzerinteraktion.
 */
export function createAudio() {
  let ctx = null, sfxBus = null, musBus = null, ambBus = null, master = null;
  let sfxVol = 0.8, musVol = 0.5;
  let amb = null, ambFilter = null, ambGain = null, ambLfo = null;
  const AC = window.AudioContext || window.webkitAudioContext;
  function ensure() {
    if (ctx || !AC) return ctx;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 1;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxVol; sfxBus.connect(master);
    musBus = ctx.createGain(); musBus.gain.value = musVol * 0.5; musBus.connect(master);
    ambBus = ctx.createGain(); ambBus.gain.value = sfxVol * 0.5; ambBus.connect(master);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    ctx._noise = buf;
    // Umgebungsgeräusch
    amb = ctx.createBufferSource(); amb.buffer = buf; amb.loop = true;
    ambFilter = ctx.createBiquadFilter(); ambFilter.type = 'lowpass'; ambFilter.frequency.value = 400;
    ambGain = ctx.createGain(); ambGain.gain.value = 0;
    ambLfo = ctx.createOscillator(); ambLfo.frequency.value = 0.15; const lg = ctx.createGain(); lg.gain.value = 0; ambLfo.connect(lg); lg.connect(ambGain.gain); ambLfo._g = lg;
    amb.connect(ambFilter); ambFilter.connect(ambGain); ambGain.connect(ambBus); amb.start(); ambLfo.start();
    return ctx;
  }
  const unlock = () => { const c = ensure(); if (c && c.state === 'suspended') c.resume(); };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchend', unlock, { passive: true });

  function tone(freq, dur, type = 'sine', gain = 0.25, slide = 0, delay = 0, bus = sfxBus) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.03);
  }
  function noise(dur, freq, gain = 0.25, q = 1, type = 'bandpass', delay = 0, bus = sfxBus, sweep = 0) {
    if (!ctx || !bus) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = ctx._noise; s.playbackRate.value = 1;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  /* Münz-Serie: Tonhöhe steigt, bis eine Pause entsteht */
  let coinStep = 0, coinT = 0;
  const COIN = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16];

  /* ── Musik ─────────────────────────────────────────────────────────────────────── */
  const KEYS = { city: { root: 48, scale: [0, 2, 4, 7, 9], prog: [0, 5, 3, 4], wave: 'triangle' }, tropic: { root: 50, scale: [0, 2, 4, 7, 9], prog: [0, 3, 4, 3], wave: 'sine' }, snow: { root: 45, scale: [0, 3, 5, 7, 10], prog: [0, 5, 3, 6], wave: 'triangle' }, neon: { root: 46, scale: [0, 3, 5, 7, 10], prog: [0, 6, 5, 3], wave: 'sawtooth' }, desert: { root: 47, scale: [0, 1, 4, 5, 7, 8, 10], prog: [0, 1, 0, 6], wave: 'triangle' } };
  const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
  let mus = { on: false, world: 'city', step: 0, next: 0, timer: 0, bpm: 116, intensity: 0 };
  function chordTones(K, deg) { const s = K.scale; return [0, 2, 4].map(k => K.root + 12 + s[(deg + k) % s.length] + 12 * Math.floor((deg + k) / s.length)); }
  function schedule() {
    if (!ctx || !mus.on) return;
    const spb = 60 / mus.bpm / 2;          // Achtel
    while (mus.next < ctx.currentTime + 0.25) {
      const K = KEYS[mus.world] || KEYS.city;
      const st = mus.step, bar = Math.floor(st / 8) % 4, beat = st % 8;
      const deg = K.prog[bar];
      const t0 = mus.next - ctx.currentTime;
      // Bass auf 1 und 3 (+ Synkope)
      if (beat === 0 || beat === 4 || (beat === 7 && bar % 2)) tone(mtof(K.root - 12 + K.scale[deg % K.scale.length]), spb * 1.6, 'triangle', 0.22, 0, t0, musBus);
      // Akkord als kurze Stabs
      if (beat === 2 || beat === 6) for (const n of chordTones(K, deg)) tone(mtof(n), spb * 0.9, K.wave, 0.045, 0, t0, musBus);
      // Melodie-Tupfer ab mittlerer Intensität
      if (mus.intensity > 0.3 && (beat === 1 || beat === 5) && (st * 7) % 3 !== 0) { const s = K.scale; tone(mtof(K.root + 24 + s[(st * 3 + bar) % s.length]), spb * 0.8, 'sine', 0.05, 0, t0, musBus); }
      // Hi-Hat + Kick
      noise(0.04, 8000, beat % 2 ? 0.05 : 0.08, 1, 'highpass', t0, musBus);
      if (beat === 0 || beat === 4) { tone(110, 0.12, 'sine', 0.3, 0.4, t0, musBus); }
      if (beat === 4 && mus.intensity > 0.5) noise(0.12, 1800, 0.1, 0.8, 'bandpass', t0, musBus);
      mus.step++; mus.next += spb;
    }
  }
  setInterval(schedule, 90);

  const A = {
    unlock,
    get ctx() { return ctx; },
    setSfx(v) { sfxVol = v; if (sfxBus) { sfxBus.gain.value = v; ambBus.gain.value = v * 0.5; } },
    setMusic(v) { musVol = v; if (musBus) musBus.gain.value = v * 0.5; },
    music(on, world) {
      if (world) mus.world = world;
      if (on && !mus.on && ctx) { mus.on = true; mus.next = ctx.currentTime + 0.1; mus.step = 0; }
      if (!on) mus.on = false;
    },
    setWorld(w) { mus.world = w; A.ambience(w); },
    setIntensity(x, bpm) { mus.intensity = x; if (bpm) mus.bpm = bpm; },
    ambience(w, level = 1) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const cfg = { city: [380, 0.05, 0.02, 0.1], tropic: [700, 0.07, 0.05, 0.18], snow: [1400, 0.04, 0.03, 0.12], neon: [220, 0.06, 0.01, 0.5], desert: [900, 0.05, 0.04, 0.09] }[w] || [400, 0.05, 0.02, 0.1];
      ambFilter.frequency.setTargetAtTime(cfg[0], t, 0.6);
      ambGain.gain.setTargetAtTime(cfg[1] * level, t, 0.8);
      ambLfo._g.gain.setTargetAtTime(cfg[2] * level, t, 0.8);
      ambLfo.frequency.setTargetAtTime(cfg[3], t, 0.8);
    },
    step(surface) {
      const f = surface === 'boards' ? 260 : surface === 'snow' ? 2400 : surface === 'glass' ? 1600 : surface === 'roof' ? 340 : 900;
      noise(0.05, f, surface === 'snow' ? 0.05 : 0.07, surface === 'glass' ? 6 : 2);
      if (surface === 'roof' || surface === 'boards') tone(surface === 'roof' ? 150 : 120, 0.06, 'sine', 0.06);
    },
    jump(sup) { noise(0.18, 600, 0.08, 1.4, 'bandpass', 0, sfxBus, 4); tone(sup ? 320 : 380, sup ? 0.35 : 0.16, 'triangle', 0.1, sup ? 3 : 1.8); if (sup) tone(640, 0.3, 'sine', 0.06, 2, 0.05); },
    land(hard) { noise(hard ? 0.14 : 0.08, 300, hard ? 0.22 : 0.12, 1); tone(90, 0.1, 'sine', hard ? 0.2 : 0.1, 0.6); },
    slide() { noise(0.42, 1400, 0.1, 0.8, 'bandpass', 0, sfxBus, 0.35); },
    lane() { noise(0.09, 2200, 0.05, 1.5, 'bandpass', 0, sfxBus, 0.5); },
    coin() {
      if (!ctx) return;
      const now = ctx.currentTime;
      coinStep = now - coinT < 0.45 ? Math.min(COIN.length - 1, coinStep + 1) : 0; coinT = now;
      const f = 1046 * Math.pow(2, COIN[coinStep] / 12);
      tone(f, 0.09, 'square', 0.035); tone(f * 1.5, 0.12, 'sine', 0.05, 0, 0.04);
    },
    power(type) { [0, 4, 7, 12, 16].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.14, type === 'jetpack' ? 'sawtooth' : 'triangle', 0.08, 0, i * 0.05)); if (type === 'jetpack') noise(0.6, 500, 0.12, 0.7, 'lowpass', 0.1, sfxBus, 3); },
    jetLoop(on) { if (on && ctx) noise(0.14, 380, 0.05, 0.8, 'lowpass'); },
    shieldBreak() { noise(0.35, 3000, 0.18, 0.6, 'highpass'); [0, 3, 7].forEach((s, i) => tone(880 * Math.pow(2, -s / 12), 0.18, 'triangle', 0.08, 0.6, i * 0.04)); },
    stumble() { tone(220, 0.12, 'square', 0.08, 0.6); noise(0.12, 500, 0.12, 1); },
    crash() { noise(0.6, 180, 0.4, 0.6, 'lowpass'); tone(140, 0.5, 'sawtooth', 0.12, 0.3); tone(70, 0.6, 'sine', 0.25, 0.5); },
    caught() { [0, -3, -7].forEach((s, i) => tone(660 * Math.pow(2, s / 12), 0.2, 'square', 0.06, 0, i * 0.16)); },
    close() { noise(0.25, 900, 0.07, 0.7, 'bandpass', 0, sfxBus, 0.3); },
    box() { [0, 7, 12, 19, 24].forEach((s, i) => tone(392 * Math.pow(2, s / 12), 0.2, 'triangle', 0.08, 0, i * 0.06)); },
    record() { [0, 4, 7, 12, 7, 12, 16].forEach((s, i) => tone(523 * Math.pow(2, s / 12), 0.22, 'triangle', 0.1, 0, i * 0.1)); },
    mult() { tone(880, 0.1, 'triangle', 0.07); tone(1318, 0.16, 'triangle', 0.07, 0, 0.07); },
    world() { noise(1.2, 500, 0.08, 0.5, 'bandpass', 0, sfxBus, 6); tone(330, 0.8, 'sine', 0.05, 2); },
    click() { tone(700, 0.05, 'triangle', 0.06); },
    back() { tone(500, 0.06, 'triangle', 0.05, 0.7); },
    count(n) { tone(n ? 660 : 990, n ? 0.12 : 0.3, 'triangle', 0.1); },
    mission() { [0, 7, 12].forEach((s, i) => tone(784 * Math.pow(2, s / 12), 0.16, 'sine', 0.08, 0, i * 0.08)); },
    duck(on) { if (musBus && ctx) musBus.gain.setTargetAtTime(on ? musVol * 0.15 : musVol * 0.5, ctx.currentTime, 0.2); },
    suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); },
    resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); },
  };
  return A;
}
