/**
 * bots.js – Die acht Schach-Bots (window.ChessBots bzw. Node: require).
 *
 *   ChessBots.list            → [{ id, name, rating, tagline, intro, cfg }]   (aufsteigend nach Rating)
 *   ChessBots.get(id)
 *   ChessBots.face(id)        → SVG-Markup des Gesichts (viewBox 64 × 64)
 *
 * rating = ungefähre Spielstärke wie bei den Bots auf chess.com (Rapid-Skala). Die Werte sind Schätzungen:
 * Die Stärke der Bots wurde im Selbstspiel gegeneinander eingestellt (scripts/calibrate-chess-bots.mjs),
 * die Zuordnung zu chess.com-Zahlen ist eine Näherung und kein gemessener Wert.
 *
 * cfg steuert bot-engine.js:  kind ('random' | 'weak' | 'strong'), depth, maxNodes, timeMs, noise (Bewertungs-Rauschen in
 * Hundertstel-Bauern), pRandom (Anteil reiner Zufallszüge), useQ (Schlagabtausch-Suche), evalMode ('material' | 'full'),
 * varyMoves/varyCp (Eröffnungs-Abwechslung).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.ChessBots = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var K = '#150f2b';
  var st = ' stroke="' + K + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
  function eye(x, y, r) { return '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 3.4) + '" fill="' + K + '"/><circle cx="' + (x + 1.2) + '" cy="' + (y - 1.3) + '" r="1.2" fill="#fff"/>'; }
  function blush(x1, x2, y) { return '<ellipse cx="' + x1 + '" cy="' + y + '" rx="4.5" ry="2.6" fill="#ff6f91" opacity=".55"/><ellipse cx="' + x2 + '" cy="' + y + '" rx="4.5" ry="2.6" fill="#ff6f91" opacity=".55"/>'; }
  function head(fill) { return '<circle cx="32" cy="36" r="23" fill="' + fill + '"' + st + '/>'; }

  var FACES = {
    // Würfel-Willi: Kopf ist ein Würfel
    willi: function () {
      return '<g transform="rotate(-6 32 34)"><rect x="8" y="10" width="48" height="48" rx="12" fill="#fff7ea"' + st + '/>' +
        '<circle cx="22" cy="24" r="4.6" fill="' + K + '"/><circle cx="42" cy="24" r="4.6" fill="' + K + '"/><circle cx="32" cy="34" r="4.6" fill="#ff4d5e" stroke="' + K + '" stroke-width="2"/>' +
        '<circle cx="22" cy="46" r="3.6" fill="' + K + '" opacity=".25"/><circle cx="42" cy="46" r="3.6" fill="' + K + '" opacity=".25"/>' +
        '<path d="M19 46q13 9 26-1" fill="none"' + st + '/></g>';
    },
    // Schlafmütze Sven: müde, mit Zipfelmütze
    sven: function () {
      return head('#9be8c0') +
        '<path d="M10 30Q14 6 44 6q8 0 12 8" fill="#7ea8ff"' + st + '/><path d="M10 30Q32 22 54 30" fill="none"' + st + '/><path d="M10 30q22-9 44 0v-5q-22-9-44 0z" fill="#fff7ea" stroke="none"/><path d="M10 30Q32 22 54 30" fill="none"' + st + '/>' +
        '<circle cx="56" cy="14" r="5.5" fill="#fff7ea"' + st + '/>' +
        '<path d="M17 38q5 5 10 0M37 38q5 5 10 0" fill="none"' + st + '/>' +
        '<ellipse cx="32" cy="50" rx="4" ry="5" fill="' + K + '"/>' + blush(15, 49, 46) +
        '<path d="M50 20h6l-6 6h6" fill="none" stroke="' + K + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>';
    },
    // Mia Murmel: wilde Zöpfe, Schielen, Zunge raus
    mia: function () {
      return '<circle cx="9" cy="34" r="8" fill="#ff8f3d"' + st + '/><circle cx="55" cy="34" r="8" fill="#ff8f3d"' + st + '/>' + head('#ffa3cb') +
        '<path d="M10 30q4-18 22-18t22 18q-10-8-22-8t-22 8z" fill="#ff8f3d"' + st + '/>' +
        '<circle cx="24" cy="37" r="7" fill="#fff"' + st + '/><circle cx="40" cy="37" r="7" fill="#fff"' + st + '/>' +
        '<circle cx="26.5" cy="38.5" r="3.2" fill="' + K + '"/><circle cx="37.5" cy="38.5" r="3.2" fill="' + K + '"/>' +
        '<path d="M22 50q10 6 20 0" fill="none"' + st + '/><path d="M33 52v6a3.5 3.5 0 0 0 7 0v-5" fill="#ff5fa2"' + st + '/>';
    },
    // Opa Otto: Brille, weißer Schnurrbart, Haarkranz
    otto: function () {
      return '<circle cx="10" cy="36" r="7" fill="#f3f0ea"' + st + '/><circle cx="54" cy="36" r="7" fill="#f3f0ea"' + st + '/>' + head('#ffc89a') +
        '<path d="M16 24q16-9 32 0" fill="none" stroke="#f3f0ea" stroke-width="4" stroke-linecap="round" opacity="0"/>' +
        '<circle cx="23" cy="35" r="8.5" fill="#fff" fill-opacity=".75"' + st + '/><circle cx="41" cy="35" r="8.5" fill="#fff" fill-opacity=".75"' + st + '/><path d="M31.5 35h1" fill="none"' + st + '/>' +
        '<circle cx="23" cy="36" r="2.6" fill="' + K + '"/><circle cx="41" cy="36" r="2.6" fill="' + K + '"/>' +
        '<circle cx="32" cy="43" r="3.4" fill="#ff9a7a"' + st + '/>' +
        '<path d="M17 49q7-6 15-2 8-4 15 2-5 6-15 3-10 3-15-3z" fill="#f3f0ea"' + st + '/>';
    },
    // Lena Läufer: Pferdeschwanz + Stirnband
    lena: function () {
      return '<path d="M50 24q14 4 8 22-4-12-10-14z" fill="#ff8f3d"' + st + '/>' + head('#ffe27a') +
        '<path d="M10 32q2-20 22-20t22 20q-8-9-22-9t-22 9z" fill="#ff8f3d"' + st + '/>' +
        '<path d="M10 31q22-10 44 0" fill="none" stroke="#3fa7ff" stroke-width="5" stroke-linecap="round"/><path d="M10 31q22-10 44 0" fill="none" stroke="' + K + '" stroke-width="1.2" stroke-dasharray="2 4" opacity=".4"/>' +
        eye(23, 38, 3.6) + eye(41, 38, 3.6) + '<path d="M24 47q8 8 16 0" fill="#fff"' + st + '/>' + blush(15, 49, 45);
    },
    // Kapitän Kurt: Mütze, Bart, Selbstvertrauen
    kurt: function () {
      return '<path d="M16 50q16 20 32 0v-6H16z" fill="#a8673a"' + st + '/>' + head('#ffb38a') +
        '<path d="M16 50q16 16 32 0v-8q-16 8-32 0z" fill="#a8673a" stroke="none"/><path d="M16 50q16 16 32 0" fill="none"' + st + '/>' +
        '<path d="M9 28Q10 6 32 6t23 22z" fill="#3a4a9f"' + st + '/><rect x="8" y="26" width="48" height="8" rx="4" fill="#fff7ea"' + st + '/><path d="M32 12l2.6 5.2 5.8.8-4.2 4 1 5.7L32 25l-5.2 2.7 1-5.7-4.2-4 5.8-.8z" fill="#ffd23f" stroke="' + K + '" stroke-width="1.8" stroke-linejoin="round"/>' +
        '<path d="M16 38l8-3M48 38l-8-3" fill="none" stroke="' + K + '" stroke-width="3" stroke-linecap="round"/>' + eye(23, 40, 3.2) + eye(41, 40, 3.2) +
        '<path d="M25 49q7 5 14 0" fill="none"' + st + '/>';
    },
    // Professorin Paula: Doktorhut + Brille
    paula: function () {
      return head('#d9c2ff') + '<circle cx="11" cy="30" r="6" fill="#7b4521"' + st + '/><circle cx="53" cy="30" r="6" fill="#7b4521"' + st + '/>' +
        '<path d="M32 4l28 11-28 11L4 15z" fill="#3b2f66"' + st + '/><path d="M18 22v10q14 8 28 0V22" fill="#3b2f66"' + st + '/><path d="M54 17v14" fill="none" stroke="#ffd23f" stroke-width="3" stroke-linecap="round"/><circle cx="54" cy="33" r="2.8" fill="#ffd23f" stroke="' + K + '" stroke-width="1.8"/>' +
        '<circle cx="23" cy="40" r="7.5" fill="#fff" fill-opacity=".8"' + st + '/><circle cx="41" cy="40" r="7.5" fill="#fff" fill-opacity=".8"' + st + '/><path d="M30.5 40h3" fill="none"' + st + '/>' +
        eye(23, 40, 2.8) + eye(41, 40, 2.8) + '<path d="M26 51q6 4 12 0" fill="none"' + st + '/>' + blush(14, 50, 47);
    },
    // Rex: der Roboter
    rex: function () {
      return '<path d="M32 12V5" fill="none"' + st + '/><circle cx="32" cy="5" r="3.6" fill="#ff4d5e"' + st + '/>' +
        '<circle cx="8" cy="36" r="4.5" fill="#c8c3d8"' + st + '/><circle cx="56" cy="36" r="4.5" fill="#c8c3d8"' + st + '/>' +
        '<rect x="9" y="12" width="46" height="46" rx="14" fill="#8fe3e3"' + st + '/>' +
        '<rect x="14" y="25" width="36" height="16" rx="8" fill="#2b2540"' + st + '/>' +
        '<rect x="19" y="29" width="9" height="8" rx="4" fill="#ffd23f"/><rect x="36" y="29" width="9" height="8" rx="4" fill="#ffd23f"/><circle cx="22" cy="31" r="1.5" fill="#fff"/><circle cx="39" cy="31" r="1.5" fill="#fff"/>' +
        '<path d="M22 49h20M26 46v6M32 46v6M38 46v6" fill="none"' + st.replace('stroke-width="3"', 'stroke-width="2.4"') + '/>';
    },
  };

  // ── Bots ────────────────────────────────────────────────────────────────
  var LIST = [
    { id: 'willi', name: 'Würfel-Willi', rating: 0, tagline: 'Würfelt jeden Zug aus.',
      intro: 'Zieht völlig zufällig. Perfekt zum Üben von Matt-Mustern.',
      cfg: { kind: 'random' } },
    { id: 'sven', name: 'Schlafmütze Sven', rating: 200, tagline: 'Halb im Schlaf unterwegs.',
      intro: 'Schaut nur einen Zug weit und verschläft vieles.',
      cfg: { kind: 'weak', depth: 1, useQ: false, evalMode: 'full', noise: 100, pRandom: 0.4 } },
    { id: 'mia', name: 'Mia Murmel', rating: 500, tagline: 'Spielt, wie es ihr einfällt.',
      intro: 'Kennt Figurenwerte, hängt aber oft etwas ein.',
      cfg: { kind: 'weak', depth: 1, useQ: true, evalMode: 'full', noise: 5 } },
    { id: 'otto', name: 'Opa Otto', rating: 800, tagline: 'Kennt die Regeln, übersieht vieles.',
      intro: 'Rechnet zwei Züge, patzt aber gelegentlich.',
      cfg: { kind: 'weak', depth: 2, useQ: true, evalMode: 'full', noise: 20, pRandom: 0.03 } },
    { id: 'lena', name: 'Lena Läufer', rating: 1100, tagline: 'Sieht einfache Taktiken.',
      intro: 'Erkennt Gabeln und Tauschgeschäfte, plant aber kaum.',
      cfg: { kind: 'weak', depth: 3, useQ: true, evalMode: 'full', noise: 35 } },
    { id: 'kurt', name: 'Kapitän Kurt', rating: 1400, tagline: 'Plant ein paar Züge voraus.',
      intro: 'Spielt solide, lässt sich aber von tiefen Plänen überraschen.',
      cfg: { kind: 'weak', depth: 3, useQ: true, evalMode: 'full', noise: 15 } },
    { id: 'paula', name: 'Professorin Paula', rating: 1700, tagline: 'Solide Vereinsspielerin.',
      intro: 'Rechnet vier Züge und macht nur kleine Fehler.',
      cfg: { kind: 'strong', depth: 4, maxNodes: 30000, timeMs: 1500, varyMoves: 6, varyCp: 30 } },
    { id: 'rex', name: 'Rex der Roboter', rating: 2000, tagline: 'Rechnet tief, patzt kaum.',
      intro: 'Sieht Taktiken früh und verwertet jeden Vorteil.',
      cfg: { kind: 'strong', depth: 5, maxNodes: 120000, timeMs: 2000, varyMoves: 6, varyCp: 20 } },
  ];

  function get(id) { for (var i = 0; i < LIST.length; i++) if (LIST[i].id === id) return LIST[i]; return null; }
  function face(id) {
    var f = FACES[id]; if (!f) return '';
    return '<svg class="bot-face" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' + f() + '</svg>';
  }
  return { list: LIST, get: get, face: face };
});
