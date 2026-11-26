# Multiplayer-Stabilität – Untersuchung und Änderungen (26.11.2026)

Anlass: Minigolf-Test mit sechs Spielern. Spieler blieben aus Sicht der anderen stehen, Einlochen wurde nicht
überall registriert, Spielstände wichen ab, und nach dem Neuladen landete man wieder auf einer alten Position.
Dieses Dokument beschreibt Ursachen, Änderungen, Tests und offene Punkte. Was nur vermutet und nicht belegt ist,
steht ausdrücklich so da.

---

## 1. Festgestellte Fehler und tatsächliche Ursachen (Minigolf)

Minigolf hat keinen Spielserver. Ein Teilnehmer ist Host und führt den Match-Zustand, alles läuft über Supabase
Realtime (Presence + Broadcast) im Kanal `golf-<CODE>`.

| # | Symptom | Ursache im Code (vorher) | Status |
|---|---------|--------------------------|--------|
| U1 | Spieler bleibt für andere stehen, Einlochen wird nicht registriert, Spielstände weichen ab | Schlag, Ruheposition und Einlochen gingen als **einzelne Broadcast-Nachrichten** (`ev`: `shot`/`rest`/`holed`) an den Host – **ohne Bestätigung und ohne Wiederholung**. `send()` verwarf Nachrichten stillschweigend, solange der Kanal getrennt war. Eine verlorene `holed`-Nachricht hieß: Der Host wertete den Spieler nie als fertig, alle anderen sahen ihn an der letzten gemeldeten Position. | **behoben**, durch Tests belegt |
| U2 | Nach Neuladen zurück auf die alte Position, Schläge verloren | Nach dem Neuladen setzte `loadHole()` den Ball auf `S.P[me].pos` und die Schläge auf `S.P[me].cur`, also auf den **Host-Stand**. War der wegen U1 veraltet, wurde der echte Fortschritt überschrieben. Lokal wurde nichts gespeichert. | **behoben**, durch Tests belegt |
| U3 | Problem tritt erst ab ca. 6 Spielern deutlich auf | Ball-Bilder wurden in Bewegung mit **10 Hz** gesendet; jede Nachricht geht an alle Mitspieler. Bei 6 Spielern sind das bis zu 6 × 10 × 5 = **300 zugestellte Nachrichten/s**. Supabase Realtime begrenzt Nachrichten je Projekt/Tenant (Standard beim Selbsthosting: `max_events_per_second` = 100). Wird das Limit überschritten, verwirft der Server Nachrichten bzw. schließt Kanäle → U1 schlägt zu. | **behoben und gegen den echten Server belegt** (Abschnitt 6.3): Mit der alten Rate (fest 10 Hz) meldete der echte Realtime-Server bei 6 Spielern **54 Systemmeldungen**, die Clients hatten **112 Kanal-Fehler** und **50 Wiederverbindungen** in einer Partie. Eine nur gesenkte Rate reichte bei 8 Spielern nicht (bis 117 Meldungen). Endstand mit Schlag-Nachbildung statt Positionsstrom: **0 Meldungen in vier Läufen mit 6–8 Spielern**. Die Serverkonfiguration selbst (Limitwert) habe ich nicht eingesehen. |
| U4 | Nach Verbindungsabbruch lange „weg“ | Kanal-Wiederaufbau frühestens nach **10 s**, danach 15 s, 20 s. Keine Reaktion auf `online` oder einen wieder sichtbaren Tab. | **behoben** |
| U5 | Match friert ein, wenn der Host den Browser minimiert | Der Host trieb das Match (Fristen, Phasenwechsel, Veröffentlichen) nur in `requestAnimationFrame`. Das läuft in Hintergrund-Tabs nicht. | **behoben**, durch Test belegt |
| U6 | Nach Host-Wechsel ignorieren Clients den neuen Host | Clients übernahmen nur Zustände mit höherer Version `v`. Hatte der neue Host einen älteren Stand als ein Client, ignorierte dieser die neuen Zustände, bis `v` aufgeholt hatte. Kam der alte Host zurück, gewann er wegen seines frühen Beitrittszeitpunkts die Host-Wahl wieder, obwohl sein Stand veraltet war. | **behoben** (Host-Epoche), durch Test belegt |
| U7 | Match hängt in „Bahn wird geladen“ | Fiel der Host während der Bahnerzeugung weg, erzeugte der neue Host die Bahn nicht. | **behoben**, durch Test belegt |
| U8 | Spieler nach kurzer Funkpause aus der Bahn gewertet | Nach 25 s ohne Presence wurde die Bahn endgültig als „Verbindung weg“ gewertet, auch wenn der Spieler kurz darauf zurück war. | **behoben**: 45 s; wer vor Bahnende zurückkommt, spielt weiter; ein verspätet eingetroffenes Einlochen korrigiert die Wertung nachträglich |
| U9 | Knapp vor Zeitablauf eingelocht, trotzdem „Zeit abgelaufen“ | Die Einlochen-Nachricht kam nach der Frist beim Host an und wurde verworfen. | **behoben**: Einlochzeit (Host-Uhr) wird mitgesendet, 1,5 s Toleranz |
| U10 | Fremde Bälle springen | Ball-Bilder wurden in Ankunftsreihenfolge gepuffert (vertauschte Pakete → Rücksprünge), Duplikate nicht erkannt. | **behoben** |
| U11 | Nach Neuladen sieht man die Lobby, während das Match läuft; man bleibt für alle stehen | **Wettlauf beim Wiederbeitritt:** `joinLobby()` rief nach `await net.join()` immer `show('lobby')` auf. `net.join` wartet aber, bis andere Spieler sichtbar sind. Kam der Match-Zustand des Hosts früher an (der Client meldet sich sofort mit `hello`), war das Spiel schon aufgebaut und wurde danach zurück auf die Lobby geschaltet. `frame()` rechnet nur im Spielbildschirm, der Ball blieb stehen. Gleichzeitig wurde der gespeicherte Fortschritt erst nach dem Beitritt geladen. Dieser Fehler wurde erst durch den 6-Spieler-Browsertest gefunden (Ball mit Geschwindigkeit 6,1 eingefroren, Physik-Rückstand wuchs um 30 s je 30 s). | **behoben**: kein Lobby-Wechsel, wenn schon ein Match läuft; Fortschritt wird vor dem Verbinden geladen. Durch Test belegt (Abschnitt 6.2) |
| U12 | Spieler kann nach einem Schlag nie wieder schlagen; ohne Zeitlimit wartet die ganze Lobby | Die vorhandene 25-s-Notbremse gegen Endlosrollen griff nur für Bälle am Boden. Ein im Luftzustand eingeklemmter Ball kam nie zur Ruhe. | **abgesichert**: Nach 32 s kommt der Ball ohne Strafschlag an eine sichere Stelle zurück (vorhandener „Eingeklemmt“-Mechanismus). Dass ein Hänger in einem frühen Testlauf genau diese Ursache hatte, ist **nicht belegt**; ohne Statusdaten aus jenem Lauf passt auch U11. |
| U13 | Spieler kommt nach einem Verbindungsabbruch nie zurück; wird nach 45 s als „weg“ gewertet, obwohl er weiterspielt | **Tote Verbindung ohne Ereignis:** Wird die WebSocket-Verbindung abgebaut, ohne dass supabase-js die Kanäle benachrichtigt, hielt sich `net.js` weiter für verbunden. Wiederaufbau gab es nur nach einem Kanal-Ereignis, und auch `online` schickte dann nur ein `hello` in die tote Verbindung. Gefunden im Test gegen den echten Server (1 von 2 Läufen mit 8 Spielern: Dana 0 Wiederverbindungen, Wertung 8 statt 2). | **behoben**: Wächter prüft jede Sekunde Socket (`realtime.isConnected()`) und Kanalzustand und baut nach 3 s neu auf (Minigolf, Turbo Rush neu/Evolution). Durch Test belegt; Gegenprobe ohne Wächter: Gast kommt nie zurück. |

