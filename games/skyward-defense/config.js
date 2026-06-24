/* ============================================================================
 * Skyward Defense — Balance- & Preis-Konfiguration
 * ----------------------------------------------------------------------------
 * Diese Datei wird VOR game.js geladen und legt window.SKYWARD_CONFIG an.
 * Hier (und nur hier) stellst du alle Preise, die Schwierigkeits-Skalierung,
 * den Helden und die Upgrade-Bäume ein. game.js liest ausschließlich aus
 * diesem Objekt — du musst game.js zum Balancing NICHT mehr anfassen.
 *
 * Faustregeln zum Tunen:
 *   • Preis hoch  → Turm/Upgrade seltener leistbar (schwerer).
 *   • scaling.hpExponent hoch → späte Wellen viel zäher (steileres Ende).
 *   • scaling.hpFactor  runter → frühe Wellen sanfter (leichterer Anfang).
 *   • difficulties.*.credits → Start-Diamanten (mehr = leichterer Anfang).
 *   • hero.abilityLevel → ab welcher Heldenstufe die Fähigkeit kommt.
 *
 * Upgrade-Modifikatoren (in towerPaths[*].tiers):
 *   dmg/range/rate/proj  = multiplikativ (1.25 = +25 %, rate < 1 = schneller)
 *   pierce/chain/splash/extraShots/radial/spike* = additiv
 *   slowSet = setzt den Slow-Faktor (kleiner = stärkere Verlangsamung)
 *   flag / flags = schaltet Spezialeffekte frei (siehe Liste unten)
 * ========================================================================== */
