---
name: fermi-fragen
description: Erstelle oder überarbeite Fermi-Schätzfragen für Quizspiele und Fragenbanken, jeweils mit geschätzter Zahlenantwort, Einheit, offengelegten Annahmen und nachvollziehbarem Rechenweg. Nutze den Allen-AI-Fermi-Datensatz als Aufgabenreferenz und richte das Ausgabeformat ausschließlich nach dem aktuellen Nutzerprompt aus.
---

# Fermi-Schätzfragen erstellen

Für „One in a Million“ gilt im Spioniro-Repository der separate Skill [oiam-fragen](../oiam-fragen/SKILL.md). Er behandelt Fragen mit vielen gültigen Antworten und deren Schreibweisen.

## Ziel

Erstelle unterhaltsame, verständliche Schätzfragen nach dem Fermi-Prinzip: Eine zunächst schwer greifbare Größe lässt sich durch wenige plausible Teilgrößen überschlagen. Liefere zu jeder Frage eine begründete geschätzte Antwort und einen kurzen, nachrechenbaren Lösungsweg. Die Fragen sollen sich für eine Webseite oder eine fortlaufend ergänzte Fragenbank eignen.

Diese Anweisungen sind eigenständig als Arbeitsanweisung nutzbar. Sie setzen weder eine bestimmte App noch eine API, Datenbank oder Programmiersprache voraus.

## Ausgabeformat aus dem aktuellen Prompt übernehmen

- Dieser Skill definiert **kein festes Ausgabeformat**, keine festen Feldnamen und keine feste Reihenfolge.
- Übernimm das vom Nutzer angegebene Schema, Beispiel oder Format einschließlich Sprache, Feldnamen, Datentypen, Reihenfolge und Regeln für zusätzliche Inhalte. Das kann beispielsweise JSON, eine Tabelle, CSV oder Fließtext sein.
- Ordne Frage, Zahlenantwort, Einheit, Annahmen und Rechenweg den passenden vorgegebenen Feldern zu. Erfinde keine zusätzlichen Felder, wenn das Schema geschlossen ist.
- Ist ausschließlich ein maschinenlesbares Format verlangt, gib nur dieses Format aus: keine Einleitung, keine Markdown-Codezäune und keine Nachbemerkung.
- Fehlt eine Formatvorgabe, liefere die Inhalte in einer einfachen lesbaren Darstellung. Mache daraus keinen dauerhaften Formatstandard und frage nicht allein wegen des fehlenden Formats nach.
- Verlangt ein geschlossenes Schema keinen Platz für Antwort oder Rechenweg, obwohl beides gefordert ist, kläre diesen konkreten Widerspruch mit einer kurzen Frage. Ändere das Schema nicht eigenmächtig.

## Auftrag eingrenzen

Übernimm Anzahl, Themen, Zielgruppe, Schwierigkeit, Sprache, regionale Bezüge und Ausschlüsse aus dem Prompt. Ohne weitere Vorgaben erstelle drei unterschiedliche Fragen auf Deutsch für ein allgemeines Publikum mit metrischen Einheiten. Bereits vorhandene Fragen und frühere Ausgaben dienen, soweit verfügbar, zur Vermeidung von Wiederholungen. Behaupte keine Kenntnis einer nicht vorliegenden Fragenbank.

## Allen AI als Referenz nutzen

