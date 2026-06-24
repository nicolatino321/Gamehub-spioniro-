# Architektur

Gesamtbild der **Spioniro Platform**: eine statische Web-App ohne eigenen
App-Server. Das Frontend (Hub + eigenständige Spiele) spricht direkt mit
**Supabase**; Hosting & Routing macht **Netlify**.

→ Verwandt: [[Komponenten]] · [[Datenbank]] · [[API]] · [[Deployment]] · [[Entscheidungen]]

## Tech-Stack

| Schicht | Technologie |
|---------|-------------|
| Sprache/Frontend | Vanilla JavaScript (globale `window.*`-Module **und** ES-Module in TurboRush `src/`), HTML, CSS |
| Backend | Supabase (Postgres + RPC-Funktionen `SECURITY DEFINER` + Realtime + RLS) |
| Auth | Eigenbau: **Username + 4-Zeichen-Code** (bcrypt serverseitig), kein Mail/Passwort |
| Hosting | Netlify (`netlify.toml`, statisch) |
| PWA/Offline | Service Worker `sw.js` + `manifest.webmanifest` |
| Tests | Playwright-Smoketest `_tt.mjs` (ad-hoc, kein CI) |
| Build | **Keiner** — Dateien werden direkt ausgeliefert |

## Gesamtdiagramm

```mermaid
graph LR
  subgraph Browser
    Hub[index.html — Hub]
    Games[games/* — eigenständige Spiele]
    Core[Core-Module: account.js, hub-online.js, *-guard.js]
    SW[sw.js — Service Worker]
  end
  subgraph Netlify
    Host[Statisches Hosting + Redirects + Security-Header]
  end
  subgraph Supabase
    RPC[RPC-Funktionen]
    DB[(Postgres + RLS)]
    RT[Realtime / Presence]
  end

  Hub --> Core
  Games --> Core
  Core -->|rpc| RPC
  Core -->|presence| RT
  Games -->|channels| RT
  RPC --> DB
  Host --> Browser
  SW -.cached.-> Hub
  SW -.cached.-> Games
```

## Schichten

1. **Hub** (`index.html`) — Startseite, verlinkt die Spiele, zeigt Online-Counter & Account.
2. **Spiele** (`games/<name>/`) — jeweils eigenständig; binden Core-Module nach Bedarf ein. Details: [[Komponenten]].
3. **Core-Module** (Repo-Root) — geteilte Dienste: Account, Online-Presence, Guards, SW, Theme. Details: [[Komponenten#Core-Module]].
4. **Backend** — Supabase: [[Datenbank]] (Tabellen/RLS) + [[API]] (RPCs).
5. **Hosting** — Netlify: [[Deployment]].

## Datenfluss: Login

```mermaid
sequenceDiagram
  participant U as Nutzer
  participant UI as account-ui.js
  participant AC as account.js
  participant SB as Supabase RPC
  U->>UI: Username + 4-Zeichen-Code
  UI->>AC: login(username, code)
  AC->>SB: rpc account_login
  SB-->>AC: Snapshot (Name, Rolle, Highscores, Balance)
  AC->>AC: cache in localStorage (optimistisch)
  AC-->>UI: emit onChange(snapshot)
```

## Datenfluss: Highscore speichern

```mermaid
sequenceDiagram
  participant G as Spiel
  participant AC as account.js
  participant SB as Supabase RPC
  G->>AC: rememberRecord(game, score)
  alt eingeloggt
    AC->>SB: rpc account_save (debounced 500ms)
  else ausgeloggt
    AC->>AC: lokal merken (pending record)
    Note over AC: Upload automatisch nach Login
  end
  Note over AC,SB: Tab-Close → Beacon (fetch+keepalive)
```

## Realtime / Presence

- **Globaler Online-Counter**: Presence-Channel `spielehub-online` (alle Seiten teilen ihn) — [[Komponenten#hub-online.js]].
- **Multiplayer**: eigene Channels + DB-Tabellen (Chess, Battleships, UNO, TurboRush, Poker, Memory) — [[Datenbank#Multiplayer-Tabellen]].
- **Notbremse**: Flag `realtime_overloaded` in `system_flags` → Clients drosseln.

## Sicherheitsmodell

- Kein geheimer Key im Frontend; nur **Anon-Key** (öffentlich sicher via RLS).
- Sensible Logik in **RPCs** (`SECURITY DEFINER`), nicht im Client.
- Codes bcrypt-gehasht, Brute-Force-Lock, Admin-Aktionen mit Audit-Log.
- Mehr: [[Datenbank#Sicherheit (RLS)]] und `CODE_AUDIT.md` (Security-Sektion).
