#!/usr/bin/env node
/**
 * generate-geo-spots.mjs – GeoGuessr „echter Zufall“: würfelt Punkte innerhalb der Landesgrenzen und behält die,
 * an denen im Umkreis von 1 km ein offizielles Google-Straßenbild mit Nachbarbildern liegt.
 * Ergebnis: games/geo/spots.js (gespeichert wird nur der selbst gewürfelte Punkt + Hinweis auf den nächsten Ort).
 * Danach `npm run db:geo` (baut die SQL).
 *
 * Voraussetzungen: laufender lokaler Server unter einer für den Google-Schlüssel freigegebenen Adresse
 * (Standard http://127.0.0.1:3000), Playwright, Ländergrenzen als GeoJSON (gemeinfrei: Natural Earth
 * „ne_50m_admin_0_countries.geojson“, nicht ins Repo legen). Lehnt Google die Adresse ab, bricht das Skript ab.
 * Vor großen Läufen Nutzung/Kosten in der Google Cloud Console prüfen.
 *
 * Aufruf:
 *   node scripts/generate-geo-spots.mjs <grenzen.geojson> --scope eu|rest --max <Anfragen> --target <neue Stellen>
 *   node scripts/generate-geo-spots.mjs --import <stellen.json …>      # Liste [{country,lat,lng,hint}] übernehmen
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const L = require('../games/geo/logic.js');
const Towns = require('../games/geo/locations.js');
const OUT = join(ROOT, 'games', 'geo', 'spots.js');

// Ländercode (Natural Earth ADM0_A3) → Name wie im Ortspool
const CODES = Object.fromEntries(('AUT:Österreich,BEL:Belgien,BGR:Bulgarien,HRV:Kroatien,CYP:Zypern,CZE:Tschechien,DNK:Dänemark,EST:Estland,FIN:Finnland,FRA:Frankreich,DEU:Deutschland,GRC:Griechenland,HUN:Ungarn,IRL:Irland,ITA:Italien,LVA:Lettland,LTU:Litauen,LUX:Luxemburg,MLT:Malta,NLD:Niederlande,POL:Polen,PRT:Portugal,ROU:Rumänien,SVK:Slowakei,SVN:Slowenien,ESP:Spanien,SWE:Schweden,'
  + 'CHE:Schweiz,GBR:Vereinigtes Königreich,NOR:Norwegen,ISL:Island,SRB:Serbien,BIH:Bosnien und Herzegowina,MNE:Montenegro,MKD:Nordmazedonien,ALB:Albanien,TUR:Türkei,UKR:Ukraine,RUS:Russland,AND:Andorra,MCO:Monaco,FRO:Färöer,IMN:Isle of Man,JEY:Jersey,ISR:Israel,JOR:Jordanien,ARE:Vereinigte Arabische Emirate,QAT:Katar,JPN:Japan,KOR:Südkorea,TWN:Taiwan,HKG:Hongkong,MAC:Macau,SGP:Singapur,MYS:Malaysia,THA:Thailand,IDN:Indonesien,PHL:Philippinen,KHM:Kambodscha,LAO:Laos,LKA:Sri Lanka,BGD:Bangladesch,IND:Indien,MNG:Mongolei,KAZ:Kasachstan,KGZ:Kirgisistan,BRN:Brunei,AUS:Australien,NZL:Neuseeland,GUM:Guam,USA:USA,PRI:Puerto Rico,CAN:Kanada,GRL:Grönland,BMU:Bermuda,MEX:Mexiko,GTM:Guatemala,CRI:Costa Rica,PAN:Panama,DOM:Dominikanische Republik,CUW:Curaçao,COL:Kolumbien,ECU:Ecuador,PER:Peru,BOL:Bolivien,CHL:Chile,ARG:Argentinien,URY:Uruguay,BRA:Brasilien,PRY:Paraguay,ZAF:Südafrika,BWA:Botsuana,KEN:Kenia,UGA:Uganda,RWA:Ruanda,GHA:Ghana,NGA:Nigeria,SEN:Senegal,TUN:Tunesien,MDG:Madagaskar,LSO:Lesotho,SWZ:Eswatini')
  .split(',').map(x => x.split(':')));
const REGION = Object.fromEntries(Towns.map(t => [t.country, t.region]));

// Hinweis für die Auflösung: nächster Ort aus der Städteliste mit Entfernung
function hint(s) {
  let best = null, d = Infinity;
  for (const t of Towns) if (t.country === s.country) { const m = L.distanceM(s.lat, s.lng, t.lat, t.lng); if (m < d) { d = m; best = t; } }
  return d < 3000 ? 'Bei ' + best.name : Math.round(d / 1000) + ' km von ' + best.name;
}

const load = () => (existsSync(OUT) ? require(OUT) : []);
function save(spots) {
  const countries = [...new Set(spots.map(s => s.country))].sort((a, b) => a.localeCompare(b, 'de'));
  const q = s => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  writeFileSync(OUT, `/**
 * spots.js – GeoGuessr „echter Zufall“: ${spots.length} gewürfelte Stellen mit geprüftem Straßenbild (Umkreis 1 km).
 *   GENERIERT von scripts/generate-geo-spots.mjs – nicht von Hand bearbeiten. IDs ab 100001, nie wiederverwenden.
 *   Wird im Spiel erst geladen, wenn eine Partie mit Zufallsstellen gespielt wird.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GeoSpots = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var C = [${countries.map(c => `[${q(c)}, ${q(REGION[c])}]`).join(', ')}];
  var S = [
${spots.map(s => `    [${s.id}, ${countries.indexOf(s.country)}, ${s.lat}, ${s.lng}, ${q(s.name)}]`).join(',\n')}
  ];
  return S.map(function (s) { return { id: s[0], name: s[4], country: C[s[1]][0], region: C[s[1]][1], lat: s[2], lng: s[3], kind: 'random' }; });
});
`);
}
function append(spots, list) {
  let id = spots.reduce((m, s) => Math.max(m, s.id), 100000);
  const have = new Set(spots.map(s => s.lat + ',' + s.lng));
  for (const s of list) {
    if (!REGION[s.country] || have.has(s.lat + ',' + s.lng)) continue;
    spots.push({ id: ++id, name: s.hint || hint(s), country: s.country, lat: s.lat, lng: s.lng });
  }
}

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const spots = load().slice();

if (args[0] === '--import') {
  for (const f of args.slice(1)) append(spots, JSON.parse(readFileSync(f, 'utf8')));
  save(spots);
  console.log(`✓ games/geo/spots.js: ${spots.length} Stellen`);
} else {
  if (!args[0] || args[0].startsWith('--')) { console.error('Aufruf: node scripts/generate-geo-spots.mjs <grenzen.geojson> --scope eu|rest --max 3000 --target 1000'); process.exit(1); }
  const scope = opt('scope', 'eu'), maxReq = Number(opt('max', 600)), target = Number(opt('target', 200)), base = opt('base', 'http://127.0.0.1:3000');
  const countries = [];
  for (const f of JSON.parse(readFileSync(args[0], 'utf8')).features) {
    const country = CODES[f.properties.ADM0_A3];
    if (!country || L.isEu(country) !== (scope === 'eu')) continue;
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
      // EU: ohne Überseegebiete
      .filter(p => scope !== 'eu' || p[0].every(([x, y]) => y > 27 && y < 72 && x > -32 && x < 35))
      .map(rings => {
        const xs = rings[0].map(c => c[0]), ys = rings[0].map(c => c[1]);
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        let a = 0; for (let i = 0; i < rings[0].length - 1; i++) a += rings[0][i][0] * rings[0][i + 1][1] - rings[0][i + 1][0] * rings[0][i][1];
        return { rings, box, area: Math.abs(a / 2) * Math.cos((box[1] + box[3]) / 2 * Math.PI / 180) };
      });
    const area = polys.reduce((s, p) => s + p.area, 0);
    countries.push({ country, polys, area, weight: Math.sqrt(area) + 0.3 });   // große Länder öfter, kleine nicht unsichtbar
  }
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
  const weighted = (list, key) => { let r = Math.random() * list.reduce((s, x) => s + x[key], 0); for (const x of list) if ((r -= x[key]) <= 0) return x; return list[list.length - 1]; };
  const randomPoint = () => {
    const c = weighted(countries, 'weight'), p = weighted(c.polys, 'area');
    for (;;) {
      const x = p.box[0] + Math.random() * (p.box[2] - p.box[0]), y = p.box[1] + Math.random() * (p.box[3] - p.box[1]);
      if (inRing(x, y, p.rings[0]) && !p.rings.slice(1).some(h => inRing(x, y, h))) return { country: c.country, lat: +y.toFixed(5), lng: +x.toFixed(5) };
    }
  };

  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const found = [];
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    let refused = '';
    page.on('console', m => { const t = m.text(); if (/RefererNotAllowed|InvalidKey|ApiNotActivated|BillingNotEnabled/.test(t)) refused = /\w+MapError/.exec(t)?.[0] || 'abgelehnt'; });
    await page.goto(base + '/games/geo/');
    await page.waitForFunction(() => window.ENV && window.ENV.GOOGLE_MAPS_API_KEY);
    // Erst eine Karte anlegen: nur so prüft Google, ob diese Adresse für den Schlüssel freigegeben ist
    await page.evaluate(() => new Promise((ok, fail) => {
      window.__cb = ok; window.gm_authFailure = () => { window.__refused = true; };
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(window.ENV.GOOGLE_MAPS_API_KEY) + '&v=weekly&loading=async&callback=__cb';
      s.onerror = () => fail(new Error('Maps nicht ladbar')); document.head.appendChild(s);
    }).then(async () => {
      const { Map } = await google.maps.importLibrary('maps'); await google.maps.importLibrary('streetView');
      const el = document.createElement('div'); el.style.cssText = 'width:200px;height:200px'; document.body.appendChild(el); new Map(el, { center: { lat: 50, lng: 10 }, zoom: 3 });
      const svc = new google.maps.StreetViewService();
      window.probe = async p => {
        try {
          const { data: d } = await svc.getPanorama({ location: { lat: p.lat, lng: p.lng }, radius: 1000, source: google.maps.StreetViewSource.OUTDOOR, preference: google.maps.StreetViewPreference.NEAREST });
          return { hit: !!(d.links && d.links.length) && (!d.copyright || /google/i.test(d.copyright)) };
        } catch (e) { return /ZERO_RESULTS|NOT_FOUND/.test(String(e.code || e.message)) ? { hit: false } : { error: true }; }
      };
    }));
    await page.waitForTimeout(6000);
    if (refused || await page.evaluate(() => window.__refused)) throw new Error('Google lehnt diese Adresse/den Schlüssel ab (' + (refused || 'auth') + ') – abgebrochen: ' + base);
    let sent = 0, errors = 0;
    while (sent < maxReq && found.length < target) {
      const batch = Array.from({ length: Math.min(6, maxReq - sent) }, randomPoint);
      const results = await page.evaluate(b => Promise.all(b.map(window.probe)), batch);
      sent += batch.length;
      results.forEach((r, i) => { if (r.error) errors++; else if (r.hit) found.push(batch[i]); });
      if (refused || (errors > 20 && errors > sent / 2)) break;
      await page.waitForTimeout(120);
    }
    console.log(`${sent} Anfragen, ${found.length} Treffer, ${errors} Fehler`);
  } finally {
    await browser.close();
    if (found.length) { append(spots, found); save(spots); console.log(`✓ games/geo/spots.js: ${spots.length} Stellen`); }
  }
}
