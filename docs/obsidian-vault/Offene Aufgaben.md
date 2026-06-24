# Offene Aufgaben

Konkrete To-dos aus der Analyse als **Checklisten-Sicht** (Tasks-Plugin,
[[Obsidian-Plugins#Tasks]]). Priorität spiegelt `CODE_AUDIT.md`.

> 📊 **Strukturierte Einzel-Tasks** (mit Status/Aufwand/Backlinks) liegen unter
> `Project Management/` und erscheinen auf dem [[Project Dashboard]]. Diese Seite
> hier ist die schnelle Häkchen-Liste; die kanonische Quelle pro Problem ist die
> jeweilige `BUG-/TD-/FEAT-/TODO-`Notiz.

→ Verwandt: [[Project Dashboard]] · [[Roadmap]] · [[Troubleshooting]] · [[Entscheidungen]]

## P0 — kritisch (Sicherheit)

- [ ] `env.js` aus Git-Tracking entfernen (`git rm --cached env.js`) — steht in `.gitignore`, ist aber getrackt #task 🔺
- [ ] Supabase-Anon-Key **rotieren**, da er in der Git-Historie liegt #task 🔺
- [ ] Prüfen, dass **kein** `service_role`-Key irgendwo eingecheckt ist #task 🔺

## P1 — wichtig (Doku/Realität & Offline)

- [ ] `scripts/ci-check.js` wiederherstellen (von `package.json` referenziert, fehlt) #task 🔼
- [ ] `.github/workflows/ci.yml` anlegen (readme behauptet es) #task 🔼
- [ ] `sw.js`-Precache vervollständigen: poker, hilo, keno, craps, horses, overunder, wheel #task 🔼
- [ ] `sw.js`-Version hochzählen nach Precache-Änderung #task 🔼
- [ ] `netlify.toml`-Redirects für alle Spiele ergänzen (chess, quoridor, battleships, casino-Subspiele) #task 🔼

## P2 — sinnvoll (Aufräumen/Konsistenz)

- [ ] TurboRush Test-/Dev-Dateien entfernen oder nach `games/turborush/dev/` verschieben (`test.html`, `test-geometry.html`, `test-preview.html`, `seed-lab.html`, `src/seed-test.js`, `src/geometry-test.js`, `src/seed-lab.js`, `src/track-preview.js`) #task
- [ ] `_tt.mjs` als echten Test integrieren oder nach `scripts/` verschieben (Port 3100 vs 3000 angleichen) #task
- [ ] `casino/shared/*.sql` mit `supabase/` konsolidieren (Schema-Duplikat) #task
- [ ] Doppelte Sprites prüfen: `skyward-defense/assets/towers/spike.svg` vs `spikes.svg` #task
- [ ] Alte verstreute READMEs in diesen Vault zusammenführen (`readme.md`, `games/chess/README.md`) #task

## P3 — optional (Politur)

- [ ] `setup.sql` als „legacy" markieren, da `SETUP_COMPLETE.sql` maßgeblich ist #task
- [ ] Hub-Verlinkung aller spielbaren Spiele vereinheitlichen #task
- [ ] Vault: `.vscode/settings.json` teilen (aktuell in `.gitignore`) #task

> Details, Risiken & betroffene Dateien stehen in `CLEANUP_PLAN.md` (Cleanup)
> und `CODE_AUDIT.md` (Code/Security). **Nichts gelöscht ohne diese Pläne.**
