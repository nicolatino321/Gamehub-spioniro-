/**
 * icons.js – eigene SVG-Icons + SVG-Avatare + Emoji-Ersetzer (Cartoon-Design).
 *
 *   SpioniroUI.icon(name, cls?)      → '<svg class="ic …">…</svg>' (inline, currentColor)
 *   SpioniroUI.avatar(value, cls?)   → '<svg class="c-av …">…</svg>' (value = Avatar-Key ODER altes Emoji)
 *   window.SpioniroAvatars           → { list, keyFor(value), emojiFor(key), name(key), svg(value) }
 *
 * Emojis werden auf der ganzen Plattform nicht mehr angezeigt:
 *   • Statisches HTML nutzt <i data-ic="name"></i> (wird hier durch das SVG ersetzt).
 *   • Der Emoji-Ersetzer (MutationObserver) wandelt jedes Emoji, das ein Spiel zur
 *     Laufzeit in die Seite schreibt, in das passende Icon um. In Avatar-Feldern
 *     (Klassen mit "avatar"/"ava" oder [data-avatar]) wird daraus ein SVG-Avatar.
 *     Das ursprüngliche Zeichen bleibt unsichtbar im DOM (textContent bleibt gleich),
 *     damit Spiellogik, die Texte vergleicht, unverändert funktioniert.
 *   • Interne Werte (Datenbank, Online-Räume) bleiben Emoji-Codes → keine Migration nötig.
 */
