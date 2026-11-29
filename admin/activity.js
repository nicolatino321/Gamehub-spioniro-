/**
 * activity.js – Aktivität wie bei GitHub (window.SpioniroAdminActivity). Genutzt von der Admin-Konsole (/admin/) und
 * der Admin-Schnellansicht (account-ui.js). Daten: supabase/schema/89_admin_konsole.sql (activity_days / activity_heat).
 *
 *   SpioniroAdminActivity.daysHtml(days, { players: true })  → Kästchen-Raster der letzten 53 Wochen (Mo–So)
 *        days = [{ d: 'JJJJ-MM-TT', m: Minuten, n: Spieler (nur gesamt) }]
 *   SpioniroAdminActivity.heatHtml(heat, weeks, { average })  → Wochentag × Uhrzeit (7 × 24), heat = [[Minuten × 24] × 7]
 *        average: Felder als „Ø gleichzeitig online“ beschriften (gesamt), sonst als Minuten je Woche (eine Person)
 *   SpioniroAdminActivity.summary(days)                       → { total, activeDays, best, streak }
 */
window.SpioniroAdminActivity = (function () {
  'use strict';
  const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const fmtMin = m => m >= 90 ? (Math.round(m / 6) / 10).toLocaleString('de-DE') + ' Std.' : Math.round(m) + ' Min.';

  function css() {
    if (document.getElementById('sp-activity-css')) return;
    const s = document.createElement('style');
    s.id = 'sp-activity-css';
    s.textContent = `
.spa{max-width:100%;min-width:0;--spa0:rgba(140,140,180,.14);--spa1:#2b5f43;--spa2:#2f8a57;--spa3:#3cba6e;--spa4:#5cf490;font-size:11px;color:var(--muted,#989db5)}
.spa-scroll{overflow-x:auto;padding-bottom:4px;direction:rtl;width:100%;max-width:100%}
.spa-scroll>*{direction:ltr}
.spa-days{display:grid;grid-template-rows:14px repeat(7,12px);grid-auto-flow:column;grid-auto-columns:12px;gap:3px;width:max-content}
.spa-days .lbl{font-size:10px;line-height:12px;white-space:nowrap;overflow:visible}
.spa-c{width:12px;height:12px;border-radius:3px;background:var(--spa0)}
.spa-c.l1{background:var(--spa1)}.spa-c.l2{background:var(--spa2)}.spa-c.l3{background:var(--spa3)}.spa-c.l4{background:var(--spa4)}
.spa-c.future{background:transparent}
.spa-wd{display:grid;grid-template-rows:14px repeat(7,12px);gap:3px;margin-right:4px;font-size:10px;line-height:12px}
.spa-row{display:flex;align-items:flex-start;width:max-content}
.spa-legend{display:flex;align-items:center;gap:4px;margin-top:6px;flex-wrap:wrap}
.spa-legend .spa-c{display:inline-block}
.spa-heat{display:grid;grid-template-columns:22px repeat(24,minmax(10px,1fr));gap:2px;min-width:300px}
.spa-heat .h{font-size:9px;text-align:center}
.spa-heat .w{font-size:10px;line-height:14px}
.spa-heat .spa-c{width:auto;height:14px;border-radius:3px}
.spa-sum{display:flex;gap:14px;flex-wrap:wrap;margin:0 0 8px;font-size:12px}
.spa-sum b{color:var(--text,#f6f5ff);font-size:15px;display:block}
.spa h4{margin:12px 0 6px;font-size:13px;color:var(--text,#f6f5ff)}`;
    document.head.appendChild(s);
  }
  // Stufen relativ zum stärksten Wert (Viertel), wie bei GitHub
  const level = (v, max) => !v ? 0 : max <= 0 ? 1 : Math.min(4, 1 + Math.floor((v / max) * 3.999));

  function summary(days) {
    const list = Array.isArray(days) ? days : [];
    const total = list.reduce((a, d) => a + (d.m || 0), 0);
    let best = null; list.forEach(d => { if (!best || d.m > best.m) best = d; });
    // aktuelle Serie aktiver Tage (bis gestern oder heute)
    const set = new Set(list.filter(d => d.m > 0).map(d => d.d));
    let streak = 0; const t = new Date(); if (!set.has(iso(t))) t.setDate(t.getDate() - 1);
    while (set.has(iso(t))) { streak++; t.setDate(t.getDate() - 1); }
    return { total, activeDays: set.size, best, streak };
  }

  function daysHtml(days, opts) {
    css(); opts = opts || {};
    const map = new Map((Array.isArray(days) ? days : []).map(d => [d.d, d]));
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const start = new Date(today); start.setDate(start.getDate() - 52 * 7 - ((today.getDay() + 6) % 7));   // Montag vor 52 Wochen
    const max = Math.max(0, ...Array.from(map.values(), d => d.m || 0));
    let cells = '', lastMonth = -1;
    for (let w = 0; w < 53; w++) {
      const monday = new Date(start); monday.setDate(start.getDate() + w * 7);
      const label = monday.getMonth() !== lastMonth && monday.getDate() <= 7 ? MON[monday.getMonth()] : '';
      if (label) lastMonth = monday.getMonth();
      cells += `<span class="lbl">${label}</span>`;
      for (let k = 0; k < 7; k++) {
        const day = new Date(monday); day.setDate(monday.getDate() + k);
        if (day > today) { cells += '<span class="spa-c future"></span>'; continue; }
        const d = map.get(iso(day)), m = d ? d.m : 0;
        const title = `${WD[k]} ${day.toLocaleDateString('de-DE')}: ${m ? fmtMin(m) + ' online' : 'nicht online'}${opts.players && d && d.n ? ' · ' + d.n + (d.n === 1 ? ' Spieler' : ' Spieler') : ''}`;
        cells += `<span class="spa-c l${level(m, max)}" title="${esc(title)}"></span>`;
      }
    }
    const s = summary(days);
    return `<div class="spa"><div class="spa-sum"><span><b>${fmtMin(s.total)}</b>online im letzten Jahr</span><span><b>${s.activeDays}</b>aktive Tage</span>
      <span><b>${s.streak}</b>Tage in Folge</span>${s.best ? `<span><b>${fmtMin(s.best.m)}</b>Rekordtag ${esc(new Date(s.best.d + 'T12:00').toLocaleDateString('de-DE'))}</span>` : ''}</div>
      <div class="spa-scroll"><div class="spa-row"><div class="spa-wd"><span></span>${WD.map((w, i) => `<span>${i % 2 ? '' : w}</span>`).join('')}</div><div class="spa-days">${cells}</div></div></div>
      <div class="spa-legend">weniger <span class="spa-c"></span><span class="spa-c l1"></span><span class="spa-c l2"></span><span class="spa-c l3"></span><span class="spa-c l4"></span> mehr</div></div>`;
  }

  function heatHtml(heat, weeks, opts) {
    css(); opts = opts || {}; weeks = weeks || 8;
    const rows = Array.isArray(heat) && heat.length === 7 ? heat : Array.from({ length: 7 }, () => Array(24).fill(0));
    const max = Math.max(0, ...rows.flat());
    let html = '<span></span>' + Array.from({ length: 24 }, (_, h) => `<span class="h">${h % 3 ? '' : h}</span>`).join('');
    let best = null;
    rows.forEach((r, w) => {
      html += `<span class="w">${WD[w]}</span>`;
      r.forEach((m, h) => {
        if (!best || m > best.m) best = { w, h, m };
        const val = opts.average ? `Ø ${(m / 60 / weeks).toLocaleString('de-DE', { maximumFractionDigits: 1 })} gleichzeitig online` : `${fmtMin(m / weeks)} je Woche`;
        html += `<span class="spa-c l${level(m, max)}" title="${esc(`${WD[w]} ${pad(h)}–${pad((h + 1) % 24)} Uhr: ${val}`)}"></span>`;
      });
    });
    const top = best && best.m > 0 ? `Am meisten los: <b style="color:var(--text,#f6f5ff)">${WD[best.w]} ${pad(best.h)}–${pad((best.h + 1) % 24)} Uhr</b>` : 'Noch keine Daten.';
    return `<div class="spa"><p class="spa-sum" style="display:block">${top} · letzte ${weeks} Wochen, Uhrzeiten Berlin</p><div class="spa-scroll"><div class="spa-heat">${html}</div></div></div>`;
  }

  return { daysHtml, heatHtml, summary };
})();
