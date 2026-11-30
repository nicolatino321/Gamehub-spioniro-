# One in a Million – Fragen-Protokoll

Jede neu erstellte, überarbeitete oder abgeschaltete Frage bekommt hier einen Steckbrief nach
[OIAM_FRAGEN_SYSTEM.md](OIAM_FRAGEN_SYSTEM.md), Abschnitt 7. Neueste Einträge oben.

---

## 30.11.2026 – Antwortabdeckung, klarere Fragetexte, Pilot für 500 neue Fragen

Auftrag: zu wenige plausible Antworten werden erkannt; manche Fragen unklar; 500 neue Fragen (Pilot 25).
Fortschritt und Paketplan: [OIAM_500_FORTSCHRITT.md](OIAM_500_FORTSCHRITT.md).

**Befund zum System.** Fragen, Antworten und Schreibweisen stehen in `scripts/oiam/fragen/paket-NN.mjs`; der Build
(`npm run db:oiam`) erzeugt `supabase/seed/oiam/catalog.json` und den Import `supabase/seed/oiam_questions.sql`
(Tabellen `oiam_answers`, `oiam_aliases`, `oiam_vague`). Punktwerte = Stufe je Antwort aus dem Rang der Bekanntheit
(System Abschnitt 4). „Babel“ kommt nur als Inhalt vor (Filmpark Babelsberg, Turmbau zu Babel), nicht als Werkzeug.
Der **Abgleich** (`private.oiam_match` = `logic.js`) ist solide: Normalisierung, Umlaut-Umschreibung, Sammelbegriffe,
Tippfehler-Vorschlag mit Bestätigung. Die Lücken lagen **im Datenbestand**: nur 1,32 Schreibweisen je Antwort; bei
4.830 Personen fehlte der Nachname („Schweiger“, „Goethe“ → „Nichts gefunden“); Mehrzahl kurzer Wörter („Kühe“) wurde
nicht erkannt, weil der Abgleich Schlüssel unter 4 Zeichen nicht unscharf vergleicht; regionale Namen (Karfiol,
Paradeiser, Geiß, Ribisel) und häufige Antworten fehlten („Ankara“ bei Städten in Asien, „Wind“ bei Wetter, „Politiker“
bei Berufen, Dutzende anerkannte Hunderassen).

**Änderungen am Build** (Regel 5b im System): automatische Schreibweisen für Nachnamen (`nn: true`, 46 Personenfragen),
Mehrzahl/Einzahl (alle Fragen vom Typ `sache`), weibliche Berufsformen (`fem: true`), Untertitel – jeweils nur, wenn
eindeutig. Ergebnis: 50.766 statt 34.030 Schreibweisen (1,85 je Antwort). Neuer Test `npm run test:oiam-antworten`
(239 typische Eingaben: Treffer, „Zu ungenau“, falsche Eingaben ohne Punkte).

**Alte Fragen überarbeitet (15 mit geänderten Antworten oder Text; dazu 46 Personenfragen mit Nachnamen):**

