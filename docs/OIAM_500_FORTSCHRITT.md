# One in a Million – Ausbau um 500 Fragen: Fortschritt

Arbeitsstand für den Auftrag vom 30.11.2026 („Antwortabdeckung verbessern, Fragen klarer machen, 500 neue Fragen“).
Diese Datei ist der **Wiedereinstieg nach einem Limit**: Wer weitermacht, liest sie zuerst, arbeitet das nächste offene
Paket ab und trägt es unten ein. Regeln: [OIAM_FRAGEN_SYSTEM.md](OIAM_FRAGEN_SYSTEM.md) · Protokoll:
[OIAM_FRAGEN_PROTOKOLL.md](OIAM_FRAGEN_PROTOKOLL.md) · Steckbriefe (vom Build erzeugt): [OIAM_FRAGEN_KATALOG.md](OIAM_FRAGEN_KATALOG.md).

## Annahmen

- **Sprache und Zielregion:** Deutsch, Deutschland (aus dem Projekt übernommen: Fragetexte, deutsche Wikipedia,
  Google Books Ngram „Deutsch“). Österreichische und Schweizer Begriffe gelten als Schreibweisen.
- **Was „selten“ bedeutet:** Rang der Antwort innerhalb ihrer Frage nach Bekanntheit in Deutschland
  (System Abschnitt 4). Spielerantworten fließen nicht ein.
- **Messgrößen je Frage** (stehen im Steckbrief jeder Frage in OIAM_FRAGEN_KATALOG.md):
  - Wikipedia-Aufrufe: de.wikipedia.org, Median der Tagesaufrufe der letzten 60 Tage vor der Messung
    (MediaWiki-API `prop=pageviews`), Weiterleitungen aufgelöst, Begriffsklärungen ausgeschlossen. Messbegriff = der
    Artikeltitel je Antwort (Spalte „Quelle“ im Steckbrief).
  - Google Books Ngram: Korpus de-2019, ohne Groß-/Kleinschreibung, Mittel 2010–2019 (nur Fragen vom Typ „sache“).
  - Messdatum: `supabase/seed/oiam/messung.json` → Feld `stand`.
  - Keine Doppelzählung: Ein Artikel misst nur eine Antwort (geteilte Artikel und Weiterleitungen auf etwas Größeres
    zählen als „kein Wert“, `related()` in `scripts/oiam/fragen/index.mjs`).
- **Nicht genutzt** (Zugang fehlt, siehe Bericht): Google Ads Keyword Planner (braucht ein Google-Ads-Konto; ohne laufende
  Kampagnen nur Spannen wie „1.000–10.000“), Google Trends (keine offizielle Massenabfrage; nach System nur Stichproben).
- **Antworten ohne Messwert** zählen nach System Regel 4.5 als selten. Eine Frage gilt als **spielbereit**, wenn der
  Build grün ist (Jackpot laut Messung in der seltenen Hälfte, keine Kollisionen) und höchstens 25 % der Antworten
  ohne Messwert sind; sonst bleibt sie mit `off: 'Entwurf: …'` aus dem Import.

## Schritte

| Schritt | Stand |
|---|---|
| 1. System untersucht | erledigt – siehe Bericht im Protokoll (Abschnitt 30.11.2026) |
| 2. Antwortabdeckung (Abgleich/Daten) | 489 Bestandsfragen technisch geprüft, 177 inhaltlich geändert. Offene Quellenabgleiche je Frage in der [Antwortabdeckung](OIAM_ANTWORTABDECKUNG.md) |
| 3. Fragetexte geschärft | Begrenzte Mengen mit Quelle und Stichtag präzisiert. Umfang offener Mengen ist weiterhin eine redaktionelle Entscheidung |
| 4. Pilot 25 neue Fragen | erledigt 30.11.2026: Pakete 76–77, 23 spielbereit, 2 Entwurf (van Gogh, Vitamine) |
| 5. Weitere 475 Fragen | 15 in Paketen 78–79 ergänzt, 460 offen. Nächstes Paket: **80** |

### Stand der Zählung (nach jedem Paket aktualisieren)

| | Anzahl |
|---|---|
| Neue Fragen geschrieben | 62 von 500 |
| davon spielbereit (im Import) | 60 |
| davon Entwurf (`off: 'Entwurf …'`, braucht Daten) | 2 – f-gemaelde-van-gogh, f-vitamin-mineral |
| Alte Fragen überarbeitet | 177 im ersten Bestandsabgleich und 35 im zweiten Ausbau vom 01.12.2026. Details im Protokoll. |
| Katalog gesamt | 526 Fragen, 160 im Daily-Pool, 82.630 Antworten, 149.362 Antwortschlüssel |

### Aufwand aus dem Pilot

- 25 Fragen ≈ 1.200 Antwortzeilen; beim Gegenlesen wurden rund 5 % der Zeilen als unsicher oder falsch entfernt
  (Gegenlesen ist Pflicht, nicht optional).
- Messung: 3 Läufe `db:oiam-messen` (je 2–5 Minuten), weil die Messung nur 6 Titelkandidaten je Lauf probiert.
- Häufigster Messfehler: Wikipedia-Titel mit anderem Muster („40. Sinfonie (Mozart)“), Sammelartikel ohne Zusatz
  („Matthäus-Passion“), deutsche Verlagstitel („Sie“ statt „Misery“). Vor dem Schreiben die Titelmuster der Liste prüfen.
- Jackpots: 9 von 25 mussten nach der Messung getauscht werden → Jackpot erst nach der Messung festlegen.
- Hochrechnung: 475 Fragen ≈ 38 Pakete à 12–13 Fragen; 3–4 Pakete je Arbeitssitzung → 10–13 Sitzungen.

