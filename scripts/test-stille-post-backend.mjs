// Live-Test „Bilder-Stille-Post“ gegen das Backend aus env.js (PostgREST → jede Anfrage eine eigene Transaktion).
// Prüft: komplette Partien mit 3, 8 und 20 Spielern mit gleichzeitigen Abgaben aller Spieler, korrekte Kette und
// Reihenfolge, Sichtbarkeit (nur letzter Beitrag, nichts vor der Auflösung), Rechte/RLS, synchrone Auflösung,
// abgelaufene Timer (Entwurf wird übernommen, Fehlendes übersprungen/ersetzt), Verbindungsabbruch + Wiedereinstieg.
// Test-Spieler-IDs beginnen mit „qa-tel-“; alle verlassen am Ende den Raum (→ Raum wird gelöscht).
// Aufruf: node scripts/test-stille-post-backend.mjs   (dauert ca. 1–2 min)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const env = readFileSync(new URL('../env.js', import.meta.url), 'utf8');
const URL_ = env.match(/SUPABASE_URL:\s*"([^"]+)"/)[1];
const KEY = env.match(/SUPABASE_PUBLISHABLE_KEY:\s*"([^"]+)"/)[1];
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
async function rpc(name, a) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: 'POST', headers: H, body: JSON.stringify(a) });
    const text = await r.text(); const body = text ? JSON.parse(text) : null;
    if (r.status >= 500 && attempt < 2 && /fetch|timeout|connection/i.test(text)) continue;
    if (!r.ok) { const e = new Error(body?.message || text); e.status = r.status; throw e; }
    return body;
  }
}
async function get(path) { const r = await fetch(`${URL_}/rest/v1/${path}`, { headers: H }); const t = await r.text(); return { status: r.status, body: t ? JSON.parse(t) : null }; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const one = r => (Array.isArray(r) ? r[0] : r);
const run = Date.now().toString(36);
const step = m => console.log('✓ ' + m);
const rooms = [];   // [{ room, players }] – zum Aufräumen
const args = (room, p, extra) => ({ p_room_id: room, p_player_id: p.id, p_member_token: p.token, ...(extra || {}) });
const roomState = async room => (await get(`game_rooms?id=eq.${room}&select=state,version,host_player_id`)).body[0];
const txt = (i, k) => `S${i}-K${k} ${run}`;
const drw = (i, k) => ({ ops: [{ k: 's', c: '#000000', w: 6, p: [i, k, i + 10, k + 10, 400, 400] }] });

async function newRoom(n, settings, tag) {
  const players = Array.from({ length: n }, (_, i) => ({ id: `qa-tel-${tag}-${i}-${run}`, name: `QA ${tag}${i}`, token: crypto.randomUUID() }));
  const cr = one(await rpc('tel_create', { p_player_id: players[0].id, p_player_name: players[0].name, p_avatar: '', p_member_token: players[0].token, p_settings: settings || {} }));
  const entry = { room: cr.room_id, code: cr.room_code, players };
  rooms.push(entry);
  // gleichzeitige Beitritte
  await Promise.all(players.slice(1).map(p => rpc('tel_join', { p_code: cr.room_code, p_player_id: p.id, p_player_name: p.name, p_avatar: '', p_member_token: p.token })));
  return entry;
}

// Komplette Partie: in jedem Schritt holen alle gleichzeitig ihren Auftrag und geben gleichzeitig ab
async function fullGame(n) {
  const t0 = Date.now();
  const { room, players } = await newRoom(n, { textTime: 30, drawTime: 60, present: true }, 'n' + n);
  const byId = Object.fromEntries(players.map(p => [p.id, p]));
  const host = players[0];
  await rpc('tel_start', args(room, host));
  let s = (await roomState(room)).state;
  const order = s.order;
  assert.equal(order.length, n); assert.equal(s.steps, n); assert.equal(s.phase, 'write');
  assert.ok(!JSON.stringify(s).includes('S0-K0'), 'Inhalte im öffentlichen State');
  for (let k = 0; k < n; k++) {
    const tasks = await Promise.all(order.map(id => rpc('tel_get_task', args(room, byId[id]))));
    tasks.forEach((t, pos) => {
      assert.equal(t.step, k); assert.equal(t.story, ((pos - k) % n + n) % n, 'Zuordnung');
      if (k === 0) assert.equal(t.prompt, undefined, 'Startsatz ohne Vorgabe');
      else if (k % 2 === 1) { assert.equal(t.prompt.text, txt(t.story, k - 1), 'Zeichner sieht den letzten Satz'); assert.equal(t.prompt.drawing, null); }
      else { assert.deepEqual(t.prompt.drawing.ops, drw(t.story, k - 1).ops, 'Beschreiber sieht die letzte Zeichnung'); assert.equal(t.prompt.text, null); }
      assert.ok(!JSON.stringify(t).includes(`K${k - 2} `) || k < 2, 'ältere Beiträge sichtbar');
    });
    assert.equal(new Set(tasks.map(t => t.story)).size, n, 'Permutation');
    // Alle geben gleichzeitig ab
    const res = await Promise.all(order.map((id, pos) => rpc('tel_submit', args(room, byId[id], k % 2 === 1
      ? { p_step: k, p_drawing: drw(tasks[pos].story, k), p_final: true }
      : { p_step: k, p_text: txt(tasks[pos].story, k), p_final: true }))));
    assert.ok(res.every(r => r.result === 'done'), 'gleichzeitige Abgaben: ' + JSON.stringify(res));
    s = (await roomState(room)).state;
    if (k < n - 1) assert.equal(s.step, k + 1, `alle fertig → Schritt ${k + 1}`);
  }
  assert.equal(s.phase, 'reveal');
  // Vor dem Enthüllen nichts abrufbar
  const hidden = await rpc('tel_get_story', args(room, players[1], { p_story: Math.min(1, n - 1), p_from: 0 }));
  assert.equal(hidden.entries.length, 0, 'nicht enthüllte Geschichte abrufbar');
  // Präsentationsmodus: Host hat nur weiter/zurück, Gäste gar nichts
  await assert.rejects(rpc('tel_reveal', args(room, host, { p_action: 'all', p_story: null })), /Nur weiter oder zurück/);
  await assert.rejects(rpc('tel_reveal', args(room, players[1], { p_action: 'next', p_story: null })), /Nur der Host/);
  // Synchrone Auflösung: Host blättert, alle sehen denselben Stand und dieselben Inhalte
  for (let i = 0; i < 3; i++) await rpc('tel_reveal', args(room, host, { p_action: 'next', p_story: null }));
  await rpc('tel_reveal', args(room, host, { p_action: 'prev', p_story: null }));
  await rpc('tel_reveal', args(room, host, { p_action: 'next', p_story: null }));
  const views = await Promise.all(players.slice(0, Math.min(n, 5)).map(async p => {
    const st = (await roomState(room)).state.reveal;
    const story = await rpc('tel_get_story', args(room, p, { p_story: st.story, p_from: 0 }));
    return JSON.stringify([st.story, st.shown, story.entries.map(e => [e.step, e.author, e.text, e.drawing])]);
  }));
  assert.equal(new Set(views).size, 1, 'Auflösung nicht für alle gleich');
  assert.equal(JSON.parse(views[0])[2].length, JSON.parse(views[0])[1], 'genau die enthüllten Beiträge');
  // Bis zum Ende durchblättern → Endstand, dort sieht jeder alle Geschichten
  for (let i = 0; i < n * n + 2 && (await roomState(room)).state.phase === 'reveal'; i++) await rpc('tel_reveal', args(room, host, { p_action: 'next', p_story: null }));
  assert.equal((await roomState(room)).state.phase, 'finished');
  // Ketten komplett prüfen
  for (let i = 0; i < n; i++) {
    const story = await rpc('tel_get_story', args(room, players[n - 1], { p_story: i, p_from: 0 }));
    assert.equal(story.entries.length, n);
    story.entries.forEach((e, k) => {
      assert.equal(e.step, k); assert.equal(e.author, order[(i + k) % n], 'Autor');
      if (k % 2 === 1) assert.deepEqual(e.drawing.ops, drw(i, k).ops); else assert.equal(e.text, txt(i, k));
      assert.ok(Date.parse(e.at) > 0, 'Zeitstempel');
    });
    assert.equal(new Set(story.entries.map(e => e.author)).size, n, 'jeder genau einmal je Geschichte');
  }
  step(`${n} Spieler: ${n} Geschichten × ${n} Schritte, gleichzeitige Abgaben, Kette/Sichtbarkeit/Auflösung korrekt (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}

try {
  // ── Rechte / RLS ───────────────────────────────────────────────────
  for (const t of ['tel_entries', 'tel_votes']) assert.notEqual((await get(`${t}?select=*&limit=1`)).status, 200, `${t} öffentlich lesbar`);
  {
    const { room, code, players } = await newRoom(3, {}, 'sec');
    const [A, B] = players;
    await assert.rejects(rpc('game_room_set_state', { p_room_id: room, p_player_id: A.id, p_member_token: A.token, p_expected_version: (await roomState(room)).version, p_state: { phase: 'reveal' } }), /tel_\*/, 'generisches State-Schreiben nicht gesperrt');
    await assert.rejects(rpc('tel_join', { p_code: code, p_player_id: B.id, p_player_name: 'Dieb', p_avatar: '', p_member_token: crypto.randomUUID() }), /schon im Raum/, 'Token-Diebstahl');
    await assert.rejects(rpc('tel_get_task', { p_room_id: room, p_player_id: B.id, p_member_token: crypto.randomUUID() }), /Kein Zugriff/);
    await assert.rejects(rpc('tel_start', args(room, B)), /Nur der Host/);
    await assert.rejects(rpc('tel_get_story', args(room, A, { p_story: 0, p_from: 0 })), /erst bei der Auflösung/);
    const upd = await fetch(`${URL_}/rest/v1/game_rooms?id=eq.${room}`, { method: 'PATCH', headers: H, body: JSON.stringify({ state: {} }) });
    assert.ok(upd.status >= 400 || (await roomState(room)).state.phase === 'lobby', 'game_rooms direkt beschreibbar');
    step('Rechte: private Tabellen gesperrt, kein State-Schreiben, kein Token-Diebstahl, Host-Rechte, nichts vor der Auflösung');
  }

  // ── Ohne Zeitlimit: Host-Frist lässt allen 30 s ─────────────────────
  {
    const { room, players } = await newRoom(3, { noTimer: true }, 'nt');
    await rpc('tel_start', args(room, players[0]));
    assert.equal((await roomState(room)).state.deadline, null, 'ohne Zeitlimit keine Frist');
    await rpc('tel_submit', args(room, players[0], { p_step: 0, p_text: 'fertig', p_final: true }));
    await rpc('tel_force', args(room, players[0]));
    const s = (await roomState(room)).state, now = (await rpc('tel_sync', args(room, players[1]))).now;
    assert.ok(s.forced && s.deadline - now > 28000 && s.deadline - now <= 30000, 'Frist 30 s: ' + (s.deadline - now));
    step('Ohne Zeitlimit: Host kann eine Frist setzen – alle anderen haben dann noch 30 s');
  }

  // ── Komplette Partien ──────────────────────────────────────────────
  await fullGame(3);
  await fullGame(8);
  await fullGame(20);

  // ── Timer, Entwürfe, Ausfälle, Wiedereinstieg ──────────────────────
  {
    const { room, code, players } = await newRoom(4, { textTime: 30, drawTime: 60, voting: true, present: true }, 'time');
    const byId = Object.fromEntries(players.map(p => [p.id, p]));
    const host = players[0];
    await rpc('tel_start', args(room, host));
    const order = (await roomState(room)).state.order, P = order.map(id => byId[id]);
    // Schritt 0: zwei geben ab, einer hat nur einen Entwurf, einer schreibt nichts
    await Promise.all([
      rpc('tel_submit', args(room, P[0], { p_step: 0, p_text: 'Satz null', p_final: true })),
      rpc('tel_submit', args(room, P[1], { p_step: 0, p_text: 'Satz eins', p_final: true })),
      rpc('tel_submit', args(room, P[2], { p_step: 0, p_text: 'Entwurf zwei', p_final: false })),
    ]);
    // Reconnect: Entwurf kommt beim erneuten Laden zurück
    assert.equal((await rpc('tel_get_task', args(room, P[2]))).draft, 'Entwurf zwei', 'Entwurf nach Reconnect');
    assert.equal((await rpc('tel_submit', args(room, P[0], { p_step: 0, p_text: 'Überschrieben', p_final: true }))).result, 'already', 'Abgabe überschreibbar');
    // „Fertig“ zurücknehmen: wird wieder Entwurf, „fertig“-Markierung verschwindet, danach erneut abgeben
    const un = await rpc('tel_unsubmit', args(room, P[1], { p_step: 0 }));
    assert.equal(un.result, 'reopened'); assert.equal(un.text, 'Satz eins');
    assert.ok(!(await roomState(room)).state.done?.[P[1].id], 'nach Zurücknehmen noch als fertig markiert');
    const reTask = await rpc('tel_get_task', args(room, P[1]));
    assert.equal(reTask.submitted, false); assert.equal(reTask.draft, 'Satz eins', 'zurückgenommener Satz geht verloren');
    assert.equal((await rpc('tel_unsubmit', args(room, P[3], { p_step: 0 }))).result, 'none', 'nicht abgegebener Beitrag zurückgenommen');
    assert.equal((await rpc('tel_unsubmit', args(room, P[1], { p_step: 5 }))).result, 'closed');
    await assert.rejects(rpc('tel_unsubmit', args(room, { id: P[1].id, token: crypto.randomUUID() }, { p_step: 0 })), /Kein Zugriff/);
    assert.equal((await rpc('tel_submit', args(room, P[1], { p_step: 0, p_text: 'Satz eins', p_final: true }))).result, 'done', 'erneute Abgabe nach Zurücknehmen');
    assert.ok((await roomState(room)).state.done?.[P[1].id]);
    step('Abgabe zurücknehmen („Doch noch ändern“): wieder Entwurf mit Inhalt, erneut abgebbar, fremde/falsche Schritte abgewiesen');
    // Mit Zeitlimit kann der Host die Zeit der anderen nicht verkürzen
    await assert.rejects(rpc('tel_force', args(room, host)), /Mit Zeitlimit/, 'Host verkürzt die Zeit');
    // Echter Ablauf: 3 s Countdown + 30 s + 2,5 s Kulanz – vorher darf nichts passieren
    const dl = Number((await roomState(room)).state.deadline);
    let s;
    for (;;) {
      // alle bleiben online (wie echte Clients mit Heartbeat) – sonst zählen Wartende als abwesend
      await Promise.all(P.slice(1).map(p => rpc('tel_sync', args(room, p))));
      const serverNow = (await rpc('tel_sync', args(room, host))).now;
      s = (await roomState(room)).state;
      if (s.phase === 'write') assert.ok(serverNow < dl + 4500, 'Phase hängt nach Ablauf');
      else { assert.ok(serverNow >= dl + 2400, 'Phase endete vor Ablauf der Zeit'); break; }
      await sleep(1500);
    }
    assert.equal(s.phase, 'draw', 'abgelaufener Timer schließt die Phase');
    const tasks = await Promise.all(P.map(p => rpc('tel_get_task', args(room, p))));
    const byStory = Object.fromEntries(tasks.map(t => [t.story, t]));
    assert.equal(byStory[2].prompt.text, 'Entwurf zwei', 'Entwurf bei Zeitablauf übernommen');
    assert.ok(byStory[3].prompt.text.length > 5, 'fehlender Startsatz → Zufallssatz');
    assert.equal((await rpc('tel_submit', args(room, P[3], { p_step: 0, p_text: 'zu spät', p_final: true }))).result, 'closed');
    step('Abgelaufener Timer (echte 30 s, Host kann nicht verkürzen): Entwurf übernommen, fehlender Satz ersetzt, späte/doppelte Abgaben abgewiesen');

    // Schritt 1 (Zeichnen): ein Spieler bricht ab (verlässt den Raum) – die anderen geben ab → kein Warten auf ihn
    const leaver = P[(1 + 1) % 4];   // zeichnet Geschichte 1
    await rpc('tel_leave', args(room, leaver));
    await Promise.all(P.filter(p => p !== leaver).map(p => {
      const t = tasks.find(x => x === tasks[P.indexOf(p)]);
      return rpc('tel_submit', args(room, p, { p_step: 1, p_drawing: drw(t.story, 1), p_final: true }));
    }));
    s = (await roomState(room)).state;
    assert.equal(s.phase, 'describe', 'Abwesender blockiert die Weitergabe nicht');
    // Beschreiber von Geschichte 1: Zeichnung fehlt → letzten Satz neu formulieren
    const t2 = await Promise.all(P.filter(p => p !== leaver).map(p => rpc('tel_get_task', args(room, p))));
    const s1 = t2.find(t => t.story === 1);
    if (s1) { assert.ok(s1.prompt.rephrase, 'fehlende Zeichnung → neu formulieren'); assert.equal(s1.prompt.text, 'Satz eins'); }
    // Wiedereinstieg des Gegangenen mitten in der Partie (gleicher Code, gleiches Token)
    const rj = one(await rpc('tel_join', { p_code: code, p_player_id: leaver.id, p_player_name: leaver.name, p_avatar: '', p_member_token: leaver.token }));
    assert.equal(rj.status, 'player', 'Wiedereinstieg als Mitspieler');
    const back = await rpc('tel_get_task', args(room, leaver));
    assert.equal(back.step, 2, 'zurück im aktuellen Schritt'); assert.equal(back.submitted, false);
    await assert.rejects(rpc('tel_join', { p_code: code, p_player_id: `qa-tel-late-${run}`, p_player_name: 'Neu', p_avatar: '', p_member_token: crypto.randomUUID() }), /Partie läuft/);
    step('Verbindungsabbruch: Geschichten laufen weiter, Lücke wird übersprungen, Rückkehr mitten im Spiel möglich');

    // Rest ausspielen
    for (let k = 2; k < 4; k++) {
      const ts = await Promise.all(P.map(p => rpc('tel_get_task', args(room, p))));
      await Promise.all(P.map((p, i) => rpc('tel_submit', args(room, p, k % 2 ? { p_step: k, p_drawing: drw(ts[i].story, k), p_final: true } : { p_step: k, p_text: txt(ts[i].story, k), p_final: true }))));
    }
    s = (await roomState(room)).state;
    assert.equal(s.phase, 'reveal');
    const curHost = byId[(await roomState(room)).host_player_id];   // Host kann gewechselt haben (Gegangener war evtl. Host)
    for (let i = 0; i < 20 && (await roomState(room)).state.phase === 'reveal'; i++) await rpc('tel_reveal', args(room, curHost, { p_action: 'next', p_story: null }));
    assert.equal((await roomState(room)).state.phase, 'vote', 'nach der letzten Geschichte → Abstimmung');
    const st1 = await rpc('tel_get_story', args(room, P[0], { p_story: 1, p_from: 0 }));
    assert.deepEqual(st1.entries.map(e => e.status), ['done', 'skipped', 'done', 'done'], 'übersprungener Schritt in der Auflösung');
    await assert.rejects(rpc('tel_vote', args(room, P[0], { p_story: 0 })), /eigene Geschichte/);
    await Promise.all(P.map((p, i) => rpc('tel_vote', args(room, p, { p_story: i === 1 ? 2 : 1 }))));
    s = (await roomState(room)).state;
    assert.equal(s.phase, 'finished'); assert.deepEqual(s.result.winners, [1]); assert.equal(s.result.counts['1'], 3);
    step('Präsentationsmodus bis zum Ende, Abstimmung (keine eigene Geschichte, Ergebnis erst am Ende)');
  }

  // ── Ohne Präsentationsmodus: Auflösung läuft automatisch, für alle gleich ──
  {
    const { room, players } = await newRoom(3, { steps: 2 }, 'auto');
    const byId = Object.fromEntries(players.map(p => [p.id, p])), host = players[0];
    await rpc('tel_start', args(room, host));
    const order = (await roomState(room)).state.order;
    for (let k = 0; k < 2; k++) {
      const ts = await Promise.all(order.map(id => rpc('tel_get_task', args(room, byId[id]))));
      await Promise.all(order.map((id, i) => rpc('tel_submit', args(room, byId[id], k ? { p_step: k, p_drawing: drw(ts[i].story, k), p_final: true } : { p_step: k, p_text: txt(ts[i].story, k), p_final: true }))));
    }
    let s = (await roomState(room)).state;
    assert.equal(s.phase, 'reveal'); assert.ok(s.reveal.auto && s.reveal.next, 'läuft automatisch');
    await assert.rejects(rpc('tel_reveal', args(room, host, { p_action: 'next', p_story: null })), /läuft automatisch/, 'Host blättert ohne Präsentationsmodus');
    // Nach ~5 s geht es von selbst weiter – egal welcher Client den Takt auslöst; alle lesen denselben Stand
    const until = Number(s.reveal.next);
    for (;;) {
      await Promise.all(players.map(p => rpc('tel_sync', args(room, p))));
      s = (await roomState(room)).state;
      if (s.reveal.shown === 2 || (await rpc('tel_sync', args(room, host))).now > until + 6000) break;
      await sleep(500);
    }
    assert.equal(s.reveal.shown, 2, 'Auflösung läuft automatisch weiter');
    const views = await Promise.all(players.map(p => rpc('tel_get_story', args(room, p, { p_story: 0, p_from: 0 })).then(r => r.entries.length)));
    assert.deepEqual(views, [2, 2, 2], 'alle sehen denselben Stand');
    step('Ohne Präsentationsmodus: Auflösung läuft automatisch und für alle gleich, Host kann nicht blättern');
  }
  console.log('\nAlle Backend-Tests bestanden.');
} finally {
  for (const r of rooms) await Promise.all(r.players.map(p => rpc('tel_leave', args(r.room, p)).catch(() => {})));
}