| Frage | Änderung | Grund |
|---|---|---|
| f-insel-welt | „große“ gestrichen, +33 Inseln | „groß“ war unklar; die Liste enthielt Bora Bora und Manhattan |
| f-fluss-welt | „großen“ gestrichen, +93 Flüsse; Jackpot → Schatt al-Arab | „groß“ unklar; Okavango laut Messung nicht selten (28 %) |
| f-stadt-asien | „Großstadt“ → „bekannte Stadt … (auch asiatischer Teil Russlands und der Türkei)“, +75 Städte | Kyoto, Lhasa zählten schon; Ankara, Mekka, Tiflis fehlten |
| f-wetter | „Wetterphänomen“ erklärt, +33 Antworten | Wind, Wolken, Frost, Sonnenschein wurden abgelehnt |
| f-gas | „Stoff, der bei Zimmertemperatur ein Gas ist“, +13 Antworten, Formeln als Schreibweise | Grenze stand nur im Steckbrief; CO2, Luft fehlten |
| f-sportart-olympia-sommer | Jahr und Ort ausdrücklich, +45 Disziplinen | Disziplinen zählten laut Steckbrief, standen aber nicht in der Liste |
| f-obst, f-gemuese | regionale Namen, +15 / +14 Antworten | Karfiol, Paradeiser, Ribisel, Clementine, Spitzkohl fehlten |
| f-land-europa | Kasachstan zählt; Schottland/Wales/Nordirland → Vereinigtes Königreich; BRD | Kasachstan wie Russland/Türkei teilweise in Europa – vorher widersprüchlich |
| f-hunderasse | +40 FCI-Rassen, Größenvarianten des Spitzes | Corgi, Malinois, Irischer Wolfshund fehlten |
| f-tier-bauernhof | Geschlechtsnamen als Schreibweise, Küken | Sau, Henne, Geiß, Widder wurden abgelehnt |
| f-kaesesorte, f-gewuerz | +16 / +12 Antworten, Schreibweisen | Quark/Topfen, Cambozola, Kresse, „Senf“ fehlten |
| f-beruf | +86 Berufe, weibliche Formen automatisch | offene Alltagsmenge (K5) hatte nur 68 Antworten; „Schneider“ wurde als „Schreiner“ vorgeschlagen |
| f-instrument | +38 Antworten | Flügel, Drums, Becken, Maultrommel fehlten |

Grenzfälle dieser Durchsicht: „Hase“ → Kaninchen (Stallhase); „Bock“ → zu ungenau (Ziege oder Schaf); „Quark“ zählt
als Käse (lebensmittelrechtlich Frischkäse), „Obazda“ nicht; „Senf“ → Senfkörner; „Sturmflut“, „Lawine“ zählen nicht als
Wetter; „Mosel“ zählt nicht (fließt durch Deutschland); „Informatiker“ → Programmierer; Tippfehler-Vorschläge
„Baseball“ → „Basketball?“ und „Bukarest“ → „Budapest?“ bleiben (nur nach Bestätigung, Abgleich unverändert).

**Pilot: 25 neue Fragen** (`paket-76.mjs`, `paket-77.mjs`), Steckbriefe im Katalog. 23 spielbereit, davon 7 im
Daily-Pool (Udo Jürgens, Asterix, Rhein, Alpenpässe, Hackfleisch, Handys, Spielzeug). Zwei als
**Entwurf** (`off`, nicht im Import): `f-gemaelde-van-gogh` (31 % ohne Messwert), `f-vitamin-mineral` (Wikipedia/Ngram
messen bei „Kupfer“, „Eisen“ das Metall, nicht den Nährstoff). Jackpots nach der Messung getauscht, wo die gedachte
Antwort laut Daten bekannt war: Komm, lieber Mai → Ein musikalischer Spaß; Kaffeekantate → Bauernkantate; Todesmarsch →
Die Augen des Drachen; Immer Ärger mit Harry → Das Rettungsboot; Lieb Vaterland → Warum nur, warum?; Bonames →
Riederwald; Lauingen → Mohács; Kaelble → Büssing; Anker-Steinbaukasten → Tipp-Kick.
Messfehler korrigiert: Wikipedia zählt Sinfonien als „40. Sinfonie (Mozart)“; „Matthäus-Passion“ und
„Weihnachtsoratorium“ ohne Zusatz sind Sammelartikel (→ „(J. S. Bach)“ bzw. „(Bach)“); Stephen Kings „Misery“ heißt auf
Deutsch „Sie“, „Blaze“ heißt „Qual“, „Stay Hungry“ heißt „Mr. Universum“. Verworfen beim Schreiben: unsichere Zeilen
(Filmtitel, die nicht von Spencer/Hill sind; Asterix-Kinofilme; Udo-Jürgens-Titel ohne Beleg).

