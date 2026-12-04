// Zentrale SEO-Daten aller öffentlichen Seiten (Doku: docs/SEO_UND_SICHERHEIT.md).
// scripts/seo-sync.mjs schreibt daraus Meta-Tags, Vorschaubild, strukturierte Daten,
// H1/noscript-Block, die statische Spieleliste im Hub und sitemap.xml.
//
// Neue Seite? Hier eintragen, dann `npm run seo:sync`. `npm run ci:check` meldet
// HTML-Dateien, die fehlen.
//
//   index: true  → wird indexiert, steht in der Sitemap, bekommt alle Tags
//   index: false → noindex (Beta, intern, Rechtstexte); nur robots + description
//   type:  'hub' | 'game' | 'legal' | 'internal'
//   h1:    Überschrift, falls die Seite selbst keine <h1> hat (wird unsichtbar ergänzt)

export const SITE = {
  origin: 'https://spioniro.de',
  name: 'Spioniro',
  image: '/og-image.png',
  imageAlt: 'Spioniro – kostenlose Partyspiele und Browserspiele',
};

const casino = (file, name, rule) => ({
  file: `games/casino/${file}/index.html`, path: `/games/casino/${file}/`, index: true, type: 'game', genre: 'Casino-Spiel',
  name, title: `${name} mit Spielgeld · Spioniro Casino`,
  description: `${rule} Kostenlos im Browser, mit virtuellem Spielgeld – ohne Echtgeld und ohne Auszahlung.`,
});

