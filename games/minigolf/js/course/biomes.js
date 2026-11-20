/**
 * biomes.js – Themenwelten: Farbpaletten, Dekoration und Spielelement-Vorlieben.
 *
 * Die Physik ist in allen Biomen gleich; Biome beeinflussen nur, welche
 * Elemente der Generator bevorzugt (z. B. Eis im Schnee, Sand in der Wüste)
 * und wie die Welt aussieht.
 */
export const BIOMES = {
  forest: {
    id: 'forest', name: 'Waldtal', icon: 'tree',
    sky: [0x6fb5ea, 0xd9eef7], fog: 0xcfe7ee, sun: 0xfff1d6, sunI: 1.0, hemi: [0xdff1ff, 0x5c7a3c, 0.62],
    felt: [0x4fa14a, 0x5aae52], feltEdge: 0x3f8a3d, curb: 0xa8774a, curbTop: 0xc89562, plinth: 0x7a5636, wood: 0xb98552,
    ground: { low: 0x6aa64a, mid: 0x7cb553, high: 0x8fc060, steep: 0x8c7a56, beach: 0xd9c98f, peak: 0x9cc76a },
    water: 0x3f9fd0, waterDeep: 0x2a77a8, rock: 0x8e8a86, accent: 0xd94c3d,
    hills: 1.6, lakes: 0.35, far: 'hills',
    deco: { tree: 9, pine: 4, bush: 6, flower: 7, grass: 8, rock: 3, stump: 1.5, mushroom: 1, fence: 0.5 },
    likes: { bridge: 1.5, windmill: 1.5, sand: 0.8, water: 1.1, ice: 0, conveyor: 0.4, bumper: 0.6, teleport: 0.4, tunnel: 0.6 },
  },
  desert: {
    id: 'desert', name: 'Wüstencanyon', icon: 'sun',
    sky: [0x5fa6e0, 0xf6dcae], fog: 0xf0d6ad, sun: 0xffe2b0, sunI: 1.12, hemi: [0xfff0d6, 0xa06a3c, 0.6],
    felt: [0x5d9e4d, 0x69aa57], feltEdge: 0x4b8a40, curb: 0xc48a54, curbTop: 0xe0a86c, plinth: 0xb26e3e, wood: 0xc18a52,
    ground: { low: 0xe0b878, mid: 0xd9a564, high: 0xc98a52, steep: 0xb4683e, beach: 0xead29a, peak: 0xd59a62 },
    water: 0x3fb6c4, waterDeep: 0x2a8aa0, rock: 0xc0784a, accent: 0x2f8f8a,
    hills: 2.4, lakes: 0.1, far: 'mesas',
    deco: { cactus: 7, rock: 7, mesa: 1.2, bush: 2, grass: 2, skull: 0.4, palm: 0.6, flower: 1 },
    likes: { bridge: 0.6, windmill: 0.5, sand: 2.2, water: 0.3, ice: 0, conveyor: 0.8, bumper: 0.7, teleport: 0.5, tunnel: 1.2 },
  },
  snow: {
    id: 'snow', name: 'Schneegipfel', icon: 'snow',
    sky: [0x7fb0de, 0xe8f2fa], fog: 0xe4eef6, sun: 0xffffff, sunI: 0.82, hemi: [0xdbe6f3, 0x7a8fa8, 0.48],
    felt: [0x4c9b6a, 0x56a774], feltEdge: 0x3e8458, curb: 0x8a5d3e, curbTop: 0xf3f6fa, plinth: 0x6b4a33, wood: 0x9a6a44,
    ground: { low: 0xbfcddb, mid: 0xb4c4d5, high: 0xd3deea, steep: 0x7f8c9e, beach: 0xb2c1d0, peak: 0xe9f0f7 }, verge: 0x9fb8a4,
    water: 0x4f9fcf, waterDeep: 0x2b6ea0, rock: 0x8c96a4, accent: 0xd9473f,
    hills: 2.2, lakes: 0.2, far: 'peaks', frozen: true,
    deco: { pine: 10, snowpine: 6, rock: 4, snowman: 0.5, bush: 1, crystal: 0.6 },
    likes: { bridge: 0.9, windmill: 0.4, sand: 0, water: 0.2, ice: 2.4, conveyor: 0.5, bumper: 0.6, teleport: 0.4, tunnel: 1 },
  },
  mountain: {
    id: 'mountain', name: 'Bergabenteuer', icon: 'map',
    sky: [0x5d9fd8, 0xdcebf2], fog: 0xd2e3ea, sun: 0xfff0d8, sunI: 1.0, hemi: [0xe2f0ff, 0x6a7550, 0.6],
    felt: [0x4f9a4a, 0x5aa654], feltEdge: 0x3e823c, curb: 0x8d8a86, curbTop: 0xb3b0aa, plinth: 0x6f6a64, wood: 0xa57a4e,
    ground: { low: 0x6f9e4c, mid: 0x83a85a, high: 0x9a9a8a, steep: 0x7e7a74, beach: 0xb9b08c, peak: 0xf2f4f6 },
    water: 0x4a9fc8, waterDeep: 0x2f74a0, rock: 0x7e7a74, accent: 0xe0a32e,
    hills: 3.4, lakes: 0.2, far: 'peaks', cliffs: true,
    deco: { pine: 8, rock: 7, tree: 2, bush: 3, flower: 2, grass: 3 },
    likes: { bridge: 1.6, windmill: 0.5, sand: 0.4, water: 0.6, ice: 0.6, conveyor: 0.6, bumper: 0.5, teleport: 0.5, tunnel: 2.4 },
  },
};
export const BIOME_IDS = Object.keys(BIOMES);
