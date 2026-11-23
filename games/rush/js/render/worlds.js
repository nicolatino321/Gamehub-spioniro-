/**
 * worlds.js – Farbwelten der fünf Themenwelten (Himmel, Nebel, Licht, Boden, Strecke, Akzente).
 * Harmonisch zu den Biomen aus dem Minigolf (gleiche Himmel-/Nebeltöne, gleiche Lichtstimmung).
 */
export const WORLDS = {
  city: {
    id: 'city', name: 'Low-Poly City', short: 'Stadt', icon: 'home',
    sky: [0x5fa8e8, 0xd6ecf7], fog: 0xcfe3ee, fogNear: 70, fogFar: 230,
    hemi: [0xe6f3ff, 0x6c7a52, 0.6], sun: 0xfff1d6, sunI: 0.9,
    ground: [0x74a64e, 0x6a9c48, 0x80b257], side: 0xa8a096, sideTop: 0xbab2a6,
    bed: 0x77726b, tie: 0x6e4c30, rail: 0x9aa2ad, edge: 0x9c958b,
    accent: 0xd94c3d, accent2: 0xffd23f,
    particles: 'leaves', track: 'rails',
  },
  tropic: {
    id: 'tropic', name: 'Tropical Island', short: 'Tropeninsel', icon: 'sun',
    sky: [0x3fb1ee, 0xc4f0fb], fog: 0xbfeaf4, fogNear: 70, fogFar: 240,
    hemi: [0xeefcff, 0x8a9a5a, 0.68], sun: 0xfff4d8, sunI: 1.0,
    ground: [0xe2c98c, 0xd9bf80, 0xe8d29c], side: 0x62b044, sideTop: 0x70bd4f,
    bed: 0xb88a56, tie: 0xc99a62, rail: 0x8a5d36, edge: 0x9c6c40, water: 0x2fb8c8, waterDeep: 0x1f8fa8,
    accent: 0xff6f91, accent2: 0x2ee6c9,
    particles: 'petals', track: 'boards',
  },
  snow: {
    id: 'snow', name: 'Snow Mountains', short: 'Schneeberge', icon: 'snow',
    sky: [0x78a9da, 0xe8f2fa], fog: 0xe2edf6, fogNear: 60, fogFar: 210,
    hemi: [0xe2ecf8, 0x7a8fa8, 0.6], sun: 0xffffff, sunI: 0.85,
    ground: [0xe9f0f7, 0xdde7f0, 0xd2deea], side: 0xc6d3e1, sideTop: 0xeef3f9,
    bed: 0x8893a2, tie: 0x5e4432, rail: 0xb9c3d0, edge: 0xc4d0de, water: 0x8fd0ef,
    accent: 0xd9473f, accent2: 0x3fa7ff,
    particles: 'snow', track: 'rails',
  },
  neon: {
    id: 'neon', name: 'Neon Future', short: 'Neon-Stadt', icon: 'bolt',
    sky: [0x0c0a2c, 0x4a1f6e], fog: 0x2a1a4c, fogNear: 55, fogFar: 205,
    hemi: [0x9f8cff, 0x2a1a50, 0.8], sun: 0xc8b8ff, sunI: 0.6,
    ground: [0x1c1a3a, 0x221f44, 0x18162f], side: 0x2b2756, sideTop: 0x36306a,
    bed: 0x161430, tie: 0x2a2654, rail: 0x2ee6ff, edge: 0x3a3478,
    accent: 0xff3fd2, accent2: 0x2ee6ff, glow: [0x2ee6ff, 0xff3fd2, 0xffd23f, 0x7cff6b],
    particles: 'sparks', track: 'glass',
  },
  desert: {
    id: 'desert', name: 'Desert Canyon', short: 'Wüstencanyon', icon: 'sun',
    sky: [0x5aa2de, 0xf6dbab], fog: 0xf0d5aa, fogNear: 70, fogFar: 235,
    hemi: [0xfff0d6, 0xa06a3c, 0.64], sun: 0xffe0ac, sunI: 1.05,
    ground: [0xd8ae6e, 0xcf9f5e, 0xdfba80], side: 0xc98a52, sideTop: 0xd99c62,
    bed: 0xa07650, tie: 0x6e4a2e, rail: 0x9c9690, edge: 0xb4683e,
    accent: 0x2f8f8a, accent2: 0xff8f3d,
    particles: 'dust', track: 'rails',
  },
};
export const WORLD_ORDER = ['city', 'tropic', 'snow', 'neon', 'desert'];
