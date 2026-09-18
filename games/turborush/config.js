/**
 * config.js v7 – Turbo Rush Konfiguration
 * - Schnelleres Fahrgefühl (Grundspeed +40%, Boost +60%)
 * - Schwierigkeit macht jetzt echten Unterschied in Strecke + Physik
 */
window.TurboConfig = {

  // ── Strecke ─────────────────────────────────────────────────────────────
  track: {
    roadWidth:       18,   // Straßenbreite
    curbWidth:       1.5,
    wallHeight:      1.1,
    segments:        200,
    difficulty:      1,    // 0=Einfach 1=Mittel 2=Schwer 3=Extrem
  },

  // ── Auto-Physik ──────────────────────────────────────────────────────────
  car: {
    accel:           40,    // Beschleunigung erhöht von 26 → 40
    decel:           78,    // Bremsrate – stärkeres Bremsen, smooth aber spürbar
    drag:            10,    // Rollwiderstand
    baseMaxSpeed:    58,    // Topspeed erhöht von 40 → 58
    boostMax:        28,    // Boost-Zusatzspeed erhöht von 18 → 28
    maxReverse:      14,
    boostRate:       0.055, // Boost lädt schneller auf (0.030 → 0.055)
    boostDecayWall:  0.45,
    boostDecayColl:  0.28,
    // Abgerundetes 2,08 x 4,20-m-Chassis: 94,5 % der sichtbaren
    // Karosseriebreite, aber die volle sichtbare Fahrzeuglaenge.
    carRadius:       1.04,
    carHalfLength:   1.06,
    turnMax:         1.95,
    turnMin:         1.10,
    steerLerpOn:     8.0,   // Lenkung glatter
    steerLerpOff:    10.0,
  },

  // ── Multiplayer ──────────────────────────────────────────────────────────
  multiplayer: {
    tickHz:          20,
    interpolDelay:   80,
    reconnectMs:     4000,
    maxPlayers:      8,
    pingWarnMs:      150,
    pingCritMs:      400,
    // Wichtig: eigenes Auto wird nie durch Sync überschrieben
    syncOwnCar:      false,
  },

  // ── Rennen ────────────────────────────────────────────────────────────────
  race: {
    totalLaps:       3,
    waypointRadius:  25,
  },

  // ── Schwierigkeit – Streckenparameter ────────────────────────────────────
  // Wird von track.js ausgelesen
  difficultyParams: {
    0: { // Einfach – einsteigerfreundlich, leicht anspruchsvoller als vorher
      roadWidth:     22,    // breit aber nicht übertrieben
      numPoints:     10,
      baseRadius:    175,
      harmonic1:     0.10,
      harmonic2:     0.05,
      harmonic3:     0.02,
      speedMultiplier: 0.82,
    },
    1: { // Mittel (default)
      roadWidth:     18,
      numPoints:     12,
      baseRadius:    140,
      harmonic1:     0.16,
      harmonic2:     0.09,
      harmonic3:     0.04,
      speedMultiplier: 1.0,
    },
    2: { // Schwer – kurvig aber fahrbar, nicht unfair eng
      roadWidth:     16,
      numPoints:     15,
      baseRadius:    115,
      harmonic1:     0.26,
      harmonic2:     0.16,
      harmonic3:     0.08,
      speedMultiplier: 1.15,
    },
    3: { // Extrem – herausfordernd aber sauber fahrbar
      roadWidth:     14,
      numPoints:     18,
      baseRadius:    90,
      harmonic1:     0.36,
      harmonic2:     0.20,
      harmonic3:     0.2,
      speedMultiplier: 1.28,
    },
  },
};
