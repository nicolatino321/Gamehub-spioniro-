# One in a Million – technische Dokumentation

Stand: 28.11.2026 · Spiel: `games/one-in-a-million/` · Backend: `supabase/schema/86_one_in_a_million.sql`
(Migrationen `supabase/migrations/20261127120000_one_in_a_million.sql`, `…/20261128150000_oiam_aufdecken.sql`, `…/20261128180000_oiam_aufdecken_am_ende.sql`) · Fragen-Seed:
`supabase/seed/oiam_questions.sql` · kuratierte Fragen: `scripts/oiam/kuratiert/` (Abschnitt 3.4)

Die beiden Ausbauten vom 01.12.2026 sind je Frage in der [Antwortabdeckung](docs/OIAM_ANTWORTABDECKUNG.md)
dokumentiert. Umfangreiche Quelllisten ergänzen den aktiven Katalog über `scripts/oiam/fragen/antwortlisten.mjs`.
Die Eingabegrenze von 120 Zeichen gilt im Browser und mit der Migration
`20261201120000_oiam_lange_antworten.sql` auch auf dem Server. Die Migration vor der Website
veröffentlichen, damit lange Antworten auf jedem Serverweg vollständig ankommen.

> **Neuer Fragenkatalog (29.11.2026):** Alle bisherigen Fragen sind abgeschaltet (inaktiv, Statistik bleibt). Es gelten
> nur noch die Fragen aus `scripts/oiam/fragen/` (466 Fragen, davon 129 im Daily-Pool; Daily und Endlos haben seit 29.11.2026 je 5 Fragen), gebaut nach
> [docs/OIAM_FRAGEN_SYSTEM.md](docs/OIAM_FRAGEN_SYSTEM.md); Steckbriefe: [docs/OIAM_FRAGEN_KATALOG.md](docs/OIAM_FRAGEN_KATALOG.md).
> Seltenheit kommt **nur aus Bekanntheitsdaten** (`npm run db:oiam-messen`: Wikipedia-Aufrufe, Google Books Ngram →
> `supabase/seed/oiam/messung.json`), nicht mehr aus Spielerantworten. Ablauf: Paket schreiben → `npm run db:oiam-messen`
> → `npm run db:oiam` (bricht bei Regelverstößen ab) → Seed einspielen. Die Abschnitte 3.1–3.4 und 4 beschreiben den
> früheren Aufbau und gelten nur noch für die abgeschalteten Fragen; die Spielmechanik (Abgleich, Räume, RPCs) gilt weiter.
>
> **Daily-Pool:** `oiam_questions.pool = 'daily'` – nur in der Daily, jede Frage genau einmal, vorher nirgends gespielt
> (`private.oiam_compose(…, p_pool)`), danach auch in Endlos und Räumen. Ist der Pool erschöpft, füllt die Daily mit
> freien Fragen auf. **Tagesrangliste:** Nach der Daily und beim erneuten Antippen von „Daily“ erscheint `#scrDaily`
> (Medaillen, Profilbild, „Du“, Tiefenbalken in Stufenfarben, Antworten aller Spieler; eigene Zeile aufgeklappt);
> „Meine Antworten“ führt zur bisherigen Ergebnisansicht. `oiam_daily_board` liefert Antworten (`reveal`) erst, wenn die
> eigene Daily beendet ist (Konto oder Gast mit `p_run`/`p_secret`). **Ladezeit:** Bei erledigter Daily startet kein neuer
> Lauf und keine Auftauch-Animation; die Rangliste wird schon beim Menü vorgeladen. Die tägliche Neuberechnung der
> Seltenheit beim ersten Daily-Abruf (vorher 0,8 s auf dem Pi) entfällt.

Ziel des Spiels: auf offene Wissensfragen (z. B. „Nenne eine Hunderasse.“) eine **richtige, aber möglichst seltene**
Antwort eingeben. Je seltener die Antwort, desto tiefer sinkt das eingegebene Wort ins Erdinnere. Die Tiefe ist der
Punktestand. Eine ungültige Eingabe beendet die Frage **nicht**: Bis zum Ablauf der Antwortzeit (Standard 25 s, vorher 3 s
Fragevorschau) sind weitere Versuche möglich. Bei ähnlicher Schreibweise/Tippfehler erscheint ein Vorschlag, der erst nach
Bestätigung gewertet wird. Ohne gültige Antwort bis Fristende: 0 m; erreichte Tiefe geht nie verloren. Daily und Endlos: je 5 Fragen (seit 29.11.2026, vorher 7).

---

## 1. Spielprinzip und Referenz

Als Referenz für das Spielprinzip diente krillion.io (gesichtet am 27.11.2026: Startseite und FAQ). Übernommen wurde nur
die Mechanik: tägliche Fragen für alle gleich, freie Texteingabe ohne Auswahlmöglichkeiten, seltene Antworten zählen mehr,
Antwortmengen aus zusammengeführten Datenquellen, Bekanntheit als Ausgangspunkt der Seltenheit, großzügige
Schreibweisen-Erkennung über Aliasse. Eigenständig sind: die Welt (Abtauchen durch Erdschichten statt Ozean), sämtliche
Grafiken (prozedural gezeichnet), Fragen, Seltenheitsmodell und die komplette technische Umsetzung. Es gibt bewusst
**keinen Hintergrundsound** (keine Audiodatei, kein `audio.js`). Es werden keine Namen, Texte, Bilder oder Daten der
Referenz verwendet.

| Stufe | Meter | Farbe |
|---|---:|---|
| Naheliegend | 100 | Grau |
| Zu clever | 150 | Orange |
| Solide | 300 | Türkis |
| Selten | 600 | Blau |
| Tiefgang | 850 | Violett |
| One in a Million | 1.000 | Gold |
| Nichts gefunden (keine gültige Antwort bis Fristende) | 0 | – |

Maximal 5.000 m bei 5 Fragen (bis 28.11.2026: 7.000 m bei 7 Fragen).

**Zentral konfigurierbar:** Die verbindlichen Meter stehen in `private.oiam_config` (Schlüssel `meters`) und gelten sofort
für alle neuen Bewertungen. `games/one-in-a-million/logic.js` (`TIERS`) enthält dieselben Werte für Legende und Anzeige;
`npm run test:oiam-logic` prüft, dass beide übereinstimmen.

## 2. Architektur

