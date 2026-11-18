/* ============================================================================
 * Skyward Defense – Die Rußflotte: Schichtkapseln, Zeppeline, Wellen
 * ----------------------------------------------------------------------------
 * Schichtsystem: Jede Kapsel ist eine Hülle um kleinere Kapseln. Wird die
 * äußere Schicht zerstört, kommt die innere zum Vorschein (children). Schaden
 * = Anzahl abgetragener Schichten; überschüssiger Schaden geht auf das Innere.
 *
 * Felder:
 *   hp        Trefferpunkte DIESER Schicht (meist 1)
 *   speed     px/s auf der Strecke (Welt 1280 × 720)
 *   children  Kapseln, die beim Zerstören freikommen
 *   iron      Eisen: Spitz- und Magie-Treffer prallen ab
 *   dark      Schwarz: Explosionen wirken nicht
 *   white     Weiß: Frost wirkt nicht
 *   boss      Zeppelin-Klasse (groß, eigene Lebensleiste, nicht einfrierbar) = Spezialgegner
 *   trueBoss  echter Boss (Gewitterkoloss, Sturmschmiede): nur diese lösen die Boss-Anzeige aus
 *   cash      Sonderprämie beim Zerstören (Zeppeline)
 * Eigenschaften pro Welle (Modifikatoren): c = getarnt, r = wächst nach,
 * f = verstärkt (doppelte Trefferpunkte bei Eisen, Stein und Zeppelinen).
 * ========================================================================== */
