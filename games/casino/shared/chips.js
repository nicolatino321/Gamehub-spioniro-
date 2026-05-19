/**
 * chips.js – Casino-Chip-Rendering und Stack-Helper.
 *
 * Denominationen und Farben sind echtem Casino-Vorbild nachempfunden:
 *   1   – grau-weiß
 *   5   – rot
 *   25  – grün
 *   100 – schwarz
 *   500 – violett
 *   1000 – gold/orange
 *   5000 – himmelblau
 *
 * Werte sind in EURO (nicht Cent). Für die Bank rechnet alles in Cent.
 * Hier sind die "Stückelungen" einer Wette gemeint.
 *
 * splitToChips(eur)   – greedy Zerlegung in Chips (großer Wert zuerst)
 * mountChip(value)    – einzelner Chip als Div (CSS-gestyled)
 * mountStack(chips)   – Stack aus Chip-Divs mit leicht versetztem y-Offset
 * formatEUR(eur)      – "1.500" / "1.234.567"
 */

window.CasinoChips = (function () {
  'use strict';

  const DENOMS = [
    { v: 10000, cls: 'chip-10000', label: '10K' },
    { v: 5000, cls: 'chip-5000', label: '5K' },
    { v: 1000, cls: 'chip-1000', label: '1K' },
    { v:  500, cls: 'chip-500',  label: '500' },
    { v:  100, cls: 'chip-100',  label: '100' },
    { v:   25, cls: 'chip-25',   label: '25' },
    { v:    5, cls: 'chip-5',    label: '5' },
    { v:    1, cls: 'chip-1',    label: '1' },
  ];

  /** Greedy-Zerlegung eines Euro-Betrags in Chip-Denominationen. */
  function splitToChips(eur) {
    eur = Math.max(0, Math.floor(eur));
    const out = [];
    for (const d of DENOMS) {
      while (eur >= d.v) { out.push(d); eur -= d.v; }
    }
    return out;
  }

  /** Liefert die "primäre" Chip-Klasse für einen Einsatz (höchste passende). */
  function primaryDenom(eur) {
    eur = Math.max(1, Math.floor(eur));
    for (const d of DENOMS) if (d.v <= eur) return d;
    return DENOMS[DENOMS.length - 1];
  }

  /** Erzeugt einen DOM-Chip mit Wert und Style. */
  function mountChip(denom, options) {
    options = options || {};
    const el = document.createElement('div');
    el.className = 'casino-chip ' + denom.cls + (options.small ? ' chip-small' : '');
    el.innerHTML = `
      <div class="casino-chip-inner">
        <div class="casino-chip-edge"></div>
        <div class="casino-chip-face">
          <span class="casino-chip-label">${denom.label}</span>
        </div>
      </div>
    `;
    return el;
  }

  /**
   * mountStack – Stack aus mehreren Chips. Letzter = oben sichtbar.
   *   chips      Array aus DENOM-Objekten (siehe splitToChips)
   *   options.max  maximale Stack-Höhe (Rest wird als "+N" oben drauf gezeigt)
   *   options.small  kleinere Chips für HUD/Sidebar
   */
  function mountStack(chips, options) {
    options = options || {};
    const max = options.max | 0 || 5;
    const wrap = document.createElement('div');
    wrap.className = 'casino-chip-stack' + (options.small ? ' chip-stack-small' : '');
    const visible = chips.slice(0, max);
    visible.forEach((d, i) => {
      const c = mountChip(d, { small: options.small });
      c.style.bottom = (i * 6) + 'px';
      c.style.zIndex = String(10 + i);
      wrap.appendChild(c);
    });
    if (chips.length > max) {
      const more = document.createElement('div');
      more.className = 'casino-chip-stack-more';
      more.textContent = '+' + (chips.length - max);
      more.style.bottom = (max * 6 + 4) + 'px';
      more.style.zIndex = '30';
      wrap.appendChild(more);
    }
    return wrap;
  }

  /** Mountet einen kompletten Bet-Stack auf Basis eines Euro-Betrags. */
  function mountBetStack(eur, options) {
    return mountStack(splitToChips(eur), options);
  }

  function formatEUR(eur) {
    return Math.floor(eur || 0).toLocaleString('de-DE');
  }

  return { DENOMS, splitToChips, primaryDenom, mountChip, mountStack, mountBetStack, formatEUR };
})();
