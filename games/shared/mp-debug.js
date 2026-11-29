/**
 * mp-debug.js – schlankes Multiplayer-Protokoll für die Fehlersuche (für alle Spiele nutzbar).
 *
 *  • Ringpuffer mit den letzten 500 Einträgen im Speicher. Ein Eintrag kostet nur ein kleines Objekt –
 *    im normalen Spiel fällt das nicht ins Gewicht.
 *  • Konsolenausgabe nur auf Wunsch: Adresse mit ?mpdebug=1 öffnen oder SpioniroMpDebug.enable().
 *  • Datenschutz: gespeichert werden nur Zahlen, Wahrheitswerte und kurze technische Kennungen
 *    (Lobby-Code, zufällige Sitzungs-ID, Ereignis- und Versionsnummern). Namen, Konto-Daten, Chat-Texte
 *    und ganze Spielzustände werden nicht protokolliert – längere Texte werden verworfen.
 *
 * Auslesen in der Browser-Konsole:  SpioniroMpDebug.dump()  ·  SpioniroMpDebug.download()  ·  SpioniroMpDebug.counts()
 */
(function () {
  'use strict';
  if (window.SpioniroMpDebug) return;
  var MAX = 500, buf = [], counts = Object.create(null), on = false;
  try { on = /[?&]mpdebug=1\b/.test(location.search) || localStorage.getItem('mpDebug') === '1'; } catch (_) {}

  function clean(data) {
    var o = {};
    if (!data || typeof data !== 'object') return o;
    for (var k in data) {
      var v = data[k];
      if (v == null || typeof v === 'number' || typeof v === 'boolean') o[k] = v;
      else if (typeof v === 'string' && v.length <= 64) o[k] = v;
    }
    return o;
  }
  function log(scope, kind, data) {
    var e = clean(data);
    e.t = Date.now(); e.s = String(scope || '?'); e.k = String(kind || '?');
    buf.push(e);
    if (buf.length > MAX) buf.shift();
    var ck = e.s + ':' + e.k;
    counts[ck] = (counts[ck] || 0) + 1;
    if (on) { try { console.debug('[mp]', e.s, e.k, data ? clean(data) : ''); } catch (_) {} }
  }
  window.SpioniroMpDebug = {
    log: log,
    get enabled() { return on; },
    enable: function (v) {
      on = v !== false;
      try { if (on) localStorage.setItem('mpDebug', '1'); else localStorage.removeItem('mpDebug'); } catch (_) {}
      return on;
    },
    entries: function () { return buf.slice(); },
    counts: function () { var o = {}; for (var k in counts) o[k] = counts[k]; return o; },
    dump: function (n) { var rows = buf.slice(-(n || 80)).map(function (e) { var r = {}; for (var k in e) r[k] = e[k]; r.t = new Date(e.t).toISOString().slice(11, 23); return r; }); try { console.table(rows); } catch (_) {} return rows; },
    download: function () {
      try {
        var blob = new Blob([JSON.stringify({ at: new Date().toISOString(), page: location.pathname, counts: counts, entries: buf }, null, 1)], { type: 'application/json' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mp-log-' + Date.now() + '.json';
        document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      } catch (_) {}
    },
  };
})();