```
Browser (kein Build)                                     Supabase (Postgres + RPC + Realtime)
games/one-in-a-million/                                  supabase/schema/86_one_in_a_million.sql
  index.html   Seite, HUD, Bildschirme                    public.oiam_categories / oiam_questions   (lesbar, ohne Fragetext)
  logic.js     Normalisierung, Abgleich, Modell, Zonen    private.oiam_answers / oiam_aliases       (geheim)
  world.js     Canvas + DOM-Weltebene, Kamera, Skala      private.oiam_config / oiam_tiers           (Meter, Epochen)
                                                          private.oiam_picks / counts / qtotals      (Statistik)
  net.js       RPCs, Sitzungen, Raum-Beobachtung  ──RPC──▶ private.oiam_daily / oiam_runs / players  (Solo)
  game.js      Ablauf, Bildschirme, Räume         ◀──Realtime-Weckruf── public.oiam_rooms (+ oiam_members, room_plan, room_answers)
games/shared/mp-lobby.js  gemeinsame Lobby-Oberfläche     private.oiam_unknown                       (Prüfliste)
```

Grundsätze:

- **Der Server bewertet.** Normalisierung, Alias-Abgleich, Tippfehler-Toleranz, Stufe und Meter rechnet ausschließlich
  Postgres (`private.oiam_eval`). Antworten und Aliasse sind für Clients nicht lesbar – auch nicht vorab für die Daily.
- **Animationen sind Darstellung.** Der Client animiert nur bereits verbindliche Ergebnisse (Start- und Zieltiefe).
  Nichts, was im Browser passiert, ändert Punkte; Neuladen während einer Animation verliert nichts.
- **No-Build:** reine Skripte mit `window.*`-Modulen wie im Rest der Plattform; `logic.js` ist UMD und wird auch von den
  Node-Tests und dem Build-Skript benutzt.

## 3. Datenquellen und Datenmodell

### 3.1 Geprüfte Quellen (27.11.2026)

| Quelle | Verfügbarkeit / Bedingungen | Verwendung |
|---|---|---|
| **Wikidata SPARQL** (query.wikidata.org) | frei, CC0. GET-Abfragen schnell; POST lief im Test regelmäßig in 504. Unterabfragen (`{ SELECT DISTINCT … }`) und `P131+`/`P279*` über große Mengen laufen in Timeouts. | Antwortmengen (Länder, Städte, Tiere, Filme, Musik, Spiele, Autos …), Sitelinks |
| **Wikidata API** `wbgetentities` | frei; stark gedrosselt bei parallelen Anfragen („too many requests“) | Labels (de/mul/en), Aliasse, Titel des de-Wikipedia-Artikels |
| **Wikimedia Pageviews** | REST-Einzelabfragen (`/metrics/pageviews/per-article`) werden sofort mit 429 gedrosselt (Retry-After 23 s) → für zehntausende Titel unbrauchbar | **stattdessen** MediaWiki-API `prop=pageviews` (PageViewInfo, 60 Tage, 50 Titel je Anfrage) |
| **PokéAPI REST** | frei, Fair Use, keine Anmeldung; Ergebnisse werden lokal gecacht. Das GraphQL-Angebot ist nicht mehr öffentlich (401). | Pokémon je Generation/Typ, deutsche und englische Namen, legendär/mysteriös |
| **REST Countries** | v3.1 abgeschaltet, neue Version nur mit API-Schlüssel | **nicht verwendet** (Länderdaten kommen aus Wikidata) |
| Redaktionelle Listen | eigene Zusammenstellung in `scripts/oiam/questions.mjs` | offene Alltagsbegriffe (Obst, Berufe, Farben, Werkzeuge …), wo Wikidata-Klassen zu unscharf sind |

Externe APIs werden **nie während des Spiels** abgefragt, nur beim Import.

### 3.2 Zwei Stufen: Import und Katalog

| Stufe | Befehl | Skript | Ergebnis |
|---|---|---|---|
| Import (Netz) | `npm run db:oiam-import` | `scripts/build-oiam-data.mjs` | `supabase/seed/oiam/dataset.json` (Antwortmengen + Bekanntheit) |
| Lexikon (Netz, einmalig) | `npm run db:oiam-lex` | `scripts/oiam/fetch-lex.mjs` | `.cache/oiam/lex/nouns.csv`, `de_full.txt` (für Wortfragen) |
| Katalog | `npm run db:oiam` | `scripts/build-oiam-catalog.mjs` | `supabase/seed/oiam/catalog.json`, `ids.json`, `supabase/seed/oiam_questions.sql` |
| nur SQL neu | `npm run db:oiam-offline` | `build-oiam-catalog.mjs --offline` | SQL aus `catalog.json` |
| Prüfung (CI) | `npm run test:oiam-data` | `build-oiam-catalog.mjs --check` | SQL passt zum Katalog (auch in `ci:check`) |

Der **Katalog** (`scripts/oiam/catalog.mjs`) legt die gespielten Fragen fest: Themenbereich, Familie (fast gleiche
Antwortmengen → höchstens eine je Partie) und Fragetyp `name` (Eigennamen), `sache` (Gattungsbegriffe), `kombi`
(Kategorie + Bedingung, z. B. „Land, das mit S beginnt“) oder `wort` (Nomen mit sprachlicher Bedingung, Bekanntheit aus
Worthäufigkeit). Er bedient sich aus den Antwortmengen der Import-Stufe.

**Stand des Katalogs (28.11.2026, nach der Klarheits-Durchsicht):** 401 aktive Fragen (261 aus Wikidata/Wörterbuch,
140 kuratiert), 63.580 Antworten,
10 Themenbereiche (Wörter, Geografie, Natur & Tiere, Essen & Trinken, Alltag, Wissen, Film/Musik/Spiele, Sport,
Geschichte & Mythen, Technik & Marken), 4 Fragetypen.

Die Import-Stufe im Einzelnen – `scripts/build-oiam-data.mjs` liest `scripts/oiam/questions.mjs` (Fragen mit Quelle) und

1. prüft alle verwendeten Wikidata-IDs gegen ihr erwartetes Label (falsche ID → Frage wird übersprungen und gemeldet),
2. holt die Antwortmengen (Wikidata/PokéAPI/Liste), dann Labels, Aliasse und Artikeltitel,
3. löst Wikipedia-Titel auf (Weiterleitungen, Begriffsklärungen) und holt Sitelinks (Anzahl der Wikipedia-Sprachversionen);
   mit `--pageviews` zusätzlich die Aufrufzahlen der deutschen Wikipedia (siehe unten),
4. berechnet je Antwort einen **Bekanntheitsindex** `pop = log10(1 + Aufrufe/Monat) + ½·log10(1 + Sitelinks)`
   (ohne `--pageviews` entfällt der erste Summand – innerhalb jeder Frage gilt dasselbe Maß, die Rangfolge bleibt fair).
   Redaktionelle Listen werden nach ihrer Reihenfolge (nach geschätzter Geläufigkeit sortiert, 2/3) und dem Sitelink-Rang
   (1/3) gemischt; offensichtliche Fehleinschätzungen korrigiert `scripts/oiam/overrides.mjs` (wenige Länder/Hauptstädte),
