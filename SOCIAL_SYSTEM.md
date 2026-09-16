# Zentrales Social-System

Stand: 16. September 2026

## Architektur

Die bestehende Account-Anmeldung bleibt unveraendert. Technische Identitaet ist
immer `accounts.id` (`uuid`); Username und Anzeigename dienen nur Anmeldung und
Darstellung. Alle Social-Schreib- und Lesezugriffe laufen ueber RPCs, die den
bestehenden Username/Code-Nachweis serverseitig pruefen. Direkter Data-API-Zugriff
auf Social-Tabellen ist fuer `anon` und `authenticated` gesperrt.

`social.js` ist die gemeinsame Browser-Schicht. Spiele melden nur ihren
generischen Kontext (`gameId`, `lobbyId`, `matchId`, Join-URL, Kapazitaet,
Late-Join und Join-Berechtigung). Freunde, Presence, Einladungen, Chat,
Notifications und Rejoin werden nicht pro Spiel neu implementiert.

## Datenbank

Erweitert wird `accounts` um:

- `avatar_id`, `bio`, `status_text`, `updated_at`
- `default_join_permission`
- `show_online_status`, `show_current_game`, `show_profile`

Neu sind:

- `avatars`: erweiterbarer Katalog fuer Emoji-, Bild- und animierte Avatare
- `user_badges`: `verified` und `developer`, immer an `user_id`
- `friendships`: Anfragen und angenommene Freundschaften
- `user_blocks`: gegenseitige Interaktionssperren
- `presence_sessions`: eine Presence-Zeile pro Browser-Tab
- `game_invites`: generische, zehn Minuten gueltige Spieleinladungen
- `messages`: kompakter Freund-zu-Freund-Chat mit Lesestatus
- `notifications`: zentrales Notification Center
- `active_game_sessions`: genau eine zentrale aktive Session pro Nutzer
- `social_rate_limits`: einfache serverseitige Spam-Bremse

`account_highscores_top` liefert die aktuelle Identitaet dynamisch aus
`accounts`, `avatars` und `user_badges`. Namens-, Avatar- und Badge-Aenderungen
werden damit nicht in Leaderboard-Zeilen dupliziert.

Die additive Migration liegt in `supabase/schema/05_social.sql`; die generierte
Gesamtdatei `supabase/SETUP_COMPLETE.sql` ist aktuell. Die Social-Tabellen und
der nachgelagerte Invite-/Avatar-Fix sind im Live-Projekt eingespielt.

## Zentrale Services

`window.SpioniroSocial` stellt bereit:

- `ProfileService`
- `FriendService`
- `PresenceService`
- `InviteService`
- `ChatService`
- `NotificationService`
- `LobbyJoinService`
- `RejoinService`

Die UI umfasst Freunde, Anfragen, Suche, Profile und Datenschutz, Avatarwahl im
Konto-Tab `Sozial`, Einladungen, Notifications, Quick Chat, Quick Messages sowie
den Rejoin-Dialog.
Desktop verwendet ein rechtes Panel und separates Chatfenster; mobil ein
Bottom Sheet und Vollbild-Chat.

## Spielintegration

Vollstaendig an den zentralen Spielkontext angebunden:

- Memory: Account-Avatar, Lobby-/Spiel-Presence, Einladungslink und Rejoin-Link
- Schach: Lobby-/Spiel-Presence, Join-Link und DB-basiertes Rejoin
- Spioniro: Account-Identitaet, Lobby-/Spiel-Presence, Join-Link und State-Reload
- Schiffe versenken: Lobby-/Spiel-Presence, Join-Link und DB-basiertes Rejoin

Globales Social-Panel vorhanden, Lobby-Adapter noch offen:

- Color Clash (UNO)
- Turbo Rush

Noch offen fuer die letzte Integrationsrunde:

- Spielerzeilen in allen Lobbys direkt als Profil-Aktion anklickbar machen
- Profilaufruf direkt aus jeder Leaderboard-Zeile
- Avatar/Badges in den alten Schach- und Schiffe-Spielerobjekten mitfuehren
- Vollstaendige persistente Board-Wiederherstellung fuer Memory; aktuell wird
  die Lobby/der Kanal wieder betreten, der Board-State lebt aber weiterhin bei
  den verbundenen Peers

## Realtime und Presence

- Supabase Realtime Presence wird mit einem eindeutigen Schluessel pro Tab
  verwendet.
- Ein Heartbeat aktualisiert alle 15 Sekunden die autoritative
  `presence_sessions`-Zeile; nach 45 Sekunden gilt sie als offline.
- Mehrere Tabs bleiben unabhaengig aktiv. Das Schliessen eines Tabs setzt den
  Nutzer daher nicht offline, solange ein anderer Tab Heartbeats sendet.
- Realtime Broadcasts sind nur Aktualisierungssignale. Danach werden Daten
  erneut ueber geschuetzte RPCs geladen; ungepruefte Broadcast-Payloads werden
  nie als Freundes-, Chat- oder Invite-Daten uebernommen.
- Zusaetzlich gibt es einen 12-Sekunden-Abgleich als Fallback fuer Reconnects
  und verlorene Broadcasts.

## Behandelte Randfaelle

- Keine Selbstanfrage, keine doppelte Freundschaft und saubere Gegenanfrage
- Blockierte Nutzer koennen nicht anfragen, schreiben, einladen oder beitreten
- Join nur fuer Freunde und nur bei erlaubter Presence, freiem Platz und
  erlaubtem Late Join
- Abgelaufene und doppelte Einladungen werden abgefangen
- Join-URLs muessen auf derselben Origin liegen
- Chat ist auf Freunde, 300 Zeichen und 30 Nachrichten pro Minute begrenzt
- Anfragen und Einladungen besitzen eigene Rate Limits
- Datenschutz wird serverseitig fuer Profil, Online- und Spielstatus angewandt
- Rejoin fuehrt nie automatisch weiter; der Nutzer entscheidet im Dialog
- Explizites Verlassen bzw. Spielende markiert die aktive Session entsprechend
- Gaeste sehen den Login-Hinweis und erhalten keine persistenten Social-Daten

## Verifikation

Durchgefuehrt wurden:

- JavaScript-Syntaxpruefung fuer Social-Schicht, Server, UI-Test und die drei
  externen Spielskripte
- Inline-Skript-Syntaxpruefung fuer Hub, Spioniro, Color Clash und Turbo Rush
- Generierung und Aktualitaetspruefung von `SETUP_COMPLETE.sql`
- `git diff --check`
- Playwright-UI-Test mit simuliertem Account/Freund bei 1440 x 900 und
  390 x 844, jeweils fuer Freunde-Panel und Chat
- Browser-Smoke-Test der Social-Schicht auf Memory, Schach, Schiffe versenken,
  Spioniro, Color Clash, Turbo Rush, Suika, Chicken Cross und HiLo
- Visuelle Kontrolle von Freunde-Panel, Chat, Konto-Tab `Sozial` sowie den
  Casino-Topbars unter `test-artifacts/`

Erst nach Einspielen der Live-Migration koennen die RPC-Integrationsfaelle
(echte Anfragen, Presence, Invites, Chat, Rechte und Rejoin) gegen Supabase
endgueltig getestet werden.
