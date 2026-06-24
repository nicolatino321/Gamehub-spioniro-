---
title: Technical Debt
type: index
updated: 2026-06-24
tags: [index, tech-debt]
---

# Technical Debt — Übersicht

Sammelseite für technische Schulden. Die Einzel-Notizen liegen unter
`Project Management/Technical Debt/` und erscheinen automatisch auf dem
[[Project Dashboard]].

→ Verwandt: [[Project Dashboard]] · [[Architektur]] · [[Datenbank]] · [[Home]]

## Aktuelle Schulden

```dataview
TABLE WITHOUT ID
  file.link AS "Schuld",
  priority AS "Prio",
  area AS "Bereich",
  status AS "Status",
  effort AS "Aufwand"
FROM "Project Management/Technical Debt"
SORT priority ASC, file.name ASC
```

### Fallback (ohne Dataview)
- [[TD-001]] (P1) — Drei überlappende DB-Schema-Quellen
- [[TD-005]] (P1) — RLS/RPC nur im Backend verifizierbar
- [[TD-002]] (P2) — `innerHTML`/XSS-Oberfläche
- [[TD-003]] (P2) — Console-Noise
- [[TD-004]] (P2) — Monolithische Spieldateien
- [[TD-006]] (P3) — Inkonsistente Dev-Ports
- [[TD-007]] (P3) — `readme.md`-Drift

## Was zählt als Technical Debt?
Wartbarkeit, Architektur, Sicherheit-im-Bestand, Doppelungen, fehlende
Automatisierung — alles, was heute funktioniert, aber künftige Änderungen
verteuert. Reine Defekte → [[Project Dashboard|Bugs]]; neue/unfertige
Funktionalität → Features.
