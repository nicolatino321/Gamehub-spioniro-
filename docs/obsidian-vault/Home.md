# 🧠 Spioniro Platform — Wissensdatenbank (Home)

Zentrale Wissensbasis & „Projekt-Gehirn" der **Spioniro Game-Plattform**.
Öffne den Ordner `docs/obsidian-vault/` in Obsidian als Vault
(siehe [[Setup]] → Abschnitt Obsidian).

## 🗺️ Navigation

- [[Project Dashboard]] — 📊 **zentrales Taskboard** (Bugs/Features/Schulden, Dataview)
- [[Architektur]] — Gesamtbild, Komponenten, Datenfluss (mit Mermaid)
- [[Setup]] — Lokale Entwicklung, VS Code, Obsidian einrichten
- [[Deployment]] — Netlify, CI, Supabase-Bootstrap
- [[Datenbank]] — Tabellen, RLS, Schema-Diagramm
- [[API]] — Supabase-RPCs & Client-Module-Schnittstellen
- [[Komponenten]] — Frontend-Core-Module & alle Spiele
- [[Technical Debt]] — Übersicht technischer Schulden
- [[Obsidian-Plugins]] — Plugin-Setup (Dataview, Tasks, Kanban, …)
- [[Roadmap]] — Geplantes & Ausblick
- [[Offene Aufgaben]] — To-dos / Tasks (Checklisten-Sicht)
- [[Entscheidungen]] — Architektur-Entscheidungen (ADR)
- [[Troubleshooting]] — Häufige Probleme & Lösungen

> **Projektverwaltung:** Alle Fehler/Aufgaben liegen als einzelne Notizen unter
> `Project Management/` (Bugs / Features / Technical Debt / Todo) und erscheinen
> automatisch auf dem [[Project Dashboard]]. Workflow: `Project Management/README`.

## 📋 Begleit-Berichte (im Repo-Root)

Diese Analyse-Artefakte liegen außerhalb des Vaults im Projekt-Root:

- `PROJECT_MASTER_REPORT.md` — Gesamtbericht (Situation, Probleme, Aufwand)
- `CLEANUP_PLAN.md` — Aufräum-Plan (was/warum/Risiken)
- `CODE_AUDIT.md` — Codequalität & Security mit Prioritäten P0–P3

## ⚡ Das Projekt in einem Satz

Eine **statische, PWA-fähige Multi-Game-Plattform** (Vanilla JS) mit **Supabase**
als Backend (Accounts, Highscores, Realtime-Multiplayer) und **Netlify**-Hosting.

```mermaid
graph TD
  Home[Du bist hier: Home] --> A[Architektur]
  Home --> S[Setup]
  Home --> D[Deployment]
  Home --> DB[Datenbank]
  Home --> API[API]
  Home --> K[Komponenten]
  Home --> R[Roadmap]
  Home --> O[Offene Aufgaben]
  Home --> E[Entscheidungen]
  Home --> T[Troubleshooting]
```

## 🔎 Schnelleinstieg nach Rolle

- **Neu im Projekt?** → [[Setup]] dann [[Architektur]]
- **Backend/DB?** → [[Datenbank]] + [[API]]
- **Ein Spiel ändern?** → [[Komponenten]]
- **Deployen?** → [[Deployment]]
- **Etwas kaputt?** → [[Troubleshooting]]