5. führt Dubletten zusammen, vergibt Alias-Schlüssel (siehe 5.), berechnet die **Vorab-Stufe** (siehe 4.),
6. schreibt `supabase/seed/oiam/dataset.json` (Datensatz), `supabase/seed/oiam/ids.json` (**stabile IDs** – Fragen und
   Antworten behalten ihre Nummer über alle Builds, damit Statistiken gültig bleiben) und `supabase/seed/oiam_questions.sql`.

**Aufrufzahlen (Stand 27.11.2026):** Wikipedia drosselt nicht angemeldete Clients bei vielen Anfragen auf etwa eine
Anfrage pro 45 s (REST-Einzelabfragen sofort 429, Action-API „too many requests“). Für die ~29.600 Titel des Katalogs
wären das viele Stunden. Der eingespielte Datensatz nutzt deshalb **Sitelinks als Bekanntheitsmaß** (`dataset.json`:
`popularity: "sitelinks"`). Mit einem persönlichen Wikimedia-API-Token (`WIKIMEDIA_TOKEN=… npm run db:oiam -- --pageviews`)
werden die Aufrufzahlen der letzten 60 Tage ergänzt. Sitelinks messen weltweite, nicht deutschsprachige Bekanntheit –
die Vorab-Stufen sind ausdrücklich Schätzungen, die die Spielerstatistik mit der Zeit ersetzt.

Labels, Aliasse und Artikeltitel kommen gebündelt per SPARQL (`VALUES`, 200 Einträge je Abfrage), weil auch
`wbgetentities` gedrosselt wird. Zu aufwendige SPARQL-Abfragen (Zeitüberschreitung) werden nicht wiederholt, sondern
übersprungen und gemeldet.

Alle Netzantworten liegen in `.cache/oiam/` (nicht versioniert); Wiederholungen sind schnell. Das Skript arbeitet strikt
seriell mit Pausen und wartet bei Drosselung (`Retry-After`), statt abzubrechen. `--offline` erzeugt nur das SQL aus dem
Datensatz neu, `--check` (in `npm run ci:check`) prüft, ob das SQL aktuell ist, `--only k1,k2` holt einzelne Fragen neu.

Die frühere Fassung spielte die 285 Import-Fragen direkt; seit 28.11.2026 entscheidet allein der Katalog (die übrigen
Fragen werden beim Seed deaktiviert, ihre Statistik bleibt erhalten).

Fragen mit weniger als 10 gültigen Antworten werden nicht aufgenommen, große Mengen auf die 1.500 bekanntesten begrenzt.
Schwierigkeit: ≥ 100 Antworten leicht, 40–99 mittel, < 40 schwer (viele Antworten = leichter, tief zu bohren).
Daily-tauglich sind Fragen ab 25 Antworten.

### 3.3 Tabellen

| Tabelle | Inhalt |
|---|---|
| `public.oiam_categories` | 10 Themenbereiche (Schlüssel, Name, Reihenfolge) |
| `public.oiam_questions` | Frage (`id`, `key`, `cat`, `fam`, `kind`, `prompt`, `difficulty`, `daily_ok`, `answer_count`, `active`). Clients dürfen nur `id, cat, difficulty, active` lesen; den Text gibt es erst im Spiel. |
| `private.oiam_answers` | gültige Antwort: `name`, `ref` (Wikidata-ID / `poke:n` / `list:…` / `review:…` / `red:…` kuratiert), `pop`, `views`, `prior_tier`, `tier_override`, `active`, `source`, `prior_basis` (`bekanntheit` = aus Sitelinks/Worthäufigkeit, `redaktion` = redaktionelle Einschätzung) |
| `private.oiam_jackpots` | je Frage genau eine „One in a Million“-Antwort: `answer_id` (Fremdschlüssel auf Antwort **derselben** Frage), `reason` (kurze Begründung), `basis` – für **alle** Fragen (kuratierte: aus dem Paket, übrige: `scripts/oiam/jackpots.mjs`); erst am Ende der Partie abrufbar |
| `private.oiam_sources` | Quellen je Frage (`n`, `label`, `url`) – kuratierte Fragen |
| `private.oiam_aliases` | normalisierte Schreibweise → Antwort (je Frage eindeutig), `source` = seed/review |
| `private.oiam_config` | `meters`, `epoch`, `recalc_at` |
| `private.oiam_picks` | erste gültige Antwort je Konto und Frage (Manipulationsschutz) |
| `private.oiam_counts`, `private.oiam_qtotals` | Antwortzähler je Antwort / gültige Antworten je Frage |
| `private.oiam_tiers` | Stufe je Antwort ab Epoche (nur Änderungen werden gespeichert) |
| `private.oiam_unknown` | unbekannte Antworten (Anzahl, Einsprüche, Status) – Prüfliste |
| `private.oiam_daily` | Fragen und Epoche je Tag (Europe/Berlin) |
| `private.oiam_runs` | Solo-Lauf (Daily/Unlimited): Fragen, Epoche, Index, Öffnungszeit der Frage, Tiefe, Ergebnisse, Geheimnis |
| `private.oiam_players` | Rekorde (Daily, Unlimited, je Fragenanzahl), Spiele, richtige, One-in-a-Million, zuletzt gespielte Fragen |
| `public.oiam_rooms` | Raumzustand (lesbar für Realtime), `version`, `is_public` |
| `public.oiam_members` | Mitglieder mit Token und Farbe (nicht lesbar) |
| `private.oiam_room_plan`, `private.oiam_room_answers` | Fragenplan je Raum, verborgene Antworten je Runde (mit Bewertung) |

### 3.4 Kuratierte Fragen (seit 28.11.2026)

> Regeln für neue und überarbeitete Fragen: [docs/OIAM_FRAGEN_SYSTEM.md](docs/OIAM_FRAGEN_SYSTEM.md) (Entwurf zur
> Abstimmung), Steckbriefe: [docs/OIAM_FRAGEN_PROTOKOLL.md](docs/OIAM_FRAGEN_PROTOKOLL.md), Skill `oiam-fragen`.

219 Fragen in neun Paketen (`scripts/oiam/kuratiert/paket-01.mjs` … `paket-09.mjs`, Format in `index.mjs`), davon
**140 aktiv** (Klarheits-Durchsicht unten).
Anders als die Wikidata-Mengen sind es **geschlossene, vollständig aufzählbare Mengen** („Nenne einen Achttausender“,
„Nenne eine Oper von Puccini“, „Nenne eine Rinderrasse“). Jede Frage hat:

- die gültigen Antworten, **nach geschätzter Geläufigkeit sortiert**, je Zeile `Anzeigename | Schreibweise | …`
  (Groß-/Kleinschreibung, Akzente, Bindestriche und ein Artikel am Anfang sind ohnehin egal),
- genau **eine „One in a Million“-Antwort** (`oiam`): korrekt, selten, aber erratbar – mit kurzer Begründung (`why`),
- Quellen (`src`, meist Wikipedia-Artikel) und optional Prüf-Stichwörter (`kw`, nur für die Quellenprüfung).