Konflikte zwischen lokaler Physik und Host-Zustand gab es nicht in der befürchteten Form: Jeder Client simuliert
nur seinen eigenen Ball, der Host simuliert keine Bälle. Das Problem lag allein darin, wie der Fortschritt an den
Host kam (U1) und wie er nach dem Neuladen zurückgeholt wurde (U2).

## 2. Neue Synchronisationsarchitektur (Minigolf)

**Trennung:** Ball-Bilder (`b`) sind *nur Darstellung* und dürfen verloren gehen. **Verbindlich** ist der
Fortschritts-Schnappschuss je Spieler (`games/minigolf/js/sync.js`):

```
{ k:'prog', m: Match-ID, q: Sequenznummer, h: Bahn, n: Schläge, p: [x,y,z] letzte Ruheposition,
  st: 0 rollt · 1 liegt · 2 eingelocht, ht: Host-Zeit des Einlochens, ld: Bahn geladen, sk: „weiter“, sc: {Bahn: Schläge} }
```

- **Sequenznummer und Idempotenz:** Jede Änderung erhöht `q`. Der Host übernimmt nur `q` > dem bisherigen Wert.
  Doppelte, verspätete und vertauschte Nachrichten ändern nichts (`match.js`, `applyProg`).
- **Bestätigung:** Der Host veröffentlicht `S.P[id].q`. Solange das kleiner ist als das eigene `q`, wiederholt
  der Client den vollen Schnappschuss (0,8 s, steigend bis 3 s), nach Wiederverbindung und Host-Wechsel sofort.
  Verloren gehen kann so nichts mehr, und fehlende Updates werden automatisch erkannt (U1).
- **Autoritativer Zustand:** Der Host bleibt die einzige Instanz für Schlagzahl, Wertung, Fristen und
  Phasenwechsel. Er veröffentlicht gebündelt (höchstens alle 120 ms) und alle 2 s als Abgleich.
- **Versionierung:** `S.ep` (Host-Epoche) + `S.v` (Version). Clients übernehmen nur (ep, v) ≥ bekanntem Stand.
  Ein neuer Host erhöht `ep` (`match.adopt()`) und meldet `ep` in seiner Presence. Bei zwei Host-Ansprüchen
  gewinnt die höhere Epoche, ein zurückkehrender alter Host gibt ab (U6). Hängt die Bahnerzeugung, erzeugt der
  neue Host sie selbst (U7).
- **Neuladen:** Der Schnappschuss liegt im `sessionStorage` (`mgProg:<CODE>`, zusätzlich zur bisherigen
  Spieler-ID `mgId:<CODE>`). Nach dem Neuladen gilt der eigene Stand: Position, Schläge und „eingelocht“ (dann
  Zuschauen statt Abschlag). Der Host bekommt den Stand nachgeliefert (U2). Ein Ball, der beim Neuladen noch
  rollte, liegt danach an der letzten Ruheposition; der Schlag bleibt gezählt.
