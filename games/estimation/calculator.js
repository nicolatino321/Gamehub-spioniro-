/**
 * calculator.js – Taschenrechner der Schätzfragen (Bottom-Sheet auf dem Handy, kompakter Dialog am PC).
 *
 *   EstimationCalculator.init({
 *     trigger,                 // Button, der den Rechner öffnet
 *     overlay,                 // #calcOverlay (Markup steht in index.html)
 *     inertTargets: [els],     // wird beim Öffnen inert (Hintergrund)
 *     getUnitLabel(): string,  // Einheit für den Hinweis „… wird in Kilometern eingesetzt“
 *     onApply(value): string|void  // setzt das Ergebnis ins Antwortfeld; Rückgabe = Fehlertext (Rechner bleibt offen)
 *   })
 *
 * Das Antwortfeld wird beim Öffnen/Schließen nie verändert – nur „Ergebnis übernehmen“ schreibt hinein
 * (ohne die Antwort abzuschicken). Auswertung: EstimationInput.evaluate (kein eval).
 */
window.EstimationCalculator = (function () {
  'use strict';
  const EI = window.EstimationInput;
  const KEYMAP = { '*': '×', x: '×', X: '×', '/': '÷', ':': '÷', '-': '−', '.': ',' };

  function init(o) {
    const ov = o.overlay, sheet = ov.querySelector('.calc-sheet');
    const exprEl = ov.querySelector('#calcExpr'), resEl = ov.querySelector('#calcResult'), msgEl = ov.querySelector('#calcMsg');
    const unitEl = ov.querySelector('#calcUnit'), applyBtn = ov.querySelector('#calcApply');
    let expr = '', openFlag = false;

    const fmt = n => EI.formatNumber(n) || '–';
    function render() {
      exprEl.textContent = expr || '0';
      exprEl.classList.toggle('is-empty', !expr);
      const r = EI.evaluate(expr);
      const hasOp = /[+−×÷()]/.test(expr.replace(/^−/, ''));
      if (expr && r.ok && hasOp) { resEl.textContent = '= ' + fmt(r.value); resEl.dataset.state = 'ok'; }
      else if (expr && r.ok) { resEl.textContent = ' '; resEl.dataset.state = 'plain'; }
      else { resEl.textContent = ' '; resEl.dataset.state = 'idle'; }
      exprEl.setAttribute('aria-label', expr ? 'Rechnung: ' + expr.replace(/−/g, 'minus ').replace(/×/g, 'mal ').replace(/÷/g, 'geteilt durch ') : 'Rechnung leer');
    }
    const say = (t, err) => { msgEl.textContent = t || ''; msgEl.classList.toggle('is-error', !!err); };
    function press(k) {
      say('');
      if (k === 'C') expr = '';
      else if (k === 'back') expr = expr.slice(0, -1);
      else if (k === '=') {
        const r = EI.evaluate(expr);
        if (r.ok) { expr = fmt(r.value).replace(/\./g, '').replace(/^-/, '−'); } else if (expr) say(r.error, true);
      } else expr = EI.pressKey(expr, k);
      render();
    }
    function apply() {
      const r = EI.evaluate(expr);
      if (!r.ok) { say(r.incomplete && !expr ? 'Rechne zuerst etwas aus.' : r.error, true); return; }
      if (!(r.value > 0)) { say('Das Ergebnis muss größer als 0 sein.', true); return; }
      const err = o.onApply(r.value);
      if (err) { say(err, true); return; }
      close(true);
    }
    function open() {
      if (openFlag) return;
      openFlag = true;
      unitEl.textContent = o.getUnitLabel ? o.getUnitLabel() : '';
      say(''); render();
      ov.classList.add('is-open'); ov.removeAttribute('aria-hidden');
      (o.inertTargets || []).forEach(el => { el.inert = true; });
      o.trigger.setAttribute('aria-expanded', 'true');
      sheet.focus({ preventScroll: true });
    }
    function close(applied) {
      if (!openFlag) return;
      openFlag = false;
      ov.classList.remove('is-open'); ov.setAttribute('aria-hidden', 'true');
      (o.inertTargets || []).forEach(el => { el.inert = false; });
      o.trigger.setAttribute('aria-expanded', 'false');
      o.trigger.focus({ preventScroll: true });
    }

    o.trigger.addEventListener('click', open);
    ov.addEventListener('click', e => {
      if (e.target === ov || e.target.closest('[data-calc-close]')) { close(); return; }
      const b = e.target.closest('[data-k]'); if (b) { press(b.dataset.k); return; }
      if (e.target.closest('#calcApply')) apply();
    });
    ov.addEventListener('keydown', e => {
      if (!openFlag || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {                                   // Fokus im Dialog halten
        const f = [...sheet.querySelectorAll('button:not([disabled])')];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        return;
      }
      const onButton = e.target.closest && e.target.closest('button');
      if ((e.key === 'Enter' || e.key === ' ') && onButton) return;      // Tastatur-Bedienung der fokussierten Taste
      let k = null;
      if (/^\d$/.test(e.key)) k = e.key;
      else if (e.key === ',' || e.key === '.') k = ',';
      else if (['+', '(', ')'].includes(e.key)) k = e.key;
      else if (KEYMAP[e.key]) k = KEYMAP[e.key];
      else if (e.key === 'Enter' || e.key === '=') k = '=';
      else if (e.key === 'Backspace') k = 'back';
      else if (e.key === 'Delete') k = 'C';
      if (k) { e.preventDefault(); press(k); }
    });
    return { open, close, get isOpen() { return openFlag; }, reset() { expr = ''; render(); } };
  }
  return { init };
})();
