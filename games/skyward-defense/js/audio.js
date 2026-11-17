/* ============================================================================
 * Skyward Defense – Soundeffekte (WebAudio-Synthese, keine Audiodateien)
 * ----------------------------------------------------------------------------
 * Es gibt bewusst KEINE Hintergrundmusik. Kurze Effekte für Schüsse, Treffer,
 * Platzieren, Upgrades, Zerstörung, Sieg und Niederlage – mit Ratenbegrenzung,
 * eigenem Ein/Aus-Schalter und Lautstärke. Respektiert zusätzlich Ton und
 * Lautstärke der Plattform (SpioniroUI.prefs).
 * ========================================================================== */
(function (root) {
  'use strict';
  let ac = null, master = null, sfxBus = null, noiseBuf = null;
  const settings = { sfx: 0.8, on: true };
  const last = new Map();

  function platformVol() {
    const p = root.SpioniroUI && root.SpioniroUI.prefs;
    if (p && p.sound === false) return 0;
    return p && p.volume != null ? Math.max(0, Math.min(1, Number(p.volume))) : 0.6;
  }
  function ensure() {
    if (ac) return ac;
    const C = root.AudioContext || root.webkitAudioContext;
    if (!C) return null;
    ac = new C();
    master = ac.createGain(); master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.connect(master);
    sfxBus = ac.createGain(); sfxBus.connect(comp);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    applyVolumes();
    return ac;
  }
  function applyVolumes() {
    if (!ac) return;
    master.gain.setTargetAtTime(platformVol(), ac.currentTime, 0.05);
    sfxBus.gain.setTargetAtTime(settings.on ? settings.sfx : 0, ac.currentTime, 0.05);
  }
  function unlock() { const a = ensure(); if (a && a.state === 'suspended') a.resume(); }

  function tone(t, f, dur, type, vol, f2) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(t, dur, vol, freq, q, type, f2) {
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.setValueAtTime(freq || 1000, t); f.Q.value = q || 1;
    if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  const SFX = {
    spear: t => { noise(t, 0.09, 0.08, 1800, 2, 'bandpass', 600); },
    arrow: t => { noise(t, 0.06, 0.07, 3200, 3); tone(t, 900, 0.04, 'triangle', 0.03, 500); },
    shuriken: t => { noise(t, 0.05, 0.06, 5200, 4); },
    bullet: t => { noise(t, 0.12, 0.2, 1400, 0.8, 'lowpass', 300); tone(t, 180, 0.1, 'square', 0.05, 60); },
    bomb: t => { tone(t, 140, 0.18, 'sine', 0.18, 60); noise(t, 0.1, 0.08, 500, 0.8, 'lowpass'); },
    rocket: t => { noise(t, 0.25, 0.08, 500, 1, 'bandpass', 2200); },
    pellet: t => { noise(t, 0.025, 0.05, 2600, 3); },
    laser: t => { tone(t, 1400, 0.06, 'sawtooth', 0.03, 600); },
    orb: t => { tone(t, 880, 0.12, 'sine', 0.05, 1320); },
    potion: t => { tone(t, 500, 0.08, 'sine', 0.05, 900); noise(t + 0.04, 0.06, 0.04, 2500, 3); },
    nail: t => { noise(t, 0.03, 0.06, 3000, 4); tone(t, 520, 0.03, 'square', 0.03, 300); },
    tesla: t => { noise(t, 0.12, 0.09, 3500, 3); tone(t, 220, 0.12, 'sawtooth', 0.03, 440); },
    pulse: t => { tone(t, 1320, 0.16, 'sine', 0.06); tone(t + 0.03, 1980, 0.14, 'sine', 0.04); },
    sentry: t => { noise(t, 0.03, 0.05, 2800, 3); },
    flame: t => { noise(t, 0.12, 0.05, 900, 0.7, 'lowpass'); },
    boom: t => { tone(t, 90, 0.32, 'sine', 0.26, 35); noise(t, 0.3, 0.18, 700, 0.7, 'lowpass', 200); },
    bigboom: t => { tone(t, 70, 0.6, 'sine', 0.4, 25); noise(t, 0.55, 0.3, 900, 0.6, 'lowpass', 120); },
    pop: t => { tone(t, 620 + Math.random() * 300, 0.05, 'triangle', 0.06, 200); },
    immune: t => { tone(t, 1900, 0.05, 'square', 0.025, 1700); },
    bosskill: t => { [262, 330, 392, 523, 659].forEach((f, i) => tone(t + i * 0.09, f, 0.4, 'triangle', 0.12)); tone(t, 60, 0.9, 'sine', 0.4, 30); },
    leak: t => { tone(t, 330, 0.18, 'square', 0.08, 260); tone(t + 0.16, 247, 0.26, 'square', 0.08, 200); },
    place: t => { noise(t, 0.08, 0.15, 400, 1, 'lowpass'); tone(t + 0.04, 660, 0.15, 'triangle', 0.08); tone(t + 0.1, 990, 0.18, 'triangle', 0.06); },
    upgrade: t => { [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.06, f, 0.22, 'triangle', 0.09)); },
    sell: t => { [1319, 1568, 1976].forEach((f, i) => tone(t + i * 0.05, f, 0.12, 'square', 0.04)); },
    coin: t => { tone(t, 1568, 0.07, 'square', 0.04); tone(t + 0.06, 2093, 0.1, 'square', 0.04); },
    ability: t => { noise(t, 0.6, 0.12, 300, 1, 'bandpass', 3000); [392, 523, 659, 784].forEach((f, i) => tone(t + i * 0.05, f, 0.5, 'sawtooth', 0.05)); },
    waveStart: t => { tone(t, 392, 0.25, 'sawtooth', 0.07); tone(t + 0.22, 523, 0.4, 'sawtooth', 0.08); },
    waveEnd: t => { [784, 988, 1175].forEach((f, i) => tone(t + i * 0.08, f, 0.3, 'sine', 0.07)); },
    boss: t => { tone(t, 55, 1.4, 'sawtooth', 0.12, 50); tone(t, 82, 1.4, 'sawtooth', 0.08, 78); for (let i = 0; i < 4; i++) tone(t + i * 0.3, 70, 0.25, 'sine', 0.3, 35); },
    intro: t => { tone(t, 988, 0.12, 'sine', 0.08); tone(t + 0.1, 1319, 0.2, 'sine', 0.08); },
    victory: t => { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.13, f, 0.4, 'triangle', 0.12)); },
    defeat: t => { [392, 349, 311, 262, 196].forEach((f, i) => tone(t + i * 0.2, f, 0.45, 'sine', 0.12)); },
    click: t => { tone(t, 880, 0.04, 'triangle', 0.05); },
    error: t => { tone(t, 220, 0.12, 'triangle', 0.08, 180); }
  };
  const LIMIT = { pop: 0.035, immune: 0.12, pellet: 0.045, laser: 0.06, spear: 0.05, arrow: 0.05, shuriken: 0.05, nail: 0.05, sentry: 0.06, boom: 0.07, tesla: 0.08, flame: 0.12, orb: 0.06, potion: 0.08, rocket: 0.1, bomb: 0.06, pulse: 0.1, coin: 0.06 };

  function play(name) {
    if (!ac || !settings.on || platformVol() <= 0 || settings.sfx <= 0) return;
    const f = SFX[name]; if (!f) return;
    const now = ac.currentTime, lim = LIMIT[name] || 0.03;
    if ((last.get(name) || 0) + lim > now) return;
    last.set(name, now);
    try { f(now + 0.002); } catch (_) {}
  }

  if (root.SpioniroUI && root.SpioniroUI.onChange) root.SpioniroUI.onChange(applyVolumes);

  root.SkyAudio = {
    unlock, play,
    get settings() { return Object.assign({}, settings); },
    set(k, v) { if (k === 'on') settings.on = !!v; else if (k === 'sfx') settings.sfx = Math.max(0, Math.min(1, v)); applyVolumes(); },
    ready: () => !!ac
  };
})(typeof window !== 'undefined' ? window : globalThis);
