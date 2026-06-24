# Setup

Lokale Entwicklung, **VS Code** und **Obsidian** einrichten.

→ Verwandt: [[Home]] · [[Deployment]] · [[Architektur]] · [[Troubleshooting]]

## 1) Repo lokal starten

Voraussetzung: Node ≥ 18.

```bash
npm install         # nur devDeps (Playwright) – Spiele brauchen keinen Build
npm run serve       # http://localhost:3000
```

> Spiele mit Assets **über HTTP** testen (nicht `file://`), sonst greifen
> relative Pfade & Trailing-Slash-Redirects nicht.

`env.js` muss `window.ENV` mit `SUPABASE_URL` + `SUPABASE_ANON_KEY` setzen.
(In Produktion injiziert Netlify diese — siehe [[Deployment]].)

---

## 2) VS Code einrichten (Phase 4)

### Empfohlene Extensions

| Extension | ID | Nutzen hier |
|-----------|-----|------------|
| Markdown All in One | `yzhang.markdown-all-in-one` | TOC, Listen, Shortcuts für den Vault |
| Markdown Preview Mermaid Support | `bierner.markdown-mermaid` | Mermaid-Diagramme im Vault sehen |
| Obsidian Markdown / Foam (Wikilinks) | `foam.foam-vscode` | `[[Wikilinks]]` & Graph in VS Code |
| GitLens | `eamodio.gitlens` | Blame/History des Codes |
| Error Lens | `usernamehw.errorlens` | Fehler inline anzeigen |
| Path Intellisense | `christian-kohler.path-intellisense` | Pfad-Autovervollständigung (viele relative Asset-Pfade) |
| Project Manager | `alefragnani.project-manager` | Schnell zwischen Projekten wechseln |

> „Obsidian Markdown Editor" gibt es als VS-Code-Extension nicht 1:1; **Foam**
> ist die etablierte Wahl für Obsidian-Wikilinks in VS Code (alternativ
> „Markdown Memo" `svsool.markdown-memo`).

### Installation

1. VS Code → Extensions (`Ctrl+Shift+X`).
2. Obige IDs suchen → Install. Oder per CLI:
   ```bash
   code --install-extension yzhang.markdown-all-in-one
   code --install-extension bierner.markdown-mermaid
   code --install-extension foam.foam-vscode
   code --install-extension eamodio.gitlens
   code --install-extension usernamehw.errorlens
   code --install-extension christian-kohler.path-intellisense
   code --install-extension alefragnani.project-manager
   ```

### Workspace-Einstellungen — empfohlene `.vscode/settings.json`

```json
{
  "files.eol": "\n",
  "editor.formatOnSave": false,
  "markdown.preview.breaks": true,
  "[markdown]": {
    "editor.wordWrap": "on",
    "editor.quickSuggestions": { "other": true, "comments": false, "strings": true }
  },
  "search.exclude": {
    "**/node_modules": true,
    "**/playwright_chromiumdev_profile-*": true,
    "**/docs/.obsidian": true
  },
  "files.associations": { "*.md": "markdown" },
  "errorLens.enabledDiagnosticLevels": ["error", "warning"],
  "path-intellisense.showHiddenFiles": true
}
```

> `.vscode/` ist in `.gitignore` — diese Settings gelten lokal. Wenn das Team sie
> teilen soll, `.vscode/settings.json` aus `.gitignore` ausnehmen.

### Nützliche Tastenkombinationen

| Aktion | Shortcut |
|--------|----------|
| Markdown-Vorschau (Seite) | `Ctrl+Shift+V` |
| Vorschau seitlich | `Ctrl+K V` |
| Command Palette | `Ctrl+Shift+P` |
| Dateien suchen | `Ctrl+P` |
| In Dateien suchen | `Ctrl+Shift+F` |
| Symbol in Datei | `Ctrl+Shift+O` |

### Arbeitsablauf

1. Repo in VS Code öffnen → mit `npm run serve` lokal laufen lassen.
2. Code in `games/`/Root ändern, Browser refresht (HTML ist no-cache).
3. Doku im Vault parallel pflegen (Foam-Vorschau + Mermaid).
4. Commit über GitLens / Source Control.

---

## 3) Obsidian einrichten (Phase 5)

### Vault öffnen

1. [obsidian.md](https://obsidian.md) installieren.
2. **"Open folder as vault"** → `e:\visual_studio\Gamehub-spioniro\docs\obsidian-vault`.
3. Vertrauen bestätigen.

> Den `.obsidian/`-Konfigordner findest du eine Ebene höher in `docs/.obsidian`
> (dort ist bereits **Obsidian-Git** installiert). Du kannst entweder `docs/` als
> Vault öffnen (dann liegt der Vault-Inhalt im Unterordner `obsidian-vault/`)
> **oder** `docs/obsidian-vault/` direkt öffnen und die Config neu anlegen lassen.
> Empfehlung: **`docs/` als Vault öffnen**, damit die vorhandene `.obsidian`-Config
> (inkl. Git-Plugin) genutzt wird.

### Kern-Einstellungen

Settings → **Files & Links**:
- "Use [[Wikilinks]]" → **an**
- "New link format" → **Shortest path when possible**
- "Default location for new notes" → *Same folder as current file*

Die vollständige **Plugin-Anleitung** (Core + Community, je mit Installation,
Konfiguration, Beispiel, Nutzen) findest du in **[[Obsidian-Plugins]]**.

---

## Verwandt

- [[Obsidian-Plugins]] — alle Plugins im Detail
- [[Deployment]] — produktiv schalten
- [[Troubleshooting]] — wenn etwas klemmt
