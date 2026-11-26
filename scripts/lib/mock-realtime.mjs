/**
 * mock-realtime.mjs – Realtime-Ersatz für Browser-Mehrspielertests (Playwright), ohne echtes Supabase.
 *
 * supabase-js wird per Netzwerk-Abfang durch einen kleinen Client ersetzt (channel/on/subscribe/track/untrack/send/
 * presenceState, removeChannel, getChannels; rpc/from liefern „offline“). Alle Kanalnachrichten laufen über diesen
 * Node-Prozess, der gezielt Störungen einspeisen kann:
 *   • relay.cond = { loss, dup, lat:[min,max] } – Paketverlust, doppelte Zustellung, Latenzstreuung (Broadcasts werden
 *     dadurch auch vertauscht),
 *   • relay.disconnect(page) / relay.reconnect(page) – Verbindungsabbruch (Kanal-Fehler, Presence weg) und Rückkehr,
 *   • relay.rejoin(page) – simuliert den automatischen Rejoin von supabase-js nach einer kurzen Störung: Der Kanal
 *     meldet CHANNEL_ERROR und danach wieder SUBSCRIBED; die Presence-Meldung des Clients ist dabei VERLOREN (wie beim
 *     echten Server) und muss vom Client neu gesendet werden,
 *   • relay.slowPresence – Seiten, deren Presence (und dahinter eingereihte Broadcasts) verzögert ankommt.
 * Presence und Status werden je Empfänger geordnet zugestellt (wie über eine WebSocket-Verbindung).
 *
 * Nutzung:  const relay = createRelay();  await relay.install(ctx);  page.on('domcontentloaded', () => relay.dropPage(page));
 */
const sleep = ms => new Promise(r => setTimeout(r, ms));

export const MOCK_SUPABASE = `(() => {
  const chans = new Map(); let seq = 0;
  const res = { data: null, error: { message: 'offline (Test)' } };
  const thenable = () => { const p = Promise.resolve(res); const px = new Proxy(function () {}, { get(t, k) { if (k === 'then') return p.then.bind(p); if (k === 'catch') return p.catch.bind(p); if (k === 'finally') return p.finally.bind(p); return () => px; }, apply() { return px; } }); return px; };
  class Ch {
    constructor(topic, opts) { this.id = 'c' + (++seq) + '-' + Math.random().toString(36).slice(2, 7); this.topic = topic; this.key = (opts && opts.config && opts.config.presence && opts.config.presence.key) || this.id; this.b = []; this.ps = {}; this.cb = null; chans.set(this.id, this); }
    on(type, filter, cb) { this.b.push({ type, ev: filter && filter.event, cb }); return this; }
    subscribe(cb) { this.cb = cb; window.__rtSock = true; window.__rtJoin(this.id, this.topic, this.key); return this; }   // subscribe() verbindet auch den Socket (wie supabase-js)
    track(p) { return window.__rtTrack(this.id, p || null).then(() => 'ok'); }
    untrack() { return window.__rtTrack(this.id, null).then(() => 'ok'); }
    send(m) { if (m && m.type === 'broadcast') window.__rtSend(this.id, m.event, m.payload); return Promise.resolve('ok'); }
    presenceState() { return this.ps; }
  }
  window.__rtDeliver = (id, kind, a, b) => {
    const c = chans.get(id); if (!c) return;
    if (kind === 'status') { if (c.cb) c.cb(a); return; }
    if (kind === 'presence') {
      const before = c.ps; c.ps = a;
      for (const x of c.b) if (x.type === 'presence') {
        if (x.ev === 'sync') x.cb();
        else if (x.ev === 'leave') { const left = []; for (const k in before) if (!a[k]) left.push(...before[k]); if (left.length) x.cb({ key: null, leftPresences: left }); }
        else if (x.ev === 'join') { const joined = []; for (const k in a) if (!before[k]) joined.push(...a[k]); if (joined.length) x.cb({ key: null, newPresences: joined }); }
      }
      return;
    }
    if (kind === 'broadcast') for (const x of c.b) if (x.type === 'broadcast' && x.ev === a) x.cb({ type: 'broadcast', event: a, payload: b });
  };
  window.supabase = { createClient() { return {
    channel: (t, o) => new Ch(t, o),
    removeChannel: c => { if (c && chans.has(c.id)) { chans.delete(c.id); window.__rtLeave(c.id); } return Promise.resolve('ok'); },
    removeAllChannels: () => { for (const c of [...chans.values()]) { chans.delete(c.id); window.__rtLeave(c.id); } return Promise.resolve([]); },
    getChannels: () => [...chans.values()],
    realtime: { isConnected: () => window.__rtSock !== false },
    rpc: name => name === 'room_code_new'
      ? Promise.resolve({ data: Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''), error: null })
      : thenable(),
    from: () => thenable(),
    auth: { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  }; } };
})();`;
export const MOCK_ENV = `window.ENV = { SUPABASE_URL: 'https://mock.invalid', SUPABASE_PUBLISHABLE_KEY: 'mock-key' };`;

