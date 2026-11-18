/**
 * audio.js – synthetische Klänge über WebAudio (keine Audiodateien).
 * Motor (zwei Oszillatoren + Tiefpass, Tonhöhe nach Tempo), Drift-Quietschen
 * (gefiltertes Rauschen), kurze Effekte für Items, Treffer, Countdown.
 */
export function createAudio() {
  let ctx = null, master = null, engine = null, screech = null, wind = null;
  let volume = 0.7, muted = false;
  try { const v = localStorage.getItem('trevoVolume'); if (v != null) volume = Math.max(0, Math.min(1, Number(v))); } catch (_) {}

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : volume * 0.6;
    master.connect(ctx.destination);
    // Rauschpuffer
    const buf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ctx._noise = buf;
    // Motor
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 3;
    const g = ctx.createGain(); g.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    o1.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(master);
    o1.start(); o2.start();
    engine = { o1, o2, f, g };
    // Quietschen
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 6;
    const sg = ctx.createGain(); sg.gain.value = 0;
    n.connect(bp); bp.connect(sg); sg.connect(master); n.start();
    screech = { bp, g: sg };
    // Fahrtwind
    const w = ctx.createBufferSource(); w.buffer = buf; w.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    const wg = ctx.createGain(); wg.gain.value = 0;
    w.connect(lp); lp.connect(wg); wg.connect(master); w.start();
    wind = { lp, g: wg };
    return true;
  }

  function tone(freq, dur = 0.15, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function noise(dur = 0.25, freq = 800, vol = 0.3, type = 'lowpass', delay = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = ctx._noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t0); s.stop(t0 + dur + 0.05);
  }

  return {
    unlock: ensure,
    setVolume(v) { volume = v; try { localStorage.setItem('trevoVolume', String(v)); } catch (_) {} if (master) master.gain.value = muted ? 0 : v * 0.6; },
    getVolume: () => volume,
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : volume * 0.6; },
    /** Pro Frame mit dem eigenen Auto. */
    update(v, active) {
      if (!ctx || !engine) return;
      const t = ctx.currentTime;
      if (!active || !v) {
        engine.g.gain.setTargetAtTime(0, t, 0.1); screech.g.gain.setTargetAtTime(0, t, 0.05); wind.g.gain.setTargetAtTime(0, t, 0.2);
        return;
      }
      const sp = Math.hypot(v.vx, v.vz);
      const r = Math.min(1.4, sp / (v.spec.vmax || 34));
      // Gangstufen-Gefühl
      const gear = Math.min(4, Math.floor(r * 4));
      const inGear = r * 4 - gear;
      const base = 55 + gear * 14 + inGear * 70 + (v.boostT > 0 ? 25 : 0);
      engine.o1.frequency.setTargetAtTime(base, t, 0.05);
      engine.o2.frequency.setTargetAtTime(base * 0.5, t, 0.05);
      engine.f.frequency.setTargetAtTime(380 + r * 1300 + (v.boostT > 0 ? 500 : 0), t, 0.08);
      engine.g.gain.setTargetAtTime(0.055 + r * 0.05, t, 0.08);
      const skid = (v.drift && v.drift.on && v.grounded) ? 0.06 + v.drift.level * 0.015 : (v.grounded && Math.abs(v.latAcc || 0) > 60 ? 0.03 : 0);
      screech.g.gain.setTargetAtTime(skid, t, 0.04);
      screech.bp.frequency.setTargetAtTime(1900 + (v.drift?.level || 0) * 400, t, 0.1);
      wind.g.gain.setTargetAtTime(Math.min(0.12, r * r * 0.08) + (v.grounded ? 0 : 0.04), t, 0.2);
      wind.lp.frequency.setTargetAtTime(300 + r * 900, t, 0.2);
    },
    sfx(name, arg) {
      if (!ctx || muted) return;
      switch (name) {
        case 'count': tone(arg ? 880 : 440, arg ? 0.5 : 0.22, 'square', 0.18); break;
        case 'box': tone(660, 0.08, 'triangle', 0.22); tone(990, 0.12, 'triangle', 0.2, 0, 0.07); break;
        case 'roll': tone(500 + Math.random() * 400, 0.04, 'square', 0.05); break;
        case 'item': tone(1200, 0.12, 'triangle', 0.18); break;
        case 'boost': noise(0.45, 1200, 0.25, 'bandpass'); tone(220, 0.35, 'sawtooth', 0.08, 300); break;
        case 'drift': tone(300 + arg * 220, 0.12, 'triangle', 0.14); break;
        case 'hit': noise(0.35, 400, 0.45); tone(260, 0.4, 'square', 0.14, -200); break;
        case 'shield': tone(880, 0.25, 'sine', 0.2, 600); break;
        case 'wall': noise(0.12, 300, 0.25 * Math.min(1, (arg || 6) / 12)); break;
        case 'land': noise(0.16, 220, 0.3 * Math.min(1, (arg || 5) / 10)); break;
        case 'launch': noise(0.3, 900, 0.08, 'bandpass'); break;
        case 'lap': tone(784, 0.14, 'triangle', 0.2); tone(1046, 0.25, 'triangle', 0.2, 0, 0.12); break;
        case 'final': [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'triangle', 0.2, 0, i * 0.1)); break;
        case 'finish': [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.3, 'triangle', 0.22, 0, i * 0.12)); break;
        case 'puck': tone(180, 0.15, 'square', 0.15, 120); break;
        case 'oil': noise(0.3, 600, 0.2); break;
        case 'beam': tone(1400, 1.2, 'sine', 0.12, -1100); break;
        case 'spring': tone(200, 0.35, 'triangle', 0.25, 700); break;
        case 'bump': noise(0.1, 500, 0.2); break;
        case 'trick': tone(1000, 0.08, 'triangle', 0.15); tone(1500, 0.1, 'triangle', 0.15, 0, 0.06); break;
        case 'rocket': tone(330, 0.5, 'sawtooth', 0.12, 600); break;
        case 'stall': tone(120, 0.5, 'square', 0.12, -60); break;
        case 'respawn': tone(500, 0.3, 'sine', 0.12, 300); break;
      }
    },
    stopAll() { if (engine && ctx) { const t = ctx.currentTime; engine.g.gain.setTargetAtTime(0, t, 0.05); screech.g.gain.setTargetAtTime(0, t, 0.05); wind.g.gain.setTargetAtTime(0, t, 0.05); } },
  };
}
