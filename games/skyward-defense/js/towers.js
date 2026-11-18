/* ============================================================================
 * Skyward Defense – Verteidiger der Wolkenwacht (zentrale Datenquelle)
 * ----------------------------------------------------------------------------
 * 17 Einheiten in 4 Kategorien · je 3 Upgrade-Pfade × 5 Stufen = 255 Upgrades, dazu 2 Helden mit 10 Leveln.
 * Spiel, Shop, Upgrade-Panel, Info-Fenster und Lexikon lesen NUR diese Daten.
 * Die angezeigten Werteänderungen werden aus denselben Mods berechnet, die die
 * Simulation anwendet (SkySim.foldStats) – es gibt keine zweite Beschreibung.
 *
 * Kreuzpfad-Regel: ein Pfad bis Stufe 5, ein zweiter bis Stufe 2, der dritte
 * bleibt gesperrt.
 *
 * Mod-Semantik (sim.js → applyMods):
 *   Schlüssel mit Endung „X“  multiplikativ   (rateX 1.25 = 25 % schneller)
 *   Zahl                      additiv         (pierce 2 = +2 Durchschlag)
 *   true/false/Text           setzt Eigenschaft
 *   Objekt                    wird in vorhandenes Objekt gemischt
 *
 * Schaden = Anzahl Schichten, die ein Treffer abträgt. Durchschlag = wie viele
 * Gegner ein Geschoss/eine Explosion treffen kann.
 * ========================================================================== */
