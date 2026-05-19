/**
 * anim.js – RAF-basierter Animations-Helper für Casino-Spiele.
 *
 * Bietet:
 *   • Easings (cubicOut, cubicInOut, backOut, expoOut, …)
 *   • tween()        – Wert-Tween auf einem Objekt-Feld
 *   • tweenTo()      – Mehrere Felder gleichzeitig
 *   • timeline()     – Sequenz aus Tweens / Delays / Callbacks
 *   • delay(ms)      – Promise-Wrapper für setTimeout
 *   • requestFrame() – Promise-Wrapper für rAF
 *
 * Alle Tweens nutzen requestAnimationFrame und liefern ein Promise, das
 * resolved wird, wenn die Animation fertig ist. Bei page hidden → tab wechsel
 * werden Tweens nicht "aufgestaut" (delta wird gecappt).
 */

window.CasinoAnim = (function () {
  'use strict';

  // ── Easings ───────────────────────────────────────────────────────────────
  const EASE = {
    linear:    t => t,
    sineIn:    t => 1 - Math.cos((t * Math.PI) / 2),
    sineOut:   t => Math.sin((t * Math.PI) / 2),
    sineInOut: t => 0.5 - 0.5 * Math.cos(Math.PI * t),
    quadIn:    t => t * t,
    quadOut:   t => 1 - (1 - t) * (1 - t),
    quadInOut: t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
    cubicIn:   t => t * t * t,
    cubicOut:  t => 1 - Math.pow(1 - t, 3),
    cubicInOut:t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    quartOut:  t => 1 - Math.pow(1 - t, 4),
    expoOut:   t => t >= 1 ? 1 : 1 - Math.pow(2, -10 * t),
    backOut:   t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    elasticOut:t => { if (t === 0 || t === 1) return t; const c4 = (2 * Math.PI) / 3; return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1; },
  };

  function ease(name, t) {
    const fn = EASE[name] || EASE.cubicOut;
    return fn(Math.max(0, Math.min(1, t)));
  }

  // ── Core RAF loop ─────────────────────────────────────────────────────────
  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, Math.max(0, ms | 0)));
  }

  function requestFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  /**
   * tween – animiert numerische Felder eines Objekts.
   *
   *   target   Objekt, dessen Felder verändert werden
   *   props    { feld: zielwert, ... }
   *   options  { duration?: ms, ease?: 'cubicOut', onUpdate?: fn, delay?: ms }
   *
   * Liefert ein Promise, das nach Abschluss resolved.
   */
  function tween(target, props, options) {
    const opts = options || {};
    const dur  = Math.max(1, opts.duration | 0 || 300);
    const easeName = opts.ease || 'cubicOut';
    const startDelay = Math.max(0, opts.delay | 0);
    const onUpdate = opts.onUpdate;

    const keys = Object.keys(props);
    const start = {};
    const diff  = {};
    for (const k of keys) {
      start[k] = +target[k] || 0;
      diff[k]  = (+props[k] || 0) - start[k];
    }

    return new Promise((resolve) => {
      const fire = () => {
        const t0 = performance.now();
        const step = (now) => {
          const elapsed = now - t0;
          const t = Math.min(1, elapsed / dur);
          const e = ease(easeName, t);
          for (const k of keys) target[k] = start[k] + diff[k] * e;
          if (onUpdate) try { onUpdate(target, e); } catch (_) { /* noop */ }
          if (t < 1) {
            requestAnimationFrame(step);
          } else {
            for (const k of keys) target[k] = start[k] + diff[k];
            if (onUpdate) try { onUpdate(target, 1); } catch (_) { /* noop */ }
            resolve(target);
          }
        };
        requestAnimationFrame(step);
      };
      if (startDelay > 0) setTimeout(fire, startDelay); else fire();
    });
  }

  /**
   * tweenStyle – animiert CSS-Properties eines DOM-Elements via transform.
   * Einfacher Helper für x/y/rotate/scale, vermeidet Layout-Thrashing.
   *
   *   el       HTMLElement
   *   props    { x?, y?, rotate?, scale?, opacity? }
   *   options  wie bei tween()
   */
  function tweenStyle(el, props, options) {
    if (!el) return Promise.resolve();
    const cur = {
      x: parseFloat(el.dataset._tx || '0'),
      y: parseFloat(el.dataset._ty || '0'),
      rotate: parseFloat(el.dataset._tr || '0'),
      scale: parseFloat(el.dataset._ts || '1'),
      opacity: parseFloat(getComputedStyle(el).opacity || '1'),
    };
    const target = {};
    if (props.x       !== undefined) target.x       = +props.x;
    if (props.y       !== undefined) target.y       = +props.y;
    if (props.rotate  !== undefined) target.rotate  = +props.rotate;
    if (props.scale   !== undefined) target.scale   = +props.scale;
    if (props.opacity !== undefined) target.opacity = +props.opacity;

    const state = { ...cur };
    return tween(state, target, Object.assign({}, options, {
      onUpdate: () => {
        el.style.transform = `translate3d(${state.x}px, ${state.y}px, 0) rotate(${state.rotate}deg) scale(${state.scale})`;
        if (props.opacity !== undefined) el.style.opacity = state.opacity;
        el.dataset._tx = state.x;
        el.dataset._ty = state.y;
        el.dataset._tr = state.rotate;
        el.dataset._ts = state.scale;
      },
    }));
  }

  /**
   * sequence – führt ein Array aus Funktionen / Promises sequenziell aus.
   * Jeder Eintrag kann sein:
   *   • Funktion (sync oder async)
   *   • Promise
   *   • Zahl → entspricht delay(ms)
   */
  async function sequence(items) {
    for (const it of items) {
      if (typeof it === 'number') {
        await delay(it);
      } else if (typeof it === 'function') {
        await it();
      } else if (it && typeof it.then === 'function') {
        await it;
      }
    }
  }

  /** parallel – wartet auf alle übergebenen Promises / Funktionen. */
  function parallel(items) {
    return Promise.all(items.map(it => {
      if (typeof it === 'function') {
        try { return Promise.resolve(it()); } catch (e) { return Promise.reject(e); }
      }
      return Promise.resolve(it);
    }));
  }

  return { ease, EASE, tween, tweenStyle, delay, requestFrame, sequence, parallel };
})();