- **Fremde Bälle werden nachgebildet statt gestreamt:** Die Ballphysik ist deterministisch (fester Zeitschritt,
  gleiche Bahn aus Seed und Signatur, bewegliche Hindernisse hängen nur an der gemeinsamen Spielzeit). Je Schlag geht
  **eine** Nachricht `bs` an alle (Startpunkt, Richtung, Tempo, Spielzeit, gegen Verlust zweimal gesendet), und jeder
  Client simuliert den fremden Ball selbst, so flüssig wie den eigenen. Vorher lief ein Positionsstrom mit 10 Hz je
  rollendem Ball an alle Mitspieler. Bei 6–8 Spielern sprengte das nachweislich das Nachrichtenlimit des Servers (U3).
  Geprüft: 48 von 48 nachgebildeten Schlägen sind bit-genau identisch mit der Bahn des Schützen (Abschnitt 6.1).
- **Korrektur:** Seltene Korrekturbilder (2 Spieler alle 0,7 s … 8 Spieler alle 4 s) werden mit der Nachbildung
  verglichen; weicht sie um mehr als 0,5 ab (z. B. andere Browser-Engine), wechselt der Ball in die Interpolation der
  Bilder (zeitlich einsortiert, Duplikate verworfen, kubisch aus Position und Geschwindigkeit). Das Ruhebild beendet
  die Nachbildung; kleine Abweichungen gleiten weich aus. Meldet der Host eine Ruheposition oder „eingelocht“, ohne
  dass ein Bild ankam, wird die Darstellung nachgezogen (`reconcileOthers`). Niemand bleibt stehen, selbst wenn
  keine einzige Ball-Nachricht ankommt. Mit eingeschalteter Ball-Kollision (Stöße sind nicht vorhersagbar) wird
  weiter gestreamt (2–3 Spieler 10 Hz … 8 Spieler ≈ 2,9 Hz).
- **Sendebudget** (`net.js`): Token-Bucket je Client (14/s, Spitze 24). Ball-Bilder brauchen eine Reserve und
  fallen bei Engpässen weg, verbindliche Nachrichten nicht.
- **Staukontrolle:** Meldet der Server „Too many messages per second“, gilt 15 s lang Engpass: Ball-Bilder höchstens
  1/s und seltener, der Host veröffentlicht höchstens alle 700 ms (sonst 250 ms), Wiederaufbau mit 1–3 s zufälliger
  Verzögerung. Damit kommen nicht alle Clients gleichzeitig zurück und reißen das Limit gleich wieder.
- **Spieleridentität:** Presence-Schlüssel = gespeicherte Spieler-ID. Nach Wiederverbindung oder Neuladen gibt es
  keine doppelten Einträge (Test: „keine doppelten Einträge“).

Protokollversion `NET_PROTO` 1 → 2: Alte und neue Clients sehen sich gegenseitig nicht und mischen sich nicht.

## 3. Wiederverbindung und Wiederherstellung (Minigolf)

- Kanal-Wiederaufbau nach 1,5 / 3 / 6 / 10 / 15 s, **sofort** bei `online` und wenn der Tab wieder sichtbar
  wird. Danach meldet sich der Client mit `hello`, und der Host verteilt den vollen Zustand.
- Herzschlag der Realtime-Verbindung alle 15 s (statt 25 s): Tote Verbindungen werden schneller erkannt.
- **Wächter** (jede Sekunde): Ist der Socket (`realtime.isConnected()`) oder der Kanal seit 3 s nicht verbunden, ohne
  dass ein Kanal-Ereignis kam, wird der Kanal neu aufgebaut (U13). Auch `online` und ein wieder sichtbarer Tab prüfen
  die Verbindung, statt sich auf den gemerkten Status zu verlassen.
- Rückkehrer (gespeicherte Spieler-ID vorhanden) warten beim Beitreten bis zu 15 s statt 6 s auf die Lobby.
- Dezenter Hinweis „Verbindung wird wiederhergestellt …“ erst nach 2 s ohne Verbindung, „Spielstand wird
  abgeglichen …“ erst nach 4 s unbestätigtem Fortschritt. Die laute Meldung kommt im Spiel nicht mehr.
- Host im Hintergrund-Tab: Ein 250-ms-Timer übernimmt den Match-Takt (Browser drosseln ihn im Hintergrund auf
  etwa 1/s; das reicht für Fristen und Veröffentlichung) (U5).
- Kurze Abbrüche (< 45 s) führen nicht zum Ausschluss. Kehrt ein Spieler zurück, bevor die Bahn endet, wird sie
  wieder geöffnet (U8).

## 4. Kamera-Durchblick (Minigolf)

`games/minigolf/js/render/cutaway.js` (vorher nur für Überführungen und Tunnel, hart an/aus).

- **Universell:** `applyTree()` bereitet alle beleuchteten Materialien der Bahn vor: Bahn, Überführungen,
  Spiralen, Tunnel, Brücken, Hindernisse (auch bewegliche, z. B. Windmühlen), Deko (Gebäude, Bäume) und das
  Gelände. Ausgenommen sind Himmel, Wasser, Hintergrundberge und halbtransparente Flächen.