**Seltenheit (redaktionelle Einschätzung):** Listenplatz → Vorab-Stufe (`curatedTier`): vorderstes Fünftel Naheliegend,
dann je etwa ein Viertel Solide und Selten, der Rest Tiefgang. Die Stufe One in a Million hat vorab **nur die
Jackpot-Antwort**. Alle Stufen sind als `prior_basis = 'redaktion'` gekennzeichnet; sobald Spielerantworten vorliegen,
mischt `private.oiam_recalc` die Statistik ein wie bei allen Fragen (Abschnitt 4). Für die neuen Fragen gab es noch keine
Spielerdaten.

**Prüfungen vor jedem Import** (`validateCurated`, läuft bei `npm run db:oiam` und in `npm run test:oiam-data`/`ci:check`;
bei Fehlern wird nichts geschrieben): Jackpot-Antwort steht in der eigenen Antwortliste und nicht im naheliegenden
Drittel; jede Schreibweise gehört zu genau einer Antwort (Kollisionen sind Fehler, anders als bei Wikidata); keine
doppelten Antworten; mindestens 10 Antworten; Schlüssel eindeutig (Präfix `k-`); kein (fast) gleicher Fragetext wie eine
vorhandene Frage (gleiche Wortmenge ohne Füllwörter); keine fast gleiche Antwortmenge (Jaccard ≥ 0,8) zu irgendeiner Frage
des Katalogs; Begründung 20–200 Zeichen; Quellen mit https. Im SQL selbst: Fremdschlüssel Jackpot → Antwort derselben
Frage, Vorab-Prüfung „Fragen-ID passt zum Schlüssel“ (sonst Abbruch, bevor etwas geändert wird) und Nach-Prüfung
„jede Schreibweise zeigt auf eine Antwort derselben Frage, jede kuratierte Frage hat eine aktive Jackpot-Antwort“.

**Quellenprüfung (Netz, Redaktion):** `npm run db:oiam-quellen [k-schlüssel …]` lädt den Quelltext jeder Wikipedia-Quelle
(Cache `.cache/oiam/sources/`) und sucht jede Antwort samt Schreibweisen darin. Fehlt sie, wird ihr eigener Artikel geladen
und dort nach den Stichwörtern `kw` gesucht (z. B. „Legierung“ im Artikel „Konstantan“). Stand 28.11.2026: 4.306
Antworten geprüft, 252 davon über den eigenen Artikel belegt; **alle 200 Jackpot-Antworten belegt**. Ohne automatischen
Beleg blieben 26 Antworten (u. a. Lollo Bianco, Engelsaugen, Quadruple Bogey, einige Git-Befehle, deren Doku nicht in
Wikipedia steht); sie wurden von Hand geprüft. PokéWiki und die deutschen Harry-Potter-Fachnamen wurden von Hand
abgeglichen. Unsichere Antworten wurden gestrichen statt geraten (z. B. Wildreis, Weißflügelpinguin, Mizuna).

**Klarheits-Durchsicht (28.11.2026, Maßstab krillion.io):** Rückmeldung aus dem Spiel: zu viele Fragen, die nur
Fachleute verstehen („Nenne einen der zwölf Titanen“, „Nenne ein Mitglied der G20“). Gesichtet wurden 14 Fragen auf
krillion.io: kurze Alltagsfragen („Name a …“), bei denen jeder sofort ein paar Antworten weiß und die Antwortmenge groß
ist; erklärende Klammern statt Fachwörter. Daraus die Regeln für alle Fragen:

- Jeder Spieler soll ohne Nachschlagen **mindestens drei Antworten** kennen; kein Fachwort im Fragetext, das man erst
  erklären müsste (Achttausender → „Berg, der höher als 8.000 Meter ist“, Viertausender, Inselstaat ebenso umformuliert).
- Die Antwortmenge muss eindeutig sein: Wer eine richtige Antwort nennt, wird nicht abgelehnt (deshalb „Disney oder
  Pixar“, deshalb Dampfschiffenten nicht bei den flugunfähigen Vögeln – eine Art fliegt).
- Abgeschaltet statt gelöscht: kuratierte Fragen mit `off: 'zu speziell (28.11.2026)'` im Paket (79 Fragen), ältere
  Fragen über `CATALOG_OFF` in `scripts/oiam/catalog.mjs` (`kombi-hund-k`, `raumsonde`, `firma-Q2414469`, `binnenstaat` –
  Letztere, weil die Wikidata-Menge unvollständig war; Ersatz `k-binnenstaat` mit allen 45 Binnenstaaten). Abgeschaltete
  Fragen behalten ID und Statistik und sind in der Datenbank inaktiv (der Seed aktiviert nur, was im Katalog steht);
  wieder einschalten = Eintrag entfernen. 71 kuratierte Fragen wurden umformuliert.
- Neu: `land-kueste` („Land mit Meeresküste“, alle Länder ohne Binnenstaaten) und Paket 09 mit 19 Alltagsfragen
  (grünes Obst/Gemüse, heißes Getränk, Nudelgericht, Ausruf, Ego-Shooter, Stranger Things, Eissorte, Pizzasorte,
  Superheld, Schulfach, Haushaltsgerät, Meerestier, flugunfähiger Vogel, Kartoffelgericht, Haustier, Märchenfigur,
  Disney/Pixar, Verkehrsmittel, Land ohne Meeresküste). Eigene Formulierungen und Antwortlisten, nichts übernommen.
  Offene Alltagsmengen lassen sich nicht vollständig aus einem Wikipedia-Artikel belegen; `db:oiam-quellen` meldet dort
  vor allem fehlende Stichwörter, die Antworten wurden von Hand geprüft.

**One-in-a-Million-Antworten der älteren Fragen** (`scripts/oiam/jackpots.mjs`, 28.11.2026): je Frage eine
redaktionell gewählte Antwort mit Begründung – nur aus Antworten, die laut Bekanntheitsdaten selten sind (Vorab-Stufe
Tiefgang oder One in a Million), ohne Wikidata-Fehleinträge und ohne Antworten, die Spieler schon genannt hatten (Pi:
52 Spielerantworten, jede einmal – noch keine belastbare Statistik). Die gewählte Antwort bekommt die Stufe One in a
Million (nur bei „Inselstaat“ wurde dafür eine Antwort von Tiefgang angehoben); alle anderen Stufen bleiben
unverändert und aus Bekanntheitsdaten (`prior_basis = 'bekanntheit'`). Der Build bricht ab, wenn eine Frage keinen
Eintrag hat, die Antwort nicht in ihrer Liste steht oder nicht selten genug ist.

**Wiederholbarer Import:** Fragen und Antworten bekommen stabile IDs aus `supabase/seed/oiam/ids.json` (neue Fragen
425–624). Der Seed ist idempotent (zweimal eingespielt = gleicher Stand, im Test geprüft) und lässt die übrigen Fragen
unverändert: Ihre SQL-Zeilen sind Zeile für Zeile dieselben wie vorher, ihre IDs ebenso.

