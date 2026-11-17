/* ============================================================================
 * Skyward Defense – Karten
 * ----------------------------------------------------------------------------
 * Welt: 1280 × 720 logische Einheiten. Gebaut wird nur auf Inseln (nicht im
 * offenen Himmel), nicht auf Wegen, Hindernissen oder anderen Türmen.
 *   routes  Bodenrouten (Windstraßen) vom Portal bis zur Festung
 *   islands {x,y,rx,ry,seed,kind} oder Docks {dock:true,x,y,w,h}
 *   deco    wenige natürliche Details (Bäume, Felsen, Kristalle); block = Bausperre-Radius
 *   pads    Sockel mit Bonus (crystal: +20 % Reichweite, pylon: +15 % Tempo)
 * ========================================================================== */
(function (root) {
  'use strict';

  const W = 1280, H = 720, PATH_W = 46;

  const MAPS = [
    {
      id: 'meadow', name: 'Wolkeninseln', tier: 'Einsteiger', stars: 1,
      desc: 'Grüne Schwebeinseln mit Wasserfällen. Ein langer, gewundener Weg – ideal zum Ausprobieren.',
      hint: 'Langer Weg, viel Bauplatz.',
      theme: { kind: 'meadow', sky: ['#7cc8ff', '#d9f1ff'], horizon: '#fff4d6', fog: 'rgba(255,255,255,.55)',
        grass: '#7fd36a', grassDark: '#4fae4c', cliff: '#9a6b4b', cliffDark: '#6b4532', path: '#f0d9a6', pathEdge: '#c79c63' },
      core: [1172, 262],
      routes: [[[-50, 170], [170, 168], [285, 212], [322, 330], [262, 440], [272, 558], [400, 612], [540, 572], [590, 452], [560, 322], [604, 192], [742, 132], [882, 172], [922, 300], [872, 430], [922, 560], [1062, 602], [1160, 522], [1180, 400], [1172, 262]]],
      islands: [
        { x: 190, y: 300, rx: 215, ry: 200, seed: 1 }, { x: 420, y: 545, rx: 205, ry: 150, seed: 2 },
        { x: 650, y: 255, rx: 175, ry: 165, seed: 3 }, { x: 895, y: 385, rx: 165, ry: 265, seed: 4 },
        { x: 1135, y: 420, rx: 150, ry: 250, seed: 5 }, { x: 640, y: 560, rx: 70, ry: 50, seed: 6 }
      ],
      deco: [
        { t: 'waterfall', x: 300, y: 492 }, { t: 'waterfall', x: 760, y: 410 }, { t: 'waterfall', x: 1030, y: 640 }, { t: 'tree', x: 70, y: 270, block: 20 }, { t: 'tree', x: 110, y: 230, block: 20, s: 0.8 }, { t: 'tree', x: 660, y: 345, block: 20 }, { t: 'tree', x: 820, y: 560, block: 20 }
      ],
      pads: []
    },
    {
      id: 'harbor', name: 'Sonnenhafen', tier: 'Leicht', stars: 2,
      desc: 'Ein sonniger Hafen mit Holzstegen als Bauplattformen. Zwei Einflugschneisen vereinen sich vor dem Hafenbecken.',
      hint: 'Zwei Eingänge, gemeinsamer Engpass.',
      theme: { kind: 'harbor', sky: ['#ffb46b', '#ffe9c2'], horizon: '#fff1d1', fog: 'rgba(255,236,200,.55)',
        grass: '#9bdc7a', grassDark: '#62b257', cliff: '#b07a56', cliffDark: '#7a4d34', path: '#e8d3b0', pathEdge: '#b88f65' },
      core: [1196, 196],
      routes: [
        [[-50, 120], [190, 118], [330, 180], [420, 296], [560, 368], [700, 390], [800, 470], [880, 590], [1020, 622], [1140, 540], [1160, 410], [1090, 300], [1000, 222], [1040, 122], [1160, 100], [1196, 196]],
        [[-50, 600], [180, 602], [320, 540], [440, 430], [560, 368], [700, 390], [800, 470], [880, 590], [1020, 622], [1140, 540], [1160, 410], [1090, 300], [1000, 222], [1040, 122], [1160, 100], [1196, 196]]
      ],
      islands: [
        { x: 175, y: 175, rx: 185, ry: 120, seed: 11 }, { x: 180, y: 560, rx: 185, ry: 125, seed: 12 },
        { x: 640, y: 420, rx: 290, ry: 230, seed: 13 }, { x: 1075, y: 380, rx: 190, ry: 310, seed: 14 },
        { dock: true, x: 300, y: 330, w: 150, h: 60 }, { dock: true, x: 860, y: 140, w: 170, h: 56 }, { dock: true, x: 560, y: 660, w: 200, h: 52 }
      ],
      deco: [
        { t: 'tree', x: 90, y: 230, block: 18 }, { t: 'tree', x: 980, y: 520, block: 18 }, { t: 'flowers', x: 640, y: 480 }
      ],
      pads: []
    },
    {
      id: 'peaks', name: 'Frostgipfel', tier: 'Mittel', stars: 3,
      desc: 'Verschneite Himmelsberge mit gefrorenen Wasserfällen. Der Weg windet sich in engen Kehren bergab.',
      hint: 'Sehr langer Weg, aber nur schmale Bauterrassen.',
      theme: { kind: 'snow', sky: ['#5b79c0', '#a9c0ea'], horizon: '#dfe8fa', fog: 'rgba(240,248,255,.6)',
        grass: '#eef6ff', grassDark: '#c4d8f0', cliff: '#7d8ab0', cliffDark: '#525c80', path: '#c9d9ee', pathEdge: '#8ea4c8' },
      core: [600, 652],
      routes: [[[92, -50], [92, 95], [1110, 95], [1186, 165], [1110, 235], [172, 235], [104, 305], [172, 375], [1110, 375], [1186, 445], [1110, 515], [172, 515], [104, 585], [172, 652], [600, 652]]],
      islands: [{ x: 645, y: 370, rx: 640, ry: 345, seed: 21, kind: 'snow' }, { x: 900, y: 650, rx: 200, ry: 70, seed: 22, kind: 'snow' }],
      deco: [
        { t: 'pine', x: 300, y: 165, block: 16 }, { t: 'pine', x: 760, y: 168, block: 16 }, { t: 'pine', x: 520, y: 305, block: 16 }, { t: 'pine', x: 900, y: 305, block: 16 }, { t: 'pine', x: 380, y: 445, block: 16 }, { t: 'pine', x: 980, y: 448, block: 16 }, { t: 'icerock', x: 640, y: 168, block: 18 }
      ],
      pads: []
    },
    {
      id: 'fortress', name: 'Sturmfestung', tier: 'Fortgeschritten', stars: 4,
      desc: 'Steinerne Inseln im Dauergewitter. Zwei völlig getrennte Routen greifen von oben und unten an.',
      hint: 'Zwei getrennte Routen – Verteidigung aufteilen. Leitpylone: +15 % Tempo.',
      theme: { kind: 'storm', sky: ['#2b2f4f', '#5a5f86'], horizon: '#8d90b8', fog: 'rgba(120,125,170,.35)',
        grass: '#6d8f73', grassDark: '#4c6b55', cliff: '#5d5a6e', cliffDark: '#3a374a', path: '#a6a4b8', pathEdge: '#6f6c85' },
      core: [1132, 360],
      routes: [
        [[-50, 120], [260, 120], [340, 60], [600, 60], [700, 140], [600, 230], [420, 232], [360, 290], [480, 318], [760, 300], [880, 180], [1020, 170], [1080, 280], [1132, 360]],
        [[-50, 600], [260, 600], [340, 660], [600, 660], [700, 580], [600, 490], [420, 488], [360, 430], [480, 402], [760, 420], [880, 540], [1020, 550], [1080, 440], [1132, 360]]
      ],
      islands: [
        { x: 330, y: 160, rx: 400, ry: 150, seed: 31, kind: 'stone' }, { x: 330, y: 560, rx: 400, ry: 150, seed: 32, kind: 'stone' },
        { x: 560, y: 360, rx: 230, ry: 100, seed: 33, kind: 'stone' }, { x: 1010, y: 360, rx: 230, ry: 300, seed: 34, kind: 'stone' }
      ],
      deco: [
        { t: 'rock', x: 230, y: 420, block: 16 }
      ],
      pads: [{ x: 520, y: 146, kind: 'pylon' }, { x: 520, y: 574, kind: 'pylon' }, { x: 820, y: 360, kind: 'pylon' }, { x: 960, y: 360, kind: 'pylon' }]
    },
    {
      id: 'temple', name: 'Kristalltempel', tier: 'Fortgeschritten', stars: 4,
      desc: 'Ein uralter Tempel voller leuchtender Kristalle. Der Weg kreuzt sich im Zentrum – Gegner kommen zweimal vorbei.',
      hint: 'Kreuzung im Zentrum. Kristallsockel: +20 % Reichweite.',
      theme: { kind: 'crystal', sky: ['#3d2a6e', '#8a6ad1'], horizon: '#d6b8ff', fog: 'rgba(200,170,255,.35)',
        grass: '#8fd0a8', grassDark: '#5ea684', cliff: '#7a68a8', cliffDark: '#4f4278', path: '#e4daf5', pathEdge: '#a493c9' },
      core: [640, 650],
      routes: [[[-50, 200], [200, 200], [420, 240], [640, 360], [860, 480], [1020, 560], [1145, 470], [1125, 300], [1000, 200], [860, 240], [640, 360], [420, 480], [330, 580], [420, 650], [640, 650]]],
      islands: [
        { x: 640, y: 380, rx: 560, ry: 300, seed: 41, kind: 'crystal' }, { x: 120, y: 200, rx: 150, ry: 110, seed: 42, kind: 'crystal' },
        { x: 640, y: 650, rx: 220, ry: 80, seed: 43, kind: 'crystal' }
      ],
      deco: [
        { t: 'crystal', x: 300, y: 330, block: 20 }, { t: 'crystal', x: 980, y: 380, block: 20, s: 1.2 }, { t: 'crystal', x: 520, y: 120, block: 18, s: 0.9 }, { t: 'crystal', x: 1150, y: 640, block: 18 }, { t: 'crystal', x: 80, y: 560, block: 16, s: 0.8 }, { t: 'flowers', x: 700, y: 560 }, { t: 'flowers', x: 900, y: 330 }
      ],
      pads: [{ x: 640, y: 236, kind: 'crystal' }, { x: 640, y: 486, kind: 'crystal' }, { x: 498, y: 362, kind: 'crystal' }, { x: 782, y: 362, kind: 'crystal' }]
    },
    {
      id: 'ruins', name: 'Verlorene Himmelsstadt', tier: 'Experte', stars: 5,
      desc: 'Die Trümmer einer alten Wolkenmetropole. Drei Routen über zerbrochene Inseln, wenig Bauplatz.',
      hint: 'Drei Routen, kurzer Endspurt, kleine Bauinseln.',
      theme: { kind: 'ruins', sky: ['#1f3b5c', '#6fa0c4'], horizon: '#c8e0f0', fog: 'rgba(190,220,240,.35)',
        grass: '#a3c58a', grassDark: '#6f9a63', cliff: '#8b8172', cliffDark: '#5e564b', path: '#d8d0bd', pathEdge: '#9d927a' },
      core: [1162, 360],
      routes: [
        [[-50, 100], [200, 110], [330, 200], [450, 300], [640, 360], [780, 300], [880, 200], [1000, 200], [1050, 322], [960, 440], [1000, 560], [1120, 560], [1162, 440], [1162, 360]],
        [[-50, 360], [220, 380], [420, 360], [640, 360], [780, 300], [880, 200], [1000, 200], [1050, 322], [960, 440], [1000, 560], [1120, 560], [1162, 440], [1162, 360]],
        [[-50, 620], [200, 610], [330, 520], [450, 420], [640, 360], [780, 300], [880, 200], [1000, 200], [1050, 322], [960, 440], [1000, 560], [1120, 560], [1162, 440], [1162, 360]]
      ],
      islands: [
        { x: 120, y: 160, rx: 130, ry: 95, seed: 51, kind: 'ruin' }, { x: 110, y: 370, rx: 120, ry: 70, seed: 52, kind: 'ruin' },
        { x: 130, y: 585, rx: 135, ry: 95, seed: 53, kind: 'ruin' }, { x: 380, y: 270, rx: 105, ry: 75, seed: 54, kind: 'ruin' },
        { x: 380, y: 480, rx: 105, ry: 75, seed: 55, kind: 'ruin' }, { x: 640, y: 365, rx: 150, ry: 120, seed: 56, kind: 'ruin' },
        { x: 560, y: 170, rx: 85, ry: 60, seed: 57, kind: 'ruin' }, { x: 560, y: 570, rx: 85, ry: 60, seed: 58, kind: 'ruin' },
        { x: 925, y: 270, rx: 160, ry: 130, seed: 59, kind: 'ruin' }, { x: 1075, y: 500, rx: 165, ry: 150, seed: 60, kind: 'ruin' },
        { x: 1180, y: 300, rx: 95, ry: 120, seed: 61, kind: 'ruin' }
      ],
      deco: [
        { t: 'rock', x: 420, y: 540, block: 14 }, { t: 'tree', x: 90, y: 190, block: 16 }, { t: 'tree', x: 1110, y: 640, block: 16 }
      ],
      pads: []
    }
  ];

  const api = { MAPS, W, H, PATH_W };
  root.SkyMaps = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