- **Kriterium je Pixel (Shader):** ausgeblendet wird, was (1) im weichen Schlauch zwischen Kamera und Ball liegt,
  (2) mindestens 0,25 über dem Ball und (3) nicht deutlich unter der Blicklinie. Punkt 3 ist neu: Er verhindert,
  dass die Bahn hinter dem Ball auf abschüssigen Strecken Löcher bekommt. Ein Pixel kann nur verdecken, wenn er die
  Blicklinie schneidet.
- Mehrere verdeckende Objekte, verschachtelte Meshes, Instanzen und gemeinsam genutzte Materialien funktionieren
  automatisch, weil je Pixel entschieden wird und es keine Materialwechsel je Objekt gibt. Vorhandene
  Shader-Anpassungen bleiben erhalten (eigener Programm-Schlüssel).
- **Weich:** Ein- und Ausblenden über etwa 0,3 s, dazu der weiche Schlauchrand (Dither-Transparenz, keine
  Sortierfehler).
- **Nur Darstellung und nur lokal:** Schatten (eigenes Tiefenmaterial), Kollision und Physik sind unberührt.
- Kosten: ein paar Uniform-Werte je Bild, ein Shader-Programm. Kartenansicht: aus.
- Das Kriterium ist als `cutKeep()` in JavaScript nachgebildet und in `test:minigolf-sync` geprüft (Abschnitt 6).

## 5. Die anderen Mehrspieler-Spiele

| Spiel / Komponente | Architektur | Befund | Maßnahme |
|---|---|---|---|
| **Memory** (`games/memory/game.js`) | Presence + Broadcast, Peer-to-Peer-Zustand | Nach einem Reconnect stufte sich der Host selbst herab, niemand wählte neu → **Raum ohne Host**, Start/Revanche gesperrt | Nach Presence-Abgleich wird deterministisch neu gewählt (frühester Beitritt), auch wenn der Host-Anspruch anderweitig verschwindet. **Durch Test belegt** (`test:presence-rejoin`): alter Code 0/0/0 Hosts nach dem Rejoin, neuer Code 1/1/1, alle sehen denselben Host |
| **Poker** (Online aus), **Minesweeper**-Räume (aus), **Geo-Suche** (Alpha) | Presence + Broadcast | `track()` nur beim *ersten* `SUBSCRIBED`. supabase-js meldet Presence nach einem automatischen Rejoin nicht neu an (geprüft in realtime-js 2.119.2) → Spieler nach kurzem Aussetzer **dauerhaft „offline“** | `track()` bei jeder (Wieder-)Anmeldung. **Durch Test belegt** (`test:presence-rejoin`): alter Code: Spieler bleibt bei allen drei abwesend, neuer Code: wieder anwesend |
| **Turbo Rush neu / Evolution** (Beta) | wie Minigolf vorher | Wiederaufbau frühestens nach 10 s, keine Reaktion auf `online`/Tab, kein Wächter gegen tote Verbindungen | Wiederaufbau 1,5 s … 15 s, sofort bei `online`/sichtbarem Tab, Wächter (U13). **Durch Test belegt** (`test:turborush-reconnect`): Rückkehr in die Lobby nach 0,2 s statt 7,1 s; stiller Abbruch: 0,2 s statt nie |
| **Zeichnen & Raten, Bilderpost, GeoGuessr-Lobby** | DB-Raum (`game_rooms`), versionierter Serverzustand, RPC-Sync alle 4 s, Realtime nur als Beschleuniger | Server ist autoritativ, Neuabgleich bei Tab-Rückkehr und Resubscribe, Wiedereinstieg über gespeicherte Sitzung, Offline erst nach 30 s | keine Änderung nötig |
| **UNO, Schach, Schiffe versenken, Billard, Turbo Rush (alt)** | DB-Zeile + Polling/Realtime, Heartbeats | Polling-Rückfall vorhanden, Sichtbarkeits- bzw. `online`-Behandlung vorhanden (UNO, Billard, Turbo Rush) | keine Änderung |
| `social.js`, `hub-online.js`, Casino-`session-lock.js` | Presence | melden sich bei jedem `SUBSCRIBED` neu an | keine Änderung |

Gemeinsame Komponenten: Die Presence-Netze (Minigolf, Turbo Rush neu/Evolution, Poker, Minesweeper, Geo-Suche)
sind jeweils eigene Kopien desselben Musters, es gibt **kein** gemeinsames Netzmodul dafür. Behoben wurde je
Kopie. Gemeinsam neu ist `games/shared/mp-debug.js`. Eine Zusammenführung in ein gemeinsames Modul ist als
Empfehlung festgehalten (Abschnitt 10), sie hätte den Umfang dieser Änderung deutlich vergrößert.

## 6. Tests

Alle Zahlen stammen aus tatsächlich ausgeführten Läufen auf dem Endstand des Codes, sofern nicht anders vermerkt.
Gegenproben (alter Code bzw. ausgeschaltete Korrektur) zeigen jeweils, dass die Tests die Fehler wirklich erkennen.

### 6.1 `npm run test:minigolf-sync` (Node, deterministisch, ca. 10 s) – **57/57 bestanden**

Simuliert Host und Clients mit dem echten `match.js` und `sync.js` über ein künstliches Netz mit **20–25 %
Paketverlust, 10–15 % Duplikaten und 30–260 ms Latenzstreuung** (→ vertauschte Reihenfolge):