## 4. Seltenheitsbewertung

Es gibt **keine erfundenen Prozentwerte**. Die Schwellen unten sind Spieldesign-Parameter, keine Messwerte.

1. **Vorab-Stufe (ohne Spielerdaten):** Antworten einer Frage werden nach Bekanntheitsindex sortiert; das Perzentil des
   Rangs ergibt die Stufe: die bekanntesten 8 % gewöhnlich, bis 20 % ungewöhnlich, bis 40 % selten, bis 65 % sehr selten,
   bis 88 % extrem selten, der Rest One in a Million. Aufrufzahlen sind ein **Näherungswert für Bekanntheit**, keine
   Antwortwahrscheinlichkeit; deshalb wird nur ihre Reihenfolge innerhalb einer Frage genutzt („relative Bekanntheit
   innerhalb der Kategorie“). Redaktionelle Korrekturen setzen `tier_override` (Prüfliste, siehe 6.).
2. **Spielerstatistik:** Je Konto zählt die erste gültige Antwort je Frage (`oiam_picks`). Anteil `s = Anzahl / gültige
   Antworten` → beobachtete Stufe: ≥ 10 % gewöhnlich, ≥ 4 % ungewöhnlich, ≥ 1,5 % selten, ≥ 0,6 % sehr selten,
   ≥ 0,2 % extrem selten, darunter One in a Million.
3. **Mischung:** `λ = N / (N + 150)` mit N = gültige Antworten der Frage; Stufe = rund((1 − λ)·Vorab + λ·Statistik).
   Ohne Spieler zählt nur die Vorab-Stufe, bei 150 Antworten beide gleich, mit mehr Spielern zunehmend die Statistik.
   So wird auch ein „zu cleverer“ Geheimtipp, den viele nennen, mit der Zeit gewöhnlicher.
4. **Unbekannte, aber richtige Antworten** werden nicht wegen Seltenheit abgelehnt: Jede Antwort der Antwortmenge ist
   gültig, auch mit 0 Aufrufen; sie erhält dann die höchste Stufe. Was nicht in der Menge steht, landet in der Prüfliste.
5. **Gleiche Grundlage je Partie (Epochen):** `private.oiam_recalc()` schreibt geänderte Stufen als neue Epoche. Jede
   Partie merkt sich beim Start ihre Epoche (Daily: beim Anlegen des Tagesplans, gilt für alle Spieler des Tages;
   Unlimited: beim Start; Raum: beim Spielstart). Bewertet wird immer mit `private.oiam_tier_at(antwort, epoche)`.
   Die Neuberechnung läuft automatisch einmal täglich beim ersten Daily-Abruf (sie kann zusätzlich per Cron aufgerufen werden).

Modell und Schwellen stehen identisch in SQL (`private.oiam_share_tier/oiam_blend_tier`) und JS (`logic.js`), geprüft in
`test:oiam-logic`.

## 5. Antwortvalidierung

1. **Normalisierung** (`private.oiam_norm` = `norm()` in `logic.js`, Parität geprüft mit 1.500 Zufallszeichenketten):
   ß → ss, Æ/Œ → ae/oe, Akzente und Umlaute → Grundbuchstabe (feste Tabelle, unabhängig von der Datenbank-Locale),
   Kleinschreibung, alle Leerzeichenarten vereinheitlicht, Artikel am Anfang entfernt (der/die/das/the/la/le/…), danach
   nur `a–z0–9`. Damit sind Groß-/Kleinschreibung, Akzente, Bindestriche und Leerzeichen egal.
2. **Exakter Abgleich** gegen die Alias-Tabelle. Aliasse je Antwort: deutscher, mehrsprachiger und englischer Name,
   Wikidata-Aliasse (de/en/mul), wissenschaftlicher Name (Taxa), ohne Klammerzusatz, „&“ als „und“/„and“; bei Personen
   zusätzlich der Nachname, bei Titeln mit Untertitel der Untertitel (beide nur „schwach“: bei Kollision gewinnt die
   bekannteste Antwort). Starke Kollisionen (zwei Antworten mit gleichem Namen) werden verworfen – lieber nicht erkennen
   als falsch zuordnen. Beispiele: „USA“, „United States“, „Vereinigte Staaten“ → USA; „Holland“ → Niederlande.
3. **Umlaut-Umschreibung:** „Muenchen“, „Oesterreich“ – die Eingabe wird zusätzlich mit ae→a, oe→o, ue→u verglichen.
4. **Kontrollierte Ähnlichkeit:** Levenshtein-Abstand (fuzzystrmatch, sonst eigene SQL-Funktion) mit Grenze je Länge der
   Eingabe: ≤ 4 Zeichen 0, 5–7 Zeichen 1, 8–13 Zeichen 2, länger 3; verglichen nur mit Schlüsseln ab 5 Zeichen.
   Gibt es zwei verschiedene Antworten mit gleichem kleinsten Abstand, zählt die Eingabe als **nicht eindeutig** (0 m).
5. **Sammelbegriffe** („Zu ungenau“, seit 29.11.2026): Nach dem exakten Abgleich und der Umlaut-Umschreibung, vor der
   Ähnlichkeitssuche, prüft `private.oiam_match` die feste Liste `private.oiam_vague` der Frage (Wörter, die zu mehreren
   Antworten passen: „Borussia“, „Spider-Man“, „Bad“). Treffer → `st = 'vague'`, nichts gewertet, nicht in der Prüfliste,
   die Frage läuft weiter; der Client zeigt „„…“ ist zu ungenau – welche genau?“. Falsche Eingaben bekommen nie „Zu
   ungenau“. Die Liste erzeugt der Build (Regeln: docs/OIAM_FRAGEN_SYSTEM.md Regel 5a); `logic.js` (`vagueKeys`,
   `buildIndex(…, vague)`) arbeitet gleich und ist per Test mit SQL abgeglichen.
6. Es gibt **keine Vorschläge** vor der Abgabe (kein Autocomplete, keine Rechtschreibhilfe im Eingabefeld).

**Unbekannte Antworten** (nicht in der Menge) werden gezählt (`private.oiam_unknown`); Spieler können im Ergebnis
„Einspruch“ einlegen. Eine **Live-Prüfung gegen Wikidata während des Spiels** wird bewusst nicht gemacht: Sie wäre
langsam, nicht reproduzierbar (Daten ändern sich), gegen Manipulation anfällig (jeder kann Wikidata bearbeiten) und
würde die gleiche Bewertungsgrundlage aller Spieler einer Partie brechen. Stattdessen gibt es die Prüfliste
(`oiam_review_list`, `oiam_review_resolve`, nur Dev-Konten): als Schreibweise einer Antwort übernehmen, als neue Antwort
mit Stufe aufnehmen oder verwerfen. Übernahmen gelten ab sofort für neue Antworten; es gibt keine nachträgliche Wertung.
Eine KI-Validierung ist nicht eingebaut.

