/**
 * hud.js – Renn-Oberfläche (DOM) und Minimap (Canvas 2D).
 * Bewusst zurückhaltend: wenige, klar gegliederte Elemente am Rand,
 * große Ziffern nur für Platz und Countdown.
 */
import { ITEMS } from './items/items.js';
import { CAR_COLORS } from './physics/cars.js';
import { FLAG } from './track/trackModel.js';

const ICON = {
  nitro: '<svg viewBox="0 0 48 48"><rect x="15" y="12" width="18" height="28" rx="5" fill="#3b6fd1" stroke="#150f2b" stroke-width="3"/><rect x="19" y="6" width="10" height="7" rx="2" fill="#c9ccd4" stroke="#150f2b" stroke-width="3"/><path d="M24 18l-5 9h5l-2 8 7-11h-5l2-6z" fill="#ffd23f" stroke="#150f2b" stroke-width="2" stroke-linejoin="round"/></svg>',
  nitro3: '<svg viewBox="0 0 48 48"><g stroke="#150f2b" stroke-width="2.5"><rect x="4" y="16" width="12" height="22" rx="4" fill="#3b6fd1"/><rect x="18" y="10" width="12" height="28" rx="4" fill="#3b6fd1"/><rect x="32" y="16" width="12" height="22" rx="4" fill="#3b6fd1"/></g><path d="M24 16l-4 8h4l-2 7 6-10h-4l2-5z" fill="#ffd23f" stroke="#150f2b" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  puck: '<svg viewBox="0 0 48 48"><ellipse cx="24" cy="30" rx="17" ry="8" fill="#2b2733" stroke="#150f2b" stroke-width="3"/><ellipse cx="24" cy="25" rx="17" ry="8" fill="#55c4ff" stroke="#150f2b" stroke-width="3"/><path d="M26 18l-6 8h5l-3 5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  drone: '<svg viewBox="0 0 48 48"><g stroke="#150f2b" stroke-width="2.5"><path d="M10 14l10 8M38 14l-10 8M10 34l10-8M38 34l-10-8"/><ellipse cx="10" cy="13" rx="7" ry="2.5" fill="#c9ccd4"/><ellipse cx="38" cy="13" rx="7" ry="2.5" fill="#c9ccd4"/><ellipse cx="10" cy="35" rx="7" ry="2.5" fill="#c9ccd4"/><ellipse cx="38" cy="35" rx="7" ry="2.5" fill="#c9ccd4"/><rect x="17" y="18" width="14" height="12" rx="4" fill="#e8573f"/></g><circle cx="24" cy="24" r="2.6" fill="#ffd23f"/></svg>',
  oil: '<svg viewBox="0 0 48 48"><path d="M8 34c2-6 9-8 16-7s15-1 17 5-9 9-16 8-19 0-17-6z" fill="#2b2540" stroke="#150f2b" stroke-width="3"/><path d="M24 6c5 8 8 12 8 16a8 8 0 0 1-16 0c0-4 3-8 8-16z" fill="#3a3354" stroke="#150f2b" stroke-width="3"/><path d="M20 22a4 4 0 0 0 3 4" stroke="#9f8cff" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>',
  shield: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="17" fill="#8fe3ff" fill-opacity=".55" stroke="#150f2b" stroke-width="3"/><path d="M15 18a12 12 0 0 1 9-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="31" cy="30" r="3" fill="#fff" fill-opacity=".8"/></svg>',
  magnet: '<svg viewBox="0 0 48 48"><path d="M12 10v14a12 12 0 0 0 24 0V10h-8v14a4 4 0 0 1-8 0V10z" fill="#e8573f" stroke="#150f2b" stroke-width="3" stroke-linejoin="round"/><path d="M12 10h8v6h-8zM28 10h8v6h-8z" fill="#c9ccd4" stroke="#150f2b" stroke-width="3"/><path d="M6 38c4-2 8-2 12 0M30 38c4-2 8-2 12 0" stroke="#55c4ff" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>',
  spring: '<svg viewBox="0 0 48 48"><path d="M14 38h20M16 33l16-4M16 25l16-4M16 17l16-4" stroke="#150f2b" stroke-width="6" stroke-linecap="round"/><path d="M14 38h20M16 33l16-4M16 25l16-4M16 17l16-4" stroke="#ffd23f" stroke-width="3" stroke-linecap="round"/><path d="M24 4l6 6h-4v3h-4v-3h-4z" fill="#3ddc84" stroke="#150f2b" stroke-width="2"/></svg>',
  beam: '<svg viewBox="0 0 48 48"><g stroke="#150f2b" stroke-width="2.5"><rect x="18" y="4" width="12" height="9" rx="2" fill="#c9ccd4"/><rect x="5" y="6" width="11" height="5" fill="#3b6fd1"/><rect x="32" y="6" width="11" height="5" fill="#3b6fd1"/></g><path d="M20 14l-6 26h20l-6-26z" fill="#ffd23f" fill-opacity=".85" stroke="#150f2b" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="24" cy="41" rx="11" ry="3" fill="#ff8f3d" stroke="#150f2b" stroke-width="2"/></svg>',
};
export const itemIcon = id => ICON[id] || '';

