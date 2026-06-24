# Deployment

→ Verwandt: [[Setup]] · [[Datenbank]] · [[Architektur]] · [[Troubleshooting]]

## Hosting — Netlify (`netlify.toml`)

- `publish = "."` — Repo-Root direkt ausgeliefert (statisch, **kein Build**).
- **Security-Header**: `X-Frame-Options DENY`, `X-Content-Type-Options nosniff`,
  `Referrer-Policy`, `Permissions-Policy`.
- **Cache-Control**: HTML/`sw.js`/`env.js` = `no-cache` (Updates sofort);
  PNG/ICO = lange `max-age` + `immutable`; manifest = 1 Tag.
- **Redirects** pro Spiel + globaler SPA-Fallback `/* → /index.html`.

> Hinweis: Redirects existieren nur für einen Teil der Spiele. Neue Spiele
> brauchen einen eigenen Eintrag — siehe [[Offene Aufgaben]] / `CODE_AUDIT.md`.

### Env-Variablen (Netlify → Site → Environment variables)

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Beide landen in `env.js`. Der Anon-Key ist öffentlich sicher
([[Datenbank#Sicherheit (RLS)]]).

## Supabase aufsetzen

1. Supabase-Projekt erstellen (Region EU, z.B. Frankfurt).
2. `supabase/SETUP_COMPLETE.sql` im SQL-Editor ausführen (Tabellen + RLS + RPCs).
3. Optional: `chess_setup.sql`, `admin_tools_setup.sql`,
   `configure_realtime_hybrid.sql`.
4. Realtime für benötigte Tabellen aktivieren.

## CI

⚠️ **Doku ≠ Realität:** `package.json` referenziert `scripts/ci-check.js`, und
`readme.md` behauptet `.github/workflows/ci.yml` — **beide fehlen aktuell**.
Siehe `CODE_AUDIT.md` (P1) und `CLEANUP_PLAN.md`. Bis dahin: kein automatisches CI.

## Lokal entwickeln

```bash
npm run serve     # npx serve . -l 3000
```

Smoketest (Layout-Checks, Port 3100, Playwright):
```bash
node _tt.mjs
```

→ Vollständiges Setup: [[Setup]].

## Release-Prozess

`RELEASES.md` führt Versionen (GitHub-Tags + ZIP). PWA-Updates gehen über das
Hochzählen der `CACHE`-Version in `sw.js` (`spy-platform-vNNN`).

## Deployment-Fluss

```mermaid
graph LR
  Dev[git push main] --> NL[Netlify Build/Deploy]
  NL --> CDN[Statisches CDN]
  CDN --> User[Browser]
  User -->|rpc/realtime| SB[(Supabase)]
```

## Neues Spiel deployen — Checkliste

1. `games/<name>/` mit eigenständiger `index.html`.
2. Hub-Karte in `index.html`.
3. Redirect in `netlify.toml`.
4. Precache **und** Versionsnummer in `sw.js`.
5. Doku: Eintrag in [[Komponenten]] + ggf. [[Roadmap]].