export function createRelay() {
  const cond = { loss: 0, dup: 0, lat: [20, 60] };
  const chans = new Map();          // id → { page, topic, key, meta, joined }
  const offline = new Set();        // Seiten ohne Verbindung
  const pending = new Map();        // page → [ids, die beitreten wollen]
  const stats = { sent: 0, lost: 0, dup: 0, delivered: 0 };
  const slowPresence = new Set();
  const fifo = new Map();
  const lat = () => cond.lat[0] + Math.random() * (cond.lat[1] - cond.lat[0]);
  const push = (page, ...args) => page.evaluate(a => window.__rtDeliver && window.__rtDeliver(...a), args).catch(() => {});
  // Geordnete Zustellung je Empfänger-Kanal: FIFO, die jede Zustellung abwartet
  function ordered(id, c, delay, args) {
    let q = fifo.get(id); if (!q) { q = { items: [], busy: false, last: 0 }; fifo.set(id, q); }
    const due = Math.max(Date.now() + delay, q.last); q.last = due;
    q.items.push({ due, args });
    if (q.busy) return;
    q.busy = true;
    (async () => {
      while (q.items.length) {
        const it = q.items.shift();
        const w = it.due - Date.now(); if (w > 0) await sleep(w);
        if (chans.get(id) === c) await push(c.page, id, ...it.args);
      }
      q.busy = false;
    })();
  }
  function presence(topic) {
    const st = {};
    for (const c of chans.values()) if (c.topic === topic && c.joined && c.meta && !offline.has(c.page)) st[c.key] = [c.meta];
    for (const [id, c] of chans) if (c.topic === topic && c.joined && !offline.has(c.page)) ordered(id, c, lat() + (slowPresence.has(c.page) ? 1500 : 0), ['presence', JSON.parse(JSON.stringify(st))]);
  }
  function join(id) {
    const c = chans.get(id); if (!c) return;
    if (offline.has(c.page)) { const l = pending.get(c.page) || []; l.push(id); pending.set(c.page, l); return; }
    setTimeout(() => { if (chans.get(id) !== c || offline.has(c.page)) return; c.joined = true; ordered(id, c, 0, ['status', 'SUBSCRIBED']); presence(c.topic); }, lat());
  }
  const relay = {
    cond, stats, slowPresence, chans,
    /** Kanäle eines Themas (für Prüfungen): [{ key, meta, joined }] */
    members(topicPrefix) { return [...chans.values()].filter(c => c.topic.startsWith(topicPrefix) && c.joined && c.meta && !offline.has(c.page)).map(c => ({ key: c.key, meta: c.meta, page: c.page })); },
    async install(ctx) {
      // jsdelivr (@2, @2.x/dist/umd/…) und unpkg – alle im Projekt verwendeten Quellen
      await ctx.route(/\/@supabase\/supabase-js@2[^"]*$/, r => r.fulfill({ contentType: 'text/javascript', body: MOCK_SUPABASE }));
      await ctx.route('**/env.js', r => r.fulfill({ contentType: 'text/javascript', body: MOCK_ENV }));
      await ctx.exposeBinding('__rtJoin', ({ page }, id, topic, key) => { chans.set(id, { page, topic, key, meta: null, joined: false }); join(id); });
      await ctx.exposeBinding('__rtTrack', ({ page }, id, meta) => { const c = chans.get(id); if (!c || offline.has(page) || !c.joined) return; c.meta = meta; presence(c.topic); });
      await ctx.exposeBinding('__rtLeave', (_s, id) => { const c = chans.get(id); if (!c) return; chans.delete(id); presence(c.topic); });
      await ctx.exposeBinding('__rtSend', ({ page }, id, event, payload) => {
        const c = chans.get(id); if (!c || !c.joined || offline.has(page)) return;
        for (const [rid, r] of chans) {
          if (rid === id || r.topic !== c.topic || !r.joined || offline.has(r.page)) continue;
          stats.sent++;
          if (Math.random() < cond.loss) { stats.lost++; continue; }
          const n = Math.random() < cond.dup ? 2 : 1; if (n > 1) stats.dup++;
          // Seite im Wiederbeitritt: Broadcasts hinter der (verzögerten) Presence einreihen
          if (slowPresence.has(r.page)) { for (let k = 0; k < n; k++) { stats.delivered++; ordered(rid, r, lat(), ['broadcast', event, payload]); } continue; }
          for (let k = 0; k < n; k++) setTimeout(() => { if (chans.get(rid) === r && !offline.has(r.page) && !offline.has(page)) { stats.delivered++; push(r.page, rid, 'broadcast', event, payload); } }, lat());
        }
      });
    },
    /** Verbindungsabbruch: Kanal-Fehler melden, Presence weg. */
    disconnect(page) {
      offline.add(page);
      const topics = new Set();
      for (const [id, c] of chans) if (c.page === page) { c.joined = false; c.meta = null; topics.add(c.topic); push(page, id, 'status', 'CHANNEL_ERROR'); }
      for (const t of topics) presence(t);
    },
    /**
     * Server schließt die Kanäle (z. B. Nachrichtenlimit, Verbindung länger weg): Status CLOSED, Presence weg, Seite offline.
     * Geschlossene Kanäle verbinden sich NICHT selbst wieder (wie supabase-js) – der Spielcode muss neu aufbauen.
     */
    close(page) {
      offline.add(page);
      const topics = new Set();
      for (const [id, c] of chans) if (c.page === page) { c.joined = false; c.meta = null; c.closed = true; topics.add(c.topic); push(page, id, 'status', 'CLOSED'); }
      for (const t of topics) presence(t);
    },
    /**
     * Stiller Abbruch: Der Socket ist weg, die Kanäle bekommen KEIN Ereignis (beobachtet am echten Server, wenn die
     * Verbindung ohne Benachrichtigung abgebaut wird). Nur ein Wächter im Spielcode, der realtime.isConnected() prüft,
     * kann das erkennen. Kanäle verbinden sich nicht selbst neu.
     */
    silentDrop(page) {
      offline.add(page);
      const topics = new Set();
      for (const c of chans.values()) if (c.page === page) { c.joined = false; c.meta = null; c.closed = true; topics.add(c.topic); }
      page.evaluate(() => { window.__rtSock = false; }).catch(() => {});
      for (const t of topics) presence(t);
    },
    /** Rückkehr: Kanäle melden sich neu an (SUBSCRIBED); die alte Presence ist weg und muss neu gemeldet werden. */
    reconnect(page) {
      offline.delete(page);
      for (const [id, c] of chans) if (c.page === page && !c.joined && !c.closed) join(id);
      for (const id of pending.get(page) || []) join(id);
      pending.delete(page);
    },
    /** Kurzer Aussetzer mit automatischem Rejoin durch supabase-js (gleiche Kanäle, Presence verloren). */
    async rejoin(page, ms = 1500) { relay.disconnect(page); await sleep(ms); relay.reconnect(page); },
    /** Neuladen: alte Kanäle der Seite verschwinden. */
    dropPage(page) {
      const topics = new Set();
      for (const [id, c] of chans) if (c.page === page) { chans.delete(id); topics.add(c.topic); }
      for (const t of topics) presence(t);
    },
  };
  return relay;
}
