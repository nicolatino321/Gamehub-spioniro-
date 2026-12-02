# One in a Million – System für gute Fragen

Stand: 29.11.2026 · freigegeben, Ergänzungen in Abschnitt 9 · Skill: `.claude/skills/oiam-fragen/SKILL.md` ·
Protokoll aller erstellten/geprüften Fragen: [OIAM_FRAGEN_PROTOKOLL.md](OIAM_FRAGEN_PROTOKOLL.md) ·
Technik (Pakete, Import, Abgleich): [../ONE_IN_A_MILLION.md](../ONE_IN_A_MILLION.md)

Dieses Dokument ist die **einzige Regelquelle** für neue und überarbeitete Fragen. Der Skill liest es bei jedem Einsatz;
wer die Regeln ändern will, ändert nur diese Datei.

---

## 1. Grundidee: Tiefe muss Wissen sein, nicht Zufall

Eine gute Frage hat einen **langen Schwanz**:

```
 Kopf            Mittelfeld                 Nische (Schwanz)
 ████████        ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓            ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
 jeder kennt's   kennt man, nennt man       nur wer sich auskennt – beim Aufdecken
 (≥ 3 Antworten) nicht zuerst               denkt man trotzdem „stimmt, gibt's ja!“
```

Beispiel **„Nenne ein italienisches Gericht“**: Kopf = Pizza, Lasagne, Spaghetti Carbonara · Mittelfeld = Risotto,
Saltimbocca, Vitello tonnato · Nische = Ossobuco, Cacio e pepe, Vincisgrassi, Arancini.
Wer tief kommt, **weiß** etwas. Das ist der Kern des Spiels.

Schlechte Fragen verletzen dieses Prinzip auf fünf Arten:

| Fehlerbild | Warum es kaputt ist | Beispiel |
|---|---|---|
| **Uferlos** | Unendlich viele gleichwertige Antworten. „Selten“ heißt nur „seltenes Wort gewählt“, nicht „mehr gewusst“. | „Nenne ein Nomen, das auf -ung endet“, „…zusammengesetztes Nomen mit Haus“ |
| **Flach** | Kein Schwanz: Jeder kennt alle Antworten. Tiefe = welche man zufällig tippt. | „Nenne eine Euro-Münze oder einen Euro-Schein“ (15 Antworten, alle bekannt) |
| **Zu speziell** | Kein Kopf: Normale Spieler kennen keine drei Antworten. | „Nenne eine der 22 in der indischen Verfassung anerkannten Sprachen“ |
| **Unklarer Begriff** | Der Spieler weiß nicht genau, wonach gefragt ist – er rät, was gemeint sein könnte, statt Wissen zu zeigen. | „Nenne eine Sitcom“ – was eine Sitcom ist, weiß nicht jeder |
| **Unscharf** | Grenze unklar oder Liste lückenhaft → richtige Antworten werden abgelehnt, die Seltenheit stimmt nicht. | Sitcom-Liste aus Wikidata: 52 Serien, *Stromberg* fehlt |

## 2. K.-o.-Kriterien (eins verletzt → Frage wird nicht aufgenommen)

