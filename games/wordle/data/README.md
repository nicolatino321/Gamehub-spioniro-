# Deutsche Wordle-Wörter

Quelle: [marekventur/spielwoerter](https://github.com/marekventur/spielwoerter),
`wordlist_accepted.jsonl`, Stand 12. November 2026, Commit
`65d717d611ddf8b3758bcab4db8bde02e42e6068`.
Die Quelle umfasst zu diesem Stand 239.188 akzeptierte Einträge. Die Wortformen
stehen laut Projekt unter CC0-1.0; der vollständige Lizenztext liegt in
`LICENSE-spielwoerter.txt`. Definitionen werden nicht übernommen.

`words.de.json` enthält 10.497 gültige Eingabewörter und 2.203 mögliche Lösungen.
Zum Vergleich: Die zuvor eingebundenen deutschen Listen lieferten nach der
damaligen Filterung 2.420 Eingabewörter und 804 Lösungen.

## Auswahl

- Grundlage sind ausschließlich die akzeptierten Einträge der Quelle.
- Großschreibung, Ä/Ö/Ü → A/O/U und ß → SS; anschließend genau fünf Zeichen A–Z.
- Als Eingabe sind auch gebeugte Formen erlaubt. Zusätzlich gilt die Umlaut-Schreibweise
  Ä/Ö/Ü → AE/OE/UE (z. B. KÄSE → KAESE, MÜDE → MUEDE) als Eingabe; sie ist nie Lösung.
  Dubletten werden entfernt.
- Zusätzliche Eingaben (nie Lösungen): Einträge aus `wordlist_rejected.jsonl` und
  `wordlist_uncertain.jsonl` der Quelle, sofern sie eine Beschreibung haben und diese nicht auf
  Eigennamen, Abkürzungen, Orte, Symbole oder Schimpfwörter hinweist (Filter `isExtraUsable` in
  `scripts/wordle-words-lib.mjs`). Die Quelle ist an Scrabble-Regeln ausgerichtet; für Wordle-Eingaben
  ist die Annahme bewusst großzügiger (Fachwörter, regionale Wörter, Beugungsformen).
- Lösungen sind Grundformen ohne `base`, mit mindestens zwei Wörterbuchquellen
  (`dict_source_count >= 2`) und einem Korpusbeleg aus `wortschatz`.
  Beschreibungen mit „veraltet“, „archaisch“, „Eigenname“ oder „Abkürzung“
  sowie diskriminierend, beleidigend oder vulgär markierte Begriffe werden
  für die Lösungsauswahl ausgeschlossen; zusätzlich ist BIMBO ausgeschlossen.
  Diese Metadatenfilter ersetzen
  keine vollständige redaktionelle Prüfung der Wörter.
- Die Lösungen werden einmal deterministisch gemischt. Der Berliner Kalendertag
  bestimmt die Position im veröffentlichten Pool. In einem vollständigen Zyklus
  von 2.203 Tagen wiederholt sich kein Wort. Freies Spiel nutzt denselben Pool.

Für den Umstieg am 12. November 2026 bleibt das vorherige Tageswort `KAESE`
erhalten. Es ist als zusätzliches Kompatibilitätswort in den Eingaben enthalten.
Bereits gespeicherte Tagesstände behalten ihre Lösung und Versuche, auch wenn
die alte Lösung im neuen Korpus fehlt. Der gespeicherte Stand verwendet deshalb
weiterhin `sourceVersion: 2`. Alte englische Daten werden nicht mehr geladen
oder synchronisiert; das Sprachmenü entfällt.

## Aktualisieren und prüfen

`npm run words:wordle` lädt den aktuellsten Commit von GitHub, pinnt ihn in den
Metadaten und erstellt den lokalen Datenbestand. Das zu diesem Zeitpunkt gültige
Tageswort wird als Übergang erhalten. Änderungen an JSON, Lizenz und Wortanzahl
gemeinsam prüfen und veröffentlichen; auf allen Geräten gilt derselbe Stand der
Website. Im Browser werden keine externen Wortlisten angefragt.

`node scripts/update-wordle-words.mjs --check` prüft offline Form, Anzahl,
Eindeutigkeit, Lösungsteilmenge, SHA-256-Prüfsummen und vorhandenen Lizenztext.
`npm run test:wordle-words` prüft zusätzlich den Lösungszyklus, den Umstieg,
das deutschsprachige Spiel und die Fortsetzung älterer gespeicherter Lösungen.
Die Integritätsprüfung läuft auch in `npm run ci:check`.
