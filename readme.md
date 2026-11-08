# Spioniro Platform

Aktuelle Architektur, Inhaltsquellen und Prüfungen: [Projektdokumentation](PROJEKT_DOKUMENTATION.md).
Dokumentation und Aufgaben werden im Repository bzw. in GitHub-Issues geführt.

Ein modularer Game Hub für Party-Spiele. Aktuell: **Spioniro**.

## Projektstruktur

```
/
├── index.html                  ← Hub / Startseite
├── env.js                      ← Supabase-Konfiguration (öffentlich sicher)
├── netlify.toml                ← Hosting + Redirects + Security Headers
├── sw.js                       ← Service Worker (offline-fähig)
├── manifest.webmanifest        ← PWA Manifest
├── package.json
├── scripts/
│   └── ci-check.js             ← CI-Validierung (Supabase, Env, Dateien)
├── .github/
│   └── workflows/ci.yml        ← GitHub Actions CI
├── supabase_setup.sql          ← Einmalig in Supabase SQL-Editor ausführen
└── games/
    └── spioniro/
        └── index.html          ← Spioniro-Spiel (vollständig standalone)
```

## Neue Spiele hinzufügen

### 1. Spielverzeichnis anlegen

```
games/
  mein-spiel/
    index.html       ← Eigenständige HTML-Datei (alles in einer Datei)
```

### 2. Hub-Karte hinzufügen (`index.html`)

```html
<a class="game-card" href="./games/mein-spiel/" role="button">
  <div class="card-header card-header-spioniro">
    <span class="emoji">🎲</span>
  </div>
  <div class="card-body">
    <div class="card-title">Mein Spiel</div>
    <div class="card-desc">Kurze Spielbeschreibung.</div>
    <div class="card-meta">
      <span class="badge badge-live">Live</span>
      <span class="badge badge-players">2–8 Spieler</span>
      <span class="card-arrow">→</span>
    </div>
  </div>
</a>
```

### 3. Netlify-Redirect ergänzen (`netlify.toml`)

```toml
[[redirects]]
  from = "/games/mein-spiel/*"
  to   = "/games/mein-spiel/index.html"
  status = 200
```

### 4. Service Worker aktualisieren (`sw.js`)

```js
const PRECACHE = [
  // ... bisherige Einträge ...
  '/games/mein-spiel/',
  '/games/mein-spiel/index.html',
];
```

---

## Deployment (Netlify)

1. Repo verbinden → Netlify erkennt `netlify.toml` automatisch.
2. Unter **Site → Environment variables** setzen:
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
3. CI läuft automatisch bei jedem Push/PR.

## Supabase Setup

1. Supabase-Projekt erstellen (Region: Frankfurt EU).
2. Unter **Authentication → Providers → Anonymous Sign-ins** aktivieren.
3. `supabase_setup.sql` im SQL-Editor ausführen.
4. `supabase_voting.sql` im SQL-Editor ausführen (ergänzt Voting-Spalte + `tally_votes`/`reset_votes`-RPCs).

## CI-Prüfungen lokal ausführen

```bash
SUPABASE_URL=... SUPABASE_PUBLISHABLE_KEY=... node ci/health-check.js
```

Im CI laufen zusätzlich:
- HTML-Parse-Checks (body/script-Tag-Balance)
- Secret-Scan in `env.js` (kein `service_role`)
- Netlify-Config-Validierung (publish, redirects)

Pflicht-Secrets in GitHub Actions (`Settings → Secrets and variables → Actions`):
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`

## Sicherheitshinweise

- `SUPABASE_PUBLISHABLE_KEY` ist ausdrücklich für Browser gedacht; die Sicherheit kommt aus RLS und streng geprüften RPCs.
- **Niemals** `service_role` Key in Frontend oder `env.js` verwenden.
- Alle Tabellen haben Row Level Security (RLS) aktiviert.

## Upload zu GitHub

Kurze Schritte zum Erstellen eines Repositories und Pushen (Windows / PowerShell):

1. Wenn gewünscht, `env.js` aus dem Index entfernen (falls sensibel):

```powershell
git rm --cached env.js
git commit -m "Remove env.js from tracking"
```

2. Repo initialisieren und mit GitHub verbinden (verwende das mitgelieferte Skript):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\create_github_repo.ps1 -Visibility public
```

Das Skript nutzt die GitHub CLI (`gh`). Alternativ kannst du `gh repo create` manuell ausführen oder ein Remote-Repo im Web anlegen und dann `git remote add origin <URL>` + `git push -u origin main` verwenden.