## 6. RPCs

Alle `SECURITY DEFINER`, `search_path = ''`, ausführbar für `anon`/`authenticated`. Konto = Benutzername + Code
(`_social_require_account`).

**Solo**

| RPC | Zweck |
|---|---|
| `oiam_meta(user?, code?)` | Serverzeit, Tag, nächster Daily-Wechsel, Meter, Kategorien mit Fragenanzahl, Rekorde, Daily-Status |
| `oiam_run_start(user?, code?, mode, settings)` | `daily` (mit Konto genau ein gewerteter Lauf – erneuter Aufruf liefert denselben) oder `unlimited` (`count` 5/7/10/15/20, `time` 15–60 s, `diff` 0–3, `cats`) → Lauf mit Geheimnis |
| `oiam_run_state(run, secret, open)` | Stand; `open = true` öffnet die aktuelle Frage (Timer startet erst dann – auch nach Neuladen nicht neu). Abgelaufene Fragen werden automatisch als „Zeit abgelaufen“ gewertet. |
| `oiam_run_answer(run, secret, idx, text)` | Antwort zur Frage `idx` (bis Frist + 1,5 s). Wiederholung derselben Frage liefert das gespeicherte Ergebnis (idempotent). |
| `oiam_appeal(run, secret, idx)` | Einspruch zu einer falschen Antwort |
| `oiam_run_jackpot(run, secret, idx)` | „One in a Million aufdecken“: One-in-a-Million-Antwort mit Begründung (`name`, `reason`, `basis`, `tier_basis`, `tier`, `found`) zu Frage `idx` – **erst wenn der Lauf beendet ist**, sonst Fehler „erst am Ende der Partie“. Rückfallebene für eine Frage ohne Eintrag (gibt es derzeit nicht): die bekannteste Antwort mit Stufe One in a Million (`basis = 'automatisch'`). |
| `oiam_daily_board(user?, code?, day?, scope, limit)` | Daily-Rangliste (alle/Freunde), eigener Platz; beachtet Sperren und Bestenlisten-Bann |
| `oiam_review_list`, `oiam_review_resolve` | Prüfliste (nur `role = 'dev'`) |

**Räume (2–12 Spieler, nur mit Konto)**

| RPC | Zweck |
|---|---|
| `oiam_room_create(user, code, settings)` | Raum (`rounds` 3–20, `time`, `cats`, `diff`, `public`) → Ansicht mit Token |
| `oiam_room_join(code, user, code)` | Beitritt in Lobby/Endstand; bekanntes Konto kommt jederzeit auf seinen Platz zurück (gleiches Token) |
| `oiam_room_list()` | öffentliche Lobbys |
| `oiam_room_sync(room, token)` | Lebenszeichen + zeitgesteuerte Übergänge + Ansicht (Zustand, Mitglieder mit Abwesenheit, Serverzeit, eigene Antwort ohne Stufe) |
| `oiam_room_configure / start / kick / leave / to_lobby` | Host-Aktionen; `start` aus dem Endstand = Revanche |
| `oiam_room_answer(room, token, round, text)` | genau eine Antwort je Runde (weitere werden ignoriert), sofort bewertet, sichtbar erst bei der Auflösung |
| `oiam_room_examples(room, token)` | seltene Beispielantworten je Runde, erst im Endstand |
| `oiam_room_jackpot(room, token, round)` | One-in-a-Million-Antwort einer Runde für jedes Mitglied, **erst im Endstand**; `found` = IDs der Spieler, die genau sie genannt haben |

### 6.1 Raumzustand (`oiam_rooms.state`)

```
{ phase: 'lobby'|'question'|'reveal'|'final', host, settings:{rounds,time,cats,diff,public}, game, epoch,
  round, total, q:{id,prompt,cat}, startAt, deadline, revealUntil, answered:{id:true}, players:[id],
  profiles:{id:{n,a,c}}, depth:{id:m}, results:[{ n, q, a:{id:{raw,name,tier,m,st}}, d0:{id:m}, d1:{id:m} }], kicked:[id] }
```

Ablauf: `question` (2,5 s Ankündigung bzw. 4 s beim Start, dann Antwortzeit) → sobald alle **aktiven** Spieler
(Lebenszeichen < 20 s) geantwortet haben oder Frist + 1,5 s vorbei ist: `reveal` (Antworten aufgedeckt, Tiefen
fortgeschrieben; Dauer = 2,8 s Antworten + Bohrdauer der höchsten Stufe + 2 s Rangliste) → nächste Runde … → `final`.

## 7. Multiplayer-Stabilität

Berücksichtigt sind die Befunde aus `MULTIPLAYER_STABILITY_REPORT.md` (U1–U13):

| Anforderung | Umsetzung |
|---|---|
| verbindlicher Serverzustand | Zustand nur in `oiam_rooms`, geändert ausschließlich per RPC unter Zeilensperre; keine Host-Logik im Browser |
| alle dieselbe Frage | Fragenplan serverseitig (`oiam_room_plan`), Frage steht im gemeinsamen Zustand |
| synchronisierte Timer | Fristen in Serverzeit (ms); jeder Abgleich liefert `now`, der Client führt einen Uhrversatz |
| Antworten zuverlässig | Wiederholung bei Netzfehlern (bis 6×); der Server erkennt Wiederholungen |
| keine Doppelwertung | Primärschlüssel (Raum, Runde, Konto) + `on conflict do nothing`; Solo: Index der Frage |
| Tiefe korrekt gespeichert | Tiefe und Ergebnisse im Serverzustand; Animationen lesen nur |
| Animationen ohne Einfluss | lokale Darstellung von `d0 → d1`; Neuladen springt direkt auf den Endstand |
| Refresh | Raum-Token und Solo-Lauf in `localStorage`; Raum: gleiche Frage, eigene Antwort bleibt; Solo: Timer läuft serverseitig weiter, Frage öffnet sich nach dem Neuladen erst nach der Ankündigung |
| Verbindungsabbrüche | Abgleich alle 2 s (Hintergrund 6 s) als Rückfallebene, Realtime nur als Weckruf; Wächter baut Kanäle nach 3 s ohne Verbindung neu auf (U13); sofortiger Abgleich bei `online`/sichtbarem Tab |
| niemand grundlos entfernt | Abwesende bleiben Mitglied und Spieler (0 m für verpasste Runden); nur der Host kann entfernen |
| keine Runde übersprungen/doppelt | Übergänge idempotent (Phase + Rundennummer geprüft), Abgleich mit `FOR UPDATE SKIP LOCKED` (wie `81_sync_und_aufraeumen.sql`) |
| identische Ergebnisliste | alle lesen denselben Zustand; im Test byte-gleich bei allen Spielern |
| Host weg | Host-Übergabe nach 30 s ohne Lebenszeichen (`private.oiam_fix_host`) |
| Serverlast | Mitglieder-`last_seen` höchstens alle 4 s geschrieben; Realtime ≤ 5 Ereignisse/s je Client, keine Positionsströme |

