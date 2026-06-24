# Datenbank

Backend ist **Supabase** (gehostetes Postgres). **Kein eigener App-Server** —
das Frontend spricht direkt über den öffentlichen Anon-Key. Schutz durch
**Row Level Security (RLS)** + serverseitige **RPCs** (siehe [[API]]).

→ Verwandt: [[Architektur]] · [[API]] · [[Deployment]]

## Setup-Dateien (`supabase/`)

| Datei | Zweck |
|-------|-------|
| `SETUP_COMPLETE.sql` | **Maßgebliches Vollschema** — 14 Tabellen, RLS, Trigger, alle RPCs, Singleton-Initialisierer |
| `setup.sql` | Älteres Basis-Setup (teilweise von SETUP_COMPLETE abgelöst) |
| `admin_tools_setup.sql` | Admin-/Dev-RPCs (Profile inspizieren/bearbeiten) |
| `chess_setup.sql` | Schach-Tabellen/RPCs |
| `configure_realtime_hybrid.sql` | Realtime-Konfiguration |
| `fix_admin_list_ambiguous.sql`, `fix_chess_*.sql` | Punktuelle Migrationen/Bugfixes |
| `EXPORT_GUIDE.md` | Anleitung Export/Migration/Neuaufbau |
| `games/casino/shared/SUPABASE_SCHEMA.sql` | **Casino-Teilschema (4 Tabellen)** — Teilmenge von SETUP_COMPLETE, siehe `CLEANUP_PLAN.md` |
| `games/casino/shared/SUPABASE_MIGRATION_CODE_AND_ROLES.sql` | Casino-Migration |

> Frische Instanz: `SETUP_COMPLETE.sql` ist die Quelle der Wahrheit. Details: [[Deployment#Supabase aufsetzen]].

## Schema-Übersicht

```mermaid
erDiagram
  accounts ||--o{ account_admin_audit : "audit"
  accounts ||--o{ casino_scores : "leaderboard"
  accounts {
    text username PK
    text display_name
    text code_hash "bcrypt"
    text role "dev|support|null"
    bool locked
    jsonb highscores
    int balance_cents
  }
  casino_scores { text username FK; int score; bool public }
  casino_bankpot { int singleton; numeric pot_cents }
  suika_scores { text username; int score }
  lobbies ||--o{ lobby_members : has
  uno_rooms ||--o{ uno_room_members : has
  race_lobbies ||--o{ race_positions : has
  poker_rooms { uuid id; jsonb state }
  battleships_rooms { uuid id; jsonb state }
  system_flags { text key PK; jsonb value }
```

## Tabellen (aus `SETUP_COMPLETE.sql`, 14 Stück)

| Tabelle | Inhalt |
|---------|--------|
| `accounts` | Username, Anzeigename, bcrypt-Code-Hash, Rolle, Lock, Highscores (jsonb), Casino-Balance |
| `account_admin_audit` | Audit-Log für Admin-Aktionen (ohne Klartext-Code) |
| `casino_scores` | Casino-Leaderboard (public/private) |
| `casino_bankpot` | Globaler Casino-Bankpot (Singleton) |
| `suika_scores` | Suika-Highscores |
| `lobbies`, `lobby_members` | Spioniro-Lobbys |
| `uno_rooms`, `uno_room_members` | UNO-Räume |
| `race_lobbies`, `race_positions` | TurboRush-Multiplayer |
| `poker_rooms` | Casino-Poker-Räume |
| `battleships_rooms` | Schiffe-versenken-Räume |
| `system_flags` | Globale Schalter (z.B. `realtime_overloaded`) |

### Multiplayer-Tabellen

`lobbies/lobby_members`, `uno_rooms/uno_room_members`,
`race_lobbies/race_positions`, `poker_rooms`, `battleships_rooms`. Bewusst offene
RLS (Räume), Logik im Client. Aufräumen via `cleanup_old_*`-RPCs ([[API]]).

## Sicherheit (RLS)

- Alle Tabellen mit **RLS aktiv**.
- Lese-/Schreibrechte minimal; Schreiben sensibler Daten nur über RPCs.
- `casino_scores`: öffentlich nur SELECT; Upload über `casino_score_submit_verified`.
- **Anon-Key öffentlich sicher**; `service_role` **nie** ins Frontend.

→ RPCs, die diese Tabellen bedienen: [[API]].