const colorCss = c => '#' + (CAR_COLORS[c] ? CAR_COLORS[c].hex : 0xffffff).toString(16).padStart(6, '0');
export { colorCss };

export function formatTime(t) {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (s < 10 ? '0' : '') + s.toFixed(2);
}

export function createHud(root, track) {
  const $ = sel => root.querySelector(sel);
  const el = {
    pos: $('#hudPos'), lap: $('#hudLap'), time: $('#hudTime'), item: $('#hudItem'), itemIcon: $('#hudItemIcon'), itemCount: $('#hudItemCount'),
    speed: $('#hudSpeed'), pips: root.querySelectorAll('.hud-pip'), board: $('#hudBoard'), msg: $('#hudMsg'), sub: $('#hudSub'), count: $('#hudCount'),
    wrong: $('#hudWrong'), mm: $('#hudMini'), boost: $('#speedFx'), danger: $('#hudDanger'), lapTimes: $('#hudLapTimes'),
  };
  const mmCtx = el.mm.getContext('2d');
  let mmBase = null, mmScale = 1, mmOx = 0, mmOz = 0;
  let msgT = 0, lastBoard = '', lastItem = '', rollIdx = 0, rollT = 0;
  const ids = Object.keys(ITEMS);

  function buildMinimap() {
    const W = el.mm.width = el.mm.clientWidth * (window.devicePixelRatio || 1);
    const H = el.mm.height = el.mm.clientHeight * (window.devicePixelRatio || 1);
    if (!W || !H) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < track.n; i++) { minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]); minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]); }
    const pad = 14 * (window.devicePixelRatio || 1);
    mmScale = Math.min((W - pad * 2) / (maxX - minX), (H - pad * 2) / (maxZ - minZ));
    mmOx = (W - (maxX - minX) * mmScale) / 2 - minX * mmScale;
    mmOz = (H - (maxZ - minZ) * mmScale) / 2 - minZ * mmScale;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    drawTrack(x, track, mmScale, mmOx, mmOz, W / 200);
    mmBase = c;
  }

  function mm(px, pz) { return [px * mmScale + mmOx, pz * mmScale + mmOz]; }

  return {
    el,
    rebuildMinimap: buildMinimap,
    message(text, sub = '', secs = 1.6, cls = '') {
      el.msg.textContent = text; el.sub.textContent = sub;
      el.msg.parentElement.className = 'hud-center is-on ' + cls;
      msgT = secs;
    },
    countdown(n) {
      if (n == null) { el.count.classList.remove('is-on'); return; }
      el.count.textContent = n;
      el.count.classList.remove('is-on'); void el.count.offsetWidth; el.count.classList.add('is-on');
    },
    update(dt, race, local, time) {
      if (msgT > 0) { msgT -= dt; if (msgT <= 0) el.msg.parentElement.classList.remove('is-on'); }
      if (!local) return;
      const v = local.v;
      const total = race.racers.length;
      el.pos.innerHTML = `<b>${local.rank}</b><small>${ordinal(local.rank)}</small><i>/${total}</i>`;
      const lap = Math.min(race.laps, Math.max(1, v.lap));
      el.lap.textContent = local.finished ? 'Ziel' : `Runde ${lap}/${race.laps}`;
      el.time.textContent = formatTime(Math.max(0, local.finished ? local.finishT : race.t));
      const kmh = Math.round(Math.hypot(v.vx, v.vz) * 3.6);
      el.speed.textContent = kmh;
      el.pips.forEach((p, i) => p.classList.toggle('is-on', v.drift.on && v.drift.level > i));
      el.pips.forEach(p => p.dataset.lvl = v.drift.on ? v.drift.level : 0);
      el.boost.classList.toggle('is-on', v.boostT > 0);
      el.wrong.classList.toggle('is-on', v.wrongWay && !local.finished);
      // Item-Slot
      const it = local.item;
      if (!it) { if (lastItem !== '') { el.itemIcon.innerHTML = ''; el.itemCount.textContent = ''; el.item.classList.remove('has', 'rolling'); lastItem = ''; } }
      else if (it.rollT > 0) {
        rollT -= dt;
        if (rollT <= 0) { rollT = 0.08; rollIdx = (rollIdx + 1) % ids.length; el.itemIcon.innerHTML = ICON[ids[rollIdx]]; el.item.classList.add('has', 'rolling'); lastItem = 'roll'; }
      } else if (lastItem !== it.id + it.uses) {
        el.itemIcon.innerHTML = ICON[it.id]; el.item.classList.remove('rolling'); el.item.classList.add('has');
        el.itemCount.textContent = it.uses > 1 ? '×' + it.uses : '';
        el.item.title = ITEMS[it.id].name + ' – ' + ITEMS[it.id].desc;
        lastItem = it.id + it.uses;
        el.item.classList.remove('pop'); void el.item.offsetWidth; el.item.classList.add('pop');
      }
      // Rangliste (nur bei Änderung neu)
      const list = race.standings || race.racers;
      const sig = list.map(r => r.id + (r.finished ? 'f' : '')).join('|');
      if (sig !== lastBoard) {
        lastBoard = sig;
        el.board.innerHTML = list.slice(0, 12).map(r => `<li class="${r === local ? 'me' : ''}${r.finished ? ' fin' : ''}"><span class="r">${r.rank}</span><span class="d" style="background:${colorCss(r.color)}"></span><span class="n">${esc(r.name)}</span></li>`).join('');
      }
      // Minimap
      if (!mmBase) buildMinimap();
      if (mmBase) {
        const W = el.mm.width, H = el.mm.height;
        mmCtx.clearRect(0, 0, W, H);
        mmCtx.drawImage(mmBase, 0, 0);
        const sc = W / 200;
        for (const e of race.items.entities.values()) {
          if (e.type !== 'drone' && e.type !== 'puck') continue;
          const [x, y] = mm(e.x, e.z);
          mmCtx.fillStyle = e.type === 'drone' ? '#e8573f' : '#55c4ff';
          mmCtx.fillRect(x - 2 * sc, y - 2 * sc, 4 * sc, 4 * sc);
        }
        const drawCar = (r, me) => {
          const [x, y] = mm(r.v.x, r.v.z);
          mmCtx.beginPath(); mmCtx.arc(x, y, (me ? 6.5 : 4.6) * sc, 0, Math.PI * 2);
          mmCtx.fillStyle = colorCss(r.color); mmCtx.fill();
          mmCtx.lineWidth = (me ? 2.6 : 1.6) * sc; mmCtx.strokeStyle = me ? '#ffffff' : '#150f2b'; mmCtx.stroke();
        };
        for (const r of race.racers) if (r !== local) drawCar(r, false);
        drawCar(local, true);
      }
      void time;
    },
  };
}