## 8. Spielwelt, Animationen

**Rendering:** `world.js`, keine Bibliothek. Bewusst schlicht: `<canvas>` für Himmel, Erdoberfläche, Erdschichten mit
fließenden Farbübergängen, wenige Steinchen, Tiefenskala rechts und Spielermarken; darüber eine DOM-Weltebene
(Fragekarte, Stufenlinien, das eingegebene Wort, gelandete Antworten), die per `translate3d` verschoben wird – Kamera
und Wort bewegen sich ohne Neuaufbau. Maßstab `ppm` (Pixel je Meter) abhängig von der Bildschirmhöhe.

Schichten (Tiefenmarken am Rand, `logic.js`): Mutterboden, Lehm, Sand und Kies, Kalkstein, Sandstein, Schiefer, Granit,
Tiefengestein, Heißes Gestein. Dazu reale Vergleichstiefen an der Skala (z. B. tiefste U-Bahn-Station bei rund 105 m).

**Ablauf je Frage:** Kamera fährt zur neuen Fragekarte (`descend`, Karte fliegt ein), 3 s Vorschau, dann Eingabe. Das Wort der Vorfrage verschwindet, nur die Randspur bleibt; `reset()` leert die Welt beim Wechsel Menü → Spiel (neues Match). Gewertete Antwort: das
Wort sinkt um die Meter der Stufe, die Kamera folgt und hält es im Bild, Stufenlinien erscheinen beim Passieren, die
Tiefenanzeige zählt synchron mit. Dauer je Stufe 3,2 / 3,0 / 3,0 / 3,4 / 4,2 / 4,6 s (`SINK_MS`), danach Ergebniskarte
(Stufe, Antwort, Meter). Landung: Ring und Partikel in Stufenfarbe, ab „Selten“ Kamerawackeln, bei One in a Million Goldblitz. Unter der Kopfzeile zeigt ein Fragenstreifen je Frage die erreichten Meter in Stufenfarbe. Zeitablauf ohne gültige Antwort: das letzte Wort verblasst an Ort und Stelle (`miss`).
„Reduzierte Animationen“ (folgt `prefers-reduced-motion`) verkürzt die Fahrten.

**Unterwasser-Design (Einstellung, nur Optik):** statt Erdschichten Meereszonen (Sonnenlicht-, Dämmerlicht-, Mitternachtszone, Tiefseeebene, Tiefseegraben), Wasseroberfläche mit Insel und Boot, Lichtstrahlen, Meeresschnee, Fischschwärme, Quallen, Anglerfische mit Leuchtköder und Blasen; eigene Vergleichstiefen (Titanic, Marianengraben …) und Urteilstexte (`logic.js`: `SEA_LAYERS`, `SEA_FACTS`, `THEMES`). Wahl nur in den Einstellungen (Zahnrad oben rechts), gespeichert in `oiam-prefs.theme`. Test: `node scripts/test-oiam-ui.mjs --sea`.

**„One in a Million aufdecken“:** nur ganz am Ende – im Ergebnisbildschirm (Solo und Mehrspieler) steht bei jeder Frage
der Antwortliste ein goldener Knopf. Antippen lädt sie vom Server; die Karte zeigt „One in a Million“, die Antwort, die Erklärung (nur wenn es eine gibt) und ob man sie selbst
bzw. wer sie gefunden hat. Aufgedeckte Antworten bleiben stehen, auch nach Neuladen (sessionStorage `oiam-jp`). Während
der Partie gibt es den Knopf nicht, und der Server verweigert die Antwort, solange die Partie läuft (Solo: Lauf nicht
beendet, Raum: nicht im Endstand). Vorher ist sie nicht im Browser (im UI-Test über den gesamten Netzverkehr geprüft).
Code: `jpSlot`/`jpReveal` in `game.js`.

**Kein Sound:** weder Hintergrundmusik noch Effekte.

**Oberfläche:** Spielwelt füllt den Bildschirm; oben Tiefe + Zone, Frage x/y, Rekord, Einstellungen; unten ein schmales
Fragefeld mit Zeitleiste. Mehrspieler: Tiefenleiste rechts (Avatare, Farben, Platz, Pfeile bei Platzwechseln), Kapseln
der anderen in Nachbarspuren der Welt, Auflösungsliste links. Ergebnis: Gesamttiefe, Zone, Rekord, Kennzahlen,
animierter Querschnitt der Strecke (mit Mitspielern), Rangliste, alle Fragen mit Antwort/Stufe/Metern und seltenen
Beispielen, Daily-Rangliste mit Countdown, Teilen (Farbquadrate je Stufe, ohne Antworten), Revanche.

## 9. Tests

| Befehl | Inhalt | Stand 28.11.2026 |
|---|---|---|
| `npm run test:oiam-logic` | Normalisierung, Abgleich (Tippfehler, Synonyme, Mehrdeutigkeit), Levenshtein gegen Referenz (3.000 Paare), Seltenheitsmodell, Zonen, Teilen-Text, Konfiguration = SQL, Datensatz-Integrität, kuratierte Fragen (Jackpot mit Stufe 5, Begründung, Quellen), One-in-a-Million-Antwort für jede Frage | 37 Prüfungen grün |
| `npm run test:oiam-sql` | PGlite mit dem echten Schema: Normalisierung SQL = JS (1.500 Zufallsketten), Abgleich SQL = JS (Tippfehler-Fuzzing), Epochen, Solo (Timer, Wiederholung, Zeitüberschreitung, Neuladen), Daily (ein Versuch, gleiche Fragen, Rangliste, Freunde, Bann), Statistik je Konto, Prüfliste, Räume (gleichzeitige Antworten, Doppelabgabe, verborgene Antworten, Abwesenheit ohne Rauswurf, Rückkehr, Frist, keine übersprungene Runde, identische Ergebnisse, Kick, Host-Wechsel, Revanche, voller Raum), Rechte, **One in a Million aufdecken** (gesperrt bis zum Ende der Partie – auch nach Abschluss einzelner Fragen bzw. Runden –, danach auch für Fragen ohne Treffer, nur mit Geheimnis bzw. als Mitglied, Treffer-Erkennung, Rückfallebene, Fremdschlüssel Jackpot → Antwort derselben Frage) | 63 Prüfungen grün |
| `npm run test:oiam-sql-full` | zusätzlich echter Fragenkatalog (5,2 MB Seed in ~1,5 s geladen): Stichproben (Deutschland, Holland → Niederlande, Großbritannien, Oesterreich, Tippfehler …), Laufzeit des Tippfehler-Abgleichs, Daily aus dem Katalog, alle 401 aktiven Fragen mit One-in-a-Million-Antwort (140 kuratiert mit Quellen, 261 mit Seltenheit aus Bekanntheitsdaten), **Seed zweimal eingespielt ohne Duplikate**, **abweichende Fragen-ID → Import bricht ab, vorhandene Frage bleibt unangetastet** | 85 Prüfungen grün |
| `npm run test:oiam-ui` | Playwright gegen PGlite: Solo, Groß/klein, Bohrfahrt, Tiefenanzeige, **Neuladen während der Bohrfahrt**, falsche Antwort, Ergebnis, Daily mit One in a Million + Rangliste + Countdown + „erledigt“, Mehrspieler mit Desktop, **Smartphone (Touch)** und Tablet: Lobby, Host-Rechte, gleiche Frage, gleichzeitiges Abschicken, Aufdecken, Tiefenleiste, Kapseln auf Servertiefe, **Neuladen mitten in der Runde**, identische Rangliste, Revanche, keine Seitenfehler; „One in a Million aufdecken“ **nicht** in Ergebniskarte und Rundenübersicht, im Ergebnis je Frage ein Knopf (Solo, auch für die Frage ohne Treffer; Mehrspieler mit „Gefunden von“), **keine Jackpot-Antwort im Netzverkehr vor dem Antippen** | 52 Prüfungen grün (`--shots` → `test-artifacts/oiam/`) |
| `npm run test:oiam-data` | Seed-SQL passt zum Katalog, kuratierte Pakete fehlerfrei und nicht neuer als der Katalog (auch in `ci:check`) | grün |
| `npm run db:oiam-quellen` | (Netz) kuratierte Antworten gegen ihre Quellen, Abschnitt 3.4 | alle Jackpots belegt |