- 2, 4, 6 und 8 Spieler, je 3 Bahnen: Match endet, alle Clients haben denselben Endstand wie der Host, jede Bahn
  ist mit genau den gespielten Schlägen gewertet.
- 6 Spieler: Neuladen mitten in der Bahn, Neuladen nach dem Einlochen, 12 s Verbindungsabbruch, dauerhafter
  Ausfall des Hosts mit Übernahme. Danach ist kein Fortschritt verloren, und der alte Host-Zustand gilt als veraltet.
- Einzelfälle: verspätete, doppelte und fremde Schnappschüsse; Ausschluss nach 45 s und Wiederaufnahme;
  nachträgliche Korrektur; Einlochen kurz vor Zeitablauf; Host-Übernahme während der Bahnerzeugung;
  Wiederholen bis zur Bestätigung; Speicher nach Neuladen.
- Kamera-Durchblick: Dach/Brücke und Windmühlenwand werden durchsichtig; Bande auf Ballhöhe, Bahn hinter dem Ball
  (abschüssig), Objekte neben oder hinter der Blicklinie bleiben sichtbar; weiches Einblenden; Ball unter einer
  höheren Bahn.
- **Schlag-Nachbildung:** 48 Schläge auf 8 Bahnen (alle Schwierigkeiten, Ketten mit Vorgeschichte, Aus und
  Zurücksetzen). Der frisch hingelegte, nachgebildete Ball läuft **bit-genau** dieselbe Bahn wie der Ball des
  Schützen (48/48 exakt, größte Abweichung 0,000000).

**Gegenproben:** Ohne Wiederholung (`tick()` deaktiviert) 15 Fehler, Matches bleiben hängen. Ohne Sequenzprüfung
beim Host scheitert „veralteter Schnappschuss überschreibt weder Position noch Bestätigung“.

### 6.2 `npm run test:minigolf-mp` (Browser, echte Spielinstanzen, Realtime-Ersatz)

Chromium-Instanzen spielen das echte Spiel mit dem eingebauten Löser (echte Physik und Schläge). Gemischte Geräte
(Emulation): Ben **Smartphone** (Touch, 844×390), Emil **Tablet** (Touch, 1024×768), die übrigen Desktop.
supabase-js wird durch `scripts/lib/mock-realtime.mjs` ersetzt. Eingespeist werden **15 % Paketverlust, 10 %
Duplikate und 40–260 ms Latenzstreuung** auf alle Broadcasts. Außerdem:
- Dana wird 8 s getrennt,
- Emil hat einen **stillen** Abbruch von 6 s (Socket weg, kein Kanal-Ereignis),
- Ben lädt mitten in der Bahn neu, mit **erzwungenem Wettlauf** (Presence verzögert, Host-Zustand kommt zuerst),
- Cem lädt nach dem Einlochen neu,
- der Host geht in Bahn 2 in den Hintergrund (`requestAnimationFrame` steht still).

Geprüft (14 Prüfungen):
- alle sehen alle Spieler, ohne doppelte Einträge;
- Neuladen mitten in der Bahn behält Schläge und Ballposition (Abweichung < 0,001) und zeigt den Spielbildschirm;
- Neuladen nach dem Einlochen bleibt „eingelocht“;
- beide Abbrüche führen nicht zum Ausschluss, und der Wächter verbindet neu;
- das Endergebnis erscheint, obwohl der Host im Hintergrund ist;
- alle sehen denselben verbindlichen Spielstand;
- **jede Host-Wertung entspricht den vom Spieler selbst gezählten Schlägen**;
- fremde Bälle werden nachgebildet;
- automatische Wiederverbindung, keine Seitenfehler.

| Lauf (Endstand) | Spieler | Relay-Nachrichten | verloren | nachgebildete Schläge | Ergebnis |
|---|---|---|---|---|---|
| Mock | 6 | 1 662 | 258 (16 %) | 96, 0 abgewichen | **14/14** |
| Mock | 8 | 2 863 | 358 (13 %) | 162, 0 abgewichen | **14/14** |

**Verlauf der Fehlersuche (offen dokumentiert):**
- Frühe Läufe ergaben 10/12 bzw. 11/12. Zwei Ursachen lagen **im Test-Relay**: Presence wurde vertauscht zugestellt
  (Node-Timer, parallele `page.evaluate`). Behoben durch eine FIFO-Warteschlange je Empfänger; echtes Supabase stellt
  Presence geordnet zu.
- In 3 von 5 frühen Läufen hing ein Spieler minutenlang. Die Statusausgabe (`--status`) zeigte bei Ben nach dem
  Neuladen einen eingefrorenen Ball mit wachsendem Physik-Rückstand → **echter Fehler U11**.
  Gegenprobe mit altem Code und erzwungenem Wettlauf: Ben landet in der Lobby (`"screen":"lobby"`), nur **8/12**.
  Neuer Code: **12/12**.

### 6.3 `npm run test:minigolf-mp-real` – 6 und 8 Spieler gegen den **echten** Supabase-Server

Wie 6.2, aber über das echte Realtime-Backend aus `env.js`, ohne eingespeiste Störungen. Dana wird **echt**
getrennt: Browser offline und WebSocket geschlossen. Gemessen werden die Systemmeldungen des Servers.