export const PAGES = [
  // ── Hub ───────────────────────────────────────────────────────────────────
  { file: 'index.html', path: '/', index: true, type: 'hub', name: 'Spioniro',
    title: 'Spioniro – Kostenlose Partyspiele & Browserspiele',
    description: 'Kostenlose Partyspiele im Browser: Imposter, Zeichnen & Raten, Wordle, GeoGuessr, Turbo Rush und mehr – allein, lokal oder online mit Freunden.' },

  // ── Spiele (live im Hub) ──────────────────────────────────────────────────
  { file: 'games/spioniro/index.html', path: '/games/spioniro/', index: true, type: 'game', genre: 'Partyspiel', name: 'Imposter',
    title: 'Imposter – Wer ist der Spion? Partyspiel · Spioniro',
    description: 'Das Partyspiel für 3–12 Spieler: Alle kennen das geheime Wort – nur der Imposter nicht. Findet ihn! Lokal an einem Handy oder online.' },
  { file: 'games/draw/index.html', path: '/games/draw/', index: true, type: 'game', genre: 'Partyspiel', name: 'Zeichnen & Raten',
    title: 'Zeichnen & Raten online mit Freunden · Spioniro',
    description: 'Zeichnen & Raten: Einer zeichnet, alle anderen raten in Echtzeit. Private Räume für 2 bis 20 Spieler – kostenlos im Browser.' },
  { file: 'games/estimation/index.html', path: '/games/estimation/', index: true, type: 'game', genre: 'Quiz', name: 'Schätzfragen',
    title: 'Schätzfragen – Daily-Quiz & Schätzduell · Spioniro',
    description: 'Wie hoch, wie viele, wie weit? Jeden Tag drei neue Schätzfragen oder ein Schätzduell mit 2–8 Freunden – wer liegt am nächsten dran?' },
  { file: 'games/stille-post/index.html', path: '/games/stille-post/', index: true, type: 'game', genre: 'Partyspiel', name: 'Bilderpost',
    title: 'Bilderpost – Stille Post mit Zeichnungen · Spioniro',
    description: 'Bilderpost: Sätze werden zu Zeichnungen, Zeichnungen wieder zu Sätzen – und am Ende lacht ihr gemeinsam über das Ergebnis. Für 3–20 Spieler.' },
  { file: 'games/uno/index.html', path: '/games/uno/', index: true, type: 'game', genre: 'Kartenspiel', name: 'UNO',
    title: 'UNO – Kartenspiel online & gegen Bots · Spioniro',
    description: 'Der Kartenspiel-Klassiker mit Farben und Zahlen: gegen Bots oder online mit bis zu 4 Spielern per Lobby-Code. Kostenlos im Browser.' },
  { file: 'games/memory/index.html', path: '/games/memory/', index: true, type: 'game', genre: 'Denkspiel', name: 'Memory',
    title: 'Memory – Paare finden für 2–6 Spieler · Spioniro',
    description: 'Klassisches Memory für 2–6 Spieler: Karten aufdecken, Paare finden, Punkte sammeln. Kostenlos im Browser, auf Handy, Tablet und PC.' },
  { file: 'games/chess/index.html', path: '/games/chess/', index: true, type: 'game', genre: 'Brettspiel', name: 'Schach',
    title: 'Schach online – gegen Computer oder Freunde · Spioniro',
    description: 'Schach im Browser: gegen Computer-Gegner in mehreren Stärken oder online gegen Freunde per Raumcode. Kostenlos und ohne Download.' },
  { file: 'games/connect-four/index.html', path: '/games/connect-four/', index: true, type: 'game', genre: 'Brettspiel', name: '4 Gewinnt',
    title: '4 Gewinnt online – Vier in einer Reihe · Spioniro',
    description: 'Vier in einer Reihe: 4 Gewinnt zu zweit an einem Gerät oder online gegen Freunde per Raumcode. Kostenlos im Browser.' },
  { file: 'games/turborush/index.html', path: '/games/turborush/', index: true, type: 'game', genre: 'Rennspiel', name: 'Turbo Rush',
    title: 'Turbo Rush – 3D-Rennspiel im Browser · Spioniro',
    description: 'Turbo Rush: Arcade-Rennen in 3D – allein auf Bestzeitjagd im Time Trial oder online gegen bis zu 3 Freunde. Kostenlos im Browser.' },
  { file: 'games/suika/index.html', path: '/games/suika/', index: true, type: 'game', genre: 'Puzzle', name: 'Suika',
    title: 'Suika – Früchte-Puzzle mit Bestenliste · Spioniro',
    description: 'Lass Früchte fallen, verbinde gleiche zu größeren und schaffe die Wassermelone. Das Suika-Puzzle kostenlos im Browser – mit Bestenliste.' },
  { file: 'games/billiard/index.html', path: '/games/billiard/', index: true, type: 'game', genre: 'Sportspiel', name: 'Billard',
    title: 'Billard – 8-Ball zu zweit oder online · Spioniro',
    description: 'Billard (8-Ball): zu zweit an einem Gerät oder online in einem privaten Raum mit Einladungslink. Kostenlos im Browser.' },
  { file: 'games/minigolf/index.html', path: '/games/minigolf/', index: true, type: 'game', genre: 'Sportspiel', name: 'Minigolf',
    title: 'Minigolf in 3D – allein oder mit Freunden · Spioniro',
    description: 'Minigolf in Low-Poly-Welten: zufällig erzeugte Bahnen für 1–8 Spieler, allein oder online mit Freunden. Kostenlos im Browser.' },
  { file: 'games/wordle/index.html', path: '/games/wordle/', index: true, type: 'game', genre: 'Worträtsel', name: 'Wordle',
    title: 'Wordle auf Deutsch – Wort des Tages · Spioniro',
    description: 'Das deutsche Wort des Tages: Errate das gesuchte Wort mit fünf Buchstaben in sechs Versuchen. Jeden Tag ein neues Rätsel – kostenlos.' },
  { file: 'games/sudoku/index.html', path: '/games/sudoku/', index: true, type: 'game', genre: 'Denkspiel', name: 'Sudoku',
    title: 'Sudoku – tägliches Rätsel & Zufalls-Sudoku · Spioniro',
    description: 'Sudoku im Browser: jeden Tag ein neues Daily-Rätsel mit Zeitvergleich unter Freunden oder beliebig viele Zufallsrätsel. Kostenlos.' },
  { file: 'games/blockboom/index.html', path: '/games/blockboom/', index: true, type: 'game', genre: 'Puzzle', name: 'Block Boom',
    title: 'Block Boom – Block-Puzzle mit Bestenliste · Spioniro',
    description: 'Block Boom: Platziere Blöcke, fülle Reihen und Spalten und knacke den Highscore. Mit geprüfter Bestenliste – kostenlos im Browser.' },
  { file: 'games/2048/index.html', path: '/games/2048/', index: true, type: 'game', genre: 'Puzzle', name: '2048',
    title: '2048 – Zahlen-Puzzle mit Bestenliste · Spioniro',
    description: '2048: Schiebe gleiche Zahlen zusammen, erreiche die 2048 und knacke den Highscore. Mit geprüfter Bestenliste – kostenlos im Browser.' },
  { file: 'games/geo/index.html', path: '/games/geo/', index: true, type: 'game', genre: 'Geografie-Quiz', name: 'GeoGuessr',
    title: 'GeoGuessr – Wo auf der Welt bist du? · Spioniro',
    description: 'Straßenansicht ansehen, Ort auf der Weltkarte tippen: täglich 5 neue Orte, freies Spiel oder eine Lobby mit Freunden. Kostenlos im Browser.' },
  { file: 'games/poker/index.html', path: '/games/poker/', index: true, type: 'game', genre: 'Kartenspiel', name: 'Poker',
    title: "Poker – Texas Hold'em gegen Bots · Spioniro",
    description: "Texas Hold'em im Browser: spiele gegen Computer-Gegner mit virtuellen Chips – ohne Echtgeld und ohne Auszahlung. Kostenlos." },

  // ── Casino ────────────────────────────────────────────────────────────────
  { file: 'games/casino/index.html', path: '/games/casino/', index: true, type: 'game', genre: 'Casino-Spiel', name: 'Casino',
    title: 'Casino – 12 Spiele mit Spielgeld · Spioniro',
    description: 'Blackjack, Roulette, Plinko, Crash und mehr: 12 Casino-Spiele mit virtuellem Spielgeld – ohne Echtgeld, ohne Auszahlung, nur zum Spaß.' },
  casino('blackjack', 'Blackjack', 'Blackjack: Komm näher an 21 als der Dealer, ohne dich zu überkaufen.'),
  casino('roulette', 'Roulette', 'Roulette: Setze auf Zahlen, Farben oder Dutzende und lass die Kugel rollen.'),
  casino('plinko', 'Plinko', 'Plinko: Lass die Kugel durch die Stifte fallen – außen warten die hohen Gewinne.'),
  casino('crash', 'Crash', 'Crash: Der Multiplikator steigt und steigt – steig aus, bevor er abstürzt.'),
  casino('mines', 'Mines', 'Mines: Decke Felder auf, meide die Minen und nimm deinen Gewinn rechtzeitig mit.'),
  casino('tower', 'Tower', 'Tower: Klettere Stockwerk für Stockwerk nach oben und wähle die sicheren Felder.'),
  casino('chicken', 'Chicken Cross', 'Chicken Cross: Bring das Huhn über die Straße – jede Spur erhöht den Gewinn.'),
  casino('craps', 'Craps', 'Craps: Das klassische Würfelspiel mit Pass Line, Point und vielen Wettarten.'),
  casino('horses', 'Pferdewette', 'Pferdewette: Setz auf dein Pferd und fiebere beim Rennen bis zur Ziellinie mit.'),
  casino('overunder', 'Over-Under', 'Over-Under: Tippe, ob die nächste Zahl über oder unter deiner Grenze liegt.'),
  casino('wheel', 'Glücksrad', 'Glücksrad: Dreh am Rad und hoffe auf das Feld mit dem höchsten Multiplikator.'),
  casino('hilo', 'HiLo', 'HiLo: Ist die nächste Karte höher oder niedriger? Baue eine lange Serie auf.'),

  // ── Rechtstexte (bewusst noindex) ─────────────────────────────────────────
  { file: 'imprint.html', path: '/impressum', index: false, type: 'legal',
    description: 'Impressum von spioniro.de: Anbieterkennzeichnung und Kontakt.' },
  { file: 'datenschutz.html', path: '/datenschutz', index: false, type: 'legal',
    description: 'Datenschutzhinweise von spioniro.de: welche Daten beim Spielen verarbeitet werden und welche Rechte du hast.' },
  { file: 'nutzungsbedingungen.html', path: '/nutzungsbedingungen', index: false, type: 'legal',
    description: 'Spielregeln und Nutzungsbedingungen von spioniro.de.' },
  { file: 'kontakt.html', path: '/kontakt', index: false, type: 'legal',
    description: 'Kontakt zu spioniro.de und Meldung von Inhalten oder Sicherheitsproblemen.' },
  { file: '404.html', path: '/404.html', index: false, type: 'internal',
    description: 'Diese Seite gibt es auf spioniro.de nicht. Zurück zum Spielehub mit kostenlosen Party- und Browserspielen.' },

  // ── Beta, Alpha, in Arbeit, Werkzeuge (noindex) ───────────────────────────
  { file: 'games/battleships/index.html', path: '/games/battleships/', index: false, type: 'internal',
    description: 'Schiffe versenken auf Spioniro (Beta): gegen den Computer oder online gegen Freunde, mit Items.' },
  { file: 'games/one-in-a-million/index.html', path: '/games/one-in-a-million/', index: false, type: 'internal',
    description: 'One in a Million auf Spioniro (Beta): das Quiz der seltenen Antworten – Daily, Endlos und Lobbys mit Freunden.' },
  { file: 'games/solitaire/index.html', path: '/games/solitaire/', index: false, type: 'internal',
    description: 'Solitär auf Spioniro (Beta): Klondike mit 1 oder 3 Karten, Tipps, Rückgängig und Bestenliste.' },
  { file: 'games/minesweeper/index.html', path: '/games/minesweeper/', index: false, type: 'internal',
    description: 'Minesweeper auf Spioniro (Beta): Felder ohne Raten lösbar – allein oder in Räumen mit Freunden.' },
  { file: 'games/devarena/index.html', path: '/games/devarena/', index: false, type: 'internal',
    description: 'DevArena: Beta- und Alpha-Spiele von Spioniro für Testerinnen und Tester.' },
  { file: 'games/turborush-evolution/index.html', path: '/games/turborush-evolution/', index: false, type: 'internal',
    description: 'Turbo Rush Evolution (Beta): Arcade-Rennen auf generierten 3D-Strecken.' },
  { file: 'games/turborush-next/index.html', path: '/games/turborush-next/', index: false, type: 'internal',
    description: 'Turbo Rush (neu, Beta): Zeitfahren auf 3D-Rennstrecken.' },
  { file: 'games/rush/index.html', path: '/games/rush/', index: false, type: 'internal',
    description: 'Spioniro Rush (Beta): 3D-Endlosläufer im Low-Poly-Stil.' },
  { file: 'games/skyward-defense/index.html', path: '/games/skyward-defense/', index: false, type: 'internal',
    description: 'Skyward Defense (Beta): Tower Defense über schwebenden Inseln.' },
  { file: 'games/chess-lab/index.html', path: '/games/chess-lab/', index: false, type: 'internal',
    description: 'Schach mit Partieanalyse (DevArena, Alpha).' },
  { file: 'games/chess-analysis/index.html', path: '/games/chess-analysis/', index: false, type: 'internal',
    description: 'Partieanalyse für Schach (Alpha): jeder Zug bewertet, mit besseren Alternativen.' },
  { file: 'games/party/index.html', path: '/games/party/', index: false, type: 'internal',
    description: 'Partyspiele auf Spioniro: Spielesammlung für Gruppen (interne Übersicht).' },
  { file: 'games/quoridor/index.html', path: '/games/quoridor/', index: false, type: 'internal',
    description: 'Mauerlauf (Alpha): taktisches Brettspiel mit Mauern.' },
  { file: 'games/geo/search/index.html', path: '/games/geo/search/', index: false, type: 'internal',
    description: 'Geo-Suche (Alpha): Begriffe in der Straßenansicht finden, einkreisen und abschicken.' },
  { file: 'games/turborush/seed-lab.html', path: '/games/turborush/seed-lab.html', index: false, type: 'internal',
    description: 'Turbo Rush Seed-Lab (Entwicklerwerkzeug).' },
  { file: 'admin/index.html', path: '/admin/', index: false, type: 'internal', untouched: true },
  // Startseite der Domain yountis.de (netlify.toml, Abschnitt 0) – eigenes Aussehen, keine Spioniro-Tags
  { file: 'yountis/index.html', path: '/yountis/', index: false, type: 'internal', untouched: true },
];

// HTML-Dateien, die gar nicht öffentlich sind (netlify.toml liefert 404) und deshalb keinen Eintrag brauchen
export const BLOCKED_HTML = [
  'games/turborush/test.html', 'games/turborush/test-geometry.html', 'games/turborush/test-preview.html',
];
