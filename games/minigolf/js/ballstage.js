/**
 * ballstage.js – Ball-Anzeige in Solo-Einrichtung und Lobby: Der Stift unten rechts am Ball wählt die Ballspur,
 * die ausgerüstete Spur strömt dort durchgehend aus dem Ball (Canvas 2D, Werte wie auf der Bahn: render/balls.js).
 * Freischalten und Ausrüsten rechnet der Server (progress.js).
 */
import { R } from './core/const.js';
import { TRAILS, trailId } from './render/balls.js';

const BALL_PX = 32;      // Ballradius in der 72-px-Anzeige
const SPEED = 190;       // px/s, mit denen die Spur nach links wegzieht
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = n => '#' + n.toString(16).padStart(6, '0');
const calm = () => {
  const cl = document.documentElement.classList;
  return cl.contains('c-reduce-motion') || (!cl.contains('c-full-motion') && matchMedia('(prefers-reduced-motion: reduce)').matches);
};
/** Kleine Vorschau einer Spur in der Auswahl: fünf wachsende Punkte */
function dotsHtml(id) {
  const c = TRAILS[id];
  if (!c) return '<span class="trail-none" aria-hidden="true"></span>';
  return `<span class="trail-dots" aria-hidden="true">${[0, 1, 2, 3, 4].map(i => `<i style="background:${c.rainbow ? `hsl(${i * 68},90%,60%)` : hex(c.colors[i % c.colors.length])};--i:${i}"></i>`).join('')}</span>`;
}

