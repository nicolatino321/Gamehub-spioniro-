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
 *     P.panorama(el) → { show({pano, lat, lng, move}), setMove(bool), onStatus(cb), refresh(), destroy() }
 *     P.map(el) → { onClick(cb), setGuess({lat,lng}|null), showResult(guess, target), clearResult(), reset(), resize() }
 *     P.name, P.attribution (HTML für die Fußzeile)
 */
window.GeoProvider = (function () {
  'use strict';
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

    async function getPano(req) {
      try {
        var r = await svc.getPanorama(req);
        var d = r && r.data ? r.data : r;
        if (!d || !d.location || !d.location.pano) return null;
        var ll = d.location.latLng;
        return { pano: d.location.pano, lat: typeof ll.lat === 'function' ? ll.lat() : ll.lat, lng: typeof ll.lng === 'function' ? ll.lng() : ll.lng };
      } catch (e) {
        var code = e && (e.code || e.message || '');
        if (/ZERO_RESULTS|NOT_FOUND|UNKNOWN_ERROR/i.test(String(code))) return null;
        if (/OVER_QUERY_LIMIT|REQUEST_DENIED/i.test(String(code))) throw fail('Street View ist nicht erreichbar (' + code + ').', { offline: true });
        return null;
      }
    }
    async function findPanorama(loc) {
      var base = { location: { lat: loc.lat, lng: loc.lng }, source: maps.StreetViewSource.OUTDOOR, preference: maps.StreetViewPreference.NEAREST };
      var hit = await getPano(Object.assign({ radius: 500 }, base));
      if (!hit) hit = await getPano(Object.assign({ radius: 1500 }, base));
      if (!hit && lastErr) throw fail(lastErr.message, { google: true, config: true });
      return hit;
    }

    function panorama(el) {
      var pano = null, statusCb = null, move = true, startPano = null, startPov = { heading: 0, pitch: 0 };
      function ensure() {
        if (pano) return pano;
        pano = new maps.StreetViewPanorama(el, {
          visible: false, pov: { heading: 0, pitch: 0 }, zoom: 0,
          addressControl: false, showRoadLabels: false, fullscreenControl: false, motionTracking: false, motionTrackingControl: false,
          enableCloseButton: false, imageDateControl: false, panControl: false, zoomControl: true, scrollwheel: true,
          clickToGo: move, linksControl: move,
          zoomControlOptions: { position: maps.ControlPosition.RIGHT_CENTER },
        });
        pano.addListener('status_changed', function () { if (statusCb) statusCb(String(pano.getStatus ? pano.getStatus() : 'OK')); });
        return pano;
      }
      return {
        reset: function () { if (pano && startPano) { pano.setPano(startPano); pano.setPov(startPov); pano.setZoom(0); } },
        show: function (o) {
          var p = ensure();
          move = o.move !== false;
          // NMPZ (lock): nichts bewegen, drehen oder zoomen – Bedienelemente aus, Eingaben sperrt zusätzlich das Spiel (pointer-events)
          p.setOptions({ clickToGo: move && !o.lock, linksControl: move && !o.lock, zoomControl: !o.lock, scrollwheel: !o.lock, disableDoubleClickZoom: !!o.lock });
          p.setPano(o.pano); startPano = o.pano; startPov = { heading: Math.floor(Math.random() * 360), pitch: 0 };
          p.setPov(startPov);
          p.setZoom(0);
          p.setVisible(true);
        },
        setMove: function (on) { move = !!on; if (pano) pano.setOptions({ clickToGo: move, linksControl: move }); },
        onStatus: function (cb) { statusCb = cb; },
        refresh: function () { if (pano) { var id = pano.getPano(); pano.setPano(id); pano.setVisible(true); } },
        resize: function () { if (pano) maps.event.trigger(pano, 'resize'); },
        destroy: function () { if (pano) { pano.setVisible(false); } },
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
      var line = new maps.Polyline({ map: null, geodesic: true, strokeColor: '#150f2b', strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeWeight: 3, strokeColor: '#150f2b', scale: 2 }, offset: '0', repeat: '12px' }] });
      var clickCb = null, multi = [];
      mapObj.addListener('click', function (e) { if (clickCb && e.latLng) clickCb({ lat: e.latLng.lat(), lng: e.latLng.lng() }); });
      function clearMulti() { multi.forEach(function (m) { if (m.setMap) m.setMap(null); else m.map = null; }); multi = []; }
      function avPin(color, html, me) { return '<div class="geo-av-pin' + (me ? ' me' : '') + '" style="--pc:' + color + '"><span class="geo-av-face">' + html + '</span></div>'; }
      function pinHtml(color, label, me, html) { if (html) return avPin(color, html, me); return '<svg viewBox="0 0 32 42" width="' + (me ? 36 : 30) + '" height="' + (me ? 47 : 39) + '" aria-hidden="true"><path d="M16 1C8 1 2 7 2 15c0 10 14 26 14 26s14-16 14-26C30 7 24 1 16 1z" fill="' + color + '" stroke="#150f2b" stroke-width="2.5"/><text x="16" y="19" text-anchor="middle" font-family="Fredoka,Nunito,sans-serif" font-weight="700" font-size="11" fill="#150f2b">' + String(label || '').replace(/[<>&]/g, '') + '</text></svg>'; }
      return {
        showResultMulti: function (items, target) {
          clearMulti(); guessMarker.map = null; line.setMap(null);
          var b = new maps.LatLngBounds(); b.extend({ lat: target.lat, lng: target.lng });
          items.forEach(function (it) {
            var m = new Adv({ map: mapObj, position: { lat: it.lat, lng: it.lng }, content: mkContent(pinHtml(it.color, it.label, it.me, it.html)), zIndex: it.me ? 4 : 2, title: it.label });
            var l = new maps.Polyline({ map: mapObj, geodesic: true, path: [{ lat: it.lat, lng: it.lng }, { lat: target.lat, lng: target.lng }], strokeColor: it.color, strokeOpacity: .9, strokeWeight: 3 });
            multi.push(m, l); b.extend({ lat: it.lat, lng: it.lng });
          });
          targetMarker.position = { lat: target.lat, lng: target.lng }; targetMarker.map = mapObj;
          mapObj.fitBounds(b, 60);
          maps.event.addListenerOnce(mapObj, 'idle', function () { if (mapObj.getZoom() > 15) mapObj.setZoom(15); });
        },
        onClick: function (cb) { clickCb = cb; },
        setGuess: function (ll) { if (!ll) { guessMarker.map = null; return; } guessMarker.position = { lat: ll.lat, lng: ll.lng }; guessMarker.map = mapObj; },
        showResult: function (guess, target) {
          clearMulti();
          guessMarker.position = { lat: guess.lat, lng: guess.lng }; guessMarker.map = mapObj;
          targetMarker.position = { lat: target.lat, lng: target.lng }; targetMarker.map = mapObj;
          line.setPath([{ lat: guess.lat, lng: guess.lng }, { lat: target.lat, lng: target.lng }]); line.setMap(mapObj);
          var b = new maps.LatLngBounds(); b.extend({ lat: guess.lat, lng: guess.lng }); b.extend({ lat: target.lat, lng: target.lng });
          mapObj.fitBounds(b, 60);
          maps.event.addListenerOnce(mapObj, 'idle', function () { if (mapObj.getZoom() > 15) mapObj.setZoom(15); });
        },
        clearResult: function () { targetMarker.map = null; line.setMap(null); guessMarker.map = null; clearMulti(); },
        reset: function () { mapObj.setCenter({ lat: 20, lng: 0 }); mapObj.setZoom(1); },
        resize: function () { maps.event.trigger(mapObj, 'resize'); },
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
        show: function (o) { var b = ensure(); b.dataset.pano = o.pano; b.dataset.move = o.move === false ? 'no' : 'yes'; b.dataset.lock = o.lock ? 'yes' : 'no'; if (window.__geoMockPanoFail) { setTimeout(function () { statusCb && statusCb('ZERO_RESULTS'); }, 20); return; } setTimeout(function () { statusCb && statusCb('OK'); }, 20); },
        setMove: function (on) { if (box) box.dataset.move = on ? 'yes' : 'no'; },
        onStatus: function (cb) { statusCb = cb; },
        refresh: function () { if (box) this.show({ pano: box.dataset.pano, move: box.dataset.move === 'yes' }); },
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
      var lastGuess = null, lastTarget = null, multiItems = [];
      var multiLayer = document.createElement('div'); multiLayer.className = 'geo-mock-multi'; box.appendChild(multiLayer);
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
        clearResult: function () { lastGuess = null; lastTarget = null; multiItems = []; redraw(); },
        reset: function () { zoom = 1; cx = 0; cy = 20; redraw(); },
        resize: function () { redraw(); },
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
  return { get: get, isMock: mockRequested, hasKey: function () { return !!cfg().key; }, config: cfg, lastError: function () { return lastErr; }, classifyError: classifyError };
})();
