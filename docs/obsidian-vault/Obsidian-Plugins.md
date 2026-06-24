# Obsidian-Plugins (Phase 5)

Anleitung für alle empfohlenen Plugins — je **Installation, Konfiguration,
Beispiel, Nutzen für dieses Projekt**.

→ Verwandt: [[Setup]] · [[Home]] · [[Offene Aufgaben]] · [[Roadmap]]

## Core-Plugins (eingebaut)

Aktivieren unter **Settings → Core plugins**.

### Backlinks
- **Aktivieren:** Core plugins → „Backlinks" an.
- **Konfiguration:** „Backlinks in document" an → zeigt eingehende Links unten in jeder Note.
- **Beispiel:** Öffne [[Architektur]] → unten siehst du, dass [[Home]], [[Komponenten]] … darauf verweisen.
- **Nutzen:** Sofort sehen, was von einer Komponente/Tabelle abhängt — ideal vor Refactors/Cleanup.

### Graph View
- **Aktivieren:** Core plugins → „Graph view" an. Öffnen mit `Ctrl+G`.
- **Konfiguration:** Gruppen-Farben anlegen (z.B. `path:spiele` grün, Core blau).
- **Beispiel:** [[Architektur]] als zentraler Knoten, Spiele als Cluster.
- **Nutzen:** Visuelles „Projekt-Gehirn"; verwaiste Notizen fallen sofort auf.

### Templates
- **Aktivieren:** Core plugins → „Templates" an. Template-Ordner z.B. `_templates/`.
- **Konfiguration:** „Template folder location" setzen.
- **Beispiel:** Template „Neues Spiel" mit Feldern Ordner/Spieler/Multiplayer/Backend.
- **Nutzen:** Einheitliche Spiel-/ADR-Seiten ohne Copy-Paste.

### Daily Notes
- **Aktivieren:** Core plugins → „Daily notes" an.
- **Konfiguration:** Ordner `journal/`, Datumsformat `YYYY-MM-DD`.
- **Beispiel:** Tageslog „heute SW-Precache gefixt, env.js rotiert".
- **Nutzen:** Entwicklungs-Tagebuch, später Quelle für [[Entscheidungen]].

## Community-Plugins