| Stand des Codes | Spieler | „Too many messages per second“ | Kanal geschlossen / Wiederverbindungen | Ergebnis |
|---|---|---|---|---|
| **alte Ballrate** (10 Hz Positionsstrom, Kontrolllauf) | 6 | **54** Systemmeldungen | 112 Kanal-Fehler / 50 | 11/11 (Stand blieb dank neuer Zuverlässigkeit korrekt) |
| adaptiver Positionsstrom (Zwischenstand) | 8 | 116 bzw. 117 | 116–117 / 90–104 | 11/11 |
| adaptiver Positionsstrom (Zwischenstand) | 6 | 17 | 17 / 12 | 11/11 |
| Zwischenstand **ohne Wächter** | 8 | 0 | Dana kam nach der Trennung **nie** zurück → als „weg“ gewertet (8 statt 2) | **Fehler U13** |
| Schlag-Nachbildung (Zwischenstand) | 8 / 8 / 6 | 14 / 0 / 0 | – | 12/12 |
| **Endstand** (Nachbildung, Einsparungen, Staukontrolle, Wächter) | 8 / 8 / 8 / 6 | **0 / 0 / 0 / 0** | nur die absichtliche Trennung | **12/12** in allen vier Läufen |

Ergebnis: Die vermutete Hauptursache U3 ist gegen den echten Server **belegt**. Mit dem Endstand trat in vier
Läufen mit bis zu 8 Spielern keine einzige Limit-Meldung auf; nachgebildet wurden dabei 869 Schläge.

### 6.4 Andere Spiele (Browser, Realtime-Ersatz)

| Test | Ergebnis | Gegenprobe mit altem Code |
|---|---|---|
| `npm run test:presence-rejoin` – Poker, Minesweeper, Geo-Suche: Spieler nach Rejoin wieder anwesend; Memory: nach Rejoin des Hosts wieder genau ein Host, bei allen derselbe | **14/14** | 6/14: alle drei Presence-Spiele verlieren den Spieler; Memory hat danach 0/0/0 Hosts |
| `npm run test:turborush-reconnect` – Turbo Rush neu und Evolution: Rückkehr in die Lobby nach Kanalschließung, mit `online`-Ereignis, nach stillem Abbruch | **15/15** (jeweils 0,2 s) | alte Wartezeit: 7,1 s; ohne Wächter: Gast kommt nach stillem Abbruch nie zurück |

### 6.5 Weitere Prüfungen (Endstand)

| Prüfung | Ergebnis |
|---|---|
| `npm run test:minigolf` (Generator, Physik, Match-Regeln; Match-Teil auf das neue Protokoll umgestellt) | 444/444 |
| `node scripts/test-minigolf-aus.mjs` (Aus, Rückholsprung, Einklemmschutz) | 15/15 |
| `npm run test:minigolf-ui` **mit Online-Teil gegen den echten Server** (Solo Desktop + Handy, Lobby, gleiche Bahn, fremder Ball bewegt sich live per Nachbildung, Neuladen behält Schläge, gleiche Endwertung) | 31/31. Die Prüfung „fremder Ball live“ wurde auf das neue Verfahren umgestellt: Sie misst die sichtbare Bewegung statt die Füllung des Bildpuffers. |
| `npm run test:minigolf-extras` (u. a. Ball-Kollision online, echter Server) | alle bestanden. Die Kollisionsprüfung wurde robuster gemacht: Sie beachtet die schon vorher bestehende Regel „Kollision erst nach dem ersten Schlag“, und der künstliche Ball wird während der Prüfung festgehalten. |
| `test-turborush-evolution-multiplayer.mjs` (echter Server) | 18/18 einzeln. In der langen Testkette einmal Zeitüberschreitung unter Last; einzeln wiederholt bestanden. |
| `test-turborush-next-ui.mjs` (inkl. online) | 24/24 |
| Sichtprüfung Durchblick (Bilder in `test-artifacts/minigolf-cut/`) | **Windmühle:** Ball in der Durchfahrt; Vorderwand und Flügel werden weich ausgeblendet, Durchfahrt, Bahn dahinter und Fahne sichtbar. **Überführung (Spirale):** Stützpfosten und Deckkante auf der Blicklinie verschwinden, Bande und Boden auf Ballhöhe bleiben. **Tunnel:** Dach und Felsbrocken auf der Blicklinie ausgeblendet. Keine Shader-Fehler. |
| `npm run ci:check`, `check:public`, `seo:check` | OK |
| `npm run security:check` | **nicht ausführbar**: Das Skript ruft `git` auf; Git verweigert in dieser Umgebung die Arbeit („dubious ownership“), und die Freigabe (`safe.directory`) wurde vom Sicherheitssystem dieser Sitzung blockiert. Kein Befund zum Code. |

### 6.6 Nicht durchgeführt

- **Keine echten Geräte:** Smartphone und Tablet wurden in Chromium emuliert (Viewport, Touch). Safari/iOS und
  Firefox wurden nicht getestet, auch nicht, ob die Nachbildung dort bit-genau ist (Abweichungen fängt der
  Korrekturvergleich ab).
- **Keine echten Funklöcher:** Trennungen wurden durch Offline-Schalten und Schließen der WebSocket-Verbindung
  ausgelöst. Mobile Hintergrund-Zustände wurden durch angehaltenes `requestAnimationFrame` und simuliertes
  `document.hidden` nachgestellt.
- **Serverkonfiguration** (Limitwerte auf dem Raspberry Pi) nicht eingesehen; das Verhalten wurde nur von außen gemessen.
- Kein TypeScript, Build oder Lint im Projekt (Vanilla JS ohne Build; `lint:html` ist ein Platzhalter).
- **Nicht committet:** Git ist in dieser Umgebung gesperrt (siehe oben).