export function createBallStages({ current, click, toast }) {
  const stages = [];
  let raf = 0, last = 0;

  /* ───── Spur in der Anzeige ───── */
  function spawn(s, cfg, ox, oy, age) {
    const spread = cfg.spread / R * BALL_PX;
    s.n++;
    s.parts.push({
      x: ox + (Math.random() - 0.5) * spread, y: oy + (Math.random() - 0.5) * spread,
      vx: -SPEED * (0.85 + Math.random() * 0.3), vy: 4 + (Math.random() - 0.5) * 14,
      age, life: cfg.life * (0.8 + Math.random() * 0.4),
      color: cfg.rainbow ? `hsl(${Math.round((s.n * 0.012 % 1) * 360)},90%,60%)` : hex(cfg.colors[(Math.random() * cfg.colors.length) | 0]),
    });
  }
  function step(s, dt) {
    const cfg = TRAILS[s.trail], box = s.stage.getBoundingClientRect(), ball = s.img.getBoundingClientRect();
    if (!cfg || !box.width || !ball.width) return false;
    // Ursprung wandert mit dem wippenden Ball, leicht unterhalb und hinter der Mitte
    const ox = ball.left - box.left - s.stage.clientLeft + ball.width / 2 - 12;
    const oy = ball.top - box.top - s.stage.clientTop + ball.height / 2 + 9;
    for (const p of s.parts) p.age += dt;
    s.acc += dt;
    const m = Math.min(120, Math.floor(s.acc / cfg.every));
    s.acc -= Math.floor(s.acc / cfg.every) * cfg.every;
    // über die vergangene Zeit verteilt, damit auch bei wenigen Bildern keine Lücken entstehen
    for (let j = 0; j < m; j++) spawn(s, cfg, ox, oy, j * cfg.every);
    s.parts = s.parts.filter(p => p.age < p.life);
    return true;
  }
  function draw(s) {
    const cfg = TRAILS[s.trail], c = s.canvas, w = c.clientWidth, h = c.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1), g = c.getContext('2d');
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!cfg) return;
    // älteste zuerst, junge Punkte liegen oben
    for (const p of s.parts.slice().sort((a, b) => b.age - a.age)) {
      const k = 1 - p.age / p.life;
      g.globalAlpha = (cfg.twinkle ? 0.55 + 0.45 * Math.sin(p.age * 40) : 1) * 0.85 * k;
      g.fillStyle = p.color;
      g.beginPath(); g.arc(p.x + p.vx * p.age, p.y + p.vy * p.age, 10 * cfg.size * (0.35 + 0.65 * k), 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
  const running = s => s.visible && !!s.trail && !calm();
  function frame(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    last = t;
    for (const s of stages) if (running(s) && step(s, dt)) draw(s);
    raf = stages.some(running) ? requestAnimationFrame(frame) : 0;
  }
  function kick() { if (!raf && stages.some(running)) { last = 0; raf = requestAnimationFrame(frame); } }
  /** Spur sofort in voller Länge zeigen (beim Einblenden, nach der Wahl und als Standbild bei „weniger Bewegung“) */
  function prime(s) {
    s.parts = []; s.acc = 0;
    if (s.visible && s.trail) for (let i = 0; i < 30; i++) step(s, 0.035);
    if (s.visible) draw(s);
  }
  // Nur sichtbare Anzeigen laufen (im Spiel oder bei zugeklappter Auswahl steht alles still)
  const seen = new IntersectionObserver(list => {
    for (const e of list) {
      const s = stages.find(x => x.stage === e.target);
      if (!s) continue;
      s.visible = e.isIntersecting;
      if (s.visible) prime(s); else close(s);
    }
    kick();
  });

  /* ───── Auswahl über den Stift ───── */
  function pickHtml(s) {
    const acc = window.SpioniroAccount, P = window.SpioniroProgress;
    const note = t => `<p class="trail-note">${esc(t)}</p>`;
    if (!(acc && acc.isLoggedIn && acc.isLoggedIn())) return note('Ballspuren gibt es mit Konto – du schaltest sie über dein Level frei.');
    const d = P && P.cached && P.cached();
    if (!d || !Array.isArray(d.catalog)) return note(s.failed ? 'Gerade nicht verfügbar.' : 'Wird geladen …');
    const cur = (d.equipped && d.equipped.trail) || '';
    const opt = (key, label, locked) => `<button type="button" role="radio" class="trail-opt${cur === key ? ' is-on' : ''}" aria-checked="${cur === key}" data-trail="${esc(key)}"${locked || s.busy ? ' disabled' : ''}${locked ? ' data-locked' : ''}>${dotsHtml(trailId(key))}<span><b>${esc(label)}</b>${locked ? `<small>${esc(locked)}</small>` : ''}</span></button>`;
    const list = d.catalog.filter(r => r.kind === 'trail' && r.key).sort((a, b) => a.threshold - b.threshold);
    return opt('', 'Keine Spur', '') + list.map(r => opt(r.key, r.label || r.key, r.unlocked ? '' : r.track === 'level' ? 'ab Level ' + r.threshold : 'noch gesperrt')).join('');
  }
  function drawPick(s) {
    if (s.pick.hidden) return;
    const focused = s.pick.contains(document.activeElement) ? document.activeElement.dataset.trail : null;
    s.pick.innerHTML = pickHtml(s);
    if (focused != null) { const b = s.pick.querySelector(`[data-trail="${CSS.escape(focused)}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  function close(s) {
    if (s.pick.hidden) return;
    s.pick.hidden = true; s.btn.setAttribute('aria-expanded', 'false');
  }
  function open(s) {
    stages.forEach(close);
    s.pick.hidden = false; s.failed = false; s.btn.setAttribute('aria-expanded', 'true');
    drawPick(s);
    const P = window.SpioniroProgress, acc = window.SpioniroAccount;
    if (P && acc && acc.isLoggedIn && acc.isLoggedIn()) P.me(true).then(() => drawPick(s)).catch(() => { s.failed = true; drawPick(s); });
  }
  async function choose(s, key) {
    const P = window.SpioniroProgress;
    if (!P || s.busy) return;
    if (key === (P.equipped('trail') || '')) { close(s); return; }
    s.busy = true; drawPick(s);
    try { await P.equip('trail', key); close(s); s.btn.focus({ preventScroll: true }); }
    catch (e) { toast(e.message || 'Fehler'); }
    finally { s.busy = false; drawPick(s); sync(); }
  }
  document.addEventListener('pointerdown', e => { for (const s of stages) if (!s.view.contains(e.target)) close(s); }, true);
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    for (const s of stages) if (!s.pick.hidden) { e.preventDefault(); e.stopPropagation(); close(s); s.btn.focus({ preventScroll: true }); }
  }, true);

  /** Ball-Anzeige (.ball-view aus main.js) anbinden */
  function mount(root) {
    const view = root.querySelector('.ball-view');
    const s = {
      view, stage: view.querySelector('.ball-stage'), canvas: view.querySelector('.ball-trail'), img: view.querySelector('.ball-prev'),
      btn: view.querySelector('.trail-btn'), pick: view.querySelector('.trail-pick'),
      trail: current(), parts: [], acc: 0, n: 0, visible: false, busy: false, failed: false,
    };
    s.btn.addEventListener('click', () => { click(); if (s.pick.hidden) open(s); else close(s); });
    s.pick.addEventListener('click', e => { const b = e.target.closest('[data-trail]'); if (b && !b.disabled) { click(); choose(s, b.dataset.trail); } });
    stages.push(s);
    seen.observe(s.stage);
  }
  /** Ausgerüstete Spur und offene Auswahl neu zeichnen */
  function sync() {
    const t = current();
    for (const s of stages) {
      if (s.trail !== t) { s.trail = t; prime(s); }
      s.stage.dataset.trail = t;
      drawPick(s);
    }
    kick();
  }
  return { mount, sync };
}
