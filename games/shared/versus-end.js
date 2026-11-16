/**
 * versus-end.js – Gemeinsamer Endstand für 1-gegen-1-Partien (GeoGuessr-Duell, Vier gewinnt).
 *
 *   SpioniroVersusEnd.html({
 *     winner: { avatar: '<html>', name, me, pts: '1.234', ptsLabel: 'Punkte', stat: 'Zeile 2', tag: 'Sieg', attrs: '' },
 *     loser:  { … gleiche Felder … },
 *     tie: false,                        // Unentschieden: keine Krone, keine Tränen
 *   }) → Markup für einen Container mit class="gdf" (Sieger links, Verlierer rechts)
 *   SpioniroVersusEnd.stone(color)      → runder Spielstein als „Profilbild“ (z. B. Vier gewinnt ohne Konto)
 *
 * name/stat/tag/pts werden escaped; avatar und attrs sind fertiges, vertrauenswürdiges Markup des Spiels.
 * Styles: /games/shared/versus-end.css (wird bei Bedarf nachgeladen).
 */
window.SpioniroVersusEnd = (function () {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CROWN = '<svg viewBox="0 0 64 48"><path d="M6 40 3 12l16 13L32 4l13 21 16-13-3 28z" fill="#ffd23f" stroke="#150f2b" stroke-width="4" stroke-linejoin="round"/><circle cx="32" cy="30" r="4.5" fill="#ff5fa2" stroke="#150f2b" stroke-width="3"/></svg>';

  function ensureCss() {
    if (document.querySelector('link[href^="/games/shared/versus-end.css"]')) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/games/shared/versus-end.css?v=1';
    document.head.appendChild(l);
  }
  function side(p, kind) {
    const won = kind === 'win';
    return '<div class="gdf-side ' + kind + (p.me ? ' me' : '') + '">' +
      (won ? '<span class="gdf-crown" aria-hidden="true">' + CROWN + '</span>' : '') +
      '<div class="gdf-av">' + (p.avatar || '') + (kind === 'lose' ? '<i class="gdf-tear t1" aria-hidden="true"></i><i class="gdf-tear t2" aria-hidden="true"></i><i class="gdf-tear t3" aria-hidden="true"></i>' : '') + '</div>' +
      '<span class="gdf-name"' + (p.attrs || '') + '>' + esc(p.name) + (p.me ? ' · Du' : '') + '</span>' +
      (p.pts != null && p.pts !== '' ? '<span class="gdf-pts"><b>' + esc(p.pts) + '</b> ' + esc(p.ptsLabel || 'Punkte') + '</span>' : '') +
      (p.stat ? '<span class="gdf-stat">' + esc(p.stat) + '</span>' : '') +
      '<b class="gdf-tag">' + esc(p.tag || (kind === 'tie' ? 'Unentschieden' : won ? 'Sieg' : 'Niederlage')) + '</b></div>';
  }
  function html(o) {
    ensureCss();
    const tie = !!o.tie;
    return side(o.winner, tie ? 'tie' : 'win') + '<div class="gdf-vs" aria-hidden="true">VS</div>' + side(o.loser, tie ? 'tie' : 'lose');
  }
  function stone(color) {
    return '<span class="gdf-stone" style="--stone:' + esc(color) + '" aria-hidden="true"></span>';
  }
  return { html, stone, ensureCss };
})();
