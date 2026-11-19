/**
 * input.js – Tastatur (frei belegbar), Touch (analoger Lenk-Stick + Tasten) und Gamepad.
 * Liefert pro Frame ein Eingabe-Objekt; Einmal-Aktionen (Item, Reset, Pause)
 * sind flankengesteuert.
 */
export const ACTIONS = {
  left: 'Lenken links', right: 'Lenken rechts', gas: 'Gas', brake: 'Bremse / Rutschen / Rückwärts',
  respawn: 'Zum letzten Checkpoint', restart: 'Lauf neu starten', back: 'Zurückblicken', pause: 'Pause',
};
export const DEFAULT_KEYS = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], gas: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS', 'Space'],
  respawn: ['Enter', 'KeyR'], restart: ['Backspace', 'Delete'], back: ['KeyC'], pause: ['Escape', 'KeyP'],
};
const LS_KEYS = 'trnextKeys';

export function keyLabel(code) {
  if (!code) return '–';
  const map = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Leertaste', ShiftLeft: 'Shift', ShiftRight: 'Shift rechts', Escape: 'Esc', Enter: 'Enter', ControlLeft: 'Strg', ControlRight: 'Strg rechts', AltLeft: 'Alt', Tab: 'Tab' };
  if (map[code]) return map[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

export function createInput() {
  let keys = loadKeys();
  const down = new Set();
  // seit der letzten Abfrage gedrückte Tasten: kurze Tipper gehen sonst bei langsamen Bildern verloren
  const tapped = new Set();
  const touch = { left: false, right: false, gas: false, brake: false, respawn: false, restart: false };
  let stickX = 0;   // analoger Lenkwert des Touch-Sticks (−1 … 1)
  let autoGas = false, touchDevice = false;
  let enabled = true;
  const prev = { respawn: false, restart: false, pause: false };
  const out = { throttle: 0, steer: 0, respawn: false, restart: false, pause: false, lookBack: false, gasHeld: false, device: 'keyboard', analog: false };

  function loadKeys() {
    try { const s = JSON.parse(localStorage.getItem(LS_KEYS) || 'null'); if (s) return { ...DEFAULT_KEYS, ...s }; } catch (_) {}
    return JSON.parse(JSON.stringify(DEFAULT_KEYS));
  }
  function saveKeys() { try { localStorage.setItem(LS_KEYS, JSON.stringify(keys)); } catch (_) {} }

  const isBound = code => Object.values(keys).some(list => list.includes(code));
  function onDown(e) {
    if (!enabled) return;
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (isBound(e.code)) { down.add(e.code); if (!e.repeat) tapped.add(e.code); if (!e.metaKey && !e.ctrlKey) e.preventDefault(); out.device = 'keyboard'; }
  }
  function onUp(e) { down.delete(e.code); }
  window.addEventListener('keydown', onDown);
  window.addEventListener('keyup', onUp);
  window.addEventListener('blur', () => { down.clear(); for (const k in touch) touch[k] = false; stickX = 0; });

  const held = action => (keys[action] || []).some(c => down.has(c));
  const tap = action => (keys[action] || []).some(c => tapped.has(c));

  function bindTouch(el, action) {
    if (!el) return;
    const set = v => { touch[action] = v; el.classList.toggle('is-on', v); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); set(true); out.device = 'touch'; });
    el.addEventListener('pointerup', e => { e.preventDefault(); set(false); });
    el.addEventListener('pointercancel', () => set(false));
    el.addEventListener('lostpointercapture', () => set(false));
    el.addEventListener('contextmenu', e => e.preventDefault());
  }

  /**
   * Dynamischer Lenk-Stick: Wo der Daumen in der Zone aufsetzt, erscheint der Stick;
   * seitliches Ziehen lenkt stufenlos (kleine Totzone, leicht progressive Kennlinie
   * für feine Korrekturen). Nach dem Loslassen kehrt der Stick in die Grundstellung zurück.
   */
  function bindStick(zone, stick, knob) {
    if (!zone || !stick || !knob) return;
    const R = 54;
    let id = null, ox = 0;
    const home = () => { stick.style.left = ''; stick.style.top = ''; knob.style.transform = ''; };
    const release = () => { id = null; stickX = 0; zone.classList.remove('is-on'); home(); };
    zone.addEventListener('pointerdown', e => {
      if (id != null) return;
      e.preventDefault();
      id = e.pointerId; zone.setPointerCapture?.(id);
      const r = zone.getBoundingClientRect();
      ox = e.clientX;
      stick.style.left = (e.clientX - r.left) + 'px'; stick.style.top = (e.clientY - r.top) + 'px';
      zone.classList.add('is-on'); out.device = 'touch';
    });
    zone.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      e.preventDefault();
      let dx = e.clientX - ox;
      // Daumen weit über den Rand gezogen: Mitte wandert mit (kein „Anschlag“-Gefühl)
      if (Math.abs(dx) > R * 1.4) { ox += dx - Math.sign(dx) * R * 1.4; dx = e.clientX - ox; }
      const k = Math.max(-1, Math.min(1, dx / R));
      knob.style.transform = `translateX(${k * R}px)`;
      const a = Math.abs(k);
      stickX = a < 0.08 ? 0 : Math.sign(k) * Math.pow((a - 0.08) / 0.92, 1.25);
    });
    zone.addEventListener('pointerup', e => { if (e.pointerId === id) release(); });
    zone.addEventListener('pointercancel', e => { if (e.pointerId === id) release(); });
    zone.addEventListener('lostpointercapture', e => { if (e.pointerId === id) release(); });
    zone.addEventListener('contextmenu', e => e.preventDefault());
  }

  function pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const b = i => (p.buttons[i] ? p.buttons[i].value || (p.buttons[i].pressed ? 1 : 0) : 0);
      let ax = p.axes[0] || 0;
      if (Math.abs(ax) < 0.16) ax = 0; else ax = Math.sign(ax) * (Math.abs(ax) - 0.16) / 0.84;
      const dpad = (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
      const gas = Math.max(b(7), b(0) * 0);
      const res = {
        steer: ax || dpad, gas: Math.max(gas, b(12) ? 1 : 0), brake: Math.max(b(6), b(1)),
        respawn: b(2) > 0.5 || b(4) > 0.5, restart: b(8) > 0.5, back: b(3) > 0.5, pause: b(9) > 0.5,
      };
      if (res.steer || res.gas || res.brake || res.respawn) out.device = 'gamepad';
      return res;
    }
    return null;
  }

  return {
    keys: () => keys,
    setKey(action, code, slot = 0) {
      for (const a in keys) keys[a] = keys[a].filter(c => c !== code);
      const list = keys[action] || (keys[action] = []);
      list[slot] = code;
      keys[action] = list.filter(Boolean);
      saveKeys();
    },
    resetKeys() { keys = JSON.parse(JSON.stringify(DEFAULT_KEYS)); saveKeys(); },
    bindTouch, bindStick,
    setAutoGas(v) { autoGas = !!v; },
    setTouchDevice(v) { touchDevice = !!v; if (v) out.device = 'touch'; },
    setEnabled(v) { enabled = !!v; if (!v) down.clear(); },
    clear() { down.clear(); tapped.clear(); for (const k in touch) touch[k] = false; stickX = 0; },
    /** Pro Frame aufrufen. */
    read() {
      const g = pad();
      out.analog = !!(stickX || (g && g.steer && Math.abs(g.steer) < 0.999));
      let steer = (held('right') || touch.right ? 1 : 0) - (held('left') || touch.left ? 1 : 0);
      if (stickX) steer = stickX;
      if (g && g.steer) steer = Math.max(-1, Math.min(1, g.steer));
      const gas = held('gas') || touch.gas || (g && g.gas > 0.4) || (autoGas && (out.device === 'touch' || (touchDevice && out.device !== 'keyboard' && out.device !== 'gamepad')) && !touch.brake);
      const brake = held('brake') || touch.brake || (g && g.brake > 0.4);
      out.throttle = gas && !brake ? 1 : brake && !gas ? -1 : brake && gas ? -1 : 0;
      out.gasHeld = !!gas;
      out.steer = steer;
      const respawn = held('respawn') || touch.respawn || !!(g && g.respawn);
      const restart = held('restart') || touch.restart || !!(g && g.restart);
      const pause = held('pause') || !!(g && g.pause);
      out.respawn = (respawn && !prev.respawn) || tap('respawn');
      out.restart = (restart && !prev.restart) || tap('restart');
      out.pause = (pause && !prev.pause) || tap('pause');
      tapped.clear();
      out.lookBack = held('back') || !!(g && g.back);
      prev.respawn = respawn; prev.restart = restart; prev.pause = pause;
      return out;
    },
  };
}
