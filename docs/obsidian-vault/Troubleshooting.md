# Troubleshooting

Häufige Probleme & Lösungen.

→ Verwandt: [[Setup]] · [[Deployment]] · [[Architektur]] · [[Komponenten]]

## Login / Account

**„Plötzlich abgemeldet" beim Neuladen**
Sollte nicht passieren — `account.js` nutzt optimistischen Auto-Login (Cache
zuerst) und loggt **nur** bei eindeutigem Auth-Fehler aus. Prüfen:
`localStorage` (`spioniroAccountUsername/Code/Snapshot`), ob Supabase-CDN-Script
geladen ist, Konsole auf `[Account.autoInit]`.

**Login schlägt mit „Supabase nicht verfügbar" fehl**
`env.js` fehlt/falsch oder das Supabase-CDN-`<script>` ist nicht eingebunden.
`window.ENV` in der Konsole prüfen.

**„Code falsch" / Account gesperrt**
Brute-Force-Lock: 3 Fehlversuche → 10 Min. Oder Account von Dev gesperrt
(`account_admin_set_lock`). Siehe [[API#Admin / Dev]].

## Spiele

**Sprites/Assets laden nicht (Skyward, Suika)**
Über **HTTP** testen (`npm run serve`), nicht `file://`. Trailing-Slash der
Spiel-URL beachten.

**Spiel offline nicht verfügbar**
Der Service Worker precached **nicht alle** Spiele — aktuell fehlen
Casino `poker, hilo, keno, craps, horses, overunder, wheel` (und neue Spiele).
Fix: Einträge + Versionsnummer in `sw.js` ergänzen. Siehe `CODE_AUDIT.md` (P1)
und [[Offene Aufgaben]].

**Alpha-Spiel zeigt nur Schloss**
`beta-guard.js` sperrt für Nicht-Dev/Support. Mit Dev-Account anmelden. Bei echten
Dev-Nutzern, die kurz gesperrt werden: ~5 s warten (Auto-Login-Refresh).

**Casino: Stand zurückgesetzt nach Tab-Close**
Sollte durch `saveImmediate`/`saveBeacon` verhindert sein. Prüfen, ob
`session-lock.js` eine Parallel-Session meldet.

## PWA / Updates

**Alte Version trotz Deploy**
HTML ist `no-cache`, aber der SW cached Assets. `update-notify.js` bietet Update
an; sonst SW-Version (`spy-platform-vNNN` in `sw.js`) hochzählen → hard reload.

## Obsidian / Doku

**Wikilinks lösen nicht auf**
„Use [[Wikilinks]]" in Settings aktiv? Vault auf `docs/` (oder
`docs/obsidian-vault/`) gesetzt? Siehe [[Setup]].

**Mermaid-Diagramme leer**
In Obsidian nativ unterstützt; in VS Code „Markdown Preview Mermaid Support"
installieren ([[Setup]] Phase 4).

## CI

**`npm run ci:check` schlägt fehl**
`scripts/ci-check.js` existiert aktuell **nicht** (nur in `package.json`
referenziert). Siehe `CODE_AUDIT.md` (P1) / [[Deployment#CI]].
