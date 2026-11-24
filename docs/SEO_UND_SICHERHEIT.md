# SEO und Sicherheit – Prüfung und Umsetzung (24.11.2026)

Geprüft wurde eine 33-Punkte-Liste (SEO, Auffindbarkeit, Sicherheit, Betrieb) am Code,
am Datenbankschema, an der Live-Seite `spioniro.de` und – nur lesend – am Raspberry Pi.
Dieses Dokument hält fest, **was gefunden wurde, was geändert ist, wie man es prüft und
was noch von Hand zu tun ist**.

Kurzfassung:

- **Drei ernste Lücken** sind im Code geschlossen: öffentlich abrufbare interne Dateien
  (SEC-004), durchprobierbare 4-Zeichen-Codes (SEC-001), offene Schreibrechte auf
  Raumtabellen (SEC-003).
- **SEO-Grundlagen** sind jetzt für alle 52 Seiten zentral gepflegt und per CI geprüft.
- **Erledigt am 24.11.2026:** Backup-Skript und täglicher Cron auf dem Pi eingerichtet,
  erste Sicherung erstellt, Backup-Frist in der Datenschutzerklärung genannt.
- **Live seit 24.11.2026 (v345):** Migration Teil 1 eingespielt → Website veröffentlicht
  (Commit `13b1572`) → Migration Teil 2 eingespielt, danach live geprüft (siehe
  [Rollout](#rollout-reihenfolge-wichtig)).
- **Noch offen:** Google Search Console bestätigen (braucht das Google-Konto).

---

## Rollout-Reihenfolge (wichtig)

> **Durchgeführt am 24.11.2026:** Backup → Teil 1 → Deploy (`main` = `13b1572`, sw v345 nach
> ~30 s live) → Teil 2. Live geprüft: interne Dateien 404, eigene 404-Seite, saubere
> Rechtstext-URLs 200, Sicherheits-Header gesetzt; direkte Schreibzugriffe auf
> `uno_rooms`/`race_lobbies` liefern `permission denied`, `lobbies` ist nicht mehr lesbar;
> UNO-, Turbo-Rush- und Schach-RPCs mit Testräumen erfolgreich (Testräume entfernt);
> Hub, UNO, Turbo Rush, Imposter, Schach, Casino, Impressum ohne JS-Fehler.

Die Website ruft für UNO und Turbo Rush neue RPCs auf, und die Datenbank schließt die
alten direkten Schreibrechte. Damit es zu keinem Ausfall kommt, ist die Migration
zweigeteilt:

| Schritt | Was | Befehl |
|---|---|---|
| 1 | Backup ziehen | `ssh claude-pcnico 'docker exec supabase-db pg_dump -U postgres -d postgres -Fc --no-owner' > spioniro-vor-sicherheit.dump` |
| 2 | **Migration Teil 1** – ergänzt nur (Bremsen, neue RPCs, Schach als `SECURITY DEFINER`). Alte und neue Website laufen beide. | `ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/migrations/20261124120000_sicherheit_teil1.sql` |
| 3 | **Website veröffentlichen** (Netlify) | wie gewohnt |
| 4 | **Migration Teil 2** – schließt die offenen Policies | `ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < supabase/migrations/20261124120100_sicherheit_teil2.sql` |
| 5 | Live prüfen | siehe [Nach dem Rollout prüfen](#nach-dem-rollout-prüfen) |

`npm run test:security-migration` spielt genau diese Reihenfolge auf einer Datenbank im
alten Stand (Git `7389699`) durch und prüft nach Teil 1, dass alte **und** neue Clients
funktionieren, und nach Teil 2, dass keine offene Schreib-Policy übrig ist.

### Nach dem Rollout prüfen

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://spioniro.de/CLAUDE.md                     # 404
curl -s -o /dev/null -w "%{http_code}\n" https://spioniro.de/supabase/SETUP_COMPLETE.sql   # 404
curl -s -o /dev/null -w "%{http_code}\n" https://spioniro.de/gibtsnicht                    # 404 (eigene Seite)
curl -s -o /dev/null -w "%{http_code}\n" https://spioniro.de/impressum                     # 200
curl -sI https://spioniro.de/ | grep -i x-frame-options                                    # DENY
node scripts/measure-load.mjs https://spioniro.de                                          # Ladezeiten
```

Dazu einmal UNO und Turbo Rush online mit zwei Geräten anspielen (Lobby erstellen,
beitreten, bereit, Rennen/Runde, verlassen).

---

## Was noch von Hand zu tun ist

1. ~~Rollout~~ – **erledigt 24.11.2026** (siehe oben).
2. ~~Backup-Cron auf dem Pi einrichten~~ – **erledigt 24.11.2026** (Cron `37 3 * * *`, Kommentar
   `spioniro-backup`, alte Crontab in `~/backups/crontab-vor-backup-20261124.txt`); Frist in
   `legal-config.js` genannt. Vor der Migration zusätzlich `~/backups/spioniro-vor-sicherheit-20261124.dump`.
3. **Google Search Console**: Domain-Property `spioniro.de` anlegen, den angezeigten
   TXT-Eintrag `google-site-verification=…` beim Domain-Anbieter eintragen (dort liegen
   schon `apple-domain` und `v=spf1`), bestätigen, dann unter „Sitemaps“
   `https://spioniro.de/sitemap.xml` einreichen. Ein HTML-Tag ist nicht nötig.
4. **Kopie der Backups außer Haus** (empfohlen): Die Sicherungen liegen auf derselben
   SD-Karte wie die Datenbank. Gegen Kartendefekt hilft nur eine Kopie auf einem anderen
   Gerät oder in einem Cloud-Speicher.
5. *Optional:* In Cloudflare eine Rate-Limiting-Regel für
   `api.spioniro.de/rest/v1/rpc/account_login` (z. B. 30 Anfragen/Minute je IP) als
   zusätzliche Schicht vor der Datenbank-Bremse.

---

## Checkliste – Stand nach der Umsetzung

Legende: ✅ erfüllt (seit dem Rollout am 24.11.2026 live) · 👤 braucht einen Handgriff · – trifft nicht zu

| # | Punkt | Stand | Umsetzung / Nachweis |
|---|---|---|---|
| 1 | Saubere URLs | ✅ | Spiele unter `/games/<name>/`; Rechtstexte jetzt unter `/impressum`, `/datenschutz`, `/nutzungsbedingungen`, `/kontakt` verlinkt (44 Links umgestellt). Netlify liefert `x.html` für `/x` aus; `serve-local.mjs` macht es lokal gleich. |
| 2 | Ohne JavaScript lesbar | ✅ | Hub: statische Spieleliste mit 18 Links und Beschreibungen in `#gameSections` (wird bei JS durch die Kacheln ersetzt). Jede Spielseite: `<noscript>`-Hinweis mit Beschreibung und Link zum Hub. Rechtstexte waren schon statisch. |
| 3 | Eigener Title pro Seite | ✅ | 52 Seiten, alle eindeutig; für die 32 indexierten Seiten neue, beschreibende Titel (`seo-pages.mjs`). CI prüft Eindeutigkeit und Länge ≤ 70. |
| 4 | 404-Seite | ✅ | Neue `404.html` (Cartoon-Design, ohne JS lesbar, `noindex`). Die Regel `/* → /index.html 200` ist entfernt – vorher bekam jede falsche URL die Startseite mit Status 200 („Soft-404“). |
| 5 | Google Search Console | 👤 | Kein Bestätigungseintrag vorhanden (DNS geprüft). Schritte siehe oben. |
| 6 | Alt-Texte | ✅ | Die wenigen `<img>` haben `alt`; Icons sind SVG mit `aria-hidden`/`aria-label`. |
| 7 | Genau eine H1 | ✅ | Alle 32 indexierten Seiten haben genau eine `<h1>` (fehlende ergänzt `seo-sync` unsichtbar für Screenreader/Suchmaschinen; Turbo Rush „TIME TRIAL“ ist jetzt `<h2>`). CI prüft es. Ausnahme: Partieanalyse (Alpha, `noindex`) zeigt zwei H1 nie gleichzeitig. |
| 8 | Server-Side Rendering | ✅ (bewusst anders) | Kein Server-Rendering – das Projekt ist absichtlich ohne Build/Server. Stattdessen ist alles SEO-Relevante **statisch im HTML** (Titel, Meta, JSON-LD, H1, noscript, Spieleliste). Google rendert JavaScript zusätzlich. |
| 9 | robots.txt | ✅ | Erlaubt alles, verweist auf die Sitemap. Gesperrte Seiten steuern `noindex`-Tags, nicht robots.txt (sonst sähe Google das `noindex` nicht). |
| 10 | Mobil zuerst | ✅ | Responsives Cartoon-Design, Viewport-Tag auf allen Seiten. Die Zoom-Sperre in Spielen (`user-scalable=no`, `no-zoom.js`) ist bewusst (Doppeltipp/Pinch stört das Spielen). |
| 11 | Meta-Description | ✅ | Alle 52 Seiten haben genau eine (40–165 Zeichen); vorher fehlte sie auf ~30 Seiten. |
| 12 | Interne Links | ✅ | Hub verlinkt alle Live-Spiele statisch; 404-Seite verlinkt Hub und beliebte Spiele; jede Spielseite verlinkt den Hub. |
| 13 | Sitemap | ✅ | Wird aus `seo-pages.mjs` erzeugt: 32 URLs mit `lastmod` (vorher 12, z. B. fehlten Memory, Sudoku, Wordle, Casino, Schach). |
| 14 | Strukturierte Daten | ✅ | JSON-LD: Hub `WebSite` + `ItemList` aller Spiele; jede Spielseite `VideoGame` (kostenlos, Webbrowser, Genre, Herausgeber). Keine erfundenen Bewertungen. |
| 15 | Bilder komprimieren | ✅ | Alle ausgelieferten Spielgrafiken < 100 KB. 12 ungenutzte Playwright-Screenshots im Wurzelordner (~2 MB) entfernt, `.gitignore` verhindert neue. |
| 16 | Ladezeit unter 2 Sek. | ✅ | Messung live (`measure-load.mjs`): Spielseiten 0,6–1,1 s; Hub LCP 0,7–1,4 s, aber `load` 2,0–2,3 s wegen einer Ladekette. Hub lädt die Konto-/Social-Skripte jetzt parallel (Reihenfolge bleibt): mobil 4G **2,50 s → 1,57 s** (lokal). Live nach dem Rollout (24.11.2026, mobil 4G, `load`): Hub 1,16 s, Wordle 1,09 s, UNO 1,09 s, Block Boom 1,10 s; Desktop 0,35–0,67 s. |
| 17 | Vorschaubild für Links | ✅ | Neues `og-image.png` (1200×630, `npm run og:image`) + Open-Graph- und Twitter-Tags auf allen indexierten Seiten (vorher nur Startseite, mit Logo). |
| 18 | Ranking-Killer markieren | ✅ | `noindex` auf Beta/Alpha/Werkzeugseiten (DevArena, Minesweeper, Rush, Skyward, Evolution, Next, Quoridor, Geo-Suche, Seed-Lab, Schiffe versenken, Solitär …), Rechtstexten, 404, Admin. Testseiten von Turbo Rush liefern 404. Canonical-Tags auf allen indexierten Seiten. Soft-404 beseitigt. |
| 19 | Admin-Bereich absichern | ✅ | Admin-Konsole: eigener Schlüssel + Dev-Konto, 5 Fehlversuche → 10 Min. Sperre, Sitzung 30 Min., `noindex`. Das Konto dahinter ist jetzt zusätzlich durch SEC-001 geschützt. |
| 20 | Passwörter hashen | ✅ | Codes mit bcrypt (`crypt` + `gen_salt('bf')`), Admin-Schlüssel mit Kostenfaktor 12. |
| 21 | API-Keys raus aus dem Frontend | ✅ | Im Frontend nur der öffentliche Supabase-Key und der Google-Maps-Browser-Key. Maps-Key ist auf HTTP-Referrer beschränkt (geprüft: Web-Dienst lehnt ihn ab). Service-Key nur in der Edge Function. |
| 22 | Ausgabelimit für KI-API | – | Die Seite nutzt keine KI-API. |
| 23 | Fehler ohne Details | ✅ | Login meldet nur noch „Benutzername oder Code falsch“ (gleiche Laufzeit, verrät keine Namen). Das öffentlich abrufbare Komplettschema verschwindet mit SEC-004. Edge Functions geben nur allgemeine Meldungen. |
| 24 | Login auf jeder Route | ✅ | Kein Sitzungs-Token: Jede Konto-RPC prüft Name + Code selbst (jetzt mit Bremse); Admin über Sitzungstoken. Gäste-Räume (UNO, Turbo Rush, Schach) sind bewusst ohne Konto spielbar und jetzt auf RPCs mit Prüfungen beschränkt. |
| 25 | CORS einschränken | ✅ | Edge Functions nur `spioniro.de`/`www`/localhost. `/api/estimation-data` liefert öffentliche Zahlen mit `*` – unkritisch. |
| 26 | Eingaben serverseitig prüfen | ✅ | RPCs prüfen Form, Länge und Größe; neu: Raumcodes, Zustandsgröße, Positionswerte, Anzeigename ≤ 20. |
| 27 | Keine Passwörter in Logs | ✅ | Pi geprüft: `log_statement=ddl`, keine Slow-Query-Logs, `log_parameter_max_length_on_error=0` → RPC-Parameter (Codes) werden nie geloggt. Der Client loggt keine Codes. |
| 28 | Row Level Security an | ✅ | RLS war auf allen 70 Tabellen an, aber 9 Policies erlaubten mit `using (true)` jedem alles. Jetzt nur noch Lese-Policies, Schreiben über RPCs (SEC-003). |
| 29 | Pakete aktualisieren | ✅ | axe-core 4.14.1, playwright 1.65.1, supabase-CLI 3.4.0; `npm audit`: 0 Lücken; `npm outdated`: nichts. |
| 30 | Rate Limits | ✅ | Neu: Code-Fehlversuche (SEC-001), Registrierung (SEC-002). Vorhanden: Freundschaften, Einladungen, Nachrichten, Feedback, Admin-Login. |
| 31 | Uploads prüfen | ✅ | Profilbilder: Typ am Dateiinhalt (PNG/WebP), 64 B–64 KB; Storage-Bucket mit Größenlimit und erlaubten Typen; JSON-Spielstände mit Größenlimits. |
| 32 | Backups an | ✅ | Vorher nur manuelle Dumps vor Migrationen. Jetzt `scripts/pi-backup.sh` täglich um 3:37 per Cron auf dem Pi (geprüft, 14 Tage + 8 Wochen), erster Lauf 24.11.2026 OK (2,3 MB). Kopie außer Haus fehlt noch (Empfehlung). |
| 33 | Andere Lücken suchen | ✅ | Gefunden und behoben: interne Dateien öffentlich (SEC-004), Schach-RPCs ohne `SECURITY DEFINER`, fehlende Sicherheits-Header auf Verzeichnis-URLs. XSS-Stichprobe (Social, Konto, Admin, Draw) ohne Befund. Offene Folgeaufgaben siehe unten. |

---

## SEC-001 – Fehlversuch-Bremse für Konto-Codes

**Problem:** Ein Code hat 4 Zeichen aus A–Z/0–9 (≈ 1,7 Mio. Möglichkeiten). `account_login`
und rund 25 weitere RPCs prüften den Code ohne jede Begrenzung – wer einen Benutzernamen
kennt (die sind in Bestenlisten öffentlich), hätte den Code durchprobieren können.

**Warum es nicht einfach mit einer Zähler-Spalte ging:** Ein falscher Code endet mit
`raise exception`. Das rollt die ganze Transaktion zurück – also auch ein
`update accounts set failed_attempts = …`. (Die Spalten `failed_attempts`/`locked_until`
gab es, sie wurden für Konten nie gesetzt.)

**Lösung** (`supabase/schema/00_core.sql`, Abschnitt 2):

- `private.code_matches(code_hash, code)` ist die **einzige** Stelle, an der ein Konto-Code
  verglichen wird. Alle 27 Vergleiche in `00/05/30/40/45/46/50` sind umgestellt.
- Fehlversuche zählen in **Sequenzen** (`private.code_fail_0 … _1023`): `nextval`/`setval`
  werden bei einem Rollback nicht zurückgesetzt. Der Bucket ergibt sich aus dem bcrypt-Hash
  des Kontos (ändert sich mit jedem neuen Code); der Wert kodiert Zeitfenster und Anzahl.
- **20 Fehlversuche je 15 Minuten**, danach lehnt jede Prüfung für dieses Konto bis zum
  nächsten Fenster ab – auch mit richtigem Code, sonst wäre die Sperre wirkungslos.
  Ein Angreifer schafft so höchstens 80 Versuche pro Stunde (≈ 1 Jahr im Mittel).
- Meldung: „Zu viele falsche Codes. Bitte in 15 Minuten erneut versuchen.“ Sie enthält
  bewusst keines der Wörter, bei denen Clients abmelden („Code falsch“, „account locked“ …) –
  ein Angreifer kann Spieler also nicht gezielt ausloggen.
- Bewusster Nebeneffekt: Teilen sich zwei Konten einen der 1024 Buckets, trifft eine laufende
  Attacke beide für 15 Minuten.
- `account_login` antwortet für unbekannte Namen und falsche Codes gleich („Benutzername oder
  Code falsch“) und rechnet bei unbekanntem Namen einen Dummy-bcrypt (gleiche Laufzeit).

**Regel für neuen Code:** Konto-Codes nie mit `code_hash = crypt(...)` vergleichen, immer
`private.code_matches(...)`. `npm run ci:check` schlägt sonst fehl.

## SEC-002 – Bremse für neue Konten

`account_register` ruft `private.signup_rate_check()`: höchstens 10 neue Konten je Anschluss
und Stunde, 60 insgesamt je Stunde. Die IP kommt aus `cf-connecting-ip` (Cloudflare vor
`api.spioniro.de`, nicht fälschbar). Gespeichert wird nur ein SHA-256 aus IP + Tagesdatum,
nach 24 Stunden gelöscht; scheitert die Registrierung, zählt sie nicht. In der
Datenschutzerklärung ergänzt (Abschnitt Konto, Stand 24.11.2026).

## SEC-003 – Raumtabellen nur noch über RPCs

**Problem:** `uno_rooms`, `uno_room_members`, `race_lobbies`, `race_positions`, `chess_rooms`
(Schreiben) und `suika_scores` (Einfügen) hatten Policies `for all … using (true)`. Mit dem
öffentlichen Key konnte jeder mit **einer** Anfrage alle Räume löschen oder überschreiben.
`lobbies`, `lobby_members`, `poker_rooms` waren genauso offen, aber ungenutzt.

**Jetzt** (`85_sicherheit.sql`, Policies in `00_core.sql`/`10_chess.sql`):

| Tabelle | Lesen | Schreiben |
|---|---|---|
| `uno_rooms`, `uno_room_members` | direkt (Polling, Realtime) | `uno_room_create`, `uno_room_save`, `uno_room_seen`, `uno_leave_room` |
| `race_lobbies`, `race_positions` | direkt | `race_lobby_create`, `race_lobby_update` (mit `updated_at`-Abgleich), `race_lobby_delete_if_empty`, `race_position_upsert` (nur Mitglieder), `race_position_delete` |
| `chess_rooms` | direkt | bestehende `chess_*`-RPCs, jetzt `SECURITY DEFINER` + Größenprüfung |
| `suika_scores` | direkt (alte Bestenliste) | – (der Client schreibt dort nicht mehr) |
| `lobbies`, `lobby_members`, `poker_rooms` | – | – |

Die RPCs prüfen Raumcode (`^[A-Z0-9]{4,8}$`), dass der Zustand ein Objekt ist, und dessen
Größe (UNO/Schach 256 KB, Turbo Rush 64 KB). Clients: `games/uno/index.html`,
`games/turborush/multiplayer.js` (`?v=11`).

**Bewusstes Restrisiko (Folgeaufgabe SEC-005):** UNO und Turbo Rush bleiben clientseitig
autoritativ – wer einen Raumcode kennt, kann den Zustand **dieses einen** Raums ändern, und
Raumcodes sind über die Lese-Policy auflistbar (Realtime braucht sie). Die saubere Lösung ist
das Token-Modell, das Billard, Zeichnen & Raten und GeoGuessr schon nutzen.

## SEC-004 – Interne Dateien nicht mehr öffentlich

**Problem:** `netlify.toml` veröffentlicht das ganze Repo (`publish = "."`). Live abrufbar
waren u. a. `supabase/SETUP_COMPLETE.sql` (komplettes Schema mit allen Funktionen),
`CODE_AUDIT.md`, `CLAUDE.md`, `package.json`, `_tt.mjs`, `fermi-fragen.zip` – eine fertige
Schwachstellenliste für Angreifer.

**Jetzt:** Abschnitt 1 in `netlify.toml` liefert für interne Ordner (`supabase/`, `scripts/`,
`server/`, `docs/`, `netlify/`, `test-*`, `dist/`, `build/`, Punkt-Ordner) und einzelne
Dateien eine echte 404 (`force = true`). `npm run check:public` (Teil von `ci:check`) meldet
jede getrackte oder neue Datei, die nach Entwicklungsdatei aussieht (`.md`, `.sql`, `.mjs`,
`.zip`, `.log`, Testseiten …) und nicht gesperrt ist, und prüft umgekehrt, dass nichts
Benötigtes gesperrt ist. Lizenzhinweise (`NOTICE.md`) bleiben öffentlich.

Zusätzlich gelten die Sicherheits-Header jetzt für **alle** Pfade (vorher nur für `*.html`,
also nicht für `/` und `/games/x/`): `X-Frame-Options: DENY`, `Permissions-Policy`,
`nosniff`, `Referrer-Policy`. HSTS setzt Netlify selbst.

---

## SEO-System

Eine Quelle, ein Befehl, ein Check:

- **`scripts/seo-pages.mjs`** – je Seite: Datei, Pfad, `index` (ja/nein), Typ, Name, Titel,
  Beschreibung, Genre.
- **`npm run seo:sync`** (`scripts/seo-sync.mjs`) schreibt in jede Seite zwei markierte
  Blöcke und setzt den `<title>`:
  - `<!-- seo:head -->` description, robots, canonical, Open Graph, Twitter, JSON-LD
  - `<!-- seo:body -->` unsichtbare `<h1>` (nur wenn die Seite keine hat) + `<noscript>`
  - im Hub `<!-- seo:hub -->` die statische Spieleliste – gelesen aus `GAMES`/`CATEGORIES`
    in `index.html` (eine Quelle der Wahrheit)
  - außerdem `sitemap.xml`
  Doppelte Tags außerhalb der Blöcke entfernt das Skript. **Die Blöcke nie von Hand ändern.**
- **`npm run seo:check`** (Teil von `ci:check`) prüft: alles synchron, jede HTML-Datei
  eingetragen, jedes Hub-Spiel indexiert, eine H1, eine description (40–165 Zeichen),
  canonical, gültiges JSON-LD, eindeutige Titel ≤ 70 Zeichen.

**Neue Seite oder neues Spiel:** in `seo-pages.mjs` eintragen (indexiert oder `noindex`),
`npm run seo:sync`, fertig. Beta-Spiele bekommen `index: false`, bis sie live sind.

## 404-Seite und saubere Adressen

- `/404.html` liefert Netlify automatisch mit Status 404 für jede unbekannte Adresse.
  Die alte Fallback-Regel auf die Startseite ist entfernt; alle Einladungen laufen über
  `?join=…`, kein Spiel braucht pfadbasiertes Routing (geprüft). `/games/spioniro/lobby/*`
  bleibt für alte Links erhalten. Die toten Weiterleitungen hinter der alten Fallback-Regel
  (BUG-004) sind gelöscht – Netlify leitet `/games/x` selbst auf `/games/x/` um.
- Rechtstexte: Links auf `/impressum`, `/datenschutz`, `/nutzungsbedingungen`, `/kontakt`.
  Die Dateien heißen weiter `*.html`. Offline greift der Service Worker auf die gecachten
  `.html`-Dateien zurück.

## Ladezeit

`node scripts/measure-load.mjs [basis-url] [pfade…]` misst FCP, LCP, DOMContentLoaded und
`load` mit leerem Cache, einmal Desktop und einmal mobil (4G gedrosselt, 4× langsamere CPU).

Live vor der Änderung (24.11.2026):

| Seite | Desktop LCP / load | Mobil 4G LCP / load |
|---|---|---|
| `/` | 1,40 s / 2,03 s | 0,71 s / 2,33 s |
| `/games/wordle/` | 0,65 s / 0,66 s | 0,70 s / 0,95 s |
| `/games/uno/` | 0,68 s / 0,68 s | 1,02 s / 1,01 s |
| `/games/blockboom/` | 0,58 s / 0,73 s | 0,58 s / 1,09 s |

Ursache beim Hub: `env.js → supabase-js → player-identity → account → account-ui → social`
luden **nacheinander**. Jetzt laden sie parallel mit `async = false` (Ausführungsreihenfolge
und Callbacks bleiben gleich). Lokal gemessen, alt gegen neu: mobil `load` 2,50 s → 1,57 s.

## Backups

`scripts/pi-backup.sh` sichert die komplette Datenbank (`pg_dump -Fc`, ~2,3 MB), prüft
Mindestgröße und Lesbarkeit (`pg_restore -l`) und hebt 14 Tages- und 8 Sonntagsstände in
`~/backups/auto/` auf. Bei einem Fehler bleiben alte Stände unangetastet. Der Dump-Befehl
wurde am 24.11.2026 auf dem Pi trocken getestet.

Einrichten (einmalig):

```bash
scp scripts/pi-backup.sh claude-pcnico:~/backups/pi-backup.sh
ssh claude-pcnico 'chmod 700 ~/backups/pi-backup.sh && ~/backups/pi-backup.sh'
ssh claude-pcnico '(crontab -l; echo "37 3 * * * $HOME/backups/pi-backup.sh >> $HOME/backups/auto/backup.log 2>&1 # spioniro-backup") | crontab -'
```

Wiederherstellen (überschreibt die Datenbank – vorher aktuellen Stand sichern):

```bash
ssh claude-pcnico 'docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner' < spioniro-JJJJ-MM-TT.dump
```

---

## Bewusste Entscheidungen

- **Kein Server-Rendering**, sondern statisches SEO-HTML aus `seo-sync` – passt zum
  No-Build-Prinzip und reicht, weil Google JavaScript zusätzlich rendert.
- **Rechtstexte `noindex`** (wie vorher). Sie sind trotzdem verlinkt und erreichbar.
- **Zoom-Sperre in Spielen** bleibt (Spielbarkeit auf Touch-Geräten). Die Rechtstexte und
  die 404-Seite erlauben Zoom.
- **Unsichtbare H1** dort, wo das Spiel-Layout keine sichtbare Überschrift als `<h1>` hat –
  zugänglich für Screenreader, kein Eingriff ins Spiel-CSS.
- **Sequenzen statt Tabelle** für die Fehlversuch-Bremse (Rollback-fest, siehe SEC-001).

## Folgeaufgaben

| ID | Prio | Aufgabe |
|---|---|---|
| SEC-005 | P2 | UNO und Turbo Rush auf das Token-Modell (wie Billard/Draw) umstellen: Schreiben nur mit Mitglieds-Token, Raumliste nicht mehr öffentlich lesbar. |
| SEC-006 | P3 | Suika-Rekord kommt ungeprüft über `account_save` (`highscores.suika`). Serverseitige Plausibilitätsprüfung oder Replay wie bei Block Boom/2048. |
| OPS-001 | P2 | ~~Backup-Cron~~ erledigt 24.11.2026. Offen: Kopie der Sicherungen außer Haus (SD-Karten-Defekt). |
| OPS-002 | – | ~~Rollout Teil 1 → Website → Teil 2~~ – erledigt 24.11.2026. |
| SEO-001 | P1 | Google Search Console bestätigen, Sitemap einreichen, nach 1–2 Wochen Abdeckung prüfen. |
| TEST-001 | P3 | `npm run test:player-profiles` scheitert beim Schach-Matt-Overlay (`#endOverlay.show`) – auch auf dem unveränderten Stand `7389699`, also nicht durch diese Arbeit. |
| A11Y-001 | P2 | `test-readability.mjs` meldet 143 Kontrast-Verstöße (WCAG AA) – ausschließlich in Casino-Spielen, 75 davon in Roulette – und zwei abgeschnittene Titel auf dem Handy („Chicken Cross BETA“, „Pferdewette BETA“). Keines der betroffenen Elemente wurde in dieser Arbeit geändert; Hub und alle anderen Spiele: 0. |
| TEST-002 | P3 | `npm run test:smoke` (früher `_tt.mjs`, jetzt lauffähig) meldet 3 veraltete Casino-Layout-Erwartungen (Mines-Statistik, HiLo-Reihenfolge, Dock-Beschriftung) – ebenso auf `7389699`. Erwartungen an das neue Casino-Design anpassen. |

## Prüfbefehle

| Befehl | Prüft |
|---|---|
| `npm run ci:check` | u. a. `check:public`, `seo:check`, `db:check`, keine Code-Vergleiche ohne Bremse |
| `npm run test:security-sql` | Bremse, Login-Meldung, Registrierungs-Bremse, Rechte, alle neuen RPCs (44 Prüfungen, PGlite) |
| `npm run test:security-migration` | Migration Teil 1 + 2 auf altem Datenbankstand (21 Prüfungen) |
| `npm run test:turborush-rpc` | Turbo Rush schreibt nur über RPCs (Browser, Supabase-Attrappe) |
| `npm run test:legal` | Rechtstexte inkl. sauberer Adressen |
| `node scripts/measure-load.mjs` | Ladezeiten |

Für die SQL-Tests einmalig `npm i --no-save @electric-sql/pglite`.