Upgrade vom Stand auf dem Pi (Migration 20261127 + alter Seed + Spielerdaten → Migration 20261128150000 → neuer Seed) am
28.11.2026 in PGlite geprüft: alte Fragen, alle 60.044 Antworten (Prüfsumme), Schreibweisen und Spielerdaten unverändert,
200 neue Fragen mit Jackpot. Die SQL-Tests lesen die Sollzahlen seit der Klarheits-Durchsicht aus `catalog.json`.

Nicht automatisiert geprüft: echte Supabase-Realtime-Zustellung (im Test aus, der Abgleich-Pfad trägt allein), reale
Mobilgeräte (nur Emulation), Bildrate auf schwachen Geräten (nicht auf Hardware gemessen).

## 10. Betrieb

**Reihenfolge beim Ausrollen** (Regel 8 in `CLAUDE.md`: erst Datenbank, dann Website):

1. Schema einspielen: `supabase/migrations/20261127120000_one_in_a_million.sql` (= `86_one_in_a_million.sql` mit Kopf).
   Idempotent und rein additiv; hebt auch die ältere, auf dem Pi bereits eingespielte Fassung an (Spalten `fam`, `kind`,
   `oiam_runs.tries/last_raw`, Tabelle `private.oiam_room_tries`, neue Metertabelle, alte Funktionsüberladungen entfernt).
   Auf dem Pi eingespielt am 28.11.2026 (jeweils vorher Probelauf mit Rollback): 264 aktive Fragen, 60.044 Antworten.
   `ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/migrations/20261127120000_one_in_a_million.sql`
2. Fragen einspielen: `supabase/seed/oiam_questions.sql` (idempotent; deaktiviert die alten 285 Fragen, Statistiken bleiben).
3. Website veröffentlichen (Service Worker v349).

   **Erweiterung 28.11.2026** (kuratierte Fragen, „One in a Million aufdecken“) – noch nicht auf dem Pi:
   a) `supabase/migrations/20261128150000_oiam_aufdecken.sql` (idempotent, rein additiv; vorher Probelauf mit Rollback),
   b) `supabase/seed/oiam_questions.sql` (464 aktive Fragen, davon 200 kuratiert), c) Website mit Service Worker v358.
   Die alte Website funktioniert mit dem neuen Schema weiter; die neue braucht die RPCs aus a).
   a) und b) auf dem Pi eingespielt am 28.11.2026 (vorher Probelauf mit Rollback). Danach geändert: Aufdecken erst am Ende,
   One-in-a-Million-Antwort für alle Fragen: `supabase/migrations/20261128180000_oiam_aufdecken_am_ende.sql`, dann erneut
   `supabase/seed/oiam_questions.sql` – ebenfalls am 28.11.2026 eingespielt (Probelauf mit Rollback vorher): 464 aktive Fragen,
   jede mit gültiger One-in-a-Million-Antwort. Die anschließende Klarheits-Durchsicht (Abschnitt 3.4) mit 401 aktiven
   Fragen wurde vom neuen Katalog abgelöst.
   **Neuer Katalog 29.11.2026** – `supabase/migrations/20261129100000_oiam_neuer_katalog.sql` und
   `supabase/seed/oiam_questions.sql` nach Datenbank-Backup und Probelauf mit Rollback gemeinsam in einer Transaktion
   auf dem Pi eingespielt. Geprüft wurden 466 aktive Fragen (129 Daily, 337 frei), 25.742 aktive Seed-Antworten und
   die Daily-Rangliste für Gäste über die öffentliche API. Die Produktivseite liefert Service Worker v364 aus.
   Beim Rollout fehlte auf der Website `/env.js` (HTTP 404), sodass das Spiel dort die API nicht erreichen konnte.
4. Nicht mehr nötig: `select private.oiam_recalc();` (Stufen ändern sich nur noch mit einem neuen Seed).
5. Fragen erweitern: Eintrag in `scripts/oiam/catalog.mjs` (neue Grundmengen ggf. in `scripts/oiam/questions.mjs` →
   `npm run db:oiam-import -- --only neuer-key`) → `npm run db:oiam` → Seed einspielen. Schlüssel nie umbenennen
   (stabile IDs in `ids.json`). Kuratierte Fragen: neues Paket in `scripts/oiam/kuratiert/` (in `index.mjs` eintragen),
   `npm run db:oiam-quellen -- k-neu` → Befunde klären → `npm run db:oiam` (bricht bei Fehlern ab) → Seed einspielen.
6. Prüfliste: `select public.oiam_review_list('<dev-user>', '<code>');` bzw. im Code über `oiam_review_resolve`.

Offene Punkte (als Aufgaben zu erfassen): Prüfliste ohne eigene Oberfläche (nur RPC); Realtime-Test gegen den echten
Server mit 8–12 Spielern; Aufrufzahlen mit API-Token nachladen; redaktionelle Durchsicht der Vorab-Stufen; Daily: Wer
einen Gast-Lauf zu Ende spielt, sieht One-in-a-Million-Antworten und seltene Beispiele schon vor dem gewerteten
Konto-Lauf (gilt schon für die Beispiele).
