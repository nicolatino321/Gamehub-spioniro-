/**
 * provider.js – GeoGuessr: Karten- und Straßenbild-Anbieter.
 *
 *   Google Maps Platform (Maps JavaScript API: Street View + Karte, Nutzungsbedingungen erfordern die
 *   Google-Karte zusammen mit Street-View-Bildern). Zugangsdaten (öffentlich, per HTTP-Referrer beschränkt):
 *     window.ENV.GOOGLE_MAPS_API_KEY  – Browser-Schlüssel mit aktivierter „Maps JavaScript API“
 *     window.ENV.GOOGLE_MAPS_MAP_ID   – optional, Map ID für erweiterte Marker (Standard: DEMO_MAP_ID)
 *   Ohne Schlüssel meldet GeoProvider.get() einen Konfigurationsfehler (err.config = true).
 *
 *   Mock (nur Tests/lokal): ?mock=1 auf localhost oder window.ENV.GEO_MOCK = true. Ein Panorama ohne
 *   Ortshinweise und eine einfache Weltkarte (Plattkarte), damit Playwright ganze Partien durchspielen kann.
 *
 *   Schnittstelle (beide Anbieter gleich):
 *     const P = await GeoProvider.get();
 *     P.findPanorama({lat,lng}) → Promise<{pano, lat, lng} | null>   (Abdeckung im Umkreis prüfen)
 *     P.panorama(el) → { show({pano, lat, lng, move}), setMove(bool), onStatus(cb), onPov(cb(heading)), refresh(), destroy() }
 *     P.map(el) → { onClick(cb), setGuess({lat,lng}|null), showResult(guess, target), clearResult(), reset(), resize() }
 *   Zusätzlich (Geo-Suche, games/geo/search/):
 *     panorama: show({…, pov:{heading,pitch}, zoom}) übernimmt einen festen Blick · view() → {pano, lat, lng, heading, pitch, zoom}
 *     map: setCoverage(bool) (blaue Street-View-Linien) · setMarks([{lat,lng,color,label}]) · focus({lat,lng}, zoom)
 *     P.name, P.attribution (HTML für die Fußzeile)
 */