**Nicht geprüft werden konnte:** echte nicht erkannte Spielereingaben (`private.oiam_unknown`, Prüfliste) – sie liegen
auf dem Pi. Nicht eingespielt und nicht veröffentlicht.

## 29.11.2026 – Auffüllen: 109 weitere Fragen, Daily mit 5 Fragen

- **109 neue Fragen** in `paket-51.mjs` … `paket-75.mjs` (Stand gesamt: 466). Davon **29 neu im Daily-Pool**
  (Pakete 51–57: Salat, Sandwich, Frühstück, Streetfood, Spanien/Portugal, Teesorte, Weihnachtsmarkt, Haustier, Hobby,
  Badezimmer, Brauch, Fitnessübung, Körperteil, Erfindung, Animationsfilm, Kindersendung, Buchreihe, Musikfestival,
  Museum, Naturwunder, Dialekt, Sehenswürdigkeiten Italien/Spanien/Asien/Hamburg, Gartentier, ausgestorbene Tiere,
  Wüstentiere, Wildkatzen) – alle mit neuen Fragetexten. 80 für Endlos und Räume (Länderküchen, Städte, Filme nach
  Genre und Jahrzehnt, Kunst, Literatur, Musik, Sport, Geschichte, Technik, Alltag, Geografie).
- **Ziel 500 nicht ganz erreicht:** Nico hat das Auffüllen nach Paket 75 beendet (E11).
- **Endlos ebenfalls 5 statt 7 Fragen** (Wunsch von Nico, `private.oiam_settings`). **Daily jetzt 5 statt 7 Fragen** (Wunsch von Nico): `private.oiam_daily_for` stellt nur noch 5 Fragen zusammen;
  bereits festgelegte Tage bleiben unverändert. Der Daily-Pool (129) reicht damit für 25 Tage.
- **Jackpots** wurden zuerst nach Wissen gewählt und nach der Messung geprüft (muss in der seltenen Hälfte liegen);
  wo das nicht stimmte, wurde eine gemessen seltenere Antwort gewählt – siehe Steckbriefe im Katalog.
- Weitere Wörter in `KEIN_SAMMELBEGRIFF`: „Wolf“, „Tiger“ (ausgestorbene Tiere – leben noch), „Welt“ (Horror/Science-
  Fiction), „Paris“, „Deutsche“ (Motorsport), „Budapest“, „Prager“ (Sehenswürdigkeiten Prag/Budapest).

## 29.11.2026 – „Zu ungenau“ für Sammelbegriffe (Regel 5a, Entscheidung E4)

Auftrag von Nico: Passt eine Eingabe zu mehreren Antworten, soll „Zu ungenau“ erscheinen – aber nie bei einer komplett
falschen Antwort. Umsetzung: feste Liste je Frage (`private.oiam_vague`), automatisch aus den Antwortlisten plus den in den
Steckbriefen genannten Begriffen. Durchgesehen wurde die erzeugte Liste aller Fragen; herausgenommen (`KEIN_SAMMELBEGRIFF`),
weil das Wort für sich eine falsche Antwort ist:

| Frage | Wort | Grund |
|---|---|---|
| f-stadt-ost | Oder | Fluss (aus „Frankfurt (Oder)“, „Schwedt/Oder“) |
| f-grossstadt-de, f-stadt-suedwest | Main, Rhein | Flüsse (Frankfurt am Main, Ludwigshafen am Rhein) |
| f-kanal | Elbe, Rhein | Flüsse, keine Kanäle |
| f-bibel-figur | Nazareth | Ort, keine Figur |
| f-stadt-bayern | Oberpfalz | Regierungsbezirk, keine Stadt |
| f-insel-welt | Island | Frage fragt nach Inseln **außerhalb** Europas |
| f-nationalpark-welt | Afrika, Kanada | Kontinent/Land, kein Nationalpark |
| f-landschaft-de | Schweiz | Land; gemeint wären Sächsische/Fränkische Schweiz |