(function (root) {
  'use strict';

  const E = {
    rot:     { name: 'Rot',    color: '#ff4b4b', hp: 1, speed: 72,  r: 13,   children: [], desc: 'Die einfachste Kapsel. Eine Schicht.' },
    blau:    { name: 'Blau',   color: '#3f8cff', hp: 1, speed: 96,  r: 13.5, children: ['rot'], desc: 'Etwas schneller. Wird zu Rot.' },
    gruen:   { name: 'Grün',   color: '#3ddc5a', hp: 1, speed: 122, r: 14,   children: ['blau'], desc: 'Schnell. Wird zu Blau.' },
    gelb:    { name: 'Gelb',   color: '#ffd23f', hp: 1, speed: 205, r: 14.5, children: ['gruen'], desc: 'Deutlich schneller. Wird zu Grün.' },
    rosa:    { name: 'Rosa',   color: '#ff7ac8', hp: 1, speed: 232, r: 15,   children: ['gelb'], desc: 'Sehr schnell. Wird zu Gelb.' },
    schwarz: { name: 'Schwarz', color: '#2b2738', hp: 1, speed: 122, r: 12,  children: ['rosa', 'rosa'], dark: true, desc: 'Klein und rußig: Explosionen wirken nicht. Zerfällt in 2 × Rosa.' },
    weiss:   { name: 'Weiß',   color: '#f4f7ff', hp: 1, speed: 134, r: 12,   children: ['rosa', 'rosa'], white: true, desc: 'Eisig: Frost wirkt nicht. Zerfällt in 2 × Rosa.' },
    eisen:   { name: 'Eisen',  color: '#8b93a6', hp: 4, speed: 66,  r: 16, children: ['schwarz', 'schwarz'], iron: true, desc: 'Genietete Eisenhülle (4 Treffer): Speere, Pfeile und Magie prallen ab. Zerfällt in 2 × Schwarz.' },
    sturm:   { name: 'Sturm',  color: '#5b5f7a', hp: 1, speed: 122, r: 16, children: ['schwarz', 'weiss'], dark: true, white: true, desc: 'Gestreift mit Blitzmuster: weder Explosionen noch Frost wirken. Zerfällt in Schwarz + Weiß.' },
    prisma:  { name: 'Prisma', color: '#c86bff', hp: 1, speed: 150, r: 16.5,   children: ['sturm', 'sturm'], desc: 'Schillernde Mehrfachhülle. Zerfällt in 2 × Sturm.' },
    stein:   { name: 'Stein',  color: '#c0773e', hp: 10, speed: 165, r: 17.5,  children: ['prisma', 'prisma'], desc: 'Gebrannte Steinhülle mit 10 Trefferpunkten. Schnell! Zerfällt in 2 × Prisma.' },

    zepp:    { name: 'Rußzeppelin', color: '#3a3f5c', hp: 200, speed: 62, r: 30, boss: true, cash: 60,
      children: ['stein', 'stein', 'stein', 'stein'], desc: 'Gepanzertes Luftschiff (200 TP). Setzt 4 × Stein frei.' },
    kreuzer: { name: 'Panzerkreuzer', color: '#9c2f3a', hp: 700, speed: 34, r: 38, boss: true, cash: 150,
      children: ['zepp', 'zepp', 'zepp', 'zepp'], desc: 'Schwerer Kreuzer (700 TP). Setzt 4 Rußzeppeline frei.' },
    jaeger:  { name: 'Schattenjäger', color: '#4b2f6e', hp: 240, speed: 105, r: 27, boss: true, camo: true, dark: true, cash: 80,
      children: ['stein', 'stein', 'stein', 'stein'], desc: 'Schnelles Tarnschiff (240 TP): getarnt, Explosionen wirken nicht. Setzt 4 getarnte Steine frei.' },
    koloss:  { name: 'Gewitterkoloss', color: '#2f5b4a', hp: 4000, speed: 22, r: 48, boss: true, trueBoss: true, cash: 400,
      children: ['kreuzer', 'kreuzer', 'zepp', 'zepp'], desc: 'Fliegende Festung (4.000 TP). Setzt 2 Kreuzer und 2 Zeppeline frei.' },
    schmiede:{ name: 'Sturmschmiede', color: '#5a3a2a', hp: 22000, speed: 14, r: 58, boss: true, trueBoss: true, final: true, cash: 2500,
      children: [], phases: [0.66, 0.33], escort: ['zepp', 'zepp', 'jaeger'], escortStein: 12,
      desc: 'Die fliegende Fabrik der Rußflotte (22.000 TP). Ruft bei 66 % und 33 % Verstärkung.' }
  };
  const LAYERS = ['rot', 'blau', 'gruen', 'gelb', 'rosa', 'schwarz', 'weiss', 'eisen', 'sturm', 'prisma', 'stein'];
  const BOSSES = ['zepp', 'kreuzer', 'jaeger', 'koloss', 'schmiede'];
  const ORDER = LAYERS.concat(BOSSES);

  const MODS = {
    c: { id: 'camo', name: 'Getarnt', desc: 'Nur Türme mit Tarnsicht können zielen. Flächenschaden trifft trotzdem.' },
    r: { id: 'regen', name: 'Nachwachsend', desc: 'Wächst nach 3 s ohne Treffer um eine Schicht nach (bis zur ursprünglichen Stufe).' },
    f: { id: 'fort', name: 'Verstärkt', desc: 'Eisen, Stein und Zeppeline haben doppelte Trefferpunkte.' }
  };

  /* Gesamte Schichtzahl (RBE) – Durchbruch kostet so viele Leben */
  const RBE = {};
  function rbe(type, fort) {
    const key = type + (fort ? 'f' : '');
    if (RBE[key] != null) return RBE[key];
    const d = E[type];
    let v = d.hp * (fort && (d.iron || type === 'stein' || d.boss) ? 2 : 1);
    for (const c of d.children) v += rbe(c, fort && (E[c].boss || c === 'stein' || E[c].iron));
    RBE[key] = v;
    return v;
  }

  /* Elternkette fürs Nachwachsen: von der Ursprungsstufe zur aktuellen */
  function regrowParent(top, cur) {
    if (top === cur) return null;
    const stack = [[top, null]];
    const parent = {};
    while (stack.length) {
      const [t, p] = stack.pop();
      if (parent[t] !== undefined) continue;
      parent[t] = p;
      for (const c of E[t].children) if (!E[c].boss) stack.push([c, t]);
    }
    return parent[cur] || null;
  }

  const DIFFICULTIES = {
    easy:    { id: 'easy',    name: 'Einfach', lives: 200, cash: 650, cost: 0.9, waves: 40, income: 1.0,  color: '#3ddc84' },
    normal:  { id: 'normal',  name: 'Normal',  lives: 150, cash: 650, cost: 1.1,  waves: 60, income: 1.0,  color: '#ffd23f' },
    hard:    { id: 'hard',    name: 'Schwer',  lives: 100, cash: 650, cost: 1.22, waves: 80, income: 1.0,  color: '#ff8f3d' },
    extreme: { id: 'extreme', name: 'Extrem',  lives: 50,  cash: 650, cost: 1.35, waves: 80, income: 0.9,  color: '#ff4d5e' }
  };

  const CHALLENGES = {
    thrift:  { id: 'thrift',  name: 'Sparkurs',        desc: '40 % weniger Startgeld.' },
    armor:   { id: 'armor',   name: 'Panzerflotte',    desc: 'Eisen, Stein und Zeppeline sind immer verstärkt.' },
    nosell:  { id: 'nosell',  name: 'Kein Rückzug',    desc: 'Türme können nicht verkauft werden.' },
    garrison:{ id: 'garrison',name: 'Kleine Garnison', desc: 'Höchstens 10 Türme gleichzeitig.' }
  };

  /* Wellen: „typ[.mods]*anzahl/abstand@verzögerung“ – Gruppen laufen parallel. */
  const WAVES = [
    null,
    'rot*20/0.9',
    'rot*35/0.6',
    'rot*25/0.6 blau*5/1@8',
    'rot*35/0.5 blau*18/0.7@4',
    'blau*27/0.6 rot*5/1@10',
    'rot*15/0.5 blau*15/0.6@3 gruen*4/1.2@9',
    'rot*20/0.5 blau*25/0.5@4 gruen*5/1@10',
    'rot*10/0.5 blau*20/0.5@2 gruen*14/0.7@7',
    'gruen*30/0.5',
    'blau*100/0.2',
    'gelb*3/1.5 gruen*12/0.6@2 blau*10/0.5@5 rot*10/0.4@9',
    'gruen*10/0.6 blau*15/0.5@3 gelb*5/1@8',
    'blau*50/0.3 gruen*23/0.5@5',
    'rot*50/0.25 blau*15/0.5@3 gruen*10/0.6@6 gelb*9/0.8@9',
    'rot*20/0.4 gruen*12/0.5@4 gelb*5/0.8@8 rosa*3/1.2@11',
    'gruen*20/0.4 gelb*8/0.6@6',
    'gelb.r*8/0.8 gruen*20/0.4@3',
    'gruen*80/0.2',
    'gruen*10/0.4 gelb*14/0.5@4 rosa*5/0.8@8',
    'schwarz*6/1.2 gelb*10/0.5@4',
    'rosa*14/0.5 gelb*10/0.6@4',
    'weiss*16/0.7',
    'schwarz*7/0.9 weiss*7/0.9@5',
    'gruen.c*5/1.2 gelb*15/0.4@3',
    'gelb.r*25/0.4 rosa*10/0.5@6',
    'rosa*23/0.35 sturm*4/1.5@7',
    'rot*100/0.1 blau*60/0.15@2 gruen*45/0.2@4 gelb*45/0.2@6',
    'eisen*6/1.4 rosa*10/0.5@3',
    'gelb*40/0.3 rosa.r*12/0.6@6',
    'eisen*9/1 rosa*20/0.4@4',
    'sturm*10/0.9 schwarz*8/0.8@5',
    'schwarz*25/0.4 weiss*20/0.45@4 gelb.c*8/0.8@8',
    'gelb.c*20/0.4 rosa*15/0.4@5 eisen*6/1@3',
    'gelb*80/0.15 sturm*6/1.2@5',
    'rosa*40/0.3 schwarz*15/0.6@4 prisma*2/2@10',
    'rosa*80/0.12 sturm*10/0.8@4',
    'schwarz*20/0.5 weiss*20/0.5@3 sturm.c*7/1@7 eisen*6/1.5@9',
    'prisma*8/1.1 stein*2/2@8 rosa*40/0.25@2',
    'schwarz*30/0.35 weiss*30/0.35@3 sturm*18/0.6@6 prisma*8/1@10',
    'zepp*1/1@4 rosa*30/0.3',
    'schwarz*60/0.25 sturm*30/0.4@4',
    'prisma*15/0.6 eisen*12/0.7@4',
    'prisma*12/0.6 stein*8/1.2@5',
    'sturm*30/0.4 prisma.r*6/1@6',
    'rosa.c*60/0.2 stein*10/1@5 eisen.f*4/2@8',
    'zepp*2/6 stein*10/0.9@6',
    'rosa.c*70/0.18 prisma.r*12/0.7@6',
    'rosa*120/0.1 stein.r*14/0.8@5',
    'sturm*50/0.25 prisma*18/0.5@4 stein*10/0.9@8',
    'eisen*20/0.6 stein.f*10/1@4 zepp*2/4@10',
    'prisma*40/0.3 stein.c*8/1@6',
    'zepp*2/4 stein.r*20/0.6@3',
    'rosa.c*80/0.12 zepp*3/3@4',
    'stein*40/0.35 zepp*2/5@6',
    'stein.f*30/0.45 prisma.r*30/0.4@3',
    'zepp*6/2 sturm.c*40/0.25@3',
    'jaeger*2/5 stein*30/0.4@3',
    'stein.r*50/0.3 zepp*4/3@6',
    'prisma.rc*50/0.25 zepp.f*3/3@5',
    'kreuzer*1/1@3 stein*20/0.6',
    'zepp*8/1.5 stein.c*30/0.3@4',
    'stein.f*60/0.25 jaeger*3/3@8',
    'stein*120/0.1 prisma*50/0.2@3',
    'zepp.f*8/1.5 kreuzer*1/1@10',
    'kreuzer*2/8 jaeger*4/3@6',
    'stein.rc*80/0.18 zepp*10/1.2@5',
    'zepp.f*12/1 stein.f*60/0.25@3',
    'kreuzer*3/6 sturm.c*100/0.08@3',
    'jaeger*8/1.5 stein*100/0.12@3',
    'kreuzer.f*2/8 zepp*14/0.9@4',
    'stein.fr*120/0.12 zepp.f*10/1@5',
    'kreuzer*4/5 jaeger*6/2@6',
    'zepp.f*20/0.6 stein.c*100/0.12@3',
    'kreuzer*5/4 zepp*16/0.8@5',
    'jaeger.f*8/1.5 kreuzer.f*3/6@5',
    'stein.f*200/0.07 kreuzer*4/4@6',
    'koloss*1/1@3 zepp*20/0.6@8',
    'kreuzer.f*6/3 jaeger*12/1@4',
    'koloss*2/12 kreuzer*4/5@5',
    'schmiede*1/1@3 kreuzer.f*4/6@12 jaeger.f*10/1.5@8'
  ];

  function parseWave(str) {
    if (!str) return [];
    return str.trim().split(/\s+/).map(tok => {
      const m = /^([a-z]+)(?:\.([crf]+))?\*(\d+)\/([\d.]+)(?:@([\d.]+))?$/.exec(tok);
      if (!m || !E[m[1]]) throw new Error('Ungültige Wellengruppe: ' + tok);
      const mods = m[2] || '';
      return { type: m[1], camo: mods.includes('c'), regen: mods.includes('r'), fort: mods.includes('f'), n: +m[3], gap: +m[4], delay: m[5] ? +m[5] : 0 };
    });
  }

  /* Endlos ab Welle 81: deterministisch je Wellennummer, mit wachsendem Tempo und Trefferpunkten. */
  function endlessWave(w) {
    let seed = (w * 2654435761) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const k = w - 80;
    const groups = [];
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    groups.push({ type: pick(['stein', 'stein', 'prisma']), camo: rnd() < 0.4, regen: rnd() < 0.5, fort: rnd() < 0.6, n: 60 + k * 4, gap: Math.max(0.05, 0.14 - k * 0.002), delay: 0 });
    groups.push({ type: pick(['zepp', 'kreuzer', 'jaeger']), camo: false, regen: false, fort: rnd() < 0.5, n: 3 + Math.floor(k / 3), gap: Math.max(0.8, 3 - k * 0.04), delay: 3 });
    if (k % 5 === 0) groups.push({ type: k % 20 === 0 ? 'schmiede' : 'koloss', camo: false, regen: false, fort: k > 10, n: 1 + Math.floor(k / 40), gap: 8, delay: 5 });
    return groups;
  }
  function waveGroups(w) { return w < WAVES.length ? parseWave(WAVES[w]) : endlessWave(w); }

  /* Neue Bedrohungen: Typ bzw. Eigenschaft tritt zum ersten Mal auf */
  const INTRO = {};
  for (let w = 1; w < WAVES.length; w++) for (const g of parseWave(WAVES[w])) {
    if (!INTRO[g.type]) INTRO[g.type] = w;
    if (g.camo && !INTRO['mod:c']) INTRO['mod:c'] = w;
    if (g.regen && !INTRO['mod:r']) INTRO['mod:r'] = w;
    if (g.fort && !INTRO['mod:f']) INTRO['mod:f'] = w;
  }

  /* Wirtschaft */
  function popCash(w) { return w <= 50 ? 1 : w <= 60 ? 0.5 : w <= 85 ? 0.22 : 0.1; }
  function waveBonus(w) { return 110 + 3 * Math.min(w, 80); }
  /* Endlos: Tempo und Trefferpunkte der großen Gegner steigen */
  function endlessSpeed(w) { return w > 80 ? 1 + (w - 80) * 0.02 : 1; }
  function endlessHp(w) { return w > 80 ? 1 + (w - 80) * 0.06 + Math.max(0, w - 100) * 0.05 : 1; }

  const api = { ENEMIES: E, LAYERS, BOSSES, ORDER, MODS, DIFFICULTIES, CHALLENGES, WAVES, INTRO, rbe, regrowParent, parseWave, waveGroups, popCash, waveBonus, endlessSpeed, endlessHp };
  root.SkyEnemies = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
