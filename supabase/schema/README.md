# supabase/schema/ — modulares DB-Setup

Die Datenbank ist in **eine Datei pro Bereich/Spiel** aufgeteilt. Daraus wird die
komplette `supabase/SETUP_COMPLETE.sql` („zum Umziehen") **automatisch generiert**.

## Dateien (Reihenfolge = Zahl-Prefix)

| Datei | Inhalt |
|-------|--------|
| `00_core.sql` | Basis: Extensions, Helper, Accounts, Casino, Suika, Spioniro-Lobbys, UNO, TurboRush, Poker, system_flags + deren RLS/Triggers/RPCs + Cleanup + Erstkonfiguration. |
| `05_social.sql` | Zentrale Profile, Avatare, Badges, Freunde, Presence, Einladungen, Ende-zu-Ende-verschlüsselter Chat, Notifications, Join/Rejoin und Social-RPCs. |
| `10_chess.sql` | Schach-Online: `chess_rooms` + RPCs (self-contained, idempotent). |
| `20_battleships.sql` | Schiffe versenken v2: `battleships_rooms` (mit verborgener `secret`-Spalte) + serverseitige Trefferlogik. |
| `30_turborush_time_trials.sql` | Turbo Rush Time Trial: tägliche, 3-stündliche und 7-tägige Challenges, persönliche Bestzeiten und Bestenlisten-RPCs. |

Jede Datei ist **idempotent** (`create … if not exists`, `create or replace`,
`do $$ … exception when duplicate_object`) und kann **einzeln** im Supabase-SQL-Editor
ausgeführt werden — z.B. nur `20_battleships.sql`, wenn man nur Battleships updaten will.

Beim ersten Einspielen der E2EE-Version von `05_social.sql` bleiben noch vorhandene
Klartext-Chatnachrichten unangetastet, werden aber nicht mehr an den neuen Chat
ausgeliefert. Das bestehende Cleanup entfernt sie spätestens nach 24 Stunden.

## Komplettdatei bauen / aktualisieren

`SETUP_COMPLETE.sql` ist **generiert** — niemals direkt von Hand bearbeiten.
Nach jeder Änderung an einer `schema/*.sql`-Datei neu bauen:

```bash
node scripts/build_setup.mjs        # baut supabase/SETUP_COMPLETE.sql
node scripts/build_setup.mjs --check # prüft nur, ob aktuell (Exit 1 sonst) – für CI
```

oder per npm:

```bash
npm run db:build
npm run db:check
```

## Neues Spiel hinzufügen

1. `schema/NN_<spiel>.sql` anlegen (nächste freie Nummer, z.B. `30_quoridor.sql`),
   self-contained + idempotent — Vorlage: `10_chess.sql` / `20_battleships.sql`.
2. `node scripts/build_setup.mjs` ausführen.
3. In Supabase einspielen (Einzeldatei **oder** die neue `SETUP_COMPLETE.sql`).

Muster/Konventionen: siehe Obsidian-Vault **Online-Offline-System** + **Datenbank**.

## Workflow „immer aktualisiert"

- **Quelle der Wahrheit** = die Einzeldateien hier. Live-DB-Änderungen immer auch
  hier nachziehen (gegen Drift, früher TD-001).
- `SETUP_COMPLETE.sql` wird aus ihnen generiert → bleibt automatisch konsistent.
- Optional in CI: `npm run db:check` schlägt fehl, wenn jemand eine Einzeldatei
  ändert, aber `SETUP_COMPLETE.sql` nicht neu baut.

## archive/

Frühere verstreute Skripte (`setup.sql`, `chess_setup.sql`, `fix_chess_*.sql`,
`admin_tools_setup.sql`, …) liegen unter `supabase/archive/` — nur als Historie,
**nicht** mehr ausführen. Maßgeblich ist ausschließlich `schema/`.