Beispiele, die „Zu ungenau“ ergeben: „Borussia“, „1. FC“, „VfB“ (Bundesliga), „Bad“ (Stadt mit Bad), „Terrier“,
„Retriever“ (Hunderassen), „Hai“, „Spinne“ (Tiere Australiens), „Adler“ (Greifvögel), „Thomas“, „Mann“ (Schriftsteller).
Kein „Zu ungenau“: „Real Madrid“ (Bundesliga), „Katze“ (Hunderasse), „Berlin“ (Stadt mit Bad) – dort steht „Nichts gefunden“.

## 29.11.2026 – Neuaufbau des Katalogs

- **Alle bisherigen Fragen abgeschaltet** (Wikidata-, Wort- und kuratierte Fragen; inaktiv, Statistik bleibt).
- **357 neue Fragen** in `scripts/oiam/fragen/paket-01.mjs` … `paket-50.mjs`: 100 im Daily-Pool (Pakete 01–15, alle mit
  neuen Fragetexten), 257 für Endlos und Räume. Steckbriefe mit Kopf, Mittelfeld, Nische, Jackpot, Stufenverteilung,
  Quellen und Grenzfällen: [OIAM_FRAGEN_KATALOG.md](OIAM_FRAGEN_KATALOG.md) (vom Build erzeugt).
- **Seltenheit gemessen** für alle Antworten (Wikipedia-Aufrufe, Google Books Ngram). Auffällige Messfehler von Hand
  korrigiert statt umsortiert: „Kalifornien“ und „Brasilien“ (Ortsteile von Schönberg) zeigten auf die Länder, „Pescara“
  auf die Stadt statt die Rennstrecke, „Granatsplitter“ auf Munition → als „kein Artikel“ markiert. Filmreihen messen über
  den ersten Film (Rambo, Terminator, Matrix …).
- **Jackpots getauscht**, wo die Daten die gedachte Antwort als bekannt ausweisen (Beispiele: Freizeitpark „Wunderland
  Kalkar“ → „Steinwasen-Park“, Kinderlied-Jackpot bleibt „Spannenlanger Hansel“, Weihnachtslied „Es wird scho glei dumpa“ →
  „Wir sagen euch an den lieben Advent“, Modemarke „Trigema“ → „Seidensticker“, Schokoriegel „Raider“ → „3 Musketiere“).
- **Bewusst nicht aufgenommen** (verworfen): Figurenfragen ohne messbare Artikel (SpongeBob, Asterix), Winterschlaf-Tiere
  (Grenze Winterschlaf/Winterstarre unscharf, K4), Kartoffelsorten (K3), Kfz-Kennzeichen (nicht messbar), Hobbys (K1).
- **Normalisierung beachtet:** Sonderzeichen werden beim Abgleich entfernt – „C++“/„C#“ zählen als „C“, „Die drei !!!“ heißt
  in der Liste „Die drei Ausrufezeichen“ (sonst gleich „Die drei ???“).

## 28.11.2026 – Befunde aus dem Spiel (Screenshots von Nico)

Gespielt wurde der Stand auf dem Pi (älterer Seed vor der Klarheits-Durchsicht – daher „Kinofilm des Marvel Cinematic
Universe (bis 2025)“ statt des heutigen Fragetexts).