(function (root) {
  'use strict';

  const CATS = {
    basis:    { id: 'basis',    name: 'Basis',   color: '#3ddc84', icon: 'leaf',   desc: 'Günstige, vielseitige Verteidiger für den Start.' },
    militaer: { id: 'militaer', name: 'Militär', color: '#ff8f3d', icon: 'shield', desc: 'Schwere Waffen, Reichweite und Maschinen.' },
    magie:    { id: 'magie',    name: 'Magie',   color: '#b36bff', icon: 'sparkle', desc: 'Zauber, Elemente und Alchemie.' },
    support:  { id: 'support',  name: 'Support', color: '#3fa7ff', icon: 'users',  desc: 'Verlangsamung, Verstärkung und Einkommen.' },
    hero:     { id: 'hero',     name: 'Held',    color: '#ffd23f', icon: 'crown',  desc: 'Ein Held pro Partie, der automatisch im Level aufsteigt.' }
  };
  const CAT_ORDER = ['basis', 'militaer', 'magie', 'support'];

  /* Schadensarten. blocked = Gegner-Eigenschaften, die diese Art nicht treffen kann. */
  const DTYPES = {
    spitz:   { name: 'Spitz',    color: '#e9d7b4', blocked: ['iron'],          note: 'Speere, Pfeile, Nägel. Prallen an Eisen ab.' },
    wucht:   { name: 'Wucht',    color: '#d0d6e2', blocked: [],                note: 'Kugeln. Treffen jeden Gegner.' },
    expl:    { name: 'Explosiv', color: '#ff8f3d', blocked: ['dark'],          note: 'Fläche. Wirkt nicht gegen Schwarz und Sturm.' },
    frost:   { name: 'Frost',    color: '#a9e8ff', blocked: ['white'],         note: 'Friert ein. Wirkt nicht gegen Weiß und Sturm.' },
    magie:   { name: 'Magie',    color: '#d9a8ff', blocked: ['iron'],          note: 'Arkane Geschosse. Prallen an Eisen ab.' },
    feuer:   { name: 'Feuer',    color: '#ff6b2d', blocked: [],                note: 'Brennt. Trifft jeden Gegner.' },
    energie: { name: 'Energie',  color: '#7fe3ff', blocked: [],                note: 'Blitze und Laser. Treffen jeden Gegner.' },
    saeure:  { name: 'Säure',    color: '#9be15d', blocked: [],                note: 'Zersetzt Panzerung. Trifft jeden Gegner.' }
  };

  const TARGETING = [
    { id: 'first', name: 'Erstes' },
    { id: 'last', name: 'Letztes' },
    { id: 'strong', name: 'Stärkstes' },
    { id: 'close', name: 'Nächstes' }
  ];

  const T = {};

  /* ================================================================ BASIS */

  T.speer = {
    id: 'speer', name: 'Speerwerfer', char: 'Kiko', cat: 'basis', cost: 150,
    role: 'Günstiger Startverteidiger',
    desc: 'Kiko wirft geschärfte Speere, die mehrere Gegner hintereinander durchbohren. Billig, zuverlässig und bis ins Endspiel ausbaufähig.',
    strengths: ['Sehr günstig', 'Durchbohrt Gegnerreihen'],
    weaknesses: ['Prallt an Eisen ab (bis Panzerbrecher)', 'Sieht keine Tarnung (bis Pfad 3)'],
    base: { behavior: 'thrower', dmg: 1, pierce: 2, rate: 1.25, range: 165, dtype: 'spitz', proj: 'spear', projSpeed: 680 },
    paths: {
      a: { name: 'Speerspitze', theme: 'Durchschlag & Schaden', ups: [
        { n: 'Geschärfte Spitze', d: 'Der Speer durchbohrt einen Gegner mehr.', c: 80, i: 'spear', m: { pierce: 1 } },
        { n: 'Doppelklinge', d: 'Zwei Klingen: jeder Treffer trägt eine Schicht mehr ab.', c: 170, i: 'blade', m: { dmg: 1 } },
        { n: 'Panzerbrecher', d: 'Gehärtete Spitzen durchschlagen Eisen und Stein.', c: 490, i: 'armor', m: { ironPop: true, pierce: 2, vsStein: 1, proj: 'spearIron' } },
        { n: 'Sturmspieße', d: 'Blitzschnelle Spieße mit Sturmladung.', c: 1725, i: 'storm', m: { dmg: 2, pierce: 6, projSpeed: 260, proj: 'spearStorm' } },
        { n: 'Legendärer Himmelsspeer', d: 'Ein Speer aus Wolkenstahl, der ganze Kolonnen und Zeppeline zerreißt.', c: 11625, i: 'crown', m: { dmg: 12, pierce: 30, vsBoss: 3, proj: 'spearSky' } }
      ] },
      b: { name: 'Wurftechnik', theme: 'Tempo & Menge', ups: [
        { n: 'Schneller Wurf', d: 'Kiko wirft schneller.', c: 90, i: 'speed', m: { rateX: 1.2 } },
        { n: 'Geschickte Hände', d: 'Noch schnellere Würfe.', c: 195, i: 'hands', m: { rateX: 1.33 } },
        { n: 'Wirbelwurf', d: 'Wirft drei Speere im Fächer.', c: 540, i: 'fan', m: { multi: 2, spread: 0.32 } },
        { n: 'Speerhagel', d: 'Fähigkeit: Ein Hagel aus 40 Speeren geht auf die Gegner nieder.', c: 2325, i: 'rain',
          m: { rateX: 1.2 }, ab: { id: 'rain', name: 'Speerhagel', cd: 40, n: 40, dmg: 4, pierce: 6 } },
        { n: 'Sturm der tausend Klingen', d: 'Doppeltes Tempo, fünf Speere pro Wurf und ein gewaltiger Speerhagel.', c: 13875, i: 'swords',
          m: { rateX: 2, multi: 2, dmg: 2 }, ab: { id: 'rain', name: 'Tausend Klingen', cd: 35, n: 140, dmg: 10, pierce: 10 } }
      ] },
      c: { name: 'Reichweite', theme: 'Reichweite & Kette', ups: [
        { n: 'Längerer Speer', d: 'Größere Reichweite.', c: 70, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Verbesserte Reichweite', d: 'Noch weiter – und Kikos Späherblick erkennt Tarnung.', c: 150, i: 'eye', m: { rangeX: 1.15, camo: true } },
        { n: 'Durchdringender Wurf', d: 'Schnellere Speere, die vier Gegner mehr durchbohren.', c: 490, i: 'pierce', m: { pierce: 4, projSpeed: 300, rangeX: 1.1 } },
        { n: 'Kettenangriff', d: 'Treffer springen auf drei weitere Gegner über.', c: 1875, i: 'chain', m: { chain: { n: 3, range: 110 } } },
        { n: 'Unaufhaltsamer Speermeister', d: 'Ketten über 8 Gegner, +3 Schaden. Türme in Reichweite werfen 10 % schneller.', c: 9375, i: 'crown',
          m: { chain: { n: 8, range: 140 }, dmg: 3, pierce: 4, auraRate: 0.1 } }
      ] }
    }
  };

  T.bogen = {
    id: 'bogen', name: 'Bogenschützin', char: 'Lia', cat: 'basis', cost: 225,
    role: 'Schneller Einzelschaden',
    desc: 'Lia schießt schnelle Pfeile über große Distanz. Mit Brandpfeilen trifft sie auch Eisen, mit dem Adlerauge jede Tarnung.',
    strengths: ['Hohe Feuerrate', 'Große Reichweite', 'Sehr flexibel'],
    weaknesses: ['Wenig Durchschlag', 'Prallt an Eisen ab (bis Brandpfeile)'],
    base: { behavior: 'thrower', dmg: 1, pierce: 1, rate: 1.9, range: 200, dtype: 'spitz', proj: 'arrow', projSpeed: 980 },
    paths: {
      a: { name: 'Feuerpfeile', theme: 'Brand & Fläche', ups: [
        { n: 'Harzspitzen', d: 'Jeder Pfeil trägt eine Schicht mehr ab.', c: 120, i: 'arrow', m: { dmg: 1 } },
        { n: 'Brandpfeile', d: 'Pfeile brennen: Feuer trifft auch Eisen und Gegner brennen nach.', c: 285, i: 'fire', m: { dtype: 'feuer', burn: { dps: 1, dur: 2 }, proj: 'arrowFire' } },
        { n: 'Phosphorköcher', d: 'Pfeile zerplatzen in Flammen und treffen Gruppen.', c: 710, i: 'flame', m: { splash: 26, pierce: 4, burn: { dps: 2, dur: 2.5 } } },
        { n: 'Flammenregen', d: 'Drei Brandpfeile pro Schuss.', c: 2475, i: 'fan', m: { multi: 2, spread: 0.22, dmg: 1 } },
        { n: 'Phönixbogen', d: 'Pfeile aus Phönixglut: riesige Brandexplosionen, stark gegen Zeppeline.', c: 13125, i: 'phoenix', m: { dmg: 5, splash: 18, pierce: 8, burn: { dps: 8, dur: 3 }, vsBoss: 2, proj: 'arrowPhoenix' } }
      ] },
      b: { name: 'Schnellschuss', theme: 'Feuerrate', ups: [
        { n: 'Leichte Sehne', d: 'Schießt schneller.', c: 105, i: 'speed', m: { rateX: 1.25 } },
        { n: 'Doppelsehne', d: 'Zwei Pfeile pro Schuss.', c: 240, i: 'bow', m: { multi: 1, spread: 0.1 } },
        { n: 'Salvenschuss', d: 'Deutlich höhere Feuerrate.', c: 790, i: 'speed', m: { rateX: 1.5 } },
        { n: 'Pfeilsturm', d: 'Fähigkeit: 8 s lang dreifaches Tempo. Dauerhaft +20 % Tempo.', c: 2700, i: 'storm', m: { rateX: 1.2 }, ab: { id: 'frenzy', name: 'Pfeilsturm', cd: 45, dur: 8, mult: 3 } },
        { n: 'Sturmschützin', d: 'Vier Pfeile pro Schuss bei doppeltem Tempo.', c: 11625, i: 'crown', m: { rateX: 2.1, multi: 2, dmg: 1, pierce: 1 } }
      ] },
      c: { name: 'Adlerauge', theme: 'Präzision', ups: [
        { n: 'Federleicht', d: 'Mehr Reichweite und schnellere Pfeile.', c: 75, i: 'range', m: { rangeX: 1.2, projSpeed: 200 } },
        { n: 'Adlerauge', d: 'Erkennt getarnte Gegner.', c: 170, i: 'eye', m: { camo: true } },
        { n: 'Schwachstelle', d: '20 % Chance auf dreifachen Schaden.', c: 585, i: 'target', m: { crit: { chance: 0.2, mult: 3 } } },
        { n: 'Panzerpfeile', d: 'Spezialspitzen treffen Eisen; +2 Schaden, doppelt stark gegen Stein.', c: 2025, i: 'armor', m: { ironPop: true, dmg: 2, vsStein: 2, vsBoss: 1 } },
        { n: 'Meisterschützin', d: 'Jeder Schuss sitzt: +8 Schaden, 35 % Volltreffer (×4), stark gegen Zeppeline.', c: 9375, i: 'crown', m: { dmg: 8, crit: { chance: 0.35, mult: 4 }, vsBoss: 4, rangeX: 1.25 } }
      ] }
    }
  };

  T.ninja = {
    id: 'ninja', name: 'Schattenaffe', char: 'Ren', cat: 'basis', cost: 340,
    role: 'Tarnungsentdeckung',
    desc: 'Ren sieht jede Tarnung und wirft zielsuchende Wurfsterne in hohem Tempo. Mit Haftbomben knackt Ren auch Zeppeline.',
    strengths: ['Sieht Tarnung ohne Upgrade', 'Zielsuchende Sterne', 'Sehr schnell'],
    weaknesses: ['Prallt an Eisen ab', 'Mittlere Reichweite'],
    base: { behavior: 'thrower', dmg: 1, pierce: 2, rate: 2.2, range: 160, dtype: 'spitz', camo: true, homing: true, proj: 'shuriken', projSpeed: 820 },
    paths: {
      a: { name: 'Klingenkunst', theme: 'Schaden & Menge', ups: [
        { n: 'Scharfe Sterne', d: 'Sterne durchbohren zwei Gegner mehr.', c: 195, i: 'shuriken', m: { pierce: 2 } },
        { n: 'Doppelsterne', d: 'Zwei Sterne pro Wurf.', c: 315, i: 'fan', m: { multi: 1, spread: 0.18 } },
        { n: 'Schattenwurf', d: '+60 % Tempo und eine Schicht mehr pro Treffer.', c: 710, i: 'speed', m: { rateX: 1.6, dmg: 1 } },
        { n: 'Klingenwirbel', d: 'Vier Sterne, die je sechs Gegner durchschlagen.', c: 2400, i: 'swords', m: { multi: 2, pierce: 2 } },
        { n: 'Großmeister der Schatten', d: 'Ein Wirbel aus sechs Sternen mit +4 Schaden und doppeltem Tempo.', c: 16500, i: 'crown', m: { dmg: 4, rateX: 2, multi: 2, pierce: 6, vsBoss: 2 } }
      ] },
      b: { name: 'Ablenkung', theme: 'Kontrolle & Bomben', ups: [
        { n: 'Rauchbombe', d: '12 % der Treffer werfen Gegner ein Stück zurück.', c: 165, i: 'smoke', m: { knock: { dist: 22, chance: 0.12 } } },
        { n: 'Verwirrung', d: '20 % der Treffer werfen Gegner weit zurück.', c: 360, i: 'smoke', m: { knock: { dist: 34, chance: 0.2 } } },
        { n: 'Haftbomben', d: 'Jeder 4. Wurf heftet eine Bombe an: 25 Schaden an einem Ziel.', c: 1200, i: 'bomb', m: { burst: { every: 4, dmg: 25, splash: 0, dtype: 'expl' } } },
        { n: 'Schattenfesseln', d: '15 % der Treffer lähmen normale Gegner 0,6 s.', c: 2775, i: 'shock', m: { stun: { dur: 0.6, chance: 0.15 } } },
        { n: 'Meister der Haftbomben', d: 'Jeder 3. Wurf: Riesenbombe mit 400 Schaden und Druckwelle.', c: 11250, i: 'crown', m: { burst: { every: 3, dmg: 400, splash: 50, dtype: 'expl', ring: 6 } } }
      ] },
      c: { name: 'Mondpfad', theme: 'Unterstützung', ups: [
        { n: 'Leise Schritte', d: 'Mehr Reichweite.', c: 120, i: 'range', m: { rangeX: 1.15 } },
        { n: 'Schattensicht', d: 'Türme in Reichweite erkennen Tarnung.', c: 240, i: 'eye', m: { auraCamo: true } },
        { n: 'Nebelbann', d: 'Treffer reißen getarnten Gegnern die Tarnung herunter.', c: 640, i: 'moon', m: { stripCamo: true } },
        { n: 'Schattenklon', d: 'Ein Klon wirft mit: ein Stern mehr, +1 Schaden, +30 % Tempo.', c: 2475, i: 'clone', m: { multi: 1, dmg: 1, rateX: 1.3 } },
        { n: 'Herr der Nacht', d: 'Türme in Reichweite: Tarnsicht und 15 % mehr Tempo. +2 Schaden.', c: 9375, i: 'crown', m: { auraRate: 0.15, dmg: 2, pierce: 3, multi: 1 } }
      ] }
    }
  };

  /* ================================================================ MILITÄR */

  T.sniper = {
    id: 'sniper', name: 'Scharfschütze', char: 'Oskar', cat: 'militaer', cost: 260,
    role: 'Scharfschütze mit riesiger Reichweite',
    desc: 'Oskar trifft sofort über fast die ganze Karte. Wuchtgeschosse durchschlagen jede Panzerung – ideal gegen Eisen und Zeppeline.',
    strengths: ['Riesige Reichweite', 'Trifft jeden Gegnertyp', 'Sofort-Treffer'],
    weaknesses: ['Langsam', 'Nur ein Ziel', 'Sieht keine Tarnung (bis Nachtsichtvisier)'],
    base: { behavior: 'sniper', dmg: 2, pierce: 1, rate: 0.6, range: 560, dtype: 'wucht', proj: 'bullet' },
    paths: {
      a: { name: 'Kaliber', theme: 'Einzelschaden', ups: [
        { n: 'Hohlspitz', d: '+2 Schaden.', c: 240, i: 'target', m: { dmg: 2 } },
        { n: 'Stahlkern', d: '+3 Schaden, doppelt stark gegen Stein.', c: 490, i: 'armor', m: { dmg: 3, vsStein: 3 } },
        { n: 'Panzerbüchse', d: '+9 Schaden, stark gegen Zeppeline.', c: 1725, i: 'rocket', m: { dmg: 9, vsBoss: 1 } },
        { n: 'Großkaliber', d: '+18 Schaden; Treffer lähmen normale Gegner kurz.', c: 3900, i: 'bomb', m: { dmg: 18, vsBoss: 2, stun: { dur: 0.3, chance: 1 } } },
        { n: 'Elefantentöter', d: 'Ein einziger Schuss mit enormer Wucht – Zeppeline erleiden das Achtfache.', c: 18000, i: 'crown', m: { dmg: 60, vsBoss: 4 } }
      ] },
      b: { name: 'Splitter', theme: 'Fläche & Tarnung', ups: [
        { n: 'Nachtsichtvisier', d: 'Erkennt getarnte Gegner.', c: 195, i: 'eye', m: { camo: true } },
        { n: 'Splittermantel', d: 'Das Geschoss zersplittert und trifft 4 Gegner in der Nähe.', c: 390, i: 'cluster', m: { shards: { n: 4, dmg: 1, r: 80 } } },
        { n: 'Explosivgeschoss', d: 'Der Einschlag explodiert (2 Schaden, Fläche).', c: 1125, i: 'bomb', m: { burst: { every: 1, dmg: 2, splash: 34, dtype: 'expl', ring: 12 } } },
        { n: 'Leuchtspur', d: 'Splitter enttarnen Gegner. 8 Splitter mit je 2 Schaden.', c: 2700, i: 'moon', m: { stripCamo: true, shards: { n: 8, dmg: 2, r: 100 } } },
        { n: 'Präzisionsschlag', d: 'Fähigkeit: Luftschlag auf die 12 stärksten Gegner (250 Schaden).', c: 10125, i: 'crown', m: { dmg: 4, shards: { n: 12, dmg: 3 } }, ab: { id: 'storm', name: 'Präzisionsschlag', cd: 40, n: 12, dmg: 250, kind: 'strike' } }
      ] },
      c: { name: 'Schnellladen', theme: 'Feuerrate', ups: [
        { n: 'Gleitverschluss', d: '+40 % Tempo.', c: 270, i: 'speed', m: { rateX: 1.4 } },
        { n: 'Halbautomatik', d: '+60 % Tempo.', c: 540, i: 'gear', m: { rateX: 1.6 } },
        { n: 'Vollautomatik', d: 'Mehr als doppeltes Tempo.', c: 2100, i: 'speed', m: { rateX: 2.4 } },
        { n: 'Munitionskiste', d: '+50 % Tempo und 250 Münzen Nachschub nach jeder Welle.', c: 4500, i: 'bag', m: { rateX: 1.5, income: 250 } },
        { n: 'Elite-Kommando', d: 'Fähigkeit: 8 s Dauerfeuer (×3). Dauerhaft doppeltes Tempo, +4 Schaden.', c: 10875, i: 'crown', m: { rateX: 2, dmg: 4 }, ab: { id: 'frenzy', name: 'Dauerfeuer', cd: 40, dur: 8, mult: 3 } }
      ] }
    }
  };

  T.kanone = {
    id: 'kanone', name: 'Kanonier', char: 'Bruno', cat: 'militaer', cost: 375,
    role: 'Hoher Flächenschaden',
    desc: 'Bruno feuert Bomben, die ganze Gruppen zerreißen. Explosionen wirken nicht gegen Schwarz und Sturm – dafür gibt es die Glutladung.',
    strengths: ['Großer Flächenschaden', 'Trifft Eisen', 'Stark gegen dichte Wellen'],
    weaknesses: ['Wirkt nicht gegen Schwarz/Sturm (bis Glutladung)', 'Langsam'],
    base: { behavior: 'cannon', dmg: 1, pierce: 14, splash: 34, rate: 0.72, range: 165, dtype: 'expl', proj: 'bomb', projSpeed: 470 },
    paths: {
      a: { name: 'Sprengkraft', theme: 'Schaden', ups: [
        { n: 'Größere Bomben', d: 'Größere Explosion, trifft 8 Gegner mehr.', c: 240, i: 'bomb', m: { splash: 12, pierce: 8 } },
        { n: 'Schwere Bomben', d: '+1 Schaden pro Treffer.', c: 480, i: 'bomb', m: { dmg: 1, pierce: 6 } },
        { n: 'Raketenwerfer', d: 'Schnelle Raketen statt Bomben, mehr Reichweite.', c: 1010, i: 'rocket', m: { projSpeed: 380, dmg: 1, rangeX: 1.1, proj: 'rocket' } },
        { n: 'Zeppelinbrecher', d: 'Spezialsprengköpfe: Zeppeline erleiden das Siebenfache.', c: 2700, i: 'target', m: { vsBoss: 6, dmg: 2 } },
        { n: 'Himmelsbrecher', d: 'Gewaltige Gefechtsköpfe: +6 Schaden, Zeppeline ×26.', c: 20625, i: 'crown', m: { vsBoss: 19, dmg: 6, splash: 10, pierce: 20 } }
      ] },
      b: { name: 'Streuung', theme: 'Tempo & Streubomben', ups: [
        { n: 'Schnellladen', d: '+25 % Tempo.', c: 195, i: 'speed', m: { rateX: 1.25 } },
        { n: 'Zündkapseln', d: '+33 % Tempo.', c: 350, i: 'gear', m: { rateX: 1.33 } },
        { n: 'Streubomben', d: 'Jede Explosion verteilt 6 kleine Bomben.', c: 940, i: 'cluster', m: { cluster: { n: 6, r: 26, dmg: 1, pierce: 8 } } },
        { n: 'Doppelstreu', d: '12 Streubomben und +20 % Tempo.', c: 2325, i: 'cluster', m: { cluster: { n: 12 }, rateX: 1.2 } },
        { n: 'Bombenteppich', d: '16 Streubomben mit doppeltem Schaden, doppeltes Tempo.', c: 22125, i: 'crown', m: { cluster: { n: 16, dmg: 2, pierce: 14 }, rateX: 2, dmg: 1 } }
      ] },
      c: { name: 'Spezialmunition', theme: 'Kontrolle', ups: [
        { n: 'Weitschuss', d: '+20 % Reichweite.', c: 150, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Glutladung', d: 'Explosionen treffen auch Schwarz und Sturm.', c: 315, i: 'fire', m: { darkPop: true } },
        { n: 'Schockbomben', d: 'Explosionen lähmen normale Gegner 0,5 s.', c: 860, i: 'shock', m: { stun: { dur: 0.5, chance: 1 }, splash: 6 } },
        { n: 'Brandladung', d: 'Getroffene brennen 3 s (2 Schaden/s).', c: 2325, i: 'flame', m: { burn: { dps: 2, dur: 3 } } },
        { n: 'Erdbeben-Mörser', d: 'Lähmt 1 s, starker Brand, +3 Schaden.', c: 12000, i: 'crown', m: { stun: { dur: 1, chance: 1 }, burn: { dps: 7, dur: 3 }, dmg: 3, pierce: 10 } }
      ] }
    }
  };

  T.minigun = {
    id: 'minigun', name: 'Minigun', char: 'Mecki', cat: 'militaer', cost: 525,
    role: 'Dauerfeuer mit wachsender Streuung',
    desc: 'Mecki feuert ununterbrochen in die Richtung, die du einstellst – auch wenn gerade kein Gegner da ist. Die Kugeln fliegen unbegrenzt weit, werden aber mit jedem Meter ungenauer und verteilen sich auf eine immer größere Fläche. Später richtet sich die Minigun selbst auf Gegner aus.',
    strengths: ['Extrem hohe Feuerrate', 'Kugeln fliegen unbegrenzt weit', 'Trifft auch Getarnte', 'Starke Endspiel-Upgrades'],
    weaknesses: ['Streuung wächst mit der Entfernung', 'Teuer', 'Prallt an Eisen ab (bis Panzermunition)', 'Richtung muss eingestellt werden (bis Zielautomatik)'],
    base: { behavior: 'gatling', dmg: 1, pierce: 1, rate: 7, range: 260, dtype: 'spitz', spread: 0.09, proj: 'pellet', projSpeed: 1000 },
    paths: {
      a: { name: 'Lauf-Werk', theme: 'Fokus & Laser', ups: [
        { n: 'Schnelle Läufe', d: '+30 % Tempo.', c: 345, i: 'speed', m: { rateX: 1.3 } },
        { n: 'Fokuslinse', d: 'Halbiert die Streuung: die Kugeln bleiben auch auf große Distanz enger beieinander.', c: 675, i: 'lens', m: { spreadX: 0.5 } },
        { n: 'Laserlauf', d: 'Laserstrahlen: Energie trifft alles, durchbohrt 3 Gegner.', c: 2475, i: 'laser', m: { dtype: 'energie', pierce: 2, proj: 'laser', projSpeed: 1500 } },
        { n: 'Strahlkanone', d: 'Ein gebündelter Strahl, der alles auf der Schussbahn trifft – ohne Streuung.', c: 7125, i: 'beam', m: { line: true, dmg: 2, pierce: 20, rateX: 0.6 } },
        { n: 'Sonnenstrahl-Projektor', d: 'Ein Sonnenstrahl mit +8 Schaden, stark gegen Zeppeline.', c: 31500, i: 'crown', m: { dmg: 8, vsBoss: 3, rateX: 1.6, pierce: 40 } }
      ] },
      b: { name: 'Raketenturm', theme: 'Raketen', ups: [
        { n: 'Schnellzünder', d: '+20 % Tempo.', c: 300, i: 'gear', m: { rateX: 1.2 } },
        { n: 'Panzermunition', d: 'Trifft Eisen, durchschlägt einen Gegner mehr.', c: 600, i: 'armor', m: { ironPop: true, pierce: 1 } },
        { n: 'Raketensalve', d: 'Alle 2 s 4 zielsuchende Raketen (Fläche).', c: 2325, i: 'rocket', m: { rockets: { n: 4, every: 2, dmg: 3, splash: 30, pierce: 10 } } },
        { n: 'Raketenbatterie', d: '8 Raketen mit doppeltem Schaden.', c: 5700, i: 'rocket', m: { rockets: { n: 8, dmg: 6 } } },
        { n: 'Zeppelinjäger', d: '10 Raketen mit 20 Schaden, Zeppeline ×4.', c: 24000, i: 'crown', m: { rockets: { n: 10, dmg: 20, vsBoss: 3, every: 1.5 } } }
      ] },
      c: { name: 'Zielsystem', theme: 'Automatik & Tempo', ups: [
        { n: 'Kühlrippen', d: '+20 % Tempo: der Lauf läuft länger heiß.', c: 225, i: 'range', m: { rateX: 1.2 } },
        { n: 'Zielautomatik', d: 'Die Minigun richtet sich selbstständig auf Gegner aus (Zielwahl wird freigeschaltet). Die manuelle Schussbahn entfällt.', c: 490, i: 'radar', m: { autoAim: true } },
        { n: 'Überhitzung', d: 'Fähigkeit: 6 s dreifaches Tempo.', c: 2175, i: 'flame', m: { rateX: 1.1 }, ab: { id: 'frenzy', name: 'Überhitzung', cd: 40, dur: 6, mult: 3 } },
        { n: 'Turbolader', d: '+60 % Tempo, +1 Schaden.', c: 5400, i: 'gear', m: { rateX: 1.6, dmg: 1 } },
        { n: 'Feuersturm-Turbine', d: 'Doppeltes Tempo, Brandmunition, +2 Schaden.', c: 22500, i: 'crown', m: { rateX: 2, dmg: 2, burn: { dps: 2, dur: 2 }, dtype: 'feuer' } }
      ] }
    }
  };

  /* ================================================================ MAGIE */

  T.magier = {
    id: 'magier', name: 'Wolkenmagier', char: 'Merlo', cat: 'magie', cost: 340,
    role: 'Magischer Verteidiger',
    desc: 'Merlo schleudert zielsuchende Arkankugeln, später Feuerwände, Drachenodem und Kettenblitze. Magie prallt an Eisen ab – Feuer nicht.',
    strengths: ['Zielsuchend', 'Guter Durchschlag', 'Vielseitige Zauber'],
    weaknesses: ['Arkane Kugeln prallen an Eisen ab', 'Sieht keine Tarnung (bis Nebellicht)'],
    base: { behavior: 'thrower', dmg: 1, pierce: 3, rate: 1.1, range: 165, dtype: 'magie', homing: true, proj: 'orb', projSpeed: 520 },
    paths: {
      a: { name: 'Arkane Kraft', theme: 'Arkane Kugeln', ups: [
        { n: 'Leuchtkugeln', d: 'Durchschlag +3, mehr Reichweite.', c: 120, i: 'star', m: { pierce: 3, rangeX: 1.1 } },
        { n: 'Arkanbolzen', d: '+1 Schaden pro Treffer.', c: 465, i: 'sparkle', m: { dmg: 1 } },
        { n: 'Arkanmeister', d: '+1 Schaden, +5 Durchschlag, +25 % Tempo.', c: 1010, i: 'star', m: { dmg: 1, pierce: 5, rateX: 1.25 } },
        { n: 'Sternenfluss', d: 'Zwei Kugeln pro Zauber, +3 Schaden.', c: 6750, i: 'fan', m: { dmg: 3, multi: 1, spread: 0.2, rateX: 1.5 } },
        { n: 'Erzmagier der Wolken', d: 'Fünf Kugeln mit +8 Schaden – auch gegen Zeppeline.', c: 22500, i: 'crown', m: { dmg: 8, multi: 3, pierce: 10, vsBoss: 2, proj: 'orbGold' } }
      ] },
      b: { name: 'Feuerzauber', theme: 'Feuer', ups: [
        { n: 'Feuerball', d: 'Jeder 3. Zauber ist ein Feuerball (Fläche, trifft alles).', c: 240, i: 'fire', m: { burst: { every: 3, dmg: 1, splash: 40, dtype: 'feuer', ring: 14 } } },
        { n: 'Feuerwand', d: 'Alle 5 s brennt eine Feuerwand auf dem Weg (2 Schaden/s).', c: 675, i: 'flame', m: { patch: { every: 5, dur: 4, dps: 2, r: 34, kind: 'fire' } } },
        { n: 'Drachenodem', d: 'Speit zusätzlich Dauerflammen auf nahe Gegner.', c: 2175, i: 'dragon', m: { flame: { rate: 10, dmg: 1, range: 80, pierce: 4 } } },
        { n: 'Phönixruf', d: 'Ein Phönix kreist und brennt Gegner nieder.', c: 6750, i: 'phoenix', m: { phoenix: { dmg: 2, rate: 6, pierce: 5, range: 220 } } },
        { n: 'Ewiger Phönix', d: 'Der Phönix wird zur Feuersonne: +4 Schaden, doppeltes Tempo.', c: 31500, i: 'crown', m: { phoenix: { dmg: 6, rate: 12, pierce: 10 }, flame: { dmg: 3 } } }
      ] },
      c: { name: 'Weisheit', theme: 'Blitz & Bann', ups: [
        { n: 'Bannblick', d: '+20 % Reichweite.', c: 190, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Nebellicht', d: 'Erkennt getarnte Gegner.', c: 240, i: 'eye', m: { camo: true } },
        { n: 'Kettenblitz', d: 'Treffer springen als Blitz auf 4 Gegner über.', c: 1125, i: 'bolt', m: { chain: { n: 4, range: 100, dtype: 'energie' } } },
        { n: 'Seelenbann', d: 'Treffer bannen Tarnung und Nachwachsen, doppelt stark gegen Stein.', c: 2325, i: 'ghost', m: { stripCamo: true, stripRegen: true, vsStein: 2 } },
        { n: 'Herr der Geister', d: 'Ketten über 10 Gegner (+4 Schaden). Fähigkeit: Geistersturm.', c: 19500, i: 'crown', m: { chain: { n: 10, range: 130 }, dmg: 4 }, ab: { id: 'storm', name: 'Geistersturm', cd: 45, n: 20, dmg: 60, kind: 'ghost' } }
      ] }
    }
  };

  T.alchemist = {
    id: 'alchemist', name: 'Alchemistin', char: 'Ziva', cat: 'magie', cost: 410,
    role: 'Säure & Verstärkung',
    desc: 'Ziva wirft Säurephiolen, die jeden Gegner zersetzen, und braut Elixiere, die benachbarte Türme stärken – oder verwandelt Blei in Gold.',
    strengths: ['Säure trifft jeden Typ', 'Starke Verstärkung für Nachbarn'],
    weaknesses: ['Geringe Feuerrate', 'Sieht keine Tarnung'],
    base: { behavior: 'cannon', dmg: 1, pierce: 12, splash: 28, rate: 0.6, range: 150, dtype: 'saeure', burn: { dps: 1, dur: 2 }, proj: 'potion', projSpeed: 430 },
    paths: {
      a: { name: 'Säure', theme: 'Zersetzung', ups: [
        { n: 'Größere Phiolen', d: 'Größere Lache, 10 Gegner mehr.', c: 195, i: 'flask', m: { splash: 8, pierce: 10 } },
        { n: 'Ätzschaum', d: 'Säure brennt länger und stärker.', c: 285, i: 'acid', m: { burn: { dps: 2, dur: 3 } } },
        { n: 'Zersetzende Säure', d: '+1 Schaden, dreifach gegen Stein, stark gegen Zeppeline.', c: 860, i: 'acid', m: { dmg: 1, vsStein: 2, vsBoss: 1 } },
        { n: 'Zeppelinlöser', d: 'Säure frisst Zeppeline (×10, starker Brand).', c: 2700, i: 'target', m: { vsBoss: 8, burn: { dps: 5 } } },
        { n: 'Großer Zersetzer', d: 'Pure Zersetzung: Zeppeline ×30, Brand 18/s.', c: 22500, i: 'crown', m: { vsBoss: 20, burn: { dps: 18 }, dmg: 2 } }
      ] },
      b: { name: 'Elixiere', theme: 'Verstärkung', ups: [
        { n: 'Kraftelixier', d: 'Alle 6 s stärkt ein Elixier einen Turm in Reichweite: +20 % Tempo, +1 Schaden, +1 Durchschlag für 8 s.', c: 240, i: 'potion', m: { brew: { every: 6, n: 1, rate: 0.2, dmg: 1, pierce: 1, dur: 8 } } },
        { n: 'Starkes Gebräu', d: 'Zwei Türme gleichzeitig, +25 % Tempo, 10 s.', c: 490, i: 'potion', m: { brew: { n: 2, rate: 0.25, dur: 10 } } },
        { n: 'Dauerwirkung', d: 'Drei Türme, 14 s, +2 Durchschlag.', c: 1390, i: 'potion', m: { brew: { n: 3, dur: 14, pierce: 2 } } },
        { n: 'Verkleinerungstrank', d: 'Alle 3 s schrumpft ein Gegner bis Stein-Größe zu Rot.', c: 3525, i: 'flask', m: { shrink: { every: 3 } } },
        { n: 'Großalchemistin', d: 'Fünf Türme: +35 % Tempo, +2 Schaden, +3 Durchschlag.', c: 16500, i: 'crown', m: { brew: { n: 5, rate: 0.35, dmg: 2, pierce: 3, dur: 15 }, shrink: { every: 2 } } }
      ] },
      c: { name: 'Goldkunst', theme: 'Einkommen', ups: [
        { n: 'Wurfarm', d: '+15 % Reichweite und Tempo.', c: 150, i: 'range', m: { rangeX: 1.15, rateX: 1.15 } },
        { n: 'Trankgürtel', d: '+30 % Tempo.', c: 315, i: 'speed', m: { rateX: 1.3 } },
        { n: 'Bleigold', d: 'Jede zerstörte Eisenschicht bringt +10 Münzen.', c: 1200, i: 'coin', m: { ironCash: 10 } },
        { n: 'Stein der Weisen', d: '+350 Münzen nach jeder Welle.', c: 3000, i: 'gem', m: { income: 350 } },
        { n: 'Goldene Transmutation', d: '+1.000 Münzen nach jeder Welle, Eisen bringt +25.', c: 11625, i: 'crown', m: { income: 650, ironCash: 15, rateX: 1.5 } }
      ] }
    }
  };

  T.sturm = {
    id: 'sturm', name: 'Sturmelementar', char: 'Volta', cat: 'magie', cost: 675,
    role: 'Kettenblitz & Wirbelsturm',
    desc: 'Volta ist ein Wesen aus Gewitterwolken. Blitze springen von Gegner zu Gegner, Wirbelstürme schleudern ganze Gruppen zurück.',
    strengths: ['Trifft viele Gegner gleichzeitig', 'Energie trifft jeden Typ', 'Starke Kontrolle'],
    weaknesses: ['Teuer', 'Wenig Einzelschaden', 'Sieht keine Tarnung (bis Funkenauge)'],
    base: { behavior: 'tesla', dmg: 1, pierce: 1, rate: 1.2, range: 155, dtype: 'energie', chain: { n: 5, range: 95 } },
    paths: {
      a: { name: 'Hochspannung', theme: 'Blitze', ups: [
        { n: 'Leitbahnen', d: 'Blitze springen auf 2 Gegner mehr.', c: 315, i: 'chain', m: { chain: { n: 7 } } },
        { n: 'Überladung', d: '+1 Schaden pro Sprung.', c: 640, i: 'bolt', m: { dmg: 1 } },
        { n: 'Kugelblitz', d: '+1 Schaden, Blitze springen auf 10 Gegner.', c: 1950, i: 'bolt', m: { dmg: 1, chain: { n: 10, range: 110 } } },
        { n: 'Gewitterfront', d: 'Zwei Blitze gleichzeitig, +50 % Tempo.', c: 5400, i: 'storm', m: { multi: 1, rateX: 1.5 } },
        { n: 'Herz des Sturms', d: 'Vier Blitze, +5 Schaden, Ketten über 20 Gegner.', c: 24000, i: 'crown', m: { multi: 2, dmg: 5, chain: { n: 20, range: 130 }, vsBoss: 2 } }
      ] },
      b: { name: 'Wirbelwind', theme: 'Kontrolle', ups: [
        { n: 'Windstoß', d: '30 % der Treffer werfen Gegner zurück.', c: 240, i: 'wind', m: { knock: { dist: 20, chance: 0.3 } } },
        { n: 'Sturmböe', d: '50 % der Treffer werfen Gegner weit zurück.', c: 480, i: 'wind', m: { knock: { dist: 36, chance: 0.5 } } },
        { n: 'Wirbelsturm', d: 'Alle 3 s schleudert ein Wirbelsturm 6 Gegner weit zurück.', c: 1875, i: 'tornado', m: { tornado: { every: 3, n: 6, dist: 140 } } },
        { n: 'Orkan', d: 'Wirbelstürme erfassen 15 Gegner.', c: 4650, i: 'tornado', m: { tornado: { every: 2.5, n: 15, dist: 200 } } },
        { n: 'Auge des Orkans', d: 'Riesige Wirbel über 30 Gegner, auch Zeppeline werden gebremst.', c: 18000, i: 'crown', m: { tornado: { every: 2, n: 30, dist: 240, boss: true }, dmg: 2 } }
      ] },
      c: { name: 'Statik', theme: 'Lähmung & Licht', ups: [
        { n: 'Elektrostatik', d: '+20 % Reichweite.', c: 195, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Funkenauge', d: 'Erkennt getarnte Gegner.', c: 315, i: 'eye', m: { camo: true } },
        { n: 'Statische Ladung', d: '25 % der Treffer lähmen 0,5 s.', c: 1160, i: 'shock', m: { stun: { dur: 0.5, chance: 0.25 } } },
        { n: 'Ionensturm', d: '+30 % Tempo. Türme in Reichweite feuern 10 % schneller.', c: 3150, i: 'cloud', m: { rateX: 1.3, auraRate: 0.1 } },
        { n: 'Donnerfürst', d: 'Fähigkeit: Blitzschlag auf die 20 stärksten Gegner (120 Schaden). +50 % Tempo.', c: 13500, i: 'crown', m: { rateX: 1.5, dmg: 1 }, ab: { id: 'storm', name: 'Donnerschlag', cd: 40, n: 20, dmg: 120, kind: 'bolt' } }
      ] }
    }
  };

  /* ================================================================ SUPPORT */

  T.frost = {
    id: 'frost', name: 'Frostaffe', char: 'Yuki', cat: 'support', cost: 340,
    role: 'Verlangsamung',
    desc: 'Yuki friert alle Gegner in der Nähe kurz ein. Eingefrorene stehen still – perfekt, um starken Türmen Zeit zu verschaffen.',
    strengths: ['Friert ganze Gruppen ein', 'Bremst Zeppeline', 'Trifft Getarnte'],
    weaknesses: ['Kleine Reichweite', 'Weiß und Sturm sind immun', 'Wenig Schaden'],
    base: { behavior: 'pulse', dmg: 1, pierce: 40, rate: 0.6, range: 95, dtype: 'frost', freeze: { dur: 1.2 }, bossSlow: 0.3 },
    paths: {
      a: { name: 'Kältewelle', theme: 'Einfrieren', ups: [
        { n: 'Eisige Nachwirkung', d: 'Aufgetaute Gegner bleiben 1,5 s um 50 % langsamer.', c: 165, i: 'snow', m: { slow: { pct: 0.5, dur: 1.5 } } },
        { n: 'Kälteschock', d: 'Gegner bleiben länger gefroren.', c: 285, i: 'ice', m: { freeze: { dur: 1.7 } } },
        { n: 'Eisklingen', d: '+1 Schaden, mehr Durchschlag.', c: 1125, i: 'blade', m: { dmg: 1, pierce: 20 } },
        { n: 'Absolute Kälte', d: 'Fähigkeit: friert alle normalen Gegner 4 s ein, Zeppeline 50 % langsamer.', c: 2400, i: 'snow', ab: { id: 'freezeAll', name: 'Absolute Kälte', cd: 50, dur: 4 }, m: { bossSlow: 0.1 } },
        { n: 'Eiszeit', d: 'Dauerhafte Kältezone (−40 %), Fähigkeit 6 s, +3 Schaden.', c: 15750, i: 'crown', ab: { id: 'freezeAll', name: 'Eiszeit', cd: 45, dur: 6 }, m: { blizzard: { slow: 0.4 }, dmg: 3, bossSlow: 0.15 } }
      ] },
      b: { name: 'Eisfelder', theme: 'Fläche', ups: [
        { n: 'Weite Kälte', d: '+25 % Reichweite.', c: 165, i: 'range', m: { rangeX: 1.25 } },
        { n: 'Gefrierpunkt', d: '+30 % Tempo.', c: 315, i: 'speed', m: { rateX: 1.3 } },
        { n: 'Eisspur', d: 'Alle 4 s entsteht ein Eisfeld auf dem Weg (−50 %).', c: 1125, i: 'ice', m: { patch: { every: 4, dur: 5, slow: 0.5, r: 36, kind: 'ice' } } },
        { n: 'Gletscherhauch', d: 'Zeppeline werden deutlich stärker gebremst; +20 % Reichweite.', c: 2700, i: 'cloud', m: { bossSlow: 0.2, rangeX: 1.2 } },
        { n: 'Ewiger Winter', d: '+40 % Reichweite, +50 % Tempo, +3 Schaden.', c: 16500, i: 'crown', m: { rangeX: 1.4, rateX: 1.5, dmg: 3, bossSlow: 0.1, pierce: 40 } }
      ] },
      c: { name: 'Raureif', theme: 'Unterstützung', ups: [
        { n: 'Frostkristall', d: 'Türme in Reichweite +10 % Reichweite.', c: 135, i: 'gem', m: { auraRange: 0.1 } },
        { n: 'Raureif', d: 'Gefrorene Gegner verlieren ihre Tarnung.', c: 285, i: 'moon', m: { stripCamo: true } },
        { n: 'Sprödes Eis', d: 'Getroffene erleiden 2 s lang +1 Schaden von jedem Treffer.', c: 975, i: 'ice', m: { brittle: { add: 1, dur: 2 } } },
        { n: 'Kälteschmiede', d: 'Türme in Reichweite treffen auch Weiß und Sturm mit Frost.', c: 2250, i: 'snow', m: { auraWhite: true, brittle: { dur: 3 } } },
        { n: 'Herz des Nordens', d: 'Spröde +3, Türme in Reichweite +15 % Tempo.', c: 13125, i: 'crown', m: { brittle: { add: 3 }, auraRate: 0.15 } }
      ] }
    }
  };

  T.ingenieur = {
    id: 'ingenieur', name: 'Ingenieurin', char: 'Nell', cat: 'support', cost: 300,
    role: 'Technische Unterstützung',
    desc: 'Nell schießt mit der Nagelpistole, baut Geschütze und Stachelfallen und überlädt benachbarte Türme.',
    strengths: ['Baut zusätzliche Geschütze', 'Fallen auf dem Weg', 'Überladung für Nachbarn'],
    weaknesses: ['Wenig eigener Schaden', 'Prallt an Eisen ab (bis Panzernägel)'],
    base: { behavior: 'thrower', dmg: 1, pierce: 3, rate: 1.4, range: 140, dtype: 'spitz', proj: 'nail', projSpeed: 760 },
    paths: {
      a: { name: 'Geschütze', theme: 'Geschützbau', ups: [
        { n: 'Mini-Geschütz', d: 'Baut alle 10 s ein Geschütz (max. 2, 25 s).', c: 340, i: 'turret', m: { sentry: { max: 2, every: 10, life: 25, dmg: 1, rate: 2.2, range: 115, pierce: 2, dtype: 'spitz', kind: 'mini' } } },
        { n: 'Schnellbau', d: 'Alle 6 s ein Geschütz, max. 3.', c: 465, i: 'wrench', m: { sentry: { max: 3, every: 6 } } },
        { n: 'Schwere Geschütze', d: 'Wuchtgeschosse (treffen Eisen), 2 Schaden, Durchschlag 4.', c: 1500, i: 'turret', m: { sentry: { dmg: 2, pierce: 4, dtype: 'wucht', kind: 'heavy' } } },
        { n: 'Kanonen-Geschütze', d: 'Geschütze feuern explosive Granaten (3 Schaden, Fläche).', c: 3750, i: 'bomb', m: { sentry: { dmg: 3, splash: 30, dtype: 'expl', pierce: 10, kind: 'boom', rate: 1.6 } } },
        { n: 'Geschützfabrik', d: 'Sechs Geschütze, alle 3 s ein neues, 6 Schaden.', c: 19500, i: 'crown', m: { sentry: { max: 6, every: 3, dmg: 6, life: 40, kind: 'mega' } } }
      ] },
      b: { name: 'Nagelfallen', theme: 'Fallen', ups: [
        { n: 'Schnellnagler', d: '+40 % Tempo.', c: 195, i: 'speed', m: { rateX: 1.4 } },
        { n: 'Panzernägel', d: 'Nägel treffen Eisen, +3 Durchschlag.', c: 390, i: 'nail', m: { ironPop: true, pierce: 3 } },
        { n: 'Stachelfallen', d: 'Alle 6 s ein Stachelhaufen auf dem Weg (20 Treffer).', c: 1010, i: 'spikes', m: { spikes: { every: 6, pierce: 20, dmg: 1, life: 20 } } },
        { n: 'Bodenminen', d: 'Alle 4 s eine Stachelmine: 3 Schaden, 40 Treffer.', c: 2925, i: 'mine', m: { spikes: { every: 4, pierce: 40, dmg: 3, kind: 'mine' } } },
        { n: 'Fallenmeisterin', d: 'Alle 2 s eine Großmine: 8 Schaden, 80 Treffer.', c: 11625, i: 'crown', m: { spikes: { every: 2, pierce: 80, dmg: 8, kind: 'mega' } } }
      ] },
      c: { name: 'Technik', theme: 'Unterstützung', ups: [
        { n: 'Radar', d: 'Nell und ihre Geschütze erkennen Tarnung.', c: 165, i: 'radar', m: { camo: true } },
        { n: 'Kalibrierung', d: 'Türme in Reichweite +10 % Reichweite.', c: 315, i: 'wrench', m: { auraRange: 0.1 } },
        { n: 'Überladestation', d: 'Fähigkeit: Türme in Reichweite feuern 8 s doppelt so schnell.', c: 1200, i: 'bolt', ab: { id: 'overdrive', name: 'Überladung', cd: 50, dur: 8, mult: 2 }, m: {} },
        { n: 'Störsender', d: 'Nägel bannen Nachwachsen, doppelt stark gegen Stein.', c: 2700, i: 'radar', m: { stripRegen: true, vsStein: 2, dmg: 1 } },
        { n: 'Chefingenieurin', d: 'Überladung 12 s, Türme in Reichweite dauerhaft +15 % Tempo.', c: 13875, i: 'crown', ab: { id: 'overdrive', name: 'Großüberladung', cd: 45, dur: 12, mult: 2 }, m: { auraRate: 0.15, dmg: 2 } }
      ] }
    }
  };

  T.zelt = {
    id: 'zelt', name: 'Affenzelt', char: 'Mama Bongo', cat: 'support', cost: 750,
    role: 'Verstärkung (Buffs)',
    desc: 'Ein gemütliches Zeltlager: Mama Bongo greift nicht selbst an, kümmert sich aber um alle Türme in Reichweite. Anfangs gibt es mehr Reichweite – mit Upgrades auch Tempo, Schaden, Tarnsicht, Eisen-Durchschlag und Rabatte.',
    strengths: ['Verstärkt alle Türme in Reichweite', 'Tarnsicht und Rabatte für Nachbarn'],
    weaknesses: ['Kein eigener Schaden', 'Gleiche Auren stapeln nicht'],
    base: { behavior: 'support', dmg: 0, pierce: 0, rate: 0, range: 160, dtype: 'wucht', auraRange: 0.1 },
    paths: {
      a: { name: 'Lagerfeuer', theme: 'Tempo & Schaden', ups: [
        { n: 'Knisterndes Feuer', d: 'Türme in Reichweite +10 % Tempo.', c: 600, i: 'fire', m: { auraRate: 0.1 } },
        { n: 'Gemeinsames Mahl', d: 'Türme in Reichweite +15 % Tempo.', c: 1050, i: 'bag', m: { auraRate: 0.05 } },
        { n: 'Kriegsrat', d: 'Türme in Reichweite +1 Schaden.', c: 2400, i: 'flag', m: { auraDmg: 1 } },
        { n: 'Zeltfest', d: 'Fähigkeit: Türme in Reichweite 8 s doppelt so schnell.', c: 7500, i: 'bolt', ab: { id: 'overdrive', name: 'Zeltfest', cd: 50, dur: 8, mult: 2 }, m: {} },
        { n: 'Großes Hauptquartier', d: 'Türme in Reichweite +25 % Tempo und +2 Schaden.', c: 18750, i: 'crown', m: { auraRate: 0.1, auraDmg: 1 } }
      ] },
      b: { name: 'Wachposten', theme: 'Wahrnehmung', ups: [
        { n: 'Weites Lager', d: '+20 % Reichweite der Aura.', c: 195, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Signalfeuer', d: 'Türme in Reichweite erkennen Tarnung.', c: 410, i: 'eye', m: { auraCamo: true } },
        { n: 'Schmiedefeuer', d: 'Türme in Reichweite treffen Eisen.', c: 1425, i: 'armor', m: { auraIron: true } },
        { n: 'Glutbanner', d: 'Explosionen in Reichweite treffen Schwarz/Sturm, Frost trifft Weiß.', c: 3150, i: 'flame', m: { auraDark: true, auraWhite: true } },
        { n: 'Feldherrenzelt', d: 'Türme in Reichweite +3 Durchschlag und +10 % Reichweite.', c: 12375, i: 'crown', m: { auraPierce: 3, auraRange: 0.1 } }
      ] },
      c: { name: 'Versorgung', theme: 'Rabatte', ups: [
        { n: 'Feldküche', d: 'Türme in Reichweite +1 Durchschlag.', c: 240, i: 'bag', m: { auraPierce: 1 } },
        { n: 'Nachschub', d: 'Türme und Upgrades in Reichweite 10 % billiger.', c: 490, i: 'coin', m: { auraDiscount: 0.1 } },
        { n: 'Waffenkammer', d: '+2 Durchschlag, 15 % Rabatt.', c: 1275, i: 'shield', m: { auraPierce: 1, auraDiscount: 0.05 } },
        { n: 'Kriegskasse', d: 'Zerstörte Schichten in Reichweite bringen 15 % mehr Münzen.', c: 3750, i: 'bank', m: { auraCash: 0.15 } },
        { n: 'Quartiermeister', d: '25 % Rabatt, +3 Durchschlag in Reichweite.', c: 13500, i: 'crown', m: { auraDiscount: 0.1, auraPierce: 1 } }
      ] }
    }
  };

  T.handel = {
    id: 'handel', name: 'Handelsposten', char: 'Goldie', cat: 'support', cost: 825,
    role: 'Ressourcenproduktion',
    desc: 'Goldie verkauft Wolkenfrüchte an vorbeiziehende Luftschiffe. Während jeder Welle fallen Münzsäcke, die automatisch eingesammelt werden.',
    strengths: ['Erzeugt Münzen', 'Zahlt sich über viele Wellen aus'],
    weaknesses: ['Greift nicht an', 'Braucht Zeit, um sich zu lohnen'],
    base: { behavior: 'merchant', dmg: 0, pierce: 0, rate: 0, range: 120, dtype: 'wucht', sacks: { n: 4, amt: 20 } },
    paths: {
      a: { name: 'Ernte', theme: 'Mehr Säcke', ups: [
        { n: 'Größere Säcke', d: '+8 Münzen pro Sack.', c: 360, i: 'bag', m: { sacks: { amt: 28 } } },
        { n: 'Mehr Kisten', d: '+2 Säcke pro Welle.', c: 490, i: 'bag', m: { sacks: { n: 6 } } },
        { n: 'Lagerhaus', d: '8 Säcke à 48 Münzen.', c: 2175, i: 'chart', m: { sacks: { n: 8, amt: 48 } } },
        { n: 'Handelskontor', d: '12 Säcke à 64 Münzen.', c: 5100, i: 'chart', m: { sacks: { n: 12, amt: 64 } } },
        { n: 'Wolkenhandels-Imperium', d: '16 Säcke à 160 Münzen.', c: 31500, i: 'crown', m: { sacks: { n: 16, amt: 160 } } }
      ] },
      b: { name: 'Bank', theme: 'Zinsen', ups: [
        { n: 'Spardose', d: '+50 Münzen nach jeder Welle.', c: 300, i: 'coin', m: { income: 50 } },
        { n: 'Zinsen', d: 'Nach jeder Welle 3 % Zinsen auf dein Geld (max. 300).', c: 710, i: 'bank', m: { interest: { pct: 0.03, cap: 300 } } },
        { n: 'Tresor', d: '5 % Zinsen, max. 600.', c: 1950, i: 'bank', m: { interest: { pct: 0.05, cap: 600 } } },
        { n: 'Großbank', d: '6 % Zinsen (max. 1.500). Fähigkeit: 1.500 Münzen sofort.', c: 4650, i: 'chart', m: { interest: { pct: 0.06, cap: 1500 } }, ab: { id: 'gold', name: 'Kredit', cd: 60, amt: 1500 } },
        { n: 'Goldreserve', d: '8 % Zinsen (max. 3.500). Fähigkeit: 5.000 Münzen.', c: 19500, i: 'crown', m: { interest: { pct: 0.08, cap: 3500 } }, ab: { id: 'gold', name: 'Goldreserve', cd: 60, amt: 5000 } }
      ] },
      c: { name: 'Markt', theme: 'Kopfgeld', ups: [
        { n: 'Marktschreier', d: 'Zerstörte Schichten in Reichweite bringen 5 % mehr.', c: 165, i: 'flag', m: { auraCash: 0.05 } },
        { n: 'Lieferkarren', d: '+1 Sack pro Welle, +20 % Reichweite.', c: 390, i: 'bag', m: { sacksExtra: 1, rangeX: 1.2 } },
        { n: 'Wechselstube', d: 'Schichten in Reichweite bringen 12 % mehr.', c: 1200, i: 'coin', m: { auraCash: 0.07 } },
        { n: 'Kopfgeldbüro', d: '+20 % Münzen in Reichweite, +200 nach jeder Welle.', c: 3450, i: 'bank', m: { auraCash: 0.08, income: 200 } },
        { n: 'Handelsmagnatin', d: '+30 % Münzen in Reichweite, insgesamt +1.000 nach jeder Welle.', c: 15000, i: 'crown', m: { auraCash: 0.1, income: 800, rangeX: 1.3 } }
      ] }
    }
  };

  /* ================================================================ NEUE VERTEIDIGER */

  T.bumerang = {
    id: 'bumerang', name: 'Bumerangwerfer', char: 'Kori', cat: 'basis', cost: 280,
    role: 'Trifft Gegner auf Hin- und Rückweg',
    desc: 'Koris Bumerang fliegt in einer weiten Kurve über die Gegner hinweg und kehrt zurück – und trifft auf dem Rückweg erneut. Mit jedem Umlauf werden Gruppen dünner. Später kreist das Wurfholz mehrfach, bevor es zurückkommt.',
    strengths: ['Trifft jeden Gegner mehrfach', 'Durchbohrt Reihen auf beiden Wegen', 'Günstig'],
    weaknesses: ['Kein Zielsuchen: die Kurve kann Läufer verfehlen', 'Prallt an Eisen ab (bis Stahlrand)', 'Sieht keine Tarnung (bis Adleraugen)'],
    base: { behavior: 'boomer', dmg: 1, pierce: 4, rate: 1.0, range: 175, dtype: 'spitz', proj: 'boomerang', projSpeed: 520, loops: 1 },
    paths: {
      a: { name: 'Flugbahn', theme: 'Umläufe & Reichweite', ups: [
        { n: 'Weite Kurve', d: 'Das Wurfholz fliegt 20 % weiter hinaus.', c: 90, i: 'range', m: { rangeX: 1.2 } },
        { n: 'Doppelflug', d: 'Das Bumerang fliegt zwei Umläufe, bevor es zurückkehrt – jeder Umlauf trifft neu.', c: 330, i: 'fan', m: { loops: 1 } },
        { n: 'Glasbumerang', d: 'Leicht und schnell: +1 Schaden, vier Gegner mehr pro Umlauf.', c: 760, i: 'blade', m: { dmg: 1, pierce: 4, projSpeed: 120 } },
        { n: 'Dauerkreisel', d: 'Vier Umläufe pro Wurf und sechs Gegner mehr pro Umlauf.', c: 2600, i: 'tornado', m: { loops: 2, pierce: 6 } },
        { n: 'Sturmwirbel-Bumerang', d: 'Sechs Umläufe, +3 Schaden, stark gegen Zeppeline.', c: 12750, i: 'crown', m: { loops: 2, dmg: 3, vsBoss: 2, pierce: 8 } }
      ] },
      b: { name: 'Schärfe', theme: 'Schaden', ups: [
        { n: 'Scharfe Kanten', d: '+1 Schaden pro Treffer.', c: 140, i: 'blade', m: { dmg: 1 } },
        { n: 'Stahlrand', d: 'Die Kanten treffen auch Eisen.', c: 330, i: 'armor', m: { ironPop: true, pierce: 2 } },
        { n: 'Sägeblatt', d: 'Ein rotierendes Sägeblatt: +2 Schaden, +5 Gegner pro Umlauf.', c: 1100, i: 'swords', m: { dmg: 2, pierce: 5, proj: 'boomSaw' } },
        { n: 'Flammenbogen', d: 'Das Wurfholz brennt: Feuer trifft alles, Gegner brennen nach.', c: 3250, i: 'fire', m: { dtype: 'feuer', burn: { dps: 3, dur: 3 }, proj: 'boomFire' } },
        { n: 'Himmelssäge', d: 'Eine Säge aus Wolkenstahl: +8 Schaden, Zeppeline ×4.', c: 15750, i: 'crown', m: { dmg: 8, vsBoss: 3, pierce: 10, proj: 'boomGold' } }
      ] },
      c: { name: 'Wurfkunst', theme: 'Tempo & Menge', ups: [
        { n: 'Schnelle Hand', d: '+25 % Tempo.', c: 120, i: 'speed', m: { rateX: 1.25 } },
        { n: 'Zwei Bumerangs', d: 'Zwei Bumerangs pro Wurf in leicht versetzten Kurven.', c: 350, i: 'fan', m: { multi: 1, spread: 0.42 } },
        { n: 'Adleraugen', d: 'Kori erkennt getarnte Gegner.', c: 520, i: 'eye', m: { camo: true } },
        { n: 'Dreierwurf', d: 'Drei Bumerangs pro Wurf, +20 % Tempo.', c: 2500, i: 'fan', m: { multi: 1, rateX: 1.2 } },
        { n: 'Bumerang-Meisterin', d: 'Fünf Bumerangs pro Wurf bei +50 % Tempo.', c: 11250, i: 'crown', m: { multi: 2, rateX: 1.5, dmg: 1 } }
      ] }
    }
  };

  T.moerser = {
    id: 'moerser', name: 'Mörserschützin', char: 'Pippa', cat: 'militaer', cost: 600,
    role: 'Artillerie mit Zielpunkt auf der ganzen Karte',
    desc: 'Pippa schießt Granaten in hohem Bogen – ihre Reichweite umfasst die gesamte Karte. Du legst einen festen Zielpunkt fest, den sie dauerhaft beschießt, solange Gegner angreifen. Sie schwenkt nicht von allein auf andere Gegner um; das Zielradar (Pfad Feuerleitstand, Stufe 2) schaltet die automatische Zielwahl frei. Nähere Punkte als 80 kann sie nicht erreichen.',
    strengths: ['Reichweite: ganze Karte', 'Großer Flächenschaden', 'Zielpunkt frei wählbar'],
    weaknesses: ['Langsam', 'Trifft nur den gewählten Punkt', 'Wirkt nicht gegen Schwarz und Sturm (bis Sprengkopf)'],
    base: { behavior: 'mortar', dmg: 2, pierce: 18, splash: 48, rate: 0.42, range: 520, minRange: 80, scatter: 30, dtype: 'expl', proj: 'shell', projSpeed: 330 },
    paths: {
      a: { name: 'Kaliber', theme: 'Sprengkraft', ups: [
        { n: 'Größere Granaten', d: 'Größerer Explosionsradius, +1 Schaden.', c: 280, i: 'bomb', m: { splash: 12, dmg: 1 } },
        { n: 'Schwere Granaten', d: '+2 Schaden, zehn Gegner mehr pro Explosion.', c: 640, i: 'bomb', m: { dmg: 2, pierce: 10 } },
        { n: 'Bunkerbrecher', d: '+4 Schaden, stark gegen Stein und verstärkte Gegner; Explosionen treffen Schwarz und Sturm.', c: 1900, i: 'armor', m: { dmg: 4, vsStein: 4, darkPop: true } },
        { n: 'Zeppelin-Haubitze', d: 'Panzerbrechende Sprengköpfe: Zeppeline erleiden das Sechsfache.', c: 4500, i: 'target', m: { vsBoss: 5, dmg: 6 } },
        { n: 'Himmelsdonner', d: 'Gigantische Explosionen: +30 Schaden, größerer Radius, Zeppeline ×9.', c: 22500, i: 'crown', m: { dmg: 30, splash: 22, vsBoss: 8, pierce: 20 } }
      ] },
      b: { name: 'Munition', theme: 'Sonderladungen', ups: [
        { n: 'Schnelllader', d: '+30 % Tempo.', c: 240, i: 'speed', m: { rateX: 1.3 } },
        { n: 'Streugranaten', d: 'Jede Explosion verteilt 6 kleine Sprengsätze.', c: 800, i: 'cluster', m: { cluster: { n: 6, r: 28, dmg: 2, pierce: 10 } } },
        { n: 'Napalm', d: 'Jeder Einschlag hinterlässt ein Feuerfeld (3 Schaden/s, 4 s).', c: 2300, i: 'fire', m: { napalm: { dps: 3, dur: 4, r: 40 } } },
        { n: 'Schockgranaten', d: 'Explosionen lähmen normale Gegner 0,8 s, größerer Radius.', c: 3900, i: 'shock', m: { stun: { dur: 0.8, chance: 1 }, splash: 10 } },
        { n: 'Feuerhagel', d: '14 Streugranaten, starkes Napalm und +50 % Tempo.', c: 18000, i: 'crown', m: { cluster: { n: 14, dmg: 3 }, napalm: { dps: 8, dur: 5, r: 54 }, rateX: 1.5 } }
      ] },
      c: { name: 'Feuerleitstand', theme: 'Reichweite & Sperrfeuer', ups: [
        { n: 'Richtlafette', d: 'Genauere Granaten: Die Streuung um den Zielpunkt halbiert sich.', c: 180, i: 'range', m: { scatterX: 0.5 } },
        { n: 'Zielradar', d: 'Automatische Zielwahl: Pippa sucht sich selbst Gegner (Reichweite 520), der feste Zielpunkt entfällt. Erkennt Getarnte.', c: 420, i: 'radar', m: { camo: true, autoAim: true } },
        { n: 'Sperrfeuer', d: 'Fähigkeit: 14 Granaten gehen auf die Gegner nieder (6 Schaden, Fläche).', c: 2400, i: 'rain', m: {}, ab: { id: 'rain', name: 'Sperrfeuer', cd: 40, n: 14, dmg: 6, pierce: 12, r: 40, kind: 'shell' } },
        { n: 'Doppelrohr', d: 'Zwei Granaten pro Schuss.', c: 5100, i: 'cluster', m: { multi: 1 } },
        { n: 'Artilleriekommandantin', d: 'Drei Granaten pro Schuss, Sperrfeuer mit 32 Granaten.', c: 19500, i: 'crown', m: { multi: 1, rateX: 1.3 }, ab: { id: 'rain', name: 'Vernichtungsfeuer', cd: 35, n: 32, dmg: 14, pierce: 16, r: 46, kind: 'shell' } }
      ] }
    }
  };

  T.druide = {
    id: 'druide', name: 'Dornendruidin', char: 'Flora', cat: 'magie', cost: 390,
    role: 'Dornenhagel & Wurzelfallen',
    desc: 'Flora schleudert einen Hagel aus Dornen im Fächer – auf kurze Distanz verheerend. Wurzeln halten Gegner fest, Blütenstaub treibt die Türme in der Nähe an.',
    strengths: ['Dornenfächer trifft viele Gegner', 'Wurzeln halten Gegner fest', 'Segen für Nachbarn'],
    weaknesses: ['Kurze Reichweite', 'Dornen prallen an Eisen ab (bis Giftdornen)', 'Sieht keine Tarnung (bis Dornenblick)'],
    base: { behavior: 'thrower', dmg: 1, pierce: 2, rate: 1.25, range: 135, dtype: 'spitz', proj: 'thorn', projSpeed: 700, multi: 2, spread: 0.3 },
    paths: {
      a: { name: 'Dornen', theme: 'Fächer & Gift', ups: [
        { n: 'Spitzere Dornen', d: 'Jeder Dorn durchbohrt einen Gegner mehr.', c: 120, i: 'nail', m: { pierce: 1 } },
        { n: 'Dornenhagel', d: 'Zwei Dornen mehr pro Wurf.', c: 360, i: 'fan', m: { multi: 2, spread: 0.08 } },
        { n: 'Giftdornen', d: 'Dornen mit Pflanzengift: treffen Eisen, Getroffene werden vergiftet (2 Schaden/s).', c: 980, i: 'acid', m: { ironPop: true, burn: { dps: 2, dur: 3 } } },
        { n: 'Dornenorkan', d: 'Vier Dornen mehr und +30 % Tempo.', c: 3000, i: 'storm', m: { multi: 4, rateX: 1.3, spread: 0.1 } },
        { n: 'Waldgeist-Salve', d: 'Ein Orkan aus 13 Dornen mit +3 Schaden, stark gegen Zeppeline.', c: 16500, i: 'crown', m: { multi: 4, dmg: 3, vsBoss: 2, pierce: 3 } }
      ] },
      b: { name: 'Wurzeln', theme: 'Festhalten', ups: [
        { n: 'Wurzelgriff', d: 'Alle 5 s wächst ein Wurzelfeld auf dem Weg (−60 % Tempo, 4 s).', c: 240, i: 'wind', m: { patch: { every: 5, dur: 4, slow: 0.6, r: 36, kind: 'vine' } } },
        { n: 'Dornenranken', d: 'Das Feld verletzt Gegner (2 Schaden/s).', c: 560, i: 'spikes', m: { patch: { dps: 2, dtype: 'wucht' } } },
        { n: 'Würgeranken', d: 'Gegner im Feld sitzen fest (normale Gegner stehen still), Feld alle 4 s.', c: 1900, i: 'ghost', m: { patch: { root: true, every: 4, dur: 3, r: 40 } } },
        { n: 'Dschungelwall', d: 'Größere Felder, alle 3 s, 4 Schaden/s.', c: 4200, i: 'tornado', m: { patch: { every: 3, r: 50, dps: 4 } } },
        { n: 'Weltenbaum', d: 'Riesige Wurzelfelder alle 2 s mit 8 Schaden/s.', c: 18000, i: 'crown', m: { patch: { every: 2, r: 64, dps: 8, dur: 4 } } }
      ] },
      c: { name: 'Segen', theme: 'Unterstützung', ups: [
        { n: 'Wolkenbeeren', d: '+60 Münzen nach jeder Welle.', c: 150, i: 'coin', m: { income: 60 } },
        { n: 'Blütenstaub', d: 'Türme in Reichweite feuern 8 % schneller.', c: 420, i: 'sparkle', m: { auraRate: 0.08, rangeX: 1.15 } },
        { n: 'Dornenblick', d: 'Flora erkennt getarnte Gegner.', c: 520, i: 'eye', m: { camo: true } },
        { n: 'Fruchtsegen', d: 'Fähigkeit: Reiche Ernte bringt sofort 900 Münzen.', c: 2800, i: 'bag', m: { income: 100 }, ab: { id: 'gold', name: 'Reiche Ernte', cd: 60, amt: 900 } },
        { n: 'Lebensbaum', d: 'Türme in Reichweite: +15 % Tempo, +1 Durchschlag. +250 Münzen nach jeder Welle.', c: 14250, i: 'crown', m: { auraRate: 0.07, auraPierce: 1, income: 250, rangeX: 1.1 }, ab: { id: 'gold', name: 'Lebensernte', cd: 50, amt: 2200 } }
      ] }
    }
  };

  T.kleber = {
    id: 'kleber', name: 'Klebeschleuder', char: 'Gummo', cat: 'support', cost: 285,
    role: 'Verlangsamung durch Kleber',
    desc: 'Gummo schleudert Klebeklumpen auf Gegner. Verklebte Kapseln werden langsamer – später zersetzt der Kleber sie, hält Zeppeline zurück oder legt ganze Klebeteppiche aus.',
    strengths: ['Bremst jeden Gegnertyp (auch Weiß und Schwarz)', 'Klebeteppich verlangsamt ganze Gruppen', 'Billig'],
    weaknesses: ['Kaum Schaden', 'Zeppeline werden nur halb so stark gebremst', 'Kurze Reichweite'],
    base: { behavior: 'thrower', dmg: 0, pierce: 1, rate: 1.5, range: 165, dtype: 'wucht', proj: 'glue', projSpeed: 620, homing: true, slow: { pct: 0.35, dur: 2.4 } },
    paths: {
      a: { name: 'Klebstoff', theme: 'Verlangsamung', ups: [
        { n: 'Zäher Kleber', d: 'Verlangsamt um 50 % für 3 s.', c: 120, i: 'snow', m: { slow: { pct: 0.5, dur: 3 } } },
        { n: 'Doppelschicht', d: 'Der Klumpen verklebt drei Gegner statt einen.', c: 280, i: 'chain', m: { pierce: 2 } },
        { n: 'Superkleber', d: 'Verlangsamt um 70 % für 6 s.', c: 900, i: 'ice', m: { slow: { pct: 0.7, dur: 6 } } },
        { n: 'Ätzharz', d: 'Der Kleber zersetzt Kapseln: 3 Schaden pro Sekunde für 6 s.', c: 2800, i: 'acid', m: { burn: { dps: 3, dur: 6 }, dmg: 1 } },
        { n: 'Erstarrung', d: 'Getroffene erstarren 1 s komplett und bleiben 8 s um 80 % langsamer.', c: 14250, i: 'crown', m: { freeze: { dur: 1 }, slow: { pct: 0.8, dur: 8 }, bossSlow: 0.3 } }
      ] },
      b: { name: 'Streuung', theme: 'Menge & Felder', ups: [
        { n: 'Doppelwurf', d: 'Zwei Klumpen pro Wurf.', c: 190, i: 'fan', m: { multi: 1, spread: 0.2 } },
        { n: 'Kleberspritzer', d: 'Der Klumpen zerplatzt und verklebt Gegner im Umkreis.', c: 540, i: 'flask', m: { splash: 30, pierce: 6 } },
        { n: 'Klebeteppich', d: 'Alle 4 s entsteht ein Klebefeld auf dem Weg (−60 %, 5 s).', c: 1500, i: 'cloud', m: { patch: { every: 4, dur: 5, slow: 0.6, r: 38, kind: 'glue' } } },
        { n: 'Klebe-Regen', d: 'Fähigkeit: verklebt alle Gegner auf der Karte 8 s lang (−60 %).', c: 3600, i: 'rain', m: {}, ab: { id: 'slowAll', name: 'Klebe-Regen', cd: 45, dur: 8, pct: 0.6 } },
        { n: 'Klebestrom', d: 'Drei Klumpen pro Wurf, +60 % Tempo, größere Klebefelder.', c: 15750, i: 'crown', m: { multi: 1, rateX: 1.6, patch: { r: 52, every: 3 } }, ab: { id: 'slowAll', name: 'Klebeflut', cd: 40, dur: 10, pct: 0.75 } }
      ] },
      c: { name: 'Chemie', theme: 'Wirkstoffe', ups: [
        { n: 'Schnelle Pumpe', d: '+30 % Tempo.', c: 140, i: 'speed', m: { rateX: 1.3 } },
        { n: 'Klebesicht', d: 'Kleber enttarnt Getroffene, Gummo erkennt Tarnung.', c: 300, i: 'eye', m: { camo: true, stripCamo: true } },
        { n: 'Sprödmacher', d: 'Verklebte erleiden 3 s lang +1 Schaden von jedem Treffer.', c: 950, i: 'ice', m: { brittle: { add: 1, dur: 3 } } },
        { n: 'Haftgift', d: 'Starkes Gift: 6 Schaden pro Sekunde für 5 s.', c: 3000, i: 'flask', m: { burn: { dps: 6, dur: 5 }, dmg: 1 } },
        { n: 'Sprengkleber', d: 'Jeder 3. Klumpen explodiert (8 Schaden, Fläche), Spröde +3.', c: 13500, i: 'crown', m: { burst: { every: 3, dmg: 8, splash: 46, dtype: 'expl', ring: 16 }, brittle: { add: 3 } } }
      ] }
    }
  };

  /* ================================================================ HELDEN */
  /* Ein Held pro Partie: wird vor dem Spiel gewählt, kostet einmalig Geld, kann nicht verkauft werden und steigt
     automatisch im Level auf (Erfahrung aus zerstörten Schichten und abgeschlossenen Wellen). Jede Stufe in `paths.a`
     entspricht einem Level (Level = Zahl abgeschlossener Stufen + 1), damit Werte, Anzeige und Grafik denselben Weg
     wie normale Verteidiger nutzen. */
  const HERO_XP = [0, 150, 400, 800, 1350, 2050, 3000, 4200, 5700, 7500];   // benötigte Erfahrung für Level 1–10
  const EMPTY_PATH = { name: '', theme: '', ups: [] };

  T.hero_pyra = {
    id: 'hero_pyra', hero: true, name: 'Pyra', char: 'Pyra', cat: 'hero', cost: 850,
    title: 'Phönixflüglerin',
    role: 'Held · Feuer & Flächenbrand',
    desc: 'Pyra ist eine Flugakrobatin mit Phönixschwingen. Ihre Feuerbälle suchen sich selbst ihr Ziel und setzen Gegner in Brand. Mit jedem Level wachsen ihr Gefieder, ihr Feuer und ihre Macht – bis zur Wiedergeburt aus der Asche.',
    strengths: ['Zielsuchende Feuerbälle', 'Brand trifft jeden Gegner', 'Aura und Fähigkeiten ab Level 5'],
    weaknesses: ['Teuer', 'Wächst erst mit der Zeit', 'Kann nicht verkauft werden'],
    base: { behavior: 'thrower', dmg: 1, pierce: 2, rate: 1.25, range: 185, dtype: 'feuer', proj: 'fireball', projSpeed: 640, homing: true, burn: { dps: 1, dur: 2 } },
    paths: {
      a: { name: 'Level', theme: 'Erfahrung', ups: [
        { n: 'Glutfunke', d: 'Level 2: +1 Schaden.', c: 0, i: 'fire', m: { dmg: 1 } },
        { n: 'Feuerball', d: 'Level 3: Jeder 4. Wurf ist ein Feuerball mit Flächenschaden.', c: 0, i: 'flame', m: { burst: { every: 4, dmg: 1, splash: 30, dtype: 'feuer', ring: 14 } } },
        { n: 'Phönixgefährte', d: 'Level 4: Ein kleiner Phönix kreist um Pyra und brennt Gegner nieder. Pyra bekommt Schwingen.', c: 0, i: 'phoenix', m: { phoenix: { dmg: 1, rate: 2.5, pierce: 2, range: 200 } } },
        { n: 'Glutaura', d: 'Level 5: Türme in Reichweite feuern 5 % schneller.', c: 0, i: 'sparkle', m: { auraRate: 0.05, rangeX: 1.1 } },
        { n: 'Feuerregen', d: 'Level 6: Fähigkeit – ein Regen aus 16 Feuerbällen geht auf die Gegner nieder. +1 Schaden.', c: 0, i: 'rain', m: { dmg: 1 }, ab: { id: 'rain', name: 'Feuerregen', cd: 70, n: 16, dmg: 3, pierce: 4, r: 30, kind: 'fire' } },
        { n: 'Lodernde Schwingen', d: 'Level 7: Zwei Feuerbälle pro Wurf, +10 % Tempo, stärkerer Brand. Die Schwingen stehen in Flammen.', c: 0, i: 'fan', m: { multi: 1, spread: 0.2, rateX: 1.1, burn: { dps: 2, dur: 3 } } },
        { n: 'Inferno', d: 'Level 8: Jeder 3. Wurf explodiert stärker (3 Schaden), starker Brand, stark gegen Zeppeline.', c: 0, i: 'dragon', m: { burst: { every: 3, dmg: 3, splash: 40 }, burn: { dps: 3, dur: 3 }, vsBoss: 1 } },
        { n: 'Phönixkönigin', d: 'Level 9: Der Phönix wird zur Königin: mehr Schaden und Tempo, Aura +3 %. +1 Schaden.', c: 0, i: 'crown', m: { phoenix: { dmg: 2, rate: 4, pierce: 3 }, auraRate: 0.03, dmg: 1 } },
        { n: 'Wiedergeburt', d: 'Level 10: Fähigkeit – Pyra verbrennt alle Gegner (12 Schaden) und stellt 10 Leben wieder her. Drei Feuerbälle pro Wurf.', c: 0, i: 'phoenix', m: { multi: 1, burn: { dps: 4, dur: 3 } }, ab: { id: 'rebirth', name: 'Wiedergeburt', cd: 140, dmg: 12, lives: 10 } }
      ] },
      b: EMPTY_PATH, c: EMPTY_PATH
    }
  };

  T.hero_tonk = {
    id: 'hero_tonk', hero: true, name: 'Tonk', char: 'Tonk', cat: 'hero', cost: 800,
    title: 'Uhrwerk-Meister',
    role: 'Held · Zeit & Verstärkung',
    desc: 'Tonk ist ein Tüftler aus Zahnrädern und Messing. Seine Zahnradbolzen bremsen Gegner, seine Zeitaura macht Türme in der Nähe schneller und sehend – und auf Level 10 hält er die Zeit selbst an.',
    strengths: ['Bremst jeden Gegner', 'Erkennt Tarnung ab Beginn', 'Verstärkt Türme in Reichweite'],
    weaknesses: ['Wenig Einzelschaden', 'Teuer', 'Kann nicht verkauft werden'],
    base: { behavior: 'thrower', dmg: 1, pierce: 2, rate: 1.1, range: 175, dtype: 'wucht', proj: 'gearBolt', projSpeed: 700, camo: true, slow: { pct: 0.2, dur: 1 } },
    paths: {
      a: { name: 'Level', theme: 'Erfahrung', ups: [
        { n: 'Feinjustierung', d: 'Level 2: +20 % Tempo.', c: 0, i: 'gear', m: { rateX: 1.2 } },
        { n: 'Zahnradsalve', d: 'Level 3: Zwei Bolzen pro Wurf, +1 Durchschlag.', c: 0, i: 'fan', m: { multi: 1, spread: 0.16, pierce: 1 } },
        { n: 'Zeitaura', d: 'Level 4: Türme in Reichweite erkennen Tarnung und haben +8 % Reichweite. Tonk bekommt ein Uhrwerk auf dem Rücken.', c: 0, i: 'radar', m: { auraCamo: true, auraRange: 0.08, rangeX: 1.1 } },
        { n: 'Zeitblase', d: 'Level 5: Fähigkeit – eine Zeitblase um Tonk friert normale Gegner 3 s ein.', c: 0, i: 'snow', m: {}, ab: { id: 'freezeArea', name: 'Zeitblase', cd: 45, dur: 3, r: 190 } },
        { n: 'Hemmschuhe', d: 'Level 6: Bolzen bremsen um 40 % für 1,6 s, +1 Schaden. Zahnräder umkreisen Tonk.', c: 0, i: 'ice', m: { slow: { pct: 0.4, dur: 1.6 }, dmg: 1 } },
        { n: 'Räderwerk-Kette', d: 'Level 7: Treffer springen auf 3 Gegner über, +15 % Tempo.', c: 0, i: 'chain', m: { chain: { n: 3, range: 100 }, rateX: 1.15 } },
        { n: 'Taktgeber', d: 'Level 8: Aura +8 % Tempo, Zeitblase größer und 3,5 s lang.', c: 0, i: 'timer', m: { auraRate: 0.08 }, ab: { id: 'freezeArea', name: 'Zeitblase', cd: 45, dur: 3.5, r: 220 } },
        { n: 'Chronoschuss', d: 'Level 9: +1 Schaden, zwei Gegner mehr durchbohrt, 12 % der Treffer lähmen. Stark gegen Zeppeline.', c: 0, i: 'target', m: { dmg: 1, pierce: 2, vsBoss: 1, stun: { dur: 0.4, chance: 0.12 } } },
        { n: 'Zeitstopp', d: 'Level 10: Fähigkeit – hält die Zeit 3 s an: alle Gegner stehen still (Zeppeline fast), deine Türme feuern 1,4× schneller.', c: 0, i: 'crown', m: { multi: 1, rateX: 1.2 }, ab: { id: 'timestop', name: 'Zeitstopp', cd: 110, dur: 3, mult: 1.4 } }
      ] },
      b: EMPTY_PATH, c: EMPTY_PATH
    }
  };

  const HERO_ORDER = ['hero_pyra', 'hero_tonk'];

  const ORDER = ['speer', 'bogen', 'bumerang', 'ninja', 'sniper', 'kanone', 'minigun', 'moerser', 'magier', 'druide', 'alchemist', 'sturm', 'frost', 'kleber', 'ingenieur', 'zelt', 'handel'];
  for (const id of ORDER.concat(HERO_ORDER)) {
    const def = T[id];
    def.species = def.hero ? 'Held' : def.id === 'sturm' ? 'Gewitterwesen' : def.id === 'moerser' ? 'Affe mit Mörser' : def.id === 'minigun' ? 'Affe mit Minigun' : def.id === 'zelt' ? 'Affenfamilie im Zelt' : 'Affe';
    def.machine = def.id === 'minigun' || def.id === 'moerser';
  }

  const PATH_RULES = { maxMain: 5, maxSecond: 2, maxPaths: 2 };
  const SELL_REFUND = 0.7;
  const PATH_COL = { a: '#ff7a3d', b: '#2ee6c9', c: '#b36bff' };

  const api = { TOWERS: T, ORDER, HERO_ORDER, HERO_XP, CATS, CAT_ORDER, DTYPES, TARGETING, PATH_RULES, SELL_REFUND, PATH_COL };
  root.SkyTowers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
