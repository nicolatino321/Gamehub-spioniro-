/**
 * estimation-input.js – reine Hilfsfunktionen der Schätzfragen (ohne DOM, testbar mit Node):
 *   • deutsche Zahleneingabe: Dezimalkomma, Punkt als Tausendertrenner, Einfügen aus anderen Formaten
 *   • Einheiten: Umrechnung über mul/div (wie auf dem Server, siehe supabase/schema/60_…sql)
 *   • Dativ-Beschriftung („Deine Schätzung in Kilometern“)
 *   • Taschenrechner-Auswertung ohne eval (Punkt-vor-Strich, Klammern, unäres Minus)
 */
(function (root) {
  'use strict';
  const MAX_INT_DIGITS = 15, MAX_DECIMALS = 9;

  // ── Zahlen ─────────────────────────────────────────────────────────
  const groupInt = d => d.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

  /** Beliebiger Text → gültiger Eingabetext: nur Ziffern + höchstens ein Komma, Punkte neu als Tausendertrenner.
   *  Punkte im Eingabetext gelten als Tausendertrenner (der Nutzer tippt ein „.“ als Komma, siehe game.js). */
  function formatTyping(raw) {
    const s = String(raw == null ? '' : raw).replace(/[^\d,]/g, '');
    const ci = s.indexOf(',');
    let int = ci < 0 ? s : s.slice(0, ci);
    let dec = ci < 0 ? null : s.slice(ci + 1).replace(/,/g, '').slice(0, MAX_DECIMALS);
    int = int.replace(/^0+(?=\d)/, '');
    if (int === '' && dec !== null) int = '0';
    let tooBig = false;
    if (int.length > MAX_INT_DIGITS) { int = int.slice(0, MAX_INT_DIGITS); tooBig = true; }
    return { text: groupInt(int) + (dec !== null ? ',' + dec : ''), tooBig };
  }

  /** Eingabetext → Zahl (oder null). */
  function parseTyped(text) {
    const t = String(text || '').replace(/\./g, '').replace(',', '.');
    if (t === '' || t === '.') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }

  /** Eingefügter Text aus fremden Formaten → Eingabetext oder null, wenn nicht eindeutig erkennbar.
   *  „1.234,5“ (deutsch) · „1,234.5“ (englisch) · „1234,5“ · „2.5“ (Dezimalpunkt) · „1 234“ (Leerzeichen). */
  function parsePasted(text) {
    const t = String(text || '').trim().replace(/[\s  ']/g, '');
    let m;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return t.replace(/\./g, '');
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return t.replace(/,/g, '').replace('.', ',');
    if (/^\d+(,\d+)?$/.test(t)) return t;
    if ((m = /^(\d+)\.(\d+)$/.exec(t))) return m[1] + ',' + m[2];
    return null;
  }

  /** Zahl → Eingabetext (12 gültige Stellen, höchstens 9 Nachkommastellen, ohne überflüssige Nullen). */
  function formatNumber(n) {
    if (!Number.isFinite(n)) return null;
    const t = Number(Math.abs(n).toPrecision(12));
    let s = t.toFixed(MAX_DECIMALS).replace(/0+$/, '').replace(/\.$/, '');
    const [int, dec] = s.split('.');
    if (int.length > MAX_INT_DIGITS) return null;
    return (n < 0 ? '-' : '') + groupInt(int) + (dec ? ',' + dec : '');
  }

  // ── Einheiten ──────────────────────────────────────────────────────
  // Option: { key, label, mul, div } – Basiswert = Eingabe × mul / div
  const toBase = (value, u) => value * u.mul / u.div;
  const fromBase = (base, u) => Number((base * u.div / u.mul).toPrecision(12));
  const convert = (value, from, to) => Number((value * (from.mul * to.div) / (from.div * to.mul)).toPrecision(12));
  const baseOption = opts => opts.find(u => u.mul === u.div) || opts[0];

  const DATIVE = { 'Gelbe Säcke': 'Gelben Säcken', 'Kneipen und Bars': 'Kneipen und Bars', 'Container (TEU)': 'Containern (TEU)', 'Einwohner pro km²': 'Einwohnern pro km²' };
  /** „Kilometer“ → „Kilometern“, „Millionen Menschen“ bleibt. Heuristik für Mehrzahl-Dativ (+n bei -e/-er/-el). */
  function dativ(label) {
    const l = String(label || '');
    const pre = /^(Tausend|Millionen|Milliarden) (.+)$/.exec(l);
    if (pre) return pre[1] + ' ' + dativ(pre[2]);
    if (DATIVE[l]) return DATIVE[l];
    return /(e|er|el)$/.test(l) && !/^Pkw$/i.test(l) ? l + 'n' : l;
  }

  /** Überschrift über dem Antwortfeld, z. B. „Deine Schätzung in Kilometern“ oder „Wie oft?“ (Einheit „Mal“). */
  function fieldLabel(baseUnit, selected) {
    if (baseUnit === 'Mal') return 'Wie oft?';
    return 'Deine Schätzung in ' + dativ(selected ? selected.label : baseUnit);
  }

  // ── Taschenrechner ─────────────────────────────────────────────────
  const OPS = { '+': 1, '−': 1, '×': 2, '÷': 2 };
  function tokenize(expr) {
    const out = []; let i = 0;
    while (i < expr.length) {
      const c = expr[i];
      if (/\d|,/.test(c)) {
        let j = i, comma = false;
        while (j < expr.length) {
          if (/\d/.test(expr[j])) j++;
          else if (expr[j] === ',' && !comma) { comma = true; j++; }
          else break;
        }
        const lit = expr.slice(i, j);
        if (lit === ',') return { error: 'Rechnung unvollständig' };
        out.push({ t: 'num', v: Number(lit.replace(',', '.')) }); i = j;
      } else if (OPS[c]) { out.push({ t: 'op', v: c }); i++; }
      else if (c === '(' || c === ')') { out.push({ t: c }); i++; }
      else return { error: 'Ungültiges Zeichen' };
    }
    return { tokens: out };
  }

  /** Rechnet einen Ausdruck aus. Fehlende „)“ am Ende werden ergänzt. → { ok, value } | { ok:false, error, incomplete } */
  function evaluate(expr) {
    const e = String(expr || '').trim();
    if (!e) return { ok: false, error: 'Noch nichts eingegeben', incomplete: true };
    const tk = tokenize(e);
    if (tk.error) return { ok: false, error: tk.error, incomplete: true };
    const toks = tk.tokens; let p = 0, divZero = false, incomplete = false, mismatch = false;
    const peek = () => toks[p];
    function primary() {
      const t = peek();
      if (!t) { incomplete = true; return NaN; }
      if (t.t === 'num') { p++; return t.v; }
      if (t.t === '(') {
        p++;
        const v = expr_();
        if (peek() && peek().t === ')') p++;
        else if (peek()) { incomplete = true; return NaN; }
        return v;                      // fehlende „)“ am Ende: automatisch geschlossen
      }
      incomplete = true; return NaN;
    }
    function unary() {
      const t = peek();
      if (t && t.t === 'op' && (t.v === '−' || t.v === '+')) { p++; const v = unary(); return t.v === '−' ? -v : v; }
      return primary();
    }
    function term() {
      let v = unary();
      for (;;) {
        const t = peek();
        if (t && t.t === 'op' && OPS[t.v] === 2) { p++; const r = unary(); if (t.v === '÷') { if (r === 0) divZero = true; v = v / r; } else v = v * r; }
        else if (t && (t.t === '(' || t.t === 'num')) { v = v * unary(); }          // 2(3+4) bzw. (2)3 = Mal
        else return v;
      }
    }
    function expr_() {
      let v = term();
      for (;;) {
        const t = peek();
        if (t && t.t === 'op' && OPS[t.v] === 1) { p++; const r = term(); v = t.v === '+' ? v + r : v - r; }
        else return v;
      }
    }
    const value = expr_();
    if (peek()) { if (peek().t === ')') mismatch = true; else incomplete = true; }
    if (mismatch) return { ok: false, error: 'Die Klammern passen nicht zusammen' };
    if (incomplete || Number.isNaN(value)) return { ok: false, error: 'Rechnung unvollständig', incomplete: true };
    if (divZero) return { ok: false, error: 'Durch 0 kann man nicht teilen' };
    if (!Number.isFinite(value) || Math.abs(value) >= 1e15) return { ok: false, error: 'Das Ergebnis ist zu groß' };
    return { ok: true, value: Number(value.toPrecision(12)) };
  }

  /** Taste an Ausdruck anhängen und dabei Unsinn vermeiden (zwei Operatoren, zwei Kommas …). */
  function pressKey(expr, k) {
    const last = expr.slice(-1);
    const isOp = c => !!OPS[c];
    if (/^\d$/.test(k)) return last === ')' ? expr + '×' + k : expr + k;
    if (k === ',') {
      const m = /[\d,]*$/.exec(expr)[0];
      if (m.includes(',')) return expr;
      return (m === '' ? (last === ')' ? expr + '×' : expr) + '0' : expr) + ',';
    }
    if (isOp(k)) {
      if (expr === '') return k === '−' ? '−' : expr;
      if (last === '(' ) return k === '−' ? expr + '−' : expr;
      if (isOp(last)) {
        // „×−“ bzw. „÷−“ (negativer Faktor) erlauben, sonst Operator ersetzen
        if (k === '−' && (last === '×' || last === '÷')) return expr + k;
        const base = expr.replace(/[+−×÷]+$/, '');
        return base === '' ? (k === '−' ? '−' : '') : base + k;
      }
      return expr + k;
    }
    if (k === '(') return (/[\d,)]$/.test(expr) ? expr + '×' : expr) + '(';
    if (k === ')') {
      const open = (expr.match(/\(/g) || []).length - (expr.match(/\)/g) || []).length;
      return open > 0 && !isOp(last) && last !== '(' && expr !== '' ? expr + ')' : expr;
    }
    return expr;
  }

  const api = { formatTyping, parseTyped, parsePasted, formatNumber, toBase, fromBase, convert, baseOption, dativ, fieldLabel, evaluate, pressKey, MAX_INT_DIGITS, MAX_DECIMALS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.EstimationInput = api;
})(typeof window !== 'undefined' ? window : globalThis);