## Paketplan für die neuen Fragen

Paketgröße nach dem Pilot: **12–13 Fragen je Datei** (eine Datei ≈ 500–600 Antwortzeilen; passt mit Messung, Build und
Korrektur in eine Arbeitssitzung). Nach jedem Paket: `npm run db:oiam-messen`, `npm run db:oiam`, Jackpots nach
Messung prüfen, `npm run test:oiam-antworten`, Eintrag hier.

| Paket | Inhalt | Fragen | Stand |
|---|---|---|---|
| 76 | Werke: Mozart, Bach, Beethoven, Stephen King, Hitchcock, DiCaprio, Schwarzenegger, Michael Jackson, Udo Jürgens, van Gogh (Entwurf), Asterix, Spencer/Hill | 12 | Pilot, fertig |
| 77 | Bibel-Bücher, Frankfurt, Bodensee, Rhein, Donau, Alpenpässe, Hackfleisch, Vitamine (Entwurf), Lkw, Kameras, Handys, Spielzeug, Karl May | 13 | Pilot, fertig |
| 78 | Physik, Chemie, Medizin, Literatur, Frieden, Wirtschaft | 6 | lokal spielbereit |
| 79 | Grand-Slam-Einzel, Formel-1-Weltmeister, US-Nationalparks, NATO, Champions League, Eurovision | 9 | lokal spielbereit |
| 80 ff. | siehe Themenvorrat | je 12–13 | offen |

### Themenvorrat (noch nicht vergeben; vor Verwendung auf Dubletten prüfen – der Build meldet Jaccard ≥ 0,8)

Musik/Film: Eurovision-Siegertitel · Lieder von ABBA (ohne Queen) · Lieder der Toten Hosen/Ärzte · Lieder von Herbert
Grönemeyer · Filme mit Heinz Rühmann · Filme von Steven Spielberg (existiert, nicht nehmen) · Filme mit Meryl Streep ·
Filme mit Jackie Chan · Filme von Disney-Realfilm · Tatort-Städte (Stichtag nötig) · Musicals von Andrew Lloyd Webber ·
Opern von Verdi/Wagner · Werke von Tschaikowsky · Bond-Bösewichte · Figuren aus „Die Sendung mit der Maus“ (Messung schwierig)
Literatur: Romane von Agatha Christie · Werke von Kafka/Thomas Mann · Bücher von Erich Kästner · Figuren aus Grimms
Märchen (Teil existiert) · Bücher von Cornelia Funke · Figuren bei Shakespeare
Geografie: Städte an der Elbe · Städte an der Mosel/Main/Neckar · Orte im Harz · Orte im Schwarzwald · Inseln der
Kanaren/Balearen (zu flach? prüfen) · Stadtteile von Stuttgart, Dresden, Leipzig, Düsseldorf · Bezirke von Zürich ·
Seen in Bayern · Berge in Deutschland · Täler in den Alpen · Halbinseln Europas · Pässe in den Pyrenäen (K3 prüfen)
Essen: Gerichte mit Kartoffeln (existiert) → Gerichte mit Reis (existiert) → Gerichte mit Nudeln aus Deutschland ·
Brötchen-Namen regional · Plätzchen (existiert) · Biersorten (existiert) → Weinsorten Weißwein · Würste aus Bayern ·
Kuchen aus Österreich · Gerichte mit Spargel · Gerichte mit Kohl · Soßen (existiert)
Wissen/Natur: Knochen (existiert) → Muskeln (existiert) → Hormone · Viren und Bakterien als Krankheitserreger ·
Sternbilder (existiert) → Sterne (existiert) → Kometen · Mineralien/Edelsteine (existiert) · Vogelarten Afrikas ·
Fische im Aquarium · Kakteen und Sukkulenten · Pilze giftig · Bäume im Park (existiert) · Rosen-Sorten (K3?)
Technik/Marken: Fahrradmarken · Traktormarken · Motorradmodelle · Flugzeugtypen von Airbus/Boeing · Kaffeemaschinen-Marken ·
Werkzeugmarken · Getränkemarken Mineralwasser · Biermarken Österreich/Schweiz · Zigarettenmarken (nicht nehmen) ·
Automodelle von BMW/Mercedes/Opel · Spielkonsolen (existiert teilweise) · Brettspiele (existiert)
Sport: Fußballvereine 2. Bundesliga (Stichtag) · Olympische Wintersportorte · Tennisturniere · Golfplätze · Radrennen ·
Leichtathletik-Disziplinen (existiert) · Kampfsportarten (existiert) · Schachbegriffe (K1?)
Geschichte: Römische Provinzen · Deutsche Kaiser und Könige · Schlachten im Mittelalter · Erfindungen (existiert) ·
Pharaonen (existiert) · Burgen in Österreich · Hansestädte · Ritterorden · Revolutionen

## Alte Fragen: überarbeitet

Siehe Protokoll (Abschnitt 30.11.2026). Die Stichprobe umfasst Fragetexte mit unklarer Messgröße („groß“, „Großstadt“,
„Wetterphänomen“, „Gas“, Olympia-Bezugsjahr) und Fragen mit lückenhaften Antwortlisten.

## Offen / braucht Zugang

- Echte Spielerantworten, die nicht erkannt wurden, liegen in `private.oiam_unknown` und `oiam_review_list` auf dem Pi;
  von hier aus nicht lesbar (Supabase-Verbindung nicht freigegeben). Ein Export (CSV) würde die Nacharbeit gezielt machen.
- Google Ads Keyword Planner: Konto mit Zugriff nötig; Google Trends: nur von Hand, Stichproben.