| Nr. | Kriterium | Prüffrage |
|---|---|---|
| **K1** | Nicht uferlos | Lässt sich die Antwortmenge **aus Wissen über die Welt** ableiten (nicht aus dem Wörterbuch)? Keine Fragen nach Wörtern, Buchstabenmustern, Wortteilen. |
| **K2** | Nicht flach | Kennt ein durchschnittlicher Spieler **weniger als die Hälfte** der Antworten? Gibt es mindestens **10 Nischen-Antworten**? |
| **K3** | Nicht zu speziell | Fallen einem durchschnittlichen deutschen Spieler ohne Nachschlagen **mindestens 3 Antworten** ein? |
| **K8** | Verständlicher Begriff | Versteht jeder **jedes Wort** im Fragetext sofort? Maßstab: ein 14-Jähriger und seine Großeltern. Wenn nicht: einfacheres Wort nehmen oder **in Klammern erklären, wonach gesucht wird** (Regel 3a). |
| **K4** | Scharfe Grenze | Kann man bei **jeder** Antwort, die ein Spieler eintippen könnte, eindeutig Ja/Nein sagen? Grenzfälle werden entschieden und im Steckbrief festgehalten. |
| **K5** | Vollständige Liste | Ist die Menge **geschlossen und belegbar** (Quelle) – oder bei offenen Alltagsmengen (Gerichte, Obst) großzügig genug, dass ein Kenner nicht abgelehnt wird? |
| **K6** | Zeitfest | Ändert sich die Menge laufend (Kader, Charts, laufende Serien), steht ein Stichtag in der Frage – oder sie wird nicht genommen. |
| **K7** | Erratbarer Jackpot | Gibt es eine One-in-a-Million-Antwort, die **korrekt, selten in Deutschland und trotzdem erratbar** ist und beim Aufdecken einen Aha-Effekt hat? |

**Erlaubt** sind Bedingungen, die einen Wissens-Pool einschränken („Land, das mit S beginnt“, „Hunderasse mit B“) –
der Pool bleibt Wissen. **Nicht erlaubt** sind Bedingungen auf ein Wörterbuch („Nomen mit x“).

## 3. Richtgrößen

| Größe | Richtwert | Begründung |
|---|---|---|
| Antworten je Frage | **30–400** (geschlossene Mengen ab 20, wenn K2 erfüllt) | Richtgröße für den Entwurf. Belegte passende Antworten bleiben auch bei größeren Mengen im Katalog. |
| Kopf (Naheliegend) | 3–10 Antworten | K3 |
| Nische (Tiefgang + One in a Million) | mindestens 10 Antworten | K2 |
| Fragetext | eine Zeile, Alltagssprache, „Nenne ein/eine …“ | K8 |

**3a – Begriffe erklären.** Steht im Fragetext ein Wort, das nicht jeder sicher kennt, wird es ersetzt oder in Klammern
erklärt. Die Erklärung beschreibt, **wonach gesucht wird**, und legt dabei gleich die Grenze fest (K4). Sie nennt keine
Antwort aus der Liste.

| Schlecht | Besser |
|---|---|
| Nenne eine Sitcom | Nenne eine Sitcom (lustige Serie mit kurzen Folgen, oft mit Lachern vom Publikum) |
| Nenne einen Achttausender | Nenne einen Berg, der höher als 8.000 Meter ist |
| Nenne einen Binnenstaat | Nenne ein Land ohne Meeresküste |

Prüfwörter, die fast immer erklärt werden müssen: Fachbegriffe aus Medien (Sitcom, Mockumentary, Franchise), Biologie
(Gattung, Familie, Art), Geografie (Binnenstaat, Archipel), Fremdwörter und Abkürzungen (MCU, G20).

## 4. Seltenheit festlegen – nur aus Bekanntheitsdaten

**Grundsatz:** Wie selten eine Antwort ist, ergibt sich daraus, **wie bekannt sie in Deutschland ist** – gemessen an
öffentlichen Daten: Wikipedia-Aufrufe, Häufigkeit in Büchern, Google-Suchen. **Antworten anderer Spieler fließen nicht
ein**, weder vorab noch später. Die Rangfolge ergibt sich aus den verfügbaren Bekanntheitsdaten. Für fehlende Werte gilt Schritt 5.

| Quelle | misst | Hauptquelle für | Grenzen |
|---|---|---|---|
| **Wikipedia-Aufrufe** (deutsche Wikipedia, letzte 12 Monate) | wie oft der deutsche Artikel gelesen wird | Eigennamen (`name`): Filme, Serien, Orte, Personen, Marken | Antwort braucht einen eindeutigen Artikel; Wikipedia drosselt Massenabfragen, ein Wikimedia-Token hilft (ONE_IN_A_MILLION.md, 3.1) |
| **Google Books Ngram** (Korpus Deutsch) | wie oft das Wort in Büchern vorkommt | Gattungsbegriffe (`sache`): Gerichte, Obst, Werkzeuge, Berufe | Daten nur bis 2019 (Neues fehlt); mehrdeutige Wörter verzerrt („Jaguar“ = Tier + Auto); höchstens 5 Wörter |
| **Google Trends** (Deutschland, 5 Jahre) | Suchinteresse | Gegenprobe bei knappen oder verdächtigen Fällen, Neues nach 2019 | keine offene Massenabfrage, höchstens 5 Begriffe je Vergleich, nur relative Werte → nur Stichproben |

