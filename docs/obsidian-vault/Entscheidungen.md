# Entscheidungen (ADR)

Architektur-Entscheidungen, aus Code & Kommentaren rekonstruiert. Format:
Kontext → Entscheidung → Konsequenz. Neue ADRs unten anhängen (Templater-Template
empfohlen, [[Obsidian-Plugins#Templater]]).

→ Verwandt: [[Architektur]] · [[Datenbank]] · [[Roadmap]]

## ADR-001 — Kein Build-System, statische Auslieferung
- **Kontext:** Viele kleine, eigenständige Spiele; Einfachheit & schnelles Deploy.
- **Entscheidung:** Reines HTML/JS/CSS, `publish = "."`, kein Bundler.
- **Konsequenz:** ✅ Null Build-Komplexität, sofortige Updates. ⚠️ Kein Tree-Shaking/Minify; große Inline-HTMLs (`spioniro/index.html` ~117 KB, `uno/index.html` ~115 KB).

## ADR-002 — Eigenes Auth statt Supabase Auth
- **Kontext:** Party-Spiele, niedrige Hürde, kein E-Mail-Zwang.
- **Entscheidung:** Username + 4-Zeichen-Code, serverseitig bcrypt; Logik in RPCs.
- **Konsequenz:** ✅ Sehr niedrige Einstiegshürde. ⚠️ Eigenes Brute-Force-/Lock-Handling nötig (umgesetzt). Siehe [[API#Account]].

## ADR-003 — Sicherheit über RLS + RPCs, Anon-Key öffentlich
- **Kontext:** Statisches Frontend kann keine Secrets halten.
- **Entscheidung:** Nur Anon-Key im Client; alle sensiblen Operationen als `SECURITY DEFINER`-RPCs; RLS auf allen Tabellen.
- **Konsequenz:** ✅ Kein Secret-Leak möglich (per Design). ⚠️ Logik-Korrektheit liegt vollständig in den RPCs. Siehe [[Datenbank#Sicherheit (RLS)]].

## ADR-004 — Optimistischer Auto-Login + Beacon-Save
- **Kontext:** „Kurz abgemeldet"-Flackern und Datenverlust beim Tab-Close vermeiden.
- **Entscheidung:** Snapshot cachen → sofort eingeloggt; Server-Refresh mit Retry/Backoff; pending Saves beim `pagehide` via `fetch+keepalive`.
- **Konsequenz:** ✅ Robuste UX. ⚠️ Mehr Zustandslogik in `account.js`. Siehe [[Komponenten#account.js]].

## ADR-005 — Globaler Online-Counter via Presence
- **Kontext:** „X online" über alle Seiten konsistent zeigen.
- **Entscheidung:** Ein Presence-Channel `spielehub-online`, sessionStorage-Cache, 5 s-Entprellung.
- **Konsequenz:** ✅ Kein „0→5"-Sprung; Seitenwechsel zählt nicht doppelt. Siehe [[Komponenten#hub-online.js]].

## ADR-006 — Service Worker network-first für HTML
- **Kontext:** Statisches Hosting, aber Updates sollen sofort sichtbar sein.
- **Entscheidung:** HTML network-first, Bilder cache-first; gestaffelter Navigations-Fallback (gegen „Casino-Hub-Loop").
- **Konsequenz:** ✅ Sofort-Updates. ⚠️ Precache-Liste muss manuell gepflegt werden — aktuell unvollständig (siehe `CODE_AUDIT.md` P1).

## ADR-007 — Beta-Guard für Alpha-Spiele
- **Kontext:** Unfertige Spiele nicht öffentlich, aber per Direktlink testbar.
- **Entscheidung:** `beta-guard.js` sperrt clientseitig für Nicht-Dev/Support.
- **Konsequenz:** ✅ Einfacher Gate. ⚠️ **Clientseitig** — kein harter Schutz (Code liegt im Browser). Für echten Schutz müsste die Datenlieferung serverseitig gated sein.

---

## Template für neue ADRs

```
## ADR-00X — <Titel>
- **Kontext:** …
- **Entscheidung:** …
- **Konsequenz:** ✅ … ⚠️ …
```