function ordinal() { return '.'; }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/** Strecke auf ein 2D-Canvas zeichnen (Minimap & Vorschau). Farbe = Höhe, Brücken obenauf. */
export function drawTrack(x, track, scale, ox, oz, lw = 1, opts = {}) {
  let hMin = Infinity, hMax = -Infinity;
  for (let i = 0; i < track.n; i++) { hMin = Math.min(hMin, track.h[i]); hMax = Math.max(hMax, track.h[i]); }
  const P = i => [track.px[i] * scale + ox, track.pz[i] * scale + oz];
  const col = i => {
    const t = (track.h[i] - hMin) / Math.max(1, hMax - hMin);
    const r = Math.round(90 + t * 165), g = Math.round(200 - t * 40), b = Math.round(255 - t * 170);
    return `rgb(${r},${g},${b})`;
  };
  x.lineCap = 'round'; x.lineJoin = 'round';
  // Untere Ebene zuerst, Brücken/Kreuzung oben
  const order = [];
  for (let i = 0; i < track.n; i++) order.push(i);
  const upper = i => track.flags[i] & (FLAG.CROSS_UP);
  for (const pass of [0, 1]) {
    x.lineWidth = (opts.width || 9) * lw; x.strokeStyle = '#150f2b';
    x.beginPath();
    for (const i of order) {
      if (!!upper(i) !== !!pass) continue;
      const j = (i + 1) % track.n;
      const [a, b] = P(i), [c, d] = P(j);
      x.moveTo(a, b); x.lineTo(c, d);
    }
    x.stroke();
    x.lineWidth = (opts.width ? opts.width - 4 : 5) * lw;
    for (const i of order) {
      if (!!upper(i) !== !!pass) continue;
      const j = (i + 1) % track.n;
      const [a, b] = P(i), [c, d] = P(j);
      x.strokeStyle = track.flags[i] & FLAG.TUNNEL ? '#6b6680' : col(i);
      x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke();
    }
  }
  // Abkürzungen (Testvariante): gestrichelte Bahn
  for (const sc of track.features.shortcuts || []) {
    x.save();
    x.setLineDash([3 * lw, 3 * lw]); x.lineWidth = 2.2 * lw; x.strokeStyle = '#c99a5b';
    x.beginPath();
    sc.path.forEach((p, k) => { const px = p.x * scale + ox, py = p.z * scale + oz; if (k) x.lineTo(px, py); else x.moveTo(px, py); });
    x.stroke();
    x.restore();
  }
  // Start
  const [sx, sy] = P(0);
  x.fillStyle = '#ffffff'; x.strokeStyle = '#150f2b'; x.lineWidth = 2 * lw;
  x.beginPath(); x.arc(sx, sy, 4.2 * lw, 0, Math.PI * 2); x.fill(); x.stroke();
  if (opts.features) {
    const mark = (s, color, r = 3.6) => {
      const f = track.frameAt(s);
      x.beginPath(); x.arc(f.x * scale + ox, f.z * scale + oz, r * lw, 0, Math.PI * 2);
      x.fillStyle = color; x.fill(); x.lineWidth = 1.6 * lw; x.strokeStyle = '#150f2b'; x.stroke();
    };
    for (const j of track.features.jumps) mark(j.sLip, '#ffd23f', 4.4);
    for (const b of track.features.boosts) mark(b.s, '#ff8f3d', 2.6);
    for (const r of track.features.itemRows) mark(r.s, '#8fe3ff', 2.8);
  }
}
