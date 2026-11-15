# Deutsche Wordle-Wörter

`words.de.json` (Schema 2) enthält zwei getrennte Listen:

- **Erlaubte Ratewörter** (`allowed`, derzeit 9.774): alle gültigen deutschen Wortformen mit fünf Buchstaben,
  einschließlich gebeugter Formen und etablierter Anglizismen, die in deutschen Wörterbüchern stehen.
- **Lösungswörter** (`answers`, derzeit 1.370): geläufige, faire Grundformen nach den Kriterien unten.

## Quellen

| Quelle | Verwendung | Stand | Lizenz |
|---|---|---|---|
| [marekventur/spielwoerter](https://github.com/marekventur/spielwoerter) `wordlist_accepted.jsonl` (+ beschriebene Einträge aus `wordlist_rejected/uncertain.jsonl`) | Wortformen und Wörterbuchmetadaten (Wörterbuchquellen, Korpusbelege, Beschreibung) | Commit `65d717d611ddf8b3758bcab4db8bde02e42e6068`, 12.11.2026 | CC0-1.0 (`LICENSE-spielwoerter.txt`) |
| [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) `content/2018/de/de_50k.txt` | nur als Auswahlkriterium „geläufig“ (Rang unter den 50.000 häufigsten Wortformen in Untertiteln); die Liste selbst wird nicht ausgeliefert | Commit `525f9b560de45753a5ea01069454e72e9aa541c6` | Code MIT, Daten aus OpenSubtitles 2018 |

Definitionen werden nicht übernommen. Im Browser werden keine externen Listen abgefragt.

## Einheitliche Schreibweise

Für Auswahl, Eingabeprüfung und Auswertung gilt dieselbe Regel (`normalizeWord` in
`scripts/wordle-words-lib.mjs`, im Spiel `normalize` in `game.js`):

1. Großbuchstaben (deutsche Locale).
2. Ä → AE, Ö → OE, Ü → UE, ß → SS (wie in Kreuzworträtseln). Eine Umlaut-Taste auf der
   physischen Tastatur ergibt im Spiel also zwei Buchstaben (KÄSE → KAESE).
3. Danach genau fünf Zeichen A–Z.

Die frühere Regel Ä → A erzeugte Scheinwörter (HORER, KUCHE, ZWOLF) und ist entfallen.
**Lösungswörter enthalten nie Umlaute oder ß**; damit ist jede Lösung ohne Umschreibung eindeutig.

## Kriterien für Lösungswörter

Alle müssen erfüllt sein (`isAnswerCandidate`):

1. akzeptierter Eintrag der Quelle und Grundform (kein Verweis auf eine Grundform),
2. ursprüngliche Schreibweise nur a–z,
3. im deutschen Hunspell-Wörterbuch **und** mit Korpusbeleg in Wortschatz Leipzig,
4. mindestens zwei Wörterbuchquellen (`dict_source_count >= 2`),
5. unter den 50.000 häufigsten Wortformen der Häufigkeitsliste,
6. keine Markierung als veraltet, Eigenname, Abkürzung, vulgär, abwertend o. Ä.,
7. nicht in der redaktionellen Ausschlussliste.

Anglizismen sind zulässig, wenn sie diese deutschen Wörterbuchkriterien erfüllen (z. B. PARTY, HOBBY,
SPORT, HANDY). Rein englische Wörter ohne etablierte deutsche Verwendung sind als Lösung
ausgeschlossen (z. B. VOICE, FIGHT, FIRST).

Die redaktionelle Prüfung steht in `scripts/wordle-answer-review.mjs`:

- **Ausschlüsse** mit Grund (Beugungsform, Ausruf, Name, ungeeignet, englisch, selten);
  sie bleiben als Ratewort erlaubt, sofern sie im Wörterbuch stehen.
- **Aufnahmen**: geläufige Grundformen, deren Quellmetadaten nachweislich falsch sind
  (z. B. WOLKE als „veraltet“ markiert) oder die in Untertiteln selten vorkommen (z. B. BIRKE, AHORN).
  Die Wörterbuchkriterien 1–4 gelten auch für sie.

## Tagesreihenfolge

Die Lösungen werden einmal deterministisch gemischt; der Berliner Kalendertag bestimmt die Position.
In einem Zyklus von 1.370 Tagen wiederholt sich kein Wort. Am Umstellungstag (`transition`) bleibt das
zuvor gültige Tageswort erhalten; gespeicherte Spielstände behalten ihre Lösung (`sourceVersion: 2`).

## Auswertung doppelter Buchstaben

`score.js` wertet zuerst exakte Treffer (grün), danach die übrigen Buchstaben von links nach rechts (gelb) –
aber nur so oft, wie der Buchstabe im Lösungswort nach Abzug der grünen Treffer noch vorkommt; alle weiteren
Vorkommen sind grau. Beispiele stehen als Testfälle in `scripts/test-wordle-words.mjs`.

## Aktualisieren und prüfen

- `npm run words:wordle` lädt die Quellen neu (`--revision <sha>` pinnt einen Commit) und baut die Listen.
- `node scripts/update-wordle-words.mjs --cache .cache/wordle-sources/spielwoerter-full.json` baut offline aus dem Cache.
- `node scripts/update-wordle-words.mjs --check` prüft Form, Anzahl, Eindeutigkeit, Lösungsteilmenge,
  Ausschlussliste, Prüfsummen und Lizenztext (auch in `npm run ci:check`).
- `npm run test:wordle-words` prüft zusätzlich Normalisierung, Doppelbuchstaben, Lösungszyklus,
  Umstellungstag, Umlaut-Eingabe über die Tastatur und ältere Spielstände im Browser.
