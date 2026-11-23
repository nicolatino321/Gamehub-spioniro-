# Spioniro Rush – überarbeiteter Auftrag (Feinschliff, Stand 22.11.2026)

Ziel: Das Spiel soll sich wie ein guter Endlosläufer mit drei Gleisen anfühlen – eigene Welt, eigene Figuren, keine fremden Assets.
Gemeint sind Spielgefühl und Streckenaufbau des Genres, nicht ein Nachbau eines bestimmten Spiels.

## Muss (vom Nutzer gewünscht)

1. **Seiten geschlossen:** Links und rechts der Gleise nie freie Sicht auf die Ferne; durchgehende Häuserfronten bzw. Wände in jeder Welt.
2. **Balken/Schranken:** Entweder unten durchrutschen oder – mit gutem Timing – obendrauf springen und von dort weiter (z. B. auf einen Waggon).
   Dass man oben landet, darf selten sein, ist aber nicht ausgeschlossen. Unterrutschen bleibt immer möglich.
3. **Sprunghöhe:** bleibt 1,5 m. Höhere Ebenen (Waggondächer) erreicht man über Rampen.
4. **Strecke wie im Genre:**
   - Waggonreihen stehen oft nebeneinander, meist mit Rampe davor und Münzspur aufs Dach.
   - Hindernisse in klaren Gruppen (Reihen, Slalom, Balken, Gegenzüge), nicht zufällig verstreut.
   - Weniger Leerlauf: lange Münzlinien, auch über Rampen, Dächer und in den Pausen.
   - Waggons und Gegenzüge sehen stimmig aus (keine Lücken zwischen aneinandergereihten Waggons).
5. **Immer fair:** Jeder Abschnitt bleibt aus jeder Spur schaffbar (Löser-Prüfung, `npm run test:rush`).

## Offen / bitte beobachten

- Zugmodelle (Gegenzug) könnten noch näher am Genre sein (Front, Lichter, Farben) – gern Bild oder Welt nennen.
- Echtgerätetest (iPhone/Android): Tempo, Wischgefühl, Kamera, Ton.

## So beschreibst du Änderungen am besten

„Welt/Stelle – was siehst du – was soll stattdessen sein“, z. B. „Stadt, bei der Schranke sieht man links an den Häusern vorbei →
Wand soll durchgehen“. Ein Screenshot hilft. Wenn etwas unklar ist, fragt Claude nach, bevor er umbaut.