### sitcom – „Nenne eine Sitcom“
Status: Befund, Abschaltung vorgeschlagen · Wikidata-Frage · kultur / serie / name
- Eingabe „stand up“ → *Nichts gefunden*: **richtig abgelehnt** – Stand-up ist eine Comedy-Form, keine Sitcom.
- Die Frage ist trotzdem kaputt:
  - **K8 unklarer Begriff (Hauptproblem, Hinweis von Nico):** Nicht jeder weiß, was eine Sitcom ist – der Spieler rät,
    was gemeint ist. Mindestens Erklärung nach Regel 3a nötig: „Nenne eine Sitcom (lustige Serie mit kurzen Folgen,
    oft mit Lachern vom Publikum)“.
  - **K5 Liste unvollständig:** Wikidata liefert nur 52 Serien. Es fehlen u. a. *Stromberg*, *Pastewka*,
    *Hör mal, wer da hämmert*. Wer sie nennt, wird abgelehnt.
  - **Seltenheit falsch:** sortiert nach weltweiten Sitelinks (nach System Abschnitt 4 nicht mehr zulässig). *King of Queens*, *Die Nanny*, *Full House* stehen auf
    „One in a Million“, *Young Sheldon* und *Eine schrecklich nette Familie* auf „Tiefgang“, die mexikanische Serie
    *El Chavo del Ocho* darüber.
  - **K4 Grenze unscharf:** Ist eine Mockumentary (*Stromberg*, *The Office*) eine Sitcom? Zeichentrick (*Die Simpsons*)?
- Vorschlag: abschalten; bei Bedarf als kuratierte Frage neu bauen – mit erklärtem Begriff, festem Rahmen,
  vollständiger Liste und Seltenheit aus deutschen Wikipedia-Aufrufen.

### k-sprachen-indien – „Nenne eine der 22 in der indischen Verfassung anerkannten Sprachen“
Status: bereits abgeschaltet (Klarheits-Durchsicht 28.11.2026), aber auf dem Pi noch aktiv
- Eingabe „–“ (nichts) → typisches Zeichen für **K3 zu speziell**: Außer Hindi kennt kaum jemand drei Antworten.
- Erledigt sich mit dem Einspielen des neuen Seeds auf dem Pi.

### k-euro-geld – „Nenne eine Euro-Münze oder einen Euro-Schein (Nennwert)“
Status: Befund, Abschaltung vorgeschlagen · alltag / k-geld / name
- Eingabe „500 Euro“ → *Selten* (+600 m): technisch korrekt gewertet.
- **K2 flach:** 15 Antworten, die jeder kennt. Ob jemand 200 Euro oder 2 Cent tippt, ist Zufall, kein Wissen.
  Der Jackpot „200 Euro“ ist deshalb kein Aha-Moment (**K7**).
- Vorschlag: abschalten.

### k-mcu – „Nenne einen Marvel-Film aus dem Marvel Cinematic Universe“
Status: Befund, Frage selbst gut · kultur / k-filmreihe / name
- Eingabe „spiderman“ → *Nichts gefunden*. Grund: Es gibt keinen MCU-Film, der nur „Spider-Man“ heißt; die Liste kennt
  *Spider-Man: Homecoming*, *Far From Home*, *No Way Home* (Alias „spiderman“ wäre mehrdeutig, der Tippfehler-Abgleich
  findet keinen eindeutigen Treffer).
- Das ist ein **Sammelbegriff** (System, Regel 5a): Der Spieler weiß etwas Richtiges, die Rückmeldung „Nichts gefunden“
  wirkt aber wie ein Fehler des Spiels. Vorschlag E4: Hinweis „Zu ungenau – welcher genau?“.
- Frage behalten; Sammelbegriffe „Spiderman“, „Avengers“ (ist heute Alias von *The Avengers*), „Captain America“,
  „Guardians“ im Steckbrief entscheiden.

### wort-* – 95 Wortfragen („Nenne ein Nomen, das mit … beginnt / auf … endet / … enthält“)
Status: Befund, Abschaltung vorgeschlagen (Entscheidung E1)
- **K1 uferlos:** z. B. „Nomen mit Sch“ hat 3.066 Antworten im Katalog, in Wirklichkeit unbegrenzt viele. Ein seltenes
  Wort zu tippen ist kein Wissen; die Seltenheit kommt aus einer Worthäufigkeitsliste, nicht aus dem, was Spieler wissen.