## 7. Diagnose-Protokoll

`games/shared/mp-debug.js` (`window.SpioniroMpDebug`), in Minigolf eingebunden, in Memory für Host-Wahlen genutzt.

- Ringpuffer der letzten 500 Ereignisse im Speicher. Die Konsolenausgabe gibt es nur mit `?mpdebug=1` oder
  `SpioniroMpDebug.enable()`.
- Auslesen: `SpioniroMpDebug.dump()`, `.counts()` und `.download()` (JSON-Datei zum Anhängen an ein Issue).
- Erfasst (Minigolf): Lobby-Code, zufällige Sitzungs-ID, Kanalstatus inkl. Fehlermeldung, Wiederverbindungen
  (Versuch, Wartezeit), Aufwachen (Tab/Netz), Host-Wechsel, Abgabe und Übernahme (Epoche, Version, Phase),
  gesendete Fortschritte (q, Bahn, Schläge, Status, bestätigter Stand, Grund: Änderung/Wiederholung/Reconnect),
  Bestätigungen, veraltete Zustände und Schnappschüsse, Korrekturen, Wiederaufnahmen, Offline-Markierungen und
  „Verbindung weg“, Abweichungen zwischen lokalem und Host-Stand, nachgezogene Ballpositionen, Kick (Grund),
  Systemmeldungen des Realtime-Servers (z. B. Nachrichtenlimit), Fehler bei `track()`.
  Dazu zählt `net.stats` gesendete Nachrichten (gesamt und je Typ in `ev`), wegen Budget verworfene und fehlgeschlagene
  Nachrichten, Wiederverbindungen und Limit-Meldungen des Servers (`limits`). Nachgebildete Schläge (`ball-sim`) und
  abgebrochene Nachbildungen (`ball-sim-end` mit Grund) stehen ebenfalls im Protokoll.
- **Datenschutz:** Gespeichert werden nur Zahlen, Wahrheitswerte und kurze technische Kennungen. Längere Texte
  werden verworfen, Namen, Konto-Daten und Spielzustände werden nicht protokolliert. Die Daten verlassen das Gerät
  nur über `download()` durch den Nutzer.
- Kosten: ein kleines Objekt je Ereignis. Ereignisse entstehen bei Zustandswechseln, nicht je Bild.

## 8. Geänderte und neue Dateien

| Datei | Änderung |
|---|---|
| `games/minigolf/js/sync.js` | **neu** – Fortschritt mit Sequenznummer, Wiederholung, Bestätigung, sessionStorage |
| `games/minigolf/js/match.js` | Schnappschuss-Übernahme (idempotent), Host-Epoche, `adopt()`, gebündeltes Veröffentlichen (250 ms, ab 6 Spielern 400 ms, bei Engpass 700 ms), 45 s Frist + Wiederaufnahme, nachträgliche Korrekturen, Zeit-Toleranz |
| `games/minigolf/js/net.js` | Wiederaufbau 1,5–15 s + `online`/Tab mit Zufallsverzögerung, Wächter gegen tote Verbindungen (U13), `hello`/Resync, Host-Wahl nach Epoche, Sendebudget, Staukontrolle bei „Too many messages“, Schlag-Ereignis `bs`, Uhrabgleich alle 30 s, Status „reconnecting“, Herzschlag 15 s, Diagnose inkl. Zählung je Nachrichtentyp, Rückkehrer-Wartezeit, Testzugang `realtimeClient()` |
| `games/minigolf/js/main.js` | Anbindung Fortschritt, Wiederherstellung nach Neuladen, Wettlauf beim Wiederbeitritt (U11), Host-Übernahme, **Schlag-Nachbildung fremder Bälle**, seltene Korrekturbilder, sortiertes Puffern, Hermite-Interpolation, Abgleich fremder Bälle mit dem Host-Stand, Host-Takt im Hintergrund, Verbindungshinweis, kein Schlag nach Zeitablauf |
| `games/minigolf/js/render/cutaway.js`, `render/world.js` | universeller, weicher Kamera-Durchblick |
| `games/minigolf/js/physics/ball.js` | Absicherung gegen dauerhaft eingeklemmte Bälle (U12) |
| `games/minigolf/js/core/const.js` | `NET_PROTO` 2 |
| `games/minigolf/index.html`, `style.css` | Verbindungshinweis, `mp-debug.js`, Cache-Version |
| `games/shared/mp-debug.js` | **neu** – Diagnose-Protokoll |
| `games/memory/game.js`, `index.html` | Host-Neuwahl nach Reconnect |
| `games/poker/net.js`, `games/minesweeper/net.js`, `games/geo/search/search.js` (+ `index.html`-Versionen) | Presence bei jedem Rejoin |
| `games/turborush-evolution/js/net.js`, `games/turborush-next/js/net.js` | schnellerer Wiederaufbau, `online`/Tab, Wächter gegen tote Verbindungen |
| `scripts/lib/mock-realtime.mjs` | **neu** – Realtime-Ersatz für Browsertests (Verlust, Duplikate, Latenz, Abbruch, stiller Abbruch, Rejoin, geschlossene Kanäle) |
| `scripts/test-minigolf-sync.mjs`, `scripts/test-minigolf-mp.mjs`, `scripts/test-presence-rejoin.mjs`, `scripts/test-turborush-reconnect.mjs` | **neu** – Regressionstests (`test-minigolf-mp` mit `--real` gegen das echte Supabase, `--status` für Zustandsberichte) |
| `scripts/test-minigolf.mjs` | Match-Regeln auf das neue Fortschrittsprotokoll umgestellt (gleiche Regeln, neue Nachrichtenform) |
| `scripts/test-minigolf-extras.mjs` | Kollisionsprüfung beachtet die bestehende Regel „erst nach dem ersten Schlag“ |
| `netlify.toml` | dieser Bericht wird öffentlich gesperrt (404), wie die anderen internen Berichte |
| `package.json` | `test:minigolf-sync`, `test:minigolf-mp`, `test:minigolf-mp-real`, `test:presence-rejoin`, `test:turborush-reconnect` |
| `sw.js`, `changelog.js` | v347, neue Dateien im Precache, Versionseintrag |
| `docs/MINIGOLF.md`, `PROJEKT_DOKUMENTATION.md` | Architektur aktualisiert, Verweis auf diesen Bericht |
| `test-artifacts/minigolf-cut/` | Bilder der Sichtprüfung (Windmühle, Überführung, Tunnel; je mit und ohne Durchblick) |

