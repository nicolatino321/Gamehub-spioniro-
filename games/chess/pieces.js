/**
 * pieces.js – SVG-Vektorgrafiken der Schachfiguren (Cburnett-Stil, gemeinfrei).
 *
 * ChessPieces.svg('w','q') → fertiger SVG-String.
 * Farben werden über die Klassen .pc-fill (Füllung) / .pc-line (Kontur)
 * gesetzt, sodass weiße und schwarze Figuren denselben Pfad nutzen.
 */
window.ChessPieces = (function () {
  'use strict';

  // Die Pfad-Bodies (innerhalb von <g>) stammen aus dem klassischen Cburnett-
  // Figurensatz (CC-BY-SA / public domain auf Wikimedia). fill/stroke sind so
  // gesetzt, dass weiß = helles Füllen + dunkle Kontur, schwarz = umgekehrt.
  const BODIES = {
    k: `<g class="pc-line" fill="none" stroke-linejoin="round">
        <path d="M22.5 11.63V6M20 8h5" stroke-linecap="round"/>
        <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" class="pc-fill" stroke-linecap="butt"/>
        <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" class="pc-fill"/>
        <path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/>
      </g>`,
    q: `<g class="pc-fill" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z"/>
        <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/>
        <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none"/>
        <circle cx="6" cy="12" r="2"/><circle cx="14" cy="9" r="2"/><circle cx="22.5" cy="8" r="2"/><circle cx="31" cy="9" r="2"/><circle cx="39" cy="12" r="2"/>
      </g>`,
    r: `<g class="pc-fill" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" stroke-linecap="butt"/>
        <path d="M34 14l-3 3H14l-3-3"/>
        <path d="M31 17v12.5H14V17" stroke-linecap="butt" stroke-linejoin="miter"/>
        <path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/>
        <path d="M11 14h23" fill="none" stroke-linejoin="miter"/>
      </g>`,
    b: `<g class="pc-fill" stroke-linecap="round" stroke-linejoin="round">
        <g>
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/>
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/>
          <path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/>
        </g>
        <path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" fill="none" stroke-linejoin="miter"/>
      </g>`,
    n: `<g class="pc-fill" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/>
        <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
        <path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zM14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" class="pc-eye"/>
      </g>`,
    p: `<g class="pc-fill" stroke-linecap="round" stroke-linejoin="round">
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>
      </g>`,
  };


  // „Comic“-Satz (eigene Zeichnung, 2026-11): rundliche Figuren mit dicker Kontur, Gesicht (pc-eye) und Bäckchen.
  // Gleiche Farbklassen wie oben; Sockel überall gleich, damit die Figuren auf dem Feld ruhig stehen.
  const BASE = '<path class="pc-fill" d="M10.5 40h24a2.75 2.75 0 0 0 0-5.5h-24a2.75 2.75 0 0 0 0 5.5z"/>';
  const FACE = (x, y, s) => `<circle class="pc-eye" cx="${x - 2.4 * s}" cy="${y}" r="${1.25 * s}"/><circle class="pc-eye" cx="${x + 2.4 * s}" cy="${y}" r="${1.25 * s}"/>` +
    `<circle class="pc-cheek" cx="${x - 4.1 * s}" cy="${y + 2.4 * s}" r="${1.2 * s}"/><circle class="pc-cheek" cx="${x + 4.1 * s}" cy="${y + 2.4 * s}" r="${1.2 * s}"/>` +
    `<path class="pc-line" fill="none" stroke-linecap="round" d="M${x - 1.6 * s} ${y + 2.7 * s}q${1.6 * s} ${1.5 * s} ${3.2 * s} 0"/>`;
  const TOON = {
    p: BASE + '<path class="pc-fill" d="M14.5 34.5c0-6.5 3.6-10 8-10s8 3.5 8 10z"/><circle class="pc-fill" cx="22.5" cy="17" r="7"/>' + FACE(22.5, 16.6, 1),
    r: BASE + '<path class="pc-fill" stroke-linejoin="round" d="M13.5 34.5l1.8-13.5h14.4l1.8 13.5z"/><path class="pc-fill" stroke-linejoin="round" d="M12 21V11.5h4.2v3.2h3.6v-3.2h5.4v3.2h3.6v-3.2H33V21z"/>' + FACE(22.5, 26.3, 1.05),
    b: BASE + '<path class="pc-fill" d="M14.5 34.5c1-4.5 3.6-6.5 8-6.5s7 2 8 6.5z"/><path class="pc-fill" stroke-linejoin="round" d="M22.5 8.5c-5.4 4-8.2 9-8.2 13.2 0 4.6 3.7 7.8 8.2 7.8s8.2-3.2 8.2-7.8c0-4.2-2.8-9.2-8.2-13.2z"/>' +
       '<path class="pc-line" fill="none" stroke-linecap="round" d="M25.2 12.6l-3.6 4.8"/><circle class="pc-fill" cx="22.5" cy="6.4" r="2.3"/>' + FACE(22.5, 21.6, .95),
    n: BASE + '<path class="pc-fill" stroke-linejoin="round" d="M14 34.5c0-6 2.6-9.6 6.4-12.4-3.4.4-6.8.6-8.8-1.8-1.6-2 .2-4.6 2.8-6.8 3.2-2.7 5.6-6.2 8.6-8.6l1.2 3.2c4.4.6 8 3.8 9.4 8.8 1.4 5.2 1.4 11 1.4 17.6z"/>' +
       '<path class="pc-line" fill="none" stroke-linecap="round" d="M28.6 11.8c2.4 3.2 3.4 7.2 3.4 12"/><circle class="pc-eye" cx="23.6" cy="14.6" r="1.5"/><circle class="pc-cheek" cx="21.6" cy="18.6" r="1.3"/><circle class="pc-eye" cx="13.6" cy="18.4" r=".8"/>',
    q: BASE + '<path class="pc-fill" stroke-linejoin="round" d="M13.5 34.5l2.6-13h12.8l2.6 13z"/><path class="pc-fill" stroke-linejoin="round" d="M14.6 21.5l-2.4-10 5.2 4.8 5.1-7.6 5.1 7.6 5.2-4.8-2.4 10z"/>' +
       '<circle class="pc-fill" cx="12.2" cy="10.6" r="2.1"/><circle class="pc-fill" cx="22.5" cy="7.4" r="2.1"/><circle class="pc-fill" cx="32.8" cy="10.6" r="2.1"/>' + FACE(22.5, 26.6, 1),
    k: BASE + '<path class="pc-fill" stroke-linejoin="round" d="M13.5 34.5l2.6-13h12.8l2.6 13z"/><path class="pc-fill" stroke-linejoin="round" d="M14.8 21.5v-7.2l3.9 3.2 3.8-4.4 3.8 4.4 3.9-3.2v7.2z"/>' +
       '<path class="pc-line" fill="none" stroke-linecap="round" d="M22.5 4.2v6.2M19.4 7.2h6.2"/>' + FACE(22.5, 26.6, 1),
  };

  // Figurensatz folgt <html data-pieces>: „toon“ = Comic-Formen, alle anderen = klassische Formen in anderen Farben
  function svg(color, type, set) {
    const toon = (set || document.documentElement.getAttribute('data-pieces')) === 'toon';
    const body = (toon ? TOON : BODIES)[type] || '';
    const cls = (color === 'w' ? 'pc pc-w' : 'pc pc-b') + (toon ? ' pc-toon' : '');
    return `<svg class="${cls}" viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg" stroke-width="${toon ? 2.4 : 1.5}">${body}</svg>`;
  }

  // Unicode-Fallback (z. B. für Avatar-Symbole in den Pillen)
  const GLYPH = {
    w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
    b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
  };
  function glyph(color, type) { return GLYPH[color][type]; }

  return { svg, glyph };
})();