**Settings → Community plugins → Browse** (einmalig „Restricted mode" ausschalten).

### Dataview
- **Installation:** Browse → „Dataview" → Install → Enable.
- **Konfiguration:** „Enable JavaScript Queries" optional an.
- **Beispiel:** Liste aller offenen Tasks aus dem Vault:
  ````
  ```dataview
  TASK WHERE !completed
  ```
  ````
- **Nutzen:** [[Offene Aufgaben]] & Spiel-Status automatisch aus den Notizen generieren.

### Tasks
- **Installation:** Browse → „Tasks" → Install → Enable.
- **Konfiguration:** Globales Filter-Tag z.B. `#task`.
- **Beispiel:** `- [ ] SW-Precache vervollständigen 🔼 📅 2026-07-01 #task`
- **Nutzen:** Strukturierte To-dos mit Fälligkeit/Priorität in [[Offene Aufgaben]].

### Excalidraw
- **Installation:** Browse → „Excalidraw" → Install → Enable.
- **Konfiguration:** Standard-Ordner für Zeichnungen festlegen.
- **Beispiel:** Hand-Skizze des Multiplayer-Flows ergänzend zu den Mermaid-Diagrammen in [[Architektur]].
- **Nutzen:** Freie Architektur-Skizzen (z.B. Realtime-Räume), die Mermaid nicht abbildet.

### Advanced Tables
- **Installation:** Browse → „Advanced Tables" → Install → Enable.
- **Konfiguration:** Keine nötig; Tab navigiert/formatiert Tabellen.
- **Beispiel:** Die Tabellen in [[Datenbank]] / [[Komponenten]] sauber ausrichten.
- **Nutzen:** Die vielen Tabellen hier bleiben gepflegt ohne manuelles Pipe-Zählen.

### Templater
- **Installation:** Browse → „Templater" → Install → Enable.
- **Konfiguration:** Template-Ordner setzen; „Trigger on new file" optional.
- **Beispiel:** ADR-Template mit `<% tp.date.now("YYYY-MM-DD") %>` für [[Entscheidungen]].
- **Nutzen:** Dynamische Templates (Datum, Dateiname) — mächtiger als Core-Templates.

### Kanban
- **Installation:** Browse → „Kanban" → Install → Enable.
- **Konfiguration:** Neues Kanban-Board als eigene Note.
- **Beispiel:** Spalten „Backlog / In Arbeit / Review / Done" für die [[Roadmap]].
- **Nutzen:** Visuelles Board statt Liste; synchron mit Markdown-Checkboxen.

## Empfohlene Reihenfolge

1. Core: Backlinks, Graph, Templates, Daily Notes.
2. Community: Dataview + Tasks (zusammen am wertvollsten), dann Advanced Tables,
   Templater, Kanban, Excalidraw.
3. **Obsidian-Git** (bereits in `docs/.obsidian` vorhanden) → Auto-Commit des Vaults.

---

## ⚙️ Ist-Stand in diesem Vault (2026-06-24)

Geprüft in `docs/.obsidian/`:

| Plugin | Status | To-do |
|--------|--------|-------|
| Core: Backlinks, Graph, Templates, Daily Notes, Properties | ✅ aktiv (`core-plugins.json`) | — |
| Community: **Obsidian-Git** | ✅ installiert (`community-plugins.json`) | — |
| Community: **Dataview** | ❌ **fehlt** | installieren — **Pflicht für [[Project Dashboard]]** |
| Community: **Tasks** | ❌ fehlt | installieren (für [[Offene Aufgaben]]) |
| Community: **Kanban** | ❌ fehlt | installieren (optionales Board zur [[Roadmap]]) |
| Community: **Templater** | ❌ fehlt | installieren (Vorlagen in `Project Management/_Templates`) |
| Community: **Excalidraw** | ❌ fehlt | optional (Skizzen zu [[Architektur]]) |
| Community: **Advanced Tables** | ❌ fehlt | optional (Tabellenpflege) |

> ⚠️ **Wichtig:** Community-Plugins lassen sich **nicht per Datei vorinstallieren** —
> sie müssen einmalig in Obsidian über **Settings → Community plugins → Browse**
> geladen werden. Diese Anleitung ersetzt das nicht, sie führt dich durch.
> Der Core-Templates-Ordner ist bereits auf `Project Management/_Templates`
> gesetzt (`docs/.obsidian/templates.json`).

### Minimal-Setup, damit das Dashboard funktioniert
1. Vault öffnen: in Obsidian **„Open folder as vault"** → `docs/` wählen
   (nicht `obsidian-vault/`, denn `.obsidian/` liegt unter `docs/`).
2. **Settings → Community plugins** → Restricted mode aus → **Dataview** installieren & aktivieren.
3. [[Project Dashboard]] öffnen → die Tabellen rendern jetzt automatisch.
4. Optional: **Tasks**, **Templater**, **Kanban** wie oben nachziehen.

## 🔄 Automatische Dokumentationspflege (Phase 8)

Das System hält sich „selbst aktuell", ohne manuelle Listenpflege:

- **Neue Bugs/Features/Schulden** → neue Notiz in `Project Management/<Kategorie>/`
  aus `_Templates/` (Templater). Erscheint durch das Frontmatter **automatisch**
  auf dem [[Project Dashboard]] (Dataview liest `type`/`status`/`priority`).
- **Status-Änderung** (`open → in-progress → done`) → Eintrag wandert automatisch
  in die richtige Dashboard-Sektion.
- **Architekturänderungen** → ADR-Notiz in [[Entscheidungen]] (Templater-Datum),
  ggf. [[Architektur]] anpassen.
- **Git-Sync** → Obsidian-Git committet den Vault automatisch (Backup + Historie).

Der vollständige Workflow steht in `Project Management/README` (im Vault).

→ Zurück zu [[Setup]] · [[Home]] · [[Project Dashboard]].
