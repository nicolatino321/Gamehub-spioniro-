# API

Zwei Ebenen: **(1) Supabase-RPCs** (das eigentliche „Backend-API") und
**(2) die Client-Module-Schnittstellen** (`window.*`), die Spiele nutzen.

→ Verwandt: [[Datenbank]] · [[Komponenten]] · [[Architektur]]

## 1) Supabase-RPCs

Aufgerufen via `supabase.rpc(name, params)`. Definiert in `supabase/*.sql`.

### Account

| RPC | Zweck |
|-----|-------|
| `account_register(username, display_name, code)` | Registrieren; Code bcrypt-gehasht |
| `account_login(username, code)` | Login; Brute-Force-Lock (3 Fehlversuche → 10 Min) |
| `account_save(username, code, patch jsonb)` | Generisches Speichern (Highscores, Balance …) |
| `account_change_name(...)` | Anzeigename ändern |
| `account_change_code(...)` | Code ändern (7-Tage-Cooldown) |
| `account_delete(...)` | Account löschen |
| `account_highscores_top(game, limit)` | Leaderboard pro Spiel |

### Admin / Dev (Rolle serverseitig geprüft)

`account_admin_set_code`, `account_admin_set_role`, `account_admin_list`,
`account_admin_get`, `account_admin_set_highscore`, `account_admin_set_balance`,
`account_admin_set_casino`, `account_admin_set_lock`,
`admin_set_realtime_overloaded`. Siehe `admin_tools_setup.sql`.

### Spiel & Wartung

| RPC | Zweck |
|-----|-------|
| `casino_score_submit_verified(...)` | Verifizierter Casino-Score-Upload |
| `increment_bankpot(delta_cents)` | Bankpot erhöhen |
| `cleanup_old_rooms()` / `cleanup_old_uno_rooms()` / `cleanup_old_race_lobbies()` / `cleanup_old_lobbies()` / `cleanup_old_suika_scores()` | Aufräum-Jobs (z.T. fire-and-forget vom Client) |

## 2) Client-Module-API (`window.*`)

### `window.SpioniroAccount` (account.js)

`isLoggedIn()`, `getUsername()`, `getDisplayName()`, `getSnapshot()`, `onChange(fn)`,
`register()`, `login()`, `logout()`, `save()`, `saveImmediate()`, `saveBeacon()`,
`saveHighscore(game, score)`, `topHighscores(game, limit)`,
`rememberRecord()`, `registerUploader()`, `getPendingRecord()`, `flushPending()`,
`hasUnsyncedRecord()`, `onlineHighscore(game)`, `changeName()`, `changeCode()`,
`deleteAccount()`, Admin-Methoden (`adminList`, `adminGet`, …), `badgeHtml(role)`.
→ Details [[Komponenten#account.js]].

### `window.SpioniroAccountUI` (account-ui.js)

`open()`, `openLogin()` — Login/Register/Settings-Modal.

### `window.HubOnline` (hub-online.js)

`start(onUpdate)`, `mount(elementOrId)`, `mountPill(container)` — globaler
Online-Counter über Presence.

## REST-Zugang (Beacon)

Beim Tab-Close nutzt `account.js` direkt die Supabase-REST-Schnittstelle:
`POST {SUPABASE_URL}/rest/v1/rpc/account_save` mit `fetch + keepalive`
(garantiertes Senden). Header: `apikey` + `Authorization: Bearer <anon>`.

## Verträge / Hinweise

- Codes sind **case-insensitive** (Upper-Case normalisiert), 4 Zeichen A-Z/0-9.
- `save()` ist **debounced (500 ms)**; sicherheitsrelevante Saves → `saveImmediate()`.
- Fehlerbehandlung: nur **eindeutige Auth-Fehler** loggen aus; transiente Fehler
  behalten den Login.
