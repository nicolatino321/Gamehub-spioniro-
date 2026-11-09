# Block Boom: sporadisch keine Spieleingabe, Oberfläche reagiert weiter

Status: **reproduzierter Fehlerpfad behoben und mit Regressionstests geprüft.**
Der spontane Auslöser auf den Geräten des Nutzers wurde nicht direkt aufgezeichnet.

Nutzerbericht vom 9. November 2026: Spiel friert gelegentlich ein, Menüs funktionieren
weiter. Nach Neuladen oder erneutem Öffnen lässt sich die Partie fortsetzen.
Präzisierung: auf iPad, Handy und PC, während ein Block in der Hand ist.

## Befunde

- Öffentliche `input.js`, `game.js` und `index.html` auf spioniro.de stimmen mit
  den lokalen Dateien überein. Die Wiederherstellungslogik aus Commit `6bc012f`
  ist bereits ausgeliefert. Keine Evidenz für einen alten Serverstand.
- Spieleingaben hängen in `input.js` von `drag`, `snapping` und `o.isLocked()` ab.
  `snapping` wird nach dem Einrasten/Zurückspringen per Timer freigegeben.
  `unstick()` kann alte Sperren lösen, wird jedoch nur beim erneuten Pointer-Down
  auf der Blockablage aufgerufen. Der Pointer-Down auf dem Spielfeld und die
  Tastatur prüfen die Sperre, ohne diese Wiederherstellung aufzurufen.
  Das ist eine mögliche Erklärung für eine blockierte Eingabe bei weiterhin
  reagierenden Menüs; ein tatsächlich verlorener Timer bzw. Pointer-Abschluss
  wurde bisher nicht beobachtet und ist keine bestätigte Ursache.
- `isLocked()` berücksichtigt außerdem Spielende, Konflikt und offene Dialoge.
  Diese Alternativen müssen beim tatsächlichen Auftreten mit erfasst werden.
- Isolierter Chromium-Touch-Test mit 36 Ziehvorgängen einschließlich Abbruch und
  Fokusverlust: 27 gültige Züge, keine JavaScript-Ausnahmen, abschließend
  `drag=null`, `snapping=false`, `locked=false`. Kein Freeze reproduziert.
- `scripts/diagnose-blockboom-freeze.mjs` instrumentiert ausschließlich die
  Antworten eines isolierten Testbrowsers. Die Block-Boom-Spieldateien wurden
  für diese Untersuchung nicht geändert.
- `scripts/diagnose-blockboom-hold.mjs`: Ein Block wurde in PC-, Handy- und
  iPad-Profilen jeweils 2,7 Sekunden gehalten, anschließend bewegt und abgelegt.
  Alle drei Fälle funktionieren. Haltezeit allein ist damit nicht als Ursache belegt.
- Konkrete Lücke in `input.js:56`: Der Fehler von `setPointerCapture` wird
  vollständig verschluckt. Trotzdem startet `drag`; Move-/Up-/Cancel-Listener
  werden nur am ursprünglichen Ablageelement installiert (Zeilen 80–83).
  Es gibt keinen Fallback zum Erfassen des Loslassens außerhalb dieses Elements.
- Kontrollierter Test `node scripts/diagnose-blockboom-hold.mjs capture-failure`:
  Ausschließlich im Testbrowser wurde `setPointerCapture` absichtlich zum
  Fehlschlagen gebracht. Danach mit echten Mausereignissen Block angefasst,
  aus der Ablage bewegt und losgelassen. Ergebnis: `moves=0`, `drag` weiterhin
  gesetzt, `busy=true`, Block-Geist sichtbar, `locked=false`, keine gemeldete
  JavaScript-Ausnahme. Das Menü lässt sich trotzdem öffnen. Damit ist das
  beschriebene Fehlerbild bei diesem konkreten Fehlerpfad reproduziert.
- Der Ausfall der Pointer-Erfassung ist in diesem Test injiziert, nicht spontan
  aufgetreten. Es ist noch nicht belegt, ob er auch den Nutzerfall auslöst.
  Eine Korrektur muss den Pointer-Lebenszyklus robust abschließen und darf
  nicht allein vom erfolgreichen Capture bzw. erneuten Klick auf die Ablage abhängen.

## Noch benötigt

Beim tatsächlichen Einfrieren Pointer-Capture-Ergebnis, Pointerzustand,
Sperrgrund, offene Dialoge und JavaScript-Fehler erfassen.
Keine Fehlerursache als gesichert darstellen, bevor sie reproduziert oder
mit einem Zustand beim tatsächlichen Auftreten belegt ist.

## Behebung nach Freigabe

- Dokumentweite Pointer-Listener in der Capture-Phase erfassen Bewegung,
  Loslassen und Abbruch auch bei fehlgeschlagenem Pointer Capture.
- Cleanup beendet Pointer-Listener, Frame, Timer, Vorschau, Geist und
  versteckten Originalblock gemeinsam. Abschluss-Timer gelten nur für ihren
  eigenen Ziehvorgang und können keine spätere Partie beeinflussen.
- Unabhängiger Abschluss-Wächter, Erkennung verlorener Maustastenfreigabe,
  Abbruch bei Fokusverlust/Seitenwechsel und kontrollierte Fehlerbehandlung.
  Kein zeitgesteuerter Abbruch eines absichtlich gehaltenen Blocks.
- Öffnen eines Spielmenüs oder Laden/Starten einer Partie räumt den alten
  Ziehvorgang einschließlich ausstehender Ablage auf.
- `npm run test:blockboom-input`: Capture-Ausfall, verlorenes Loslassen,
  Release ohne letzten Move-Frame, Fokusverlust, ausgefallener Abschluss-Timer,
  neue Partie vor Abschluss, Darstellungsfehler, stopPropagation am Spielfeld,
  langes Halten und echte Touch-Züge/Abbrüche/Antippen in Handy-/iPad-Profilen.
- Der frühere Diagnosebefehl `node scripts/diagnose-blockboom-hold.mjs capture-failure`
  erwartet jetzt einen erfolgreich abgelegten Block und vollständig freie Eingabe.
- `input.js?v=3`, `game.js?v=6`, Service-Worker-Version `v196`.