(function () {
  'use strict';
  if (window.SpioniroIcons) return;

  /* =====================================================================
     Icons (viewBox 24×24). Klasse "f" = getönte Fläche, "d" = Vollfläche.
     ===================================================================== */
  const I = {
    gear: '<path class="f" d="M12 3.2l1.7 2 2.5-.7.8 2.5 2.5.8-.7 2.5 2 1.7-2 1.7.7 2.5-2.5.8-.8 2.5-2.5-.7-1.7 2-1.7-2-2.5.7-.8-2.5-2.5-.8.7-2.5-2-1.7 2-1.7-.7-2.5 2.5-.8.8-2.5 2.5.7z"/><circle cx="12" cy="12" r="3"/>',
    globe: '<circle class="f" cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
    user: '<circle class="f" cx="12" cy="8" r="4"/><path class="f" d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7z"/>',
    users: '<circle class="f" cx="9" cy="8" r="3.5"/><path class="f" d="M2.5 20c0-3.9 2.9-6.2 6.5-6.2s6.5 2.3 6.5 6.2z"/><path d="M16 4.8a3.3 3.3 0 0 1 0 6.4M17.5 14c2.4.6 4 2.6 4 6"/>',
    palette: '<path class="f" d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.2-.5-1.3.4-2.6 1.8-2.6H18a3 3 0 0 0 3-3C21 7.6 17 3 12 3z"/><circle class="d" cx="7.5" cy="11" r="1.4"/><circle class="d" cx="10" cy="7" r="1.4"/><circle class="d" cx="14.5" cy="7" r="1.4"/>',
    sound: '<path class="f" d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path class="f" d="M4 9.5h3.5L12 5v14l-4.5-4.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    lock: '<rect class="f" x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2"/>',
    unlock: '<rect class="f" x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 7.7-1.5M12 14.5v2"/>',
    key: '<circle class="f" cx="8" cy="15" r="4.5"/><path d="M11.3 12L20 3.5M16.5 7l2.5 2.5M14 9.5l2 2"/>',
    pencil: '<path class="f" d="M15.5 4.5l4 4L9 19l-5 1 1-5z"/><path d="M13.5 6.5l4 4"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    check: '<path d="M4.5 12.5l5 5 10-10"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/>',
    doc: '<path class="f" d="M6 3h8l4.5 4.5V21H6z"/><path d="M14 3v4.5h4.5M9 12h6M9 16h6"/>',
    search: '<circle class="f" cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
    dice: '<rect class="f" x="3.5" y="3.5" width="17" height="17" rx="4"/><circle class="d" cx="8.5" cy="8.5" r="1.4"/><circle class="d" cx="15.5" cy="15.5" r="1.4"/><circle class="d" cx="12" cy="12" r="1.4"/><circle class="d" cx="15.5" cy="8.5" r="1.4"/><circle class="d" cx="8.5" cy="15.5" r="1.4"/>',
    trophy: '<path class="f" d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 14v3.5M8.5 20.5h7M9.5 20.5c0-1.7 1-3 2.5-3s2.5 1.3 2.5 3"/>',
    crown: '<path class="f" d="M3.5 8l4.5 4 4-7 4 7 4.5-4-1.5 11h-14z"/>',
    star: '<path class="f" d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/>',
    sparkle: '<path class="f" d="M11 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z"/><path d="M19 15.5v4.5M16.8 17.8h4.4"/>',
    heart: '<path class="f" d="M12 20s-8-4.8-8-10.3A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.7C20 15.2 12 20 12 20z"/>',
    fire: '<path class="f" d="M12 21c-4 0-7-2.8-7-6.6 0-3.8 3-5.6 3.6-9.4 2.4 1.4 3.4 3.4 3.4 5.4 1-1 1.6-2.2 1.7-3.6 2.4 2 4.3 4.6 4.3 7.6 0 3.8-2.6 6.6-6 6.6z"/><path d="M12 21c-1.7 0-3-1.2-3-3 0-1.7 1.5-2.6 2.2-4 1.6 1 3.8 2.3 3.8 4 0 1.8-1.3 3-3 3z"/>',
    bolt: '<path class="f" d="M13.5 2.5L5 13.5h6l-1 8 8.5-11h-6z"/>',
    rocket: '<path class="f" d="M12 2.8c3.4 2.2 5 5.6 5 9.4v4.3H7v-4.3c0-3.8 1.6-7.2 5-9.4z"/><circle cx="12" cy="10" r="2"/><path d="M7 13l-3 3.5V19h3M17 13l3 3.5V19h-3M10 19.5c.5 1.2 1.2 2 2 2.5.8-.5 1.5-1.3 2-2.5"/>',
    gift: '<rect class="f" x="4" y="10" width="16" height="10.5" rx="1.5"/><path d="M3 7h18v3H3zM12 7v13.5M12 7C10 3 6.5 3.5 7 5.5S12 7 12 7zM12 7c2-4 5.5-3.5 5-1.5S12 7 12 7z"/>',
    bell: '<path class="f" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21h4"/>',
    belloff: '<path class="f" d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21h4M3.5 3.5l17 17"/>',
    mail: '<rect class="f" x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M4 7l8 6 8-6"/>',
    chat: '<path class="f" d="M4 5.5h16v10.5H10l-4.5 3.5V16H4z"/><path d="M8 10h8M8 13h5"/>',
    inbox: '<path class="f" d="M3.5 13.5L6 5h12l2.5 8.5V19h-17z"/><path d="M3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5"/>',
    eye: '<path class="f" d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle class="d" cx="12" cy="12" r="3"/>',
    warning: '<path class="f" d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    ban: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
    books: '<rect class="f" x="4" y="14.5" width="16" height="5.5" rx="1.5"/><rect class="f" x="5.5" y="9" width="13" height="5.5" rx="1.5"/><rect class="f" x="4.5" y="3.5" width="15" height="5.5" rx="1.5"/>',
    bulb: '<path class="f" d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z"/><path d="M9.5 19h5M10.5 21.5h3"/>',
    ballot: '<rect class="f" x="4" y="11" width="16" height="9.5" rx="2"/><path d="M8 11V4.5h8V11M10 8l1.5 1.5L14.5 6"/>',
    tap: '<path class="f" d="M9 11.5V5a1.8 1.8 0 0 1 3.6 0v5.5l4.2.9a2.5 2.5 0 0 1 2 2.8l-.7 4.3a3 3 0 0 1-3 2.5H11a3 3 0 0 1-2.4-1.2L5.5 15.6a1.7 1.7 0 0 1 2.5-2.2z"/>',
    timer: '<circle class="f" cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9.5M9.5 2.5h5M12 2.5V6M18.5 6.5l1.5-1.5"/>',
    target: '<circle class="f" cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle class="d" cx="12" cy="12" r="1.6"/>',
    calculator: '<rect class="f" x="5" y="2.5" width="14" height="19" rx="3"/><path d="M8.5 6.5h7v3.5h-7z"/><circle class="d" cx="9" cy="14" r=".9"/><circle class="d" cx="12" cy="14" r=".9"/><circle class="d" cx="15" cy="14" r=".9"/><circle class="d" cx="9" cy="17.5" r=".9"/><circle class="d" cx="12" cy="17.5" r=".9"/><circle class="d" cx="15" cy="17.5" r=".9"/>',
    party: '<path class="f" d="M4 20l4.5-12 7.5 7.5z"/><path d="M13 3.5v2.5M17.5 6.5L16 8M20.5 11H18M10.5 9.5c1-2.5 0-4-1-5M14.5 13.5c2.5-1 4-.5 5 .5"/>',
    cards: '<rect class="f" x="3.5" y="5" width="10" height="14.5" rx="2" transform="rotate(-10 8.5 12)"/><rect class="f" x="10" y="4" width="10" height="14.5" rx="2" transform="rotate(8 15 11)"/>',
    solitaire: '<rect class="f" x="5" y="2" width="14" height="20" rx="3" transform="rotate(-8 12 12)"/><path class="d" d="M12 7c-2 3-5 4-4 7 1 2 3 1 4 0l-1 3h2l-1-3c1 1 3 2 4 0 1-3-2-4-4-7z"/>',
    spy: '<path class="f" d="M5.5 11.5L7.3 5c.3-.9 1.1-1.3 2-1l2.7.9 2.7-.9c.9-.3 1.7.1 2 1l1.8 6.5z"/><path d="M3 11.5h18M11 17h2"/><circle class="f" cx="8" cy="17" r="3"/><circle class="f" cx="16" cy="17" r="3"/>',
    sun: '<circle class="f" cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path class="f" d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
    home: '<path class="f" d="M4 10.5L12 4l8 6.5V20h-5.5v-5h-5v5H4z"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    chev: '<path d="M6 9.5l6 6 6-6"/>',
    play: '<path class="f" d="M8 5l11 7-11 7z"/>',
    pause: '<rect class="f" x="6" y="5" width="4" height="14" rx="1"/><rect class="f" x="14" y="5" width="4" height="14" rx="1"/>',
    coins: '<ellipse class="f" cx="9" cy="16" rx="6" ry="3"/><path d="M3 16v2.5c0 1.7 2.7 3 6 3s6-1.3 6-3V16"/><ellipse class="f" cx="15" cy="7" rx="6" ry="3"/><path d="M9 7v3.5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/>',
    bag: '<path class="f" d="M9 7.5h6c3 2 5 5.5 5 8.5 0 3-2.5 5-8 5s-8-2-8-5c0-3 2-6.5 5-8.5z"/><path d="M9 7.5L7.5 3.5h9L15 7.5M12 11.5v6"/>',
    gamepad: '<path class="f" d="M7 7.5h10a4.5 4.5 0 0 1 4.4 5.5l-.9 4a2.6 2.6 0 0 1-4.4 1.2L14 16h-4l-2.1 2.2a2.6 2.6 0 0 1-4.4-1.2l-.9-4A4.5 4.5 0 0 1 7 7.5z"/><path d="M8 10.5v3M6.5 12h3"/><circle class="d" cx="15.5" cy="11" r="1.1"/><circle class="d" cx="17.5" cy="13" r="1.1"/>',
    puzzle: '<path class="f" d="M5 7h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V18h-3.5a2 2 0 1 0-4 0H5v-3.5a2 2 0 1 0 0-4z"/>',
    music: '<path d="M9 17.5V5.5l10-2v12"/><circle class="f" cx="6.5" cy="17.5" r="2.5"/><circle class="f" cx="16.5" cy="15.5" r="2.5"/>',
    wrench: '<path class="f" d="M14.5 3.5a5 5 0 0 0-4.7 6.8L3.5 16.6a2.1 2.1 0 0 0 3 3l6.3-6.3a5 5 0 0 0 6.7-4.8l-3 3-3-3 3-3a5 5 0 0 0-2-.6z"/>',
    calendar: '<rect class="f" x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    smile: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M8.5 14c1 1.5 2.2 2.2 3.5 2.2s2.5-.7 3.5-2.2"/><circle class="d" cx="9" cy="10" r="1.1"/><circle class="d" cx="15" cy="10" r="1.1"/>',
    sad: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M8.5 16c1-1.3 2.2-2 3.5-2s2.5.7 3.5 2"/><circle class="d" cx="9" cy="10" r="1.1"/><circle class="d" cx="15" cy="10" r="1.1"/>',
    devil: '<circle class="f" cx="12" cy="13" r="7.5"/><path d="M6 7.5L4.5 3.5l4 2M18 7.5l1.5-4-4 2M8.5 15c1 1.3 2.2 2 3.5 2s2.5-.7 3.5-2M8 10.5l2.5 1M16 10.5l-2.5 1"/>',
    skull: '<path class="f" d="M12 3a7.5 7.5 0 0 0-5 13.1V19h10v-2.9A7.5 7.5 0 0 0 12 3z"/><circle class="d" cx="9.2" cy="11" r="1.6"/><circle class="d" cx="14.8" cy="11" r="1.6"/><path d="M10 19v2M14 19v2"/>',
    bomb: '<circle class="f" cx="10.5" cy="14" r="6.5"/><path d="M15 9.5l2-2M16 6.5l1.5 1.5M18.5 5.5c.5-1 1.5-1.5 2.5-1"/>',
    gem: '<path class="f" d="M6.5 4h11l3.5 5-9 11L3 9z"/><path d="M3 9h18M9.5 4L8 9l4 11 4-11-1.5-5"/>',
    cherry: '<circle class="f" cx="7.5" cy="16.5" r="3.5"/><circle class="f" cx="16" cy="17" r="3.5"/><path d="M7.5 13c1-4 3.5-7 7-9.5M16 13.5c-.5-4-1-7-1.5-10M14.5 3.5c2-.5 4 0 5.5 1.5"/>',
    horse: '<path class="f" d="M7 21v-5.5L4 13.5l2.5-5.5L11 4l1 2.5c4.5 0 8 3.5 8 9V21z"/><circle class="d" cx="10.5" cy="9" r="1"/>',
    chicken: '<path class="f" d="M6 13a6 6 0 0 1 6-6h1.5l-.5-2.5 2.5 1L17 4l.5 3a6 6 0 0 1 1.5 4v2a7 7 0 0 1-13 0z"/><path d="M19 11l2.5 1-2.5 1M9.5 20.5l1-2.5M14.5 20.5l-1-2.5"/><circle class="d" cx="14.5" cy="10" r="1"/>',
    castle: '<path class="f" d="M5 21V8h2V5h2.5v3h1.5V5h2v3h1.5V5H17v3h2v13z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
    wheel: '<circle class="f" cx="12" cy="12" r="8.5"/><circle class="d" cx="12" cy="12" r="1.8"/><path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6L6 18"/>',
    wand: '<path d="M4 20L14.5 9.5"/><path class="f" d="M16.5 3l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/><path d="M20 11v2.5M18.8 12.2h2.4M10.5 3.5v2.5M9.3 4.8h2.4"/>',
    shield: '<path class="f" d="M12 3l7.5 3v5.5c0 4.6-3.2 8-7.5 9.5-4.3-1.5-7.5-4.9-7.5-9.5V6z"/>',
    flag: '<path d="M5 21V4"/><path class="f" d="M5 4.5h12l-2.5 4 2.5 4H5"/>',
    car: '<path class="f" d="M2.5 15.5v-2.5l3-1.5 3-3.5h6l3.5 3.5 3.5.8V15.5z"/><circle class="f" cx="7" cy="16" r="2.3"/><circle class="f" cx="17" cy="16" r="2.3"/><path d="M9.5 8.5v3h6"/>',
    chart: '<path d="M4 4v16h16"/><path d="M7.5 15l4-4.5 3 3L20 7"/>',
    hourglass: '<path class="f" d="M6.5 3.5h11c0 4.5-3 6.5-5.5 8.5 2.5 2 5.5 4 5.5 8.5h-11c0-4.5 3-6.5 5.5-8.5C9.5 10 6.5 8 6.5 3.5z"/><path d="M5 3.5h14M5 20.5h14"/>',
    clock: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    info: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.5v.01"/>',
    question: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8v.5M12 16.8v.01"/>',
    exclaim: '<path d="M12 4.5v10M12 19v.01"/>',
    thumb: '<path class="f" d="M7.5 10.5L11 3.5c1.5 0 2.5 1.2 2.2 2.7L12.7 9h5.6a2 2 0 0 1 2 2.4l-1.3 7a2 2 0 0 1-2 1.6H7.5z"/><rect class="f" x="3" y="10.5" width="4.5" height="9.5" rx="1"/>',
    medal: '<path d="M8 3l2.5 6M16 3l-2.5 6"/><circle class="f" cx="12" cy="14.5" r="6"/><path d="M11 12.8l1.3-.8v5"/>',
    ticket: '<path class="f" d="M3.5 7.5h17V10a2 2 0 0 0 0 4v2.5h-17V14a2 2 0 0 0 0-4z"/><path d="M14 8v1.5M14 11.3v1.4M14 14.5V16"/>',
    crystal: '<circle class="f" cx="12" cy="10.5" r="6.5"/><path d="M7 20.5h10l-1.5-3h-7zM9.5 8.5a3 3 0 0 1 2.5-1.5"/>',
    book: '<path class="f" d="M4 5.5c2.7-1 5.3-1 8 .5v14c-2.7-1.5-5.3-1.5-8-.5z"/><path class="f" d="M20 5.5c-2.7-1-5.3-1-8 .5v14c2.7-1.5 5.3-1.5 8-.5z"/>',
    brain: '<path class="f" d="M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.3A3.2 3.2 0 0 0 8 18.5a2.7 2.7 0 0 0 4 1.5V5.5a2.8 2.8 0 0 0-3-1zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.3 3.2 3.2 0 0 1-3.5 5.7 2.7 2.7 0 0 1-4 1.5V5.5a2.8 2.8 0 0 1 3-1z"/>',
    ship: '<path class="f" d="M3.5 14.5h17l-2.5 5h-12z"/><path d="M12 14.5V3.5l6 8.5h-6M12 6l-5 6.5h5"/>',
    anchor: '<circle cx="12" cy="5.5" r="2"/><path d="M12 7.5v13M8 10.5h8M4.5 13.5c0 4 3.4 7 7.5 7s7.5-3 7.5-7"/>',
    pawn: '<circle class="f" cx="12" cy="6.5" r="3"/><path class="f" d="M9.5 10h5l1 6.5h-7z"/><path class="f" d="M6.5 20.5c0-2.2 2-4 5.5-4s5.5 1.8 5.5 4z"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5l2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2"/>',
    cloud: '<path class="f" d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5 3.8 3.8 0 0 1-.3 7.5z"/>',
    map: '<path class="f" d="M3.5 6l5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2z"/><path d="M9 4v14M15 6v14"/>',
    pin: '<path class="f" d="M12 21s6.5-6 6.5-11a6.5 6.5 0 0 0-13 0c0 5 6.5 11 6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    camera: '<path class="f" d="M3.5 8.5h3.5l1.5-2.5h7l1.5 2.5h3.5V19h-17z"/><circle cx="12" cy="13" r="3.5"/>',
    phone: '<rect class="f" x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/>',
    laptop: '<rect class="f" x="4.5" y="5" width="15" height="10.5" rx="1.5"/><path d="M2.5 19h19"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    copy: '<rect class="f" x="8.5" y="8.5" width="12" height="12" rx="2.5"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
    share: '<circle class="f" cx="6" cy="12" r="2.6"/><circle class="f" cx="17.5" cy="6" r="2.6"/><circle class="f" cx="17.5" cy="18" r="2.6"/><path d="M8.3 10.8l7-3.6M8.3 13.2l7 3.6"/>',
    logout: '<path d="M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h10"/>',
    trash: '<path class="f" d="M6 7h12l-1 13.5H7z"/><path d="M4 7h16M9.5 7V4h5v3M10 11v6M14 11v6"/>',
    sliders: '<path d="M5 6h14M5 12h14M5 18h14"/><circle class="f" cx="9" cy="6" r="2.2"/><circle class="f" cx="15" cy="12" r="2.2"/><circle class="f" cx="8" cy="18" r="2.2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    grid: '<rect class="f" x="4" y="4" width="7" height="7" rx="2"/><rect class="f" x="13" y="4" width="7" height="7" rx="2"/><rect class="f" x="4" y="13" width="7" height="7" rx="2"/><rect class="f" x="13" y="13" width="7" height="7" rx="2"/>',
    download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    hand: '<path class="f" d="M7 13V7a1.5 1.5 0 0 1 3 0v4V5a1.5 1.5 0 0 1 3 0v6V6a1.5 1.5 0 0 1 3 0v7l1-2a1.6 1.6 0 0 1 2.8 1.5L17 18a5 5 0 0 1-4.5 3h-1A4.5 4.5 0 0 1 7 16.5z"/>',
    wave: '<path d="M2.5 9c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 3-1.5M2.5 15c2 0 2-1.5 4-1.5s2 1.5 4 1.5 2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 3-1.5"/>',
    rainbow: '<path d="M3 17.5a9 9 0 0 1 18 0M6.5 17.5a5.5 5.5 0 0 1 11 0M10 17.5a2 2 0 0 1 4 0"/>',
    plane: '<path class="f" d="M12 2.5c1 0 1.5 1 1.5 2V9l7 4.5v2l-7-2V18l2.5 2v1.5L12 20.5l-4 1V20l2.5-2v-4.5l-7 2v-2l7-4.5V4.5c0-1 .5-2 1.5-2z"/>',
    ghost: '<path class="f" d="M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.3-1.8-2.4 1.8-2.3-1.8-2.3 1.8-2.4-1.8z"/><circle class="d" cx="9.5" cy="11" r="1.2"/><circle class="d" cx="14.5" cy="11" r="1.2"/>',
    robot: '<rect class="f" x="5" y="7.5" width="14" height="11" rx="3"/><path d="M12 7.5V4M9 18.5v2M15 18.5v2M3 12v3M21 12v3"/><circle class="d" cx="9.5" cy="12.5" r="1.3"/><circle class="d" cx="14.5" cy="12.5" r="1.3"/>',
    cake: '<rect class="f" x="4" y="11" width="16" height="9.5" rx="2"/><path d="M4 15c2 0 2 1.5 4 1.5s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5M8 11V8M12 11V8M16 11V8"/>',
    balloon: '<path class="f" d="M12 3a6 6 0 0 1 6 6.5c0 3.5-3 6.5-6 6.5s-6-3-6-6.5A6 6 0 0 1 12 3z"/><path d="M11 17.5h2M12 17.5c0 2-2 2.5-1 4"/>',
    pizza: '<path class="f" d="M4 6c5-2.5 11-2.5 16 0L12 21z"/><circle class="d" cx="10" cy="9.5" r="1.2"/><circle class="d" cx="14" cy="12" r="1.2"/><circle class="d" cx="11.5" cy="14.5" r="1"/>',
    cup: '<path class="f" d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z"/><path d="M16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 3.5c-.8 1 .8 2 0 3M12 3.5c-.8 1 .8 2 0 3"/>',
    leaf: '<path class="f" d="M5 19c0-8 5-13.5 14-14 0 8.5-5.5 14-14 14z"/><path d="M5 19l8-8"/>',
    ball: '<circle class="f" cx="12" cy="12" r="8.5"/><path d="M12 8.5l3.2 2.3-1.2 3.7h-4l-1.2-3.7zM12 8.5V3.5M15.2 10.8l4.6-1.5M14 14.5l2.8 4M10 14.5l-2.8 4M8.8 10.8L4.2 9.3"/>',
    swap: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>',
    mic: '<rect class="f" x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6"/>',
    headset: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect class="f" x="3.5" y="14" width="4" height="6.5" rx="1.5"/><rect class="f" x="16.5" y="14" width="4" height="6.5" rx="1.5"/>',
    film: '<rect class="f" x="3.5" y="9" width="17" height="11" rx="2"/><path d="M3.5 9l16-4.5.6 2.2M8 7.5l2.5 2M13 6l2.5 2.5"/>',
    circle: '<circle class="f" cx="12" cy="12" r="8"/>',
    square: '<rect class="f" x="4.5" y="4.5" width="15" height="15" rx="3"/>',
    clover: '<circle class="f" cx="9" cy="9" r="3.5"/><circle class="f" cx="15" cy="9" r="3.5"/><circle class="f" cx="9" cy="15" r="3.5"/><circle class="f" cx="15" cy="15" r="3.5"/><path d="M12 12l5 9"/>',
    hundred: '<path d="M4 7l2-1v11M9.5 9.5a2.5 3.5 0 1 0 5 0 2.5 3.5 0 1 0-5 0zM15.5 9.5a2.5 3.5 0 1 0 5 0 2.5 3.5 0 1 0-5 0M4 20h16"/>',
    sword: '<path class="f" d="M14.5 3.5H20v5.5L10 19l-5.5-5.5z"/><path d="M6.5 15.5l-3 3 2 2 3-3M8 12l4 4"/>',
    alien: '<path class="f" d="M12 3c4.5 0 7.5 3.2 7.5 7.5 0 5-4.3 10.5-7.5 10.5S4.5 15.5 4.5 10.5C4.5 6.2 7.5 3 12 3z"/><path class="d" d="M7 11.5c1.5-.3 3 .6 3.5 2.2-1.5.3-3-.6-3.5-2.2zM17 11.5c-1.5-.3-3 .6-3.5 2.2 1.5.3 3-.6 3.5-2.2z"/>',
    tree: '<path class="f" d="M12 3l6 8h-3l4 6H5l4-6H6z"/><path d="M12 17v4"/>',
    flower: '<circle class="f" cx="12" cy="7" r="3"/><circle class="f" cx="7" cy="11" r="3"/><circle class="f" cx="17" cy="11" r="3"/><circle class="f" cx="9" cy="16" r="3"/><circle class="f" cx="15" cy="16" r="3"/><circle class="d" cx="12" cy="12" r="2"/>',
    paw: '<ellipse class="f" cx="12" cy="16" rx="4.5" ry="3.8"/><circle class="f" cx="6" cy="10.5" r="2"/><circle class="f" cx="9.5" cy="6.5" r="2"/><circle class="f" cx="14.5" cy="6.5" r="2"/><circle class="f" cx="18" cy="10.5" r="2"/>',
    fish: '<path class="f" d="M3 12c3-4.5 7-6 11-6 3 0 5 2.5 6 6-1 3.5-3 6-6 6-4 0-8-1.5-11-6z"/><path d="M3 12L1.5 8M3 12l-1.5 4"/><circle class="d" cx="15.5" cy="10.5" r="1"/>',
    bee: '<ellipse class="f" cx="12" cy="14" rx="5.5" ry="6.5"/><path d="M6.8 12h10.4M6.8 16h10.4M9.5 7.5C7 5 4 5.5 4.5 8s3.5 3 5 1.5M14.5 7.5C17 5 20 5.5 19.5 8s-3.5 3-5 1.5"/>',
    music2: '<path d="M9 18V6l10-2v12"/><circle class="f" cx="6.5" cy="18" r="2.5"/><circle class="f" cx="16.5" cy="16" r="2.5"/>',
    letters: '<rect class="f" x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M7 8.5l2 7 3-5 3 5 2-7"/>',
    connect: '<rect class="f" x="3" y="4.5" width="18" height="15.5" rx="3"/><circle cx="8" cy="9.5" r="1.8"/><circle cx="12" cy="9.5" r="1.8"/><circle class="d" cx="16" cy="9.5" r="1.8"/><circle class="d" cx="8" cy="15" r="1.8"/><circle class="d" cx="12" cy="15" r="1.8"/><circle cx="16" cy="15" r="1.8"/>',
    sudoku: '<rect class="f" x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/>',
    wall: '<rect class="f" x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9.7h18M3 14.3h18M9 5v4.7M15 9.7v4.6M9 14.3V19"/>',
    joker: '<path class="f" d="M4 8l4 2 4-6 4 6 4-2-2 10H6z"/><circle class="d" cx="4" cy="7.5" r="1.4"/><circle class="d" cx="12" cy="3.5" r="1.4"/><circle class="d" cx="20" cy="7.5" r="1.4"/>',
    blocks: '<rect class="f" x="3.5" y="12.5" width="8" height="8" rx="1.8"/><rect class="f" x="12.5" y="12.5" width="8" height="8" rx="1.8"/><rect class="f" x="12.5" y="3.5" width="8" height="8" rx="1.8"/><path d="M5 5.5l2.5 2.5M8.5 4.5v2M4 9h2"/>',
  };

  /* Emoji → Icon. Unbekannte Emojis bekommen "sparkle". */
  const MAP_SRC = {
    gear: '⚙ 🔧 🛠 🔩', globe: '🌐 🌍 🌎 🌏 🗺', user: '👤 🧑 👨 👩 🙋 🧍', users: '👥 👪 🫂 👫 👬 👭',
    palette: '🎨 🖌 🖍', sound: '🔊 🔉 🔈 📢 📣', mute: '🔇', lock: '🔐 🔒', unlock: '🔓', key: '🔑 🗝',
    pencil: '✏ ✍ 📝 🖊 🖋', close: '❌ ✖ ❎', check: '✅ ✔ ☑ 🆗', plus: '➕', minus: '➖',
    refresh: '🔄 🔁 🔃 ♻', doc: '📄 📃 📋 📑 🧾 📜', search: '🔍 🔎', dice: '🎲', trophy: '🏆',
    crown: '👑 🤴 👸', star: '⭐ 🌟 🌠 💫 ⚝', sparkle: '✨ ❇ ✳ 🎆 🎇', heart: '❤ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💖 💗 💓 💞 💕 💘 💝 🩷 🩵 🩶 💟 ❣ 🫶 🥰',
    fire: '🔥 🌶', bolt: '⚡ 🌩', rocket: '🚀 🛸 🛰', gift: '🎁 🎀', bell: '🔔 🛎', belloff: '🔕',
    mail: '✉ 📧 📨 📩 💌', chat: '💬 🗨 🗯 💭', inbox: '📬 📭 📥 📮 📫 📪', eye: '👀 👁 🧐',
    warning: '⚠ 🚨 ☢ ☣', ban: '🚫 ⛔ 🛑 ⊘', books: '📚 🗂 📁 📂', bulb: '💡 🔦 🕯', ballot: '🗳 🗃',
    tap: '👆 ☝ 👇 👈 🫵', timer: '⏱ ⏲', target: '🎯', party: '🎉 🎊 🥳 🪅', cards: '🃏 🎴',
    spy: '🕵 🥸', sun: '☀ 🌞 🌅 🌄 🌤 ⛅', moon: '🌙 🌛 🌜 🌚 🌝 🌑 🌒 🌓 🌔 🌕 🌖 🌗 🌘',
    home: '🏠 🏡 🏘', back: '⬅ ◀ 🔙', next: '➡ ▶ 👉 ⏩ ⏭', play: '⏯', pause: '⏸ ⏹',
    coins: '🪙 💴 💵 💶 💷 💸 💲', bag: '💰 💼 👛', gamepad: '🎮 🕹 👾', puzzle: '🧩',
    music: '🎵 🎶 🎼 🎹 🎸 🎺 🎻 🥁 🎷 🪕', wrench: '🪛 ⚒ 🔨 ⛏ 🪚', calendar: '📅 📆 🗓',
    smile: '😀 😃 😄 😁 😆 🙂 😊 😉 😇 😋 😛 😜 🤪 😝 🤗 🤭 😌 😎 🤓 🤠 😏 🙃 😅 😂 🤣 🤩 😍 😘 😗 😙 😚 🫡 🤑',
    sad: '😢 😭 😞 😔 😟 😕 🙁 ☹ 😣 😖 😫 😩 🥺 😓 😥 😰 😨 😱 😬 😳 🤯 😵 🥴 😐 😑 😶 🫤 🤐 😮 😯 😲 😦 😧 🥱 😴 😪 🤤 😷 🤒 🤕 🤢 🤮 🥵 🥶 🙄 😒 🤔 🤨 🫠',
    devil: '😈 👿 😡 😠 🤬 😤 👹 👺', skull: '💀 ☠', bomb: '💣 🧨', gem: '💎 💍 🔷 🔶 🔹 🔸',
    cherry: '🍒 🍓 🍎 🍏 🍐 🍊 🍋 🍌 🍉 🍇 🫐 🍈 🍑 🥭 🍍 🥥 🥝 🍅',
    horse: '🐎 🏇 🐴', chicken: '🐔 🐓 🐤 🐣 🐥 🐦 🐧 🦆 🦅 🦉 🦜 🦢 🦩 🦚 🕊',
    castle: '🏰 🏯 🗼 🏛 🏟 🗽', wheel: '🎡 🎠 🎢 🛞', wand: '🪄 🧙 🧚', shield: '🛡 🔰',
    flag: '🏁 🚩 🏳 🏴 🎌', car: '🚗 🏎 🚕 🚙 🚓 🚑 🚒 🚐 🛻 🚚 🚛 🚜 🏍 🛵 🚲 🛴 🚌 🚎 🚂 🚆 🚇 🚊 🚠',
    chart: '📈 📉 📊 💹', hourglass: '⏳ ⌛', clock: '⏰ 🕰 ⌚ 🕐 🕑 🕒 🕓 🕔 🕕 🕖 🕗 🕘 🕙 🕚 🕛',
    info: 'ℹ 🛈', question: '❓ ❔ ⁉', exclaim: '❗ ❕ ‼', thumb: '👍 👌 🤙 🤘 ✌ 🤞 🤟 👏 🙌 🤝 🙏 💪 👊 ✊ 🤜 🤛 👎',
    medal: '🥇 🥈 🥉 🏅 🎖', ticket: '🎟 🎫', crystal: '🔮 🧿 🪬', book: '📖 📕 📗 📘 📙 📓 📔 📒',
    brain: '🧠', ship: '🚢 ⛵ 🛥 🚤 ⛴ 🛳 🚣', anchor: '⚓', pawn: '♟ ♙ ♞ ♜ ♝ ♛ ♚', snow: '❄ ☃ ⛄ 🌨',
    cloud: '☁ 🌥 🌦 🌧 ⛈ 🌫 🌪 🌬 ☔ 💧 💦', map: '🧭', pin: '📍 📌', camera: '📷 📸 🎥 📹',
    phone: '📱 📲 ☎ 📞', laptop: '💻 🖥 ⌨ 🖱 🖨 📺 📻', link: '🔗', copy: '📎', share: '📤',
    logout: '🚪', trash: '🗑', sliders: '🎚 🎛', menu: '☰', download: '📦 📥', hand: '👋 ✋ 🤚 🖐 🖖',
    wave: '🌊', rainbow: '🌈', plane: '✈ 🛩 🛫 🛬 🚁 🪂', ghost: '👻', robot: '🤖', cake: '🎂 🍰 🧁 🍪 🍩 🍫 🍬 🍭 🍮 🍦 🍧 🍨',
    balloon: '🎈', pizza: '🍕 🍔 🌭 🍟 🌮 🌯 🥙 🥪 🍗 🍖 🥩 🥓 🍳 🥚 🧇 🥞 🍞 🥐 🥖 🥨 🧀 🍣 🍜 🍝 🍱 🍛 🍿 🥗',
    cup: '☕ 🍵 🧋 🥤 🍺 🍻 🍷 🍸 🍹 🥂 🍾 🫖 🧃', leaf: '🌿 🌱 ☘ 🍃 🍂 🍁 🌾 🪴 🎍', ball: '⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🥏 🎱 🏓 🏸 🏒 🏑 🥍 🏏 ⛳ 🥅',
    swap: '🔀 ↔ ⇄', mic: '🎤 🎙', headset: '🎧', film: '🎬 🎞 🍿', circle: '⭕ 🔴 🟠 🟡 🟢 🔵 🟣 🟤 ⚫ ⚪ 🔘',
    square: '🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛ ⬜', clover: '🍀', hundred: '💯', sword: '⚔ 🗡 🏹 🔪',
    alien: '👽', wall: '🧱 🏗', letters: '🔤 🔠 🔡 🅰 🆎', connect: '🔵🔴', sudoku: '🔢 #⃣', tree: '🌳 🌲 🌴 🌵 🎄', flower: '🌸 🌺 🌻 🌼 🌷 🌹 🥀 💐 🪻 🏵', paw: '🐾',
    fish: '🐟 🐠 🐡 🐬 🐳 🐋 🦈 🐙 🦑 🦐 🦀', bee: '🐝 🐞 🦋 🐛 🐜 🪲 🦗 🕷', joker: '🎭 🤡 🎪',
    medal2: '', sword2: '',
  };
  const EMOJI_ICON = Object.create(null);
  Object.keys(MAP_SRC).forEach(name => {
    if (!I[name]) return;
    MAP_SRC[name].split(/\s+/).filter(Boolean).forEach(e => { EMOJI_ICON[e] = name; });
  });

  const NS = 'http://www.w3.org/2000/svg';
  function iconSvg(name, cls) {
    const body = I[name] || I.sparkle;
    return '<svg class="ic ic-' + (I[name] ? name : 'sparkle') + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + body + '</svg>';
  }

  /* =====================================================================
     Avatare (viewBox 64×64) – Cartoon-Köpfe mit dicker Outline.
     Jeder Avatar hat ein Stellvertreter-Emoji (interner Wert, kompatibel
     mit DB-Tabelle "avatars" + Online-Räumen) und die DB-ID aus SETUP_COMPLETE.sql.
     ===================================================================== */
  const K = '#150f2b';
  const st = 'stroke="' + K + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"';
  const eye = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r || 3.3}" fill="${K}"/><circle cx="${x + 1.1}" cy="${y - 1.2}" r="1.1" fill="#fff"/>`;
  const eyes = (y, dx, r) => eye(32 - (dx || 8), y, r) + eye(32 + (dx || 8), y, r);
  const cheeks = (y, dx, c) => `<ellipse cx="${32 - (dx || 13)}" cy="${y}" rx="3.6" ry="2.3" fill="${c || '#ff7aa8'}" opacity=".55"/><ellipse cx="${32 + (dx || 13)}" cy="${y}" rx="3.6" ry="2.3" fill="${c || '#ff7aa8'}" opacity=".55"/>`;
  const smile = (y, w) => `<path d="M${32 - (w || 5)} ${y}q${w || 5} ${(w || 5) * .8} ${(w || 5) * 2} 0" fill="none" ${st} stroke-width="2.6"/>`;
  const bg = c => `<circle cx="32" cy="32" r="31" fill="${c}"/>`;

  const AV = [
    { key: 'fox', emoji: '🦊', id: 'fox', name: 'Fuchs', bg: '#ffe2c2', draw: () =>
      `<path d="M11 28L14 8l14 11q4-1.5 8 0L50 8l3 20q2 20-21 26Q9 48 11 28z" fill="#ff8f3d" ${st}/><path d="M17 14l2 9 6-4z" fill="#fff1df"/><path d="M47 14l-2 9-6-4z" fill="#fff1df"/>` +
      `<path d="M18 36q14-8 28 0-4 15-14 17-10-2-14-17z" fill="#fff7ea"/>` + eyes(32, 9) + `<ellipse cx="32" cy="42" rx="3.4" ry="2.6" fill="${K}"/>` + smile(46, 3) },
    { key: 'panda', emoji: '🐼', id: 'panda', name: 'Panda', bg: '#d8f5e6', draw: () =>
      `<circle cx="15" cy="17" r="7.5" fill="#2a2440" ${st}/><circle cx="49" cy="17" r="7.5" fill="#2a2440" ${st}/><circle cx="32" cy="35" r="20.5" fill="#fff" ${st}/>` +
      `<ellipse cx="23.5" cy="33" rx="5.5" ry="7" transform="rotate(25 23.5 33)" fill="#2a2440"/><ellipse cx="40.5" cy="33" rx="5.5" ry="7" transform="rotate(-25 40.5 33)" fill="#2a2440"/>` +
      `<circle cx="24.5" cy="32" r="2.2" fill="#fff"/><circle cx="39.5" cy="32" r="2.2" fill="#fff"/><ellipse cx="32" cy="41" rx="3.4" ry="2.4" fill="${K}"/>` + smile(45, 3) + cheeks(42, 14) },
    { key: 'frog', emoji: '🐸', id: 'frog', name: 'Frosch', bg: '#dcf7c9', draw: () =>
      `<circle cx="20" cy="22" r="8.5" fill="#3ddc84" ${st}/><circle cx="44" cy="22" r="8.5" fill="#3ddc84" ${st}/><ellipse cx="32" cy="38" rx="23" ry="16" fill="#3ddc84" ${st}/>` +
      `<circle cx="20" cy="22" r="5" fill="#fff"/><circle cx="44" cy="22" r="5" fill="#fff"/>` + eye(20, 22, 2.8) + eye(44, 22, 2.8) +
      `<path d="M20 40q12 9 24 0" fill="none" ${st}/>` + cheeks(41, 15) },
    { key: 'cat', emoji: '🐱', id: 'animal-cat', name: 'Katze', bg: '#e8e2ff', draw: () =>
      `<path d="M12 30L13 9l13 10h12L51 9l1 21q0 22-20 22T12 30z" fill="#b9a6e8" ${st}/><path d="M17 15l1 8 5-4z" fill="#ffb3cf"/><path d="M47 15l-1 8-5-4z" fill="#ffb3cf"/>` +
      eyes(32, 9) + `<path d="M29.5 38h5l-2.5 3z" fill="#ff7aa8" ${st} stroke-width="2"/><path d="M32 41v2M28 44q4 3 8 0" fill="none" ${st} stroke-width="2.4"/>` +
      `<path d="M8 36h9M9 41l8-2M56 36h-9M55 41l-8-2" ${st} stroke-width="2"/>` },
    { key: 'dog', emoji: '🐶', id: 'animal-dog', name: 'Hund', bg: '#fff0cc', draw: () =>
      `<ellipse cx="32" cy="34" rx="19" ry="19" fill="#d9a066" ${st}/><path d="M14 18q-7 2-6 14 1 9 7 10 3-11 3-21z" fill="#8a5a33" ${st}/><path d="M50 18q7 2 6 14-1 9-7 10-3-11-3-21z" fill="#8a5a33" ${st}/>` +
      `<ellipse cx="32" cy="42" rx="10" ry="8" fill="#f3d6b0"/>` + eyes(31, 8) + `<ellipse cx="32" cy="38.5" rx="3.6" ry="2.7" fill="${K}"/><path d="M28 44q4 3 8 0" fill="none" ${st} stroke-width="2.4"/><path d="M33 45v3.5q0 2.5-2 2.5" fill="#ff7aa8" stroke="${K}" stroke-width="2"/>` },
    { key: 'bear', emoji: '🐻', id: 'animal-bear', name: 'Bär', bg: '#f6e1cf', draw: () =>
      `<circle cx="15" cy="17" r="7.5" fill="#a8673a" ${st}/><circle cx="49" cy="17" r="7.5" fill="#a8673a" ${st}/><circle cx="15" cy="17" r="3.4" fill="#e8b98c"/><circle cx="49" cy="17" r="3.4" fill="#e8b98c"/>` +
      `<circle cx="32" cy="35" r="20.5" fill="#a8673a" ${st}/><ellipse cx="32" cy="42" rx="9.5" ry="7.5" fill="#e8b98c"/>` + eyes(31, 8.5) + `<ellipse cx="32" cy="39" rx="3.6" ry="2.6" fill="${K}"/>` + smile(44, 3) },
    { key: 'rabbit', emoji: '🐰', id: 'animal-rabbit', name: 'Hase', bg: '#ffe1ee', draw: () =>
      `<ellipse cx="23" cy="15" rx="5.5" ry="13" fill="#fff" ${st}/><ellipse cx="41" cy="15" rx="5.5" ry="13" fill="#fff" ${st}/><ellipse cx="23" cy="15" rx="2.4" ry="8.5" fill="#ffb3cf"/><ellipse cx="41" cy="15" rx="2.4" ry="8.5" fill="#ffb3cf"/>` +
      `<circle cx="32" cy="38" r="17.5" fill="#fff" ${st}/>` + eyes(35, 7) + `<path d="M30 41h4l-2 2.4z" fill="#ff7aa8" stroke="${K}" stroke-width="2"/><path d="M30 46h4v3.5h-4z" fill="#fff" ${st} stroke-width="2"/>` + cheeks(43, 11) },
    { key: 'tiger', emoji: '🐯', id: 'tiger', name: 'Tiger', bg: '#fff1c9', draw: () =>
      `<circle cx="15" cy="18" r="6.5" fill="#ff9f2e" ${st}/><circle cx="49" cy="18" r="6.5" fill="#ff9f2e" ${st}/><circle cx="32" cy="35" r="20.5" fill="#ff9f2e" ${st}/>` +
      `<path d="M27 15l2 7M32 14v8M37 15l-2 7M12.5 33h6M12.5 39l6-2M51.5 33h-6M51.5 39l-6-2" ${st} stroke-width="2.6"/>` +
      `<ellipse cx="32" cy="43" rx="10" ry="7.5" fill="#fff7ea"/>` + eyes(31, 8.5) + `<path d="M29 39h6l-3 3z" fill="${K}" ${st} stroke-width="2"/>` + smile(46, 3) },
    { key: 'lion', emoji: '🦁', id: 'lion', name: 'Löwe', bg: '#ffeab8', draw: () =>
      `<path d="M32 5l6 5 7-2 2 7 7 2-1 7 5 6-5 6 1 7-7 2-2 7-7-2-6 5-6-5-7 2-2-7-7-2 1-7-5-6 5-6-1-7 7-2 2-7 7 2z" fill="#d9762a" ${st}/>` +
      `<circle cx="32" cy="33" r="15.5" fill="#ffc94a" ${st}/>` + eyes(30, 6.5, 3) + `<path d="M29 36h6l-3 3z" fill="${K}" ${st} stroke-width="2"/>` + smile(42, 3) + cheeks(38, 10) },
    { key: 'penguin', emoji: '🐧', id: 'penguin', name: 'Pinguin', bg: '#d8ecff', draw: () =>
      `<ellipse cx="32" cy="34" rx="20" ry="21" fill="#2d3561" ${st}/><path d="M32 22c7-6 15-1 14 8-1 9-6 16-14 16s-13-7-14-16c-1-9 7-14 14-8z" fill="#fff"/>` +
      eyes(31, 6.5, 3) + `<path d="M27 37l5 5 5-5z" fill="#ffb03f" ${st} stroke-width="2.4"/>` + cheeks(40, 11) },
    { key: 'owl', emoji: '🦉', id: 'animal-owl', name: 'Eule', bg: '#efe3d2', draw: () =>
      `<path d="M14 12l8 7h20l8-7 1 22q0 20-19 20T13 34z" fill="#8a5a33" ${st}/><circle cx="24" cy="31" r="8.5" fill="#fff7ea" ${st}/><circle cx="40" cy="31" r="8.5" fill="#fff7ea" ${st}/>` +
      eye(24, 31, 3.8) + eye(40, 31, 3.8) + `<path d="M29.5 39l2.5 5 2.5-5z" fill="#ffb03f" ${st} stroke-width="2.2"/><path d="M22 47q4 2 8 0M34 47q4 2 8 0" fill="none" stroke="#e8b98c" stroke-width="2.4" stroke-linecap="round"/>` },
    { key: 'octopus', emoji: '🐙', id: 'octopus', name: 'Oktopus', bg: '#ffd9ec', draw: () =>
      `<path d="M14 34c0-14 8-24 18-24s18 10 18 24c0 4 6 6 6 11-4 2-8-1-10-3 0 5 3 9 1 12-4 0-6-4-7-8-1 5-3 9-8 9s-7-4-8-9c-1 4-3 8-7 8-2-3 1-7 1-12-2 2-6 5-10 3 0-5 6-7 6-11z" fill="#ff6fb0" ${st}/>` +
      eyes(29, 7.5) + smile(37, 4) + cheeks(34, 13, '#fff') },
    { key: 'unicorn', emoji: '🦄', id: 'unicorn', name: 'Einhorn', bg: '#f0e1ff', draw: () =>
      `<path d="M32 3l4.5 15h-9z" fill="#ffd23f" ${st}/><path d="M29 8l6 2M28.5 12l7 2" stroke="${K}" stroke-width="1.8"/>` +
      `<path d="M14 24q-2-10 6-12l4 6M50 24q2-10-6-12l-4 6" fill="#fff" ${st}/><circle cx="32" cy="35" r="19.5" fill="#fff" ${st}/>` +
      `<path d="M15 26c3-8 9-11 17-10-8 3-11 8-12 16-2-1-4-3-5-6z" fill="#c78bff" ${st} stroke-width="2.6"/><path d="M18 34c0-6 3-10 8-12" fill="none" stroke="#ff7aa8" stroke-width="3" stroke-linecap="round"/>` +
      eyes(34, 7.5) + smile(43, 4) + cheeks(40, 12) },
    { key: 'dragon', emoji: '🐲', id: 'dragon', name: 'Drache', bg: '#d4f6ee', draw: () =>
      `<path d="M18 16L13 5l11 7M46 16l5-11-11 7" fill="#ffd23f" ${st}/><path d="M10 34c0-13 9-21 22-21s22 8 22 21-9 20-22 20-22-7-22-20z" fill="#2ec4a0" ${st}/>` +
      `<path d="M22 13l3-6 3 5 4-6 4 6 3-5 3 6" fill="#ff8f3d" ${st} stroke-width="2.4"/><ellipse cx="32" cy="43" rx="12" ry="7.5" fill="#9ef0d8" ${st} stroke-width="2.4"/>` +
      `<circle cx="28" cy="42" r="1.6" fill="${K}"/><circle cx="36" cy="42" r="1.6" fill="${K}"/>` + eyes(29, 9.5) },
    { key: 'ghost', emoji: '👻', id: 'ghost', name: 'Geist', bg: '#e3e8ff', draw: () =>
      `<path d="M13 54V29C13 17 21 9 32 9s19 8 19 20v25l-5-4-5 4-5-4-4 4-5-4-5 4-5-4z" fill="#fff" ${st}/>` +
      `<ellipse cx="25" cy="29" rx="3.5" ry="5" fill="${K}"/><ellipse cx="39" cy="29" rx="3.5" ry="5" fill="${K}"/><ellipse cx="32" cy="40" rx="3.5" ry="4" fill="${K}"/>` + cheeks(36, 12) },
    { key: 'robot', emoji: '🤖', id: 'robot', name: 'Roboter', bg: '#dceaf5', draw: () =>
      `<path d="M32 7v8" ${st}/><circle cx="32" cy="7" r="3.5" fill="#ff4d5e" ${st} stroke-width="2.4"/><rect x="8" y="27" width="6" height="12" rx="2.5" fill="#8c9bb5" ${st}/><rect x="50" y="27" width="6" height="12" rx="2.5" fill="#8c9bb5" ${st}/>` +
      `<rect x="13" y="15" width="38" height="36" rx="10" fill="#b8c6dc" ${st}/><rect x="18" y="22" width="28" height="15" rx="5" fill="#2a2440" ${st} stroke-width="2.4"/>` +
      `<circle cx="25" cy="29.5" r="3.4" fill="#3ddc84"/><circle cx="39" cy="29.5" r="3.4" fill="#3ddc84"/><path d="M24 44h16" ${st} stroke-width="2.6"/><path d="M28 44v-2M32 44v-2M36 44v-2" ${st} stroke-width="2"/>` },
    { key: 'alien', emoji: '👽', id: 'alien', name: 'Alien', bg: '#e2f8c9', draw: () =>
      `<path d="M22 12L17 5M42 12l5-7" ${st}/><circle cx="17" cy="5" r="3" fill="#3ddc84" ${st} stroke-width="2.2"/><circle cx="47" cy="5" r="3" fill="#3ddc84" ${st} stroke-width="2.2"/>` +
      `<path d="M32 10c12 0 20 8 20 19 0 13-11 25-20 25S12 42 12 29c0-11 8-19 20-19z" fill="#7be36a" ${st}/>` +
      `<path d="M17 28c5-1 10 2 11 8-5 1-10-2-11-8zM47 28c-5-1-10 2-11 8 5 1 10-2 11-8z" fill="${K}"/><circle cx="22.5" cy="31" r="1.4" fill="#fff"/><circle cx="41.5" cy="31" r="1.4" fill="#fff"/>` + smile(45, 3) },
    { key: 'monkey', emoji: '🐵', id: 'monkey', name: 'Affe', bg: '#ffe8cf', draw: () =>
      `<circle cx="11" cy="33" r="7.5" fill="#8a5a33" ${st}/><circle cx="53" cy="33" r="7.5" fill="#8a5a33" ${st}/><circle cx="11" cy="33" r="3.5" fill="#f3c99a"/><circle cx="53" cy="33" r="3.5" fill="#f3c99a"/>` +
      `<circle cx="32" cy="32" r="21" fill="#8a5a33" ${st}/><path d="M32 24c3-5 13-5 13 4 0 3-1 5-2 6 4 2 5 6 4 9-2 6-8 8-15 8s-13-2-15-8c-1-3 0-7 4-9-1-1-2-3-2-6 0-9 10-9 13-4z" fill="#f3c99a"/>` +
      eyes(29, 6.5, 3) + `<circle cx="30" cy="38" r="1.2" fill="${K}"/><circle cx="34" cy="38" r="1.2" fill="${K}"/>` + smile(43, 5) },
    { key: 'koala', emoji: '🐨', id: 'animal-koala', name: 'Koala', bg: '#e0e7f0', draw: () =>
      `<circle cx="13" cy="22" r="10" fill="#a3aec2" ${st}/><circle cx="51" cy="22" r="10" fill="#a3aec2" ${st}/><circle cx="13" cy="22" r="5" fill="#f2d5e3"/><circle cx="51" cy="22" r="5" fill="#f2d5e3"/>` +
      `<circle cx="32" cy="35" r="19" fill="#a3aec2" ${st}/>` + eyes(32, 9, 3) + `<ellipse cx="32" cy="40" rx="5.5" ry="7" fill="#2a2440" ${st} stroke-width="2"/>` + cheeks(43, 13) },
    { key: 'bee', emoji: '🐝', id: 'bee', name: 'Biene', bg: '#fff5c2', draw: () =>
      `<ellipse cx="17" cy="17" rx="8" ry="6" fill="#dff3ff" ${st} transform="rotate(-25 17 17)"/><ellipse cx="47" cy="17" rx="8" ry="6" fill="#dff3ff" ${st} transform="rotate(25 47 17)"/>` +
      `<circle cx="32" cy="35" r="20" fill="#ffd23f" ${st}/><path d="M15.5 45q16.5 6 33 0M21 51.5q11 3.5 22 0" fill="none" stroke="${K}" stroke-width="4.5"/>` +
      `<path d="M26 16l-3-8M38 16l3-8" ${st} stroke-width="2.4"/>` + eyes(31, 7.5) + smile(37, 3) + cheeks(36, 13) },
    { key: 'mouse', emoji: '🐭', id: 'animal-mouse', name: 'Maus', bg: '#efe6f5', draw: () =>
      `<circle cx="15" cy="18" r="10" fill="#b8b2c8" ${st}/><circle cx="49" cy="18" r="10" fill="#b8b2c8" ${st}/><circle cx="15" cy="18" r="5.5" fill="#ffb3cf"/><circle cx="49" cy="18" r="5.5" fill="#ffb3cf"/>` +
      `<path d="M14 34c0-10 8-16 18-16s18 6 18 16-9 18-18 18-18-8-18-18z" fill="#b8b2c8" ${st}/>` + eyes(32, 8) + `<circle cx="32" cy="42" r="3" fill="#ff7aa8" ${st} stroke-width="2"/>` +
      `<path d="M9 38l12 1M10 44l11-3M55 38l-12 1M54 44l-11-3" ${st} stroke-width="1.8"/>` },
    { key: 'wolf', emoji: '🐺', id: 'wolf', name: 'Wolf', bg: '#dde4f2', draw: () =>
      `<path d="M11 30L15 6l13 13h8L49 6l4 24q1 22-21 24-22-2-21-24z" fill="#7d89a8" ${st}/><path d="M18 13l1 8 5-4zM46 13l-1 8-5-4z" fill="#d4dbea"/>` +
      `<path d="M20 38q12-9 24 0-3 14-12 15-9-1-12-15z" fill="#e4e9f3"/>` + `<path d="M19 30l7 2M45 30l-7 2" ${st} stroke-width="2.2"/>` + eyes(33, 8.5, 3) +
      `<ellipse cx="32" cy="42" rx="3.4" ry="2.6" fill="${K}"/>` + smile(46, 3) },
    { key: 'smile', emoji: '😀', id: 'smile-happy', name: 'Fröhlich', bg: '#ffe9f2', draw: () =>
      `<circle cx="32" cy="33" r="21" fill="#ffd23f" ${st}/>` + eyes(28, 8, 3.4) + `<path d="M21 37q11 13 22 0z" fill="#fff" ${st}/>` + cheeks(37, 14) },
    { key: 'cool', emoji: '😎', id: 'smile-cool', name: 'Cool', bg: '#dff1ff', draw: () =>
      `<circle cx="32" cy="33" r="21" fill="#ffd23f" ${st}/><path d="M13 27h38" ${st}/><path d="M15 27h14v4q0 6-7 6t-7-6zM35 27h14v4q0 6-7 6t-7-6z" fill="#2a2440" ${st} stroke-width="2.4"/>` +
      `<path d="M18 29l4-1" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><path d="M24 43q8 6 16 0" fill="none" ${st}/>` },
    { key: 'star', emoji: '⭐', id: 'object-star', name: 'Stern', bg: '#fff3c4', draw: () =>
      `<path d="M32 6l7.6 15.6 17.2 2.4-12.5 12 3 17L32 44.8 16.7 53l3-17L7.2 24l17.2-2.4z" fill="#ffd23f" ${st}/>` + eyes(31, 6.5, 3) + smile(38, 3.5) + cheeks(36, 11) },
    { key: 'rocket', emoji: '🚀', id: 'travel-rocket', name: 'Rakete', bg: '#dbe9ff', draw: () =>
      `<path d="M24 46l-3 10 7-4M40 46l3 10-7-4" fill="#ff8f3d" ${st}/><path d="M22 40l-8 6 1-12 8-4zM42 40l8 6-1-12-8-4z" fill="#ff4d5e" ${st}/>` +
      `<path d="M32 5c9 6 13 16 12 28l-3 13H23l-3-13C19 21 23 11 32 5z" fill="#fff7ea" ${st}/><circle cx="32" cy="25" r="6.5" fill="#3fa7ff" ${st}/>` +
      `<path d="M26 50q6 9 12 0" fill="#ffd23f" ${st} stroke-width="2.4"/>` },
  ];
  const GUEST = { key: 'guest', emoji: '👤', id: '', name: 'Gast', bg: '#e6e2f3', draw: () =>
    `<circle cx="32" cy="25" r="10.5" fill="#9b93bd" ${st}/><path d="M12 54c0-11 9-17 20-17s20 6 20 17z" fill="#9b93bd" ${st}/>` };
  const BY_KEY = Object.create(null), BY_EMOJI = Object.create(null);
  AV.concat([GUEST]).forEach(a => { BY_KEY[a.key] = a; if (a.emoji) BY_EMOJI[a.emoji] = a; });

  // Alte Emoji-Avatare → passender SVG-Avatar (Rest: stabiler Hash)
  const ALIAS = {
    smile: '🙂 😃 😄 😁 😆 😊 😉 😇 🥰 😍 🤩 🥳 😋 😛 😜 🤪 🤗 😂 🤣 😅 ☺ 🙃 😌 😘 🫡 🤭 🌞',
    star: '🌟 💫 ✨ 🌠', rocket: '🛸 🛰 ✈ 🛩',
    cool: '🤓 🤠 🥸 🧐 😏 🕶 🎮 🕹 🎸 🎧 🏆',
    dog: '🐕 🐩 🦮 🐾', cat: '🐈 😺 😸 😻 😼 😽 🙀 😿 😾', tiger: '🐅 🐆 🦓', lion: '🐮 🐄 🦒',
    bear: '🐻‍❄️ 🧸 🦫 🦦 🦥 🐹 🐗 🐷 🐖', rabbit: '🐇 🦘 🌸', fox: '🦝 🐿 🦔 🍊 🔥',
    penguin: '🐦 🐤 🐥 🐣 🐔 🐓 🦆 🦢 🦩 🦚 🦜 🕊 ❄', owl: '🦅 🦇 🌙 📚', octopus: '🦑 🐠 🐟 🐡 🐬 🐳 🐋 🦈 🦐 🦀 🌊',
    unicorn: '🌈 🧚 🦋 💖 🪄 🔮', dragon: '🐉 🦖 🦕 🐊 🦎 🐍 🐢 🌵', ghost: '💀 ☠ 🎃 😱 👾 🫥',
    robot: '🤖 💻 🖥 ⚙ 🦾', alien: '🌌 🪐', monkey: '🙈 🙉 🙊 🦍 🦧 🍌', koala: '🐨', bee: '🐞 🐛 🍯 🌻 🐜',
    mouse: '🐀 🧀', wolf: '🐺 🦬 🐴 🐎', guest: '👤 👥',
  };
  Object.keys(ALIAS).forEach(k => ALIAS[k].split(/\s+/).forEach(e => { if (e && !BY_EMOJI[e]) BY_EMOJI[e] = BY_KEY[k]; }));
  function strip(v) { return String(v || '').replace(/[︎️]/g, '').trim(); }
  function avatarDef(value) {
    const raw = String(value || '').trim();
    if (!raw) return GUEST;
    if (raw.startsWith('av:') && BY_KEY[raw.slice(3)]) return BY_KEY[raw.slice(3)];
    if (BY_KEY[raw]) return BY_KEY[raw];
    const e = BY_EMOJI[raw] || BY_EMOJI[strip(raw)];
    if (e) return e;
    let h = 0; for (const ch of raw) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return AV[h % AV.length];
  }
  /* ---------- Eigene (selbst gemalte) Profilbilder ----------
     Avatar-Wert "custom:<account_id>:<version>" → Bild aus custom_avatars_get().
     Darstellung als <svg class="c-av"> mit <image>, damit alle Größenregeln für
     SVG-Avatare greifen. Daten: Speicher + localStorage (LRU, 16 Einträge). */
  const CUSTOM_RE = /custom:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(\d{1,7})/i;
  const CUSTOM_RE_G = new RegExp(CUSTOM_RE.source, 'gi');
  const CAV_LS = 'spioniroCustomAvatars';
  const cavMem = new Map();      // "id:ver" → data-URL | '' (= nicht verfügbar)
  const cavPending = new Set();
  let cavTimer = 0, cavTries = 0;
  function cavLoadLs() { try { return JSON.parse(localStorage.getItem(CAV_LS) || '[]') || []; } catch (_) { return []; } }
  function cavGet(k) {
    if (cavMem.has(k)) return cavMem.get(k);
    const hit = cavLoadLs().find(e => e && e[0] === k);
    if (hit) { cavMem.set(k, hit[1]); return hit[1]; }
    return undefined;
  }
  function cavPut(k, url) {
    cavMem.set(k, url);
    if (!url) return;
    try {
      const id = k.split(':')[0];
      const list = cavLoadLs().filter(e => e && e[0] !== k && String(e[0]).split(':')[0] !== id);
      list.unshift([k, url]);
      while (list.length) { try { localStorage.setItem(CAV_LS, JSON.stringify(list.slice(0, 16))); break; } catch (_) { list.pop(); if (list.length < 2) break; } }
    } catch (_) {}
  }
  function cavApply(k) {
    const url = cavMem.get(k);
    document.querySelectorAll('svg[data-cav="' + k + '"]').forEach(svg => {
      if (url) { const im = svg.querySelector('image'); if (im) im.setAttribute('href', url); svg.classList.remove('c-av-loading'); }
      else if (url === '') svg.outerHTML = avatarSvg('', (svg.getAttribute('class') || '').split(/\s+/).filter(c => c && !/^c-av(-custom|-loading)?$/.test(c)).join(' '));
    });
  }
  function cavFlush() {
    cavTimer = 0;
    const acc = window.SpioniroAccount;
    if (!acc || typeof acc.fetchCustomAvatars !== 'function') {
      if (cavTries++ < 60) cavTimer = setTimeout(cavFlush, 250); // account.js lädt evtl. später
      return;
    }
    const keys = Array.from(cavPending); cavPending.clear();
    const ids = keys.map(k => k.split(':')[0]);
    acc.fetchCustomAvatars(ids).then(rows => {
      const byId = new Map((rows || []).map(r => [String(r.account_id), r]));
      keys.forEach(k => {
        const r = byId.get(k.split(':')[0]);
        cavPut(k, r ? 'data:' + r.mime + ';base64,' + r.data : ''); // neuere Version vom Server ist ok
        cavApply(k);
      });
    }).catch(() => { keys.forEach(k => cavPending.add(k)); if (cavTries++ < 60) cavTimer = setTimeout(cavFlush, 2000); });
  }
  function cavRequest(k) {
    if (cavGet(k) !== undefined || cavPending.has(k)) return;
    cavPending.add(k);
    if (!cavTimer) cavTimer = setTimeout(cavFlush, 30);
  }
  function customKey(value) { const m = CUSTOM_RE.exec(String(value || '')); return m ? m[1].toLowerCase() + ':' + m[2] : ''; }
  function customSvg(k, cls) {
    const url = cavGet(k);
    if (url === '') return avatarSvg('', cls);
    if (url === undefined) cavRequest(k);
    const cid = 'cav' + Math.random().toString(36).slice(2, 9);
    return '<svg class="c-av c-av-custom' + (url ? '' : ' c-av-loading') + (cls ? ' ' + cls : '') + '" data-cav="' + k + '" viewBox="0 0 64 64" role="img" aria-label="Profilbild" focusable="false">'
      + '<defs><clipPath id="' + cid + '"><circle cx="32" cy="32" r="31"/></clipPath></defs>' + bg('#fff7ea')
      + '<image href="' + (url || '') + '" x="0" y="0" width="64" height="64" preserveAspectRatio="xMidYMid slice" clip-path="url(#' + cid + ')"/></svg>';
  }

  function avatarSvg(value, cls) {
    const ck = customKey(value);
    if (ck) return customSvg(ck, cls);
    const a = avatarDef(value);
    return '<svg class="c-av c-av-' + a.key + (cls ? ' ' + cls : '') + '" viewBox="0 0 64 64" role="img" aria-label="' + a.name + '" focusable="false">' + bg(a.bg) + a.draw() + '</svg>';
  }

  /* =====================================================================
     Emoji-Ersetzer
     ===================================================================== */
  let EMOJI_RE;
  try {
    EMOJI_RE = new RegExp('(?:\\p{Regional_Indicator}{2}|[#*0-9]\\uFE0F?\\u20E3|\\p{Extended_Pictographic}(?:\\uFE0F|\\uFE0E)?(?:[\\u{1F3FB}-\\u{1F3FF}])?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F)?(?:[\\u{1F3FB}-\\u{1F3FF}])?)*)', 'gu');
  } catch (_) { EMOJI_RE = null; }
  // Typografische Zeichen, die als Text bleiben dürfen (Kartenfarben, Pfeile, ©…) – außer mit Emoji-Selektor.
  const KEEP = new Set(['©', '®', '™', '♠', '♣', '♥', '♦', '♤', '♧', '♡', '♢', '↔', '↕', '↖', '↗', '↘', '↙', '↩', '↪', '▪', '▫', '◻', '◼', '◽', '◾', '〰', '〽', '⤴', '⤵', '★', '☆', '✦', '✧', '⌘', '⌫', '⏎', '⇧', '⌥', '⏏', '▶', '◀', '⬅', '⬆', '⬇', '➡']);
  const AVATAR_CLASS = /(^|[\s_-])(avatar|avatars|ava|av|emoji-btn|pemoji|p-emoji|player-emoji|lobby-emoji|me-emoji|vote-emoji|opp-emoji|seat-emoji)([\s_-]|$)|avatar/i;
  const SKIP_TAGS = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|CODE|PRE|CANVAS|IFRAME|TEMPLATE)$/;
  const STRIP_TAGS = /^(OPTION|TITLE|text|tspan|textPath)$/;

  function isEmojiMatch(m) {
    if (!m) return false;
    if (m.length === 1 && KEEP.has(m)) return false;
    if (KEEP.has(m[0]) && m.indexOf('️') < 0 && m.length <= 2) return false;
    return true;
  }
  function hasEmoji(s) {
    if (!EMOJI_RE || !s) return false;
    EMOJI_RE.lastIndex = 0;
    let m; while ((m = EMOJI_RE.exec(s))) { if (isEmojiMatch(m[0])) { EMOJI_RE.lastIndex = 0; return true; } }
    return false;
  }
  function stripEmoji(s) {
    if (!EMOJI_RE) return s;
    return s.replace(EMOJI_RE, m => isEmojiMatch(m) ? '' : m).replace(/^\s+/, '').replace(/\s{2,}/g, ' ');
  }
  function iconNameFor(e) {
    return EMOJI_ICON[e] || EMOJI_ICON[strip(e)] || (e.length > 2 && EMOJI_ICON[strip(e).split('‍')[0]]) || 'sparkle';
  }
  function inAvatarCtx(el) {
    for (let i = 0; el && i < 3; i++, el = el.parentElement) {
      if (el.hasAttribute && (el.hasAttribute('data-avatar'))) return true;
      if (el.hasAttribute && el.hasAttribute('data-icon-ctx')) return false;
      const c = typeof el.className === 'string' ? el.className : (el.getAttribute && el.getAttribute('class')) || '';
      if (c && AVATAR_CLASS.test(c)) return true;
    }
    return false;
  }
  function inSvgOrSkip(el) {
    for (let i = 0; el && i < 40; i++, el = el.parentElement) {
      if (el.nodeType !== 1) continue;
      if (SKIP_TAGS.test(el.tagName)) return 'skip';
      if (el.isContentEditable) return 'skip';
      const c = el.classList;
      if (c && (c.contains('c-emo') || c.contains('c-no-emoji'))) return 'skip';
      if (el.namespaceURI === NS || STRIP_TAGS.test(el.tagName)) return 'strip';
    }
    return '';
  }
  function hasCustom(s) { return !!s && s.indexOf('custom:') >= 0 && CUSTOM_RE.test(s); }
  function replaceCustom(node, parent) {
    const text = node.nodeValue, frag = document.createDocumentFragment();
    let last = 0; CUSTOM_RE_G.lastIndex = 0; let m;
    while ((m = CUSTOM_RE_G.exec(text))) {
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'c-emo c-emo--ava c-emo--custom' + (text.trim() === m[0] ? ' c-emo--solo' : '');
      span.innerHTML = customSvg(m[1].toLowerCase() + ':' + m[2]);
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    parent.replaceChild(frag, node);
  }
  function replaceText(node) {
    const text = node.nodeValue;
    const custom = hasCustom(text);
    if (!custom && !hasEmoji(text)) return;
    const parent = node.parentNode; if (!parent) return;
    const mode = inSvgOrSkip(parent);
    if (mode === 'skip' && !(custom && !SKIP_TAGS.test(parent.tagName || ''))) return;
    if (custom) { if (mode === 'strip') { node.nodeValue = text.replace(CUSTOM_RE_G, ''); return; } replaceCustom(node, parent); return; }
    if (mode === 'strip') { node.nodeValue = stripEmoji(text); return; }
    const avatarCtx = inAvatarCtx(parent);
    const solo = text.trim().length <= 12 && stripEmoji(text).trim() === '';
    const frag = document.createDocumentFragment();
    let last = 0; EMOJI_RE.lastIndex = 0; let m;
    while ((m = EMOJI_RE.exec(text))) {
      if (!isEmojiMatch(m[0])) continue;
      if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
      const span = document.createElement('span');
      span.className = 'c-emo' + (avatarCtx ? ' c-emo--ava' : '') + (solo ? ' c-emo--solo' : '');
      span.innerHTML = (avatarCtx ? avatarSvg(m[0]) : iconSvg(iconNameFor(m[0]))) + '<span class="c-emo-src" aria-hidden="true">' + m[0] + '</span>';
      frag.appendChild(span);
      last = m.index + m[0].length;
    }
    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
    parent.replaceChild(frag, node);
  }
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'value'];
  function fixAttrs(el) {
    if (!el.getAttribute) return;
    for (const a of ATTRS) {
      if (a === 'value' && !(el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && /^(button|submit)$/i.test(el.type)))) continue;
      const v = el.getAttribute(a);
      if (v && hasEmoji(v)) el.setAttribute(a, stripEmoji(v));
    }
  }
  function upgradeIconSlot(el) {
    const n = el.getAttribute('data-ic');
    if (!n || el.getAttribute('data-ic-done') === n) return;
    el.setAttribute('data-ic-done', n);
    el.innerHTML = el.hasAttribute('data-avatar-svg') ? avatarSvg(n) : iconSvg(n);
  }
  function scan(root) {
    if (!root) return;
    if (root.nodeType === 3) { replaceText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (SKIP_TAGS.test(root.tagName) || (root.classList && root.classList.contains('c-emo'))) return;
      fixAttrs(root);
      if (root.hasAttribute('data-ic')) upgradeIconSlot(root);
    }
    if (root.querySelectorAll) {
      root.querySelectorAll('[data-ic]').forEach(upgradeIconSlot);
      root.querySelectorAll('[placeholder],[title],[aria-label],[alt],button[value],input[type=button],input[type=submit]').forEach(fixAttrs);
    }
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    const list = []; let t;
    while ((t = w.nextNode())) if (t.nodeValue && t.nodeValue.length && (hasEmoji(t.nodeValue) || hasCustom(t.nodeValue))) list.push(t);
    list.forEach(replaceText);
  }
  if (document.title && hasEmoji(document.title)) document.title = stripEmoji(document.title);

  let mo = null;
  function startGuard() {
    if (!EMOJI_RE || mo || !window.MutationObserver) return;
    mo = new MutationObserver(records => {
      for (const r of records) {
        if (r.type === 'characterData') { if (r.target.parentNode) replaceText(r.target); }
        else if (r.type === 'attributes') { if (r.attributeName === 'data-ic') upgradeIconSlot(r.target); else fixAttrs(r.target); }
        else r.addedNodes.forEach(n => { if (n.isConnected) scan(n); });
      }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(['data-ic']) });
    if (document.body) scan(document.body);
    document.addEventListener('DOMContentLoaded', () => { scan(document.body); if (document.title && hasEmoji(document.title)) document.title = stripEmoji(document.title); });
  }
  startGuard();

  /* Avatar-Auswahl (für Profil + Spiele) */
  const SpioniroAvatars = {
    list: AV.map(a => ({ key: a.key, emoji: a.emoji, id: a.id, name: a.name })),
    keyFor: v => (customKey(v) ? 'custom' : avatarDef(v).key),
    isCustom: v => !!customKey(v),
    customKey,
    preload: v => { const k = customKey(v); if (k) cavRequest(k); },
    refreshCustom: k => { cavMem.delete(k); cavRequest(k); },
    primeCustom: (v, url) => { const k = customKey(v); if (k && url) { cavPut(k, url); cavApply(k); } },
    emojiFor: k => (BY_KEY[k] || GUEST).emoji,
    idFor: k => (BY_KEY[k] || GUEST).id,
    name: v => (customKey(v) ? 'Profilbild' : avatarDef(v).name),
    svg: avatarSvg,
  };
  window.SpioniroAvatars = SpioniroAvatars;
  window.SpioniroIcons = { svg: iconSvg, names: Object.keys(I), forEmoji: iconNameFor, hasEmoji, stripEmoji, scan };
  function attach() {
    if (window.SpioniroUI) { window.SpioniroUI.icon = iconSvg; window.SpioniroUI.avatar = avatarSvg; return true; }
    return false;
  }
  if (!attach()) { const iv = setInterval(() => { if (attach()) clearInterval(iv); }, 50); setTimeout(() => clearInterval(iv), 8000); }
})();
