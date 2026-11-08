# Obsidian-Kopplung entfernt

Stand: 7. November 2026. Eigenständige Aufgabe; persönliche Notizdateien und
Vaults wurden weder gelesen noch verändert oder gelöscht.

## Untersuchung vor der Änderung

Untersucht wurden die versionierten Projektdateien sowie lokale Projektkonfiguration,
Paketdefinitionen und Lockdatei, HTML-/JS-/CSS-Inhalte, Service Worker, Netlify-Funktionen
und -Routing, Entwicklungs-/Testskripte und SQL-Quellen. Gesucht wurde nach
Obsidian, Vault, iCloud, URI-Aufrufen, lokalen API-Ports und WebDAV-Verbindungen.

Gefunden wurden ausschließlich Dokumentations- und Entwicklungsverweise:

- `CLAUDE.md` verlangte das Lesen und Schreiben von Dokumentation und Aufgaben
  in einem persönlichen iCloud-Vault und enthielt dessen absoluten Pfad.
- `.gitignore` blendete `docs/` vollständig aus und enthielt den privaten Vault-Pfad.
- Die vier früheren Analyseberichte empfahlen oder referenzierten fehlende
  Vault-Seiten, Aufgaben, Plugins und eine frühere Verzeichnisstruktur.
- Kommentare in Schiffe versenken und den SQL-Quellen sowie die Schema-README
  verwiesen für das Raum-/Datenmodell auf externe Notizen.
- Die lokale VS-Code-Konfiguration enthielt ausschließlich dafür bestimmte
  Such- und Dateiwächterausschlüsse für `docs/.obsidian`.

`docs/obsidian-vault/` enthält nur einen leeren Unterordner, keine Inhaltsdateien
und keine Verknüpfung zu einem externen Verzeichnis. Es wurde nichts daraus entfernt.

## Änderungen und Inhaltserhalt

Die verbindlichen Anweisungen zum Zugriff auf den privaten Vault und dessen
iCloud-Pfad wurden entfernt. Aufgaben und Entscheidungen werden im Repository
oder in GitHub-Issues geführt. Die pauschale Dokumentationsausblendung und die
lokalen Obsidian-spezifischen Editor-Ausschlüsse wurden entfernt. Allgemeine
Markdown-/Mermaid-Unterstützung bleibt erhalten.

[PROJEKT_DOKUMENTATION.md](PROJEKT_DOKUMENTATION.md) beschreibt Architektur,
Inhaltsquellen, Online-/Offline-Raumlogik und Datenbankschema anhand der vorhandenen
Projektdateien. README, Entwicklungsreferenz, Berichte und Kommentare verweisen
darauf beziehungsweise auf die vorhandenen Schema-Quelldateien. Die früheren
Auditbefunde, Aufgabenlisten und historischen Kennzahlen bleiben erhalten;
überholte Empfehlungen zur Rückkehr in einen Vault wurden ersetzt.

Es wurden keine nur aus Obsidian geladenen Webseiteninhalte gefunden. Daher war
keine Datenmigration nötig. Statische Inhalte im Repository, Browserspeicher und
die bestehende Datenbank bleiben erhalten. Auch die SQL-Änderungen dieser Aufgabe
betreffen nur Kommentare; es wird keine Datenbankmigration ausgeführt.

## Verbleibende Abhängigkeiten

Im untersuchten Webcode existieren keine Obsidian-Bedienelemente, Netzwerkaufrufe,
Synchronisierungen, Zugangsdaten, Pakete oder Laufzeitkonfigurationen. Daher waren
keine Webfunktionen oder Paketabhängigkeiten zu entfernen. Online-Spiele und
Accounts benötigen weiterhin ihre bestehende Supabase-Anbindung; das ist von
Obsidian unabhängig. Historische Erwähnungen in Berichten sind keine Integration.

Die Prüfung gilt für den lokalen Projektstand. Eine Veröffentlichung und eine
Prüfung der produktiven Hosting-Umgebung sind dadurch nicht belegt.

## Prüfergebnisse

Erfolgreich ausgeführt:

- `npm run ci:check`, `npm run security:check`, `npm run db:check`.
- JavaScript-Syntaxprüfung für `games/battleships/game.js` und `net.js`.
- `node scripts/test-battleships-ui.mjs http://127.0.0.1:3007`: Platzieren,
  Drehen, Zufall, Schießen und Feldwechsel auf PC, iPad und Handy.
- `node scripts/test-new-games.mjs http://127.0.0.1:3007`: responsive Ansichten
  und Kernabläufe der dort geprüften Spiele.
- Zusätzlicher Browser-Smoke-Test mit gesperrten externen HTTP-Verbindungen:
  Hub, Schach und Schiffe versenken zeigen Inhalte; keine Anfragen an
  Obsidian, iCloud, Vaults oder die lokalen Obsidian-API-Ports.
- Alle Markdown-Linkziele der bearbeiteten Dokumentation sind lokal vorhanden.
- Abschließende Quelltextsuche: keine aktiven Obsidian-Verweise in Webcode,
  Skripten, Paketdefinitionen oder lokaler Projektkonfiguration.

Andere bereits vorhandene Arbeitsbaumänderungen gehören nicht zu dieser Aufgabe.
