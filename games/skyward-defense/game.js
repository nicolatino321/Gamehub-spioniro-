(() => {
  "use strict";

  // Referenz-Auflösung, in der Pfade & Inseln definiert sind. Das Spielfeld
  // füllt zur Laufzeit den verfügbaren Rahmen (W/H = aktuelle Größe), die
  // Pfade werden aus Basis-Brüchen auf die aktuelle Größe skaliert → kein
  // ungenutzter Rand mehr, auf PC & iPad randlos füllend.
  // Festes logisches Spielfeld – auf JEDEM Gerät identisch. Das Canvas wird per
  // CSS-Maßstab in den verfügbaren Rahmen einskaliert (Letterbox), die Spiel-
  // logik rechnet immer in diesen 960×600-Koordinaten.
  const BASE_W = 960;
  const BASE_H = 600;
  const W = BASE_W;
  const H = BASE_H;
  const TAU = Math.PI * 2;

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    // Screens
    menuScreen: document.getElementById("menuScreen"),
    shopScreen: document.getElementById("shopScreen"),
    gameScreen: document.getElementById("gameScreen"),
    // Wallet
    walletValue: document.getElementById("walletValue"),
    // Menü
    mapGrid: document.getElementById("mapGrid"),
    difficultyGrid: document.getElementById("difficultyGrid"),
    launchBtn: document.getElementById("launchBtn"),
    launchLabel: document.getElementById("launchLabel"),
    openShop: document.getElementById("openShopBtn"),
    closeShop: document.getElementById("closeShopBtn"),
    shopMaps: document.getElementById("shopMaps"),
    shopSkins: document.getElementById("shopSkins"),
    shopItems: document.getElementById("shopItems"),
    // HUD
    lives: document.getElementById("livesValue"),
    credits: document.getElementById("creditsValue"),
    wave: document.getElementById("waveValue"),
    hangarMapName: document.getElementById("hangarMapName"),
    shop: document.getElementById("towerShop"),
    heroShop: document.getElementById("heroShop"),
    itemDock: document.getElementById("itemDock"),
    leave: document.getElementById("leaveBtn"),
    // Turm-Popover
    popover: document.getElementById("towerPopover"),
    popClose: document.getElementById("popCloseBtn"),
    popInfo: document.getElementById("popInfoBtn"),
    selectedIcon: document.getElementById("selectedIcon"),
    selectedName: document.getElementById("selectedName"),
    selectedTier: document.getElementById("selectedTier"),
    selectedDamage: document.getElementById("selectedDamage"),
    selectedRange: document.getElementById("selectedRange"),
    selectedRate: document.getElementById("selectedRate"),
    pathList: document.getElementById("pathList"),
    ability: document.getElementById("abilityBtn"),
    target: document.getElementById("targetBtn"),
    sell: document.getElementById("sellBtn"),
    // Upgrade-Tabelle (Gesamtübersicht aller Türme & Upgrades)
    openTable: document.getElementById("openTableBtn"),
    tableModal: document.getElementById("tableModal"),
    closeTable: document.getElementById("closeTableBtn"),
    tableOkay: document.getElementById("tableOkayBtn"),
    tableFilter: document.getElementById("tableFilter"),
    upgradeTable: document.getElementById("upgradeTable"),
    // Helden-Popover
    heroPopover: document.getElementById("heroPopover"),
    heroSelIcon: document.getElementById("heroSelIcon"),
    heroSelName: document.getElementById("heroSelName"),
    heroSelTier: document.getElementById("heroSelTier"),
    heroSelDesc: document.getElementById("heroSelDesc"),
    heroSelDamage: document.getElementById("heroSelDamage"),
    heroSelRange: document.getElementById("heroSelRange"),
    heroSelRate: document.getElementById("heroSelRate"),
    heroSelXpFill: document.getElementById("heroSelXpFill"),
    heroSelXpText: document.getElementById("heroSelXpText"),
    heroSelAbility: document.getElementById("heroSelAbility"),
    heroSelInfo: document.getElementById("heroSelInfoBtn"),
    heroSelClose: document.getElementById("heroSelCloseBtn"),
    heroSelSell: document.getElementById("heroSelSellBtn"),
    // Steuerung
    startWave: document.getElementById("startWaveBtn"),
    startWaveLabel: document.getElementById("startWaveLabel"),
    auto: document.getElementById("autoBtn"),
    pause: document.getElementById("pauseBtn"),
    speed: document.getElementById("speedBtn"),
    settingsBtn: document.getElementById("settingsBtn"),
    settingsModal: document.getElementById("settingsModal"),
    closeSettings: document.getElementById("closeSettingsBtn"),
    settingsOkay: document.getElementById("settingsOkayBtn"),
    soundToggle: document.getElementById("soundToggle"),
    volumeSlider: document.getElementById("volumeSlider"),
    infoModal: document.getElementById("infoModal"),
    closeInfo: document.getElementById("closeInfoBtn"),
    infoOkay: document.getElementById("infoOkayBtn"),
    infoIcon: document.getElementById("infoIcon"),
    infoName: document.getElementById("infoName"),
    infoDesc: document.getElementById("infoDesc"),
    infoCost: document.getElementById("infoCost"),
    infoTree: document.getElementById("infoTree"),
    infoNote: document.getElementById("infoNote"),
    endModal: document.getElementById("endModal"),
    restart: document.getElementById("restartBtn"),
    endless: document.getElementById("endlessBtn"),
    roundBanner: document.getElementById("roundBanner"),
    placementHint: document.getElementById("placementHint"),
    toast: document.getElementById("toast"),
    endEmblem: document.getElementById("endEmblem"),
    endEyebrow: document.getElementById("endEyebrow"),
    endTitle: document.getElementById("endTitle"),
    endText: document.getElementById("endText"),
    rewardChip: document.getElementById("rewardChip"),
    rewardValue: document.getElementById("rewardValue"),
    resultWave: document.getElementById("resultWave"),
    resultPopped: document.getElementById("resultPopped"),
    resultBest: document.getElementById("resultBest")
  };

  // ── Karten ────────────────────────────────────────────────────────────────
  const MAPS = {
    skyroute: {
      name: "Himmelsroute",
      blurb: "Die klassische Zickzack-Route durch die Wolkeninseln.",
      cost: 0,
      reward: 120,
      tags: ["Einsteiger", "Lang"],
      path: [
        [-45, 114], [150, 114], [150, 265], [350, 265], [350, 105],
        [570, 105], [570, 420], [760, 420], [760, 220], [1005, 220]
      ],
      islands: [[70, 470, 85, 44], [255, 420, 62, 37], [460, 520, 105, 48], [690, 92, 70, 38], [880, 510, 90, 45]]
    },
    spiral: {
      name: "Spiralkanal",
      blurb: "Eine enge, gewundene Schleuse — perfekt für Frost & Splash.",
      cost: 600,
      reward: 200,
      tags: ["Mittel", "Kurvig"],
      path: [
        [480, -40], [480, 120], [200, 120], [200, 320], [620, 320],
        [620, 200], [760, 200], [760, 460], [180, 460], [180, 560], [1005, 560]
      ],
      islands: [[120, 230, 70, 38], [400, 230, 60, 34], [880, 300, 92, 46], [340, 540, 80, 40], [700, 90, 64, 34]]
    },
    delta: {
      name: "Sturmdelta",
      blurb: "Doppelte Geraden mit weiten Bögen — Reichweite zahlt sich aus.",
      cost: 1200,
      reward: 320,
      tags: ["Schwer", "Offen"],
      path: [
        [-40, 300], [220, 300], [220, 90], [740, 90], [740, 300],
        [430, 300], [430, 500], [880, 500], [880, 160], [1005, 160]
      ],
      islands: [[120, 470, 86, 44], [500, 200, 70, 36], [620, 470, 78, 40], [330, 410, 56, 32], [930, 360, 84, 44]]
    }
  };

  // ── Daten-Brücke ────────────────────────────────────────────────────────────
  // Skalierung, Gegner & Held kommen aus config.js (window.SKYWARD_CONFIG);
  // Türme & Upgrades (3 Pfade × 5 Stufen, eigene Kosten, KEIN XP-System) aus
  // towers.js (window.SKYWARD_TOWERS). game.js hält KEINE eigenen Turmdaten mehr.
  const CFG = (window.SKYWARD_CONFIG || {});
  const TDATA = window.SKYWARD_TOWERS || null;

  // ── Türme (Laufzeit-Struktur aus towers.js) ────────────────────────────────
  // towerStats() faltet die gekauften Upgrades auf diese Basiswerte.
  // Pfad-Regel: max. 2 Pfade ausbauen; einer bis 5, der zweite bis 2 (5-2-0).
  const TOWERS = {};
  if (TDATA && TDATA.towers) {
    Object.values(TDATA.towers).forEach(def => {
      TOWERS[def.towerId] = {
        name: def.name, glyph: def.glyph, color: def.color,
        cost: def.baseCost, sellValue: def.sellValue,
        category: def.category, description: def.description,
        damage: def.baseDamage, range: def.range,
        // attackSpeed (Angriffe/s) → interne Abklingzeit in Sekunden.
        rate: def.attackSpeed > 0 ? 1 / def.attackSpeed : 0,
        projectileSpeed: def.projectileSpeed || 0,
        pierce: def.pierce || 0,
        splash: def.splashRadius || 0, splashDamage: def.splashDamage || 0,
        critChance: def.critChance || 0, critMultiplier: def.critMultiplier || 1.5,
        damageType: def.damageType || "normal",
        targetPriority: def.targetPriority || "first",
        canHitFlying: !!def.canHitFlying, canHitStealth: !!def.canHitStealth,
        // Angriffsmuster aus attackType ableiten.
        hitscan: def.attackType === "hitscan" || def.attackType === "chain",
        beam: def.attackType === "beam",
        ring: def.attackType === "ring",
        support: !!def.support,
        chain: def.chain || 0, radial: def.radial || 0,
        spikeCount: def.spikeCount || 0, spikePierce: def.spikePierce || 0,
        spikeLife: def.spikeLife || 0,
        slow: def.slow || 0, pull: def.pull || 0, rootTime: def.rootTime || 0,
        // Pfade 1/2/3 → interne Schlüssel a/b/c (Tiers = volle Upgrade-Objekte).
        paths: { a: def.paths[1], b: def.paths[2], c: def.paths[3] }
      };
    });
  }

  const PATH_KEYS = ["a", "b", "c"];
  const PATH_ICON = { a: "①", b: "②", c: "③" };

  // Mündungs-Abstand pro Turm (Zentrum → Geschoss-Austritt, in Feuerrichtung).
  // So tritt der Schuss wirklich an der Waffe des Sprites aus statt aus der Mitte.
  const MUZZLE = {
    dart: 24, bomb: 20, frost: 0, sniper: 26, tesla: 15,
    laser: 20, boomerang: 15, spike: 13, spikes: 0, alchemy: 17, relay: 0,
    // Frost pulsiert (ring) und braucht wie Schall & Magnet keinen Offset.
    thorn: 16, sonic: 0, magnet: 0
  };

  // Gegner kommen zentral aus config.js — inkl. Klassen (normal/fast/armored/
  // flying/stealth/shielded/swarm/boss) und Resistenz-Tabellen pro Schadenstyp.
  const ENEMIES = CFG.enemies || {};

  // Daten-Guard: ohne config.js/towers.js kann das Spiel nicht laufen.
  if (!Object.keys(TOWERS).length || !Object.keys(ENEMIES).length) {
    console.error("Skyward Defense: config.js / towers.js fehlen oder sind fehlerhaft.");
    const err = document.createElement("div");
    err.style.cssText = "position:fixed;inset:0;display:grid;place-items:center;background:#08131f;color:#ff647c;font:600 15px system-ui;z-index:999;text-align:center;padding:20px";
    err.textContent = "Fehler: Spieldaten (config.js / towers.js) konnten nicht geladen werden. Bitte Seite neu laden.";
    document.body.appendChild(err);
    return;
  }

  const DIFFICULTIES = CFG.difficulties || {
    normal: { label: "Normal", lives: 45, credits: 650, hp: 1, speed: 1, reward: 1, payout: 1 }
  };

  // ── Helden (platzierbar, leveln automatisch, aktive Fähigkeit) ──────────────
  // Held wird wie ein Turm platziert (max. 1 pro Mission), sammelt mit jedem
  // Gegnertreffer XP, steigt in Stufen und hat eine aktivierbare Fähigkeit.
  const HEROES = {
    vega: {
      name: "Vega", glyph: "✦", color: "#62f5bd", cost: 0,
      blurb: "Sturmschützin — schnelle Salven, die mit jeder Stufe stärker werden.",
      damage: 3, range: 150, rate: 0.6, projectileSpeed: 520, pierce: 2, hitscan: true,
      ability: { name: "Salvensturm", cooldown: 22, duration: 5, level: 3, blurb: "Verdreifacht 5s lang die Feuerrate." }
    },
    kade: {
      name: "Kade", glyph: "◆", color: "#ff9e64", cost: 750,
      blurb: "Sprengmeister — Granaten mit Flächenschaden, ideal gegen Massen.",
      damage: 6, range: 140, rate: 1.1, projectileSpeed: 300, splash: 50,
      ability: { name: "Meteorregen", cooldown: 28, duration: 0, level: 3, blurb: "Lässt sofort Meteore auf alle Gegner krachen." }
    }
  };

  const ITEMS = {
    nova: { name: "Nova-Impuls", glyph: "✦", color: "#ffd166", cost: 350, blurb: "Flächenschaden auf alle Gegner. 1× pro Mission." },
    stasis: { name: "Stasisfeld", glyph: "❄", color: "#46d7ff", cost: 400, blurb: "Verlangsamt für 6s alle Gegner. 1× pro Mission." }
  };

  // XP-Schwellen pro Heldenstufe (Stufe 1 = Start). Index = Stufe-1.
  const HERO_CFG = CFG.hero || {};
  const HERO_XP = HERO_CFG.xp || [0, 70, 180, 360, 620, 1000, 1500, 2200, 3200, 4600];
  const HERO_MAX_LEVEL = HERO_XP.length;
  const HERO_PLACE_COST = HERO_CFG.placeCost != null ? HERO_CFG.placeCost : 300; // In-Mission-Diamanten zum Aufstellen.

  // Freischalt-Stufe der Heldenfähigkeit zentral aus config.js setzen.
  if (HERO_CFG.abilityLevel != null) {
    Object.keys(HEROES).forEach(k => { if (HEROES[k].ability) HEROES[k].ability.level = HERO_CFG.abilityLevel; });
  }

  // ── Persistenz (neues Schema) ──────────────────────────────────────────────
  const SAVE_KEY = "skyward.save.v3";
  // Nur noch ein festes neutrales Design (Aurora · Pastell/Mint). Kein Wechsler.
  const THEMES = {
    aurora: { name: "Aurora", dots: ["#46d7ff", "#62f5bd", "#ffd166"] }
  };
  const defaultSave = {
    dust: 0,
    maps: ["skyroute"],
    heroes: ["vega"],
    items: { nova: 0, stasis: 0 },
    selectedHero: "vega",
    best: 0,
    sound: true,
    volume: 70,
    theme: "aurora",
    autoWave: false
  };
  function loadSave() {
    try {
      const raw = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!raw || typeof raw !== "object") return { ...defaultSave };
      return {
        ...defaultSave,
        ...raw,
        maps: Array.isArray(raw.maps) && raw.maps.includes("skyroute") ? raw.maps : ["skyroute", ...(raw.maps || [])],
        heroes: Array.isArray(raw.heroes) && raw.heroes.includes("vega") ? raw.heroes : ["vega", ...(raw.heroes || [])],
        selectedHero: raw.selectedHero && HEROES[raw.selectedHero] ? raw.selectedHero : "vega",
        items: { nova: 0, stasis: 0, ...(raw.items || {}) },
        volume: typeof raw.volume === "number" ? raw.volume : 70,
        theme: raw.theme && THEMES[raw.theme] ? raw.theme : "aurora",
        autoWave: raw.autoWave === true
      };
    } catch (_) {
      return { ...defaultSave };
    }
  }
  let save = loadSave();
  function persist() { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }

  // ── Laufzeit-Zustand ───────────────────────────────────────────────────────
  const state = {
    screen: "menu",
    started: false,
    phase: "between",
    difficulty: "normal",
    mapKey: "skyroute",
    lives: 50,
    credits: 650,
    wave: 0,
    maxWaves: (CFG.scaling && CFG.scaling.maxWaves != null) ? CFG.scaling.maxWaves : 30,
    endless: false,
    popped: 0,
    rewardEarned: 0,
    towers: [],
    enemies: [],
    projectiles: [],
    pendingShots: [],         // zeitversetzte Geschosse (gestaffelter Mehrfachschuss)
    spikes: [],
    particles: [],
    effects: [],
    selectedShop: null,       // Schlüssel des in der Leiste gewählten Turms/Helden
    selectedKind: null,       // "tower" | "hero"
    selectedTower: null,
    hover: null,
    hero: null,               // platzierter Held (Laufzeit-Objekt) oder null
    heroPlaced: false,
    queue: [],
    spawnClock: 0,
    gameTime: 0,
    speed: 1,
    paused: false,
    sound: save.sound !== false,
    volume: save.volume ?? 70,
    autoWave: save.autoWave === true,
    autoTimer: 0,             // Countdown bis zum automatischen Wellenstart
    runItems: { nova: 0, stasis: 0 },   // verbleibende Aufladungen in dieser Mission
    lastTime: performance.now(),
    hudClock: 0,
    bannerTimer: 0
  };

  // Pfad & Inseln werden direkt in den FESTEN Referenz-Koordinaten (960×600)
  // gehalten. Das logische Spielfeld ist immer gleich groß; nur das Canvas wird
  // per CSS-Maßstab in den Rahmen einskaliert (siehe resizeCanvas). Dadurch ist
  // die Map auf jedem Gerät pixelgenau identisch.
  let PATH = MAPS.skyroute.path;
  let ISLANDS = MAPS.skyroute.islands;
  let pathSegments = [];
  let pathLength = 0;

  function buildPath(points) {
    if (points) PATH = points;
    pathSegments = [];
    pathLength = 0;
    for (let i = 0; i < PATH.length - 1; i += 1) {
      const a = PATH[i];
      const b = PATH[i + 1];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      pathSegments.push({ a, b, length, start: pathLength });
      pathLength += length;
    }
  }
  function scaleIslands() {
    // Inseln bleiben in Referenz-Koordinaten – kein Skalieren mehr nötig.
    ISLANDS = MAPS[state.mapKey] ? MAPS[state.mapKey].islands : ISLANDS;
  }

  let audioContext = null;
  let toastTimer = null;
  let towerId = 0;
  let enemyId = 0;

  // ── Grafik-Assets (gezeichnete SVG-Sprites) ─────────────────────────────────
  // Jeder Turm hat ein Sprite in assets/towers/<key>.svg (80×80, Standfuß unten),
  // jedes Boden-Feld eines in assets/ground/<name>.svg (84×84, kreisrund zentriert).
  // Die Bilder werden einmal geladen; bis sie da sind, greift der Vektor-Fallback.
  const ASSET_BASE = "./assets/";
  // Im Sprite liegt die Standmarkierung (Boden-Kreis) bei y≈68 von 80 → wir
  // verankern den Sprite so, dass dieser Kreis genau auf (tower.x, tower.y) sitzt.
  // Etwas kleiner als früher (80 → 68), damit das sichtbare Asset besser zur
  // Platzierungs-Hitbox (Standfuß) passt und nichts über die Straße ragt.
  const TOWER_SPRITE_SIZE = 68;       // logische Zeichengröße ≈ viewBox
  const TOWER_SPRITE_FOOT = Math.round(TOWER_SPRITE_SIZE * 0.35); // Boden-Kreis → Spritemitte
  // Sichtbare Straßenbreite. Etwas dünner als früher (78 → 58): mehr Baufläche,
  // Optik bleibt gleich (gleiche Farben/Ränder, nur schmaler).
  const ROAD_W = 58;
  const ROAD_HALF = ROAD_W / 2;
  const towerSprites = {};
  const groundSprites = {};
  const heroSprites = {};
  function loadSprite(store, key, url) {
    const img = new Image();
    img.addEventListener("load", () => { store[key] = img; });
    img.src = url;
  }
  function loadAssets() {
    Object.keys(TOWERS).forEach(k => loadSprite(towerSprites, k, `${ASSET_BASE}towers/${k}.svg`));
    ["nails", "acid", "ice", "crater", "aura", "prisma"]
      .forEach(k => loadSprite(groundSprites, k, `${ASSET_BASE}ground/${k}.svg`));
    Object.keys(HEROES).forEach(k => loadSprite(heroSprites, k, `${ASSET_BASE}heroes/${k}.svg`));
  }

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function pathPoint(progress) {
    const d = clamp(progress, 0, pathLength);
    for (const segment of pathSegments) {
      if (d <= segment.start + segment.length) {
        const t = (d - segment.start) / segment.length;
        return { x: lerp(segment.a[0], segment.b[0], t), y: lerp(segment.a[1], segment.b[1], t) };
      }
    }
    return { x: PATH[PATH.length - 1][0], y: PATH[PATH.length - 1][1] };
  }

  function pointSegmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const denom = dx * dx + dy * dy;
    const t = denom ? clamp(((px - ax) * dx + (py - ay) * dy) / denom, 0, 1) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }
  function distanceToPath(x, y) {
    let nearest = Infinity;
    for (const s of pathSegments) nearest = Math.min(nearest, pointSegmentDistance(x, y, s.a[0], s.a[1], s.b[0], s.b[1]));
    return nearest;
  }
  // Nächstgelegener Punkt AUF der Bahn (Bahn-Mitte) zu (x,y) + dessen Abstand.
  // prog = Bahn-Fortschritt (Bogenlänge) dieses Punkts – für den Magnetturm.
  function closestPathPoint(x, y) {
    let best = { x, y, dist: Infinity, prog: 0 };
    for (const s of pathSegments) {
      const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
      const denom = dx * dx + dy * dy;
      const t = denom ? clamp(((x - s.a[0]) * dx + (y - s.a[1]) * dy) / denom, 0, 1) : 0;
      const px = s.a[0] + t * dx, py = s.a[1] + t * dy;
      const dist = Math.hypot(x - px, y - py);
      if (dist < best.dist) best = { x: px, y: py, dist, prog: s.start + t * s.length };
    }
    return best;
  }
  // Bahn-Fortschritt eines Bahn-Punkts (aus closestPathPoint).
  function progressAt(point) { return point.prog || 0; }

  function playSound(kind) {
    if (!state.sound) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;
      const sounds = {
        place: [330, 520, 0.09, "sine"], shot: [240, 180, 0.035, "square"], pop: [560, 230, 0.045, "sine"],
        upgrade: [420, 760, 0.13, "triangle"], ability: [180, 680, 0.28, "sawtooth"],
        leak: [180, 85, 0.18, "sawtooth"], wave: [350, 600, 0.16, "triangle"], buy: [500, 880, 0.16, "triangle"]
      };
      const c = sounds[kind] || sounds.shot;
      const vol = clamp((state.volume ?? 70) / 100, 0, 1);
      if (vol <= 0) return;
      osc.type = c[3];
      osc.frequency.setValueAtTime(c[0], now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, c[1]), now + c[2]);
      gain.gain.setValueAtTime((kind === "shot" || kind === "pop" ? 0.018 : 0.035) * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + c[2]);
      osc.connect(gain).connect(audioContext.destination);
      osc.start(now);
      osc.stop(now + c[2]);
    } catch (_) { state.sound = false; }
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    toastTimer = setTimeout(() => ui.toast.classList.remove("show"), 1800);
  }
  function showBanner(message) {
    ui.roundBanner.textContent = message;
    ui.roundBanner.classList.add("show");
    state.bannerTimer = 1.8;
  }

  // ── Wallet / Meta-Shop ──────────────────────────────────────────────────────
  function renderWallet() { ui.walletValue.textContent = Math.round(save.dust); }

  // ── Einstellungen (Ton, Lautstärke, Design, Anleitung) ──────────────────────
  function applyTheme(key) {
    // Festes Design – immer Aurora (neutrales Pastell/Mint).
    save.theme = "aurora";
    document.body.dataset.theme = "aurora";
  }
  function syncSettingsUI() {
    ui.soundToggle.setAttribute("aria-pressed", state.sound ? "true" : "false");
    ui.soundToggle.querySelector(".toggle-text").textContent = state.sound ? "An" : "Aus";
    ui.volumeSlider.value = state.volume;
  }
  function openSettings() {
    syncSettingsUI();
    ui.settingsModal.classList.add("show");
    if (state.started && state.screen === "game" && state.phase !== "over" && state.phase !== "victory") state.paused = true;
    updateHUD(true);
  }
  function closeSettings() {
    ui.settingsModal.classList.remove("show");
    if (state.started && state.screen === "game" && state.phase !== "over" && state.phase !== "victory") state.paused = false;
    state.lastTime = performance.now();
    updateHUD(true);
  }

  // ── Turm-Info: kompletter Upgrade-Baum (3 Pfade × 5 Stufen), BTD-Stil ────────
  function openTowerInfo(key) {
    const tower = TOWERS[key];
    if (!tower) return;
    ui.infoIcon.textContent = tower.glyph;
    ui.infoIcon.style.color = tower.color;
    ui.infoIcon.style.background = `${tower.color}22`;
    ui.infoName.textContent = tower.name;
    ui.infoDesc.textContent = tower.description;
    ui.infoCost.textContent = `💎 ${tower.cost}`;

    ui.infoTree.innerHTML = "";
    PATH_KEYS.forEach(pk => {
      const pathDef = tower.paths[pk];
      const row = document.createElement("div");
      row.className = "info-path";
      row.style.setProperty("--tower-color", tower.color);
      let tiers = "";
      pathDef.tiers.forEach((tier, i) => {
        tiers += `<div class="info-tier">
          <span class="info-tier-num">${i + 1}</span>
          <span class="info-tier-body"><strong>${tier.name} <em class="info-tier-cost">💎${tier.cost}</em></strong><small>${tier.shortDescription}</small></span>
        </div>`;
      });
      row.innerHTML = `<div class="info-path-head">${PATH_ICON[pk]} ${pathDef.name}</div>
        <div class="info-row">${tiers}</div>`;
      ui.infoTree.appendChild(row);
    });
    ui.infoNote.textContent = "Regel: Du darfst pro Turm max. 2 Pfade ausbauen — einer voll (bis 5), der zweite nur bis Stufe 2.";
    ui.infoModal.classList.add("show");
  }
  function closeTowerInfo() { ui.infoModal.classList.remove("show"); }

  // ── Upgrade-Tabelle: ALLE 210 Upgrades, direkt aus towers.js gerendert ──────
  // Keine hartcodierten Texte — jede Zelle kommt aus den Datenfeldern.
  const ATTACK_LABEL = {
    projectile: "Geschoss", hitscan: "Soforttreffer", chain: "Kettenblitz",
    beam: "Strahl", ring: "Puls (alle in Reichweite)", ground: "Bodenfalle",
    radial: "Rundumsalve", support: "Unterstützung"
  };
  const DTYPE_LABEL = {
    normal: "Normal", explosive: "Explosiv", piercing: "Durchschlag",
    fire: "Feuer", ice: "Eis", electric: "Elektro", poison: "Gift",
    laser: "Laser", magic: "Magie", trueDamage: "Purschaden",
    antiArmor: "Anti-Panzer", antiBoss: "Anti-Boss"
  };
  const EFFECT_LABEL = {
    camo: "Tarnsicht", seek: "Zielsuchend", burn: "Schaden über Zeit",
    stun: "Betäubung", freeze: "Einfrieren (+25 % Schaden)",
    cluster: "Splitterbomben", puddle: "Bodenfeld", shatter: "Schildbrecher",
    armor: "Ignoriert Schilde", mark: "Markierung (+30 %)",
    gold: "+60 % Diamanten", goldPlus: "Gold-Bonus verdoppelt",
    shrink: "Schrumpft Gegner", linger: "Sägeblatt bleibt liegen",
    return: "Bumerang-Rückflug", orbit: "Orbitalklingen",
    slowaura: "Slow-Aura", sharecamo: "Teilt Tarnsicht",
    root: "Verwurzeln", knockback: "Rückstoß", grantFlying: "Trifft Flieger",
    fifthShotCrit: "Jeder 5. Schuss krit", rampBoost: "Aufheizen ×2",
    rampMax: "Aufladung bis +200 %", strongDoT: "Doppeltes Gift/Feuer",
    rootedBonus: "Verwurzelte +25 %", mobKnock: "Rückstoß auf Bosse",
    longFreeze: "Längeres Einfrieren", longSlow: "Längerer Slow",
    strongAura: "Starke Aura", chainPower: "Starke Kette",
    longMark: "Lange Markierung", rootMobs: "Wurzelt auch Zeppeline",
    execute: "Exekutiert unter 15 % HP", stunMobs: "Betäubt auch Zeppeline",
    freezeMobs: "Friert auch Zeppeline", critVsFrozen: "Krit auf Gefrorene",
    bounty: "+3 💎 pro Abschuss", decamo: "Enttarnt dauerhaft",
    airPull: "Sog erfasst Flieger"
  };
  const pct = v => `${v > 0 ? "+" : ""}${Math.round(v * 100)} %`;

  // Kompakte „Effekt"-Zusammenfassung eines Upgrades aus seinen Datenfeldern.
  function upgradeEffectSummary(u) {
    const out = [];
    if (u.specialEffect) {
      (Array.isArray(u.specialEffect) ? u.specialEffect : [u.specialEffect])
        .forEach(f => out.push(EFFECT_LABEL[f] || f));
    }
    if (u.slowSet) out.push(`Slow auf ${Math.round(u.slowSet * 100)} % Tempo`);
    if (u.pierceBonus) out.push(`+${u.pierceBonus} Durchschlag`);
    if (u.projectileCountBonus) out.push(`+${u.projectileCountBonus} Projektil(e)`);
    if (u.chainBonus) out.push(`+${u.chainBonus} Sprünge`);
    if (u.radialBonus) out.push(`+${u.radialBonus} Speere`);
    if (u.critChanceBonus) out.push(`+${Math.round(u.critChanceBonus * 100)} % Kritchance`);
    if (u.critMultiplierBonus) out.push(`+${u.critMultiplierBonus} Kritschaden`);
    if (u.projectileSpeedBonus) out.push(`${pct(u.projectileSpeedBonus)} Geschosstempo`);
    if (u.ampBonus) out.push(`${pct(u.ampBonus)} Tempo-Buff`);
    if (u.dmgAmpBonus) out.push(`${pct(u.dmgAmpBonus)} Schadens-Buff`);
    if (u.critAmpBonus) out.push(`${pct(u.critAmpBonus)} Krit-Buff`);
    if (u.supplyBonus) out.push(`+${u.supplyBonus} 💎 pro Welle`);
    if (u.pullBonus) out.push(`+${u.pullBonus} Sogstärke`);
    if (u.knockbackBonus) out.push(`+${u.knockbackBonus} Rückstoß`);
    if (u.rootTimeBonus) out.push(`+${u.rootTimeBonus}s Wurzeldauer`);
    if (u.spikeCountBonus) out.push(`+${u.spikeCountBonus} Nagel/Abwurf`);
    if (u.spikePierceBonus) out.push(`+${u.spikePierceBonus} Nagel-Durchschlag`);
    if (u.spikeLifeBonus) out.push(`+${u.spikeLifeBonus}s Nagel-Haltbarkeit`);
    if (u.spikeSplashBonus) out.push(`+${u.spikeSplashBonus} Nagel-Splitterradius`);
    return out.join(" · ") || "—";
  }

  let tableFilterTower = "all";
  function renderUpgradeTable() {
    if (!TDATA) return;
    // Filter-Chips (Alle + je Turm) einmalig bzw. bei jedem Öffnen aufbauen.
    ui.tableFilter.innerHTML = "";
    const mkChip = (id, label, color) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "table-chip" + (tableFilterTower === id ? " active" : "");
      if (color) b.style.setProperty("--chip-color", color);
      b.textContent = label;
      b.addEventListener("click", () => { tableFilterTower = id; renderUpgradeTable(); });
      ui.tableFilter.appendChild(b);
    };
    mkChip("all", "Alle Türme");
    Object.values(TDATA.towers).forEach(t => mkChip(t.towerId, `${t.glyph} ${t.name}`, t.color));

    const dmgCell = u => {
      const parts = [];
      if (u.damageBonus) parts.push(pct(u.damageBonus));
      if (u.flatDamage) parts.push(`+${u.flatDamage}`);
      return parts.join(" · ") || "—";
    };
    const head = `<thead><tr>
      <th>Icon</th><th>Upgrade</th><th>Turm</th><th>Pfad</th><th>Tier</th>
      <th>Kosten</th><th>Angriffstyp</th><th>Schadenstyp</th><th>Schaden</th>
      <th>Fläche</th><th>Radius</th><th>Reichweite</th><th>Tempo</th>
      <th>Besonderer Effekt</th><th>Fähigkeit</th><th>Cooldown</th><th>Beschreibung</th>
    </tr></thead>`;
    let body = "";
    Object.values(TDATA.towers).forEach(t => {
      if (tableFilterTower !== "all" && tableFilterTower !== t.towerId) return;
      body += `<tr class="table-tower-row" style="--chip-color:${t.color}">
        <td colspan="17"><strong>${t.glyph} ${t.name}</strong> · ${t.category} ·
        Basis: 💎${t.baseCost} · ${t.baseDamage} Schaden · ${t.range >= 9999 ? "∞" : t.range} Reichweite ·
        ${t.attackSpeed ? t.attackSpeed + "/s" : "passiv"} · ${DTYPE_LABEL[t.damageType] || t.damageType}
        ${t.canHitFlying ? "" : " · <em>trifft keine Flieger</em>"}</td></tr>`;
      TDATA.upgrades.filter(u => u.towerId === t.towerId).forEach(u => {
        body += `<tr>
          <td><span class="table-glyph" style="color:${t.color}">${t.glyph}</span></td>
          <td class="table-name">${u.name}</td>
          <td>${t.name}</td>
          <td>${u.path} · ${u.pathName}</td>
          <td>${u.tier}</td>
          <td class="table-cost">💎${u.cost}</td>
          <td>${ATTACK_LABEL[u.attackType] || u.attackType}</td>
          <td>${DTYPE_LABEL[u.damageType] || u.damageType}</td>
          <td>${dmgCell(u)}</td>
          <td>${u.splashDamage ? "+" + u.splashDamage : "—"}</td>
          <td>${u.splashRadius ? "+" + u.splashRadius : "—"}</td>
          <td>${u.rangeBonus ? pct(u.rangeBonus) : "—"}</td>
          <td>${u.attackSpeedMultiplier !== 1 ? pct(u.attackSpeedMultiplier - 1) : "—"}</td>
          <td class="table-effect">${upgradeEffectSummary(u)}</td>
          <td>${u.abilityName || "—"}</td>
          <td>${u.abilityCooldown ? u.abilityCooldown + "s" : "—"}</td>
          <td class="table-desc">${u.shortDescription}</td>
        </tr>`;
      });
    });
    ui.upgradeTable.innerHTML = head + `<tbody>${body}</tbody>`;
  }
  function openUpgradeTable() { renderUpgradeTable(); ui.tableModal.classList.add("show"); }
  function closeUpgradeTable() { ui.tableModal.classList.remove("show"); }

  // ── Helden-Info: Stufenleiter, Fähigkeits-Freischaltung & Wirkung ───────────
  function openHeroInfo(key) {
    const hero = HEROES[key];
    if (!hero) return;
    const live = state.hero && state.hero.heroKey === key ? state.hero : null;
    const lvl = live ? live.level : 1;
    ui.infoIcon.textContent = hero.glyph;
    ui.infoIcon.style.color = hero.color;
    ui.infoIcon.style.background = `${hero.color}22`;
    ui.infoName.textContent = hero.name;
    ui.infoDesc.textContent = hero.blurb;
    ui.infoCost.textContent = live ? `Stufe ${lvl}/${HERO_MAX_LEVEL}` : "Held";

    // Eine „Pfad"-Zeile pro Thema: Fähigkeit + Stufenleiter mit XP-Schwellen.
    ui.infoTree.innerHTML = "";
    const ab = hero.ability;
    const abReady = lvl >= (ab.level || 1);
    const abRow = document.createElement("div");
    abRow.className = "info-path";
    abRow.style.setProperty("--tower-color", hero.color);
    abRow.innerHTML = `<div class="info-path-head">★ Fähigkeit · ${ab.name}</div>
      <div class="info-row">
        <div class="info-tier">
          <span class="info-tier-num">${ab.level || 1}</span>
          <span class="info-tier-body"><strong>${abReady ? "Freigeschaltet ✓" : `Ab Stufe ${ab.level || 1}`}</strong><small>${ab.blurb}</small></span>
        </div>
        <div class="info-tier">
          <span class="info-tier-num">⏱</span>
          <span class="info-tier-body"><strong>Abklingzeit ${ab.cooldown}s</strong><small>${ab.duration ? `Wirkt ${ab.duration}s lang.` : "Soforteffekt."}</small></span>
        </div>
      </div>`;
    ui.infoTree.appendChild(abRow);

    // Stufenleiter: zeigt XP-Schwellen und hebt die aktuelle/erreichte Stufe hervor.
    const lvlRow = document.createElement("div");
    lvlRow.className = "info-path";
    lvlRow.style.setProperty("--tower-color", hero.color);
    let tiers = "";
    for (let i = 0; i < HERO_MAX_LEVEL; i += 1) {
      const reached = lvl >= i + 1;
      const isAbility = (i + 1) === (ab.level || 1);
      tiers += `<div class="info-tier" style="${reached ? "" : "opacity:.5"}">
        <span class="info-tier-num">${i + 1}</span>
        <span class="info-tier-body"><strong>${reached ? "Erreicht" : `${HERO_XP[i]} XP`}</strong><small>${isAbility ? "Fähigkeit frei" : reached ? "✓" : "noch offen"}</small></span>
      </div>`;
    }
    lvlRow.innerHTML = `<div class="info-path-head">⬆ Stufen (XP durch Treffer)</div>
      <div class="info-row info-row-levels">${tiers}</div>`;
    ui.infoTree.appendChild(lvlRow);

    ui.infoNote.textContent = live
      ? `Aktuell Stufe ${lvl}. Der Held sammelt mit jedem getöteten Gegner XP und wird stärker.`
      : "Setze den Helden ein, dann sammelt er XP und schaltet seine Fähigkeit frei.";
    ui.infoModal.classList.add("show");
  }

  // ── Item-Info: kurze Erklärung des Einsatz-Items ────────────────────────────
  function openItemInfo(key) {
    const it = ITEMS[key];
    if (!it) return;
    ui.infoIcon.textContent = it.glyph;
    ui.infoIcon.style.color = it.color;
    ui.infoIcon.style.background = `${it.color}22`;
    ui.infoName.textContent = it.name;
    ui.infoDesc.textContent = it.blurb;
    ui.infoCost.textContent = `${state.runItems[key] || 0}× übrig`;
    ui.infoTree.innerHTML = "";
    ui.infoNote.textContent = "Einsatz-Items wirken sofort auf alle Gegner — nur während einer Welle einsetzbar.";
    ui.infoModal.classList.add("show");
  }

  function renderMapGrid() {
    ui.mapGrid.innerHTML = "";
    Object.entries(MAPS).forEach(([key, map]) => {
      const owned = save.maps.includes(key);
      const card = document.createElement(owned ? "button" : "div");
      card.className = "map-card" + (owned ? "" : " locked") + (state.mapKey === key && owned ? " active" : "");
      card.innerHTML = `
        <canvas class="map-thumb" width="260" height="132" data-map="${key}"></canvas>
        <div class="map-body">
          <strong>${map.name}</strong>
          <small>${map.blurb}</small>
          <div class="map-tags">${map.tags.map(t => `<span class="map-tag">${t}</span>`).join("")}
            <span class="map-tag" style="color:var(--gold)">Belohnung ✦${map.reward}</span></div>
        </div>
        ${owned ? "" : `<div class="map-lock"><span class="lock-cost">✦ ${map.cost}</span><small>Im Shop kaufen</small></div>`}`;
      if (owned) card.addEventListener("click", () => { state.mapKey = key; renderMapGrid(); updateLaunch(); });
      ui.mapGrid.appendChild(card);
      drawMapThumb(card.querySelector(".map-thumb"), map);
    });
  }

  function drawMapThumb(cv, map) {
    const c = cv.getContext("2d");
    const sx = cv.width / BASE_W, sy = cv.height / BASE_H;
    c.fillStyle = "#102c3c"; c.fillRect(0, 0, cv.width, cv.height);
    c.lineCap = "round"; c.lineJoin = "round";
    const draw = (color, w) => {
      c.beginPath();
      c.moveTo(map.path[0][0] * sx, map.path[0][1] * sy);
      for (let i = 1; i < map.path.length; i += 1) c.lineTo(map.path[i][0] * sx, map.path[i][1] * sy);
      c.strokeStyle = color; c.lineWidth = w; c.stroke();
    };
    draw("#d0ad6b", 11); draw("#ebcc88", 7);
  }

  function metaCard({ id, color, glyph, name, blurb, state: st, cost, count }) {
    const item = document.createElement("button");
    item.className = "shop-item" + (st === "equipped" ? " is-active" : "");
    item.style.setProperty("--si-color", color);
    let cta;
    if (st === "buy") cta = save.dust >= cost ? `<span class="shop-cta buy">✦ ${cost}</span>` : `<span class="shop-cta broke">✦ ${cost}</span>`;
    else if (st === "owned") cta = `<span class="shop-cta owned">Auswählen</span>`;
    else if (st === "equipped") cta = `<span class="shop-cta equipped">Ausgerüstet ✓</span>`;
    else if (st === "stock") cta = save.dust >= cost ? `<span class="shop-cta buy">✦ ${cost} · Vorrat ${count}</span>` : `<span class="shop-cta broke">✦ ${cost} · Vorrat ${count}</span>`;
    item.innerHTML = `<div class="si-icon">${glyph}</div><strong>${name}</strong><small>${blurb}</small>${cta}`;
    item.dataset.id = id;
    return item;
  }

  function renderShop() {
    // Karten
    ui.shopMaps.innerHTML = "";
    Object.entries(MAPS).forEach(([key, map]) => {
      const owned = save.maps.includes(key);
      const card = metaCard({
        id: key, color: "#46d7ff", glyph: map.name[0], name: map.name, blurb: map.blurb,
        state: owned ? "equipped" : "buy", cost: map.cost
      });
      if (owned) card.querySelector(".shop-cta").outerHTML = `<span class="shop-cta owned">Im Besitz ✓</span>`;
      if (!owned) card.addEventListener("click", () => buyMap(key));
      ui.shopMaps.appendChild(card);
    });
    // Helden
    ui.shopSkins.innerHTML = "";
    Object.entries(HEROES).forEach(([key, hero]) => {
      const owned = save.heroes.includes(key);
      const equipped = save.selectedHero === key;
      const card = metaCard({
        id: key, color: hero.color, glyph: hero.glyph, name: hero.name, blurb: hero.blurb,
        state: equipped ? "equipped" : owned ? "owned" : "buy", cost: hero.cost
      });
      if (equipped) card.querySelector(".shop-cta").outerHTML = `<span class="shop-cta equipped">Gewählt ✓</span>`;
      card.addEventListener("click", () => owned ? selectHero(key) : buyHero(key));
      ui.shopSkins.appendChild(card);
    });
    // Items
    ui.shopItems.innerHTML = "";
    Object.entries(ITEMS).forEach(([key, it]) => {
      const card = metaCard({
        id: key, color: it.color, glyph: it.glyph, name: it.name, blurb: it.blurb,
        state: "stock", cost: it.cost, count: save.items[key] || 0
      });
      card.addEventListener("click", () => buyItem(key));
      ui.shopItems.appendChild(card);
    });
  }

  function buyMap(key) {
    const map = MAPS[key];
    if (save.dust < map.cost) return showToast("Nicht genug Sternenstaub");
    save.dust -= map.cost; save.maps.push(key); persist();
    playSound("buy"); showToast(`${map.name} freigeschaltet!`);
    renderWallet(); renderShop(); renderMapGrid();
  }
  function buyHero(key) {
    const hero = HEROES[key];
    if (save.dust < hero.cost) return showToast("Nicht genug Sternenstaub");
    save.dust -= hero.cost; save.heroes.push(key); save.selectedHero = key; persist();
    playSound("buy"); showToast(`${hero.name} rekrutiert!`);
    renderWallet(); renderShop();
  }
  function selectHero(key) { save.selectedHero = key; persist(); playSound("place"); renderShop(); }
  function buyItem(key) {
    const it = ITEMS[key];
    if (save.dust < it.cost) return showToast("Nicht genug Sternenstaub");
    save.dust -= it.cost; save.items[key] = (save.items[key] || 0) + 1; persist();
    playSound("buy"); showToast(`${it.name} gekauft`);
    renderWallet(); renderShop();
  }

  // ── Screen-Flow ─────────────────────────────────────────────────────────────
  function showScreen(name) {
    state.screen = name;
    ui.menuScreen.classList.toggle("hidden", name !== "menu");
    ui.shopScreen.classList.toggle("hidden", name !== "shop");
    ui.gameScreen.classList.toggle("hidden", name !== "game");
    // Die obere Leiste schaltet zwischen Wallet (Menü/Shop) und der vollständigen
    // Spiel-Steuerung (Welle/Auto/Pause/Tempo) um. Im Spiel verschwindet das Wallet.
    document.querySelector(".topbar").dataset.mode = name === "game" ? "game" : "meta";
    if (name === "game") requestAnimationFrame(resizeCanvas);
  }
  function updateLaunch() {
    ui.launchLabel.textContent = `${MAPS[state.mapKey].name} starten`;
  }

  // ── Drag-to-place: Karte aus der Leiste aufs Spielfeld ziehen ───────────────
  // Startet bei einem echten Ziehen (nicht nur Tap) die Platzierung und folgt
  // dem Finger/Cursor über dem Canvas. Loslassen über dem Feld platziert.
  function addDragToPlace(card, towerKey, kind) {
    card.addEventListener("pointerdown", event => {
      if (event.button != null && event.button !== 0) return;
      if (!state.started || state.phase === "over" || state.phase === "victory") return;
      // Bezahlbarkeit grob prüfen (genaue Prüfung passiert beim Platzieren).
      if (kind === "tower" && state.credits < TOWERS[towerKey].cost) return;
      if (kind === "hero" && (state.heroPlaced || state.credits < HERO_PLACE_COST)) return;

      const startX = event.clientX, startY = event.clientY;
      let dragging = false;

      const onMove = ev => {
        if (!dragging) {
          // Erst ab einer Schwelle als Ziehen werten – darunter bleibt es ein Tap
          // bzw. ein vertikales Panel-Scrollen (touch-action: pan-y greift dann).
          const dx = ev.clientX - startX, dy = ev.clientY - startY;
          if (Math.hypot(dx, dy) < 12) return;
          dragging = true;
          // Platzierungsmodus aktivieren (wie chooseTower/chooseHero, aber ohne Toggle).
          if (kind === "hero") {
            state.selectedShop = save.selectedHero; state.selectedKind = "hero";
          } else {
            state.selectedShop = towerKey; state.selectedKind = "tower";
          }
          state.selectedTower = null;
          hidePopover();
          ui.placementHint.classList.add("show");
          updateShop();
        }
        // Vorschau am Canvas aktualisieren, falls der Zeiger über dem Feld ist.
        const rect = canvas.getBoundingClientRect();
        if (ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
          state.hover = {
            x: (ev.clientX - rect.left) / rect.width * W,
            y: (ev.clientY - rect.top) / rect.height * H
          };
        } else {
          state.hover = null;
        }
      };
      const onUp = ev => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        if (!dragging) return; // war nur ein Tap → click-Handler übernimmt
        const rect = canvas.getBoundingClientRect();
        if (ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
          const x = (ev.clientX - rect.left) / rect.width * W;
          const y = (ev.clientY - rect.top) / rect.height * H;
          if (state.selectedShop) placeTower(x, y);
        } else {
          cancelPlacement(); // außerhalb losgelassen → abbrechen
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
    });
  }

  // ── Turm-Shop (im Spiel) ────────────────────────────────────────────────────
  function createShop() {
    // Held ganz oben in eigener Sektion (eine breite Karte).
    ui.heroShop.innerHTML = "";
    const hero = HEROES[save.selectedHero];
    const hbtn = document.createElement("button");
    hbtn.type = "button";
    hbtn.className = "tower-card hero-card";
    hbtn.dataset.hero = save.selectedHero;
    hbtn.style.setProperty("--tower-color", hero.color);
    hbtn.innerHTML = `
      <span class="tower-icon">${hero.glyph}</span>
      <span><strong>${hero.name}</strong><small>Held · levelt automatisch</small></span>
      <span class="tower-price">💎 ${HERO_PLACE_COST}</span>`;
    hbtn.addEventListener("click", () => chooseHero());
    addDragToPlace(hbtn, null, "hero");
    ui.heroShop.appendChild(hbtn);

    // Türme darunter.
    ui.shop.innerHTML = "";
    Object.entries(TOWERS).forEach(([key, tower], index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tower-card";
      button.dataset.tower = key;
      button.style.setProperty("--tower-color", tower.color);
      button.innerHTML = `
        <span class="tower-icon">${tower.glyph}</span>
        <strong>${tower.name}</strong>
        <span class="tower-price">💎 ${tower.cost}</span>`;
      button.addEventListener("click", () => chooseTower(key));
      addDragToPlace(button, key, "tower");
      ui.shop.appendChild(button);
    });
  }

  // Kompakte Icon-Leiste unten links: Helden-Fähigkeit + Einsatz-Items. Jedes
  // Element ist ein Icon mit kleinem „i" (öffnet eine Erklärung) und einer
  // Status-/Anzahl-Zeile darunter.
  function createItemDock() {
    ui.itemDock.innerHTML = "";

    // Helden-Fähigkeit (sobald der Held platziert ist) – nur Icon.
    if (state.hero) {
      const hero = HEROES[state.hero.heroKey];
      const cell = document.createElement("div");
      cell.className = "dock-cell hero-ability";
      cell.style.setProperty("--ib-color", hero.color);
      cell.innerHTML = `
        <button type="button" class="dock-icon" data-ability="hero" aria-label="${hero.ability.name}">
          <span class="di-glyph">${hero.glyph}</span>
          <span class="di-sub ab-sub">…</span>
        </button>
        <button type="button" class="dock-info" data-ability-info="hero" aria-label="Was macht die Fähigkeit?">i</button>`;
      cell.querySelector(".dock-icon").addEventListener("click", useHeroAbility);
      cell.querySelector(".dock-info").addEventListener("click", () => openHeroInfo(state.hero.heroKey));
      ui.itemDock.appendChild(cell);
    }

    Object.entries(ITEMS).forEach(([key, it]) => {
      if (!state.runItems[key]) return;
      const cell = document.createElement("div");
      cell.className = "dock-cell";
      cell.style.setProperty("--ib-color", it.color);
      cell.innerHTML = `
        <button type="button" class="dock-icon" data-item="${key}" aria-label="${it.name}">
          <span class="di-glyph">${it.glyph}</span>
          <span class="di-sub">${state.runItems[key]}×</span>
        </button>
        <button type="button" class="dock-info" data-item-info="${key}" aria-label="Was macht ${it.name}?">i</button>`;
      cell.querySelector(".dock-icon").addEventListener("click", () => useItem(key));
      cell.querySelector(".dock-info").addEventListener("click", () => openItemInfo(key));
      ui.itemDock.appendChild(cell);
    });
  }

  function chooseTower(key) {
    if (!state.started || state.phase === "over" || state.phase === "victory") return;
    const config = TOWERS[key];
    if (state.credits < config.cost) return showToast("Nicht genug Diamanten");
    if (state.selectedShop === key && state.selectedKind === "tower") return cancelPlacement();
    state.selectedShop = key;
    state.selectedKind = "tower";
    state.selectedTower = null;
    hidePopover(); hideHeroPopover();
    ui.placementHint.textContent = `${config.name} platzieren — heller Kreis = Standfuß, rote Zone = gesperrt`;
    ui.placementHint.classList.add("show");
    updateShop();
  }
  function chooseHero() {
    if (!state.started || state.phase === "over" || state.phase === "victory") return;
    if (state.heroPlaced) return showToast("Held ist bereits im Einsatz");
    if (state.credits < HERO_PLACE_COST) return showToast("Nicht genug Diamanten");
    if (state.selectedKind === "hero") return cancelPlacement();
    state.selectedShop = save.selectedHero;
    state.selectedKind = "hero";
    state.selectedTower = null;
    hidePopover(); hideHeroPopover();
    ui.placementHint.textContent = `${HEROES[save.selectedHero].name} platzieren — rote Zone = gesperrt`;
    ui.placementHint.classList.add("show");
    updateShop();
  }
  function cancelPlacement() {
    state.selectedShop = null;
    state.selectedKind = null;
    state.hover = null;
    ui.placementHint.classList.remove("show");
    updateShop();
  }
  // ── Platzierung: Standfuß-Regel ─────────────────────────────────────────────
  // Der STANDFUSS (sichtbarer Boden-Kreis des Sprites) ist die Platzierungs-
  // Hitbox. Er darf die Straße nicht berühren — der Turm-Körper darüber darf
  // aus Perspektiv-Gründen minimal hineinragen, aber nie der Fuß.
  const TOWER_RADIUS = 21;                    // Klick-/Auswahlradius (großzügig)
  const TOWER_FOOT = 17;                      // Standfuß-Radius = Platzierungs-Hitbox
  const TOWER_GAP = TOWER_FOOT * 2;           // 34px → Füße berühren sich, keine Lücke
  function validPlacement(x, y) {
    if (x < TOWER_FOOT || x > W - TOWER_FOOT || y < TOWER_FOOT || y > H - TOWER_FOOT) return false;
    if (distanceToPath(x, y) < ROAD_HALF + TOWER_FOOT) return false;
    if (state.hero && Math.hypot(state.hero.x - x, state.hero.y - y) < TOWER_GAP + 4) return false;
    return !state.towers.some(t => Math.hypot(t.x - x, t.y - y) < TOWER_GAP);
  }
  function placeTower(x, y) {
    if (!state.selectedShop) return;
    if (state.selectedKind === "hero") return placeHero(x, y);
    const config = TOWERS[state.selectedShop];
    if (!validPlacement(x, y)) return showToast("Hier ist kein Platz");
    if (state.credits < config.cost) { showToast("Nicht genug Diamanten"); return cancelPlacement(); }
    const tower = {
      id: ++towerId, type: state.selectedShop, x, y,
      paths: { a: 0, b: 0, c: 0 },
      cooldown: Math.random() * 0.15,
      // Start-Zielpriorität aus den Turmdaten (Sniper/Laser: stärkstes Ziel).
      targetMode: config.targetPriority === "strong" ? "strong" : "first",
      invested: config.cost,
      angle: -Math.PI / 2, pulse: 0, abilityCd: 0, shotCount: 0, ramp: 0
    };
    state.towers.push(tower);
    state.credits -= config.cost;
    state.selectedShop = null; state.selectedKind = null;
    state.selectedTower = tower;
    ui.placementHint.classList.remove("show");
    playSound("place");
    burst(x, y, config.color, 12, 80);
    updateSelection();
    updateHUD(true);
  }
  function placeHero(x, y) {
    const hero = HEROES[save.selectedHero];
    if (!validPlacement(x, y)) return showToast("Hier ist kein Platz");
    if (state.credits < HERO_PLACE_COST) { showToast("Nicht genug Diamanten"); return cancelPlacement(); }
    state.hero = {
      id: ++towerId, heroKey: save.selectedHero, isHero: true, x, y,
      level: 1, xp: 0, cooldown: Math.random() * 0.2, targetMode: "first",
      angle: -Math.PI / 2, pulse: 0, ability: 0, abilityActive: 0
    };
    state.heroPlaced = true;
    state.credits -= HERO_PLACE_COST;
    state.selectedShop = null; state.selectedKind = null;
    ui.placementHint.classList.remove("show");
    playSound("place");
    burst(x, y, hero.color, 18, 110);
    createItemDock();
    updateHUD(true);
  }

  // ── Pfad-/Stat-Logik ────────────────────────────────────────────────────────
  function totalTier(tower) { return tower.paths.a + tower.paths.b + tower.paths.c; }
  function usedPaths(tower) { return PATH_KEYS.filter(k => tower.paths[k] > 0).length; }

  // Bloons-Regel: max 2 Pfade; ein Pfad darf auf 5, sobald ein zweiter >0 ist,
  // darf der zweite höchstens 2 erreichen und kein dritter Pfad darf starten.
  function canUpgradePath(tower, path) {
    const p = tower.paths;
    if (p[path] >= 5) return false;
    const openOthers = PATH_KEYS.filter(k => k !== path && p[k] > 0);
    if (p[path] === 0 && openOthers.length >= 2) return false;
    if (p[path] >= 2 && openOthers.some(k => p[k] >= 3)) return false;
    return true;
  }

  // Kosten der NÄCHSTEN Stufe eines Pfads: jedes Upgrade hat in towers.js
  // seinen eigenen, handbalancierten Preis. (Fallback-Formel nur für den
  // theoretischen Fall, dass ein Upgrade keinen Preis trägt.)
  function pathUpgradeCost(tower, path) {
    const pathDef = TOWERS[tower.type].paths[path];
    const next = pathDef && pathDef.tiers[tower.paths[path]];
    if (next && next.cost != null) return next.cost;
    const base = TOWERS[tower.type].cost;
    const tier = tower.paths[path];
    const uc = CFG.upgradeCost || { base: 0.55, linear: 0.7, quadratic: 0.22 };
    return Math.round(base * (uc.base + tier * uc.linear + tier * tier * uc.quadratic) / 5) * 5;
  }

  // Faltet die gekauften Upgrades eines Pfades auf das acc-Objekt. Die Felder
  // entsprechen dem Upgrade-Schema aus towers.js (siehe Kopf der Datei).
  function foldPath(base, path, lvl, acc) {
    for (let i = 0; i < lvl; i += 1) {
      const u = base.paths[path].tiers[i];
      if (!u) continue;
      if (u.damageBonus) acc.damage *= (1 + u.damageBonus);
      if (u.flatDamage) acc.damage += u.flatDamage;
      if (u.rangeBonus) acc.range *= (1 + u.rangeBonus);
      if (u.attackSpeedMultiplier && u.attackSpeedMultiplier !== 1) acc.rate /= u.attackSpeedMultiplier;
      if (u.projectileSpeedBonus) acc.projectileSpeed *= (1 + u.projectileSpeedBonus);
      if (u.pierceBonus) acc.pierce += u.pierceBonus;
      if (u.chainBonus) acc.chain += u.chainBonus;
      if (u.splashRadius) acc.splash += u.splashRadius;
      if (u.splashDamage) acc.splashDamage += u.splashDamage;
      if (u.projectileCountBonus) acc.extraShots += u.projectileCountBonus;
      if (u.radialBonus) acc.radial += u.radialBonus;
      if (u.critChanceBonus) acc.critChance += u.critChanceBonus;
      if (u.critMultiplierBonus) acc.critMultiplier += u.critMultiplierBonus;
      if (u.spikeCountBonus) acc.spikeCount += u.spikeCountBonus;
      if (u.spikePierceBonus) acc.spikePierce += u.spikePierceBonus;
      if (u.spikeLifeBonus) acc.spikeLife += u.spikeLifeBonus;
      if (u.spikeSplashBonus) acc.spikeSplash += u.spikeSplashBonus;
      if (u.slowSet) acc.slow = Math.min(acc.slow || 1, u.slowSet);
      if (u.ampBonus) acc.amp += u.ampBonus;
      if (u.dmgAmpBonus) acc.dmgAmp += u.dmgAmpBonus;
      if (u.critAmpBonus) acc.critAmp += u.critAmpBonus;
      if (u.supplyBonus) acc.supply += u.supplyBonus;
      if (u.pullBonus) acc.pull += u.pullBonus;
      if (u.knockbackBonus) acc.knockback += u.knockbackBonus;
      if (u.rootTimeBonus) acc.rootTime += u.rootTimeBonus;
      if (u.damageType && u.damageType !== base.damageType) acc.damageType = u.damageType;
      if (u.ability) acc.ability = u.ability; // spätere Tiers überschreiben (stärkere Version)
      if (u.specialEffect) {
        (Array.isArray(u.specialEffect) ? u.specialEffect : [u.specialEffect])
          .forEach(f => { acc.flags[f] = true; });
      }
    }
  }

  function towerStats(tower) {
    const base = TOWERS[tower.type];
    const acc = {
      damage: base.damage || 0, range: base.range || 0, rate: base.rate || 0,
      projectileSpeed: base.projectileSpeed || 0, pierce: base.pierce || 0,
      chain: base.chain || 0, splash: base.splash || 0, splashDamage: base.splashDamage || 0,
      extraShots: 0, radial: base.radial || 0,
      critChance: base.critChance || 0, critMultiplier: base.critMultiplier || 1.5,
      damageType: base.damageType || "normal",
      spikeCount: base.spikeCount || 0, spikePierce: base.spikePierce || 0,
      spikeLife: base.spikeLife || 0, spikeSplash: 0,
      slow: base.slow || 0, amp: 0, dmgAmp: 0, critAmp: 0, supply: 0,
      // Spezial-Türme: Magnet (pull), Schall (knockback), Giftgärtner (rootTime).
      pull: base.pull || 0, knockback: base.knockback || 0, rootTime: base.rootTime || 0,
      ability: null,
      flags: {}
    };
    if (base.canHitStealth) acc.flags.camo = true;
    PATH_KEYS.forEach(k => foldPath(base, k, tower.paths[k], acc));
    // Flug-Ziele: Basisfähigkeit des Turms, per Upgrade freischaltbar (Flak).
    acc.canFly = base.canHitFlying || !!acc.flags.grantFlying;

    // Verstärker-Bonus von benachbarten Buff-Türmen. Generalisiert: JEDER Turm,
    // dessen Upgrades amp/dmgAmp/critAmp tragen (Verstärker, Alchemie, Frost-
    // „Eisige Allianz" …), stärkt Nachbarn in seinem Wirkfeld.
    if (!base.support) {
      let rateBoost = 0, dmgBoost = 0, critBoost = 0;
      for (const other of state.towers) {
        if (other === tower) continue;
        const o = buffStats(other); // ohne Nachbar-Boost → keine Rekursion
        if (!o.amp && !o.dmgAmp && !o.critAmp) continue;
        if (Math.hypot(other.x - tower.x, other.y - tower.y) <= o.range) {
          rateBoost += o.amp; dmgBoost += o.dmgAmp; critBoost += o.critAmp;
        }
      }
      if (rateBoost) acc.rate *= Math.max(0.4, 1 - rateBoost);
      if (dmgBoost) acc.damage *= (1 + dmgBoost);
      if (critBoost) acc.critChance = Math.min(1, acc.critChance + critBoost);
    }
    return acc;
  }

  // Buff-Werte (amp/dmgAmp/range) eines Turms allein aus seinen Pfaden – ohne
  // Nachbar-Boost, damit kein rekursiver towerStats-Aufruf entsteht.
  function buffStats(tower) {
    const base = TOWERS[tower.type];
    const acc = { range: base.range || 0, amp: 0, dmgAmp: 0, critAmp: 0 };
    PATH_KEYS.forEach(k => {
      for (let i = 0; i < tower.paths[k]; i += 1) {
        const u = base.paths[k].tiers[i];
        if (!u) continue;
        if (u.rangeBonus) acc.range *= (1 + u.rangeBonus);
        if (u.ampBonus) acc.amp += u.ampBonus;
        if (u.dmgAmpBonus) acc.dmgAmp += u.dmgAmpBonus;
        if (u.critAmpBonus) acc.critAmp += u.critAmpBonus;
      }
    });
    return acc;
  }

  // Eigene Auswertung der Relais-Boni (range + Tempo-/Schadens-Verstärkung).
  function relayStats(tower) {
    const base = TOWERS.relay;
    const acc = { range: base.range, amp: 0, dmgAmp: 0, flags: {} };
    PATH_KEYS.forEach(k => {
      for (let i = 0; i < tower.paths[k]; i += 1) {
        const u = base.paths[k].tiers[i];
        if (!u) continue;
        if (u.rangeBonus) acc.range *= (1 + u.rangeBonus);
        if (u.ampBonus) acc.amp += u.ampBonus;
        if (u.dmgAmpBonus) acc.dmgAmp += u.dmgAmpBonus;
        if (u.specialEffect) {
          (Array.isArray(u.specialEffect) ? u.specialEffect : [u.specialEffect])
            .forEach(f => { acc.flags[f] = true; });
        }
      }
    });
    return acc;
  }

  // Darf diese Einheit getarnte Ballons sehen/treffen? Eigene Tarnsicht (flag
  // camo) oder ein benachbarter Verstärker mit Tarnsensor (sharecamo).
  function unitSeesCamo(unit, stats) {
    if (stats && stats.flags && stats.flags.camo) return true;
    if (unit.isHero) return false; // Helden sehen standardmäßig keine Tarnung
    for (const other of state.towers) {
      if (other === unit || other.type !== "relay") continue;
      const o = relayStats(other);
      if (o.flags.sharecamo && Math.hypot(other.x - unit.x, other.y - unit.y) <= o.range) return true;
    }
    return false;
  }

  function sellValue(tower) { return Math.round(tower.invested * CFG.sellRefund); }

  // ── Popover-Positionierung ──────────────────────────────────────────────────
  function hidePopover() { ui.popover.classList.add("hidden"); }
  function positionPopover(unit, popEl = ui.popover) {
    const frame = canvas.getBoundingClientRect();
    const parent = popEl.offsetParent.getBoundingClientRect();
    const scaleX = frame.width / W, scaleY = frame.height / H;
    // Einheits-Position in Eltern-Koordinaten (relativ zum positionierten Container).
    const frameLeft = frame.left - parent.left;
    const frameTop = frame.top - parent.top;
    const screenX = frameLeft + unit.x * scaleX;
    const screenY = frameTop + unit.y * scaleY;

    const margin = 8;
    // Verfügbare Höhe = Rahmenhöhe minus Ränder. Popover deckelt sich darauf und
    // scrollt notfalls intern → das Panel ist IMMER komplett sichtbar.
    const availH = Math.max(160, frame.height - margin * 2);
    popEl.style.setProperty("--pop-maxh", `${availH}px`);

    const popW = popEl.offsetWidth || 226;
    const popH = Math.min(popEl.offsetHeight || 280, availH);

    // Links oder rechts von der Einheit – je nachdem wo mehr Platz ist.
    const spaceRight = frame.width - unit.x * scaleX;
    const placeRight = (unit.x * scaleX) < frame.width / 2 || spaceRight > popW + 40;
    let left = placeRight ? screenX + 32 : screenX - popW - 32;
    left = clamp(left, frameLeft + margin, frameLeft + frame.width - popW - margin);

    // Vertikal an der Mitte ausrichten, dann sicher in den Rahmen klemmen.
    let top = clamp(screenY - popH / 2, frameTop + margin, frameTop + frame.height - popH - margin);
    popEl.style.left = `${left}px`;
    popEl.style.top = `${top}px`;
  }

  function updateSelection() {
    const tower = state.selectedTower;
    if (!tower || !state.towers.includes(tower)) { hidePopover(); state.selectedTower = null; return; }
    const config = TOWERS[tower.type];
    const stats = towerStats(tower);
    const targets = { first: "Erstes", strong: "Stärkstes", near: "Nächstes" };
    ui.popover.classList.remove("hidden");
    ui.selectedIcon.textContent = config.glyph;
    ui.selectedIcon.style.color = config.color;
    ui.selectedIcon.style.background = `${config.color}22`;
    ui.selectedName.textContent = config.name;
    ui.selectedTier.textContent = `Gesamt-Tier ${totalTier(tower)}`;
    ui.selectedDamage.textContent = config.support ? `+${Math.round(relayStats(tower).dmgAmp * 100)}%` : stats.damage.toFixed(1);
    ui.selectedRange.textContent = Math.round(stats.range);
    ui.selectedRate.textContent = config.support
      ? `+${Math.round(relayStats(tower).amp * 100)}% Tempo`
      : config.beam ? "Strahl" : `${(1 / stats.rate).toFixed(1)}/s`;
    ui.target.textContent = config.support ? "Unterstützt nahe Türme" : `Ziel: ${targets[tower.targetMode]}`;
    ui.target.disabled = config.support;

    // Pfad-Zeilen: zeigen die NÄCHSTE Stufe (Name + Kosten + Effekt). Wenn ein
    // Upgrade nicht kaufbar ist, steht der GRUND klar lesbar darunter:
    // zu wenig Geld (mit Fehlbetrag, live) / Pfadregel / maximal ausgebaut.
    ui.pathList.innerHTML = "";
    PATH_KEYS.forEach(path => {
      const pathDef = config.paths[path];
      const lvl = tower.paths[path];
      const canUp = canUpgradePath(tower, path);
      const next = pathDef.tiers[lvl]; // nächste Stufe (undefined wenn max)
      const cost = next ? next.cost : 0;
      const lockedNew = !canUp && lvl === 0;          // dritter Pfad → gesperrt
      const lockedCap = !canUp && lvl > 0 && lvl < 5; // Crosspath-Limit (Stufe 2)
      const row = document.createElement("div");
      row.className = "path-row" + ((lockedNew || lockedCap) ? " locked-path" : "");
      let pips = "";
      for (let i = 0; i < 5; i += 1) pips += `<span class="pip${i < lvl ? " filled" : ""}"></span>`;
      let body;
      if (lvl >= 5) {
        body = `<div class="path-next"><span class="path-next-name">✓ ${pathDef.tiers[4].name}</span></div>
          <div class="path-reason done">Maximal ausgebaut</div>`;
      } else if (lockedNew) {
        body = `<div class="path-next"><span class="path-next-name">🔒 ${next.name}</span><span class="path-cost">💎 ${cost}</span></div>
          <div class="path-reason locked">Gesperrt — es sind bereits 2 andere Pfade gewählt (max. 2 pro Turm)</div>`;
      } else if (lockedCap) {
        body = `<div class="path-next"><span class="path-next-name">🔒 ${next.name}</span><span class="path-cost">💎 ${cost}</span></div>
          <div class="path-reason locked">Gesperrt — nur ein Pfad darf über Stufe 2 ausgebaut werden</div>`;
      } else {
        body = `<div class="path-next"><span class="path-next-name">${next.name}</span><span class="path-cost" data-cost="${path}">💎 ${cost}</span></div>
          <div class="path-sub">${next.shortDescription}</div>
          <button class="path-upgrade" data-path="${path}" ${state.credits < cost ? "disabled" : ""}>Kaufen</button>`;
      }
      if (next) row.title = next.fullDescription || "";
      row.innerHTML = `
        <div class="path-top">
          <span class="path-name">${PATH_ICON[path]} ${pathDef.name}</span>
          <span class="path-pips">${pips}</span>
        </div>` + body;
      ui.pathList.appendChild(row);
    });
    ui.pathList.querySelectorAll(".path-upgrade").forEach(btn =>
      btn.addEventListener("click", () => upgradePath(btn.dataset.path)));

    // Aktive Fähigkeit (falls per Upgrade freigeschaltet): Button mit Status.
    const ab = stats.ability;
    if (ab) {
      ui.ability.classList.remove("hidden");
      const cd = tower.abilityCd || 0;
      const active = tower.overdriveUntil > state.gameTime;
      ui.ability.disabled = cd > 0 || state.phase !== "wave" || state.paused;
      ui.ability.textContent = active ? `★ ${ab.name} · AKTIV`
        : cd > 0 ? `★ ${ab.name} · ${Math.ceil(cd)}s`
        : `★ ${ab.name} · bereit`;
      ui.ability.title = ab.description || "";
    } else {
      ui.ability.classList.add("hidden");
    }

    ui.sell.textContent = `Verkaufen · 💎 ${sellValue(tower)}`;
    positionPopover(tower);
  }

  // Stats des platzierten Helden, abhängig von seiner Stufe.
  function heroStats(hero) {
    const base = HEROES[hero.heroKey];
    const lvl = hero.level - 1;
    const boost = hero.abilityActive > 0 ? (hero.heroKey === "vega" ? 3 : 1) : 1;
    const lvlDmg = HERO_CFG.levelDamage != null ? HERO_CFG.levelDamage : 0.35;
    const lvlRange = HERO_CFG.levelRange != null ? HERO_CFG.levelRange : 0.04;
    const lvlRate = HERO_CFG.levelRateBonus != null ? HERO_CFG.levelRateBonus : 0.04;
    return {
      damage: base.damage * (1 + lvl * lvlDmg),
      range: base.range * (1 + lvl * lvlRange),
      rate: (base.rate || 0.6) / boost * (1 - lvl * lvlRate),
      projectileSpeed: base.projectileSpeed || 9999,
      pierce: (base.pierce || 1) + Math.floor(lvl / 2),
      splash: base.splash ? base.splash * (1 + lvl * 0.06) : 0,
      hitscan: !!base.hitscan, beam: false, chain: 0, extraShots: 0, slow: 0, flags: {}
    };
  }

  function selectTowerAt(x, y) {
    // Zuerst prüfen, ob der platzierte Held getroffen wurde (er ist etwas größer).
    if (state.hero && Math.hypot(state.hero.x - x, state.hero.y - y) <= 26) {
      state.selectedTower = null; hidePopover();
      state.heroSelected = true; updateHeroSelection();
      return;
    }
    let found = null, nearest = TOWER_RADIUS + 4;
    for (const t of state.towers) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < nearest) { nearest = d; found = t; }
    }
    state.selectedTower = found;
    state.heroSelected = false; hideHeroPopover();
    if (found) updateSelection(); else hidePopover();
  }

  // ── Helden-Popover: Stufe, XP-Fortschritt, Fähigkeits-Freischaltung, Werte ──
  function hideHeroPopover() { ui.heroPopover.classList.add("hidden"); state.heroSelected = false; }
  function updateHeroSelection() {
    const hero = state.hero;
    if (!hero || !state.heroSelected) { hideHeroPopover(); return; }
    const base = HEROES[hero.heroKey];
    const stats = heroStats(hero);
    ui.heroPopover.classList.remove("hidden");
    ui.heroSelIcon.textContent = base.glyph;
    ui.heroSelIcon.style.color = base.color;
    ui.heroSelIcon.style.background = `${base.color}22`;
    ui.heroSelName.textContent = base.name;
    ui.heroSelTier.textContent = `Stufe ${hero.level} / ${HERO_MAX_LEVEL}`;
    ui.heroSelDesc.textContent = base.blurb;
    ui.heroSelDamage.textContent = stats.damage.toFixed(1);
    ui.heroSelRange.textContent = Math.round(stats.range);
    ui.heroSelRate.textContent = `${(1 / stats.rate).toFixed(1)}/s`;

    // XP-Fortschritt zur nächsten Stufe.
    if (hero.level >= HERO_MAX_LEVEL) {
      ui.heroSelXpFill.style.width = "100%";
      ui.heroSelXpText.textContent = "Maximale Stufe erreicht";
    } else {
      const cur = HERO_XP[hero.level - 1], next = HERO_XP[hero.level];
      const pct = clamp((hero.xp - cur) / (next - cur) * 100, 0, 100);
      ui.heroSelXpFill.style.width = `${pct}%`;
      ui.heroSelXpText.textContent = `${Math.floor(hero.xp)} / ${next} XP → Stufe ${hero.level + 1}`;
    }

    // Fähigkeits-Zeile: freigeschaltet ab Stufe X, sonst Countdown bis dahin.
    const ab = base.ability;
    if (hero.level >= (ab.level || 1)) {
      const cd = hero.ability;
      const status = cd > 0 ? `Abklingzeit: ${Math.ceil(cd)}s` : (hero.abilityActive > 0 ? "AKTIV" : "bereit");
      ui.heroSelAbility.innerHTML = `<strong>★ ${ab.name}</strong> · ${status}<br><small>${ab.blurb}</small>`;
    } else {
      ui.heroSelAbility.innerHTML = `<strong>🔒 ${ab.name}</strong> · ab Stufe ${ab.level}<br><small>${ab.blurb}</small>`;
    }

    positionPopover(hero, ui.heroPopover);
  }
  function sellHero() {
    if (!state.hero) return;
    state.credits += Math.round(HERO_PLACE_COST * 0.7);
    burst(state.hero.x, state.hero.y, HEROES[state.hero.heroKey].color, 14, 90);
    state.hero = null;
    state.heroPlaced = false;
    hideHeroPopover();
    createItemDock();
    updateHUD(true);
  }

  function upgradePath(path) {
    const tower = state.selectedTower;
    if (!tower || !canUpgradePath(tower, path)) return;
    const cost = pathUpgradeCost(tower, path);
    if (state.credits < cost) return showToast("Nicht genug Diamanten");
    state.credits -= cost;
    tower.invested += cost;
    tower.paths[path] += 1;
    tower.pulse = 1;
    playSound("upgrade");
    burst(tower.x, tower.y, TOWERS[tower.type].color, 18, 110);
    updateSelection();
    updateHUD(true);
  }

  function sellSelected() {
    const tower = state.selectedTower;
    if (!tower) return;
    state.credits += sellValue(tower);
    state.towers = state.towers.filter(t => t !== tower);
    burst(tower.x, tower.y, TOWERS[tower.type].color, 10, 70);
    state.selectedTower = null;
    hidePopover();
    updateHUD(true);
  }
  function cycleTarget() {
    const tower = state.selectedTower;
    if (!tower || TOWERS[tower.type].support) return;
    const modes = ["first", "strong", "near"];
    tower.targetMode = modes[(modes.indexOf(tower.targetMode) + 1) % modes.length];
    updateSelection();
  }

  // ── Wellen ──────────────────────────────────────────────────────────────────
  // Feste Reihenfolge der Gegnertypen, vom einfachsten (rot) zum zähsten.
  // Getarnte Ballons kommen erst spät (ab Welle 13). Zeppeline & Bosse als
  // schwere Brocken. Mengen & Tempo skalieren deutlich aggressiver als zuvor.
  function buildWave(wave) {
    const queue = [];
    let at = 0;
    const add = (type, count, interval) => {
      for (let i = 0; i < Math.max(0, count); i += 1) { queue.push({ type, at }); at += interval; }
      at += 0.4;
    };
    const sc = CFG.scaling || {};
    const tighten = sc.intervalTighten != null ? sc.intervalTighten : 0.012;
    const gapMin = sc.intervalMin != null ? sc.intervalMin : 0.16;
    const fast = (base) => Math.max(gapMin, base - wave * tighten);

    // Reguläre Gegner aus config.waves (zentrale Quelle, kein Fallback mehr).
    const waveDefs = CFG.waves || [];
    waveDefs.forEach(d => {
      if (wave < d.spawn) return;
      const ref = d.since != null ? d.since : 0;
      const count = d.base + Math.floor((wave - ref) * d.per);
      add(d.type, count, d.fixedGap ? d.gap : fast(d.gap));
    });

    // Schwere Brocken.
    const zep = CFG.zeppelin || { spawn: 12, every: 4, base: 1, per: (1 / 6), since: 8, gap: 2.0 };
    if (wave >= zep.spawn && wave % zep.every === 0) {
      add("zeppelin", Math.max(zep.base, Math.floor((wave - zep.since) * zep.per)), zep.gap);
    }
    const bossCfg = CFG.boss || { every: 10, per: (1 / 20), gap: 2.4 };
    if (wave % bossCfg.every === 0) {
      add("boss", Math.max(1, Math.floor(wave * bossCfg.per)), bossCfg.gap);
    }

    // Endlos / hohe Wellen: zusätzlicher Nachschub.
    const endlessFrom = (sc.maxWaves != null ? sc.maxWaves : 30);
    if (wave > endlessFrom) {
      add("black",  Math.floor((wave - endlessFrom + 4) * 0.4), Math.max(gapMin, 0.34));
      add("camo",   Math.floor((wave - endlessFrom + 2) * 0.3), 0.4);
      if (wave % 5 === 0) add("zeppelin", 1 + Math.floor((wave - endlessFrom) / 12), 1.6);
    }
    return queue;
  }
  function startWave() {
    if (!state.started || state.phase !== "between" || state.paused) return;
    // Die erste Welle erst, wenn der Spieler mindestens einen Turm oder den
    // Helden platziert hat – sonst läuft man unvorbereitet in die Gegner.
    if (state.wave === 0 && !state.towers.length && !state.hero) {
      return showToast("Platziere zuerst einen Turm");
    }
    state.wave += 1;
    state.phase = "wave";
    state.queue = buildWave(state.wave);
    state.spawnClock = 0;
    showBanner(state.wave % 10 === 0 ? `BOSSWELLE ${state.wave}` : `WELLE ${state.wave}`);
    playSound("wave");
    updateHUD(true);
  }

  function createEnemy(type, opts = {}) {
    // opts: { progress, camo, fromSplit } — Kinder erben Fortschritt & Tarnung.
    const base = ENEMIES[type];
    const difficulty = DIFFICULTIES[state.difficulty];
    const sc = CFG.scaling || {};
    const hpExp = sc.hpExponent != null ? sc.hpExponent : 1.18;
    const hpFac = sc.hpFactor != null ? sc.hpFactor : 0.055;
    const bossPer = sc.bossExtraPerWave != null ? sc.bossExtraPerWave : 0.035;
    const spdPer = sc.speedPerWave != null ? sc.speedPerWave : 0.005;
    const spdCap = sc.speedCap != null ? sc.speedCap : 0.4;
    const waveScale = 1 + Math.pow(Math.max(0, state.wave - 1), hpExp) * hpFac;
    const bossScale = type === "boss" ? 1 + Math.max(0, state.wave - 10) * bossPer : 1;
    const hp = base.hp * waveScale * difficulty.hp * bossScale;
    const shield = (base.shield || 0) * waveScale * difficulty.hp;
    const progress = opts.progress || 0;
    const point = pathPoint(progress);
    state.enemies.push({
      id: ++enemyId, type, x: point.x, y: point.y, progress,
      hp, maxHp: hp, shield, maxShield: shield,
      speed: base.speed * difficulty.speed * (1 + Math.min(spdCap, state.wave * spdPer)),
      reward: Math.round(base.reward * difficulty.reward),
      radius: base.radius, leak: base.leak || 1,
      camo: opts.camo != null ? opts.camo : !!base.camo, mob: !!base.mob,
      // Fliegende Gegner: nur Türme mit canHitFlying treffen sie; Boden-
      // effekte (Nägel, Pfützen, Magnet-Sog) wirken nicht.
      flying: !!base.flying,
      slowFactor: 1, slowUntil: 0, dead: false, wobble: Math.random() * TAU, hitFlash: 0,
      // Status-Effekte: stun/freeze, mark (+30 % Schaden), rootVuln (+25 %),
      // gold (mehr Diamanten beim Platzen), shrink (geschwächt), critFlash (Optik).
      stunUntil: 0, frozenUntil: 0, rootVulnUntil: 0, markUntil: 0,
      goldTagged: false, goldPlus: false, shrunk: false, critFlash: 0
    });
    return state.enemies[state.enemies.length - 1];
  }

  function chooseTarget(tower, range, seesCamo = true, canFly = true) {
    const available = state.enemies.filter(e =>
      !e.dead && (!e.camo || seesCamo) && (!e.flying || canFly) &&
      Math.hypot(e.x - tower.x, e.y - tower.y) <= range);
    if (!available.length) return null;
    if (tower.targetMode === "strong") available.sort((a, b) => (b.hp + b.shield) - (a.hp + a.shield));
    else if (tower.targetMode === "near") available.sort((a, b) => Math.hypot(a.x - tower.x, a.y - tower.y) - Math.hypot(b.x - tower.x, b.y - tower.y));
    else available.sort((a, b) => b.progress - a.progress);
    return available[0];
  }

  // unit = Turm ODER Held. meta liefert {color, beam, hitscan, projectileSpeed}.
  function fireUnit(unit, target, stats, meta, source) {
    unit.angle = Math.atan2(target.y - unit.y, target.x - unit.x);
    unit.pulse = 0.35;
    let dmg = stats.damage;
    const slow = stats.slow || 0;
    const flags = stats.flags || {};
    const seesCamo = unitSeesCamo(unit, stats);
    const canFly = stats.canFly !== false;
    // Schadens-Zusatzeffekte aus den Flags – an damageEnemy & Projektil weiterreichen.
    const dmgOpts = {
      damageType: stats.damageType || "normal",
      critChance: stats.critChance || 0, critMultiplier: stats.critMultiplier || 1.5,
      canFly,
      armor: !!flags.armor, shatter: !!flags.shatter,
      mark: !!flags.mark, longMark: !!flags.longMark,
      stun: !!flags.stun, gold: !!flags.gold, goldPlus: !!flags.goldPlus,
      shrink: !!flags.shrink,
      // Frostturm: Einfrieren (Eingefrorene nehmen +25 % Schaden).
      freeze: !!flags.freeze, freezeTime: flags.longFreeze ? 1.1 : 0.7,
      slowTime: flags.longSlow ? 3.1 : 2.1,
      // Giftgärtner: Wurzel hält fest; Stufen verlängern die Dauer (rootTime).
      root: !!flags.root, rootTime: stats.rootTime || 1.4,
      rootedBonus: !!flags.rootedBonus, rootMobs: !!flags.rootMobs,
      // Schallturm: Rückstoß-Distanz entlang der Bahn (Bogenlänge).
      knockback: flags.knockback ? (stats.knockback || 26) : 0,
      mobKnock: !!flags.mobKnock,
      // v4-Mechaniken: Exekution, Mob-Betäubung/-Frost, Frost-Krit, Kopfgeld.
      execute: !!flags.execute,
      stunMobs: !!flags.stunMobs, freezeMobs: !!flags.freezeMobs,
      critVsFrozen: !!flags.critVsFrozen,
      bounty: flags.bounty ? 3 : 0
    };
    // Overdrive-Fähigkeit (Prismaturm „Fokussturm"): Zeitfenster mit Bonus-Schaden.
    if (unit.overdriveUntil > state.gameTime) dmg *= (unit.overdriveMult || 1);
    // „Adlerschuss" (Pfeilwerfer): jeder 5. Schuss kritisch + schildbrechend.
    if (flags.fifthShotCrit) {
      unit.shotCount = (unit.shotCount || 0) + 1;
      if (unit.shotCount % 5 === 0) { dmgOpts.forceCrit = true; dmgOpts.armor = true; }
    }
    // Prismaturm-Aufladung: Strahl heizt sich am SELBEN Ziel auf (+4 %/Tick,
    // rampBoost: +8 %/Tick; Deckel +100 %, rampMax: +200 %). Zielwechsel = Reset.
    if (meta.beam) {
      if (unit.rampTargetId === target.id) {
        const rate = flags.rampBoost ? 0.08 : 0.04;
        const cap = flags.rampMax ? 2.0 : 1.0;
        unit.ramp = Math.min(cap, (unit.ramp || 0) + rate);
      } else {
        unit.ramp = 0;
      }
      unit.rampTargetId = target.id;
      dmg *= 1 + (unit.ramp || 0);
    }
    // Mündungspunkt: Geschosse/Strahlen treten an der Waffe aus (in Feuerrichtung),
    // nicht aus der Turmmitte. meta.muzzle = Abstand vom Zentrum.
    const muz = meta.muzzle || 0;
    const mx = unit.x + Math.cos(unit.angle) * muz;
    const my = unit.y + Math.sin(unit.angle) * muz;

    // Schallturm (ring): feuert KEINE Geschosse, sondern einen Schallring, der
    // sich vom Turm ausbreitet und alle Gegner auf seinem Weg trifft + zurück-
    // stößt. Trifft sofort alles in Reichweite (der Ring ist nur die Optik).
    if (meta.ring) {
      let hits = 0;
      for (const e of state.enemies) {
        if (e.dead || (e.camo && !seesCamo) || (e.flying && !canFly)) continue;
        if (Math.hypot(e.x - unit.x, e.y - unit.y) <= stats.range) {
          damageEnemy(e, dmg, slow, source, dmgOpts);
          if (flags.burn) ignite(e, dmg, !!flags.strongDoT);
          hits += 1;
        }
      }
      state.effects.push({ type: "shockring", x: unit.x, y: unit.y, radius: stats.range, color: meta.color, life: 0.45, maxLife: 0.45 });
      if (hits) playSound("shot");
      return;
    }

    // Prismaturm (beam): IMMER ein echter Dauerstrahl – auch mit Reflektor (chain)
    // oder Zwillingsstrahl (extraShots). Trifft mehrere Ziele über je einen Strahl,
    // statt einzelne Geschosse zu feuern.
    if (meta.beam) {
      const targets = [target];
      const extra = (stats.extraShots || 0) + Math.max(0, stats.chain || 0);
      for (let i = 0; i < extra; i += 1) {
        const t = chooseExtra(unit, stats.range, targets, seesCamo, canFly);
        if (t) targets.push(t);
      }
      let prevX = mx, prevY = my;
      targets.forEach((t, i) => {
        damageEnemy(t, dmg, slow, source, dmgOpts);
        if (flags.burn) ignite(t, dmg, !!flags.strongDoT);
        if (stats.splash) splashAround(t, stats.splash, dmg * 0.6 + (stats.splashDamage || 0), slow, source, meta.color, dmgOpts);
        // Reflektor: der Strahl springt vom vorherigen Ziel weiter (Kette aus
        // Strahl-Segmenten); sonst geht jeder Strahl von der Mündung aus.
        const fromX = (stats.chain && i > 0) ? prevX : mx;
        const fromY = (stats.chain && i > 0) ? prevY : my;
        state.effects.push({ type: "ray", x1: fromX, y1: fromY, x2: t.x, y2: t.y, color: meta.color, life: 0.16, maxLife: 0.16 });
        prevX = t.x; prevY = t.y;
      });
      return;
    }
    if (stats.chain && stats.chain > 0 && !meta.projectile) {
      const hit = [target];
      let current = target;
      for (let i = 1; i < stats.chain; i += 1) {
        const next = state.enemies
          .filter(e => !e.dead && (!e.camo || seesCamo) && (!e.flying || canFly) && !hit.includes(e) && distance(e, current) < 88)
          .sort((a, b) => distance(a, current) - distance(b, current))[0];
        if (!next) break;
        hit.push(next); current = next;
      }
      const points = [{ x: mx, y: my }, ...hit.map(e => ({ x: e.x, y: e.y }))];
      // „Kettenblitz"-Upgrade (chainPower): weniger Schadensabfall pro Sprung.
      const falloff = flags.chainPower ? 0.92 : 0.86;
      hit.forEach((e, i) => damageEnemy(e, dmg * Math.pow(falloff, i), slow, source, dmgOpts));
      if (flags.burn) hit.forEach(e => ignite(e, dmg, !!flags.strongDoT));
      if (stats.splash) hit.forEach(e => splashAround(e, stats.splash, dmg * 0.5 + (stats.splashDamage || 0), slow, source, meta.color, dmgOpts));
      state.effects.push({ type: "arc", points, color: meta.color, life: 0.16, maxLife: 0.16 });
      playSound("shot");
      return;
    }
    if (meta.hitscan) {
      const targets = [target];
      for (let i = 1; i < 1 + (stats.extraShots || 0); i += 1) {
        const t = chooseExtra(unit, stats.range, targets, seesCamo, canFly);
        if (t) targets.push(t);
      }
      targets.forEach(t => {
        damageEnemy(t, dmg, slow, source, dmgOpts);
        if (flags.burn) ignite(t, dmg, !!flags.strongDoT);
        if (stats.splash) splashAround(t, stats.splash, dmg + (stats.splashDamage || 0), slow, source, meta.color, dmgOpts);
        state.effects.push({ type: "beam", x1: mx, y1: my, x2: t.x, y2: t.y, color: meta.color, life: 0.06, maxLife: 0.06 });
      });
      playSound("shot");
      return;
    }

    // Speerturm (radial): feuert gleichmäßig in alle Richtungen. Geschosse treten
    // ringsum am Turmrand aus (radialer Mündungs-Offset r ≈ Turmradius). Die
    // Speere lösen sich als sichtbar expandierender Ring – paarweise gegenüber
    // leicht gestaffelt, damit der Vollkreis nicht in einem Frame „aufploppt".
    if (stats.radial && stats.radial > 0) {
      const count = stats.radial;
      const offset = unit.angle, r = 16;
      const spawnSpear = (ang) => state.projectiles.push({
        x: unit.x + Math.cos(ang) * r, y: unit.y + Math.sin(ang) * r,
        target: null, tx: unit.x + Math.cos(ang) * 1000, ty: unit.y + Math.sin(ang) * 1000,
        vx: Math.cos(ang), vy: Math.sin(ang),
        speed: meta.projectileSpeed, damage: dmg, color: meta.color, shape: meta.shape,
        radius: stats.splash ? 6 : 4, splash: stats.splash || 0,
        splashDmg: stats.splashDamage || 0, slow,
        pierce: Math.max(0, (stats.pierce || 1) - 1), hits: [], source,
        burn: !!flags.burn, strongDoT: !!flags.strongDoT,
        cluster: !!flags.cluster, seek: !!flags.seek,
        puddle: !!flags.puddle, opts: dmgOpts, seesCamo, dead: false
      });
      // Ring in 2 Hälften: erst die geraden Speere, einen Hauch später die ungeraden.
      for (let i = 0; i < count; i += 1) {
        const ang = offset + (TAU * i) / count;
        if (i % 2 === 0) spawnSpear(ang);
        else state.pendingShots.push({ at: state.gameTime + 0.05, fn: () => spawnSpear(ang), unit, sound: false });
      }
      playSound("shot");
      return;
    }

    // Projektil-Türme: extraShots = Fächer auf das Ziel. Start an der Mündung.
    // Mehrere Geschosse gehen NICHT alle im selben Frame raus, sondern leicht
    // zeitlich gestaffelt (STAGGER) und mit breiterem Fächer (SPREAD), damit man
    // jedes einzelne Geschoss/jede Klinge wirklich sieht.
    const shots = 1 + (stats.extraShots || 0);
    const SPREAD = 0.26;      // Winkelabstand pro Geschoss (vorher 0.14 → breiter)
    const STAGGER = 0.07;     // Sekunden Versatz zwischen den Geschossen
    for (let i = 0; i < shots; i += 1) {
      const spread = shots > 1 ? (i - (shots - 1) / 2) * SPREAD : 0;
      const make = () => spawnProjectile(unit, target, stats, meta, flags, dmg, slow, source, dmgOpts, seesCamo, spread, i === 0);
      if (i === 0) make();
      else state.pendingShots.push({ at: state.gameTime + i * STAGGER, fn: make, unit, sound: false });
    }
    playSound("shot");
  }

  // Erzeugt ein einzelnes Projektil an der aktuellen Mündung des Turms. Wird
  // direkt oder zeitversetzt (gestaffelter Mehrfachschuss) aufgerufen.
  function spawnProjectile(unit, target, stats, meta, flags, dmg, slow, source, dmgOpts, seesCamo, spread, primary) {
    const muz = meta.muzzle || 0;
    const mx = unit.x + Math.cos(unit.angle) * muz;
    const my = unit.y + Math.sin(unit.angle) * muz;
    // Bei zeitversetzten Schüssen das Ziel ggf. nachführen, solange es lebt.
    const aimX = (target && !target.dead) ? target.x : (target ? target.x : mx + Math.cos(unit.angle) * 100);
    const aimY = (target && !target.dead) ? target.y : (target ? target.y : my + Math.sin(unit.angle) * 100);
    const baseAng = (target && !target.dead) ? Math.atan2(aimY - my, aimX - mx) : unit.angle;
    const ang = baseAng + spread;
    state.projectiles.push({
      x: mx, y: my,
      target: primary ? target : null, tx: aimX, ty: aimY,
      vx: Math.cos(ang), vy: Math.sin(ang),
      speed: meta.projectileSpeed, damage: dmg, color: meta.color, shape: meta.shape,
      radius: stats.splash ? 6 : 4, splash: stats.splash || 0,
      splashDmg: stats.splashDamage || 0, slow,
      pierce: Math.max(0, (stats.pierce || 1) - 1), hits: [], source,
      burn: !!flags.burn, strongDoT: !!flags.strongDoT,
      cluster: !!flags.cluster, seek: !!flags.seek,
      puddle: !!flags.puddle, opts: dmgOpts,
      // Klingenturm-Flugbahnen: Bumerang kehrt um, Sägeblatt bleibt liegen.
      boomerang: !!flags.return, linger: !!flags.linger,
      ox: mx, oy: my, returning: false, traveled: 0,
      seesCamo, dead: false
    });
  }
  // Projektil-Form je Turm (für die Optik beim Zeichnen).
  const PROJ_SHAPE = {
    dart: "dart", bomb: "bomb", boomerang: "blade",
    spike: "spear", alchemy: "flask", thorn: "spear"
  };
  function fireTower(tower, target, stats) {
    const config = TOWERS[tower.type];
    fireUnit(tower, target, stats, {
      color: config.color, beam: !!config.beam, hitscan: !!config.hitscan,
      ring: !!config.ring,
      projectileSpeed: config.projectileSpeed || 400,
      muzzle: MUZZLE[tower.type] || 0, shape: PROJ_SHAPE[tower.type] || "dot"
    }, tower);
  }
  function chooseExtra(unit, range, exclude, seesCamo = true, canFly = true) {
    return state.enemies
      .filter(e => !e.dead && (!e.camo || seesCamo) && (!e.flying || canFly) && !exclude.includes(e) && Math.hypot(e.x - unit.x, e.y - unit.y) <= range)
      .sort((a, b) => b.progress - a.progress)[0] || null;
  }
  function splashAround(center, radius, dmg, slow, source, color, opts = {}) {
    state.enemies.forEach(e => {
      if (e.dead || e === center) return;
      if (e.flying && opts.canFly === false) return; // Flächenschaden erreicht Flieger nicht
      if (Math.hypot(e.x - center.x, e.y - center.y) <= radius) damageEnemy(e, dmg, slow, source, opts);
    });
    state.effects.push({ type: "blast", x: center.x, y: center.y, radius, color, life: 0.24, maxLife: 0.24 });
  }
  // Cluster-Bombe: zerteilt sich beim Aufprall in 3 kleine Splitterbomben, die
  // sternförmig wegfliegen und ihrerseits explodieren.
  function spawnCluster(p) {
    for (let i = 0; i < 3; i += 1) {
      const ang = (TAU * i) / 3 + Math.random() * 0.4;
      state.projectiles.push({
        x: p.x, y: p.y,
        target: null, tx: p.x + Math.cos(ang) * 60, ty: p.y + Math.sin(ang) * 60,
        vx: Math.cos(ang), vy: Math.sin(ang),
        speed: 240, damage: p.damage * 0.5, color: p.color,
        radius: 5, splash: Math.max(18, p.splash * 0.6), splashDmg: 0, slow: p.slow,
        pierce: 0, hits: [], source: p.source, burn: p.burn, cluster: false,
        opts: p.opts || {}, seesCamo: p.seesCamo, dead: false
      });
    }
  }
  // Schaden über Zeit (Brand/Gift). strongDoT (Auflösung/Verwesung) verdoppelt
  // die Tick-Stärke. Der DoT übernimmt den Schadenstyp der Quelle nicht —
  // Resistenzen wirken bereits auf den Auslöse-Treffer.
  function ignite(enemy, dmg, strong = false) {
    enemy.burnUntil = state.gameTime + 2.4;
    enemy.burnDps = Math.max(enemy.burnDps || 0, dmg * (strong ? 1.0 : 0.5));
  }
  // Bodenfeld (Säurepfütze / Napalm): bleibt einige Sekunden liegen und schädigt
  // wiederholt alle Gegner, die hindurchlaufen. Lebt im selben Array wie Stacheln,
  // wird aber über field:true anders abgerechnet (Tick-Schaden statt Einmal-Treffer).
  function spawnPuddle(p) {
    // Der Bodenfeld-Sprite richtet sich nach dem QUELL-Turm, nicht nach „burn":
    // Alchemieturm → Säurepfütze, Bombenturm → Brennkrater. (Vorher wählte „burn"
    // fälschlich den Krater auch für die Alchemie-Säure, sobald „Ätzbrühe" aktiv war.)
    const srcType = p.source && p.source.type;
    const sprite = (srcType === "alchemy" || srcType === "thorn") ? "acid"
      : srcType === "bomb" ? "crater" : (p.burn ? "crater" : "acid");
    state.spikes.push({
      field: true, x: p.x, y: p.y, radius: Math.max(26, p.splash + 12),
      dps: Math.max(2, p.damage * 0.9), slow: p.slow || 0, burn: !!p.burn,
      seesCamo: p.seesCamo, color: p.color, opts: p.opts || {},
      sprite,
      life: 4, maxLife: 4, tick: {}, dead: false
    });
    if (state.spikes.length > 200) state.spikes.splice(0, state.spikes.length - 200);
  }
  // Sägeblatt (Klingenturm „Sägeblatt"): die Klinge bleibt beim Treffer kurz
  // liegen und sägt weiter – umgesetzt als kurzlebiger liegender Stachel.
  function spawnSawBlade(p) {
    state.spikes.push({
      x: p.x, y: p.y, damage: p.damage * 0.6, pierce: 3, splash: 0,
      slow: p.slow || 0, burn: !!p.burn, seesCamo: p.seesCamo,
      life: 1.4, maxLife: 1.4, color: p.color,
      spin: Math.random() * TAU, hit: 0, hits: [], dead: false, saw: true
    });
    if (state.spikes.length > 200) state.spikes.splice(0, state.spikes.length - 200);
  }

  // Stachelwerfer: legt Nägel GENAU AUF DIE MITTE der Bahn (im Wirkradius). Sie
  // bleiben liegen, bis ein Gegner darüberläuft (verbraucht pro Treffer einen
  // Durchschlag) oder ihre Lebensdauer abläuft. Mehrere Nägel landen am selben
  // Bahn-Punkt → es entsteht ein „Haufen".
  function dropSpikes(tower, stats) {
    const count = Math.max(1, stats.spikeCount || 1);
    const color = TOWERS[tower.type].color;
    const flags = stats.flags || {};
    // Wähle einen Punkt auf der Bahn innerhalb der Reichweite. Probiere ein paar
    // Richtungen vom Turm aus, projiziere jeweils auf die Bahn und nimm den
    // nächstgelegenen Bahn-Punkt, der im Wirkradius liegt.
    let spot = null;
    for (let tries = 0; tries < 6; tries += 1) {
      const a = Math.random() * TAU;
      const rr = stats.range * (0.45 + Math.random() * 0.5);
      const probe = closestPathPoint(tower.x + Math.cos(a) * rr, tower.y + Math.sin(a) * rr);
      if (Math.hypot(probe.x - tower.x, probe.y - tower.y) <= stats.range) {
        if (!spot || probe.dist < spot.d) spot = { x: probe.x, y: probe.y, d: probe.dist };
      }
    }
    // Falls kein Bahn-Punkt in Reichweite (Turm steht weit weg): auf den Turm
    // projizierten Bahn-Punkt nehmen, sonst direkt auf den Turm.
    if (!spot) {
      const c = closestPathPoint(tower.x, tower.y);
      spot = Math.hypot(c.x - tower.x, c.y - tower.y) <= stats.range
        ? { x: c.x, y: c.y } : { x: tower.x, y: tower.y };
    }
    for (let i = 0; i < count; i += 1) {
      // Nur winziger Versatz, damit die Nägel als Haufen zusammenliegen.
      const jx = (Math.random() - 0.5) * 6;
      const jy = (Math.random() - 0.5) * 6;
      state.spikes.push({
        x: spot.x + jx, y: spot.y + jy, damage: stats.damage,
        pierce: Math.max(1, stats.spikePierce || 1),
        splash: stats.spikeSplash || 0, slow: stats.slow || 0,
        burn: !!flags.burn, strongDoT: !!flags.strongDoT,
        seesCamo: unitSeesCamo(tower, stats),
        // Schadenstyp & Sabotage-Effekte der Nägel (Giftdornen → poison,
        // Signalminen → mark, Sprengfallen → stun) an die Treffer weiterreichen.
        opts: { damageType: stats.damageType || "normal",
          mark: !!flags.mark, longMark: !!flags.longMark, stun: !!flags.stun },
        life: stats.spikeLife || 12, maxLife: stats.spikeLife || 12,
        color, spin: Math.random() * TAU, hit: 0, hits: [], dead: false
      });
    }
    // Stacheln deckeln, damit das Feld nicht unbegrenzt anwächst.
    if (state.spikes.length > 200) state.spikes.splice(0, state.spikes.length - 200);
  }

  // Zentrale Schadens-Pipeline. opts (aus den Turm-Stats/Flags):
  //   damageType → Schadenstyp; Gegner-Resistenzen/-Schwächen aus config.js
  //                multiplizieren den Schaden (trueDamage ignoriert alles).
  //   critChance/critMultiplier/forceCrit → kritische Treffer.
  //   armor   → Schaden ignoriert den Schild (auch antiArmor & trueDamage).
  //   shatter → Schild bricht schneller (doppelter Schildschaden).
  //   mark    → Gegner markiert: nimmt +30 % Schaden von ALLEN Quellen.
  //   stun    → Gegner steht kurz still. freeze → einfrieren; Eingefrorene
  //             nehmen +25 % Schaden (Frost-Synergie).
  //   root    → festwurzeln (Giftgärtner); rootedBonus → Verwurzelte +25 %.
  //   knockback → schiebt zurück (mobKnock: volle Wirkung auch auf Mobs).
  //   gold/goldPlus → mehr Diamanten beim Tod. shrink → dauerhaft schwächen.
  function damageEnemy(enemy, amount, slow = 0, source = null, opts = {}) {
    if (!enemy || enemy.dead) return;
    const cfg = ENEMIES[enemy.type] || {};
    const dtype = opts.damageType || "normal";
    let dmg = amount;
    // 1) Schadenstyp gegen Resistenz-/Schwächen-Tabelle des Gegners.
    if (dtype !== "trueDamage" && cfg.resist && cfg.resist[dtype] != null) {
      dmg *= cfg.resist[dtype];
    }
    // 2) Kritische Treffer (Pfeilwerfer, Späher …). „Eislanzen": eingefrorene
    //    Gegner werden von diesem Turm garantiert kritisch getroffen.
    const frozen = enemy.frozenUntil > state.gameTime;
    if (opts.forceCrit || (opts.critVsFrozen && frozen) ||
        (opts.critChance && Math.random() < opts.critChance)) {
      dmg *= opts.critMultiplier || 1.5;
      enemy.critFlash = 0.25;
    }
    // 3) Verwundbarkeits-Boni: markiert / eingefroren / verwurzelt.
    if (enemy.markUntil > state.gameTime) dmg *= 1.3;
    if (enemy.frozenUntil > state.gameTime) dmg *= 1.25;
    if (enemy.rootVulnUntil > state.gameTime) dmg *= 1.25;

    let remaining = dmg;
    if (enemy.shield > 0) {
      if (opts.armor || dtype === "trueDamage" || dtype === "antiArmor") {
        // Panzerbrecher / Plasmastrahl / Purschaden: Schild wird ignoriert.
        enemy.hp -= remaining; remaining = 0;
      } else {
        // Laser brennt zur Hälfte durch den Schild hindurch.
        if (dtype === "laser") { enemy.hp -= remaining * 0.5; remaining *= 0.5; }
        const factor = opts.shatter ? 2 : 1; // Schildbrecher: doppelter Schildschaden
        const absorbed = Math.min(enemy.shield, remaining * factor);
        enemy.shield -= absorbed;
        remaining -= absorbed / factor;
      }
    }
    if (remaining > 0) enemy.hp -= remaining;
    // „Todesstoß"/„Henkersschuss": angeschlagene Gegner (<15 % HP) sofort erledigen.
    if (opts.execute && !enemy.mob && enemy.hp > 0 && enemy.hp <= enemy.maxHp * 0.15) {
      enemy.hp = 0;
      enemy.critFlash = 0.3;
    }
    if (slow) {
      enemy.slowFactor = Math.min(enemy.slowFactor, slow);
      enemy.slowUntil = Math.max(enemy.slowUntil, state.gameTime + (opts.slowTime || 2.1));
    }
    if (opts.mark) enemy.markUntil = Math.max(enemy.markUntil, state.gameTime + (opts.longMark ? 4 : 2));
    // Betäubung: normal nur gegen kleine Gegner; „stunMobs" (Weltenbrecher,
    // Schallkanone …) wirkt halbiert auch auf Zeppeline/Bosse.
    if (opts.stun) {
      if (!enemy.mob) enemy.stunUntil = Math.max(enemy.stunUntil, state.gameTime + 0.7);
      else if (opts.stunMobs) enemy.stunUntil = Math.max(enemy.stunUntil, state.gameTime + 0.35);
    }
    // Einfrieren (Frostturm): wie Stun, zusätzlich verwundbar solange gefroren.
    // „freezeMobs" (Permafrost) friert auch Zeppeline/Bosse — halbe Dauer.
    if (opts.freeze) {
      const ft = opts.freezeTime || 0.7;
      const dur = enemy.mob ? (opts.freezeMobs ? ft * 0.5 : 0) : ft;
      if (dur > 0) {
        enemy.stunUntil = Math.max(enemy.stunUntil, state.gameTime + dur);
        enemy.frozenUntil = Math.max(enemy.frozenUntil, state.gameTime + dur);
      }
    }
    // Wurzel (Giftgärtner): hält fest; ab „Würgegriff" zusätzlich verwundbar.
    if (opts.root) {
      const rt = opts.rootTime || 1.4;
      if (!enemy.mob) {
        enemy.stunUntil = Math.max(enemy.stunUntil, state.gameTime + rt);
        if (opts.rootedBonus) enemy.rootVulnUntil = Math.max(enemy.rootVulnUntil, state.gameTime + rt);
      } else if (opts.rootMobs) {
        // Tiefwurzel: hält sogar Zeppeline/Bosse — halbe Dauer.
        enemy.stunUntil = Math.max(enemy.stunUntil, state.gameTime + rt * 0.5);
      }
    }
    // Rückstoß (Schallturm): schiebt zurück; „Urgewalt" wirkt voll auf Mobs.
    if (opts.knockback) {
      const mobFactor = enemy.mob ? (opts.mobKnock ? 1 : 0.35) : 1;
      if (!enemy.flying || opts.canFly) enemy.progress = Math.max(0, enemy.progress - opts.knockback * mobFactor);
    }
    if (opts.gold) { enemy.goldTagged = true; if (opts.goldPlus) enemy.goldPlus = true; }
    // Kopfgeld (Kopfgeldjäger/Seltene Blüten): flacher 💎-Bonus beim Tod.
    if (opts.bounty) enemy.bounty = Math.max(enemy.bounty || 0, opts.bounty);
    if (opts.shrink && !enemy.shrunk && !enemy.mob) {
      enemy.shrunk = true;
      enemy.hp *= 0.5; enemy.maxHp *= 0.5;
      enemy.speed *= 0.75; enemy.radius = Math.max(8, enemy.radius - 3);
    }
    enemy.hitFlash = 0.12;
    if (enemy.hp <= 0) destroyEnemy(enemy, source);
  }
  function destroyEnemy(enemy, source = null) {
    if (enemy.dead) return;
    enemy.dead = true;
    // Goldtrank: +60 % Diamanten — „Stein der Weisen" verdoppelt den Bonus.
    state.credits += enemy.goldTagged
      ? Math.round(enemy.reward * (enemy.goldPlus ? 2.2 : 1.6))
      : enemy.reward;
    // Kopfgeld (flach) obendrauf, falls ein Kopfgeld-Turm getroffen hat.
    if (enemy.bounty) state.credits += enemy.bounty;
    state.popped += 1;
    grantHeroXp(enemy.reward + (enemy.mob ? 60 : 0));
    burst(enemy.x, enemy.y, ENEMIES[enemy.type].color, enemy.mob ? 30 : 8, enemy.mob ? 160 : 80);
    playSound("pop");
    spawnChildren(enemy);
  }

  // Ballon platzt → schwächere Nachfolger erscheinen am selben Pfad-Fortschritt.
  // Normale Ballons: 1× nächst-schwächere Farbe. Mobs (Zeppelin/Boss): mehrere.
  function spawnChildren(enemy) {
    const base = ENEMIES[enemy.type];
    if (base.mobChildren) {
      const { type, count } = base.mobChildren;
      for (let i = 0; i < count; i += 1) {
        // leicht versetzter Fortschritt, damit sie sich auffächern
        const back = i * 14;
        createEnemy(type, { progress: Math.max(0, enemy.progress - back) });
      }
    } else if (base.child) {
      createEnemy(base.child, { progress: enemy.progress, camo: enemy.camo });
    }
  }

  function grantHeroXp(amount) {
    const hero = state.hero;
    if (!hero || hero.level >= HERO_MAX_LEVEL) return;
    hero.xp += amount;
    while (hero.level < HERO_MAX_LEVEL && hero.xp >= HERO_XP[hero.level]) {
      hero.level += 1;
      hero.pulse = 1.2;
      burst(hero.x, hero.y, HEROES[hero.heroKey].color, 20, 120);
      showBanner(`${HEROES[hero.heroKey].name.toUpperCase()} · STUFE ${hero.level}`);
      playSound("upgrade");
    }
  }
  function useHeroAbility() {
    const hero = state.hero;
    if (!hero || state.phase !== "wave" || state.paused || hero.ability > 0) return;
    const def = HEROES[hero.heroKey].ability;
    // Fähigkeit erst ab ihrer Freischalt-Stufe nutzbar.
    if (hero.level < (def.level || 1)) return showToast(`Fähigkeit ab Stufe ${def.level || 1}`);
    if (hero.heroKey === "vega") {
      hero.abilityActive = def.duration;
    } else {
      // Kade: sofortiger Meteorregen auf alle Gegner
      state.enemies.slice().forEach(e => {
        damageEnemy(e, heroStats(hero).damage * 2.2, 0, hero);
        state.effects.push({ type: "blast", x: e.x, y: e.y, radius: 40, color: "#ff9e64", life: 0.3, maxLife: 0.3 });
      });
      state.effects.push({ type: "nova", x: W / 2, y: H / 2, life: 0.7, maxLife: 0.7, color: "#ff9e64" });
    }
    hero.ability = def.cooldown;
    showBanner(def.name.toUpperCase());
    playSound("ability");
    updateHUD(true);
  }

  // ── Aktive Turm-Fähigkeiten (aus Upgrades, mit Abklingzeit) ─────────────────
  // Fähigkeiten liegen je Turm auf UNTERSCHIEDLICHEN Pfaden/Stufen (siehe
  // towers.js); spätere Tiers desselben Pfads verstärken sie.
  // kind: barrage  = Sofortschaden im Radius (radius 0 = Turm-Reichweite,
  //                  radius < 0 = Faktor × Reichweite, 9999 = ganze Karte;
  //                  damage < 0 = Faktor × aktueller Turmschaden). Übernimmt
  //                  Stun-/Rückstoß-Flags des Turms.
  //       freeze   = friert alle Gegner ein (Mobs: halbe Dauer)
  //       overdrive= Zeitfenster mit multipliziertem Schaden
  //       repair   = stellt Leben wieder her (heal, max. Startwert)
  //       transmute= Schaden in Reichweite; dabei Getötete geben doppelte 💎
  //       vortex   = reißt alle Gegner im Feld zum Routen-Punkt des Turms
  function activateTowerAbility(tower) {
    if (!tower || !state.towers.includes(tower)) return;
    if (state.phase !== "wave" || state.paused) return showToast("Nur während einer Welle einsetzbar");
    const stats = towerStats(tower);
    const ab = stats.ability;
    if (!ab) return;
    if ((tower.abilityCd || 0) > 0) return;
    const seesCamo = unitSeesCamo(tower, stats);
    const config = TOWERS[tower.type];

    if (ab.kind === "barrage" || ab.kind === "transmute") {
      const radius = ab.radius === 9999 ? Infinity
        : ab.radius < 0 ? stats.range * -ab.radius
        : (ab.radius || stats.range);
      const dmg = ab.damage < 0 ? stats.damage * -ab.damage : ab.damage;
      const opts = {
        damageType: stats.damageType, canFly: stats.canFly,
        critChance: stats.critChance, critMultiplier: stats.critMultiplier,
        armor: !!stats.flags.armor, shatter: !!stats.flags.shatter,
        stun: !!stats.flags.stun, stunMobs: !!stats.flags.stunMobs,
        mark: !!stats.flags.mark, longMark: !!stats.flags.longMark,
        knockback: stats.flags.knockback ? (stats.knockback || 26) * 1.5 : 0,
        mobKnock: !!stats.flags.mobKnock
      };
      let hits = 0;
      state.enemies.slice().forEach(e => {
        if (e.dead || (e.camo && !seesCamo) || (e.flying && !stats.canFly)) return;
        if (radius === Infinity || Math.hypot(e.x - tower.x, e.y - tower.y) <= radius) {
          // Goldrausch: Getroffene sind vergoldet — wer am Schaden stirbt,
          // zahlt über die Gold-Logik in destroyEnemy doppelt aus.
          if (ab.kind === "transmute") { e.goldTagged = true; e.goldPlus = true; }
          damageEnemy(e, dmg, stats.slow || 0, tower, opts);
          state.effects.push({ type: "blast", x: e.x, y: e.y, radius: 26, color: config.color, life: 0.3, maxLife: 0.3 });
          hits += 1;
        }
      });
      state.effects.push({
        type: "shockring", x: tower.x, y: tower.y,
        radius: radius === Infinity ? 400 : radius, color: config.color, life: 0.5, maxLife: 0.5
      });
      if (!hits) showToast("Keine Gegner im Wirkbereich");
    } else if (ab.kind === "repair") {
      const cap = (DIFFICULTIES[state.difficulty] || { lives: 45 }).lives;
      if (state.lives >= cap) return showToast("Reaktor bereits unbeschädigt");
      const healed = Math.min(ab.heal || 3, cap - state.lives);
      state.lives += healed;
      state.effects.push({ type: "shockring", x: tower.x, y: tower.y, radius: 90, color: "#62f5bd", life: 0.6, maxLife: 0.6 });
      showToast(`Reaktor repariert: +${healed} ❤️`);
    } else if (ab.kind === "vortex") {
      const proj = closestPathPoint(tower.x, tower.y);
      const pullProg = progressAt(proj);
      const airPull = !!stats.flags.airPull;
      let hits = 0;
      state.enemies.slice().forEach(e => {
        if (e.dead || (e.flying && !airPull) || (e.camo && !seesCamo)) return;
        if (Math.hypot(e.x - tower.x, e.y - tower.y) <= stats.range) {
          // Jeder Gegner wird an den Routen-Punkt des Turms gerissen — leicht
          // gestaffelt, damit kein perfekter Einheits-Klumpen entsteht. Nie
          // VORWÄRTS ziehen (kein Gratis-Transport Richtung Reaktor).
          e.progress = Math.min(e.progress, Math.max(0, pullProg - hits * 5));
          if (ab.damage) damageEnemy(e, ab.damage, 0, tower, { damageType: "magic" });
          hits += 1;
        }
      });
      state.effects.push({ type: "shockring", x: tower.x, y: tower.y, radius: stats.range, color: config.color, life: 0.55, maxLife: 0.55 });
      if (!hits) showToast("Keine Gegner im Wirkbereich");
    } else if (ab.kind === "freeze") {
      state.enemies.forEach(e => {
        if (e.dead) return;
        const d = e.mob ? ab.duration * 0.5 : ab.duration;
        e.stunUntil = Math.max(e.stunUntil, state.gameTime + d);
        e.frozenUntil = Math.max(e.frozenUntil, state.gameTime + d);
      });
      state.effects.push({ type: "stasis", life: 1.1, maxLife: 1.1, color: "#8fd7ff" });
    } else if (ab.kind === "overdrive") {
      tower.overdriveUntil = state.gameTime + (ab.duration || 4);
      tower.overdriveMult = ab.dmgMult || 2;
      burst(tower.x, tower.y, config.color, 20, 120);
    }

    tower.abilityCd = ab.cooldown;
    tower.pulse = 0.6;
    showBanner(ab.name.toUpperCase());
    playSound("ability");
    updateHUD(true);
    if (state.selectedTower === tower) updateSelection();
  }

  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * TAU;
      const velocity = speed * (0.35 + Math.random() * 0.65);
      state.particles.push({
        x, y, vx: Math.cos(angle) * velocity, vy: Math.sin(angle) * velocity,
        color, size: 2 + Math.random() * 4, life: 0.35 + Math.random() * 0.45, maxLife: 0.8
      });
    }
  }

  function useItem(type) {
    if (!state.started || state.phase !== "wave" || state.paused) return;
    if (!state.runItems[type]) return showToast("Kein Vorrat in dieser Mission");
    if (type === "nova") {
      state.enemies.forEach(e => damageEnemy(e, 8 + state.wave * 0.45));
      state.effects.push({ type: "nova", x: W / 2, y: H / 2, life: 0.75, maxLife: 0.75, color: "#ffd166" });
      showBanner("NOVA-IMPULS");
    } else if (type === "stasis") {
      state.enemies.forEach(e => { e.slowFactor = 0.32; e.slowUntil = state.gameTime + 6; });
      state.effects.push({ type: "stasis", life: 1.1, maxLife: 1.1, color: "#55d9ff" });
      showBanner("STASISFELD");
    }
    state.runItems[type] -= 1;
    playSound("ability");
    createItemDock();
    updateHUD(true);
  }

  function completeWave() {
    state.phase = "between";
    const bonus = Math.round(32 + state.wave * 3.2);
    state.credits += bonus;
    // Logistik-Einkommen (Verstärkerturm Pfad 3): +💎 pro Welle und Turm.
    let supply = 0;
    for (const t of state.towers) {
      const s = towerStats(t);
      if (s.supply) supply += s.supply;
    }
    if (supply) state.credits += supply;
    showBanner(supply
      ? `WELLE GESCHAFFT · +${bonus} 💎 · Nachschub +${supply} 💎`
      : `WELLE GESCHAFFT · +${bonus} 💎`);
    if (state.wave === state.maxWaves && !state.endless) {
      state.phase = "victory";
      setTimeout(() => endMission(true), 900);
    }
    updateHUD(true);
  }

  function missionReward(victory) {
    const map = MAPS[state.mapKey];
    const diff = DIFFICULTIES[state.difficulty];
    const base = victory ? map.reward : Math.round(map.reward * 0.25);
    const wavePart = Math.round(state.wave * 4 * diff.payout);
    return Math.round((base + wavePart) * (victory ? diff.payout : 1));
  }

  function endMission(victory) {
    const reward = missionReward(victory);
    state.rewardEarned = reward;
    save.dust += reward;
    save.best = Math.max(save.best, state.popped);
    persist();
    renderWallet();

    ui.endEmblem.textContent = victory ? "✦" : "×";
    ui.endEmblem.style.color = victory ? "var(--gold)" : "var(--danger)";
    ui.endEyebrow.textContent = victory ? "Mission erfüllt" : "Mission gescheitert";
    ui.endTitle.textContent = victory ? "Route gesichert" : "Reaktor verloren";
    ui.endText.textContent = victory
      ? `Alle ${state.maxWaves} Wellen abgewehrt. Das Netz hält.`
      : "Zu viele Kapseln haben den Reaktor erreicht — aber du hast Sternenstaub verdient.";
    ui.rewardValue.textContent = reward;
    ui.resultWave.textContent = state.wave;
    ui.resultPopped.textContent = state.popped;
    ui.resultBest.textContent = save.best;
    ui.endless.classList.toggle("hidden", !victory);
    ui.endModal.classList.add("show");
  }

  function continueEndless() {
    state.endless = true;
    state.phase = "between";
    ui.endModal.classList.remove("show");
    showBanner("ENDLOSMODUS AKTIV");
    updateHUD(true);
  }

  function startMission() {
    const difficulty = DIFFICULTIES[state.difficulty];
    ISLANDS = MAPS[state.mapKey].islands;
    buildPath(MAPS[state.mapKey].path);
    Object.assign(state, {
      started: true, phase: "between",
      lives: difficulty.lives, credits: difficulty.credits,
      wave: 0, endless: false, popped: 0, rewardEarned: 0,
      towers: [], enemies: [], projectiles: [], pendingShots: [], spikes: [], particles: [], effects: [],
      selectedShop: null, selectedKind: null, selectedTower: null, hover: null,
      hero: null, heroPlaced: false, queue: [],
      spawnClock: 0, gameTime: 0, speed: 1, paused: false, autoTimer: 0,
      // Auto-Wellen starten jede Mission AUSgeschaltet – der Spieler platziert
      // erst seine Türme und startet die erste Welle dann selbst.
      autoWave: false, volume: save.volume ?? 70,
      runItems: { nova: save.items.nova || 0, stasis: save.items.stasis || 0 }
    });
    // Items werden aus dem Lager in die Mission übernommen und dort verbraucht.
    save.items = { nova: 0, stasis: 0 };
    persist();
    renderWallet();
    ui.hangarMapName.textContent = MAPS[state.mapKey].name;
    ui.endModal.classList.remove("show");
    hidePopover();
    ui.placementHint.classList.remove("show");
    createItemDock();
    showScreen("game");
    updateHUD(true);
    showBanner("VERTEIDIGUNG BEREIT");
  }

  // ── Update-Loop ─────────────────────────────────────────────────────────────
  function update(dt) {
    if (state.screen !== "game" || !state.started || state.paused || state.phase === "over" || state.phase === "victory") return;
    state.gameTime += dt;

    // Automatischer Wellenstart: zwischen den Wellen läuft ein kurzer Countdown.
    if (state.phase === "between" && state.autoWave && (state.endless || state.wave < state.maxWaves)) {
      if (state.autoTimer <= 0) state.autoTimer = state.wave === 0 ? 6 : 4;
      state.autoTimer -= dt;
      if (state.autoTimer <= 0) { state.autoTimer = 0; startWave(); }
    }

    if (state.phase === "wave") {
      state.spawnClock += dt;
      while (state.queue.length && state.spawnClock >= state.queue[0].at) createEnemy(state.queue.shift().type);
    }

    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      if (enemy.slowUntil <= state.gameTime) enemy.slowFactor = 1;
      if (enemy.burnUntil && enemy.burnUntil > state.gameTime) {
        enemy.hp -= (enemy.burnDps || 0) * dt;
        if (enemy.hp <= 0) { destroyEnemy(enemy); continue; }
      }
      // Betäubt/eingefroren (Schockwelle, Schockfrost): Gegner bewegt sich nicht.
      const stunned = enemy.stunUntil > state.gameTime;
      if (!stunned) enemy.progress += enemy.speed * enemy.slowFactor * dt;
      const point = pathPoint(enemy.progress);
      enemy.x = point.x;
      enemy.y = point.y + Math.sin(state.gameTime * 4 + enemy.wobble) * 2.4;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      enemy.critFlash = Math.max(0, (enemy.critFlash || 0) - dt);
      if (enemy.progress >= pathLength) {
        enemy.dead = true;
        state.lives -= enemy.leak;
        playSound("leak");
        const exit = pathPoint(pathLength);
        state.effects.push({ type: "leak", x: exit.x, y: exit.y, life: 0.5, maxLife: 0.5, color: "#ff647c" });
        if (state.lives <= 0) {
          state.lives = 0; state.phase = "over";
          setTimeout(() => endMission(false), 450);
        }
      }
    }
    state.enemies = state.enemies.filter(e => !e.dead);

    // Zeitversetzte Geschosse (gestaffelter Mehrfachschuss) auslösen, sobald ihr
    // Zeitpunkt erreicht ist. Türme, die in der Zwischenzeit verkauft wurden,
    // werden übersprungen (unit ist dann nicht mehr in state.towers).
    if (state.pendingShots.length) {
      const ready = [];
      state.pendingShots = state.pendingShots.filter(s => {
        if (s.at <= state.gameTime) { ready.push(s); return false; }
        return true;
      });
      for (const s of ready) {
        if (s.unit && s.unit.isHero) { if (state.hero === s.unit) s.fn(); }
        else if (!s.unit || state.towers.includes(s.unit)) s.fn();
      }
    }

    for (const tower of state.towers) {
      tower.pulse = Math.max(0, tower.pulse - dt);
      // Aktive Turm-Fähigkeiten: Abklingzeit herunterzählen.
      if (tower.abilityCd > 0) tower.abilityCd = Math.max(0, tower.abilityCd - dt);

      // ── Magnetturm: zieht nahe Gegner entlang der Bahn zur Magnet-Position
      //    zusammen (bündelt Gruppen für Splash-Türme). Verschiebt enemy.progress
      //    sanft zum projizierten Bahnpunkt des Turms. Reiner Support-Effekt. ──
      if (tower.type === "magnet") {
        const mstats = towerStats(tower);
        const seesM = unitSeesCamo(tower, mstats);
        const proj = closestPathPoint(tower.x, tower.y);
        const pullProg = progressAt(proj);
        const strength = (mstats.pull || 0.6);
        // „Kraftkäfig": Markierung hält deutlich länger.
        const markTime = mstats.flags && mstats.flags.longMark ? 3 : 1.2;
        for (const e of state.enemies) {
          // Flieger sind gegen den Boden-Sog immun — außer mit „Luftmagnet".
          if (e.dead || (e.flying && !(mstats.flags && mstats.flags.airPull)) || (e.camo && !seesM)) continue;
          if (Math.hypot(e.x - tower.x, e.y - tower.y) <= mstats.range) {
            const diff = pullProg - e.progress;
            // nur „nach vorne" oder leicht zurück ziehen, gedeckelt pro Frame.
            e.progress += clamp(diff, -1, 1) * strength * 60 * dt;
            e.magnetTouched = state.gameTime;
            // „Entmagnetisierung": Tarnung wird DAUERHAFT entfernt — für alle Türme.
            if (mstats.flags && mstats.flags.decamo && e.camo) e.camo = false;
            if (mstats.flags && mstats.flags.mark) { e.markUntil = Math.max(e.markUntil || 0, state.gameTime + markTime); }
            if (mstats.flags && mstats.flags.shatter && e.shield > 0) {
              // Rüttelfeld: nagt passiv am Schild gezogener Gegner.
              e.shield = Math.max(0, e.shield - 1.5 * dt);
            }
            if (mstats.slow) {
              e.slowFactor = Math.min(e.slowFactor, mstats.slow);
              e.slowUntil = Math.max(e.slowUntil, state.gameTime + 0.3);
            }
          }
        }
        continue;
      }

      const stats = towerStats(tower);

      // Slow-Aura (Frost „Frostaura" / Verstärker „Frequenzstörer"): verlangsamt
      // passiv alle Gegner in Reichweite — auch bei reinen Support-Türmen.
      // Getarnte nur, solange die Einheit Tarnsicht hat.
      if (stats.flags && stats.flags.slowaura) {
        const sees = unitSeesCamo(tower, stats);
        // „Polarwirbel" (strongAura): deutlich stärkere Dauer-Verlangsamung.
        const auraSlow = stats.flags.strongAura ? 0.45 : 0.55;
        for (const e of state.enemies) {
          if (e.dead || (e.camo && !sees) || (e.flying && !stats.canFly)) continue;
          if (Math.hypot(e.x - tower.x, e.y - tower.y) <= stats.range) {
            e.slowFactor = Math.min(e.slowFactor, auraSlow);
            e.slowUntil = Math.max(e.slowUntil, state.gameTime + 0.3);
            e.auraTouched = state.gameTime; // für Frost-Tönung beim Zeichnen
          }
        }
      }

      // Reine Support-Türme (Verstärker): kein eigener Angriff.
      if (TOWERS[tower.type].support) continue;

      // Orbitklingen (Klingenturm c5): kreisende Klingen um den Turm, die Gegner
      // im Umkreis dauerhaft schneiden. tower.orbit zählt für die Darstellung mit.
      if (stats.flags && stats.flags.orbit) {
        const sees = unitSeesCamo(tower, stats);
        const blades = 3, R = 46;
        tower.orbit = (tower.orbit || 0) + dt * 3.4;
        tower.orbitCd = tower.orbitCd || {};
        for (let b = 0; b < blades; b += 1) {
          const ang = tower.orbit + (TAU * b) / blades;
          const bx = tower.x + Math.cos(ang) * R, by = tower.y + Math.sin(ang) * R;
          for (const e of state.enemies) {
            if (e.dead || (e.camo && !sees)) continue;
            if (Math.hypot(e.x - bx, e.y - by) <= e.radius + 8) {
              if ((tower.orbitCd[e.id] || 0) <= state.gameTime) {
                damageEnemy(e, stats.damage, stats.slow || 0, tower, stats.flags);
                tower.orbitCd[e.id] = state.gameTime + 0.28; // Treffer-Cooldown pro Gegner
              }
            }
          }
        }
      }

      // Stachelwerfer: legt Stacheln ab, statt zu schießen – nur wenn überhaupt
      // Gegner auf der Karte sind, damit das Feld nicht ohne Grund vollläuft.
      if (TOWERS[tower.type].spikeCount) {
        tower.cooldown -= dt;
        if (tower.cooldown <= 0 && state.enemies.length) {
          dropSpikes(tower, stats);
          tower.cooldown = stats.rate;
          tower.pulse = 0.35;
        }
        continue;
      }

      tower.cooldown -= dt;
      if (tower.cooldown <= 0) {
        const target = chooseTarget(tower, stats.range, unitSeesCamo(tower, stats), stats.canFly);
        if (target) { fireTower(tower, target, stats); tower.cooldown = stats.rate; }
        else if (TOWERS[tower.type].beam) { tower.ramp = 0; tower.rampTargetId = null; }
      }
    }

    // Held
    if (state.hero) {
      const hero = state.hero;
      hero.pulse = Math.max(0, hero.pulse - dt);
      hero.ability = Math.max(0, hero.ability - dt);
      hero.abilityActive = Math.max(0, hero.abilityActive - dt);
      hero.cooldown -= dt;
      if (hero.cooldown <= 0) {
        const stats = heroStats(hero);
        const target = chooseTarget(hero, stats.range, unitSeesCamo(hero, stats));
        if (target) {
          const base = HEROES[hero.heroKey];
          fireUnit(hero, target, stats, {
            color: base.color, beam: false, hitscan: !!base.hitscan,
            projectileSpeed: base.projectileSpeed || 9999,
            muzzle: 18, shape: base.splash ? "bomb" : "dart"
          }, hero);
          hero.cooldown = stats.rate;
        }
      }
    }

    for (const p of state.projectiles) {
      if (p.dead) continue;
      // Zielsuche (seek): folgt automatisch dem nächsten erreichbaren Gegner.
      if (p.seek && (!p.target || p.target.dead)) {
        let best = null, bestD = 220;
        for (const e of state.enemies) {
          if (e.dead || (e.camo && !p.seesCamo) || p.hits.includes(e.id)) continue;
          const ed = Math.hypot(e.x - p.x, e.y - p.y);
          if (ed < bestD) { bestD = ed; best = e; }
        }
        if (best) p.target = best;
      }
      // Bumerang-Klinge: kehrt nach einer Strecke zum Ursprung zurück und folgt
      // dann keinem Gegner mehr, sondern fliegt heim.
      if (p.boomerang && !p.returning) { p.traveled += p.speed * dt; if (p.traveled > 150) p.returning = true; }
      if (p.boomerang && p.returning) { p.target = null; p.tx = p.ox; p.ty = p.oy; }
      else if (p.target && !p.target.dead) { p.tx = p.target.x; p.ty = p.target.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const d = Math.hypot(dx, dy) || 1;
      const step = p.speed * dt;
      // Durchschlag: prüfe Kollision mit Gegnern entlang des Schritts
      if (p.pierce > 0 && !p.splash) {
        let consumed = false;
        for (const e of state.enemies) {
          if (e.dead || p.hits.includes(e.id) || (e.camo && !p.seesCamo)) continue;
          if (e.flying && p.opts && p.opts.canFly === false) continue;
          if (Math.hypot(e.x - p.x, e.y - p.y) <= e.radius + p.radius + 2) {
            damageEnemy(e, p.damage, p.slow, p.source, p.opts);
            if (p.burn) ignite(e, p.damage, p.strongDoT);
            if (p.linger) spawnSawBlade(p);
            p.hits.push(e.id);
            if (--p.pierce < 0) { consumed = true; break; }
          }
        }
        // Bumerang-Klingen leben weiter (kehren zurück), normale Klingen sterben.
        if (consumed && !p.boomerang) { p.dead = true; continue; }
      }
      if (d <= step + 5) {
        p.x = p.tx; p.y = p.ty;
        if (p.splash) {
          // Flächenschaden: direkt Getroffene voll, Umkreis mit leichtem Abfall
          // (+ additiver Splitterschaden aus Upgrades wie „Splittermantel").
          state.enemies.forEach(e => {
            if (e.dead || (e.camo && !p.seesCamo)) return;
            if (e.flying && p.opts && p.opts.canFly === false) return;
            const dist = Math.hypot(e.x - p.x, e.y - p.y);
            if (dist <= p.splash + e.radius) {
              const falloff = dist <= p.splash * 0.5 ? 1 : 0.7;
              damageEnemy(e, p.damage * falloff + (p.splashDmg || 0), p.slow, p.source, p.opts);
              if (p.burn) ignite(e, p.damage, p.strongDoT);
            }
          });
          state.effects.push({ type: "blast", x: p.x, y: p.y, radius: p.splash, color: p.color, life: 0.3, maxLife: 0.3 });
          if (p.cluster) spawnCluster(p);
          if (p.puddle) spawnPuddle(p);
          p.dead = true;
        } else if (p.boomerang && p.returning) {
          // Heimgekehrte Klinge verschwindet still.
          p.dead = true;
        } else if (p.target && !p.target.dead && !p.hits.includes(p.target.id)) {
          damageEnemy(p.target, p.damage, p.slow, p.source, p.opts);
          if (p.burn) ignite(p.target, p.damage, p.strongDoT);
          if (p.linger) spawnSawBlade(p);
          if (!p.boomerang) p.dead = true;
        } else if (!p.boomerang) {
          p.dead = true;
        }
      } else {
        p.x += dx / d * step; p.y += dy / d * step;
        // Projektile, die das Feld verlassen, entfernen
        if (p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) p.dead = true;
      }
    }
    state.projectiles = state.projectiles.filter(p => !p.dead);

    // Liegende Stacheln: altern und Gegner treffen, die darüberlaufen. Jeder
    // Nagel trifft JEDEN Gegner nur EINMAL (hits-Liste) – „pierce" ist also die
    // Anzahl verschiedener Gegner, die ein Nagel durchbohren kann, nicht ein
    // Dauerschaden pro Frame. Das hält den Turm fair.
    for (const sp of state.spikes) {
      if (sp.dead) continue;
      sp.life -= dt;
      if (sp.life <= 0) { sp.dead = true; continue; }

      // Bodenfeld (Säurepfütze / Napalm): tickt Schaden an ALLE Gegner im Radius,
      // solange sie drinstehen – kein Einmal-Treffer wie bei den Nägeln.
      if (sp.field) {
        for (const e of state.enemies) {
          // Bodenfelder erreichen keine fliegenden Gegner.
          if (e.dead || e.flying || (e.camo && !sp.seesCamo)) continue;
          if (Math.hypot(e.x - sp.x, e.y - sp.y) <= e.radius + sp.radius) {
            if ((sp.tick[e.id] || 0) <= state.gameTime) {
              damageEnemy(e, sp.dps * 0.35, sp.slow, null, sp.opts);
              if (sp.burn) ignite(e, sp.dps);
              sp.tick[e.id] = state.gameTime + 0.35;
            }
          }
        }
        continue;
      }

      sp.hit = Math.max(0, sp.hit - dt);
      for (const e of state.enemies) {
        // Nägel liegen am Boden — Flieger schweben darüber hinweg.
        if (e.dead || e.flying || (e.camo && !sp.seesCamo) || sp.hits.includes(e.id)) continue;
        if (Math.hypot(e.x - sp.x, e.y - sp.y) <= e.radius + SPIKE_DRAW_R) {
          damageEnemy(e, sp.damage, sp.slow, null, sp.opts || {});
          if (sp.burn) ignite(e, sp.damage, sp.strongDoT);
          if (sp.splash) splashAround(e, sp.splash, sp.damage * 0.6, sp.slow, null, sp.color, sp.opts || {});
          sp.hits.push(e.id);
          sp.hit = 0.12;
          if (--sp.pierce <= 0) { sp.dead = true; break; }
        }
      }
    }
    state.spikes = state.spikes.filter(s => !s.dead);

    for (const particle of state.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= Math.pow(0.04, dt);
      particle.vy = particle.vy * Math.pow(0.08, dt) + 18 * dt;
      particle.life -= dt;
    }
    state.particles = state.particles.filter(p => p.life > 0);
    for (const e of state.effects) e.life -= dt;
    state.effects = state.effects.filter(e => e.life > 0);

    if (state.phase === "wave" && !state.queue.length && !state.enemies.length) completeWave();
  }

  // ── Rendering ───────────────────────────────────────────────────────────────
  function roundedPath() {
    ctx.beginPath();
    ctx.moveTo(PATH[0][0], PATH[0][1]);
    for (let i = 1; i < PATH.length; i += 1) ctx.lineTo(PATH[i][0], PATH[i][1]);
  }
  function fieldColors() {
    const cs = getComputedStyle(document.body);
    return {
      f1: cs.getPropertyValue("--field-1").trim() || "#173f50",
      f2: cs.getPropertyValue("--field-2").trim() || "#102c3c",
      mint: cs.getPropertyValue("--mint").trim() || "#62f5bd"
    };
  }
  function drawBackground() {
    const col = fieldColors();
    const gradient = ctx.createLinearGradient(0, 0, W, H);
    gradient.addColorStop(0, col.f1);
    gradient.addColorStop(1, col.f2);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(164, 231, 239, .045)";
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 20; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    for (const isl of ISLANDS) drawIsland(isl[0], isl[1], isl[2], isl[3]);

    ctx.save();
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    roundedPath(); ctx.strokeStyle = "rgba(2, 13, 21, .46)"; ctx.lineWidth = ROAD_W + 10; ctx.stroke();
    roundedPath(); ctx.strokeStyle = "#d0ad6b"; ctx.lineWidth = ROAD_W; ctx.stroke();
    roundedPath(); ctx.strokeStyle = "#ebcc88"; ctx.lineWidth = Math.round(ROAD_W * 0.78); ctx.stroke();
    roundedPath(); ctx.strokeStyle = "rgba(255,255,255,.16)"; ctx.setLineDash([5, 15]); ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();

    const inP = pathPoint(0), outP = pathPoint(pathLength);
    drawPortal(inP.x, inP.y, "#62f5bd", "IN");
    drawPortal(outP.x, outP.y, "#ff647c", "CORE");
  }
  function drawIsland(x, y, rx, ry) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = "rgba(7, 26, 35, .30)";
    ctx.beginPath(); ctx.ellipse(4, 8, rx, ry, -0.08, 0, TAU); ctx.fill();
    ctx.fillStyle = "#1b4c50";
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, -0.08, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(98, 245, 189, .14)"; ctx.lineWidth = 3; ctx.stroke();
    for (let i = 0; i < 5; i += 1) {
      const px = Math.cos(i * 2.1) * rx * 0.62, py = Math.sin(i * 1.7) * ry * 0.58;
      ctx.fillStyle = i % 2 ? "#2d6a62" : "#255c58";
      ctx.beginPath(); ctx.arc(px, py, 5 + (i % 3), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  function drawPortal(x, y, color, label) {
    ctx.save(); ctx.translate(x, y);
    ctx.shadowColor = color; ctx.shadowBlur = 18;
    ctx.strokeStyle = color; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, 27, 0, TAU); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(4, 16, 24, .76)";
    ctx.beginPath(); ctx.arc(0, 0, 21, 0, TAU); ctx.fill();
    ctx.fillStyle = color; ctx.font = "800 8px Syne"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  // Einfache, klare Turm-Grafik (gut lesbar, später leicht aufzuhübschen):
  // runde Basis in Turmfarbe + Glyph in der Mitte + Tier-Pips als Ring.
  function drawTower(tower, ghost = false, valid = true) {
    const config = TOWERS[tower.type];
    const tier = ghost ? 0 : totalTier(tower);
    const stats = ghost ? { range: config.range } : towerStats(tower);
    ctx.save();
    ctx.translate(tower.x, tower.y);
    ctx.globalAlpha = ghost ? 0.7 : 1;

    // Magnetfeld sichtbar machen: rotierende Sog-Speichen + Ring.
    if (!ghost && tower.type === "magnet") {
      const spin = state.gameTime * 1.4;
      ctx.strokeStyle = `${config.color}33`; ctx.lineWidth = 1.5; ctx.setLineDash([4, 7]);
      ctx.beginPath(); ctx.arc(0, 0, stats.range, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = `${config.color}55`; ctx.lineWidth = 2;
      for (let s = 0; s < 6; s += 1) {
        const a = spin + (TAU * s) / 6;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * stats.range * 0.55, Math.sin(a) * stats.range * 0.55);
        ctx.lineTo(Math.cos(a) * stats.range * 0.9, Math.sin(a) * stats.range * 0.9);
        ctx.stroke();
      }
    }

    // Frostaura sichtbar machen (nur Perk slowaura): sanft pulsierendes Kältefeld.
    if (!ghost && stats.flags && stats.flags.slowaura) {
      const pulse = 0.5 + 0.5 * Math.sin(state.gameTime * 1.6);
      ctx.fillStyle = `rgba(120, 200, 255, ${0.05 + pulse * 0.04})`;
      ctx.beginPath(); ctx.arc(0, 0, stats.range, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(140, 215, 255, ${0.2 + pulse * 0.18})`;
      ctx.lineWidth = 1.5; ctx.setLineDash([5, 8]);
      ctx.beginPath(); ctx.arc(0, 0, stats.range, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }

    if (ghost || state.selectedTower === tower) {
      ctx.fillStyle = valid ? `${config.color}12` : "rgba(255, 80, 100, .12)";
      ctx.strokeStyle = valid ? `${config.color}65` : "rgba(255, 80, 100, .7)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, stats.range, 0, TAU); ctx.fill(); ctx.stroke();
    }

    // Standfuß-Vorschau: Der gefüllte Kreis IST die Platzierungs-Hitbox.
    // Grün/Turmfarbe = erlaubt, Rot = blockiert (Straße/Turm/Rand zu nah).
    if (ghost) {
      ctx.fillStyle = valid ? `${config.color}30` : "rgba(255, 80, 100, .3)";
      ctx.strokeStyle = valid ? config.color : "#ff5064";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, TOWER_FOOT, 0, TAU); ctx.fill(); ctx.stroke();
    }

    const bad = ghost && !valid;
    const sprite = towerSprites[tower.type];

    // Mündungs-/Drehzeiger: zeigt die Feuerrichtung an (zielende Türme). Wird
    // UNTER dem Sprite gezeichnet, damit der Sprite nicht ruckelnd mitdreht.
    // Puls-Türme (Frost/Schall) haben keine Richtung → kein Zeiger.
    if (!config.support && !config.spikeCount && !config.ring) {
      ctx.save();
      ctx.rotate(tower.angle);
      ctx.fillStyle = config.color; ctx.globalAlpha *= 0.8;
      ctx.beginPath(); ctx.arc(20, 0, 3.5, 0, TAU); ctx.fill();
      ctx.restore();
      ctx.globalAlpha = ghost ? 0.7 : 1;
    }

    if (sprite) {
      // Gezeichnetes Sprite (bringt eigenen Boden-Kreis & Schatten mit). Beim
      // Platzieren/Aufrüsten kurzes „Pulsieren" über eine leichte Skalierung.
      const s = TOWER_SPRITE_SIZE * (1 + tower.pulse * 0.12);
      if (bad) ctx.globalAlpha *= 0.6;
      ctx.drawImage(sprite, -s / 2, -s / 2 - TOWER_SPRITE_FOOT, s, s);
      if (bad) {
        // Ungültige Platzierung rot markieren.
        ctx.strokeStyle = "rgba(255,80,100,.8)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, TOWER_FOOT + 3, 0, TAU); ctx.stroke();
      }
    } else {
      // Vektor-Fallback (falls Sprite noch nicht geladen): alte Scheibe + Glyph.
      ctx.fillStyle = "rgba(3, 13, 20, .34)";
      ctx.beginPath(); ctx.ellipse(3, 7, 24, 13, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = bad ? "#3a1c22" : "#0e2433";
      ctx.strokeStyle = bad ? "#ff647c" : config.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 21 + tower.pulse * 4, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = config.color;
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = "#07131e"; ctx.font = "800 15px Syne";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(config.glyph, 0, 1);
    }

    // Orbitklingen sichtbar kreisen lassen (Klingenturm c5) – über dem Sprite.
    if (!ghost && stats.flags && stats.flags.orbit) {
      const R = 46;
      for (let b = 0; b < 3; b += 1) {
        const ang = (tower.orbit || 0) + (TAU * b) / 3;
        const bx = Math.cos(ang) * R, by = Math.sin(ang) * R;
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ang * 3);
        ctx.fillStyle = config.color; ctx.shadowColor = config.color; ctx.shadowBlur = 8;
        ctx.beginPath();
        for (let s = 0; s < 4; s += 1) {
          const a = (TAU * s) / 4;
          ctx.lineTo(Math.cos(a) * 8, Math.sin(a) * 8);
          ctx.lineTo(Math.cos(a + 0.4) * 3, Math.sin(a + 0.4) * 3);
        }
        ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }

    // Tier-Pips als Ring um den Standfuß (Aufrüst-Fortschritt).
    if (!ghost && tier > 0) {
      for (let i = 0; i < Math.min(tier, 11); i += 1) {
        ctx.fillStyle = config.color;
        const a = -Math.PI / 2 + i * 0.34;
        ctx.beginPath(); ctx.arc(Math.cos(a) * 26, Math.sin(a) * 9, 2.1, 0, TAU); ctx.fill();
      }
    }

    // Aktive Fähigkeit: kleiner Lade-Ring über dem Turm (voll & gold = bereit).
    if (!ghost && stats.ability) {
      const ab = stats.ability;
      const frac = ab.cooldown ? 1 - clamp((tower.abilityCd || 0) / ab.cooldown, 0, 1) : 1;
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(7, 19, 30, .7)";
      ctx.beginPath(); ctx.arc(0, -34, 6.5, 0, TAU); ctx.stroke();
      ctx.strokeStyle = frac >= 1 ? "#ffd166" : `${config.color}aa`;
      ctx.beginPath(); ctx.arc(0, -34, 6.5, -Math.PI / 2, -Math.PI / 2 + TAU * frac); ctx.stroke();
      // Overdrive aktiv (Fokussturm): pulsierender Goldring um den Turm.
      if (tower.overdriveUntil > state.gameTime) {
        const pulse = 0.5 + 0.5 * Math.sin(state.gameTime * 8);
        ctx.strokeStyle = `rgba(255, 209, 102, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(0, 0, 26 + pulse * 3, 0, TAU); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Held: eigenes Figuren-Sprite (assets/heroes/<key>.svg) statt Platzhalter-
  // Kreis — mit rotierendem Aura-Ring und Stufen-Badge klar von Türmen
  // unterscheidbar. Vektor-Fallback, bis das Sprite geladen ist.
  const HERO_SPRITE_SIZE = 74;
  function drawHero(hero, ghost = false, valid = true) {
    const base = HEROES[hero.heroKey];
    const stats = ghost ? { range: base.range } : heroStats(hero);
    ctx.save();
    ctx.translate(hero.x, hero.y);
    ctx.globalAlpha = ghost ? 0.75 : 1;

    if (ghost) {
      ctx.fillStyle = valid ? `${base.color}12` : "rgba(255, 80, 100, .12)";
      ctx.strokeStyle = valid ? `${base.color}65` : "rgba(255, 80, 100, .7)";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, stats.range, 0, TAU); ctx.fill(); ctx.stroke();
      // Standfuß-Vorschau: Platzierungs-Hitbox des Helden (wie bei Türmen).
      ctx.fillStyle = valid ? `${base.color}30` : "rgba(255, 80, 100, .3)";
      ctx.strokeStyle = valid ? base.color : "#ff5064";
      ctx.beginPath(); ctx.arc(0, 0, TOWER_FOOT, 0, TAU); ctx.fill(); ctx.stroke();
    }

    // Aura-Ring (rotiert; während aktiver Fähigkeit dicker & voll sichtbar).
    ctx.save();
    ctx.rotate(state.gameTime * 0.6);
    ctx.strokeStyle = `${base.color}${hero.abilityActive > 0 ? "" : "88"}`;
    ctx.lineWidth = hero.abilityActive > 0 ? 4 : 2.5;
    ctx.setLineDash([6, 7]);
    ctx.beginPath(); ctx.arc(0, 0, 24 + (hero.pulse || 0) * 5, 0, TAU); ctx.stroke();
    ctx.restore();

    const bad = ghost && !valid;
    const sprite = heroSprites[hero.heroKey];
    if (sprite) {
      // Figuren-Sprite, verankert wie Türme: Boden-Kreis auf (hero.x, hero.y).
      const s = HERO_SPRITE_SIZE * (1 + (hero.pulse || 0) * 0.1);
      if (bad) ctx.globalAlpha *= 0.6;
      ctx.drawImage(sprite, -s / 2, -s / 2 - Math.round(s * 0.35), s, s);
      if (bad) {
        ctx.strokeStyle = "rgba(255,80,100,.8)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, TOWER_FOOT + 3, 0, TAU); ctx.stroke();
      }
    } else {
      // Vektor-Fallback (Sprite lädt noch): Scheibe mit Glyph.
      ctx.fillStyle = "rgba(3, 13, 20, .4)";
      ctx.beginPath(); ctx.ellipse(3, 8, 26, 14, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = bad ? "#3a1c22" : "#0e2433";
      ctx.strokeStyle = bad ? "#ff647c" : base.color;
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(0, 0, 21, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = base.color;
      ctx.beginPath(); ctx.arc(0, 0, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = "#07131e"; ctx.font = "800 15px Syne";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(base.glyph, 0, 1);
    }

    // Stufen-Badge (goldener Stern-Kreis rechts oben — Helden-Erkennungszeichen).
    if (!ghost) {
      ctx.fillStyle = "#07131e";
      ctx.beginPath(); ctx.arc(18, -26, 9, 0, TAU); ctx.fill();
      ctx.strokeStyle = "#ffd166"; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = "#ffd166"; ctx.font = "800 10px Syne";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(hero.level), 18, -25);
    }
    ctx.restore();
  }

  function drawEnemy(enemy) {
    const config = ENEMIES[enemy.type];
    const healthRatio = clamp(enemy.hp / enemy.maxHp, 0, 1);
    const shieldRatio = enemy.maxShield ? clamp(enemy.shield / enemy.maxShield, 0, 1) : 0;
    const r = enemy.radius;
    ctx.save();
    ctx.translate(enemy.x, enemy.y);
    ctx.rotate(Math.sin(state.gameTime * 2.8 + enemy.wobble) * 0.08);

    // Getarnte Ballons leicht durchscheinend zeichnen.
    if (enemy.camo) ctx.globalAlpha = 0.55;

    // Ballonkörper als Mittelpunkt (cy) – Knoten & Schnur hängen direkt daran,
    // damit nichts „auseinanderspringt". Beim Treffer flasht ALLES gemeinsam weiß.
    const cy = -2;                 // vertikaler Mittelpunkt des Körpers
    const bottom = cy + r;         // unterer Rand des Körpers
    const flash = enemy.hitFlash > 0;
    const bodyColor = flash ? "#ffffff" : config.color;
    // In der Frostaura leicht eisblau tönen (sichtbares Feedback).
    const inAura = enemy.auraTouched && state.gameTime - enemy.auraTouched < 0.25;

    // Fliegende Gegner: schlagende Flügel + Bodenschatten — klar erkennbar,
    // dass Bodeneffekte (Nägel, Pfützen, Magnet) sie nicht erreichen.
    if (enemy.flying) {
      ctx.fillStyle = "rgba(3, 13, 20, .3)";
      ctx.beginPath(); ctx.ellipse(0, r + 16, r * 0.8, r * 0.28, 0, 0, TAU); ctx.fill();
      const flap = Math.sin(state.gameTime * 10 + enemy.wobble) * 0.5;
      ctx.fillStyle = flash ? "#ffffff" : "rgba(222, 242, 255, .85)";
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * r * 0.72, cy - 2);
        ctx.rotate(side * (0.45 + flap));
        ctx.beginPath(); ctx.ellipse(side * 8, 0, 12, 4.6, 0, 0, TAU); ctx.fill();
        ctx.restore();
      }
    }

    // Schnur (hängt am unteren Körperrand)
    ctx.strokeStyle = "rgba(6, 20, 30, .42)"; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, bottom - 1); ctx.quadraticCurveTo(7, bottom + 10, -2, bottom + 18); ctx.stroke();

    // Knoten (direkt unter dem Körper, flasht mit)
    ctx.fillStyle = bodyColor;
    ctx.beginPath(); ctx.moveTo(-3.5, bottom - 2); ctx.lineTo(0, bottom + 5); ctx.lineTo(3.5, bottom - 2); ctx.closePath(); ctx.fill();

    // Körper
    ctx.shadowColor = config.color; ctx.shadowBlur = enemy.mob ? 18 : 8;
    ctx.fillStyle = bodyColor;
    ctx.beginPath(); ctx.ellipse(0, cy, r * 0.82, r, 0, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;

    if (!flash) {
      const shade = ctx.createLinearGradient(-r, cy - r, r, cy + r);
      shade.addColorStop(0, "rgba(255,255,255,.38)");
      shade.addColorStop(.34, "rgba(255,255,255,0)");
      shade.addColorStop(1, "rgba(3,12,18,.28)");
      ctx.fillStyle = shade;
      ctx.beginPath(); ctx.ellipse(0, cy, r * 0.82, r, 0, 0, TAU); ctx.fill();
      if (inAura) {
        ctx.fillStyle = "rgba(150, 210, 255, .28)";
        ctx.beginPath(); ctx.ellipse(0, cy, r * 0.82, r, 0, 0, TAU); ctx.fill();
      }
    }
    // Eingefroren/betäubt: bläulicher Eispanzer um den Ballon.
    if (enemy.stunUntil > state.gameTime) {
      ctx.fillStyle = "rgba(150, 215, 255, .5)";
      ctx.beginPath(); ctx.ellipse(0, cy, r * 0.9, r * 1.08, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(220, 245, 255, .85)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(0, cy, r * 0.9, r * 1.08, 0, 0, TAU); ctx.stroke();
    }

    // Schwarze Ballons bekommen eine helle Kontur, sonst kaum sichtbar.
    if (config.outline) {
      ctx.strokeStyle = config.outline; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.ellipse(0, cy, r * 0.82, r, 0, 0, TAU); ctx.stroke();
    }

    // Tarn-Markierung: gestrichelter Ring um getarnte Gegner.
    if (enemy.camo) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(127, 230, 200, .9)"; ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(0, cy, r + 4, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Markiert (Signalgeber / Korrosion): leuchtendes Fadenkreuz um das Ziel.
    if (enemy.markUntil > state.gameTime) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "rgba(255, 209, 102, .95)"; ctx.lineWidth = 2;
      for (let i = 0; i < 4; i += 1) {
        const a = state.gameTime * 2 + i * Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r + 3), Math.sin(a) * (r + 3) + cy);
        ctx.lineTo(Math.cos(a) * (r + 9), Math.sin(a) * (r + 9) + cy);
        ctx.stroke();
      }
    }

    // Kritischer Treffer: kurzer goldener Strahlenkranz.
    if (enemy.critFlash > 0) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = `rgba(255, 236, 150, ${clamp(enemy.critFlash * 4, 0, 1)})`;
      ctx.lineWidth = 2.5;
      for (let i = 0; i < 6; i += 1) {
        const a = i * TAU / 6 + enemy.wobble;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * (r + 2), Math.sin(a) * (r + 2) + cy);
        ctx.lineTo(Math.cos(a) * (r + 10), Math.sin(a) * (r + 10) + cy);
        ctx.stroke();
      }
    }

    if (enemy.shield > 0) {
      ctx.strokeStyle = `rgba(130, 231, 255, ${0.45 + shieldRatio * 0.45})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + TAU * shieldRatio); ctx.stroke();
    }
    if (enemy.slowFactor < 1) {
      ctx.fillStyle = "rgba(177, 239, 255, .7)";
      for (let i = 0; i < 3; i += 1) {
        const angle = state.gameTime * 1.6 + i * TAU / 3;
        ctx.beginPath(); ctx.arc(Math.cos(angle) * (r + 7), Math.sin(angle) * (r + 7) + cy, 2.2, 0, TAU); ctx.fill();
      }
    }
    ctx.restore();

    if (enemy.maxHp > 3) {
      const width = Math.max(28, r * 2);
      const x = enemy.x - width / 2, y = enemy.y - r - 12;
      ctx.fillStyle = "rgba(3, 13, 20, .62)"; ctx.fillRect(x, y, width, 4);
      ctx.fillStyle = healthRatio > .35 ? "#62f5bd" : "#ff647c"; ctx.fillRect(x, y, width * healthRatio, 4);
    }
  }

  function drawEffects() {
    for (const effect of state.effects) {
      const alpha = clamp(effect.life / effect.maxLife, 0, 1);
      ctx.save(); ctx.globalAlpha = alpha;
      if (effect.type === "arc") {
        ctx.strokeStyle = effect.color; ctx.shadowColor = effect.color; ctx.shadowBlur = 12; ctx.lineWidth = 3;
        ctx.beginPath();
        effect.points.forEach((p, i) => {
          const jx = i > 0 ? (Math.random() - .5) * 7 : 0, jy = i > 0 ? (Math.random() - .5) * 7 : 0;
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x + jx, p.y + jy);
        });
        ctx.stroke();
      } else if (effect.type === "ray") {
        // Prisma-Dauerstrahl: breiter Glüh-Strahl + heller Kern, wirkt durchgehend.
        ctx.lineCap = "round";
        ctx.strokeStyle = effect.color; ctx.shadowColor = effect.color; ctx.shadowBlur = 16;
        ctx.lineWidth = 6 * (0.6 + alpha * 0.4);
        ctx.beginPath(); ctx.moveTo(effect.x1, effect.y1); ctx.lineTo(effect.x2, effect.y2); ctx.stroke();
        ctx.shadowBlur = 0; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(effect.x1, effect.y1); ctx.lineTo(effect.x2, effect.y2); ctx.stroke();
      } else if (effect.type === "beam") {
        ctx.strokeStyle = effect.color; ctx.shadowColor = effect.color; ctx.shadowBlur = 15; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(effect.x1, effect.y1); ctx.lineTo(effect.x2, effect.y2); ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 1; ctx.stroke();
      } else if (effect.type === "blast" || effect.type === "leak") {
        const t = 1 - alpha;
        ctx.strokeStyle = effect.color; ctx.lineWidth = 4 * alpha;
        ctx.beginPath(); ctx.arc(effect.x, effect.y, (effect.radius || 34) * (.35 + t), 0, TAU); ctx.stroke();
      } else if (effect.type === "nova") {
        const t = 1 - alpha;
        ctx.fillStyle = `rgba(255, 209, 102, ${alpha * .12})`;
        ctx.beginPath(); ctx.arc(effect.x, effect.y, 80 + t * 580, 0, TAU); ctx.fill();
        ctx.strokeStyle = effect.color; ctx.lineWidth = 8 * alpha; ctx.stroke();
      } else if (effect.type === "shockring") {
        // Schallturm: ein expandierender, schnell verblassender Ring.
        const t = 1 - alpha;
        const r = (effect.radius || 120) * (0.25 + t * 0.85);
        ctx.strokeStyle = effect.color; ctx.shadowColor = effect.color; ctx.shadowBlur = 14;
        ctx.lineWidth = 5 * alpha;
        ctx.beginPath(); ctx.arc(effect.x, effect.y, r, 0, TAU); ctx.stroke();
        ctx.globalAlpha = alpha * 0.5; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(effect.x, effect.y, r * 0.7, 0, TAU); ctx.stroke();
      } else if (effect.type === "stasis") {
        ctx.fillStyle = `rgba(85, 217, 255, ${alpha * .16})`; ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }
  }

  // Radius des Nagelhaufens auf dem Boden (logische Einheiten). Die Kollision
  // nutzt denselben Wert.
  const SPIKE_DRAW_R = 14;

  // Liegende Boden-Objekte: Nagelhaufen (Stachelwerfer/Sägeblatt) und Felder
  // (Säurepfütze/Napalm). Beide nutzen gezeichnete Sprites mit Vektor-Fallback.
  function drawSpikes() {
    for (const sp of state.spikes) {
      const fade = sp.life < 1.6 ? clamp(sp.life / 1.6, 0, 1) : 1;

      // Bodenfeld (Säurepfütze / Napalm): pulsierendes Sprite + Tönung.
      if (sp.field) {
        const pulse = 0.5 + 0.5 * Math.sin(state.gameTime * 4 + sp.x);
        const img = groundSprites[sp.sprite];
        ctx.save();
        ctx.translate(sp.x, sp.y);
        if (img) {
          const d = sp.radius * 2.1;
          ctx.globalAlpha = (0.78 + pulse * 0.18) * fade;
          ctx.drawImage(img, -d / 2, -d / 2, d, d);
        } else {
          ctx.globalAlpha = (0.32 + pulse * 0.12) * fade;
          ctx.fillStyle = sp.color;
          ctx.beginPath(); ctx.ellipse(0, 0, sp.radius, sp.radius * 0.62, 0, 0, TAU); ctx.fill();
        }
        ctx.restore();
        continue;
      }

      const r = SPIKE_DRAW_R;
      const img = groundSprites.nails;
      ctx.save();
      ctx.translate(sp.x, sp.y);
      ctx.rotate(sp.spin);
      ctx.globalAlpha = 0.95 * fade;

      if (img) {
        const d = r * 2.6;
        if (sp.hit > 0) ctx.globalAlpha = fade; // kurzer Treffer-Blitz
        ctx.drawImage(img, -d / 2, -d / 2, d, d);
      } else {
        // Vektor-Fallback: „Haufen" aus überlappenden Klumpen.
        ctx.fillStyle = "rgba(3, 13, 20, .32)";
        ctx.beginPath(); ctx.ellipse(1, 3, r * 0.95, r * 0.5, 0, 0, TAU); ctx.fill();
        ctx.shadowColor = sp.color; ctx.shadowBlur = 7;
        ctx.fillStyle = sp.hit > 0 ? "#ffffff" : sp.color;
        const lumps = [[0, 0, r], [-r * 0.55, r * 0.2, r * 0.62], [r * 0.55, r * 0.18, r * 0.6], [0, -r * 0.5, r * 0.55]];
        for (const [lx, ly, lr] of lumps) {
          ctx.beginPath(); ctx.arc(lx, ly, lr, 0, TAU); ctx.fill();
        }
        ctx.shadowBlur = 0;
        ctx.strokeStyle = "rgba(7, 19, 30, .65)"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.stroke();
        ctx.fillStyle = "rgba(255, 255, 255, .35)";
        ctx.beginPath(); ctx.arc(0, 0, r * 0.4, 0, TAU); ctx.fill();
      }
      ctx.restore();
    }
  }

  // Projektil-Darstellung je nach Form. Geschosse zeigen in Flugrichtung.
  function drawProjectile(p) {
    const ang = Math.atan2(p.vy, p.vx);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.shadowColor = p.color; ctx.shadowBlur = 8;
    if (p.shape === "bomb") {
      // dunkle Bombe mit farbiger Kontur + glühender Zünder
      ctx.rotate(p.x * 0 + state.gameTime * 6); // leichtes Trudeln
      ctx.fillStyle = "#16100a"; ctx.strokeStyle = p.color; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, p.radius + 2, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffd166";
      ctx.beginPath(); ctx.arc(0, -(p.radius + 3), 1.8, 0, TAU); ctx.fill();
    } else if (p.shape === "blade") {
      // rotierende Klinge (vierzackig)
      ctx.rotate(state.gameTime * 14);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      for (let s = 0; s < 4; s += 1) {
        const a = (TAU * s) / 4;
        ctx.lineTo(Math.cos(a) * (p.radius + 4), Math.sin(a) * (p.radius + 4));
        ctx.lineTo(Math.cos(a + 0.4) * 2, Math.sin(a + 0.4) * 2);
      }
      ctx.closePath(); ctx.fill();
    } else if (p.shape === "dart" || p.shape === "spear") {
      // länglicher Pfeil/Speer in Flugrichtung
      ctx.rotate(ang);
      const len = p.shape === "spear" ? 11 : 9;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(len, 0); ctx.lineTo(-len * 0.5, p.radius * 0.7);
      ctx.lineTo(-len * 0.5, -p.radius * 0.7); ctx.closePath(); ctx.fill();
    } else if (p.shape === "flask") {
      // Alchemie-Fläschchen: rundlicher Tropfen
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, p.radius + 1, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.5)";
      ctx.beginPath(); ctx.arc(-1.5, -1.5, (p.radius + 1) * 0.4, 0, TAU); ctx.fill();
    } else if (p.shape === "frost") {
      // Frost-Kristall: kleiner Stern
      ctx.rotate(state.gameTime * 4);
      ctx.strokeStyle = p.color; ctx.lineWidth = 2.4; ctx.lineCap = "round";
      for (let s = 0; s < 3; s += 1) {
        const a = (Math.PI * s) / 3;
        ctx.beginPath();
        ctx.moveTo(-Math.cos(a) * (p.radius + 2), -Math.sin(a) * (p.radius + 2));
        ctx.lineTo(Math.cos(a) * (p.radius + 2), Math.sin(a) * (p.radius + 2));
        ctx.stroke();
      }
    } else {
      // Standard: leuchtender Punkt
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(0, 0, p.radius, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();

    // Beim Platzieren: die komplette Sperrzone (Straße + Standfuß-Abstand)
    // rot einfärben — man sieht sofort, wo gebaut werden darf.
    if (state.selectedShop) {
      ctx.save();
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      roundedPath();
      ctx.strokeStyle = "rgba(255, 84, 108, .10)";
      ctx.lineWidth = (ROAD_HALF + TOWER_FOOT) * 2;
      ctx.stroke();
      ctx.restore();
    }

    drawSpikes();
    for (const tower of state.towers) drawTower(tower);
    if (state.hero) drawHero(state.hero);
    for (const p of state.projectiles) drawProjectile(p);
    for (const enemy of state.enemies) drawEnemy(enemy);

    if (state.selectedShop && state.hover) {
      const valid = validPlacement(state.hover.x, state.hover.y);
      if (state.selectedKind === "hero") {
        drawHero({ heroKey: state.selectedShop, x: state.hover.x, y: state.hover.y, level: 1, pulse: 0, angle: -Math.PI / 2, abilityActive: 0 }, true, valid);
      } else {
        drawTower({ type: state.selectedShop, x: state.hover.x, y: state.hover.y,
          paths: { a: 0, b: 0, c: 0 }, pulse: 0, angle: -Math.PI / 2 }, true, valid);
      }
    }

    for (const particle of state.particles) {
      ctx.save();
      ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath(); ctx.arc(particle.x, particle.y, particle.size, 0, TAU); ctx.fill();
      ctx.restore();
    }
    drawEffects();

    if (state.paused && state.started) {
      ctx.fillStyle = "rgba(3, 12, 19, .58)"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#f4fbff"; ctx.textAlign = "center"; ctx.font = "800 34px Syne";
      ctx.fillText("PAUSE", W / 2, H / 2 - 6);
      ctx.fillStyle = "#7f9db1"; ctx.font = "600 13px DM Sans";
      ctx.fillText("Tippe auf Pause, um weiterzuspielen", W / 2, H / 2 + 24);
    }
  }

  function updateShop() {
    const over = state.phase === "over" || state.phase === "victory";
    ui.shop.querySelectorAll(".tower-card[data-tower]").forEach(button => {
      const key = button.dataset.tower;
      button.classList.toggle("active", state.selectedKind === "tower" && state.selectedShop === key);
      button.disabled = !state.started || state.credits < TOWERS[key].cost || over;
    });
    const heroBtn = ui.heroShop.querySelector(".tower-card[data-hero]");
    if (heroBtn) {
      heroBtn.classList.toggle("active", state.selectedKind === "hero");
      heroBtn.disabled = !state.started || over || state.heroPlaced || state.credits < HERO_PLACE_COST;
    }
  }

  function updateHUD(force = false) {
    if (!force && state.hudClock < 0.08) return;
    state.hudClock = 0;
    ui.lives.textContent = state.lives;
    ui.credits.textContent = state.credits;
    ui.wave.textContent = state.endless ? `${state.wave} / ∞` : `${state.wave} / ${state.maxWaves}`;
    ui.pause.textContent = state.paused ? "▶" : "Ⅱ";
    ui.speed.textContent = `${state.speed}×`;
    ui.auto.classList.toggle("active", state.autoWave);

    const canStart = state.started && state.phase === "between" && !state.paused;
    ui.startWave.disabled = !canStart;
    if (state.phase === "wave") {
      ui.startWaveLabel.textContent = `Welle ${state.wave} läuft`;
    } else if (state.autoWave && state.autoTimer > 0) {
      ui.startWaveLabel.textContent = `Sofort starten (${Math.ceil(state.autoTimer)}s)`;
    } else {
      ui.startWaveLabel.textContent = `Welle ${state.wave + 1} starten`;
    }

    ui.itemDock.querySelectorAll(".dock-icon[data-item]").forEach(btn => {
      const key = btn.dataset.item;
      btn.disabled = state.phase !== "wave" || state.paused || !state.runItems[key];
    });
    const abBtn = ui.itemDock.querySelector(".dock-icon[data-ability]");
    if (abBtn && state.hero) {
      const def = HEROES[state.hero.heroKey].ability;
      const cd = state.hero.ability;
      const locked = state.hero.level < (def.level || 1);
      abBtn.disabled = state.phase !== "wave" || state.paused || cd > 0 || locked;
      abBtn.closest(".dock-cell").classList.toggle("locked", locked);
      const sub = abBtn.querySelector(".ab-sub");
      if (sub) sub.textContent = locked ? `Lv${def.level || 1}` : cd > 0 ? `${Math.ceil(cd)}s` : (state.hero.abilityActive > 0 ? "aktiv" : "bereit");
    }

    updateShop();
    if (state.selectedTower) {
      // Buttons & Gründe live aktualisieren (Geld ändert sich während der Welle),
      // ohne das Popover neu zu positionieren oder das DOM neu aufzubauen.
      ui.pathList.querySelectorAll(".path-upgrade").forEach(btn => {
        const path = btn.dataset.path;
        const tower = state.selectedTower;
        const next = TOWERS[tower.type].paths[path].tiers[tower.paths[path]];
        if (!next) return;
        const missing = next.cost - state.credits;
        btn.disabled = missing > 0 || !canUpgradePath(tower, path);
        const costEl = ui.pathList.querySelector(`.path-cost[data-cost="${path}"]`);
        if (costEl) costEl.classList.toggle("broke", missing > 0);
      });
      // Fähigkeits-Button live halten (Cooldown läuft sichtbar herunter).
      if (!ui.ability.classList.contains("hidden")) {
        const tower = state.selectedTower;
        const stats = towerStats(tower);
        const ab = stats.ability;
        if (ab) {
          const cd = tower.abilityCd || 0;
          const active = tower.overdriveUntil > state.gameTime;
          ui.ability.disabled = cd > 0 || state.phase !== "wave" || state.paused;
          ui.ability.textContent = active ? `★ ${ab.name} · AKTIV`
            : cd > 0 ? `★ ${ab.name} · ${Math.ceil(cd)}s`
            : `★ ${ab.name} · bereit`;
        }
      }
    }
    // Helden-Popover laufend aktualisieren (XP/Cooldown ändern sich live).
    if (state.heroSelected && state.hero) updateHeroSelection();
    else if (state.heroSelected && !state.hero) hideHeroPopover();
  }

  // ── Canvas-Skalierung: festes Feld, in den Rahmen einskaliert (Letterbox) ────
  // Das logische Spielfeld bleibt IMMER 960×600. Wir berechnen den größtmöglichen
  // Maßstab, bei dem das Feld komplett in den Rahmen passt, und setzen die CSS-
  // Größe entsprechend. So ist die Map auf jedem Gerät pixelgenau gleich – kein
  // Unterschied zwischen PC und iPad mehr.
  function resizeCanvas() {
    if (state.screen !== "game") return;
    const frame = document.getElementById("canvasFrame");
    const avail = frame.getBoundingClientRect();
    if (avail.width < 10 || avail.height < 10) return;

    const scale = Math.min(avail.width / W, avail.height / H);
    // CSS-Höhe aus der gerundeten Breite ableiten, damit das Seitenverhältnis
    // exakt 960:600 bleibt (sonst weicht es durch zweifaches Runden minimal ab).
    const cssW = Math.round(W * scale);
    const cssH = Math.round(cssW * (H / W));

    // Backing-Buffer in ECHTEN Bildschirmpixeln (Anzeigegröße × DPR), damit nichts
    // hochskaliert/verpixelt wird. Die Spiel-Logik rechnet weiter in 960×600 –
    // dafür skalieren wir den Kontext (logisch → Gerätepixel).
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const k = (cssW * dpr) / W; // Gerätepixel pro logischer Einheit
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (state.selectedTower) positionPopover(state.selectedTower);
  }

  // Bildschirm-Koordinaten → logische Feld-Koordinaten (960×600). Nutzt die
  // tatsächliche CSS-Größe des Canvas, daher unabhängig vom Maßstab korrekt.
  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width * W,
      y: (event.clientY - rect.top) / rect.height * H
    };
  }

  // ── Events ──────────────────────────────────────────────────────────────────
  canvas.addEventListener("pointermove", event => {
    if (!state.selectedShop) return;
    state.hover = canvasPoint(event);
  });
  canvas.addEventListener("pointerleave", () => { state.hover = null; });
  canvas.addEventListener("pointerdown", event => {
    if (!state.started || state.paused) return;
    const point = canvasPoint(event);
    if (state.selectedShop) placeTower(point.x, point.y);
    else selectTowerAt(point.x, point.y);
  });
  canvas.addEventListener("contextmenu", event => { event.preventDefault(); cancelPlacement(); });

  ui.startWave.addEventListener("click", startWave);
  ui.pause.addEventListener("click", () => {
    if (!state.started || state.phase === "over" || state.phase === "victory") return;
    state.paused = !state.paused; state.lastTime = performance.now(); updateHUD(true);
  });
  ui.speed.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 3 : 1; updateHUD(true);
  });
  ui.auto.addEventListener("click", () => {
    state.autoWave = !state.autoWave; save.autoWave = state.autoWave; persist();
    if (!state.autoWave) state.autoTimer = 0;
    playSound("place"); updateHUD(true);
  });
  ui.settingsBtn.addEventListener("click", openSettings);
  ui.closeSettings.addEventListener("click", closeSettings);
  ui.settingsOkay.addEventListener("click", closeSettings);
  ui.closeInfo.addEventListener("click", closeTowerInfo);
  ui.infoOkay.addEventListener("click", closeTowerInfo);
  ui.infoModal.addEventListener("click", e => { if (e.target === ui.infoModal) closeTowerInfo(); });
  ui.soundToggle.addEventListener("click", () => {
    state.sound = !state.sound; save.sound = state.sound; persist();
    if (state.sound) playSound("place"); syncSettingsUI(); updateHUD(true);
  });
  ui.volumeSlider.addEventListener("input", () => {
    state.volume = Number(ui.volumeSlider.value); save.volume = state.volume; persist();
  });
  ui.volumeSlider.addEventListener("change", () => playSound("pop"));
  ui.popClose.addEventListener("click", () => { state.selectedTower = null; hidePopover(); });
  ui.popInfo.addEventListener("click", () => { if (state.selectedTower) openTowerInfo(state.selectedTower.type); });
  ui.sell.addEventListener("click", sellSelected);
  ui.target.addEventListener("click", cycleTarget);
  ui.ability.addEventListener("click", () => activateTowerAbility(state.selectedTower));
  // Upgrade-Tabelle (Gesamtübersicht)
  ui.openTable.addEventListener("click", openUpgradeTable);
  ui.closeTable.addEventListener("click", closeUpgradeTable);
  ui.tableOkay.addEventListener("click", closeUpgradeTable);
  ui.tableModal.addEventListener("click", e => { if (e.target === ui.tableModal) closeUpgradeTable(); });
  // Helden-Popover
  ui.heroSelClose.addEventListener("click", hideHeroPopover);
  ui.heroSelInfo.addEventListener("click", () => { if (state.hero) openHeroInfo(state.hero.heroKey); });
  ui.heroSelSell.addEventListener("click", sellHero);
  ui.leave.addEventListener("click", () => {
    if (!confirm("Mission wirklich aufgeben? Der Fortschritt dieser Runde geht verloren.")) return;
    closeSettings();
    state.started = false;
    hidePopover();
    showScreen("menu");
    renderMapGrid();
  });
  ui.restart.addEventListener("click", () => {
    ui.endModal.classList.remove("show");
    state.started = false;
    showScreen("menu");
    renderMapGrid();
  });
  ui.endless.addEventListener("click", continueEndless);

  ui.launchBtn.addEventListener("click", startMission);
  ui.openShop.addEventListener("click", () => { renderShop(); showScreen("shop"); });
  ui.closeShop.addEventListener("click", () => { renderMapGrid(); showScreen("menu"); });

  ui.difficultyGrid.querySelectorAll(".difficulty-option").forEach(button => {
    button.addEventListener("click", () => {
      state.difficulty = button.dataset.difficulty;
      ui.difficultyGrid.querySelectorAll(".difficulty-option").forEach(i => i.classList.toggle("active", i === button));
      playSound("place");
    });
  });

  window.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (ui.tableModal.classList.contains("show")) closeUpgradeTable();
      else if (ui.infoModal.classList.contains("show")) closeTowerInfo();
      else if (ui.settingsModal.classList.contains("show")) closeSettings();
      else if (state.selectedTower) { state.selectedTower = null; hidePopover(); }
      else if (state.heroSelected) hideHeroPopover();
      else cancelPlacement();
      return;
    }
    if (state.screen !== "game" || !state.started) return;
    if (event.code === "Space") { event.preventDefault(); startWave(); return; }
    if (event.key === "h" || event.key === "H") chooseHero();
    // Taste F: aktive Fähigkeit des ausgewählten Turms zünden.
    if ((event.key === "f" || event.key === "F") && state.selectedTower) activateTowerAbility(state.selectedTower);
    // (Zifferntasten zum Turmwählen entfernt – im Shop gibt es keine Nummern mehr.)
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (state.started && state.screen === "game" && state.phase !== "over" && state.phase !== "victory") {
        state.paused = true; updateHUD(true);
      }
    } else if (state.screen === "game") {
      // Beim Zurückkehren in den Tab das Canvas neu vermessen – während der Tab
      // versteckt war, konnte der Rahmen 0px groß gewesen sein, was das Format
      // zerschossen hat. Mehrfach über zwei Frames, bis Layout sicher steht.
      requestAnimationFrame(() => { resizeCanvas(); requestAnimationFrame(resizeCanvas); });
    }
    state.lastTime = performance.now();
  });

  // Resize per rAF entprellen, damit wir nach dem Layout messen (nicht währenddessen).
  let resizePending = false;
  function scheduleResize() {
    if (resizePending) return;
    resizePending = true;
    requestAnimationFrame(() => { resizePending = false; resizeCanvas(); });
  }
  window.addEventListener("resize", scheduleResize);
  window.addEventListener("orientationchange", () => requestAnimationFrame(scheduleResize));
  // ResizeObserver fängt auch Layout-Änderungen ab, die kein window.resize auslösen
  // (z.B. Panel-Reflow, Adressleiste auf Mobil ein/ausblenden).
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => scheduleResize());
    const frame = document.getElementById("canvasFrame");
    if (frame) ro.observe(frame);
  }

  // ── Doppeltipp-Zoom hart unterbinden (iOS/Safari ignorieren touch-action) ────
  // 1) Doppeltipp: zweiter Tap innerhalb 350ms → preventDefault blockiert Zoom.
  let lastTouchEnd = 0;
  document.addEventListener("touchend", event => {
    const now = Date.now();
    if (now - lastTouchEnd <= 350) event.preventDefault();
    lastTouchEnd = now;
  }, { passive: false });
  // 2) Doppelklick/Gesture (Desktop + iOS Pinch-Gesten) ebenfalls abfangen.
  document.addEventListener("dblclick", event => event.preventDefault(), { passive: false });
  document.addEventListener("gesturestart", event => event.preventDefault(), { passive: false });

  function loop(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - state.lastTime) / 1000));
    state.lastTime = now;
    const dt = rawDt * state.speed;
    state.hudClock += rawDt;
    if (state.bannerTimer > 0) {
      state.bannerTimer -= rawDt;
      if (state.bannerTimer <= 0) ui.roundBanner.classList.remove("show");
    }
    update(dt);
    if (state.screen === "game") { draw(); updateHUD(); }
    requestAnimationFrame(loop);
  }

  // ── Boot ─────────────────────────────────────────────────────────────────────
  loadAssets();
  applyTheme(save.theme);
  createShop();
  renderWallet();
  renderMapGrid();
  updateLaunch();
  showScreen("menu");

  // Test-Hook (nur mit ?sktest=1): erlaubt automatisierte Smoke-Tests, indem
  // Spielzustand & Kernfunktionen gezielt freigegeben werden. Kein Effekt im
  // normalen Spielbetrieb.
  if (typeof location !== "undefined" && /[?&]sktest=1/.test(location.search)) {
    window.__sk = {
      state, startMission, startWave, placeTower, chooseTower,
      TOWERS, TDATA, ENEMIES, towerStats, pathUpgradeCost, canUpgradePath,
      upgradePath, damageEnemy, createEnemy, activateTowerAbility, buildWave
    };
  }

  requestAnimationFrame(loop);
})();
