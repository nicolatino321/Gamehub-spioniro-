---
name: oiam-fragen
description: Erstelle, prüfe, überarbeite oder schalte Fragen für das Spiel „One in a Million“ (games/one-in-a-million) ab – nach dem festen Regelwerk in docs/OIAM_FRAGEN_SYSTEM.md (Long-Tail-Prinzip, K.-o.-Kriterien K1–K8, verständliche/erklärte Begriffe im Fragetext, Seltenheit nur aus Bekanntheitsdaten wie Wikipedia-Aufrufen, Google Books Ngram und Google Trends – nie aus Spielerantworten, Sammelbegriffe) und mit Steckbrief im Protokoll docs/OIAM_FRAGEN_PROTOKOLL.md. Nutzen, wenn neue OIAM-Fragen gebraucht werden, Fragen aus dem Spiel als schlecht gemeldet werden, eine Antwort fälschlich abgelehnt/gewertet wurde oder der Fragenkatalog durchgesehen werden soll.
---

# One-in-a-Million-Fragen

## Zuerst lesen (jedes Mal)

1. `docs/OIAM_FRAGEN_SYSTEM.md` – **die einzige Regelquelle**. Dieser Skill wiederholt die Regeln bewusst nicht; gilt
   dort etwas anderes als hier, hat das System recht.
2. Die neuesten Einträge in `docs/OIAM_FRAGEN_PROTOKOLL.md` – damit keine Frage doppelt entsteht und frühere
   Entscheidungen (Grenzfälle, abgeschaltete Fragen) beachtet werden.
3. Abschnitt 8 „Offene Entscheidungen“ im System: Ist eine Entscheidung noch offen, die die Aufgabe betrifft, nach dem
   **Vorschlag** handeln und das in der Antwort an den Nutzer sagen.

Das aktuelle Paketformat steht in `scripts/oiam/fragen/index.mjs`. Quellenabgleiche für bestehende Fragen stehen
in `scripts/oiam/fragen/antwortlisten.mjs` und in der [Antwortabdeckung](../../../docs/OIAM_ANTWORTABDECKUNG.md).

## Aufträge

**Neue Fragen erstellen** – Ablauf aus System Abschnitt 6, Schritt für Schritt. Pro Idee zuerst die Long-Tail-Skizze
(3 Kopf, 3 Mittelfeld, 5 Nische). Gelingt sie nicht ohne Nachschlagen-Krampf, Idee verwerfen und im Ergebnis kurz
nennen („verworfen: …, weil K2“). Lieber 5 starke als 25 mittelmäßige Fragen.

**Gemeldete Frage / Antwort prüfen** (z. B. Screenshot „Nichts gefunden“) – erst klären, welcher Fall vorliegt:
- Antwort ist falsch → richtig abgelehnt; dem Nutzer kurz erklären, warum.
- Antwort ist richtig, steht aber nicht in der Liste → Liste unvollständig (K5): Antwort mit Schreibweisen ergänzen
  oder, wenn die Liste grundsätzlich lückenhaft ist, Frage abschalten.
- Antwort passt zu mehreren Einträgen → Sammelbegriff (Regel 5a).
- Schreibweise fehlt → Alias ergänzen.
- Fragetext enthält einen Begriff, den nicht jeder kennt → nach Regel 3a erklären oder umformulieren (K8).
- Frage selbst verletzt K1–K8 → Abschaltung vorschlagen.
Dazu im Katalog nachsehen (`supabase/seed/oiam/catalog.json`, Feld `questions[].answers`, `prior` = Vorab-Stufe 0–5),
statt zu raten. Screenshots können vom älteren Stand auf dem Pi stammen – Fragetext mit dem Repo vergleichen.

**Seltenheit bestimmen** – nur nach System Abschnitt 4: Werte je Antwort aus der Hauptquelle des Fragetyps holen
(Netz, mit Pausen und Cache unter `.cache/oiam/`), nie aus Spielerantworten und nie aus weltweiten Sitelinks. Google
Trends nur als Stichprobe. Erfundene oder geschätzte Zahlen sind verboten; fehlt ein Wert, das so im Steckbrief sagen.

**Antwortabdeckung und Katalog durchsehen** – sämtliche beauftragten Fragen gruppenweise nach Abschnitt 6a des Systems
prüfen. Bei einem Ausbau zuerst die bestehenden Fragen abgleichen, dann neue Fragen erstellen. Je Frage Quelle, Umfang,
Ergebnis und offene Lücken festhalten. Zahlen für Antworten und Schreibweisen getrennt erfassen. Bei umfangreichen
Quellen den passenden Bestand vollständig abgleichen. Für gültige Antworten ohne Messwert gilt System Abschnitt 4.

## Dokumentieren (Pflicht)

- Jede Frage, die neu entsteht, sich ändert oder abgeschaltet wird, bekommt einen Steckbrief nach System Abschnitt 7
  oben in `docs/OIAM_FRAGEN_PROTOKOLL.md` (Abschnitt mit Datum).
- Grenzfälle und Sammelbegriffe immer mit Entscheidung und Grund – das ist der Teil, den der Nutzer prüfen will.
- Wird eine Regel im Einsatz unklar oder passt ein Fall in keine Regel: nicht still eine eigene Regel erfinden, sondern
  einen Eintrag in System Abschnitt 8 „Offene Entscheidungen“ mit Vorschlag anlegen und den Nutzer darauf hinweisen.

## Umsetzen

- Fragen stehen in `scripts/oiam/fragen/paket-NN.mjs` (Format im Kopf von `index.mjs`; neue Pakete werden automatisch
  geladen). Schlüssel `f-…` nie umbenennen; abschalten mit `off: 'Grund (Datum)'`, nie löschen (IDs und Statistik bleiben).
  Daily-Fragen: `pool: 'daily'`, neuer Fragetext (Prüfung gegen `alt-fragen.json`).
- Danach `npm run db:oiam-messen` (Netz, Cache in `.cache/oiam/messung/`), bei gezieltem Ausbau mit `-- --frage=f-…`
  je überarbeiteter Frage, dann `npm run db:oiam`. Der Build bricht ab bei
  Kollisionen, zu wenigen Antworten, Fachwörtern ohne Erklärung, Dubletten oder einem Jackpot, der laut Daten nicht selten
  ist. Zum Prüfen der Reihenfolge `node scripts/build-oiam-catalog.mjs --report`; falsch gemessene Antworten (Name zeigt
  auf etwas anderes) mit `@Titel`, `@-` oder `#-` korrigieren, nicht von Hand umsortieren.
- Danach `npm run test:oiam-data`, `npm run test:oiam-sql-full`. Steckbriefe entstehen automatisch in
  `docs/OIAM_FRAGEN_KATALOG.md`; Besonderheiten kommen zusätzlich ins Protokoll.
- **Nicht** selbst auf dem Pi einspielen und nichts veröffentlichen – das macht der Nutzer bzw. erst nach Freigabe.

## Antwort an den Nutzer

Kurz: was erstellt/geändert/abgeschaltet wurde (Anzahl + Schlüssel), welche Ideen verworfen wurden und warum, welche
offenen Entscheidungen berührt sind, Ergebnis der Prüfbefehle. Details stehen im Protokoll – dorthin verlinken statt
alles zu wiederholen.
