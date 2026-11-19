/**
 * hud.js – Turbo-Rush-Rennanzeige (DOM) und Minimap (Canvas 2D).
 * Oben mittig die Uhr (Tausendstel), darunter Zwischenzeit gegen die Bestzeit,
 * Runde und Checkpoints; rechts Minimap, unten Tempo; online links die Rangliste.
 */
import { CAR_COLORS } from './physics/cars.js';
import { FLAG } from './track/trackModel.js';

export const colorCss = c => '#' + (CAR_COLORS[c] ? CAR_COLORS[c].hex : 0xffffff).toString(16).padStart(6, '0');

/** m:ss.mmm */
export function formatTime(t) {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const ms = Math.round(t * 1000);
  const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000), r = ms % 1000;
  return `${m}:${String(s).padStart(2, '0')}.${String(r).padStart(3, '0')}`;
}
/** ±s.mmm für Zwischenzeiten */
export function formatDelta(d) {
  const sign = d < 0 ? '−' : '+';
  const ms = Math.round(Math.abs(d) * 1000);
  return `${sign}${Math.floor(ms / 1000)}.${String(ms % 1000).padStart(3, '0')}`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createHud(root, track) {
  const $ = sel => root.querySelector(sel);
  const el = {
    time: $('#hudTime'), split: $('#hudSplit'), lap: $('#hudLap'), cp: $('#hudCp'), best: $('#hudBest'),
    speed: $('#hudSpeed'), board: $('#hudBoard'), msg: $('#hudMsg'), sub: $('#hudSub'), count: $('#hudCount'),
    wrong: $('#hudWrong'), mm: $('#hudMini'),
  };
  const mmCtx = el.mm.getContext('2d');
  let mmBase = null, mmScale = 1, mmOx = 0, mmOz = 0;
  let msgT = 0, splitT = 0, lastBoard = '';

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
    drawTrack(c.getContext('2d'), track, mmScale, mmOx, mmOz, W / 200);
    mmBase = c;
  }
  const mm = (px, pz) => [px * mmScale + mmOx, pz * mmScale + mmOz];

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
    /** Zwischenzeit anzeigen: delta < 0 = schneller als die Bestzeit. */
    split(time, delta, label = '') {
      el.split.innerHTML = `<b>${esc(label)}</b> ${formatTime(time)}${delta == null ? '' : ` <i class="${delta <= 0 ? 'good' : 'bad'}">${formatDelta(delta)}</i>`}`;
      el.split.classList.add('is-on');
      splitT = 2.6;
    },
    setBest(time) { el.best.textContent = time ? `Bestzeit ${formatTime(time)}` : ''; },
    update(dt, race, local, ghostPos) {
      if (msgT > 0) { msgT -= dt; if (msgT <= 0) el.msg.parentElement.classList.remove('is-on'); }
      if (splitT > 0) { splitT -= dt; if (splitT <= 0) el.split.classList.remove('is-on'); }
      if (!local) return;
      const v = local.v;
      el.time.textContent = formatTime(local.finished ? local.finishT : Math.max(0, race.t));
      const lap = Math.min(race.laps, Math.max(1, v.lap));
      el.lap.textContent = local.finished ? 'Ziel' : `Runde ${lap}/${race.laps}`;
      const perLap = race.cps.length + 1;
      const inLap = local.next % perLap;
      el.cp.textContent = local.finished ? '' : `CP ${Math.min(inLap, race.cps.length)}/${race.cps.length}`;
      el.speed.textContent = Math.round(Math.hypot(v.vx, v.vz) * 3.6);
      el.wrong.classList.toggle('is-on', v.wrongWay && !local.finished);
      // Rangliste nur mit mehreren Fahrern
      if (race.racers.length > 1) {
        const list = race.standings || race.racers;
        const sig = list.map(r => r.id + (r.finished ? 'f' + r.finishT.toFixed(2) : '')).join('|');
        if (sig !== lastBoard) {
          lastBoard = sig;
          el.board.innerHTML = list.slice(0, 12).map(r => `<li class="${r === local ? 'me' : ''}${r.finished ? ' fin' : ''}"><span class="r">${r.rank}</span><span class="d" style="background:${colorCss(r.color)}"></span><span class="n">${esc(r.name)}</span>${r.finished ? `<span class="t">${formatTime(r.finishT)}</span>` : ''}</li>`).join('');
        }
      } else if (lastBoard) { el.board.innerHTML = ''; lastBoard = ''; }
      // Minimap
      if (!mmBase) buildMinimap();
      if (mmBase) {
        const W = el.mm.width, H = el.mm.height;
        mmCtx.clearRect(0, 0, W, H);
        mmCtx.drawImage(mmBase, 0, 0);
        const sc = W / 200;
        const dot = (x0, z0, color, r, ring) => {
          const [x, y] = mm(x0, z0);
          mmCtx.beginPath(); mmCtx.arc(x, y, r * sc, 0, Math.PI * 2);
          mmCtx.fillStyle = color; mmCtx.fill();
          mmCtx.lineWidth = 1.8 * sc; mmCtx.strokeStyle = ring; mmCtx.stroke();
        };
        if (ghostPos) dot(ghostPos.x, ghostPos.z, 'rgba(255,255,255,0.55)', 4.4, 'rgba(21,15,43,0.5)');
        for (const r of race.racers) if (r !== local) dot(r.v.x, r.v.z, colorCss(r.color), 4.6, '#150f2b');
        dot(v.x, v.z, colorCss(local.color), 6.5, '#ffffff');
      }
    },
  };
}

/** Strecke auf ein 2D-Canvas zeichnen (Minimap & Vorschau). Farbe = Höhe, Brücken obenauf, Checkpoints markiert. */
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
  const upper = i => track.flags[i] & FLAG.CROSS_UP;
  for (const pass of [0, 1]) {
    x.lineWidth = (opts.width || 9) * lw; x.strokeStyle = '#150f2b';
    x.beginPath();
    for (let i = 0; i < track.n; i++) {
      if (!!upper(i) !== !!pass) continue;
      const [a, b] = P(i), [c, d] = P((i + 1) % track.n);
      x.moveTo(a, b); x.lineTo(c, d);
    }
    x.stroke();
    x.lineWidth = (opts.width ? opts.width - 4 : 5) * lw;
    for (let i = 0; i < track.n; i++) {
      if (!!upper(i) !== !!pass) continue;
      const [a, b] = P(i), [c, d] = P((i + 1) % track.n);
      x.strokeStyle = col(i);
      x.beginPath(); x.moveTo(a, b); x.lineTo(c, d); x.stroke();
    }
  }
  if (opts.checkpoints) {
    for (const s of opts.checkpoints) {
      const f = track.frameAt(s);
      x.beginPath(); x.arc(f.x * scale + ox, f.z * scale + oz, 3.2 * lw, 0, Math.PI * 2);
      x.fillStyle = '#2fd3e0'; x.fill(); x.lineWidth = 1.5 * lw; x.strokeStyle = '#150f2b'; x.stroke();
    }
  }
  const [sx, sy] = P(0);
  x.fillStyle = '#ffffff'; x.strokeStyle = '#150f2b'; x.lineWidth = 2 * lw;
  x.beginPath(); x.arc(sx, sy, 4.4 * lw, 0, Math.PI * 2); x.fill(); x.stroke();
}