Weltweite Maße (Wikipedia-Sitelinks, englische Wikipedia) werden **nicht** benutzt – sie haben in der Sitcom-Frage
*El Chavo del Ocho* (Mexiko) über *King of Queens* gestellt.

**Verfahren je Frage:**

1. Für jede Antwort den Wert der Hauptquelle holen, wenn möglich auch einer zweiten Quelle.
2. Nur Werte zählen, die **die gemeinte Sache** messen: Weiterleitungen auflösen; bei mehrdeutigen Wörtern die
   eindeutige Quelle nehmen (Automarke Jaguar → Wikipedia-Artikel, nicht Ngram).
3. Innerhalb der Frage nach dem Wert sortieren; bei zwei Quellen zählt der Durchschnitt der **Rangplätze** (die Zahlen
   selbst sind nicht vergleichbar).
4. Rangplatz → Stufe (E9): bekannteste 15 % Naheliegend, bis 40 % Solide, bis 70 % Selten, Rest
   Tiefgang. One in a Million bekommt nur die Jackpot-Antwort.
5. Eine fachlich belegte Antwort ist auch ohne Bekanntheitswert gültig. In umfangreich ergänzten Fragen erhalten
   solche Antworten einheitlich die Stufe **Selten**. Der Rang der gemessenen Antworten wird innerhalb ihres Bestands
   ermittelt. Bei offensichtlich bekannten Antworten mit schwacher Messbarkeit ist eine Google-Trends-Gegenprobe
   mit Begründung im Steckbrief möglich.
6. Von Hand verschieben nur, wenn die Daten nachweislich etwas anderes messen; Grund und Gegenprobe stehen im Steckbrief.
7. Die Stufen gelten fest, bis die Daten neu geholt werden (neuer Import), nicht weil Spieler etwas oft nennen.

| Stufe | Bedeutung (zur Kontrolle der Daten) |
|---|---|
| Naheliegend | würde fast jeder als **erste** Antwort tippen |
| Solide | kennt jeder, nennt man aber nicht zuerst |
| Selten | Allgemeinbildung oder Gelegenheitsfan |
| Tiefgang | echter Fan / Kenner |
| One in a Million | nur Kenner – aber beim Aufdecken nachvollziehbar (genau eine Antwort je Frage, mit Begründung) |

Passt das Ergebnis der Daten offensichtlich nicht zu dieser Tabelle, ist das ein Hinweis auf eine falsch gemessene
Antwort (Schritt 2) und wird geprüft, nicht einfach übernommen.

## 5. Antwortformen: was der Spieler tippt

Für jede Antwort werden die Schreibweisen gesammelt, die Spieler **tatsächlich** tippen:

- deutscher und Originaltitel, Kurzform („Endgame“), gängige Abkürzung („HIMYM“), Zahl ausgeschrieben/als Ziffer,
- übliche Falschschreibungen, die nicht automatisch als Tippfehler erkannt werden (Abgleich toleriert 1–3 Zeichen,
  siehe ONE_IN_A_MILLION.md Abschnitt 5),
- **Sammelbegriffe**: Eingaben, die zu mehreren Antworten passen („Spiderman“ → drei MCU-Filme, „Pasta“ bei
  Nudelgerichten). Sie werden im Steckbrief aufgelistet und nach Regel 5a behandelt.

