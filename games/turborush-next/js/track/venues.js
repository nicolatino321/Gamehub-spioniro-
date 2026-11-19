/**
 * venues.js – Rennstrecken-Schauplätze für Turbo Rush (reine Daten, Farben 0xRRGGBB).
 *
 * Anders als Evolution keine Landschaftsfahrt: flaches, sanft welliges Gelände
 * rund um einen echten Rundkurs (Auslaufzonen, Kiesbetten, Mauern mit Werbe-
 * tafeln, Fangzäune, Boxengebäude, Checkpoint-Tore). Höhenunterschiede kommen
 * aus dem Streckenprofil (Kuppen, Senken, Steilkurven), das Gelände folgt.
 *
 * Exportnamen wie in Evolution (BIOMES/pickBiome), damit Strecken- und
 * Geländegenerator unverändert bleiben.
 */
const CIRCUIT_PLANNER = { tunnels: 0, bridges: 0, jumps: 0, rollers: 0, crests: 1.35, hills: 1.45 };

export const BIOMES = {
  gp: {
    id: 'gp', name: 'Grand-Prix-Ring',
    sky: { top: 0x4c90da, horizon: 0xd6ecf6, sun: 0xfff3d8 },
    fog: { color: 0xcfe4ef, near: 220, far: 1000 },
    light: { sun: 0xfff1d8, sunI: 0.95, hemiSky: 0xdff0ff, hemiGround: 0x5d7448, hemiI: 0.64, dir: [0.45, 0.8, 0.35] },
    terrain: {
      low: 0x78b552, mid: 0x6aa64a, high: 0x5f9a47, rock: 0x8d8a82, rockDark: 0x706e69,
      peak: 0xf3f6f9, shore: 0xd9cc98, under: 0x6d7c5f, strata: null,
    },
    snowLine: 999,
    shoulder: { kind: 'grass', color: 0x6fae4f },
    runoff: { asphalt: 0x5d5f66, gravel: 0xd8c79e },
    water: { color: 0x3b97c4, deep: 0x2a6f9c, opacity: 0.86 },
    ground: { base: 29, amp: 3.5, scale: 1 / 260, mtn: 0, mtnScale: 700, mtnLo: 1, mtnHi: 2, rim: 28, terrace: 0, slope: 0.55, valley: 0 },
    props: { trees: { oak: 0.6, pine: 0.4 }, treeDensity: 0.55, rocks: 0.15, extra: [], clear: 30 },
    barrier: 'circuit', farMountains: { color: 0x87a0b8, snow: false, height: 120 },
    clouds: 16, circuit: true,
    ads: [0xd9473f, 0x3b6fd1, 0xffc23d, 0xf4f1ea, 0x2fa3a0, 0x7a55c8],
    planner: CIRCUIT_PLANNER,
    road: { asphalt: 0x4b4d55, line: 0xf4f1e6 },
  },
  desert: {
    id: 'desert', name: 'Wüstenring',
    sky: { top: 0x3f89cc, horizon: 0xf3dcc1, sun: 0xffe3b0 },
    fog: { color: 0xeed5ba, near: 220, far: 1000 },
    light: { sun: 0xffe6c2, sunI: 1.05, hemiSky: 0xffecd8, hemiGround: 0x9a6e4e, hemiI: 0.62, dir: [-0.5, 0.75, 0.3] },
    terrain: {
      low: 0xe2bb86, mid: 0xd6a873, high: 0xc99766, rock: 0xb07a52, rockDark: 0x93613f,
      peak: 0xe9c597, shore: 0xead2a2, under: 0x8f5c3e, strata: null,
    },
    snowLine: 999,
    shoulder: { kind: 'sand', color: 0xd9b17e },
    runoff: { asphalt: 0x625b58, gravel: 0xeedab0 },
    water: { color: 0x3fa6aa, deep: 0x2c7d86, opacity: 0.84 },
    ground: { base: 29, amp: 4.5, scale: 1 / 240, mtn: 0, mtnScale: 700, mtnLo: 1, mtnHi: 2, rim: 34, terrace: 0, slope: 0.6, valley: 0 },
    props: { trees: { cactus: 0.75, deadtree: 0.25 }, treeDensity: 0.32, rocks: 0.7, extra: [], clear: 30 },
    barrier: 'circuit', farMountains: { color: 0xc68b63, snow: false, height: 140, mesa: true },
    clouds: 8, circuit: true,
    ads: [0xe8573f, 0x2b2540, 0xffc23d, 0xf4f1ea, 0x3b6fd1, 0xff8f3d],
    planner: CIRCUIT_PLANNER,
    road: { asphalt: 0x55504f, line: 0xffe6a8 },
  },
  autumn: {
    id: 'autumn', name: 'Herbstring',
    sky: { top: 0x5f8fcc, horizon: 0xf1e2cc, sun: 0xffe8c4 },
    fog: { color: 0xe7dccb, near: 200, far: 960 },
    light: { sun: 0xffe7c8, sunI: 0.95, hemiSky: 0xf6ead8, hemiGround: 0x7a6040, hemiI: 0.62, dir: [0.4, 0.7, -0.45] },
    terrain: {
      low: 0x9aa556, mid: 0x8a9a4c, high: 0x7f8c45, rock: 0x8d8478, rockDark: 0x6f665c,
      peak: 0xf3f6f9, shore: 0xd9cc98, under: 0x6d7c5f, strata: null,
    },
    snowLine: 999,
    shoulder: { kind: 'grass', color: 0x8b9a4f },
    runoff: { asphalt: 0x5d5f66, gravel: 0xd6c29a },
    water: { color: 0x3b8fb4, deep: 0x2a6f9c, opacity: 0.86 },
    ground: { base: 29, amp: 4, scale: 1 / 250, mtn: 0, mtnScale: 700, mtnLo: 1, mtnHi: 2, rim: 32, terrace: 0, slope: 0.55, valley: 0 },
    props: { trees: { autumn: 0.65, pine: 0.35 }, treeDensity: 0.6, rocks: 0.2, extra: [], clear: 30 },
    barrier: 'circuit', farMountains: { color: 0x9a8f8a, snow: false, height: 130 },
    clouds: 14, circuit: true,
    ads: [0xd9473f, 0x2b2540, 0xffc23d, 0xf4f1ea, 0x4c9e5a, 0xe8803a],
    planner: CIRCUIT_PLANNER,
    road: { asphalt: 0x4b4d55, line: 0xf4f1e6 },
  },
};

export const BIOME_IDS = Object.keys(BIOMES);

export function pickBiome(id, rng) {
  if (BIOMES[id]) return BIOMES[id];
  return BIOMES[BIOME_IDS[Math.floor(rng() * BIOME_IDS.length) % BIOME_IDS.length]];
}
