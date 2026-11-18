/**
 * biomes.js – Landschaftstypen. Reine Daten (Farben als 0xRRGGBB), kein THREE.
 * Jeder Typ steuert Gelände, Himmel, Licht, Randbebauung und die Vorlieben
 * des Streckenplaners (z. B. mehr Tunnel im Gebirge, mehr Brücken an der Küste).
 */
export const BIOMES = {
  alpine: {
    id: 'alpine', name: 'Alpenpass',
    sky: { top: 0x4f8fd6, horizon: 0xcfe6f5, sun: 0xfff1d6 },
    fog: { color: 0xc9dff0, near: 160, far: 820 },
    light: { sun: 0xfff2db, sunI: 1.05, hemiSky: 0xdbeeff, hemiGround: 0x5b7346, hemiI: 0.62, dir: [0.45, 0.8, 0.35] },
    terrain: { low: 0x6e9a4c, mid: 0x5d8a43, high: 0x8b8f80, peak: 0xf2f4f6, steep: 0x7d7a6c, shore: 0xc8b98c, under: 0x5f6e5a },
    shoulder: { kind: 'grass', color: 0x6b9a47, edge: 0x7aa651 },
    water: { color: 0x3a8db8, opacity: 0.82 },
    ground: { base: 38, amp: 34, scale: 1 / 260, ridge: 0.35, coastal: false },
    props: { tree: 'pine', treeDensity: 1.0, rocks: 0.7, extra: ['cabin', 'fence'] },
    barrier: 'guardrail', farMountains: { color: 0x7d93ad, snow: true, height: 230 },
    planner: { tunnels: 1.4, bridges: 1.0, jumps: 0.9, rollers: 0.6, crests: 1.2, hills: 1.15 },
    road: { asphalt: 0x4a4b52, line: 0xf4f1e6 },
  },
  canyon: {
    id: 'canyon', name: 'Rotfels-Canyon',
    sky: { top: 0x3e86c9, horizon: 0xf4dcc0, sun: 0xffe3b0 },
    fog: { color: 0xeed6bb, near: 170, far: 860 },
    light: { sun: 0xffe7c4, sunI: 1.15, hemiSky: 0xffe9d1, hemiGround: 0x9a5a3a, hemiI: 0.58, dir: [-0.5, 0.75, 0.3] },
    terrain: { low: 0xd8a06a, mid: 0xc98552, high: 0xb5683f, peak: 0xe2b98a, steep: 0xa45a36, shore: 0xe7cf9e, under: 0x8d5a3c },
    shoulder: { kind: 'sand', color: 0xd9ad75, edge: 0xe2bb86 },
    water: { color: 0x3fa3a8, opacity: 0.8 },
    ground: { base: 30, amp: 26, scale: 1 / 210, ridge: 0.65, coastal: false, terrace: 7 },
    props: { tree: 'cactus', treeDensity: 0.45, rocks: 1.4, extra: ['mesa', 'arch'] },
    barrier: 'concrete', farMountains: { color: 0xc58a62, snow: false, height: 170, mesa: true },
    planner: { tunnels: 0.9, bridges: 1.2, jumps: 1.5, rollers: 1.4, crests: 1.0, hills: 1.0 },
    road: { asphalt: 0x55504f, line: 0xffe6a8 },
  },
  coast: {
    id: 'coast', name: 'Sonnenküste',
    sky: { top: 0x2f8be0, horizon: 0xd6f0fb, sun: 0xfff6dc },
    fog: { color: 0xcfeaf6, near: 180, far: 900 },
    light: { sun: 0xfff4de, sunI: 1.1, hemiSky: 0xe3f5ff, hemiGround: 0x6f8f5a, hemiI: 0.62, dir: [0.3, 0.85, -0.45] },
    terrain: { low: 0x86b25a, mid: 0x6f9e4a, high: 0x9b9a7d, peak: 0xb9b49a, steep: 0xa59a80, shore: 0xead9a6, under: 0xd9c58f },
    shoulder: { kind: 'sand', color: 0xe3cf98, edge: 0xebd9a8 },
    water: { color: 0x1f8fc4, opacity: 0.86 },
    ground: { base: 26, amp: 24, scale: 1 / 240, ridge: 0.2, coastal: true },
    props: { tree: 'palm', treeDensity: 0.8, rocks: 0.6, extra: ['lighthouse', 'house'] },
    barrier: 'guardrail', farMountains: { color: 0x8fb0c4, snow: false, height: 140 },
    planner: { tunnels: 0.7, bridges: 1.6, jumps: 1.0, rollers: 0.8, crests: 1.0, hills: 0.9 },
    road: { asphalt: 0x4c4d55, line: 0xffffff },
  },
  snow: {
    id: 'snow', name: 'Gletscherpass',
    sky: { top: 0x5d87c4, horizon: 0xe4edf6, sun: 0xfff6ea },
    fog: { color: 0xdde7f1, near: 140, far: 720 },
    light: { sun: 0xfff6ea, sunI: 0.95, hemiSky: 0xeaf3ff, hemiGround: 0x8494a8, hemiI: 0.72, dir: [0.35, 0.65, 0.55] },
    terrain: { low: 0xeef3f8, mid: 0xe2eaf2, high: 0xcfd9e4, peak: 0xffffff, steep: 0x8f97a3, shore: 0xc9d8e6, under: 0xb7c3cf },
    shoulder: { kind: 'snow', color: 0xe9eff6, edge: 0xf3f7fb },
    water: { color: 0xa9d4ec, opacity: 0.92, ice: true },
    ground: { base: 40, amp: 38, scale: 1 / 240, ridge: 0.5, coastal: false },
    props: { tree: 'snowpine', treeDensity: 0.9, rocks: 0.8, extra: ['cabin', 'snowman'] },
    barrier: 'guardrail', farMountains: { color: 0x9fb2c9, snow: true, height: 260 },
    planner: { tunnels: 1.7, bridges: 1.0, jumps: 0.8, rollers: 0.7, crests: 1.1, hills: 1.2 },
    road: { asphalt: 0x50535c, line: 0xf7f2e2 },
  },
};

export const BIOME_IDS = Object.keys(BIOMES);

export function pickBiome(id, rng) {
  if (BIOMES[id]) return BIOMES[id];
  return BIOMES[BIOME_IDS[Math.floor(rng() * BIOME_IDS.length) % BIOME_IDS.length]];
}