(function () {
  "use strict";

  // Kurz-Helfer für eine Upgrade-Stufe: T(name, beschreibung, { mods })
  const T = (name, blurb, mods = {}) => ({ name, blurb, ...mods });

  const CONFIG = {
    /* ------------------------------------------------------------------ *
     * 1) GLOBALE PREISE
     * ------------------------------------------------------------------ */
    // Wie stark Turm-Upgrades je Stufe teurer werden. Endpreis einer Stufe:
    //   round( turmKosten * (base + tier*linear + tier^2*quadratic) / 5 ) * 5
    // tier = bereits gekaufte Stufen (0..4). Höhere Werte = teurer & steiler.
    upgradeCost: {
      base: 0.55,        // Aufschlag der ersten Stufe (relativ zum Turmpreis)
      linear: 0.7,       // linearer Zuwachs pro Stufe
      quadratic: 0.22    // quadratischer Zuwachs (macht Stufe 4/5 richtig teuer)
    },
    sellRefund: 0.7,     // Anteil des Investments beim Verkaufen zurück

    /* ------------------------------------------------------------------ *
     * 2) SCHWIERIGKEITS-SKALIERUNG ÜBER DIE WELLEN
     * ------------------------------------------------------------------ *
     * Ziel: sanfter Anfang, deutlich steileres Ende — es wird WIRKLICH
     * immer schwerer. Die HP eines Gegners in Welle w:
     *   hp = basisHp * (1 + (w-1)^hpExponent * hpFactor) * difficultyHp
     * Höherer Exponent = die Kurve zieht spät stark an.
     */
    scaling: {
      hpExponent: 1.45,   // war 1.18 → späte Wellen jetzt deutlich zäher
      hpFactor: 0.028,    // war 0.055 → frühe Wellen jetzt sanfter
      bossExtraPerWave: 0.05,  // zusätzlicher Boss-HP-Zuwachs ab Welle 10
      speedPerWave: 0.006,     // Gegner werden pro Welle minimal schneller …
      speedCap: 0.5,           // … bis maximal +50 %
      // Wurf-Intervall der Gegner (kleiner = dichtere Wellen). Endabstand:
      //   max(intervalMin, basis - w * intervalTighten)
      intervalTighten: 0.014,
      intervalMin: 0.15,
      maxWaves: 30
    },

    /* ------------------------------------------------------------------ *
     * 3) SCHWIERIGKEITSGRADE
     * ------------------------------------------------------------------ *
     * lives   = Leben, credits = Start-Diamanten,
     * hp/speed/reward = Multiplikatoren, payout = Hub-Auszahlung.
     */
    difficulties: {
      easy:   { label: "Entspannt", lives: 60, credits: 800, hp: 0.85, speed: 0.94, reward: 1.1,  payout: 1.0 },
      normal: { label: "Normal",    lives: 45, credits: 650, hp: 1.0,  speed: 1.0,  reward: 1.0,  payout: 1.5 },
      hard:   { label: "Veteran",   lives: 30, credits: 560, hp: 1.3,  speed: 1.1,  reward: 0.95, payout: 2.2 },
      insane: { label: "Albtraum",  lives: 20, credits: 520, hp: 1.7,  speed: 1.2,  reward: 0.88, payout: 3.2 }
    },

    /* ------------------------------------------------------------------ *
     * 4) WELLEN-ZUSAMMENSETZUNG
     * ------------------------------------------------------------------ *
     * Pro Gegnertyp: ab welcher Welle er auftaucht, Grundmenge + Zuwachs
     * pro Welle und der Wurfabstand. spawn = ab Welle, base = Startmenge,
     * per = zusätzliche Gegner je Welle, gap = Abstand, since = ab dieser
     * Welle zählt der Zuwachs (für späte Typen).
     */
    waves: [
      { type: "red",    spawn: 1,  base: 6, per: 1.5,  gap: 0.62 },
      { type: "blue",   spawn: 2,  base: 2, per: 0.9,  gap: 0.52 },
      { type: "green",  spawn: 4,  base: 1, per: 0.7,  gap: 0.48, since: 0 },
      { type: "yellow", spawn: 7,  base: 1, per: 0.6,  gap: 0.44, since: 5 },
      { type: "pink",   spawn: 10, base: 1, per: 0.5,  gap: 0.42, since: 8 },
      { type: "camo",   spawn: 13, base: 1, per: 0.4,  gap: 0.55, since: 11, fixedGap: true },
      { type: "black",  spawn: 15, base: 1, per: 0.42, gap: 0.5,  since: 13, fixedGap: true }
    ],
    // Schwere Brocken
    zeppelin: { spawn: 12, every: 4, base: 1, per: (1 / 6), since: 8, gap: 2.0 },
    boss:     { every: 10, per: (1 / 20), gap: 2.4 },

    /* ------------------------------------------------------------------ *
     * 5) HELD
     * ------------------------------------------------------------------ */
    hero: {
      placeCost: 350,         // In-Mission-Diamanten zum Aufstellen
      // XP-Schwellen pro Stufe (Index 0 = Stufe 1 = Start).
      xp: [0, 90, 230, 440, 760, 1200, 1800, 2600, 3700, 5200],
      abilityLevel: 5,        // Fähigkeit erst ab Stufe 5 (war 3 → unnötig früh)
      levelDamage: 0.35,      // +Schaden pro Stufe
      levelRange: 0.04,
      levelRateBonus: 0.04    // Feuerrate pro Stufe (schneller)
    },

    /* ------------------------------------------------------------------ *
     * 6) TURM-BASISPREISE
     * ------------------------------------------------------------------ *
     * Nur der Kaufpreis. Stats & Upgrades stehen weiter unten.
     */
    towerCost: {
      dart: 120, bomb: 360, frost: 240, sniper: 420, tesla: 320,
      laser: 600, boomerang: 280, spike: 300, spikes: 280,
      alchemy: 520, relay: 340,
      // Neue Türme
      thorn: 360, sonic: 420, magnet: 380
    },

    /* ------------------------------------------------------------------ *
     * 7) GEGNER-BASISWERTE
     * ------------------------------------------------------------------ */
    enemies: {
      red:    { color: "#ff5b6b", hp: 1,   speed: 58,  reward: 4,  radius: 13, name: "Rot" },
      blue:   { color: "#55a8ff", hp: 1.6, speed: 70,  reward: 5,  radius: 14, name: "Blau", child: "red" },
      green:  { color: "#5df0a8", hp: 2.6, speed: 80,  reward: 6,  radius: 15, name: "Grün", child: "blue" },
      yellow: { color: "#ffd34d", hp: 4,   speed: 102, reward: 8,  radius: 15, name: "Gelb", child: "green" },
      pink:   { color: "#ff7bd0", hp: 6,   speed: 118, reward: 10, radius: 16, name: "Pink", child: "yellow" },
      black:  { color: "#2b2f3a", hp: 9,   speed: 96,  reward: 13, radius: 17, name: "Schwarz", outline: "#8b93a8", child: "pink" },
      camo:   { color: "#7fe6c8", hp: 6,   speed: 92,  reward: 14, radius: 15, name: "Getarnt", camo: true, child: "green" },
      zeppelin: { color: "#c0a3ff", hp: 120, shield: 30, speed: 34, reward: 90, radius: 30, leak: 8, name: "Zeppelin", mob: true, mobChildren: { type: "pink", count: 4 } },
      boss:   { color: "#ffcf57", hp: 280, shield: 70, speed: 28, reward: 220, radius: 36, leak: 14, name: "Sturmkoloss", mob: true, mobChildren: { type: "zeppelin", count: 3 } }
    },

    /* ------------------------------------------------------------------ *
     * 8) TURM-STATS + UPGRADE-BÄUME
     * ------------------------------------------------------------------ *
     * Jeder Turm: Basiswerte + 3 Pfade (a/b/c) mit je 5 Stufen.
     * Leitsatz: jeder Turm hat eine EINZIGARTIGE, funktionierende Spezialität.
     * Nur EIN Turm pro Kategorie liefert Tarnsicht (camo) als bewusste Wahl —
     * Türme, die thematisch nichts „sehen", bekommen STATT camo einen eigenen
     * Effekt (z. B. der Stachelwerfer streut weiter / haftet länger).
     *
     * Verfügbare flags (in game.js verdrahtet):
     *   camo      Tarnsicht (sieht & trifft getarnte Gegner)
     *   seek      Geschosse lenken leicht zum Ziel
     *   burn      Schaden über Zeit / Gift
     *   stun/freeze  Gegner kurz bewegungsunfähig
     *   cluster   Bombe teilt sich in Mini-Bomben
     *   puddle    hinterlässt schädigendes Bodenfeld
     *   shatter   bricht Schilde doppelt schnell
     *   armor     ignoriert Schilde (direkt auf HP)
     *   boss      Bonusschaden gegen Bosse/Zeppeline
     *   mark      markiert Ziel → +30 % Schaden
     *   linger    Klinge bleibt liegen und sägt
     *   return    Klinge kehrt zurück (Bumerang)
     *   orbit     kreisende Klingen um den Turm
     *   slowaura  dauerhafte Verlangsamung im Umkreis
     *   gold      getötete Gegner geben mehr Diamanten
     *   shrink    Treffer schwächt Gegner dauerhaft
     *   sharecamo gibt NACHBARTÜRMEN Tarnsicht (nur Verstärker)
     */
    towerPaths: {
      // ── Pfeilwerfer: günstiger Allrounder, hohes Tempo & Durchschlag ──
      dart: {
        a: { name: "Schärfe", tiers: [
          T("Scharfe Spitzen", "+1 Durchschlag, mehr Schaden.", { pierce: 1, dmg: 1.15 }),
          T("Lange Pfeile", "Durchbohrt 2 Gegner mehr.", { pierce: 2 }),
          T("Dreifachschuss", "Feuert 3 Pfeile im Fächer.", { extraShots: 2 }),
          T("Wuchtpfeile", "Mehr Schaden & Durchschlag.", { dmg: 1.4, pierce: 2 }),
          T("Pfeilsturm", "Massiver Schaden & Durchschlag.", { dmg: 2.0, pierce: 4, rate: 0.85 }) ] },
        b: { name: "Tempo", tiers: [
          T("Schnellspanner", "Feuert schneller.", { rate: 0.82 }),
          T("Geölte Sehne", "Noch schneller.", { rate: 0.82 }),
          T("Doppelsehne", "Feuerrate stark erhöht.", { rate: 0.78 }),
          T("Adlerauge", "Mehr Reichweite & Tempo.", { rate: 0.85, range: 1.2 }),
          T("Sturmschütze", "Rasende Feuerrate.", { rate: 0.6, dmg: 1.2 }) ] },
        c: { name: "Sicht", tiers: [
          T("Falkenblick", "+Reichweite, sieht getarnt.", { range: 1.18, flag: "camo" }),
          T("Weitwurf", "Deutlich mehr Reichweite.", { range: 1.22 }),
          T("Zielsucher", "Pfeile lenken leicht nach.", { flag: "seek", dmg: 1.15 }),
          T("Brandpfeile", "Setzt Gegner in Brand (DoT).", { flag: "burn", dmg: 1.2 }),
          T("Meisterschütze", "Enorme Reichweite & Schaden.", { range: 1.3, dmg: 1.6 }) ] }
      },

      // ── Bombenturm: Flächenschaden, Spezialität Cluster/Napalm ──
      bomb: {
        a: { name: "Sprengkraft", tiers: [
          T("Größere Bomben", "Größerer Explosionsradius.", { splash: 14, dmg: 1.1 }),
          T("Schweres Pulver", "Mehr Schaden.", { dmg: 1.35 }),
          T("Splitterbombe", "Größerer Explosionsradius.", { splash: 22, dmg: 1.1 }),
          T("Schockwelle", "Riesiger Radius, betäubt kurz.", { splash: 26, flag: "stun" }),
          T("Vulkanschlag", "Verheerender Flächenschaden.", { dmg: 2.2, splash: 30 }) ] },
        b: { name: "Nachladen", tiers: [
          T("Schnellzünder", "Wirft schneller.", { rate: 0.85 }),
          T("Doppellauf", "Noch schneller.", { rate: 0.82 }),
          T("Mörserkette", "Hohe Feuerrate.", { rate: 0.78 }),
          T("Raketenwerfer", "Schnelle Raketen.", { rate: 0.8, proj: 1.4 }),
          T("Trommelfeuer", "Bombardiert ununterbrochen.", { rate: 0.62, dmg: 1.2 }) ] },
        c: { name: "Zielsystem", tiers: [
          T("Zielfernrohr", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Weitschuss", "Deutlich mehr Reichweite.", { range: 1.25 }),
          T("Napalm", "Hinterlässt ein brennendes Feld am Einschlag.", { flags: ["puddle", "burn"], dmg: 1.2 }),
          T("Cluster", "Bombe teilt sich in 3 Mini-Bomben.", { flag: "cluster", splash: 14 }),
          T("Orbitalschlag", "Gewaltige Reichweite & Wucht.", { range: 1.3, dmg: 1.6 }) ] }
      },

      // ── Frostturm: Kontrolle. Spezialität Einfrieren & Slow-Aura ──
      frost: {
        a: { name: "Kälte", tiers: [
          T("Frostbiss", "Stärkere Verlangsamung.", { slowSet: 0.5 }),
          T("Tiefkühlung", "Verlangsamt massiv.", { slowSet: 0.38 }),
          T("Eispanzerbruch", "Bricht Schilde doppelt schnell.", { flag: "shatter", dmg: 1.3 }),
          T("Schockfrost", "Friert Gegner kurz komplett ein.", { flag: "freeze" }),
          T("Permafrost", "Eiszeit: extreme Verlangsamung.", { slowSet: 0.22, dmg: 1.5 }) ] },
        b: { name: "Frequenz", tiers: [
          T("Schnellfrost", "Frostet schneller.", { rate: 0.85 }),
          T("Kühlgebläse", "Noch schneller.", { rate: 0.82 }),
          T("Frostwelle", "Trifft 4 Ziele auf einmal.", { rate: 0.8, pierce: 4 }),
          T("Eissturm", "Schnell & breit.", { rate: 0.8, pierce: 2 }),
          T("Blizzard", "Dauerhafter Eissturm.", { rate: 0.55, slowSet: 0.3 }) ] },
        c: { name: "Reichweite", tiers: [
          T("Frosthauch", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Weitkälte", "Mehr Reichweite.", { range: 1.25 }),
          T("Eissplitter", "Splitter beschädigen Umstehende.", { splash: 30, dmg: 1.2 }),
          T("Frostaura", "Verlangsamt dauerhaft ALLE Gegner im Umkreis.", { flag: "slowaura", dmg: 1.2 }),
          T("Polarsturm", "Riesige Aura-Reichweite & mehr Schaden.", { range: 1.35, dmg: 1.5 }) ] }
      },

      // ── Späherturm: Einzelziel-Sniper. Spezialität Reichweite/Boss/Multi ──
      sniper: {
        a: { name: "Kaliber", tiers: [
          T("Stahlkern", "Mehr Schaden.", { dmg: 1.4 }),
          T("Panzerbrecher", "Ignoriert Schilde.", { dmg: 1.5, flag: "armor" }),
          T("Großkaliber", "Schwerer Treffer.", { dmg: 1.8 }),
          T("Explosivmunition", "Treffer explodiert.", { splash: 40, dmg: 1.3 }),
          T("Schienenkanone", "Ein Schuss, enorme Wucht.", { dmg: 3.0, flag: "armor" }) ] },
        b: { name: "Schnellfeuer", tiers: [
          T("Leichter Lauf", "Schießt schneller.", { rate: 0.82 }),
          T("Schnellverschluss", "Noch schneller.", { rate: 0.8 }),
          T("Halbautomatik", "Hohe Feuerrate.", { rate: 0.78 }),
          T("Vollautomatik", "Sehr schnelles Feuer.", { rate: 0.7 }),
          T("Maschinenkanone", "Sturm aus Präzisionsschüssen.", { rate: 0.5 }) ] },
        c: { name: "Aufklärung", tiers: [
          T("Wärmebild", "Sieht getarnte Gegner.", { flag: "camo" }),
          T("Schwachstelle", "Mehr Schaden an Bossen.", { flag: "boss", dmg: 1.2 }),
          T("Doppelschütze", "Trifft 2 Ziele gleichzeitig.", { extraShots: 1 }),
          T("Signalgeber", "Markiert Ziele für +30 % Schaden.", { flag: "mark", dmg: 1.2 }),
          T("Satellit", "Trifft 4 Ziele, überall.", { extraShots: 3, dmg: 1.3 }) ] }
      },

      // ── Blitzturm: Kettenschaden. Spezialität Chain & Statikfeld ──
      tesla: {
        a: { name: "Spannung", tiers: [
          T("Hochspannung", "Mehr Schaden.", { dmg: 1.35 }),
          T("Lichtbogen+", "Springt auf 2 Ziele mehr.", { chain: 2 }),
          T("Kettenblitz", "Springt weit & oft.", { chain: 3, dmg: 1.2 }),
          T("Plasmastoß", "Schwere Entladung.", { dmg: 1.8 }),
          T("Gewitterherz", "Vernichtende Blitzkette.", { dmg: 2.2, chain: 4 }) ] },
        b: { name: "Frequenz", tiers: [
          T("Schnellentladung", "Lädt schneller.", { rate: 0.85 }),
          T("Kondensator", "Noch schneller.", { rate: 0.82 }),
          T("Dauerstrom", "Hohe Frequenz.", { rate: 0.78 }),
          T("Überschlag", "Sehr schnelle Blitze.", { rate: 0.72 }),
          T("Tesla-Sturm", "Dauerblitz.", { rate: 0.55, chain: 2 }) ] },
        c: { name: "Feld", tiers: [
          T("Ionenlinse", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Weitfeld", "Mehr Reichweite.", { range: 1.25 }),
          T("Statikfeld", "Verlangsamt getroffene Ziele.", { slowSet: 0.55 }),
          T("Überladung", "Entlädt Ringblitz im Umkreis.", { splash: 40, dmg: 1.2 }),
          T("Sturmsäule", "Gewaltiges Blitzfeld.", { range: 1.3, chain: 3 }) ] }
      },

      // ── Prismaturm: Dauerstrahl gegen Einzelziele. Spezialität Multi-Strahl ──
      laser: {
        a: { name: "Intensität", tiers: [
          T("Fokuslinse", "Stärkerer Strahl.", { dmg: 1.4 }),
          T("Brennglas", "Hoher Dauerschaden.", { dmg: 1.5 }),
          T("Hitzestrahl", "Verbrennt Ziele.", { dmg: 1.4, flag: "burn" }),
          T("Plasmastrahl", "Ignoriert Schilde.", { dmg: 1.6, flag: "armor" }),
          T("Sonnenlanze", "Vernichtender Strahl.", { dmg: 2.4 }) ] },
        b: { name: "Taktung", tiers: [
          T("Schnelltakt", "Höhere Strahlfrequenz.", { rate: 0.8 }),
          T("Doppelpuls", "Noch schneller.", { rate: 0.8 }),
          T("Dauerstrahl", "Fast durchgehend.", { rate: 0.78 }),
          T("Zwillingsstrahl", "Trifft 2 Ziele.", { extraShots: 1 }),
          T("Prismafächer", "Strahl auf 4 Ziele.", { extraShots: 3 }) ] },
        c: { name: "Optik", tiers: [
          T("Klare Optik", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Fernrohr", "Mehr Reichweite.", { range: 1.25 }),
          T("Streustrahl", "Schaden um das Ziel herum.", { splash: 28 }),
          T("Reflektor", "Strahl springt auf 2 Ziele.", { chain: 2 }),
          T("Orbitallaser", "Riesige Reichweite.", { range: 1.35, dmg: 1.5 }) ] }
      },

      // ── Klingenturm: durchschlagende Klingen. Spezialität Bumerang/Orbit ──
      boomerang: {
        a: { name: "Schliff", tiers: [
          T("Scharfe Klingen", "Mehr Schaden & Durchschlag.", { dmg: 1.2, pierce: 2 }),
          T("Doppelklinge", "Wirft 2 Klingen.", { extraShots: 1 }),
          T("Rasierscheibe", "Schneidet viele Ziele.", { pierce: 4, dmg: 1.2 }),
          T("Sägeblatt", "Bleibt kurz liegen & sägt.", { flag: "linger", dmg: 1.3 }),
          T("Klingensturm", "Klingenhagel.", { extraShots: 3, pierce: 4 }) ] },
        b: { name: "Wurfarm", tiers: [
          T("Schnellwurf", "Wirft schneller.", { rate: 0.85 }),
          T("Doppelarm", "Noch schneller.", { rate: 0.82 }),
          T("Wirbelwurf", "Hohe Frequenz.", { rate: 0.78 }),
          T("Turbowurf", "Sehr schnell.", { rate: 0.72 }),
          T("Klingenmühle", "Pausenloser Klingenfluss.", { rate: 0.55 }) ] },
        c: { name: "Flugbahn", tiers: [
          T("Weitwurf", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Bumerang", "Klinge kehrt zurück.", { flag: "return", range: 1.1 }),
          T("Glühklinge", "Brennende Klingen.", { flag: "burn", dmg: 1.2 }),
          T("Sucherklinge", "Klingen lenken nach.", { flag: "seek", dmg: 1.2 }),
          T("Orbitklinge", "Klingen kreisen den Turm.", { flag: "orbit", pierce: 4 }) ] }
      },

      // ── Speerturm: Radialfeuer in engen Kurven. Spezialität viele Speere ──
      spike: {
        a: { name: "Speere", tiers: [
          T("Mehr Speere", "Feuert in 10 Richtungen.", { radial: 2, dmg: 1.1 }),
          T("Speerregen", "12 Richtungen, mehr Schaden.", { radial: 2, dmg: 1.2 }),
          T("Stachelkrone", "16 Speere im Kreis.", { radial: 4, pierce: 1 }),
          T("Durchbohrer", "Speere durchschlagen mehr.", { pierce: 3, dmg: 1.3 }),
          T("Speersturm", "Vollkreis aus tödlichen Speeren.", { radial: 8, dmg: 1.8, pierce: 2 }) ] },
        b: { name: "Schleuder", tiers: [
          T("Schnellschleuder", "Feuert schneller.", { rate: 0.84 }),
          T("Spannfeder", "Noch schneller.", { rate: 0.82 }),
          T("Drehkranz", "Hohe Feuerrate.", { rate: 0.78 }),
          T("Schwungrad", "Sehr schnell.", { rate: 0.72 }),
          T("Stachelmühle", "Pausenloser Speerfluss.", { rate: 0.55, dmg: 1.2 }) ] },
        c: { name: "Spitze", tiers: [
          T("Geschliffen", "+Reichweite, sieht getarnt.", { range: 1.18, flag: "camo" }),
          T("Weitwurf", "Mehr Reichweite.", { range: 1.24 }),
          T("Giftspitzen", "Speere vergiften Gegner.", { flag: "burn", dmg: 1.2 }),
          T("Splitterspeer", "Speere zersplittern beim Treffer.", { splash: 26, dmg: 1.2 }),
          T("Speerbastion", "Riesige Reichweite & Wucht.", { range: 1.3, dmg: 1.6 }) ] }
      },

      // ── Stachelwerfer: legt Nägel AUF die Bahn. Er „sieht" nichts, er
      //    streut Nägel — deshalb KEINE Tarnsicht, sondern Streufeld &
      //    Haftung als einzigartige Spezialität. ──
      spikes: {
        a: { name: "Schärfe", tiers: [
          T("Spitze Stacheln", "Mehr Schaden.", { dmg: 1.25 }),
          T("Widerhaken", "Durchbohrt einen Gegner mehr.", { spikePierce: 1, dmg: 1.1 }),
          T("Dornenfeld", "Nägel streuen Splitter.", { spikeSplash: 20, dmg: 1.15 }),
          T("Giftdornen", "Nägel vergiften Gegner.", { flag: "burn", dmg: 1.2 }),
          T("Pfählung", "Schwere Nägel, mehr Durchschlag.", { dmg: 1.6, spikePierce: 2 }) ] },
        b: { name: "Produktion", tiers: [
          T("Schnellfertigung", "Legt schneller Stacheln.", { rate: 0.9 }),
          T("Fließband", "Noch schneller.", { rate: 0.88 }),
          T("Stachelfabrik", "Höhere Produktion.", { rate: 0.86 }),
          T("Mehr Minen", "Legt eine Stachel mehr pro Schub.", { spikeCount: 1 }),
          T("Massenproduktion", "Schneller Stachelnachschub.", { rate: 0.78, spikeCount: 1 }) ] },
        c: { name: "Streufeld", tiers: [
          T("Weitstreuung", "Größeres Streufeld.", { range: 1.18 }),
          T("Klebespitzen", "Stacheln verlangsamen Getroffene.", { slowSet: 0.6 }),
          T("Langläufer", "Stacheln halten viel länger.", { spikeLife: 6 }),
          T("Teerdornen", "Stacheln vergiften & verlangsamen stark.", { flag: "burn", slowSet: 0.45 }),
          T("Stachelbastion", "Riesiges Feld, dauerhafte Haltbarkeit.", { range: 1.25, spikeLife: 8, spikeCount: 1 }) ] }
      },

      // ── Alchemieturm: Schwächt Gegner & bufft Nachbarn. Spezialität Mark/Gold ──
      alchemy: {
        a: { name: "Säure", tiers: [
          T("Stärkere Säure", "Mehr Schaden, ignoriert Schilde.", { dmg: 1.3, flag: "armor" }),
          T("Ätzbrühe", "Säure wirkt nach (DoT).", { flag: "burn", dmg: 1.2 }),
          T("Säurepfütze", "Hinterlässt eine ätzende Pfütze.", { splash: 16, dmg: 1.3, flag: "puddle" }),
          T("Korrosion", "Markiert Gegner für +30 % Schaden.", { flag: "mark", dmg: 1.3 }),
          T("Auflösung", "Verheerende Dauer-Säure.", { dmg: 2.0, splash: 24, flag: "burn" }) ] },
        b: { name: "Gebräu", tiers: [
          T("Stärkungstrank", "+Tempo für nahe Türme.", { amp: 0.1 }),
          T("Kampfelixier", "+Schaden für nahe Türme.", { dmgAmp: 0.12 }),
          T("Rasereibräu", "Starker Tempo- & Schadensbonus.", { amp: 0.12, dmgAmp: 0.1 }),
          T("Wundermittel", "Sehr starker Bonus.", { amp: 0.14, dmgAmp: 0.14 }),
          T("Großes Elixier", "Mächtiger Verstärkereffekt.", { amp: 0.18, dmgAmp: 0.18 }) ] },
        c: { name: "Mixtur", tiers: [
          T("Klare Sicht", "+Reichweite, sieht getarnt.", { range: 1.18, flag: "camo" }),
          T("Weitwurf", "Mehr Reichweite.", { range: 1.24 }),
          T("Goldtrank", "Getötete Gegner bringen mehr Diamanten.", { flag: "gold", dmg: 1.15 }),
          T("Zwillingsfläschchen", "Wirft 2 Tränke.", { extraShots: 1 }),
          T("Meisteralchemist", "Verwandelt Treffer in Schwächlinge.", { flag: "shrink", dmg: 1.5 }) ] }
      },

      // ── Verstärkerturm: kein eigener Schuss, bufft Nachbarn. Einziger
      //    Turm, der Tarnsicht TEILEN kann (sharecamo). ──
      relay: {
        a: { name: "Tempo-Boost", tiers: [
          T("Antrieb", "+Tempo für nahe Türme.", { amp: 0.12 }),
          T("Turbolader", "Mehr Tempo-Bonus.", { amp: 0.12 }),
          T("Überdrehzahl", "Starker Tempo-Bonus.", { amp: 0.14 }),
          T("Resonanz", "Sehr starker Bonus.", { amp: 0.16 }),
          T("Zeitraffer", "Extremer Tempo-Bonus.", { amp: 0.2 }) ] },
        b: { name: "Schadens-Boost", tiers: [
          T("Verstärker", "+Schaden für nahe Türme.", { dmgAmp: 0.1 }),
          T("Brennkern", "Mehr Schadensbonus.", { dmgAmp: 0.12 }),
          T("Fokuskern", "Starker Schadensbonus.", { dmgAmp: 0.14 }),
          T("Hochleistung", "Sehr starker Bonus.", { dmgAmp: 0.16 }),
          T("Singularität", "Extremer Schadensbonus.", { dmgAmp: 0.22 }) ] },
        c: { name: "Feldgröße", tiers: [
          T("Weitfeld", "Größeres Wirkfeld.", { range: 1.2 }),
          T("Großfeld", "Noch größer.", { range: 1.2 }),
          T("Funkmast", "Versorgt sehr weit.", { range: 1.25 }),
          T("Tarnsensor", "Gibt nahen Türmen Tarnsicht.", { flag: "sharecamo", range: 1.1 }),
          T("Kommandozentrale", "Riesiges Feld + Bonus.", { range: 1.35, amp: 0.1, dmgAmp: 0.1 }) ] }
      },

      // ── Giftgärtner: verankert Gegner (root) & vergiftet sie. Pfad a = wie
      //    lange/stark die Wurzel hält, b = Giftschaden, c = Beet/Reichweite. ──
      thorn: {
        a: { name: "Wurzel", tiers: [
          T("Klammerwurzel", "Hält Gegner länger fest.", { flag: "root", rootTime: 0.4 }),
          T("Dornenranke", "Wurzel hält deutlich länger.", { rootTime: 0.6, dmg: 1.15 }),
          T("Würgewurzel", "Festgewurzelte nehmen Schaden über Zeit.", { flag: "burn", rootTime: 0.4 }),
          T("Tiefwurzel", "Festwurzeln auch zäher Gegner.", { rootTime: 0.8, dmg: 1.3 }),
          T("Urwald", "Lange Wurzel, hoher Giftschaden.", { rootTime: 1.0, dmg: 1.6 }) ] },
        b: { name: "Gift", tiers: [
          T("Giftspitze", "Mehr Schaden.", { dmg: 1.3 }),
          T("Sporenwolke", "Dorn zersplittert in eine Giftwolke.", { splash: 24, dmg: 1.1 }),
          T("Säuregift", "Gift wirkt nach (DoT).", { flag: "burn", dmg: 1.2 }),
          T("Giftpfütze", "Hinterlässt eine giftige Pfütze.", { flag: "puddle", splash: 14 }),
          T("Verwesung", "Verheerendes Dauergift.", { dmg: 1.8, splash: 22, flag: "burn" }) ] },
        c: { name: "Beet", tiers: [
          T("Rankenblick", "+Reichweite, sieht getarnt.", { range: 1.18, flag: "camo" }),
          T("Wurfschleuder", "Schnellere Dornen, mehr Tempo.", { rate: 0.8 }),
          T("Doppeldorn", "Wirft 2 Dornen.", { extraShots: 1 }),
          T("Weitwuchs", "Deutlich mehr Reichweite.", { range: 1.28 }),
          T("Lebensbaum", "Riesiges Beet, dichte Dornsalven.", { range: 1.3, extraShots: 1, rate: 0.85 }) ] }
      },

      // ── Schallturm: Schallringe + Rückstoß. Pfad a = Wucht, b = Rückstoß/
      //    Kontrolle, c = Reichweite/Frequenz. ──
      sonic: {
        a: { name: "Lautstärke", tiers: [
          T("Verstärkt", "Lauterer Knall, mehr Schaden.", { dmg: 1.35 }),
          T("Bassschlag", "Schwere Schallwelle.", { dmg: 1.5 }),
          T("Resonanz", "Bricht Schilde doppelt schnell.", { flag: "shatter", dmg: 1.2 }),
          T("Donnerhall", "Wuchtiger Flächenklang.", { dmg: 1.7 }),
          T("Schallkanone", "Ohrenbetäubende Entladung.", { dmg: 2.4 }) ] },
        b: { name: "Rückstoß", tiers: [
          T("Druckwelle", "Stößt Gegner zurück.", { flag: "knockback", knockback: 14 }),
          T("Schockknall", "Stärkerer Rückstoß.", { knockback: 12 }),
          T("Betäubung", "Trifft so hart, dass Gegner kurz erstarren.", { flag: "stun" }),
          T("Sturmstoß", "Weiter Rückstoß.", { knockback: 16 }),
          T("Orkanknall", "Schleudert ganze Pulks zurück.", { knockback: 22, flag: "stun" }) ] },
        c: { name: "Reichweite", tiers: [
          T("Echolot", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Schnellpuls", "Sendet Ringe schneller.", { rate: 0.8 }),
          T("Weitschall", "Deutlich größere Ringe.", { range: 1.3 }),
          T("Dauerpuls", "Pausenloser Schall.", { rate: 0.7 }),
          T("Schallbastion", "Riesige Reichweite & Frequenz.", { range: 1.35, rate: 0.8 }) ] }
      },

      // ── Magnetturm: Support, kein Schaden. Pfad a = Sogstärke, b = schwächt
      //    gezogene Gegner, c = Feldgröße. ──
      magnet: {
        a: { name: "Sogkraft", tiers: [
          T("Stärkerer Sog", "Zieht Gegner enger zusammen.", { pull: 0.25 }),
          T("Magnetkern", "Noch stärkerer Sog.", { pull: 0.3 }),
          T("Schwerkraft", "Bündelt selbst schwere Gegner.", { pull: 0.35 }),
          T("Singularität", "Massiver Sog.", { pull: 0.45 }),
          T("Schwarzes Loch", "Reißt alles in einen dichten Pulk.", { pull: 0.6 }) ] },
        b: { name: "Schwächung", tiers: [
          T("Magnetstörung", "Gezogene Gegner nehmen +30 % Schaden.", { flag: "mark" }),
          T("Rüttelfeld", "Reißt an Schilden — sie brechen leichter.", { flag: "shatter" }),
          T("Bremsfeld", "Verlangsamt gezogene Gegner.", { slowSet: 0.6 }),
          T("Magnetsturm", "Stärkere Verlangsamung & Markierung.", { slowSet: 0.45 }),
          T("Kraftfeld", "Hält Pulks dicht & schwach.", { slowSet: 0.35, flag: "mark" }) ] },
        c: { name: "Feldgröße", tiers: [
          T("Weitfeld", "+Reichweite, sieht getarnt.", { range: 1.2, flag: "camo" }),
          T("Großfeld", "Größeres Sogfeld.", { range: 1.2 }),
          T("Fernmagnet", "Wirkt sehr weit.", { range: 1.25 }),
          T("Sammellinse", "Riesiges Feld.", { range: 1.3 }),
          T("Gravitationszentrum", "Gewaltiges Feld + Sog.", { range: 1.35, pull: 0.3 }) ] }
      }
    }
  };

  window.SKYWARD_CONFIG = CONFIG;
})();
