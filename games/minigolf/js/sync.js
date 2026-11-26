/**
 * sync.js – zuverlässige Übertragung des eigenen Spielfortschritts an den Host (ohne DOM, in Node testbar).
 *
 * Problem vorher: Schlag, Ruheposition und Einlochen gingen als einzelne Broadcast-Nachrichten an den Host –
 * ohne Bestätigung und ohne Wiederholung. Ging eine Nachricht verloren (Funkloch, Kanal kurz getrennt,
 * Nachrichtenlimit des Realtime-Servers), blieb der Spieler beim Host – und damit bei allen – stehen.
 * Nach dem Neuladen übernahm der Client dann den veralteten Host-Stand.
 *
 * Jetzt: Jeder Client führt EINEN Fortschritts-Schnappschuss je Match:
 *   { m: Match-ID, q: Sequenznummer, h: Bahn, n: Schläge, p: [x,y,z] letzte Ruheposition,
 *     st: 0 rollt · 1 liegt · 2 eingelocht, ht: Host-Zeit des Einlochens, ld: geladene Bahn,
 *     sk: „weiter“ auf Bahn, sc: { Bahn: Schläge } eigene eingelochte Ergebnisse }
 *  • Jede Änderung erhöht q und wird sofort gesendet (idempotent: der Host übernimmt nur q > bisher).
 *  • Bestätigung: der Host veröffentlicht q je Spieler im Match-Zustand (S.P[id].q). Solange der
 *    veröffentlichte Wert kleiner ist, wird der volle Schnappschuss wiederholt (0,8 s → max. 3 s).
 *    Das deckt auch einen Host-Wechsel ab: hat der neue Host einen älteren Stand, wird nachgeliefert.
 *  • Der Schnappschuss liegt im sessionStorage (je Lobby-Code): Neuladen stellt Position, Schläge und
 *    „eingelocht“ wieder her, statt den veralteten Host-Stand zu übernehmen.
 */
const RESEND_MIN = 800, RESEND_MAX = 3000;

export function createProgress(o) {
  // o: { store: { get(k), set(k, v), del(k) }, now(): Host-Zeit, send(msg) → bool, log(kind, data) }
  const log = o.log || (() => {});
  let key = null, P = null, hostQ = -1, lastSend = 0, wait = RESEND_MIN, sentQ = 0;
  const persist = () => { if (key && P) o.store.set(key, P); };

  function flush(reason) {
    if (!P) return false;
    lastSend = o.clock ? o.clock() : Date.now();
    sentQ = P.q;
    const ok = o.send({ k: 'prog', m: P.m, q: P.q, h: P.h, n: P.n, p: P.p, st: P.st, ht: P.ht, ld: P.ld, sk: P.sk, sc: P.sc });
    log('prog-send', { q: P.q, h: P.h, n: P.n, st: P.st, ack: hostQ, why: reason || 'change', ok: !!ok });
    return ok;
  }

  return {
    /** Lobby betreten/verlassen: Schnappschuss dieser Lobby laden (null = verlassen). */
    bind(code) {
      key = code ? 'mgProg:' + code : null;
      P = null; hostQ = -1; wait = RESEND_MIN;
      if (key) { const v = o.store.get(key); if (v && typeof v === 'object' && typeof v.m === 'string' && Number.isFinite(v.q)) P = v; }
    },
    /** Lobby endgültig verlassen: gespeicherten Fortschritt löschen. */
    forget() { if (key) o.store.del(key); P = null; hostQ = -1; },
    get snap() { return P; },
    get acked() { return hostQ; },
    /** Neues Match: alter Schnappschuss (anderes Match) wird ersetzt. */
    begin(matchId) {
      if (!P || P.m !== matchId) {
        P = { m: matchId, q: 0, h: -1, n: 0, p: null, st: 1, ht: 0, ld: -1, sk: -1, sc: {} };
        hostQ = -1; wait = RESEND_MIN;
        persist();
      }
      return P;
    },
    /** Gespeicherter Stand für genau diese Bahn (nach Neuladen), sonst null. */
    saved(matchId, hole) { return P && P.m === matchId && P.h === hole ? P : null; },
    /** Eigener Fortschritt hat sich geändert → neue Sequenznummer, speichern, sofort senden. */
    set(patch) {
      if (!P) return;
      Object.assign(P, patch);
      P.q++;
      wait = RESEND_MIN;
      persist();
      flush('change');
    },
    /**
     * Stand des Hosts aus dem veröffentlichten Match-Zustand: q = S.P[me].q.
     * Bewusst KEIN Maximum: ein neuer Host mit älterem Stand muss wieder nachgeliefert bekommen.
     */
    sync(q) {
      const prev = hostQ;
      hostQ = Number.isFinite(q) ? q : 0;
      if (P && hostQ > P.q) { P.q = hostQ; persist(); }          // z. B. neuer Tab ohne gespeicherten Stand: über den Host-Stand springen
      if (P && hostQ >= P.q && prev < P.q) { wait = RESEND_MIN; log('prog-ack', { q: hostQ }); }
    },
    /** Noch nicht vom Host bestätigt? */
    get pending() { return !!P && P.q > 0 && hostQ < P.q; },
    /** Regelmäßig aufrufen: wiederholt den Schnappschuss, bis der Host ihn bestätigt (mit Backoff). */
    tick() {
      if (!P || !(P.q > 0) || hostQ >= P.q) return false;
      const t = o.clock ? o.clock() : Date.now();
      if (t - lastSend < wait) return false;
      wait = Math.min(RESEND_MAX, wait * 1.5);
      return flush(sentQ === P.q ? 'resend' : 'change');
    },
    /** Sofort senden (nach Wiederverbindung oder Host-Wechsel), falls etwas offen ist. */
    kick(reason) { if (P && P.q > 0 && hostQ < P.q) { wait = RESEND_MIN; return flush(reason || 'kick'); } return false; },
  };
}

/** Kleiner Speicher-Adapter für sessionStorage (Fehler wie volle Quote oder Privatmodus werden geschluckt). */
export function sessionStore() {
  return {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k) || 'null'); } catch (_) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
    del(k) { try { sessionStorage.removeItem(k); } catch (_) {} },
  };
}