**5a – Sammelbegriffe („Zu ungenau“, umgesetzt 29.11.2026):** Ein Sammelbegriff wird **keiner** Antwort zugeordnet und
nicht mit „Nichts gefunden“ abgelehnt, sondern mit **„Zu ungenau – welche genau?“** beantwortet. Nichts wird gewertet, die
Uhr läuft weiter, der Spieler kann sofort genauer werden. Ganz wichtig: **„Zu ungenau“ erscheint nur für Begriffe aus der
festen Liste der Frage – eine falsche Eingabe bekommt immer „Nichts gefunden“**, auch wenn sie ähnlich klingt (Tippfehler
eines Sammelbegriffs werden nicht als „ungenau“ erkannt). Die Liste entsteht beim Build:
- **automatisch** aus der Antwortliste: Wortanfänge, mit denen mindestens zwei verschiedene Antworten beginnen („Spider-Man“,
  „Borussia“, „1. FC“, „Bad“), und gemeinsame Schlusswörter ab 4 Buchstaben („Retriever“, „Terrier“, „Mann“ für Thomas und
  Heinrich Mann). Nie ein Füllwort („Der“, „The“, „Schlacht am“) und nie ein Wort nach einer Präposition („Frankfurt an
  der **Oder**“ – die Oder ist ein Fluss, keine ungenaue Stadt);
- **von Hand** aus dem Steckbrief: Jeder Begriff, der in `sb` oder `gf` in Anführungszeichen als „zu ungenau“ genannt ist
  („Hai“ ist zu ungenau; „Spinne“, „Schlange“ → zu ungenau), dazu optional `vage: ['…']` in der Frage;
- **ausgenommen** sind gültige Schreibweisen (sie zählen immer) und Wörter in `KEIN_SAMMELBEGRIFF`
  (`scripts/oiam/fragen/index.mjs`): automatisch gefundene Wörter, die für sich genommen eine *falsche* Antwort sind –
  „Island“ bei „Insel außerhalb Europas“, „Kanada“ bei „Nationalpark“, „Main“ und „Rhein“ bei Städten.

Wer eine Frage schreibt, prüft die erzeugte Liste (`catalog.json`, Feld `vague`) auf solche Fälle.

**5b – Automatische Schreibweisen (seit 30.11.2026):** Der Build ergänzt Formen, die Spieler typischerweise tippen, ohne
dass sie in jeder Zeile stehen müssen (`autoForms` in `scripts/oiam/fragen/index.mjs`):
- **Nachname** bei Personenfragen (`nn: true`): „Goethe“, „Schweiger“, mit Namenszusatz „van Gogh“, „ter Stegen“;
- **Mehrzahl/Einzahl** bei Fragen vom Typ `sache` (einwortige Antworten): „Bananen“, „Kühe“, „Kiwis“, „Bohne“ zu „Bohnen“;
- **weibliche Form** bei Berufen (`fem: true`): „Bäckerin“, „Kauffrau“;
- **Untertitel** nach „: “ bei allen Fragen.

Eine automatische Form wird nur aufgenommen, wenn sie **genau einer** Antwort zugeordnet werden kann: nicht, wenn sie
schon eine Schreibweise oder ein Sammelbegriff ist, zu zwei Antworten passen würde („Bush“, „Weasley“ → „Zu ungenau“)
oder einer fremden Schreibweise bis auf einen Buchstaben gleicht. `auto: false` schaltet das für eine Frage ab. Regionale
Namen (Karfiol, Paradeiser, Ribisel), Abkürzungen und Synonyme stehen weiterhin von Hand in der Antwortzeile.
Typische Eingaben werden mit `npm run test:oiam-antworten` geprüft (Treffer, „Zu ungenau“ und falsche Eingaben ohne Punkte).

## 6. Ablauf je Frage (so erstellt der Skill Fragen)

1. **Idee** – aus einem Thema mit langem Schwanz (Essen nach Land, Tiere einer Gruppe, Werke einer bekannten Reihe,
   Orte einer Region, Figuren eines großen Universums …).
