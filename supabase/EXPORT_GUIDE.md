# Supabase – Datenexport & Migration

Kurzanleitung, wie du dir die aktuellen Tabellen aus deinem Supabase-Projekt
ziehst, falls du umziehst oder ein Backup willst. Dazu am Ende, wie du das
komplette Schema mit `SETUP_COMPLETE.sql` an einer anderen Stelle neu aufbaust.

> **Was `SETUP_COMPLETE.sql` enthält:** alle Tabellen, RLS-Policies, Trigger,
> RPCs und zwei Singleton-Initialisierer (eine Zeile `casino_bankpot` und
> eine Zeile `system_flags`). **KEINE Userdaten** (keine Accounts, keine
> Cashouts, keine Lobby-Zustände). Daten musst du selbst exportieren — siehe
> unten.

## 1. Tabelle ansehen / Daten als CSV ziehen (per Klick)

1. Supabase-Dashboard öffnen → Projekt **spy** (`jdwpffuiyasmkslwzpky`).
2. Links auf **Table Editor** klicken.
3. Tabelle aussuchen (`accounts`, `casino_scores`, `suika_scores`, …).
4. Oben rechts auf **⋮ → Export data → CSV** (oder JSON).
5. Datei wird im Browser heruntergeladen.

Das pro Tabelle wiederholen, die du brauchst. Wichtige Tabellen:

| Tabelle | Inhalt |
|---|---|
| `accounts` | User (mit `code_hash`, NIE Klartext-Code) |
| `account_admin_audit` | Wer wann welchen Code/welche Rolle gesetzt hat |
| `casino_scores` | Cashout-Leaderboard (alt + verifiziert) |
| `casino_bankpot` | Globaler Bank-Pot-Counter |
| `suika_scores` | Suika-Leaderboard |
| `lobbies` / `lobby_members` | Spioniro-Lobby-Daten (kurzlebig, eher leer) |
| `uno_rooms` / `uno_room_members` | UNO-Räume (kurzlebig) |
| `race_lobbies` / `race_positions` | TurboRush-Lobbies (kurzlebig) |
| `poker_rooms` | Poker-Räume (kurzlebig) |
| `battleships_rooms` | Schiffe-versenken-Räume (kurzlebig) |
| `system_flags` | Realtime-Overload-Flag etc. |

## 2. Alle Daten auf einmal via SQL-Editor

Im **SQL-Editor** (linke Sidebar) z.B. das hier ausführen:

```sql
select * from accounts        order by created_at;
select * from casino_scores   order by created_at;
select * from suika_scores    order by score desc;
select * from casino_bankpot;
select * from account_admin_audit order by created_at desc;
select * from system_flags;
```

Rechts oben im Result-Panel auf **Download CSV** klicken.

## 3. Voll-Backup mit `pg_dump` (CLI)

Wenn du mehr willst (DDL + Daten + Funktionen), nimm `pg_dump`. Du brauchst die
**Connection-String-DB-URL** aus Supabase:

1. Im Dashboard: **Project Settings → Database → Connection string → URI**.
2. Variante "URI" kopieren (sieht aus wie `postgresql://postgres.xxx:****@aws-...:5432/postgres`).
3. Lokal mit Postgres-Tools (`pg_dump`):

```bash
# Nur Schema (DDL ohne Daten)
pg_dump --schema-only --no-owner --no-privileges \
  "postgresql://postgres.xxx:****@aws-...:5432/postgres" > schema.sql

# Nur Daten (für ausgewählte Tabellen)
pg_dump --data-only --no-owner --no-privileges \
  --table=accounts --table=casino_scores --table=suika_scores \
  "postgresql://postgres.xxx:****@aws-...:5432/postgres" > daten.sql

# Komplett (Schema + Daten)
pg_dump --no-owner --no-privileges \
  "postgresql://postgres.xxx:****@aws-...:5432/postgres" > backup_full.sql
```

> `pg_dump` muss installiert sein (Postgres Client Tools, Version ≥ 15).
> Auf Windows: PostgreSQL-Installer oder `winget install PostgreSQL.PostgreSQL`.

## 4. Wiederherstellen / neues Projekt aufbauen

Falls du auf ein **neues Supabase-Projekt** umziehst:

1. Neues Projekt anlegen.
2. Im SQL-Editor `supabase/SETUP_COMPLETE.sql` aus diesem Repo komplett
   einfügen und ausführen → Schema + Funktionen + Policies werden gebaut.
3. Vorher exportierte Daten zurückspielen:
   - Per Table-Editor: **Import data → CSV** und die Datei wählen.
   - Per SQL: `copy accounts from '/tmp/accounts.csv' csv header;` (psql/Server).
   - Per `pg_dump`-Backup: `psql "<URI>" < backup_full.sql`.
4. Mindestens einen Account zum Dev machen, damit das Dev-Panel funktioniert:
   ```sql
   update accounts set role = 'dev' where username = 'nico';
   ```
5. In `env.js` lokal die neuen `SUPABASE_URL` und `SUPABASE_ANON_KEY`
   eintragen (zu finden unter **Project Settings → API**).

## 5. Was NICHT exportiert/migriert werden kann

- **Klartext-Codes**: Sind bcrypt-gehasht (`accounts.code_hash`). Du kannst
  die Hashes 1:1 mitnehmen – sie funktionieren auch im neuen Projekt, solange
  `pgcrypto` aktiv ist (`SETUP_COMPLETE.sql` macht das).
- **Realtime-Channel-Subscriptions / Presence-State**: lebt nur im Speicher
  des Realtime-Servers. Migriert sich nicht; läuft im neuen Projekt einfach
  weiter, sobald die Clients connecten.
- **Storage/Files** (falls genutzt): separat über Storage-API exportieren.

## 6. Wichtige Hinweise

- `SETUP_COMPLETE.sql` ist **idempotent**. Du kannst es auch auf der
  bestehenden DB laufen lassen, ohne dass etwas verloren geht (existierende
  Tabellen werden nicht überschrieben).
- Der `pgcrypto`-Extension-Befehl ganz oben ist Voraussetzung für die Codes.
- Nach dem Import auf neuem Projekt: einmal `casino_bankpot`-Wert prüfen
  (sollte 1 Zeile mit `id=1` haben).