Grundlage ist das Repository [allenai/fermi](https://github.com/allenai/fermi), insbesondere der Bereich [data/realFP](https://github.com/allenai/fermi/tree/main/data/realFP). Die dortigen Einträge enthalten `question`, `answer`, `program` und `context`. Diese Felder sind eine Strukturhilfe zum Verständnis der Aufgaben, **kein vorgeschriebenes Ausgabeformat**.

Wenn konkrete Aufgaben aus dem Datensatz gewünscht sind, lies die relevanten Originaleinträge über verfügbare Browser-, Datei- oder Abrufwerkzeuge. Eine mögliche Einstiegsdatei ist:

https://raw.githubusercontent.com/allenai/fermi/main/data/realFP/test_realfp.json

Behandle den Datensatz als Ideen- und Aufgabenquelle, nicht als geprüfte Faktensammlung. Einzelne Einträge enthalten unplausible Annahmen, Einheitenfehler oder fehlerhafte Ergebnisse. Übernimm Zahlen und Programme daher nie ungeprüft und führe heruntergeladenen Code nicht zur bloßen Fragenerstellung aus.

Unterscheide eine übersetzte Aufgabe, eine inhaltlich angepasste Aufgabe und eine eigenständig entwickelte Aufgabe. Kennzeichne diese Herkunft dort, wo das verlangte Format Quellen oder Hinweise vorsieht. Behaupte niemals, eine selbst erfundene Frage stehe im Datensatz. Ist die Quelle nicht zugänglich, nutze bei einem offenen Generierungsauftrag eigenständige Aufgaben und benenne die Zugriffslücke im zulässigen Format. Verlangt der Nutzer ausschließlich Originalaufgaben, bitte stattdessen um die betreffenden Einträge.

Bei Nutzung konkreter Repository-Inhalte berücksichtige den Zitierhinweis der README: Kalyan et al., „How Much Coffee Was Consumed During EMNLP 2019? Fermi Problems: A New Reasoning Challenge for AI“, 2021. Leite aus der öffentlichen Abrufbarkeit keine pauschale Freigabe zum kommerziellen Weiterveröffentlichen der gesamten Sammlung ab.

## Gute Fragen entwickeln

Wähle anschauliche Situationen aus Alltag, Natur, Technik, Geografie oder ungewöhnlichen Größenvergleichen. Variiere innerhalb einer Serie Thema, Größenordnung und Lösungsansatz. Bevorzuge echte Schätzaufgaben gegenüber bloßem Faktenwissen oder Aufgaben, in denen sämtliche Faktoren bereits vorgegeben sind.

Formuliere eine eindeutige Zielgröße mit Einheit. Kläre relevante Grenzen wie Zeitraum, Ort, Abmessungen, Betriebsdauer oder Füllzustand. Notwendige Bedingungen gehören in die Frage; die übrigen Schätzannahmen in die Lösung. Vermeide mehrdeutige Begriffe wie „durchschnittliche Packung“, wenn deren Größe das Ergebnis wesentlich verändert.

Die Aufgabe soll mit wenigen verständlichen Annahmen lösbar sein. Vermeide unnötige Fachkenntnisse, unrealistische physikalische Modelle und scheinpräzise Aussagen über stark umstrittene Sachverhalte.

## Antwort und Rechenweg prüfen

1. Zerlege die Zielgröße in wenige Teilgrößen und benenne die verwendeten Annahmen.
2. Trenne belegte Ausgangswerte von gewählten Modellannahmen. Recherchiere aktuelle oder unsichere reale Angaben, wenn entsprechende Werkzeuge verfügbar sind. Erfinde weder Quellen noch einen angeblich erfolgten Faktencheck. Ohne Quellenzugriff bevorzuge ausdrücklich hypothetische Szenarien mit plausiblen Annahmen.
3. Vereinheitliche Einheiten vor der Rechnung. Achte besonders auf Liter und Kubikmeter, Milliliter und Liter, Sekunden und Stunden sowie Millionen, Milliarden und Billionen.
4. Rechne das Ergebnis selbst nach; nutze bei Bedarf einen Rechner oder verfügbare Rechenwerkzeuge. Prüfe zusätzlich die Größenordnung und ob das Modell tatsächlich die gestellte Frage beantwortet.
5. Runde die geschätzte Antwort passend zu den Annahmen, meist auf ein bis zwei signifikante Stellen. Wenn ein einzelner Zahlenwert verlangt ist, liefere einen begründeten Referenzwert. Ein möglicher Unsicherheitsbereich ersetzt diesen Wert nicht.
6. Schreibe einen kurzen Lösungsweg mit Ausgangsgrößen, Formel, eingesetzten Werten und Ergebnis. Frage, Antwort, Einheit und Erklärung müssen übereinstimmen. Annahmen dürfen als Schätzungen erkennbar bleiben; stelle sie nicht als gemessene Tatsachen dar.

Bei JSON oder anderen strukturierten Ausgaben halte Zahlenwerte und Einheiten entsprechend dem Nutzerschema getrennt. Verwende gültige Datentypen und die zum Format passende Zahlenschreibweise. Prüfe abschließend die geforderte Anzahl, Vollständigkeit, Formatgültigkeit und doppelte oder nur oberflächlich umformulierte Fragen.

## Umfang der Arbeit

Liefere die angeforderten Fragen und Lösungen. Ergänze Kategorien, Schwierigkeitsgrade, IDs, Bewertungsregeln oder Hinweise nur, wenn der Prompt oder das Schema sie verlangt. Erstelle keine API und schreibe nichts in ein Backend, sofern dies nicht separat beauftragt ist.