window.GeoProvider = (function () {
  'use strict';
  // Blick nach unten sperren: Wer zu den Füßen schaut, sieht Kamerawagen/Stativ/Logo-Fleck („Nadir“) und erkennt daran
  // oft das Land. Winkel unterhalb von NADIR_LIMIT (Grad, 0 = Horizont, -90 = Boden) dürfen nie im Bild erscheinen.
  // Der Neigungswinkel (pitch) wird deshalb so begrenzt, dass der untere BILDRAND NADIR_LIMIT nicht unterschreitet –
  // abhängig von Zoom (Sichtfeld) und Bildformat (hochkant = größeres senkrechtes Sichtfeld = weniger Spielraum).
  var NADIR_LIMIT = -60;
  // Zoom 0 bedeutet 180° Sichtfeld (Fischauge): der Boden wäre immer sichtbar. Darum mindestens Zoom 1 (90°).
  var MIN_ZOOM = 1;
  function minPitchFor(width, height, zoom) {
    var w = width || 1, h = height || 1;
    var hfov = Math.min(150, 180 / Math.pow(2, Math.max(0, zoom || 0)));
    var vfov = Math.min(170, 2 * Math.atan(Math.tan(hfov * Math.PI / 360) * h / w) * 180 / Math.PI);
    return Math.min(20, NADIR_LIMIT + vfov / 2);
  }
  var PIN_GUESS = '<svg viewBox="0 0 32 42" width="32" height="42" aria-hidden="true"><path d="M16 1C8 1 2 7 2 15c0 10 14 26 14 26s14-16 14-26C30 7 24 1 16 1z" fill="#ff5fa2" stroke="#150f2b" stroke-width="2.5"/><circle cx="16" cy="15" r="5.5" fill="#fff7ea" stroke="#150f2b" stroke-width="2"/></svg>';
  var PIN_TARGET = '<svg viewBox="0 0 32 42" width="32" height="42" aria-hidden="true"><path d="M16 1C8 1 2 7 2 15c0 10 14 26 14 26s14-16 14-26C30 7 24 1 16 1z" fill="#3ddc84" stroke="#150f2b" stroke-width="2.5"/><path d="M11 15.5l3.5 3.5 7-7" fill="none" stroke="#150f2b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function cfg() {
    var e = window.ENV || {};
    return { key: String(e.GOOGLE_MAPS_API_KEY || '').trim(), mapId: String(e.GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID').trim() };
  }
  function mockRequested() {
    try {
      var p = new URLSearchParams(location.search);
      if (p.get('mock') === '1' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return true;
    } catch (_) {}
    return !!(window.ENV && window.ENV.GEO_MOCK);
  }
  function fail(msg, extra) { var e = new Error(msg); Object.assign(e, extra || {}); return e; }

  // Google meldet Einrichtungsfehler nur als graue Box und über console.error. Wir fangen die Meldung ab, ordnen sie ein und
  // zeigen im Spiel den genauen Grund samt Lösung (auf iPad/iPhone gibt es keine Konsole).
  var lastErr = null, hooked = false;
  function classifyError(text) {
    text = String(text || '');
    var origin = (typeof location !== 'undefined' && location.origin) || '';
    var m;
    if (/BillingNotEnabled|enable Billing/i.test(text)) { var k = (typeof cfg === 'function' && cfg().key) || ''; return { code: 'billing', message: 'Google verlangt für Karte und Straßenansicht ein Abrechnungskonto – und zwar bei dem Cloud-Projekt, zu dem der Schlüssel ' + (k ? k.slice(0, 8) + '… ' : '') + 'gehört (Console → APIs & Dienste → Anmeldedaten zeigt das Projekt). Dort muss unter „Abrechnung“ ein Konto verknüpft sein; nach dem Verknüpfen dauert es einige Minuten.' }; }
    if (/RefererNotAllowed/i.test(text)) { m = /URL to be authorized:\s*(\S+)/i.exec(text); return { code: 'referer', message: 'Diese Adresse ist für den Google-Schlüssel nicht freigegeben. Trage in der Google Cloud Console unter „Anwendungseinschränkungen → Websites“ ein: ' + ((m && m[1] ? m[1].replace(/[?#].*$/, '') : origin + '/') .replace(/\/[^/]*$/, '/') + '*') + '  (Schlüssel: Maps-JavaScript-API).' }; }
    if (/ApiNotActivated|not been used in project|API.*not activated/i.test(text)) return { code: 'api', message: 'Die „Maps JavaScript API“ ist im Google-Cloud-Projekt nicht aktiviert. Aktiviere sie unter „APIs & Dienste → Bibliothek“.' };
    if (/InvalidKey|invalid key|InvalidApiKey/i.test(text)) return { code: 'key', message: 'Der Google-Maps-Schlüssel in env.js ist ungültig.' };
    if (/ApiTargetBlocked|RequestDenied|OverQuota|OVER_QUERY_LIMIT/i.test(text)) return { code: 'denied', message: 'Google lehnt die Anfragen ab (Kontingent oder Schlüssel-Einschränkung): ' + text.slice(0, 160) };
    m = /Google Maps JavaScript API error:\s*(\w+)/i.exec(text);
    return m ? { code: 'other', message: 'Google meldet einen Einrichtungsfehler: ' + m[1] } : null;
  }
  function reportError(d) {
    if (!d) return;
    lastErr = d;
    try { window.dispatchEvent(new CustomEvent('geo:googleerror', { detail: d })); } catch (_) {}
  }
  function hookErrors() {
    if (hooked || typeof console === 'undefined') return; hooked = true;
    var orig = console.error;
    console.error = function () {
      try { reportError(classifyError(Array.prototype.map.call(arguments, String).join(' '))); } catch (_) {}
      return orig.apply(console, arguments);
    };
  }
  hookErrors();

  // ── Google Maps Platform ───────────────────────────────────────────────────
  var gLoad = null;
  function loadGoogle(key) {
    if (gLoad) return gLoad;
    gLoad = new Promise(function (resolve, reject) {
      if (window.google && window.google.maps && window.google.maps.importLibrary) { resolve(window.google.maps); return; }
      var cb = '__geoGoogleMapsReady' + Date.now();
      var timer = setTimeout(function () { gLoad = null; reject(fail('Google Maps konnte nicht geladen werden (Zeitüberschreitung).', { offline: true })); }, 20000);
      window[cb] = function () { clearTimeout(timer); delete window[cb]; resolve(window.google.maps); };
      var s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(key) + '&v=weekly&language=de&region=DE&loading=async&callback=' + cb;
      s.async = true;
      s.onerror = function () { clearTimeout(timer); gLoad = null; reject(fail('Google Maps konnte nicht geladen werden.', { offline: true })); };
      document.head.appendChild(s);
    }).then(async function (maps) {
      await Promise.all([maps.importLibrary('maps'), maps.importLibrary('streetView'), maps.importLibrary('marker')]);
      // Google meldet einen ungültigen/gesperrten Schlüssel nur über die Konsole + gm_authFailure
      window.gm_authFailure = function () { if (!lastErr) reportError({ code: 'auth', message: 'Google hat den Schlüssel abgelehnt (ungültig, gesperrt oder für diese Adresse nicht freigegeben: ' + (location.origin || '') + '/*).' }); var el = document.querySelector('[data-geo-auth-failure]'); if (el) el.dispatchEvent(new CustomEvent('geo:authfailure')); };
      return maps;
    });
    return gLoad;
  }

  async function createGoogle() {
    var c = cfg();
    if (!c.key) throw fail('Kein Google-Maps-Schlüssel hinterlegt (window.ENV.GOOGLE_MAPS_API_KEY in env.js).', { config: true });
    var maps = await loadGoogle(c.key);
    var svc = new maps.StreetViewService();

    // strict (Daily): nur „dort gibt es kein Bild“ darf weiterspringen – jeder andere Fehler bricht ab („Erneut versuchen“),
    // sonst bekäme diese eine Person eine andere Stelle als alle anderen
    async function getPano(req, needLinks, strict, tries) {
      tries = tries || 0;
      try {
        var r = await svc.getPanorama(req);
        var d = r && r.data ? r.data : r;
        if (!d || !d.location || !d.location.pano) return null;
        // Einzelbilder ohne Verbindung zu Nachbarbildern (Foto-Kugeln, Sackgassen): man könnte sich dort nicht bewegen
        if (needLinks && (!d.links || !d.links.length)) return null;
        if (needLinks && d.copyright && !/google/i.test(String(d.copyright))) return null;   // Nutzer-Aufnahme
        var ll = d.location.latLng;
        return { pano: d.location.pano, lat: typeof ll.lat === 'function' ? ll.lat() : ll.lat, lng: typeof ll.lng === 'function' ? ll.lng() : ll.lng };
      } catch (e) {
        var code = e && (e.code || e.message || '');
        // UNKNOWN_ERROR ist bei Google meist ein kurzer Serverfehler: einmal wiederholen, statt den Ort zu verwerfen
        if (/ZERO_RESULTS|NOT_FOUND/i.test(String(code))) return null;
        if (/OVER_QUERY_LIMIT|REQUEST_DENIED/i.test(String(code))) throw fail('Street View ist nicht erreichbar (' + code + ').', { offline: true });
        if (tries < (strict ? 3 : 1) && (strict || /UNKNOWN_ERROR/i.test(String(code)))) { await new Promise(function (ok) { setTimeout(ok, 450 * (tries + 1)); }); return getPano(req, needLinks, strict, tries + 1); }
        if (strict) throw fail('Street View antwortet gerade nicht – bitte erneut versuchen.', { offline: true });
        return null;
      }
    }
    async function findPanorama(loc, strict) {
      // Nur Außenaufnahmen (keine Innenräume mit Etagenwahl), nur offizielle Google-Bilder (Urheber „Google“, keine Nutzer-Foto-Kugeln)
      // mit Anschluss an Nachbarbilder, möglichst nah am Ort (Straße statt Platz/Park).
      var src = maps.StreetViewSource.OUTDOOR || maps.StreetViewSource.GOOGLE;
      var base = { location: { lat: loc.lat, lng: loc.lng }, source: src, preference: maps.StreetViewPreference.NEAREST };
      // Zufallspunkt (Plan mit clat/clng): bis 6 km suchen – er liegt oft zwischen Feldern; alter Plan/Pool-Ort: bis 1,5 km
      var hit = null, radii = [100, 500, 1500], far = isFinite(loc.clat) && isFinite(loc.clng) ? [1500, 6000] : radii;
      for (var ri = 0; ri < far.length && !hit; ri++) hit = await getPano(Object.assign({ radius: far[ri] }, base), true, strict);
      // Kein Bild um den zufälligen Punkt (Feld, Wald, Wasser): erst die Ersatzpunkte näher an der Stadt, dann der Pool-Ort selbst
      for (var ai = 0; !hit && Array.isArray(loc.alt) && ai < loc.alt.length; ai++) {
        hit = await getPano(Object.assign({}, base, { radius: 6000, location: { lat: loc.alt[ai][0], lng: loc.alt[ai][1] } }), true, strict);
      }
      // Danach zufällige Punkte nah am Pool-Ort (Bild ≤ 1,5 km entfernt) – erst ganz zuletzt die feste Ortsmitte
      var near = !hit && window.GeoLogic && window.GeoLogic.cityPoints ? window.GeoLogic.cityPoints(loc) : [];
      for (var ni = 0; !hit && ni < near.length; ni++) hit = await getPano(Object.assign({}, base, { radius: window.GeoLogic.CITY_RADIUS_M, location: near[ni] }), true, strict);
      if (!hit && isFinite(loc.clat) && isFinite(loc.clng)) {
        var city = Object.assign({}, base, { location: { lat: loc.clat, lng: loc.clng } });
        for (var ci = 1; ci < radii.length && !hit; ci++) hit = await getPano(Object.assign({ radius: radii[ci] }, city), true, strict);   // 500 m, 1,5 km
      }
      if (!hit && lastErr) throw fail(lastErr.message, { google: true, config: true });
      return hit;
    }

    function panorama(el) {
      var pano = null, statusCb = null, povCb = null, move = true, startPano = null, startPov = { heading: 0, pitch: 0 };
      // Zoom und Neigung erzwingen (Blicksperre nach unten, siehe NADIR_LIMIT); true = etwas wurde zurückgesetzt
      function enforce() {
        if (!pano) return false;
        var z = pano.getZoom ? pano.getZoom() : MIN_ZOOM;
        if (z < MIN_ZOOM) { pano.setZoom(MIN_ZOOM); return true; }
        var pov = pano.getPov(), lim = minPitchFor(el.clientWidth, el.clientHeight, z);
        if (pov && pov.pitch < lim) { pano.setPov({ heading: pov.heading, pitch: lim }); return true; }
        return false;
      }
      var guard = null;
      function ensure() {
        if (pano) return pano;
        pano = new maps.StreetViewPanorama(el, {
          visible: false, pov: { heading: 0, pitch: 0 }, zoom: MIN_ZOOM,
          addressControl: false, showRoadLabels: false, fullscreenControl: false, motionTracking: false, motionTrackingControl: false,
          enableCloseButton: false, imageDateControl: false, panControl: false, zoomControl: true, scrollwheel: true,
          clickToGo: move, linksControl: move,
          zoomControlOptions: { position: maps.ControlPosition.RIGHT_CENTER },
        });
        pano.addListener('status_changed', function () { if (statusCb) statusCb(String(pano.getStatus ? pano.getStatus() : 'OK')); });
        pano.addListener('pov_changed', function () {
          if (enforce()) return;   // setPov/setZoom lösen das Ereignis erneut aus
          var pov = pano.getPov();
          if (povCb && pov) povCb(pov.heading);
        });
        pano.addListener('zoom_changed', enforce);
        return pano;
      }
      return {
        reset: function () { if (pano && startPano) { pano.setPano(startPano); pano.setPov(startPov); pano.setZoom(MIN_ZOOM); enforce(); } },
        show: function (o) {
          var p = ensure();
          move = o.move !== false;
          // NMPZ (lock): nichts bewegen, drehen oder zoomen – Bedienelemente aus, Eingaben sperrt zusätzlich das Spiel (pointer-events)
          p.setOptions({ clickToGo: move && !o.lock, linksControl: move && !o.lock, zoomControl: !o.lock, scrollwheel: !o.lock, disableDoubleClickZoom: !!o.lock });
          p.setPano(o.pano); startPano = o.pano;
          startPov = o.pov ? { heading: Number(o.pov.heading) || 0, pitch: Number(o.pov.pitch) || 0 } : { heading: Math.floor(Math.random() * 360), pitch: 0 };
          p.setPov(startPov);
          p.setZoom(Math.max(MIN_ZOOM, Number(o.zoom) || MIN_ZOOM));
          p.setVisible(true);
          enforce();
          if (!guard) guard = setInterval(enforce, 250);   // zusätzliche Absicherung, falls ein Ereignis ausbleibt
        },
        setMove: function (on) { move = !!on; if (pano) pano.setOptions({ clickToGo: move, linksControl: move }); },
        onStatus: function (cb) { statusCb = cb; },
        onPov: function (cb) { povCb = cb; },
        // Aktueller Blick (Geo-Suche: Fund speichern) – null, solange kein Panorama sichtbar ist
        view: function () {
          if (!pano || !pano.getPano()) return null;
          var pov = pano.getPov() || {}, pos = pano.getPosition && pano.getPosition();
          return { pano: pano.getPano(), lat: pos ? pos.lat() : null, lng: pos ? pos.lng() : null, heading: pov.heading || 0, pitch: pov.pitch || 0, zoom: pano.getZoom ? pano.getZoom() : MIN_ZOOM };
        },
        refresh: function () { if (pano) { var id = pano.getPano(); pano.setPano(id); pano.setVisible(true); } },
        resize: function () { if (pano) { maps.event.trigger(pano, 'resize'); enforce(); } },
        destroy: function () { if (guard) { clearInterval(guard); guard = null; } if (pano) { pano.setVisible(false); } },
      };
    }

    function map(el) {
      var mapObj = new maps.Map(el, {
        center: { lat: 20, lng: 0 }, zoom: 1, minZoom: 1, mapId: c.mapId,
        disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false,
        streetViewControl: false, mapTypeControl: false, fullscreenControl: false, keyboardShortcuts: false,
        zoomControlOptions: { position: maps.ControlPosition.RIGHT_BOTTOM },
      });
      var Adv = maps.marker.AdvancedMarkerElement;
      var mkContent = function (svg) { var d = document.createElement('div'); d.className = 'geo-pin'; d.innerHTML = svg; return d; };
      var guessMarker = new Adv({ map: null, content: mkContent(PIN_GUESS), zIndex: 2, title: 'Dein Tipp' });
      var targetMarker = new Adv({ map: null, content: mkContent(PIN_TARGET), zIndex: 3, title: 'Tatsächlicher Ort' });
      var line = new maps.Polyline({ map: null, geodesic: false, strokeColor: '#150f2b', strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeWeight: 3, strokeColor: '#150f2b', scale: 2 }, offset: '0', repeat: '12px' }] });
      var clickCb = null, multi = [], lastFit = null, fitTimer = 0, fitPad = 60;   // fitPad: Zahl oder {top,right,bottom,left} (freie Fläche neben Leisten)
      // Ändert sich die Kartengröße (Auflösung als Vollseite, Drehen, Fenstergröße), sonst zeigt Google nur einen Teil der Kacheln:
      // Größe neu melden und den Ausschnitt (alle Tipps + Ziel) erneut einpassen.
      function refit() { maps.event.trigger(mapObj, 'resize'); if (lastFit) { mapObj.fitBounds(lastFit, fitPad); maps.event.addListenerOnce(mapObj, 'idle', function () { if (lastFit && mapObj.getZoom() > 15) mapObj.setZoom(15); }); } }
      if (window.ResizeObserver) new ResizeObserver(function () { clearTimeout(fitTimer); fitTimer = setTimeout(refit, 90); }).observe(el);
      mapObj.addListener('click', function (e) { if (clickCb && e.latLng) clickCb({ lat: e.latLng.lat(), lng: e.latLng.lng() }); });
      // Gerade Linie auf der Karte (Wunsch 2026-11: kein Bogen über die Erdkrümmung) als Punktfolge für die Animation.
      // Längengrad über den kürzeren Weg (Datumsgrenze), Google bricht die Werte selbst wieder auf ±180° um.
      function arc(a, b, n) {
        var dl = b.lng - a.lng, out = [];
        if (dl > 180) dl -= 360; else if (dl < -180) dl += 360;
        for (var i = 0; i <= n; i++) { var t = i / n; out.push({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + dl * t }); }
        return out;
      }
      var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, animId = 0;
      // Linien von den Tipps zum Ziel wachsen lassen (ca. 0,9 s, ease-out); bei „Bewegung reduzieren“ sofort fertig
      function grow(lines) {
        var id = ++animId, start = 0, dur = reduceMotion ? 0 : 900;
        function step(ts) {
          if (id !== animId) return;
          if (!start) start = ts;
          var t = dur ? Math.min(1, (ts - start) / dur) : 1, e = 1 - Math.pow(1 - t, 3);
          lines.forEach(function (it) { var k = Math.max(1, Math.round(e * (it.pts.length - 1))); it.line.setPath(it.pts.slice(0, k + 1)); });
          if (t < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }
      function fitArcs(arcs) {
        var b = new maps.LatLngBounds();
        arcs.forEach(function (pts) { pts.forEach(function (p) { b.extend(p); }); });
        lastFit = b; mapObj.fitBounds(b, fitPad);
        maps.event.addListenerOnce(mapObj, 'idle', function () { if (mapObj.getZoom() > 15) mapObj.setZoom(15); });
      }
      function clearMulti() { multi.forEach(function (m) { if (m.setMap) m.setMap(null); else m.map = null; }); multi = []; }
      function avPin(color, html, me) { return '<div class="geo-av-pin' + (me ? ' me' : '') + '" style="--pc:' + color + '"><span class="geo-av-face">' + html + '</span></div>'; }
      function pinHtml(color, label, me, html) { if (html) return avPin(color, html, me); return '<svg viewBox="0 0 32 42" width="' + (me ? 36 : 30) + '" height="' + (me ? 47 : 39) + '" aria-hidden="true"><path d="M16 1C8 1 2 7 2 15c0 10 14 26 14 26s14-16 14-26C30 7 24 1 16 1z" fill="' + color + '" stroke="#150f2b" stroke-width="2.5"/><text x="16" y="19" text-anchor="middle" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="11" fill="#150f2b">' + String(label || '').replace(/[<>&]/g, '') + '</text></svg>'; }
      // ── Übersicht (Daily/Solo): Hilfen ──
      var pairsList = [], selected = 0, pairCb = null, zoomHook = null, iw = null;
      function dash(op, w) { return [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: op, strokeWeight: w, strokeColor: '#150f2b', scale: 2 }, offset: '0', repeat: '12px' }]; }
      function sumTarget(n) { return '<svg viewBox="0 0 32 42" width="36" height="47" aria-hidden="true"><path d="M16 1C8 1 2 7 2 15c0 10 14 26 14 26s14-16 14-26C30 7 24 1 16 1z" fill="#3ddc84" stroke="#150f2b" stroke-width="2.5"/><text x="16" y="21" text-anchor="middle" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="15" fill="#06331c">' + n + '</text></svg>'; }
      function esc2(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
      function closeInfo() { if (iw) iw.close(); }
      var others = [];   // Tipps der Freunde zur gewählten Runde (Marker + Linien)
      var coverage = null, marks = [];   // Geo-Suche
      function clearOthers() { others.forEach(function (m) { if (m.setMap) m.setMap(null); else m.map = null; }); others = []; }
      // Liegen Ziel und Tipp einer Runde (fast) übereinander, werden beide Pins seitlich auseinandergeschoben – so bleiben beide sicht- und klickbar
      function spreadPairs() {
        var proj = mapObj.getProjection && mapObj.getProjection(), z = mapObj.getZoom();
        if (!proj || z == null) return;
        var sc = Math.pow(2, z);
        pairsList.forEach(function (e) {
          var a = proj.fromLatLngToPoint(new maps.LatLng(e.p.t.lat, e.p.t.lng)), b = proj.fromLatLngToPoint(new maps.LatLng(e.p.g.lat, e.p.g.lng));
          var dx = Math.abs(a.x - b.x); if (dx > 128) dx = 256 - dx;   // Datumsgrenze: Weltbreite 256 → kürzerer Weg
          var near = Math.hypot(dx * sc, Math.abs(a.y - b.y) * sc) < 44;
          e.tc.classList.toggle('near-l', near); e.gc.classList.toggle('near-r', near);
        });
      }
      function selectPair(n, fromMap) {
        if (selected === n && fromMap) n = 0;   // zweiter Klick auf denselben Pin: Auswahl aufheben
        selected = n; closeInfo();
        pairsList.forEach(function (e) {
          var on = !n || e.p.n === n;
          e.line.setOptions({ icons: dash(on ? .9 : .25, e.p.n === n ? 4 : 3) });
          e.tc.classList.toggle('is-dim', !on); e.gc.classList.toggle('is-dim', !on);
          e.tm.zIndex = e.p.n === n ? 8 : 3; e.gm.zIndex = e.p.n === n ? 9 : 4;
        });
        if (pairCb) pairCb(n);
        if (!n) { if (lastFit) mapObj.fitBounds(lastFit, fitPad); return; }
        var e = pairsList.filter(function (x) { return x.p.n === n; })[0]; if (!e) return;
        if (!iw) iw = new maps.InfoWindow({ maxWidth: 260 });
        var p = e.p, place = p.name ? esc2(p.name) + (p.country ? ' · ' + esc2(p.country) : '') : '';
        iw.setContent('<div class="geo-iw"><b>Runde ' + p.n + '</b>' + (place ? '<span>' + place + '</span>' : '') + '<span>Entfernung: <b>' + esc2(p.distText) + '</b></span><span>Punkte: <b>' + esc2(p.pointsText) + '</b></span></div>');
        iw.open({ map: mapObj, anchor: e.tm });
        if (!fromMap) {
          var b = new maps.LatLngBounds(); b.extend(p.t); b.extend(p.g);
          mapObj.fitBounds(b, fitPad);
          maps.event.addListenerOnce(mapObj, 'idle', function () { if (mapObj.getZoom() > 12) mapObj.setZoom(12); });
        }
      }
      return {
        showResultMulti: function (items, target) {
          clearMulti(); guessMarker.map = null; line.setMap(null);
          var arcs = [[{ lat: target.lat, lng: target.lng }]], grows = [];
          items.forEach(function (it) {
            var m = new Adv({ map: mapObj, position: { lat: it.lat, lng: it.lng }, content: mkContent(pinHtml(it.color, it.label, it.me, it.html)), zIndex: it.me ? 4 : 2, title: it.label });
            var pts = arc({ lat: it.lat, lng: it.lng }, target, 48);
            var l = new maps.Polyline({ map: mapObj, geodesic: false, path: pts.slice(0, 2), strokeColor: it.color, strokeOpacity: .9, strokeWeight: 3 });
            multi.push(m, l); arcs.push(pts); grows.push({ line: l, pts: pts });
          });
          targetMarker.position = { lat: target.lat, lng: target.lng }; targetMarker.map = mapObj;
          fitArcs(arcs); grow(grows);
        },
        onClick: function (cb) { clickCb = cb; },
        setGuess: function (ll) { if (!ll) { guessMarker.map = null; return; } guessMarker.position = { lat: ll.lat, lng: ll.lng }; guessMarker.map = mapObj; },
        showResult: function (guess, target) {
          clearMulti();
          guessMarker.position = { lat: guess.lat, lng: guess.lng }; guessMarker.map = mapObj;
          targetMarker.position = { lat: target.lat, lng: target.lng }; targetMarker.map = mapObj;
          var pts = arc(guess, target, 48);
          line.setPath(pts.slice(0, 2)); line.setMap(mapObj);
          fitArcs([pts]); grow([{ line: line, pts: pts }]);
        },
        // Übersicht: alle Runden. Ziele = grüne Pins mit Rundennummer 1–5, eigene Tipps = Avatar-Pin (ohne Zahl, immer derselbe Avatar),
        // je Runde eine dünne gestrichelte Linie. Klick auf einen Pin → Info-Fenster (Runde, Entfernung, Punkte).
        // pairs: [{ n, g, t, distText, pointsText, name, country }]; opts: { html: Avatar-Markup, onSelect(n) }
        showPairs: function (pairs, opts) {
          opts = opts || {};
          clearMulti(); clearOthers(); closeInfo(); pairsList = []; guessMarker.map = null; targetMarker.map = null; line.setMap(null);
          var arcs = [], grows = [];
          pairs.forEach(function (p) {
            var tc = mkContent(sumTarget(p.n)), gc = mkContent(avPin('#ff5fa2', opts.html || '<span>Du</span>', true));
            tc.classList.add('geo-pin-click'); gc.classList.add('geo-pin-click');
            var tm = new Adv({ map: mapObj, position: p.t, content: tc, zIndex: 3, gmpClickable: true, title: 'Runde ' + p.n + ': tatsächlicher Ort' });
            var gm = new Adv({ map: mapObj, position: p.g, content: gc, zIndex: 4, gmpClickable: true, title: 'Runde ' + p.n + ': dein Tipp' });
            var pts = arc(p.g, p.t, 32);
            var l = new maps.Polyline({ map: mapObj, geodesic: false, path: pts.slice(0, 2), strokeOpacity: 0, icons: dash(.8, 3) });
            tm.addListener('click', function () { selectPair(p.n, true); });
            gm.addListener('click', function () { selectPair(p.n, true); });
            pairsList.push({ p: p, tm: tm, gm: gm, tc: tc, gc: gc, line: l });
            multi.push(gm, tm, l); arcs.push(pts); grows.push({ line: l, pts: pts });
          });
          pairCb = opts.onSelect || null; selected = 0;
          if (arcs.length) { fitArcs(arcs); grow(grows); }
          if (!zoomHook) zoomHook = mapObj.addListener('zoom_changed', spreadPairs);
          maps.event.addListenerOnce(mapObj, 'idle', spreadPairs);
        },
        // Runde hervorheben (Pins nach vorn, Linie kräftig, Info-Fenster) bzw. 0 = alle zeigen
        focusPair: function (n) { selectPair(n, false); },
        // Daily-Übersicht: Tipps der Freunde zu Runde n (Avatar-Pin + Linie zum Ziel, Klick → Info). items: [{ lat, lng, color, label, html, info }]
        showOthers: function (n, items) {
          clearOthers();
          var e = pairsList.filter(function (x) { return x.p.n === n; })[0]; if (!e || !items || !items.length) return;
          var b = new maps.LatLngBounds(); b.extend(e.p.t); b.extend(e.p.g);
          items.forEach(function (it) {
            var c = mkContent(avPin(it.color, it.html || '<span>' + esc2(it.label) + '</span>', false)); c.classList.add('geo-pin-click');
            var m = new Adv({ map: mapObj, position: { lat: it.lat, lng: it.lng }, content: c, zIndex: 6, gmpClickable: true, title: it.label });
            var l = new maps.Polyline({ map: mapObj, geodesic: false, path: arc({ lat: it.lat, lng: it.lng }, e.p.t, 32), strokeColor: it.color, strokeOpacity: .85, strokeWeight: 3 });
            m.addListener('click', function () {
              if (!iw) iw = new maps.InfoWindow({ maxWidth: 260 });
              iw.setContent('<div class="geo-iw"><b>' + esc2(it.label) + '</b><span>' + esc2(it.info || '') + '</span></div>'); iw.open({ map: mapObj, anchor: m });
            });
            others.push(m, l); b.extend({ lat: it.lat, lng: it.lng });
          });
          mapObj.fitBounds(b, fitPad);
          maps.event.addListenerOnce(mapObj, 'idle', function () { if (mapObj.getZoom() > 12) mapObj.setZoom(12); });
        },
        clearOthers: function () { clearOthers(); },
        setPadding: function (p) { fitPad = p || 60; },
        // Geo-Suche: Street-View-Abdeckung (blaue Linien), Fund-Marker, Ausschnitt
        setCoverage: function (on) {
          if (on && !coverage) coverage = new maps.StreetViewCoverageLayer();
          if (coverage) coverage.setMap(on ? mapObj : null);
        },
        setMarks: function (items) {
          marks.forEach(function (m) { m.map = null; }); marks = [];
          (items || []).forEach(function (it) {
            marks.push(new Adv({ map: mapObj, position: { lat: it.lat, lng: it.lng }, content: mkContent(pinHtml(it.color || '#3ddc84', it.label, false)), zIndex: 5, title: String(it.title || it.label || '') }));
          });
        },
        focus: function (ll, z) { if (!ll) return; mapObj.panTo({ lat: ll.lat, lng: ll.lng }); if (z) mapObj.setZoom(z); },
        clearResult: function () { animId++; lastFit = null; targetMarker.map = null; line.setMap(null); guessMarker.map = null; clearMulti(); clearOthers(); closeInfo(); pairsList = []; selected = 0; },
        reset: function (region) { lastFit = null; if (region === 'eu') { mapObj.setCenter({ lat: 53, lng: 12 }); mapObj.setZoom(3); } else { mapObj.setCenter({ lat: 20, lng: 0 }); mapObj.setZoom(1); } },
        resize: refit,
      };
    }

    return { name: 'google', move: true, findPanorama: findPanorama, panorama: panorama, map: map,
      attribution: 'Straßenansicht und Karte: Google Maps Platform · © Google · Kartendaten © Google' };
  }

  // ── Mock (Tests) ───────────────────────────────────────────────────────────
  function createMock() {
    var unavailable = function (loc) { var u = window.__geoMockUnavailable || []; return u.indexOf(loc.id) >= 0 || u.some(function (p) { return p && typeof p === 'object' && Math.abs(p.lat - loc.lat) < 1e-6 && Math.abs(p.lng - loc.lng) < 1e-6; }); };
    var delay = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    async function findPanorama(loc) {
      await delay(window.__geoMockDelay || 30);
      if (window.__geoMockOffline) throw fail('Street View ist nicht erreichbar (Mock offline).', { offline: true });
      if (unavailable(loc)) return null;
      return { pano: 'mock-' + loc.lat.toFixed(4) + ',' + loc.lng.toFixed(4), lat: loc.lat + 0.0005, lng: loc.lng - 0.0005 };
    }
    function panorama(el) {
      var statusCb = null, heading = 0, box = null;
      function ensure() {
        if (box) return box;
        el.innerHTML = '<div class="geo-mock-pano" data-geo-mock-pano><div class="geo-mock-sky"></div><div class="geo-mock-road"></div><div class="geo-mock-sign">Testansicht · kein echtes Straßenbild</div><div class="geo-mock-heading" aria-hidden="true"></div></div>';
        box = el.firstChild;
        var down = null;
        box.addEventListener('pointerdown', function (e) { down = { x: e.clientX, h: heading }; });
        box.addEventListener('pointermove', function (e) { if (down) { heading = (down.h + (e.clientX - down.x) / 3 + 360) % 360; box.querySelector('.geo-mock-heading').style.setProperty('--h', heading + 'deg'); } });
        window.addEventListener('pointerup', function () { down = null; });
        return box;
      }
      return {
        show: function (o) { var b = ensure(); if (o.pov) { heading = Number(o.pov.heading) || 0; b.querySelector('.geo-mock-heading').style.setProperty('--h', heading + 'deg'); } b.dataset.pano = o.pano; b.dataset.move = o.move === false ? 'no' : 'yes'; b.dataset.lock = o.lock ? 'yes' : 'no'; if (window.__geoMockPanoFail) { setTimeout(function () { statusCb && statusCb('ZERO_RESULTS'); }, 20); return; } setTimeout(function () { statusCb && statusCb('OK'); }, 20); },
        setMove: function (on) { if (box) box.dataset.move = on ? 'yes' : 'no'; },
        onStatus: function (cb) { statusCb = cb; },
        onPov: function (cb) { if (cb) cb(0); },
        refresh: function () { if (box) this.show({ pano: box.dataset.pano, move: box.dataset.move === 'yes' }); },
        view: function () {
          if (!box || !box.dataset.pano) return null;
          var m = /^mock-(-?[\d.]+),(-?[\d.]+)$/.exec(box.dataset.pano);
          return { pano: box.dataset.pano, lat: m ? Number(m[1]) : 0, lng: m ? Number(m[2]) : 0, heading: heading, pitch: 0, zoom: 1 };
        },
        resize: function () {},
        destroy: function () {},
      };
    }
    function map(el) {
      el.innerHTML = '<div class="geo-mock-map" data-geo-mock-map><div class="geo-mock-world"></div><svg class="geo-mock-line" aria-hidden="true"><line x1="0" y1="0" x2="0" y2="0"/></svg><div class="geo-mock-pin geo-mock-guess hidden">' + PIN_GUESS + '</div><div class="geo-mock-pin geo-mock-target hidden">' + PIN_TARGET + '</div></div>';
      var box = el.firstChild, guess = box.querySelector('.geo-mock-guess'), target = box.querySelector('.geo-mock-target'), line = box.querySelector('line');
      var clickCb = null, zoom = 1, cx = 0, cy = 20;
      var toLL = function (px, py) { var r = box.getBoundingClientRect(); var w = r.width, h = r.height; var lng = cx + ((px - r.left) / w - 0.5) * 360 / zoom; var lat = cy - ((py - r.top) / h - 0.5) * 180 / zoom; return { lat: Math.max(-85, Math.min(85, lat)), lng: ((lng + 540) % 360) - 180 }; };
      var toPx = function (ll) { var r = box.getBoundingClientRect(); return { x: (0.5 + (ll.lng - cx) * zoom / 360) * r.width, y: (0.5 - (ll.lat - cy) * zoom / 180) * r.height }; };
      var place = function (pin, ll) { var p = toPx(ll); pin.style.left = p.x + 'px'; pin.style.top = p.y + 'px'; pin.classList.remove('hidden'); };
      var lastGuess = null, lastTarget = null, multiItems = [], pairCb = null, pairsState = null;
      var multiLayer = document.createElement('div'); multiLayer.className = 'geo-mock-multi'; box.appendChild(multiLayer);
      var othersLayer = document.createElement('div'); othersLayer.className = 'geo-mock-multi'; box.appendChild(othersLayer);
      function redrawMulti() {
        multiLayer.innerHTML = '';
        if (!multiItems.length || !lastTarget) return;
        var t = toPx(lastTarget), svg = '<svg class="geo-mock-line on" aria-hidden="true">';
        multiItems.forEach(function (it) { var a = toPx(it); svg += '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + t.x + '" y2="' + t.y + '" style="stroke:' + it.color + '"/>'; });
        multiLayer.innerHTML = svg + '</svg>' + multiItems.map(function (it) { var a = toPx(it); return '<div class="geo-mock-pin geo-av-pin' + (it.me ? ' me' : '') + '" data-mock-pin style="left:' + a.x + 'px;top:' + a.y + 'px;--pc:' + it.color + '"><span class="geo-av-face">' + (it.html || String(it.label || '').replace(/[<>&]/g, '')) + '</span></div>'; }).join('');
      }
      function redraw() {
        if (lastGuess) place(guess, lastGuess); else guess.classList.add('hidden');
        if (lastTarget && lastGuess) { place(target, lastTarget); var a = toPx(lastGuess), b = toPx(lastTarget); line.setAttribute('x1', a.x); line.setAttribute('y1', a.y); line.setAttribute('x2', b.x); line.setAttribute('y2', b.y); line.parentNode.classList.add('on'); }
        else { target.classList.add('hidden'); line.parentNode.classList.remove('on'); }
        if (multiItems.length && lastTarget) { place(target, lastTarget); guess.classList.add('hidden'); line.parentNode.classList.remove('on'); }
        redrawMulti();
      }
      box.addEventListener('click', function (e) { if (e.target.closest('.geo-mock-pin')) return; if (clickCb) clickCb(toLL(e.clientX, e.clientY)); });
      box.addEventListener('wheel', function (e) { e.preventDefault(); zoom = Math.max(1, Math.min(16, zoom * (e.deltaY < 0 ? 1.25 : 0.8))); redraw(); }, { passive: false });
      return {
        onClick: function (cb) { clickCb = cb; },
        setGuess: function (ll) { lastGuess = ll ? { lat: ll.lat, lng: ll.lng } : null; redraw(); },
        showResult: function (g, t) { multiItems = []; lastGuess = g; lastTarget = t; cx = (g.lng + t.lng) / 2; cy = (g.lat + t.lat) / 2; var span = Math.max(Math.abs(g.lng - t.lng) / 360, Math.abs(g.lat - t.lat) / 180, 0.02); zoom = Math.max(1, Math.min(16, 0.6 / span)); redraw(); },
        showResultMulti: function (items, t) { multiItems = items.slice(); lastGuess = null; lastTarget = t; var lats = items.map(function (i) { return i.lat; }).concat(t.lat), lngs = items.map(function (i) { return i.lng; }).concat(t.lng); cx = (Math.min.apply(null, lngs) + Math.max.apply(null, lngs)) / 2; cy = (Math.min.apply(null, lats) + Math.max.apply(null, lats)) / 2; var span = Math.max((Math.max.apply(null, lngs) - Math.min.apply(null, lngs)) / 360, (Math.max.apply(null, lats) - Math.min.apply(null, lats)) / 180, 0.02); zoom = Math.max(1, Math.min(16, 0.6 / span)); redraw(); },
        // Übersicht wie beim Google-Anbieter: Ziele nummeriert (t1–t5), Tipps als Avatar ohne Zahl (g1–g5), Klick → Info (data-mock-info)
        showPairs: function (pairs, opts) {
          opts = opts || {}; pairsState = { pairs: pairs, opts: opts }; multiItems = []; lastGuess = null; lastTarget = null; zoom = 1; cx = 0; cy = 20; redraw();
          var svg = '<svg class="geo-mock-line on" aria-hidden="true">', pins = '';
          pairs.forEach(function (p) { var a = toPx(p.g), b = toPx(p.t); svg += '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + b.x + '" y2="' + b.y + '"/>';
            pins += '<div class="geo-mock-pin geo-av-pin geo-pin-click me" data-mock-pair="g' + p.n + '" style="left:' + a.x + 'px;top:' + a.y + 'px;--pc:#ff5fa2"><span class="geo-av-face">' + (opts.html || 'Du') + '</span></div>' +
              '<div class="geo-mock-pin geo-mock-num geo-pin-click" data-mock-pair="t' + p.n + '" style="left:' + b.x + 'px;top:' + b.y + 'px">' + p.n + '</div>'; });
          multiLayer.innerHTML = svg + '</svg>' + pins;
          pairCb = opts.onSelect || null;
          multiLayer.onclick = function (e) {
            var el = e.target.closest('[data-mock-pair]'); if (!el) return;
            var n = Number(el.getAttribute('data-mock-pair').slice(1)), p = pairs.filter(function (x) { return x.n === n; })[0]; if (!p) return;
            multiLayer.querySelectorAll('[data-mock-info]').forEach(function (i) { i.remove(); });
            var info = document.createElement('div'); info.className = 'geo-iw geo-mock-info'; info.setAttribute('data-mock-info', String(n));
            info.textContent = 'Runde ' + n + ' · Entfernung: ' + p.distText + ' · Punkte: ' + p.pointsText;
            multiLayer.appendChild(info);
            if (pairCb) pairCb(n);
          };
        },
        focusPair: function (n) { var el = multiLayer.querySelector('[data-mock-pair="t' + n + '"]'); if (el) el.click(); },
        showOthers: function (n, items) {
          othersLayer.innerHTML = ''; var p = pairsState && pairsState.pairs.filter(function (x) { return x.n === n; })[0]; if (!p || !items || !items.length) return;
          var t = toPx(p.t), svg = '<svg class="geo-mock-line on" aria-hidden="true">', pins = '';
          items.forEach(function (it) { var a = toPx(it); svg += '<line x1="' + a.x + '" y1="' + a.y + '" x2="' + t.x + '" y2="' + t.y + '" style="stroke:' + it.color + '"/>';
            pins += '<div class="geo-mock-pin geo-av-pin" data-mock-other title="' + String(it.label || '').replace(/[<>&"]/g, '') + '" style="left:' + a.x + 'px;top:' + a.y + 'px;--pc:' + it.color + '"><span class="geo-av-face">' + (it.html || String(it.label || '').replace(/[<>&]/g, '')) + '</span></div>'; });
          othersLayer.innerHTML = svg + '</svg>' + pins;
        },
        clearOthers: function () { othersLayer.innerHTML = ''; },
        setCoverage: function (on) { box.classList.toggle('geo-mock-coverage', !!on); },
        setMarks: function (items) {
          othersLayer.innerHTML = (items || []).map(function (it) { var a = toPx(it); return '<div class="geo-mock-pin" data-mock-mark style="left:' + a.x + 'px;top:' + a.y + 'px">' + String(it.label || '').replace(/[<>&]/g, '') + '</div>'; }).join('');
        },
        focus: function (ll, z) { if (!ll) return; cx = ll.lng; cy = ll.lat; if (z) zoom = Math.max(1, Math.min(16, z / 2)); redraw(); },
        clearResult: function () { othersLayer.innerHTML = ''; pairsState = null; lastGuess = null; lastTarget = null; multiItems = []; redraw(); },
        reset: function () { zoom = 1; cx = 0; cy = 20; redraw(); },
        resize: function () { if (pairsState && multiLayer.querySelector('[data-mock-pair]')) return; redraw(); },
      };
    }
    return { name: 'mock', move: true, findPanorama: findPanorama, panorama: panorama, map: map, attribution: 'Testanbieter (Mock) – keine echten Straßenbilder' };
  }

  var instance = null;
  function get() {
    if (instance) return instance;
    instance = (mockRequested() ? Promise.resolve(createMock()) : createGoogle()).catch(function (e) { instance = null; throw e; });
    return instance;
  }
  return { nadirLimit: NADIR_LIMIT, minZoom: MIN_ZOOM, minPitchFor: minPitchFor, get: get, isMock: mockRequested, hasKey: function () { return !!cfg().key; }, config: cfg, lastError: function () { return lastErr; }, classifyError: classifyError };
})();
