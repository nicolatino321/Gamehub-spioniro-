/* ============================================================================
 * Skyward Defense — Balance- & Welt-Konfiguration
 * ----------------------------------------------------------------------------
 * Diese Datei wird VOR towers.js/game.js geladen und legt window.SKYWARD_CONFIG
 * an. Hier stehen: Schwierigkeits-Skalierung, Gegner (inkl. Klassen,
 * Resistenzen & Schwächen), Wellen-Zusammensetzung, Held und Verkaufs-Quote.
 *
 * Türme & Upgrades stehen NICHT mehr hier — die zentrale Quelle dafür ist
 * towers.js (window.SKYWARD_TOWERS): pro Turm 3 Pfade × 5 Stufen mit eigenen
 * Namen, Kosten und Werten. Es gibt KEIN XP-System für Upgrades.
 *
 * Faustregeln zum Tunen:
 *   • scaling.hpExponent hoch → späte Wellen viel zäher (steileres Ende).
 *   • scaling.hpFactor  runter → frühe Wellen sanfter (leichterer Anfang).
 *   • difficulties.*.credits → Start-Diamanten (mehr = leichterer Anfang).
 *   • enemies.*.resist → Schadens-Multiplikatoren pro Schadenstyp
 *     (0.7 = 30 % Resistenz, 1.3 = 30 % Schwäche, fehlt = neutral 1.0).
 * ========================================================================== */