**Datenbank:** keine Änderungen, keine Migrationen (Minigolf und die geänderten Presence-Spiele nutzen keine Tabellen).

## 9. Verbleibende Risiken und Einschränkungen

- **Server-Limit:** Der Server begrenzt Nachrichten je Projekt („Too many messages per second“), nicht je Lobby.
  Laufen mehrere große Lobbys gleichzeitig (auch anderer Spiele), kann das Limit wieder erreicht werden. Dann greift
  die Staukontrolle: Verbindlicher Fortschritt geht nicht verloren, nur die Darstellung wird kurz ungenauer. Den
  eingestellten Grenzwert des selbst gehosteten Servers (`max_events_per_second`) konnte ich nicht einsehen.
  Empfehlung: prüfen und bei Bedarf anheben.
- **Nachbildung über verschiedene Browser-Engines:** In derselben Engine bit-genau (geprüft). Zwischen Chrome,
  Safari und Firefox können Gleitkomma-Funktionen minimal abweichen; Abweichungen > 0,5 erkennt der Vergleich mit den
  Korrekturbildern, und der Host-Stand zieht die Ruheposition nach. Geprüft wurde nur Chromium.
- **Vertrauen in Clients:** Wie vorher meldet jeder Client seine Schläge und Position selbst. Ein manipulierter
  Client kann schummeln (keine Server-Physik). Der Host prüft Plausibilität (Bereich, Reihenfolge), nicht die
  Physik.
- **Neuladen während der Ball rollt:** Der Ball liegt danach an der letzten Ruheposition, der Schlag zählt.
- **Andere Tabs/Geräte:** Der Fortschritt liegt im `sessionStorage` des Tabs. Wer in einem neuen Tab oder auf einem
  anderen Gerät beitritt, gilt als neuer Spieler (Zuschauer bis zur Revanche), wie bisher.
- **Mobil im Hintergrund:** Hält das Betriebssystem die Seite an, bricht die Verbindung irgendwann ab. Der Host
  wechselt dann nach 10 s, und der Spieler wird nach 45 s für die laufende Bahn gewertet. Beim Zurückkehren werden
  Verbindung und Stand wiederhergestellt.
- **Nachträgliche Korrektur bei Zeitablauf** gilt nur für die zuletzt gespielte Bahn. Bei „Verbindung weg“ gilt sie
  für alle Bahnen.
- Siehe 6.6 für nicht durchgeführte Tests.

## 10. Empfehlungen für die Wartung

1. Vor Releases `npm run test:minigolf-sync` (schnell) laufen lassen; bei Netzänderungen zusätzlich
   `npm run test:minigolf-mp`, `test:presence-rejoin`, `test:turborush-reconnect` und gegen das echte Backend
   `npm run test:minigolf-mp-real` (Server auf Port 3000 starten). Dort auf „Too many messages“ in der Ausgabe achten.
2. Neue verbindliche Spielereignisse **nicht** als einzelne Broadcasts senden, sondern als Feld im
   Fortschritts-Schnappschuss (`sync.js`) aufnehmen. Der Host übernimmt sie in `applyProg`.
3. **Nachrichtenbudget beachten:** Ein Broadcast zählt beim Server je Empfänger. Nichts dauerhaft streamen, was sich
   aus vorhandenen Daten berechnen lässt (vgl. Schlag-Nachbildung). Die Zählung je Nachrichtentyp steht in
   `__mg.net.stats.ev`.
4. Bei Problemberichten: Spieler die Seite mit `?mpdebug=1` öffnen lassen und `SpioniroMpDebug.download()` anhängen.
5. Presence-Kanäle müssen `track()` bei **jedem** `SUBSCRIBED` aufrufen (supabase-js meldet nach einem Rejoin nicht neu
   an) und brauchen einen Wächter gegen tote Verbindungen.
6. Die Presence-Netze (Minigolf, Turbo Rush neu/Evolution, Poker, Minesweeper, Geo-Suche) in ein gemeinsames Modul
   `games/shared/` überführen. Wiederverbindung, Wächter, Host-Wahl mit Epoche, Staukontrolle und Sendebudget gäbe es
   dann nur einmal.
