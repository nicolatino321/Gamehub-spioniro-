/**
 * cards.js – Karten-Model, Deck, Shuffle und SVG-Renderer.
 *
 * Karten werden als kompaktes Objekt { suit, rank } modelliert:
 *   suit: 'S' | 'H' | 'D' | 'C'   (Spades/Hearts/Diamonds/Clubs)
 *   rank: 'A' | '2'…'9' | '10' | 'J' | 'Q' | 'K'
 *
 * Renderer liefert SVG-Strings (Performance: kein heavy DOM bei vielen Karten).
 * Eine Karte ist 240×340 ViewBox-Pixel, das wirkliche Rendering skaliert
 * via CSS (.casino-card-svg width/height). Das Design ist bewusst modern:
 *   • abgerundete Ecken
 *   • dezente Glanzkante oben
 *   • feines Eck-Pattern für die Rückseite
 *
 * blackjackValue(hand) – liefert {total, isSoft, isBlackjack, isBust}
 * Aces zählen so, dass total ≤ 21 bleibt wenn möglich.
 */

window.CasinoCards = (function () {
  'use strict';

  const SUITS = ['S', 'H', 'D', 'C'];
  const RANKS = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const SUIT_SYM = { S:'♠', H:'♥', D:'♦', C:'♣' };
  const SUIT_COLOR = { S:'#111', H:'#dc2640', D:'#dc2640', C:'#111' };

  function deck(numDecks) {
    numDecks = Math.max(1, numDecks | 0 || 1);
    const out = [];
    for (let d = 0; d < numDecks; d++) {
      for (const s of SUITS) for (const r of RANKS) out.push({ suit: s, rank: r });
    }
    return out;
  }

  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** Liefert nominellen Karten-Wert (Bube/Dame/König = 10, Ass = 11). */
  function rankValue(rank) {
    if (rank === 'A') return 11;
    if (rank === 'J' || rank === 'Q' || rank === 'K') return 10;
    if (rank === '10') return 10;
    return parseInt(rank, 10);
  }

  /**
   * blackjackValue – wertet eine Hand für Blackjack.
   * Asse zählen 11 oder 1, je nachdem was näher an 21 ist ohne Bust.
   */
  function blackjackValue(hand) {
    let total = 0, aces = 0;
    for (const c of hand) {
      total += rankValue(c.rank);
      if (c.rank === 'A') aces++;
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    const isSoft     = aces > 0 && total <= 21;
    const isBlackjack = hand.length === 2 && total === 21;
    const isBust     = total > 21;
    return { total, isSoft, isBlackjack, isBust };
  }

  // ── SVG-Renderer ───────────────────────────────────────────────────────────
  // ViewBox 240x340 → ratio 0.706 (Standard Spielkarte). Wir rendern alles
  // als ein einziges SVG-Markup für minimalen DOM-Overhead.

  function svgFace(card) {
    const sym = SUIT_SYM[card.suit];
    const col = SUIT_COLOR[card.suit];
    const r   = card.rank;
    const rankFontSize = r.length === 2 ? 28 : 40;
    // Ecken-Suit kleiner, Mittel-Suit dezenter (kein dominant-baseline mehr,
    // y manuell auf optische Mitte gesetzt). overflow:hidden auf .casino-card-face
    // verhindert sichtbares Überstehen, aber wir halten die Glyphen jetzt
    // sicherheitshalber sauber innerhalb der Karte.
    return `
      <svg class="casino-card-svg" viewBox="0 0 240 340" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="cf-${card.suit}-${r}-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff"/>
            <stop offset="100%" stop-color="#f1f1f5"/>
          </linearGradient>
          <linearGradient id="cf-${card.suit}-${r}-gloss" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgba(255,255,255,0.95)"/>
            <stop offset="40%" stop-color="rgba(255,255,255,0)"/>
          </linearGradient>
          <!-- Clip-Path stellt sicher dass NICHTS über die Karte hinaus rendert -->
          <clipPath id="cf-${card.suit}-${r}-clip">
            <rect x="2" y="2" width="236" height="336" rx="22" ry="22"/>
          </clipPath>
        </defs>
        <g clip-path="url(#cf-${card.suit}-${r}-clip)">
          <rect x="2" y="2" width="236" height="336" rx="22" ry="22"
                fill="url(#cf-${card.suit}-${r}-bg)" stroke="rgba(0,0,0,.12)" stroke-width="1.5"/>
          <rect x="2" y="2" width="236" height="60" rx="22" ry="22" fill="url(#cf-${card.suit}-${r}-gloss)"/>
          <!-- Eck oben links: Rank + Suit, eng beieinander -->
          <text x="28" y="54"  font-family="DM Sans, Arial, sans-serif" font-size="${rankFontSize}" font-weight="700"
                fill="${col}" text-anchor="middle">${r}</text>
          <text x="28" y="92"  font-family="DM Sans, Arial, sans-serif" font-size="32" font-weight="700"
                fill="${col}" text-anchor="middle">${sym}</text>
          <!-- Großer Mittel-Suit: dezenter, sauber zentriert per y=215 (statt dominant-baseline) -->
          <text x="120" y="225" font-family="DM Sans, Arial, sans-serif" font-size="128" font-weight="700"
                fill="${col}" text-anchor="middle" opacity="0.92">${sym}</text>
          <!-- Eck unten rechts: 180-Grad gedreht um Mittelpunkt der Eck-Box -->
          <g transform="rotate(180 212 284)">
            <text x="212" y="284" font-family="DM Sans, Arial, sans-serif" font-size="${rankFontSize}" font-weight="700"
                  fill="${col}" text-anchor="middle">${r}</text>
            <text x="212" y="246" font-family="DM Sans, Arial, sans-serif" font-size="32" font-weight="700"
                  fill="${col}" text-anchor="middle">${sym}</text>
          </g>
        </g>
      </svg>
    `;
  }

  function svgBack() {
    return `
      <svg class="casino-card-svg" viewBox="0 0 240 340" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="cb-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#2a1b6b"/>
            <stop offset="100%" stop-color="#0d0a25"/>
          </linearGradient>
          <pattern id="cb-pat" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M0 12 L12 0 L24 12 L12 24 Z" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="1"/>
            <circle cx="12" cy="12" r="1.4" fill="rgba(255,255,255,.18)"/>
          </pattern>
          <linearGradient id="cb-gloss" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="rgba(255,255,255,0.18)"/>
            <stop offset="50%" stop-color="rgba(255,255,255,0)"/>
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="236" height="336" rx="22" ry="22" fill="url(#cb-bg)" stroke="rgba(255,255,255,.18)" stroke-width="1.5"/>
        <rect x="14" y="14" width="212" height="312" rx="14" ry="14" fill="url(#cb-pat)" opacity="0.9"/>
        <rect x="2" y="2" width="236" height="160" rx="22" ry="22" fill="url(#cb-gloss)"/>
        <g transform="translate(120 170)">
          <circle r="42" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2"/>
          <circle r="32" fill="none" stroke="rgba(255,255,255,.32)" stroke-width="1.5"/>
          <text y="14" font-family="Syne, system-ui, sans-serif" font-size="36" font-weight="800"
                fill="#ffffff" text-anchor="middle" letter-spacing="2">S</text>
        </g>
      </svg>
    `;
  }

  /**
   * mountCard – erzeugt ein .casino-card Wrapper-Div mit Front + Back als
   * gestapelte SVGs für 3D-Flip-Animation. mountCard liefert das Element
   * zurück; das Caller-Code positioniert es absolut auf dem Tisch.
   *
   *   options.faceUp  initial sichtbare Seite (default false)
   *   options.card    {suit,rank} – wenn null, wird nur die Rückseite gerendert
   */
  function mountCard(card, options) {
    options = options || {};
    const wrap = document.createElement('div');
    wrap.className = 'casino-card' + (options.faceUp ? ' face-up' : '');
    wrap.innerHTML = `
      <div class="casino-card-inner">
        <div class="casino-card-face casino-card-back">${svgBack()}</div>
        <div class="casino-card-face casino-card-front">${card ? svgFace(card) : ''}</div>
      </div>
    `;
    return wrap;
  }

  /** flipCard – schaltet zwischen Rück- und Vorderseite (mit CSS-Transition). */
  function flipCard(el, toFaceUp) {
    if (!el) return;
    if (toFaceUp) el.classList.add('face-up'); else el.classList.remove('face-up');
  }

  /**
   * setCardFront – aktualisiert die Vorderseite eines bestehenden Karten-Elements.
   * Nützlich wenn die Karte erst geflippt wird, wenn die echte Karte revealed wird.
   */
  function setCardFront(el, card) {
    if (!el) return;
    const front = el.querySelector('.casino-card-front');
    if (front) front.innerHTML = card ? svgFace(card) : '';
  }

  /** Kompakter Label-String, z.B. "A♠" oder "T♥". Für Logging/Debug. */
  function label(card) {
    return card ? (card.rank + SUIT_SYM[card.suit]) : '??';
  }

  return {
    SUITS, RANKS, SUIT_SYM, SUIT_COLOR,
    deck, shuffle, rankValue, blackjackValue,
    svgFace, svgBack,
    mountCard, flipCard, setCardFront, label,
  };
})();
