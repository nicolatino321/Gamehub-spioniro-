(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const W = 960;
  const H = 600;
  const TAU = Math.PI * 2;

  const ui = {
    lives: document.getElementById("livesValue"),
    credits: document.getElementById("creditsValue"),
    wave: document.getElementById("waveValue"),
    popped: document.getElementById("poppedValue"),
    best: document.getElementById("bestValue"),
    progress: document.getElementById("missionProgress"),
    shop: document.getElementById("towerShop"),
    selection: document.getElementById("selectionCard"),
    selectedIcon: document.getElementById("selectedIcon"),
    selectedName: document.getElementById("selectedName"),
    selectedLevel: document.getElementById("selectedLevel"),
    selectedDescription: document.getElementById("selectedDescription"),
    selectedDamage: document.getElementById("selectedDamage"),
    selectedRange: document.getElementById("selectedRange"),
    selectedRate: document.getElementById("selectedRate"),
    target: document.getElementById("targetBtn"),
    upgrade: document.getElementById("upgradeBtn"),
    sell: document.getElementById("sellBtn"),
    startWave: document.getElementById("startWaveBtn"),
    startWaveLabel: document.getElementById("startWaveLabel"),
    pause: document.getElementById("pauseBtn"),
    speed: document.getElementById("speedBtn"),
    sound: document.getElementById("soundBtn"),
    help: document.getElementById("helpBtn"),
    startModal: document.getElementById("startModal"),
    helpModal: document.getElementById("helpModal"),
    endModal: document.getElementById("endModal"),
    begin: document.getElementById("beginBtn"),
    closeHelp: document.getElementById("closeHelpBtn"),
    helpOkay: document.getElementById("helpOkayBtn"),
    restart: document.getElementById("restartBtn"),
    endless: document.getElementById("endlessBtn"),
    difficultyPill: document.getElementById("difficultyPill"),
    roundBanner: document.getElementById("roundBanner"),
    placementHint: document.getElementById("placementHint"),
    nova: document.getElementById("novaBtn"),
    stasis: document.getElementById("stasisBtn"),
    novaCooldown: document.getElementById("novaCooldown"),
    stasisCooldown: document.getElementById("stasisCooldown"),
    toast: document.getElementById("toast"),
    endEmblem: document.getElementById("endEmblem"),
    endEyebrow: document.getElementById("endEyebrow"),
    endTitle: document.getElementById("endTitle"),
    endText: document.getElementById("endText"),
    resultWave: document.getElementById("resultWave"),
    resultPopped: document.getElementById("resultPopped"),
    resultBest: document.getElementById("resultBest")
  };

  const PATH = [
    [-45, 114], [150, 114], [150, 265], [350, 265], [350, 105],
    [570, 105], [570, 420], [760, 420], [760, 220], [1005, 220]
  ];

  const pathSegments = [];
  let pathLength = 0;
  for (let i = 0; i < PATH.length - 1; i += 1) {
    const a = PATH[i];
    const b = PATH[i + 1];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    pathSegments.push({ a, b, length, start: pathLength });
    pathLength += length;
  }

  const TOWERS = {
    comet: {
      name: "Komet",
      glyph: "K",
      color: "#62f5bd",
      cost: 120,
      damage: 1.5,
      range: 118,
      rate: 0.52,
      projectileSpeed: 430,
      description: "Schneller Allrounder mit hoher Feuerrate."
    },
    frost: {
      name: "Frostkern",
      glyph: "F",
      color: "#65c7ff",
      cost: 180,
      damage: 1,
      range: 108,
      rate: 0.82,
      projectileSpeed: 350,
      slow: 0.56,
      description: "Verlangsamt Ziele und kontrolliert enge Kurven."
    },
    arc: {
      name: "Lichtbogen",
      glyph: "A",
      color: "#ab7cff",
      cost: 285,
      damage: 2.2,
      range: 112,
      rate: 1.05,
      chain: 3,
      description: "Springt auf mehrere Luftkapseln über."
    },
    mortar: {
      name: "Meteor",
      glyph: "M",
      color: "#ff9e64",
      cost: 370,
      damage: 7,
      range: 150,
      rate: 1.65,
      projectileSpeed: 250,
      splash: 52,
      description: "Schwere Geschosse mit Flächenschaden."
    },
    prism: {
      name: "Prisma",
      glyph: "P",
      color: "#ff6fae",
      cost: 525,
      damage: 0.75,
      range: 135,
      rate: 0.13,
      beam: true,
      description: "Ein fokussierter Strahl für starke Einzelziele."
    },
    relay: {
      name: "Relais",
      glyph: "R",
      color: "#ffd166",
      cost: 310,
      damage: 0,
      range: 105,
      rate: 0,
      support: true,
      description: "Beschleunigt alle Türme in seiner Reichweite."
    }
  };

  const ENEMIES = {
    breeze: { color: "#5df0a8", hp: 1, speed: 57, reward: 7, radius: 14, name: "Brise" },
    flare: { color: "#ffb24d", hp: 3.4, speed: 79, reward: 10, radius: 14, name: "Flitzer" },
    plum: { color: "#a873ff", hp: 9, speed: 45, reward: 15, radius: 17, name: "Panzerkapsel" },
    shield: { color: "#55d9ff", hp: 15, shield: 7, speed: 51, reward: 22, radius: 18, name: "Schildträger" },
    ember: { color: "#ff5e72", hp: 32, speed: 61, reward: 32, radius: 19, name: "Glutkern" },
    boss: { color: "#ffcf57", hp: 185, shield: 45, speed: 30, reward: 230, radius: 29, leak: 10, name: "Sturmkoloss" }
  };

  const DIFFICULTIES = {
    easy: { label: "Entspannt", lives: 75, credits: 780, hp: 0.82, speed: 0.94, reward: 1.1 },
    normal: { label: "Normal", lives: 50, credits: 650, hp: 1, speed: 1, reward: 1 },
    hard: { label: "Veteran", lives: 35, credits: 560, hp: 1.23, speed: 1.08, reward: 0.92 }
  };

  const state = {
    started: false,
    phase: "menu",
    difficulty: "normal",
    lives: 50,
    credits: 650,
    wave: 0,
    maxWaves: 30,
    endless: false,
    popped: 0,
    best: Number(localStorage.getItem("skywardDefenseBest") || 0),
    towers: [],
    enemies: [],
    projectiles: [],
    particles: [],
    effects: [],
    selectedShop: null,
    selectedTower: null,
    hover: null,
    queue: [],
    spawnClock: 0,
    gameTime: 0,
    speed: 1,
    paused: false,
    sound: localStorage.getItem("skywardDefenseSound") !== "off",
    ability: { nova: 0, stasis: 0 },
    lastTime: performance.now(),
    hudClock: 0,
    bannerTimer: 0
  };

  let audioContext = null;
  let toastTimer = null;
  let towerId = 0;
  let enemyId = 0;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function pathPoint(progress) {
    const d = clamp(progress, 0, pathLength);
    for (const segment of pathSegments) {
      if (d <= segment.start + segment.length) {
        const t = (d - segment.start) / segment.length;
        return {
          x: lerp(segment.a[0], segment.b[0], t),
          y: lerp(segment.a[1], segment.b[1], t)
        };
      }
    }
    return { x: PATH[PATH.length - 1][0], y: PATH[PATH.length - 1][1] };
  }

  function pointSegmentDistance(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const denominator = dx * dx + dy * dy;
    const t = denominator ? clamp(((px - ax) * dx + (py - ay) * dy) / denominator, 0, 1) : 0;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function distanceToPath(x, y) {
    let nearest = Infinity;
    for (const segment of pathSegments) {
      nearest = Math.min(nearest, pointSegmentDistance(
        x, y, segment.a[0], segment.a[1], segment.b[0], segment.b[1]
      ));
    }
    return nearest;
  }

  function playSound(kind) {
    if (!state.sound) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      const osc = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const now = audioContext.currentTime;
      const sounds = {
        place: [330, 520, 0.09, "sine"],
        shot: [240, 180, 0.035, "square"],
        pop: [560, 230, 0.045, "sine"],
        upgrade: [420, 760, 0.13, "triangle"],
        ability: [180, 680, 0.28, "sawtooth"],
        leak: [180, 85, 0.18, "sawtooth"],
        wave: [350, 600, 0.16, "triangle"]
      };
      const config = sounds[kind] || sounds.shot;
      osc.type = config[3];
      osc.frequency.setValueAtTime(config[0], now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, config[1]), now + config[2]);
      gain.gain.setValueAtTime(kind === "shot" || kind === "pop" ? 0.018 : 0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + config[2]);
      osc.connect(gain).connect(audioContext.destination);
      osc.start(now);
      osc.stop(now + config[2]);
    } catch (_) {
      state.sound = false;
    }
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

  function createShop() {
    ui.shop.innerHTML = "";
    Object.entries(TOWERS).forEach(([key, tower], index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "tower-card";
      button.dataset.tower = key;
      button.style.setProperty("--tower-color", tower.color);
      button.innerHTML = `
        <span class="key">${index + 1}</span>
        <span class="tower-icon">${tower.glyph}</span>
        <strong>${tower.name}</strong>
        <small>${tower.description}</small>
        <span class="tower-price">◇ ${tower.cost}</span>
      `;
      button.addEventListener("click", () => chooseTower(key));
      ui.shop.appendChild(button);
    });
  }

  function chooseTower(key) {
    if (!state.started || state.phase === "over" || state.phase === "victory") return;
    const config = TOWERS[key];
    if (state.credits < config.cost) {
      showToast("Nicht genug Credits");
      return;
    }
    if (state.selectedShop === key) {
      cancelPlacement();
      return;
    }
    state.selectedShop = key;
    state.selectedTower = null;
    ui.selection.classList.add("hidden");
    ui.placementHint.classList.add("show");
    updateShop();
  }

  function cancelPlacement() {
    state.selectedShop = null;
    state.hover = null;
    ui.placementHint.classList.remove("show");
    updateShop();
  }

  function validPlacement(x, y) {
    if (x < 32 || x > W - 32 || y < 32 || y > H - 32) return false;
    if (distanceToPath(x, y) < 58) return false;
    return !state.towers.some(tower => Math.hypot(tower.x - x, tower.y - y) < 58);
  }

  function placeTower(x, y) {
    if (!state.selectedShop) return;
    const config = TOWERS[state.selectedShop];
    if (!validPlacement(x, y)) {
      showToast("Hier ist kein Platz");
      return;
    }
    if (state.credits < config.cost) {
      showToast("Nicht genug Credits");
      cancelPlacement();
      return;
    }
    const tower = {
      id: ++towerId,
      type: state.selectedShop,
      x,
      y,
      level: 1,
      cooldown: Math.random() * 0.15,
      targetMode: "first",
      invested: config.cost,
      angle: -Math.PI / 2,
      pulse: 0
    };
    state.towers.push(tower);
    state.credits -= config.cost;
    state.selectedShop = null;
    state.selectedTower = tower;
    ui.placementHint.classList.remove("show");
    playSound("place");
    burst(x, y, config.color, 12, 80);
    updateSelection();
    updateHUD(true);
  }

  function towerStats(tower) {
    const base = TOWERS[tower.type];
    const level = tower.level - 1;
    let rate = base.rate ? base.rate * (1 - level * 0.13) : 0;
    if (!base.support && rate) {
      let relayBoost = 0;
      for (const other of state.towers) {
        if (other.type !== "relay" || other === tower) continue;
        const relayRange = towerStatsRaw(other).range;
        if (Math.hypot(other.x - tower.x, other.y - tower.y) <= relayRange) {
          relayBoost += 0.14 + (other.level - 1) * 0.04;
        }
      }
      rate *= Math.max(0.55, 1 - relayBoost);
    }
    return {
      damage: base.damage * (1 + level * 0.58),
      range: base.range * (1 + level * 0.09),
      rate,
      chain: base.chain ? base.chain + level : 0,
      splash: base.splash ? base.splash * (1 + level * 0.12) : 0,
      slow: base.slow ? Math.max(0.38, base.slow - level * 0.06) : 0
    };
  }

  function towerStatsRaw(tower) {
    const base = TOWERS[tower.type];
    const level = tower.level - 1;
    return {
      range: base.range * (1 + level * 0.09)
    };
  }

  function upgradeCost(tower) {
    const base = TOWERS[tower.type].cost;
    return Math.round(base * (0.7 + tower.level * 0.55) / 5) * 5;
  }

  function sellValue(tower) {
    return Math.round(tower.invested * 0.7);
  }

  function updateSelection() {
    const tower = state.selectedTower;
    if (!tower || !state.towers.includes(tower)) {
      ui.selection.classList.add("hidden");
      state.selectedTower = null;
      return;
    }
    const config = TOWERS[tower.type];
    const stats = towerStats(tower);
    const targets = { first: "Erstes", strong: "Stärkstes", near: "Nächstes" };
    ui.selection.classList.remove("hidden");
    ui.selectedIcon.textContent = config.glyph;
    ui.selectedIcon.style.color = config.color;
    ui.selectedIcon.style.background = `${config.color}18`;
    ui.selectedName.textContent = config.name;
    ui.selectedLevel.textContent = `Stufe ${tower.level}`;
    ui.selectedDescription.textContent = config.description;
    ui.selectedDamage.textContent = config.support ? "Support" : stats.damage.toFixed(1);
    ui.selectedRange.textContent = Math.round(stats.range);
    ui.selectedRate.textContent = config.support ? `+${Math.round((0.14 + (tower.level - 1) * 0.04) * 100)}%` : `${(1 / stats.rate).toFixed(1)}/s`;
    ui.target.textContent = config.support ? "Unterstützt nahe Türme" : `Ziel: ${targets[tower.targetMode]}`;
    ui.target.disabled = config.support;
    const maxed = tower.level >= 3;
    const cost = upgradeCost(tower);
    ui.upgrade.textContent = maxed ? "Maximale Stufe" : `Upgrade · ◇ ${cost}`;
    ui.upgrade.disabled = maxed || state.credits < cost;
    ui.sell.textContent = `Verkaufen · ◇ ${sellValue(tower)}`;
  }

  function selectTowerAt(x, y) {
    let found = null;
    let nearest = 34;
    for (const tower of state.towers) {
      const d = Math.hypot(tower.x - x, tower.y - y);
      if (d < nearest) {
        nearest = d;
        found = tower;
      }
    }
    state.selectedTower = found;
    updateSelection();
  }

  function upgradeSelected() {
    const tower = state.selectedTower;
    if (!tower || tower.level >= 3) return;
    const cost = upgradeCost(tower);
    if (state.credits < cost) {
      showToast("Nicht genug Credits");
      return;
    }
    state.credits -= cost;
    tower.invested += cost;
    tower.level += 1;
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
    state.towers = state.towers.filter(item => item !== tower);
    burst(tower.x, tower.y, TOWERS[tower.type].color, 10, 70);
    state.selectedTower = null;
    updateSelection();
    updateHUD(true);
  }

  function cycleTarget() {
    const tower = state.selectedTower;
    if (!tower || TOWERS[tower.type].support) return;
    const modes = ["first", "strong", "near"];
    tower.targetMode = modes[(modes.indexOf(tower.targetMode) + 1) % modes.length];
    updateSelection();
  }

  function buildWave(wave) {
    const queue = [];
    let at = 0;
    const add = (type, count, interval) => {
      for (let i = 0; i < count; i += 1) {
        queue.push({ type, at });
        at += interval;
      }
      at += 0.5;
    };

    add("breeze", 6 + Math.floor(wave * 1.45), Math.max(0.28, 0.72 - wave * 0.012));
    if (wave >= 3) add("flare", 2 + Math.floor(wave * 0.62), Math.max(0.25, 0.66 - wave * 0.009));
    if (wave >= 6) add("plum", 1 + Math.floor(wave * 0.35), 0.78);
    if (wave >= 10) add("shield", 1 + Math.floor((wave - 7) * 0.24), 0.92);
    if (wave >= 16) add("ember", 1 + Math.floor((wave - 14) * 0.17), 1.08);
    if (wave % 10 === 0) add("boss", Math.max(1, Math.floor(wave / 20)), 2.2);

    if (wave > 30) {
      add("ember", Math.floor((wave - 26) * 0.35), 0.62);
      if (wave % 5 === 0) add("boss", 1 + Math.floor((wave - 30) / 15), 1.8);
    }
    return queue;
  }

  function startWave() {
    if (!state.started || state.phase !== "between" || state.paused) return;
    state.wave += 1;
    state.phase = "wave";
    state.queue = buildWave(state.wave);
    state.spawnClock = 0;
    showBanner(state.wave % 10 === 0 ? `BOSSWELLE ${state.wave}` : `WELLE ${state.wave}`);
    playSound("wave");
    updateHUD(true);
  }

  function createEnemy(type) {
    const base = ENEMIES[type];
    const difficulty = DIFFICULTIES[state.difficulty];
    const waveScale = 1 + Math.pow(Math.max(0, state.wave - 1), 1.18) * 0.055;
    const bossScale = type === "boss" ? 1 + Math.max(0, state.wave - 10) * 0.035 : 1;
    const hp = base.hp * waveScale * difficulty.hp * bossScale;
    const shield = (base.shield || 0) * waveScale * difficulty.hp;
    const point = pathPoint(0);
    state.enemies.push({
      id: ++enemyId,
      type,
      x: point.x,
      y: point.y,
      progress: 0,
      hp,
      maxHp: hp,
      shield,
      maxShield: shield,
      speed: base.speed * difficulty.speed * (1 + Math.min(0.32, state.wave * 0.004)),
      reward: Math.round(base.reward * difficulty.reward),
      radius: base.radius,
      leak: base.leak || 1,
      slowFactor: 1,
      slowUntil: 0,
      dead: false,
      wobble: Math.random() * TAU,
      hitFlash: 0
    });
  }

  function chooseTarget(tower, range) {
    const available = state.enemies.filter(enemy =>
      !enemy.dead && Math.hypot(enemy.x - tower.x, enemy.y - tower.y) <= range
    );
    if (!available.length) return null;
    if (tower.targetMode === "strong") {
      available.sort((a, b) => (b.hp + b.shield) - (a.hp + a.shield));
    } else if (tower.targetMode === "near") {
      available.sort((a, b) =>
        Math.hypot(a.x - tower.x, a.y - tower.y) - Math.hypot(b.x - tower.x, b.y - tower.y)
      );
    } else {
      available.sort((a, b) => b.progress - a.progress);
    }
    return available[0];
  }

  function fireTower(tower, target, stats) {
    const config = TOWERS[tower.type];
    tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
    tower.pulse = 0.35;

    if (config.chain) {
      const hit = [target];
      let current = target;
      for (let i = 1; i < stats.chain; i += 1) {
        const next = state.enemies
          .filter(enemy => !enemy.dead && !hit.includes(enemy) && distance(enemy, current) < 82)
          .sort((a, b) => distance(a, current) - distance(b, current))[0];
        if (!next) break;
        hit.push(next);
        current = next;
      }
      const points = [{ x: tower.x, y: tower.y }, ...hit.map(enemy => ({ x: enemy.x, y: enemy.y }))];
      hit.forEach((enemy, index) => damageEnemy(enemy, stats.damage * Math.pow(0.86, index)));
      state.effects.push({ type: "arc", points, color: config.color, life: 0.16, maxLife: 0.16 });
      playSound("shot");
      return;
    }

    if (config.beam) {
      damageEnemy(target, stats.damage);
      state.effects.push({
        type: "beam",
        x1: tower.x,
        y1: tower.y,
        x2: target.x,
        y2: target.y,
        color: config.color,
        life: 0.08,
        maxLife: 0.08
      });
      return;
    }

    state.projectiles.push({
      x: tower.x + Math.cos(tower.angle) * 20,
      y: tower.y + Math.sin(tower.angle) * 20,
      target,
      tx: target.x,
      ty: target.y,
      speed: config.projectileSpeed,
      damage: stats.damage,
      color: config.color,
      radius: config.splash ? 6 : 4,
      splash: stats.splash,
      slow: stats.slow,
      dead: false
    });
    playSound("shot");
  }

  function damageEnemy(enemy, amount, slow = 0) {
    if (!enemy || enemy.dead) return;
    let remaining = amount;
    if (enemy.shield > 0) {
      const absorbed = Math.min(enemy.shield, remaining);
      enemy.shield -= absorbed;
      remaining -= absorbed;
    }
    if (remaining > 0) enemy.hp -= remaining;
    if (slow) {
      enemy.slowFactor = Math.min(enemy.slowFactor, slow);
      enemy.slowUntil = Math.max(enemy.slowUntil, state.gameTime + 2.1);
    }
    enemy.hitFlash = 0.12;
    if (enemy.hp <= 0) destroyEnemy(enemy);
  }

  function destroyEnemy(enemy) {
    if (enemy.dead) return;
    enemy.dead = true;
    state.credits += enemy.reward;
    state.popped += 1;
    state.best = Math.max(state.best, state.popped);
    localStorage.setItem("skywardDefenseBest", String(state.best));
    burst(enemy.x, enemy.y, ENEMIES[enemy.type].color, enemy.type === "boss" ? 30 : 8, enemy.type === "boss" ? 160 : 80);
    playSound("pop");
  }

  function burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * TAU;
      const velocity = speed * (0.35 + Math.random() * 0.65);
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity,
        color,
        size: 2 + Math.random() * 4,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8
      });
    }
  }

  function useAbility(type) {
    if (!state.started || state.phase !== "wave" || state.paused || state.ability[type] > 0) return;
    if (type === "nova") {
      state.enemies.forEach(enemy => damageEnemy(enemy, 8 + state.wave * 0.45));
      state.effects.push({ type: "nova", x: W / 2, y: H / 2, life: 0.75, maxLife: 0.75, color: "#ffd166" });
      state.ability.nova = 28;
      showBanner("NOVA-IMPULS");
    } else {
      state.enemies.forEach(enemy => {
        enemy.slowFactor = 0.32;
        enemy.slowUntil = state.gameTime + 6;
      });
      state.effects.push({ type: "stasis", life: 1.1, maxLife: 1.1, color: "#55d9ff" });
      state.ability.stasis = 34;
      showBanner("STASISFELD");
    }
    playSound("ability");
    updateHUD(true);
  }

  function completeWave() {
    state.phase = "between";
    const bonus = Math.round(32 + state.wave * 3.2);
    state.credits += bonus;
    showBanner(`WELLE GESCHAFFT · +${bonus} CREDITS`);
    if (state.wave === state.maxWaves && !state.endless) {
      state.phase = "victory";
      setTimeout(() => showEnd(true), 900);
    }
    updateHUD(true);
  }

  function showEnd(victory) {
    ui.endEmblem.textContent = victory ? "✦" : "×";
    ui.endEmblem.style.color = victory ? "var(--gold)" : "var(--danger)";
    ui.endEyebrow.textContent = victory ? "Mission erfüllt" : "Mission gescheitert";
    ui.endTitle.textContent = victory ? "Route gesichert" : "Reaktor verloren";
    ui.endText.textContent = victory
      ? "Alle 30 Angriffswellen wurden abgewehrt. Das Verteidigungsnetz hält."
      : "Zu viele Luftkapseln haben den Reaktor erreicht. Passe deine Turmkombination an und versuche es erneut.";
    ui.resultWave.textContent = state.wave;
    ui.resultPopped.textContent = state.popped;
    ui.resultBest.textContent = state.best;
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

  function resetGame() {
    const difficulty = DIFFICULTIES[state.difficulty];
    Object.assign(state, {
      started: true,
      phase: "between",
      lives: difficulty.lives,
      credits: difficulty.credits,
      wave: 0,
      endless: false,
      popped: 0,
      towers: [],
      enemies: [],
      projectiles: [],
      particles: [],
      effects: [],
      selectedShop: null,
      selectedTower: null,
      hover: null,
      queue: [],
      spawnClock: 0,
      gameTime: 0,
      speed: 1,
      paused: false,
      ability: { nova: 0, stasis: 0 }
    });
    ui.startModal.classList.remove("show");
    ui.endModal.classList.remove("show");
    ui.selection.classList.add("hidden");
    ui.placementHint.classList.remove("show");
    updateHUD(true);
    showBanner("VERTEIDIGUNG BEREIT");
  }

  function update(dt) {
    if (!state.started || state.paused || state.phase === "over" || state.phase === "victory") return;
    state.gameTime += dt;
    state.ability.nova = Math.max(0, state.ability.nova - dt);
    state.ability.stasis = Math.max(0, state.ability.stasis - dt);

    if (state.phase === "wave") {
      state.spawnClock += dt;
      while (state.queue.length && state.spawnClock >= state.queue[0].at) {
        createEnemy(state.queue.shift().type);
      }
    }

    for (const enemy of state.enemies) {
      if (enemy.dead) continue;
      if (enemy.slowUntil <= state.gameTime) enemy.slowFactor = 1;
      enemy.progress += enemy.speed * enemy.slowFactor * dt;
      const point = pathPoint(enemy.progress);
      enemy.x = point.x;
      enemy.y = point.y + Math.sin(state.gameTime * 4 + enemy.wobble) * 2.4;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      if (enemy.progress >= pathLength) {
        enemy.dead = true;
        state.lives -= enemy.leak;
        playSound("leak");
        state.effects.push({ type: "leak", x: W - 24, y: 220, life: 0.5, maxLife: 0.5, color: "#ff647c" });
        if (state.lives <= 0) {
          state.lives = 0;
          state.phase = "over";
          setTimeout(() => showEnd(false), 450);
        }
      }
    }
    state.enemies = state.enemies.filter(enemy => !enemy.dead);

    for (const tower of state.towers) {
      tower.pulse = Math.max(0, tower.pulse - dt);
      if (TOWERS[tower.type].support) continue;
      tower.cooldown -= dt;
      if (tower.cooldown <= 0) {
        const stats = towerStats(tower);
        const target = chooseTarget(tower, stats.range);
        if (target) {
          fireTower(tower, target, stats);
          tower.cooldown = stats.rate;
        }
      }
    }

    for (const projectile of state.projectiles) {
      if (projectile.dead) continue;
      if (projectile.target && !projectile.target.dead) {
        projectile.tx = projectile.target.x;
        projectile.ty = projectile.target.y;
      }
      const dx = projectile.tx - projectile.x;
      const dy = projectile.ty - projectile.y;
      const d = Math.hypot(dx, dy);
      const step = projectile.speed * dt;
      if (d <= step + 5) {
        projectile.x = projectile.tx;
        projectile.y = projectile.ty;
        if (projectile.splash) {
          state.enemies.forEach(enemy => {
            if (!enemy.dead && Math.hypot(enemy.x - projectile.x, enemy.y - projectile.y) <= projectile.splash) {
              damageEnemy(enemy, projectile.damage);
            }
          });
          state.effects.push({
            type: "blast",
            x: projectile.x,
            y: projectile.y,
            radius: projectile.splash,
            color: projectile.color,
            life: 0.26,
            maxLife: 0.26
          });
        } else if (projectile.target && !projectile.target.dead) {
          damageEnemy(projectile.target, projectile.damage, projectile.slow);
        }
        projectile.dead = true;
      } else {
        projectile.x += dx / d * step;
        projectile.y += dy / d * step;
      }
    }
    state.projectiles = state.projectiles.filter(projectile => !projectile.dead);

    for (const particle of state.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= Math.pow(0.04, dt);
      particle.vy = particle.vy * Math.pow(0.08, dt) + 18 * dt;
      particle.life -= dt;
    }
    state.particles = state.particles.filter(particle => particle.life > 0);

    for (const effect of state.effects) effect.life -= dt;
    state.effects = state.effects.filter(effect => effect.life > 0);

    if (state.phase === "wave" && !state.queue.length && !state.enemies.length) completeWave();
  }

  function roundedPath() {
    ctx.beginPath();
    ctx.moveTo(PATH[0][0], PATH[0][1]);
    for (let i = 1; i < PATH.length; i += 1) ctx.lineTo(PATH[i][0], PATH[i][1]);
  }

  function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, W, H);
    gradient.addColorStop(0, "#173f50");
    gradient.addColorStop(1, "#102c3c");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = "rgba(164, 231, 239, .045)";
    ctx.lineWidth = 1;
    for (let x = 20; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 20; y < H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    drawIsland(70, 470, 85, 44);
    drawIsland(255, 420, 62, 37);
    drawIsland(460, 520, 105, 48);
    drawIsland(690, 92, 70, 38);
    drawIsland(880, 510, 90, 45);

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    roundedPath();
    ctx.strokeStyle = "rgba(2, 13, 21, .46)";
    ctx.lineWidth = 92;
    ctx.stroke();
    roundedPath();
    ctx.strokeStyle = "#d0ad6b";
    ctx.lineWidth = 78;
    ctx.stroke();
    roundedPath();
    ctx.strokeStyle = "#ebcc88";
    ctx.lineWidth = 61;
    ctx.stroke();
    roundedPath();
    ctx.strokeStyle = "rgba(255,255,255,.16)";
    ctx.setLineDash([5, 15]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    drawPortal(-8, 114, "#62f5bd", "IN");
    drawPortal(948, 220, "#ff647c", "CORE");
  }

  function drawIsland(x, y, rx, ry) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(7, 26, 35, .30)";
    ctx.beginPath();
    ctx.ellipse(4, 8, rx, ry, -0.08, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#1b4c50";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, -0.08, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "rgba(98, 245, 189, .14)";
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let i = 0; i < 5; i += 1) {
      const px = Math.cos(i * 2.1) * rx * 0.62;
      const py = Math.sin(i * 1.7) * ry * 0.58;
      ctx.fillStyle = i % 2 ? "#2d6a62" : "#255c58";
      ctx.beginPath();
      ctx.arc(px, py, 5 + (i % 3), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPortal(x, y, color, label) {
    ctx.save();
    ctx.translate(x, y);
    ctx.shadowColor = color;
    ctx.shadowBlur = 18;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, 27, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(4, 16, 24, .76)";
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, TAU);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.font = "800 8px Syne";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  function drawTower(tower, ghost = false, valid = true) {
    const config = TOWERS[tower.type];
    const stats = towerStats(tower);
    ctx.save();
    ctx.translate(tower.x, tower.y);
    ctx.globalAlpha = ghost ? 0.68 : 1;

    if (ghost || state.selectedTower === tower) {
      ctx.fillStyle = valid ? `${config.color}12` : "rgba(255, 80, 100, .12)";
      ctx.strokeStyle = valid ? `${config.color}65` : "rgba(255, 80, 100, .7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, stats.range, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(3, 13, 20, .34)";
    ctx.beginPath();
    ctx.ellipse(4, 8, 27, 15, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = ghost && !valid ? "#60313a" : "#173244";
    ctx.strokeStyle = ghost && !valid ? "#ff647c" : config.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 23 + tower.pulse * 4, 0, TAU);
    ctx.fill();
    ctx.stroke();

    if (config.support) {
      ctx.rotate(state.gameTime * 0.35);
      ctx.strokeStyle = config.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 1) {
        const angle = i / 6 * TAU;
        const px = Math.cos(angle) * 13;
        const py = Math.sin(angle) * 13;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = config.color;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, TAU);
      ctx.fill();
    } else if (tower.type === "arc") {
      ctx.strokeStyle = config.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-10, 8);
      ctx.lineTo(-2, -8);
      ctx.lineTo(4, 1);
      ctx.lineTo(11, -11);
      ctx.stroke();
    } else if (tower.type === "frost") {
      ctx.strokeStyle = config.color;
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i += 1) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(-13, 0);
        ctx.lineTo(13, 0);
        ctx.stroke();
      }
    } else {
      ctx.rotate(tower.angle);
      ctx.fillStyle = config.color;
      const barrelLength = tower.type === "mortar" ? 20 : 25;
      const barrelWidth = tower.type === "prism" ? 8 : 10;
      ctx.fillRect(3, -barrelWidth / 2, barrelLength, barrelWidth);
      ctx.fillStyle = "#203e4e";
      ctx.beginPath();
      ctx.arc(0, 0, tower.type === "mortar" ? 14 : 12, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = config.color;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    if (!ghost) {
      for (let i = 0; i < tower.level; i += 1) {
        ctx.fillStyle = config.color;
        ctx.beginPath();
        ctx.arc(-8 + i * 8, 31, 2.5, 0, TAU);
        ctx.fill();
      }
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

    ctx.strokeStyle = "rgba(6, 20, 30, .42)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.78);
    ctx.quadraticCurveTo(8, r + 14, -3, r + 22);
    ctx.stroke();

    ctx.shadowColor = config.color;
    ctx.shadowBlur = enemy.type === "boss" ? 18 : 8;
    ctx.fillStyle = enemy.hitFlash > 0 ? "#ffffff" : config.color;
    ctx.beginPath();
    ctx.ellipse(0, -2, r * 0.82, r, 0, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    const shade = ctx.createLinearGradient(-r, -r, r, r);
    shade.addColorStop(0, "rgba(255,255,255,.38)");
    shade.addColorStop(.34, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(3,12,18,.28)");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(0, -2, r * 0.82, r, 0, 0, TAU);
    ctx.fill();

    ctx.fillStyle = config.color;
    ctx.beginPath();
    ctx.moveTo(-4, r * 0.72);
    ctx.lineTo(0, r + 5);
    ctx.lineTo(5, r * 0.72);
    ctx.fill();

    if (enemy.shield > 0) {
      ctx.strokeStyle = `rgba(130, 231, 255, ${0.45 + shieldRatio * 0.45})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, -2, r + 6, -Math.PI / 2, -Math.PI / 2 + TAU * shieldRatio);
      ctx.stroke();
    }

    if (enemy.slowFactor < 1) {
      ctx.fillStyle = "rgba(177, 239, 255, .7)";
      for (let i = 0; i < 3; i += 1) {
        const angle = state.gameTime * 1.6 + i * TAU / 3;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * (r + 7), Math.sin(angle) * (r + 7) - 2, 2.2, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();

    if (enemy.maxHp > 3) {
      const width = Math.max(28, r * 2);
      const x = enemy.x - width / 2;
      const y = enemy.y - r - 12;
      ctx.fillStyle = "rgba(3, 13, 20, .62)";
      ctx.fillRect(x, y, width, 4);
      ctx.fillStyle = healthRatio > .35 ? "#62f5bd" : "#ff647c";
      ctx.fillRect(x, y, width * healthRatio, 4);
    }
  }

  function drawEffects() {
    for (const effect of state.effects) {
      const alpha = clamp(effect.life / effect.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (effect.type === "arc") {
        ctx.strokeStyle = effect.color;
        ctx.shadowColor = effect.color;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 3;
        ctx.beginPath();
        effect.points.forEach((point, index) => {
          const jitterX = index > 0 ? (Math.random() - .5) * 7 : 0;
          const jitterY = index > 0 ? (Math.random() - .5) * 7 : 0;
          if (index === 0) ctx.moveTo(point.x, point.y);
          else ctx.lineTo(point.x + jitterX, point.y + jitterY);
        });
        ctx.stroke();
      } else if (effect.type === "beam") {
        ctx.strokeStyle = effect.color;
        ctx.shadowColor = effect.color;
        ctx.shadowBlur = 15;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(effect.x1, effect.y1);
        ctx.lineTo(effect.x2, effect.y2);
        ctx.stroke();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (effect.type === "blast" || effect.type === "leak") {
        const t = 1 - alpha;
        ctx.strokeStyle = effect.color;
        ctx.lineWidth = 4 * alpha;
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, (effect.radius || 34) * (.35 + t), 0, TAU);
        ctx.stroke();
      } else if (effect.type === "nova") {
        const t = 1 - alpha;
        ctx.fillStyle = `rgba(255, 209, 102, ${alpha * .12})`;
        ctx.beginPath();
        ctx.arc(effect.x, effect.y, 80 + t * 580, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = effect.color;
        ctx.lineWidth = 8 * alpha;
        ctx.stroke();
      } else if (effect.type === "stasis") {
        ctx.fillStyle = `rgba(85, 217, 255, ${alpha * .16})`;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.restore();
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    drawBackground();

    for (const tower of state.towers) drawTower(tower);
    for (const projectile of state.projectiles) {
      ctx.save();
      ctx.fillStyle = projectile.color;
      ctx.shadowColor = projectile.color;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(projectile.x, projectile.y, projectile.radius, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    for (const enemy of state.enemies) drawEnemy(enemy);

    if (state.selectedShop && state.hover) {
      drawTower({
        type: state.selectedShop,
        x: state.hover.x,
        y: state.hover.y,
        level: 1,
        pulse: 0,
        angle: -Math.PI / 2
      }, true, validPlacement(state.hover.x, state.hover.y));
    }

    for (const particle of state.particles) {
      ctx.save();
      ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    drawEffects();

    if (state.paused && state.started) {
      ctx.fillStyle = "rgba(3, 12, 19, .58)";
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#f4fbff";
      ctx.textAlign = "center";
      ctx.font = "800 34px Syne";
      ctx.fillText("PAUSE", W / 2, H / 2 - 6);
      ctx.fillStyle = "#7f9db1";
      ctx.font = "600 13px DM Sans";
      ctx.fillText("Tippe auf Pause, um weiterzuspielen", W / 2, H / 2 + 24);
    }
  }

  function updateShop() {
    ui.shop.querySelectorAll(".tower-card").forEach(button => {
      const key = button.dataset.tower;
      button.classList.toggle("active", state.selectedShop === key);
      button.disabled = !state.started || state.credits < TOWERS[key].cost || state.phase === "over" || state.phase === "victory";
    });
  }

  function updateHUD(force = false) {
    if (!force && state.hudClock < 0.08) return;
    state.hudClock = 0;
    ui.lives.textContent = state.lives;
    ui.credits.textContent = state.credits;
    ui.wave.textContent = state.endless ? `${state.wave} / ∞` : `${state.wave} / ${state.maxWaves}`;
    ui.popped.textContent = state.popped;
    ui.best.textContent = state.best;
    ui.progress.style.width = `${state.endless ? 100 : clamp(state.wave / state.maxWaves * 100, 0, 100)}%`;
    ui.pause.textContent = state.paused ? "▶" : "Ⅱ";
    ui.speed.textContent = `${state.speed}×`;
    ui.sound.classList.toggle("muted", !state.sound);
    ui.sound.textContent = state.sound ? "♪" : "×";

    const canStart = state.started && state.phase === "between" && !state.paused;
    ui.startWave.disabled = !canStart;
    ui.startWaveLabel.textContent = state.phase === "wave"
      ? `Welle ${state.wave} läuft`
      : `Welle ${state.wave + 1} starten`;

    ui.nova.disabled = state.phase !== "wave" || state.ability.nova > 0 || state.paused;
    ui.stasis.disabled = state.phase !== "wave" || state.ability.stasis > 0 || state.paused;
    ui.novaCooldown.style.transform = `scaleX(${state.ability.nova / 28})`;
    ui.stasisCooldown.style.transform = `scaleX(${state.ability.stasis / 34})`;
    ui.nova.querySelector("small").textContent = state.ability.nova > 0 ? `${Math.ceil(state.ability.nova)}s Abklingzeit` : "Flächenschaden";
    ui.stasis.querySelector("small").textContent = state.ability.stasis > 0 ? `${Math.ceil(state.ability.stasis)}s Abklingzeit` : "Alle verlangsamen";

    updateShop();
    if (state.selectedTower) updateSelection();
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / rect.width * W,
      y: (event.clientY - rect.top) / rect.height * H
    };
  }

  canvas.addEventListener("pointermove", event => {
    if (!state.selectedShop) return;
    state.hover = canvasPoint(event);
  });
  canvas.addEventListener("pointerleave", () => {
    state.hover = null;
  });
  canvas.addEventListener("pointerdown", event => {
    if (!state.started || state.paused) return;
    const point = canvasPoint(event);
    if (state.selectedShop) placeTower(point.x, point.y);
    else selectTowerAt(point.x, point.y);
  });
  canvas.addEventListener("contextmenu", event => {
    event.preventDefault();
    cancelPlacement();
  });

  ui.startWave.addEventListener("click", startWave);
  ui.pause.addEventListener("click", () => {
    if (!state.started || state.phase === "over" || state.phase === "victory") return;
    state.paused = !state.paused;
    state.lastTime = performance.now();
    updateHUD(true);
  });
  ui.speed.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 3 : 1;
    updateHUD(true);
  });
  ui.sound.addEventListener("click", () => {
    state.sound = !state.sound;
    localStorage.setItem("skywardDefenseSound", state.sound ? "on" : "off");
    if (state.sound) playSound("place");
    updateHUD(true);
  });
  ui.help.addEventListener("click", () => {
    ui.helpModal.classList.add("show");
    if (state.started) state.paused = true;
    updateHUD(true);
  });
  const closeHelp = () => {
    ui.helpModal.classList.remove("show");
    if (state.started && state.phase !== "over" && state.phase !== "victory") state.paused = false;
    state.lastTime = performance.now();
    updateHUD(true);
  };
  ui.closeHelp.addEventListener("click", closeHelp);
  ui.helpOkay.addEventListener("click", closeHelp);
  ui.upgrade.addEventListener("click", upgradeSelected);
  ui.sell.addEventListener("click", sellSelected);
  ui.target.addEventListener("click", cycleTarget);
  ui.nova.addEventListener("click", () => useAbility("nova"));
  ui.stasis.addEventListener("click", () => useAbility("stasis"));
  ui.begin.addEventListener("click", resetGame);
  ui.restart.addEventListener("click", () => {
    ui.endModal.classList.remove("show");
    ui.startModal.classList.add("show");
  });
  ui.endless.addEventListener("click", continueEndless);

  document.querySelectorAll(".difficulty-option").forEach(button => {
    button.addEventListener("click", () => {
      state.difficulty = button.dataset.difficulty;
      document.querySelectorAll(".difficulty-option").forEach(item => item.classList.toggle("active", item === button));
      ui.difficultyPill.textContent = DIFFICULTIES[state.difficulty].label;
      playSound("place");
    });
  });

  window.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      if (ui.helpModal.classList.contains("show")) closeHelp();
      else cancelPlacement();
      return;
    }
    if (!state.started || ui.startModal.classList.contains("show")) return;
    if (event.code === "Space") {
      event.preventDefault();
      startWave();
      return;
    }
    const index = Number(event.key) - 1;
    const keys = Object.keys(TOWERS);
    if (index >= 0 && index < keys.length) chooseTower(keys[index]);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && state.started && state.phase !== "over" && state.phase !== "victory") {
      state.paused = true;
      updateHUD(true);
    }
    state.lastTime = performance.now();
  });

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
    draw();
    updateHUD();
    requestAnimationFrame(loop);
  }

  createShop();
  updateHUD(true);
  requestAnimationFrame(loop);
})();