2. **Long-Tail-Skizze** – 3 Kopf-, 3 Mittelfeld-, 5 Nischen-Antworten aufschreiben. Gelingt das nicht → verwerfen.
3. **K.-o.-Prüfung** K1–K8, jeweils mit einem Satz Begründung; Fragetext nach Regel 3a prüfen.
4. **Grenzfälle** – mindestens 5 Eingaben durchdenken, die ein Spieler versuchen könnte und die *nicht* eindeutig sind;
   jede bekommt eine Entscheidung (gilt / gilt nicht / Alias von X / Sammelbegriff).
5. **Liste bauen** – nach Abschnitt 6a vollständig abgleichen, mit Schreibweisen nach Abschnitt 5 und Quelle je Frage.
5b. **Bekanntheitsdaten holen** und Stufen nach Abschnitt 4 festlegen; Quellen und Gegenproben im Steckbrief.
6. **Jackpot** wählen (K7) + Begründung (20–200 Zeichen, Aha-Effekt, kein Lexikonsatz).
7. **Steckbrief** ins Protokoll schreiben (Vorlage unten).
8. **Technisch eintragen** – Paket in `scripts/oiam/fragen/`, dann `npm run db:oiam-messen` und `npm run db:oiam`.
   `npm run db:oiam-quellen -- <key>` kann Namen in Wikipedia-Quelltexten suchen. Die inhaltliche Zuordnung und den
   Abgleich der Mengen nach Abschnitt 6a separat prüfen. Einspielen auf dem Pi nur nach Freigabe.

### 6a – Antwortabdeckung prüfen

- **Geschlossene Mengen.** Quelle und gegebenenfalls Stichtag festlegen. Jede zur Frage passende Antwort aus der Quelle
  aufnehmen. Die Quellliste gegen die Spielantworten in beide Richtungen abgleichen, damit fehlende und fälschlich
  akzeptierte Einträge auffallen. Ein Mindestwert ist eine technische Prüfung und belegt keine Vollständigkeit.
- **Offene Mengen.** Die Grenze im Fragetext und in den Grenzfällen konkret beschreiben. Deutlich verschiedene Quellen
  und typische Spielereingaben zum Abgleich heranziehen. Bei einer verbleibenden systematischen Lücke den Fragetext
  erwägen und die Änderung der Antwortmenge mit dem Auftraggeber klären, wenn sich die Frage dadurch wesentlich ändert.
- Gängige deutsche und lokale Namen, Originaltitel und Kurzformen pro Antwort erfassen. Mehrdeutige Kurzformen
  als Sammelbegriffe ergänzen. Bekanntheitsdaten dienen der Rangfolge. Geeignete Quellen belegen die Zugehörigkeit.
- Je Bestandsfrage den Status des Abgleichs festhalten: Quelle vollständig abgeglichen, konkrete Erweiterung oder
  Prüfung offen. Geänderte Fragen erhalten einen Steckbrief mit Abgrenzung und Grenzfällen. Neu gefundene Lücken
  mit einer Eingabe festhalten, damit sie nach der Änderung geprüft werden können.

## 7. Steckbrief-Vorlage (eine je Frage im Protokoll)

```markdown
### <key> – „<Fragetext>“
Status: neu | überarbeitet | abgeschaltet · Datum · Kategorie / Familie / Typ
- Kopf: A, B, C
- Mittelfeld: …
- Nische: …
- Jackpot: X – „Begründung“
- Menge: N Antworten · Quelle(n) · geschlossen/offen
- Seltenheit: Hauptquelle (+ zweite Quelle) · Gegenproben/Handkorrekturen mit Grund
- Begriffe: erklärte Wörter im Fragetext (Regel 3a) oder „keine“
- Grenzfälle: „Eingabe“ → Entscheidung (Grund) · …
- Sammelbegriffe: „Eingabe“ → Behandlung
- K1 ✓ … K8 ✓ (je ein Satz, nur bei Auffälligem ausführlich)
```

## 8. Entscheidungen

Entschieden am 29.11.2026 mit dem Neuaufbau des Katalogs (Auftrag „alle Fragen neu nach diesem System“):