(function () {
  "use strict";

  const CONFIG = {
    /* ------------------------------------------------------------------ *
     * 1) GLOBALE PREISE
     * ------------------------------------------------------------------ */
    sellRefund: 0.7,     // Anteil des Investments beim Verkaufen zurück
    // Fallback-Formel, falls ein Upgrade in towers.js keinen Preis hat
    // (sollte nie greifen — alle 210 Upgrades haben eigene Kosten).
    upgradeCost: { base: 0.55, linear: 0.7, quadratic: 0.22 },

    /* ------------------------------------------------------------------ *
     * 2) SCHWIERIGKEITS-SKALIERUNG ÜBER DIE WELLEN
     * ------------------------------------------------------------------ *
     * hp = basisHp * (1 + (w-1)^hpExponent * hpFactor) * difficultyHp
     */
    scaling: {
      hpExponent: 1.45,
      hpFactor: 0.028,
      bossExtraPerWave: 0.05,  // zusätzlicher Boss-HP-Zuwachs ab Welle 10
      speedPerWave: 0.006,     // Gegner werden pro Welle minimal schneller …
      speedCap: 0.5,           // … bis maximal +50 %
      intervalTighten: 0.014,
      intervalMin: 0.15,
      maxWaves: 30
    },

    /* ------------------------------------------------------------------ *
     * 3) SCHWIERIGKEITSGRADE
     * ------------------------------------------------------------------ */
    difficulties: {
      easy:   { label: "Entspannt", lives: 60, credits: 800, hp: 0.85, speed: 0.94, reward: 1.1,  payout: 1.0 },
      normal: { label: "Normal",    lives: 45, credits: 650, hp: 1.0,  speed: 1.0,  reward: 1.0,  payout: 1.5 },
      hard:   { label: "Veteran",   lives: 30, credits: 560, hp: 1.3,  speed: 1.1,  reward: 0.95, payout: 2.2 },
      insane: { label: "Albtraum",  lives: 20, credits: 520, hp: 1.7,  speed: 1.2,  reward: 0.88, payout: 3.2 }
    },

    /* ------------------------------------------------------------------ *
     * 4) WELLEN-ZUSAMMENSETZUNG
     * ------------------------------------------------------------------ */
    waves: [
      { type: "red",    spawn: 1,  base: 6, per: 1.5,  gap: 0.62 },
      { type: "blue",   spawn: 2,  base: 2, per: 0.9,  gap: 0.52 },
      { type: "green",  spawn: 4,  base: 1, per: 0.7,  gap: 0.48, since: 0 },
      { type: "yellow", spawn: 7,  base: 1, per: 0.6,  gap: 0.44, since: 5 },
      { type: "flyer",  spawn: 9,  base: 2, per: 0.45, gap: 0.6,  since: 7, fixedGap: true },
      { type: "pink",   spawn: 10, base: 1, per: 0.5,  gap: 0.42, since: 8 },
      { type: "camo",   spawn: 13, base: 1, per: 0.4,  gap: 0.55, since: 11, fixedGap: true },
      { type: "black",  spawn: 15, base: 1, per: 0.42, gap: 0.5,  since: 13, fixedGap: true }
    ],
    // Schwere Brocken
    zeppelin: { spawn: 12, every: 4, base: 1, per: (1 / 6), since: 8, gap: 2.0 },
    boss:     { every: 10, per: (1 / 20), gap: 2.4 },

    /* ------------------------------------------------------------------ *
     * 5) HELD
     * ------------------------------------------------------------------ *
     * Hinweis: Der Held levelt IN der Mission über Abschüsse (wie in großen
     * TD-Spielen üblich). Das betrifft NUR den Helden — Turm-Upgrades werden
     * ausschließlich mit Diamanten gekauft, ohne jede XP-Anforderung.
     */
    hero: {
      placeCost: 350,
      xp: [0, 90, 230, 440, 760, 1200, 1800, 2600, 3700, 5200],
      abilityLevel: 5,
      levelDamage: 0.35,
      levelRange: 0.04,
      levelRateBonus: 0.04
    },

    /* ------------------------------------------------------------------ *
     * 6) GEGNER — Basiswerte, Klassen, Resistenzen & Schwächen
     * ------------------------------------------------------------------ *
     * classes: normalEnemy | fastEnemy | armoredEnemy | flyingEnemy |
     *          stealthEnemy | shieldedEnemy | swarmEnemy | bossEnemy
     * resist:  Schadens-Multiplikator pro Typ (0.7 = resistent, 1.3 = schwach).
     *          trueDamage ignoriert Resistenzen UND Schilde immer.
     * flying:  wird nur von Türmen mit canHitFlying getroffen; Bodeneffekte
     *          (Nägel, Pfützen, Magnet-Sog) wirken nicht.
     * armored: gepanzert — antiArmor-Waffen erhalten hier ihren Bonus.
     */
    enemies: {
      red: {
        color: "#ff5b6b", hp: 1, speed: 58, reward: 4, radius: 13, name: "Rot",
        classes: ["normalEnemy", "swarmEnemy"], resist: {}
      },
      blue: {
        color: "#55a8ff", hp: 1.6, speed: 70, reward: 5, radius: 14, name: "Blau", child: "red",
        classes: ["normalEnemy"], resist: {}
      },
      green: {
        color: "#5df0a8", hp: 2.6, speed: 80, reward: 6, radius: 15, name: "Grün", child: "blue",
        classes: ["normalEnemy"], resist: { piercing: 1.1 }
      },
      yellow: {
        color: "#ffd34d", hp: 4, speed: 102, reward: 8, radius: 15, name: "Gelb", child: "green",
        classes: ["fastEnemy"], resist: { explosive: 0.8, electric: 1.2 }
      },
      flyer: {
        color: "#9adcff", hp: 5, speed: 88, reward: 12, radius: 14, name: "Flieger", child: "yellow",
        flying: true, classes: ["flyingEnemy"],
        resist: { explosive: 0.7, piercing: 1.25, electric: 1.3 }
      },
      pink: {
        color: "#ff7bd0", hp: 6, speed: 118, reward: 10, radius: 16, name: "Pink", child: "yellow",
        classes: ["fastEnemy"], resist: { explosive: 0.75, ice: 1.25 }
      },
      black: {
        color: "#2b2f3a", hp: 9, speed: 96, reward: 13, radius: 17, name: "Schwarz",
        outline: "#8b93a8", child: "pink",
        armored: true, classes: ["armoredEnemy"],
        resist: { normal: 0.6, piercing: 0.75, ice: 0.7, explosive: 1.3, laser: 1.2, antiArmor: 1.7 }
      },
      camo: {
        color: "#7fe6c8", hp: 6, speed: 92, reward: 14, radius: 15, name: "Getarnt",
        camo: true, child: "green",
        classes: ["stealthEnemy"], resist: { poison: 1.2, laser: 1.15 }
      },
      zeppelin: {
        color: "#c0a3ff", hp: 120, shield: 30, speed: 34, reward: 90, radius: 30, leak: 8,
        name: "Zeppelin", mob: true, mobChildren: { type: "pink", count: 4 },
        classes: ["shieldedEnemy", "bossEnemy"],
        resist: { piercing: 0.85, poison: 1.25, antiBoss: 1.5 }
      },
      boss: {
        color: "#ffcf57", hp: 280, shield: 70, speed: 28, reward: 220, radius: 36, leak: 14,
        name: "Sturmkoloss", mob: true, mobChildren: { type: "zeppelin", count: 3 },
        classes: ["bossEnemy", "shieldedEnemy"],
        resist: { normal: 0.85, explosive: 0.9, fire: 1.1, antiBoss: 1.6 }
      }
    }
  };

  window.SKYWARD_CONFIG = CONFIG;
})();
