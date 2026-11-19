/**
 * biomes.js – Landschaftstypen im Low-Poly-Stil. Reine Daten (Farben als
 * 0xRRGGBB), kein THREE. Jeder Typ steuert Gelände (Form + Flächenfarben),
 * Himmel, Licht, Randbebauung und die Vorlieben des Streckenplaners
 * (z. B. mehr Tunnel im Gebirge).
 *
 * ground:
 *   base/amp/scale  sanfte Hügel (wenige Oktaven, kleine Verstärkung → keine Nadeln)
 *   mtn/mtnScale    breite Bergmassive (Maske aus sehr tieffrequentem Rauschen)
 *   mtnLo/mtnHi     Schwellen der Bergmaske (weicher Übergang)
 *   rim             Randgebirge am Kartenrand (verdeckt das Ende der Welt)
 *   terrace         weiche Terrassen (Canyon-Tafelberge), 0 = aus
 *   slope           maximale natürliche Steigung (tan), harte Obergrenze
 */
export const BIOMES = {
  alpine: {
    id: 'alpine', name: 'Alpenpass',
    sky: { top: 0x4f94dc, horizon: 0xd3ebf4, sun: 0xfff3d8 },
    fog: { color: 0xcde4ef, near: 190, far: 940 },
    light: { sun: 0xfff1d8, sunI: 0.95, hemiSky: 0xdff0ff, hemiGround: 0x5d7448, hemiI: 0.62, dir: [0.45, 0.8, 0.35] },
    terrain: {
      low: 0x7cab56, mid: 0x689a4c, high: 0x5f8550, rock: 0x82807d, rockDark: 0x646368,
      peak: 0xf3f6f9, shore: 0xd9cc98, under: 0x6d7c5f, strata: null,
      valleyRock: true,             // Tal: Felswände unten an der Strecke, grün oben und dahinter
    },
    snowLine: 62,                   // m über der mittleren Fahrbahnhöhe
    shoulder: { kind: 'grass', color: 0x74a453 },
    water: { color: 0x3b97c4, deep: 0x2a6f9c, opacity: 0.86 },
    ground: { base: 34, amp: 13, scale: 1 / 300, mtn: 70, mtnScale: 640, mtnLo: 0.44, mtnHi: 0.9, rim: 110, terrace: 0, slope: 1.02, valley: 38 },
    props: { trees: { pine: 0.62, oak: 0.38 }, treeDensity: 1.0, rocks: 0.8, extra: ['cabin', 'barn', 'cabin'] },
    barrier: 'guardrail', farMountains: { color: 0x7f97b2, snow: true, height: 250 },
    clouds: 18,
    planner: { tunnels: 1.4, bridges: 1.0, jumps: 0.9, rollers: 0.6, crests: 1.2, hills: 1.15 },
    road: { asphalt: 0x50525a, line: 0xf4f1e6 },
  },
  canyon: {
    id: 'canyon', name: 'Rotfels-Canyon',
    sky: { top: 0x3f89cc, horizon: 0xf3dcc1, sun: 0xffe3b0 },
    fog: { color: 0xeed5ba, near: 190, far: 960 },
    light: { sun: 0xffe6c2, sunI: 1.08, hemiSky: 0xffecd8, hemiGround: 0x9a5e3e, hemiI: 0.64, dir: [-0.5, 0.75, 0.3] },
    terrain: {
      low: 0xdcaa74, mid: 0xcf9160, high: 0xbb7349, rock: 0xa95f3d, rockDark: 0x8e4d33,
      peak: 0xe6c49a, shore: 0xe8d1a3, under: 0x8f5c3e, strata: [0xc27a4e, 0xd3956a, 0xb3683f, 0xd9a676],
    },
    snowLine: 999,
    shoulder: { kind: 'sand', color: 0xd7a873 },
    water: { color: 0x3fa6aa, deep: 0x2c7d86, opacity: 0.84 },
    ground: { base: 28, amp: 9, scale: 1 / 260, mtn: 44, mtnScale: 560, mtnLo: 0.52, mtnHi: 0.8, rim: 58, terrace: 9, slope: 1.25 },
    props: { trees: { cactus: 0.7, deadtree: 0.3 }, treeDensity: 0.42, rocks: 1.5, extra: ['mesa', 'arch', 'mesa'] },
    barrier: 'concrete', farMountains: { color: 0xc68b63, snow: false, height: 170, mesa: true },
    clouds: 9,
    planner: { tunnels: 0.9, bridges: 1.2, jumps: 1.5, rollers: 1.4, crests: 1.0, hills: 1.0 },
    road: { asphalt: 0x5a5452, line: 0xffe6a8 },
  },
  snow: {
    id: 'snow', name: 'Gletscherpass',
    sky: { top: 0x5f8cc8, horizon: 0xe6eef6, sun: 0xfff6ea },
    fog: { color: 0xdde8f2, near: 160, far: 820 },
    light: { sun: 0xfff4e6, sunI: 0.82, hemiSky: 0xe2ecf8, hemiGround: 0x7d8ca2, hemiI: 0.6, dir: [0.35, 0.65, 0.55] },
    terrain: {
      low: 0xeef3f8, mid: 0xdfe7f0, high: 0xcbd6e4, rock: 0x8794a6, rockDark: 0x687487,
      peak: 0xfafcff, shore: 0xc4d4e4, under: 0xb0bfcf, strata: null,
    },
    snowLine: -999,
    shoulder: { kind: 'snow', color: 0xe8eef5 },
    water: { color: 0xa9d6ee, deep: 0x8cbfdc, opacity: 0.94, ice: true },
    ground: { base: 38, amp: 15, scale: 1 / 300, mtn: 70, mtnScale: 680, mtnLo: 0.46, mtnHi: 0.9, rim: 100, terrace: 0, slope: 1.02, valley: 24 },
    props: { trees: { snowpine: 0.85, pine: 0.15 }, treeDensity: 0.9, rocks: 0.9, extra: ['cabin', 'snowman', 'cabin'] },
    barrier: 'guardrail', farMountains: { color: 0x9db2ca, snow: true, height: 270 },
    clouds: 14,
    planner: { tunnels: 1.7, bridges: 1.0, jumps: 0.8, rollers: 0.7, crests: 1.1, hills: 1.2 },
    road: { asphalt: 0x4b4f5a, line: 0xf7f2e2 },
  },
};

export const BIOME_IDS = Object.keys(BIOMES);

export function pickBiome(id, rng) {
  if (BIOMES[id]) return BIOMES[id];
  return BIOMES[BIOME_IDS[Math.floor(rng() * BIOME_IDS.length) % BIOME_IDS.length]];
}