| Nr. | Frage | Entscheidung / Umsetzung |
|---|---|---|
| E1 | Wortfragen („Nomen, das mit … beginnt“) | **abgeschaltet** – alle alten Fragen sind inaktiv, der neue Katalog enthält keine Wortfragen. |
| E2 | Kombi-Fragen auf Wissens-Pools | behalten (z. B. `f-land-s`, `f-hauptstadt-b`, `f-stadt-bad`); höchstens eine je Partie über die Familie. |
| E3 | Wikidata-Fragen ohne Prüfung (Sitcom) | **abgeschaltet**; alle Fragen sind neu und von Hand gelistet. |
| E5 | Flache Fragen (Euro-Geld) | **abgeschaltet**. |
| E6 | Richtgröße | Mindestens 20 Antworten (Build-Prüfung); die meisten Fragen haben 30–80. |
| E7 | Seltenheit ohne Spielerdaten | **umgesetzt**: `private.oiam_recalc` nutzt nur noch Vorab-Stufe bzw. Handkorrektur, keine tägliche Neuberechnung mehr (Migration `20261129100000_oiam_neuer_katalog.sql`). |
| E8 | Stufe „Zu clever“ | entfällt (entsteht nur aus Spielerdaten); die Stufe bleibt technisch erhalten, wird aber nicht mehr vergeben. |
| E9 | Schwellen Rangplatz → Stufe | 15 / 40 / 70 % (`DATA_CUTS` in `scripts/oiam/fragen/index.mjs`). |
| E4 | Sammelbegriffe (Regel 5a) | **umgesetzt**: „Zu ungenau – welche genau?“ nur für die feste Liste je Frage (`private.oiam_vague`), falsche Eingaben bleiben „Nichts gefunden“. |
| E10 | Neu messen | erledigt für alle Fragen (`npm run db:oiam-messen`), ohne Wikimedia-Token (Median der letzten 60 Tage). |

Noch offen:

| Nr. | Frage | Vorschlag |
|---|---|---|
| E11 | Ziel 500 Fragen | Stand 466 (129 Daily, 337 frei); auf Wunsch von Nico vorerst abgeschlossen. Die Daily hat seit 29.11.2026 nur noch 5 Fragen – der Pool reicht damit für 25 Tage; danach füllt die Daily mit freien Fragen auf. Vorschlag: mit dem Skill `oiam-fragen` laufend Daily-Fragen nachlegen. |

## 9. Ergänzungen aus dem Neuaufbau (29.11.2026)

- **Jackpot-Schwelle (K7):** Die One-in-a-Million-Antwort muss laut Messung in der hinteren Hälfte liegen (Rangplatz ≥ 50 %),
  sonst bricht der Build ab und es wird eine andere Antwort gewählt.
- **Messung je Antwort:** Wikipedia-Titel = Name, sonst `@Titel` am Zeilenende, Klammerzusätze (`wk`) oder Titelmuster
  (`wkPat`); ein Artikel zählt nur, wenn sein Titel zum Namen passt (keine Weiterleitung auf die ganze Serie). Teilen sich
  mehrere Antworten einen Artikel, misst er keine davon. Mehrdeutige Wörter bekommen kein Ngram (`#-` oder `@Titel (Zusatz)`).
- **Ngram-Rückfall bei Eigennamen:** Hat eine Antwort keinen passenden Wikipedia-Artikel, ordnet Google Books Ngram sie ein –
  aber höchstens bis „Selten“ (ohne eigenen Artikel kann eine Antwort nicht als naheliegend gelten).
- **Daily-Pool:** Fragen mit `pool: 'daily'` kommen nur in der Daily, jede genau einmal; vor ihrem Tag erscheinen sie
  nirgends, danach auch in Endlos und Räumen. Daily-Fragen dürfen keinem früheren Fragetext entsprechen
  (`scripts/oiam/fragen/alt-fragen.json`).
- **Steckbriefe** werden vom Build erzeugt: [OIAM_FRAGEN_KATALOG.md](OIAM_FRAGEN_KATALOG.md).
