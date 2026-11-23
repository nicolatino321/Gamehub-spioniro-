/**
 * chars.js – Figuren, Outfits und Spuren von Spioniro Rush (rein kosmetisch – kein Spielvorteil).
 * Freischaltung: Münzen aus dem Sparschwein oder Erfolge (unlock: Erfolgs-ID).
 */
export const CHARS = [
  {
    id: 'niro', name: 'Niro', title: 'Meisterspion', price: 0,
    desc: 'Hut, Trenchcoat, roter Schal – Niro ist seit Jahren unentdeckt. Fast.',
    hat: 'fedora', hair: 'short', extra: 'pack',
    outfits: [
      { name: 'Klassisch', c: { skin: 0xf2c4a0, coat: 0xd8b98a, coat2: 0xbfa070, pants: 0x3d4660, shoes: 0xe9ecf2, sole: 0xffffff, hat: 0x6b4a33, band: 0x2b2152, scarf: 0xd94c3d, glasses: 0x1b1730, hair: 0x4a3020, pack: 0x5a6378 } },
      { name: 'Mitternacht', price: 150, c: { skin: 0xf2c4a0, coat: 0x2f3a5c, coat2: 0x24304c, pants: 0x1f2333, shoes: 0x3fa7ff, sole: 0xffffff, hat: 0x1f2333, band: 0x3fa7ff, scarf: 0x3fa7ff, glasses: 0x0b0a16, hair: 0x2a1c14, pack: 0x3a4560 } },
      { name: 'Safari', price: 150, c: { skin: 0xe8b48c, coat: 0x8fa35a, coat2: 0x76894a, pants: 0x6b5a40, shoes: 0xa8673a, sole: 0xf3e6d0, hat: 0xd8c08a, band: 0x6b4a33, scarf: 0xff8f3d, glasses: 0x1b1730, hair: 0x2a1c14, pack: 0x6b5a40 } },
    ],
  },
  {
    id: 'ivy', name: 'Ivy', title: 'Codeknackerin', price: 400,
    desc: 'Knackt jeden Tresor in 40 Sekunden – und rennt schneller, als der Alarm piepen kann.',
    hat: 'beret', hair: 'bob', extra: 'pack',
    outfits: [
      { name: 'Petrol', c: { skin: 0xc68a62, coat: 0x2f8f8a, coat2: 0x24726e, pants: 0x24183f, shoes: 0xfff7ea, sole: 0xff5fa2, hat: 0xff5fa2, band: 0xff5fa2, scarf: 0x9b6bff, glasses: 0x24183f, hair: 0x1b1420, pack: 0x24726e } },
      { name: 'Kirschblüte', price: 150, c: { skin: 0xc68a62, coat: 0xffa3cb, coat2: 0xf27fb0, pants: 0x3d2f73, shoes: 0xffffff, sole: 0x9b6bff, hat: 0x9b6bff, band: 0x9b6bff, scarf: 0xffffff, glasses: 0x24183f, hair: 0x3a1f2a, pack: 0x9b6bff } },
      { name: 'Schnee', price: 150, c: { skin: 0xc68a62, coat: 0xf3f6fa, coat2: 0xd8e0ea, pants: 0x5b6b8a, shoes: 0x3fa7ff, sole: 0xffffff, hat: 0x3fa7ff, band: 0x3fa7ff, scarf: 0xd9473f, glasses: 0x24183f, hair: 0x1b1420, pack: 0x5b6b8a } },
    ],
  },
  {
    id: 'kiko', name: 'Kiko', title: 'Skater-Kurier', price: 800,
    desc: 'Bringt geheime Nachrichten quer durch die Stadt. Kopfhörer immer auf.',
    hat: 'cap', hair: 'short', extra: 'phones',
    outfits: [
      { name: 'Orange', c: { skin: 0xf0c09a, coat: 0xff8f3d, coat2: 0xe27428, pants: 0x3a4a6b, shoes: 0xffd23f, sole: 0xffffff, hat: 0x3fa7ff, band: 0x3fa7ff, scarf: 0xffd23f, glasses: 0x1b1730, hair: 0x7a4a24, pack: 0x2b2152 } },
      { name: 'Limette', price: 150, c: { skin: 0xf0c09a, coat: 0x7cd44a, coat2: 0x5eb236, pants: 0x2b2152, shoes: 0xff5fa2, sole: 0xffffff, hat: 0xff5fa2, band: 0xff5fa2, scarf: 0xff5fa2, glasses: 0x1b1730, hair: 0x7a4a24, pack: 0x2b2152 } },
      { name: 'Graffiti', price: 150, c: { skin: 0xf0c09a, coat: 0x9b6bff, coat2: 0x7c4fe0, pants: 0x1f2333, shoes: 0x2ee6c9, sole: 0xffffff, hat: 0xffd23f, band: 0xffd23f, scarf: 0x2ee6c9, glasses: 0x1b1730, hair: 0x2a1c14, pack: 0x1f2333 } },
    ],
  },
  {
    id: 'robo', name: 'Robo-7', title: 'Agenten-Droide', price: 1500,
    desc: 'Ein Prototyp mit Antenne und Rechenkern. Sagt nie, was er denkt – er piept nur.',
    hat: 'antenna', hair: 'none', extra: 'pack', robot: true,
    outfits: [
      { name: 'Chrom', c: { skin: 0xc7d0dc, coat: 0x9aa8ba, coat2: 0x7e8ca0, pants: 0x5a6680, shoes: 0x3d4660, sole: 0x2ee6ff, hat: 0x2ee6ff, band: 0x5a6680, scarf: 0x2ee6ff, glasses: 0x10233a, hair: 0x5a6680, pack: 0x5a6680 } },
      { name: 'Rost', price: 150, c: { skin: 0xd99a6a, coat: 0xb4683e, coat2: 0x96522e, pants: 0x6b4a33, shoes: 0x3d2a1e, sole: 0xffd23f, hat: 0xffd23f, band: 0x6b4a33, scarf: 0xffd23f, glasses: 0x2a1408, hair: 0x6b4a33, pack: 0x6b4a33 } },
      { name: 'Neon', price: 150, c: { skin: 0x3a3478, coat: 0x2b2756, coat2: 0x221f44, pants: 0x1c1a3a, shoes: 0xff3fd2, sole: 0x2ee6ff, hat: 0xff3fd2, band: 0x1c1a3a, scarf: 0xff3fd2, glasses: 0x2ee6ff, hair: 0x1c1a3a, pack: 0x1c1a3a } },
    ],
  },
  {
    id: 'shadow', name: 'Nachtfalke', title: 'Schattenläufer', unlock: 'dist5000',
    desc: 'Taucht nur nachts auf. Freigeschaltet, wenn du in einem Lauf 5.000 m schaffst.',
    hat: 'mask', hair: 'short', extra: 'none',
    outfits: [
      { name: 'Schatten', c: { skin: 0xe0b08a, coat: 0x24183f, coat2: 0x1b1230, pants: 0x150f2b, shoes: 0x24183f, sole: 0xff4d5e, hat: 0xff4d5e, band: 0xff4d5e, scarf: 0xff4d5e, glasses: 0x150f2b, hair: 0x150f2b, pack: 0x150f2b } },
      { name: 'Jade', price: 150, c: { skin: 0xe0b08a, coat: 0x1f4a3a, coat2: 0x173a2e, pants: 0x10261e, shoes: 0x1f4a3a, sole: 0x3ddc84, hat: 0x3ddc84, band: 0x3ddc84, scarf: 0x3ddc84, glasses: 0x0a1a14, hair: 0x0a1a14, pack: 0x10261e } },
    ],
  },
  {
    id: 'gold', name: 'Goldagent', title: 'Legende', unlock: 'coins10000',
    desc: 'Der Mantel ist aus echtem Gold. Angeblich. Für 10.000 gesammelte Münzen.',
    hat: 'fedora', hair: 'short', extra: 'pack',
    outfits: [
      { name: 'Gold', c: { skin: 0xf2c4a0, coat: 0xffcf4a, coat2: 0xe8b22a, pants: 0x2b2152, shoes: 0xffffff, sole: 0xffcf4a, hat: 0x2b2152, band: 0xffcf4a, scarf: 0xffffff, glasses: 0x1b1730, hair: 0x4a3020, pack: 0xe8b22a } },
      { name: 'Platin', price: 150, c: { skin: 0xf2c4a0, coat: 0xe6ebf2, coat2: 0xc8d0dc, pants: 0x3d4660, shoes: 0xffcf4a, sole: 0xffffff, hat: 0x3d4660, band: 0xffcf4a, scarf: 0x3fa7ff, glasses: 0x1b1730, hair: 0x4a3020, pack: 0xc8d0dc } },
    ],
  },
];
export const charById = id => CHARS.find(c => c.id === id) || CHARS[0];

export const TRAILS = [
  { id: 'none', name: 'Keine', price: 0 },
  { id: 'sparks', name: 'Funken', price: 200, colors: [0xffd23f, 0xffe9a6, 0xff8f3d] },
  { id: 'rainbow', name: 'Regenbogen', price: 350, colors: [0xff4d5e, 0xff8f3d, 0xffd23f, 0x3ddc84, 0x3fa7ff, 0x9b6bff] },
  { id: 'neon', name: 'Neon', price: 350, colors: [0x2ee6ff, 0xff3fd2] },
  { id: 'snow', name: 'Schneeflocken', price: 250, colors: [0xffffff, 0xcfe8ff] },
  { id: 'hearts', name: 'Herzen', unlock: 'missions30', colors: [0xff5fa2, 0xffa3cb] },
];
export const trailById = id => TRAILS.find(t => t.id === id) || TRAILS[0];
