#!/usr/bin/env node
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const required=[
  'imprint.html','datenschutz.html','nutzungsbedingungen.html','kontakt.html',
  'legal-config.js','legal-page.js','legal-nav.js','legal.css',
  'privacy.js',
  'pencil-hint.js','pencil-hint.css',
  'games/solitaire/index.html','games/solitaire/style.css','games/solitaire/logic.js','games/solitaire/net.js','games/solitaire/game.js','supabase/schema/68_solitaire.sql',
  'index.html','manifest.webmanifest','sw.js',
  'games/connect-four/index.html','games/connect-four/game.js',
  'games/estimation/index.html','games/estimation/game.js','games/estimation/estimation-input.js','games/estimation/calculator.js','games/estimation/style.css',
  'games/wordle/index.html','games/wordle/game.js','games/wordle/words.js','games/wordle/data/words.de.json','games/wordle/data/LICENSE-spielwoerter.txt','games/wordle/daily.js','supabase/schema/69_wordle_progress.sql',
  'games/party/index.html','games/party/party.js',
  'games/shared/game-shell.css','games/shared/room-net.js','games/shared/room-session.js','supabase/schema/72_room_reentry.sql','games/shared/account-game-sync.js','games/spioniro/profile-sync.js','games/sudoku/sync.js','supabase/schema/71_account_game_state.sql',
  'supabase/schema/55_game_rooms.sql','supabase/schema/60_estimation_questions.sql',
  'supabase/seed/estimation_questions.sql',
  'games/draw/index.html','games/draw/game.js','games/draw/board.js','games/draw/logic.js','games/draw/style.css','supabase/schema/62_draw_guess.sql','supabase/seed/draw_words.sql',
  'games/sudoku/index.html','games/sudoku/game.js','games/sudoku/engine.js','games/sudoku/style.css','supabase/schema/61_sudoku_daily.sql','games/battleships/index.html','games/battleships/game.js','games/battleships/style.css','games/suika/game.js',
  'games/billiard/index.html','games/billiard/style.css','games/billiard/engine.js','games/billiard/render.js','games/billiard/net.js','games/billiard/game.js','supabase/schema/84_billiard.sql',
  'changelog.js','feedback.js','supabase/schema/83_feedback.sql','scripts/check-changelog.mjs','games/geo/index.html','games/geo/style.css','games/geo/logic.js','games/geo/locations.js','games/geo/spots.js','scripts/generate-geo-spots.mjs','games/geo/net.js','games/geo/provider.js','games/geo/leaderboard.js','games/geo/online.js','games/geo/lobby.css','games/geo/game.js','games/geo/search/index.html','games/geo/search/search.css','games/geo/search/terms.js','games/geo/search/search.js','games/poker/index.html','games/poker/poker.css','games/poker/engine.js','games/poker/bots.js','games/poker/net.js','games/poker/game.js','supabase/schema/73_geoguessr.sql','supabase/schema/74_geo_rooms.sql','supabase/seed/geo_locations.sql',
  'games/chess/bots.js','games/chess/bot-engine.js','games/chess/bot-worker.js','games/chess/bot-progress.js','supabase/schema/70_chess_bot_progress.sql',
  'games/chess-analysis/index.html','games/chess-analysis/game.js','games/chess-analysis/style.css','server/chess-analysis/analysis.py','server/chess-analysis/app.py','server/chess-analysis/Dockerfile','server/chess-analysis/requirements.txt','server/chess-analysis/COPYING.txt','supabase/functions/chess-analysis/index.ts',
  'games/chess-lab/index.html','games/chess-lab/game.js','games/chess-lab/engine.js','games/chess-lab/pieces.js','games/chess-lab/bots.js','games/chess-lab/bot-engine.js','games/chess-lab/bot-worker.js','games/chess-lab/net.js','games/chess-lab/bot-progress.js','games/chess-lab/lab-review.js','games/chess-lab/lab-prefs.js','games/chess-lab/lab.css',
  'games/blockboom/index.html','games/blockboom/style.css','games/blockboom/logic.js','games/blockboom/store.js','games/blockboom/net.js','games/blockboom/fx.js','games/blockboom/input.js','games/blockboom/leaderboard.js','games/blockboom/game.js','supabase/schema/65_blockboom.sql',
  'games/2048/index.html','games/2048/style.css','games/2048/logic.js','games/2048/store.js','games/2048/net.js','games/2048/leaderboard.js','games/2048/game.js','supabase/schema/76_g2048.sql','ban-ui.js','supabase/schema/77_account_bans.sql','supabase/migrations/20261115210000_account_bans.sql',
  'games/minesweeper/index.html','games/minesweeper/style.css','games/minesweeper/logic.js','games/minesweeper/board.js','games/minesweeper/match.js','games/minesweeper/net.js','games/minesweeper/room.js','games/minesweeper/game.js','supabase/schema/78_minesweeper.sql','supabase/migrations/20261117120000_minesweeper.sql',
  'games/one-in-a-million/index.html','games/one-in-a-million/style.css','games/one-in-a-million/logic.js','games/one-in-a-million/world.js','games/one-in-a-million/net.js','games/one-in-a-million/game.js','supabase/schema/86_one_in_a_million.sql','supabase/seed/oiam_questions.sql','supabase/seed/oiam/dataset.json','supabase/seed/oiam/ids.json','scripts/oiam/questions.mjs',
  'games/skyward-defense/index.html','games/skyward-defense/style.css','games/skyward-defense/js/towers.js','games/skyward-defense/js/enemies.js','games/skyward-defense/js/maps.js','games/skyward-defense/js/sim.js','games/skyward-defense/js/art.js','games/skyward-defense/js/render.js','games/skyward-defense/js/audio.js','games/skyward-defense/js/progress.js','games/skyward-defense/js/app.js','supabase/migrations/20261117180000_skyward_progress.sql',
];
for(const file of required){if(!fs.existsSync(path.join(root,file)))throw new Error(`Pflichtdatei fehlt: ${file}`)}
for(const file of ['package.json','manifest.webmanifest'])JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
for(const file of required.filter(x=>x.endsWith('.js'))){const check=spawnSync(process.execPath,['--check',path.join(root,file)],{encoding:'utf8'});if(check.status!==0)throw new Error(`${file}: ${check.stderr||check.stdout}`)}
// Versionsverlauf: oberster Eintrag = sw.js-Version
{const r=spawnSync(process.execPath,[path.join(root,'scripts','check-changelog.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Schätzfragen-Katalog: 650 Fragen, 80 Daily, keine Duplikate, generierte SQL aktuell
{const r=spawnSync(process.execPath,[path.join(root,'scripts','build-estimation-questions.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Schätzfragen: Zahleneingabe, Einheiten und Taschenrechner (reine Logik)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-estimation-input.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Imposter: Wortliste bereinigt (keine Dubletten/Entfernen-Liste)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','clean-imposter-words.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Zeichnen & Raten: Punkteformel, Antwortvergleich, Zeichen-Ops, Wortliste (≥ 1.000 Begriffe, SQL aktuell)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-draw-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// GeoGuessr: Entfernung, Punkte, Rundenfolge, Ortspool (≥ 200 Orte, SQL-Seed aktuell)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-geo-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-stille-post-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Schach-Bots: Such-Engine (Perft, Zuglisten = engine.js, Taktik, legale Züge aller Bot-Stufen)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-chess-bot-engine.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Block Boom: Regeln, Punkte, Combos, Blockgenerierung, Speicher-Abgleich, Formen = SQL
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-blockboom-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// 2048: Schieben, Verschmelzen, Zufall, Spielende, Replay, Speicher-Abgleich
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-2048-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Minesweeper: Generierung, sicheres erstes Feld, Flood-Fill, Flaggen, Chording, Sieg/Niederlage
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-minesweeper-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-minesweeper-match.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// One in a Million: Normalisierung, Tippfehler, Seltenheitsmodell, Zonen, Konfiguration = SQL, Datensatz; Seed-SQL aktuell
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-oiam-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
{const r=spawnSync(process.execPath,[path.join(root,'scripts','build-oiam-catalog.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Billard: deterministische Physik, Taschen, Platzieren, Ziellinie, 8-Ball-Regeln
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-billiard-engine.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Sicherheitsprüfung 24.11.2026 (docs/SEO_UND_SICHERHEIT.md)
for(const file of ['404.html','og-image.png','robots.txt','sitemap.xml','scripts/seo-pages.mjs','scripts/seo-sync.mjs','scripts/check-public-files.mjs','supabase/schema/85_sicherheit.sql','supabase/migrations/20261124120000_sicherheit_teil1.sql','supabase/migrations/20261124120100_sicherheit_teil2.sql','docs/SEO_UND_SICHERHEIT.md']){if(!fs.existsSync(path.join(root,file)))throw new Error(`Pflichtdatei fehlt: ${file}`)}
// SEC-004: keine internen Dateien öffentlich (netlify.toml-Sperren)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','check-public-files.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// SEO: Titel, Beschreibung, eine H1, canonical, JSON-LD, Sitemap aktuell, jede HTML-Seite eingetragen
{const r=spawnSync(process.execPath,[path.join(root,'scripts','seo-sync.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// DB: SETUP_COMPLETE.sql aus schema/ aktuell; keine Code-Prüfung ohne Fehlversuch-Bremse (SEC-001)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','build_setup.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
{const bad=fs.readdirSync(path.join(root,'supabase','schema')).filter(f=>f.endsWith('.sql')&&/code_hash\s*(<>|=)\s*(extensions\.)?crypt\(/.test(fs.readFileSync(path.join(root,'supabase','schema',f),'utf8')));if(bad.length)throw new Error('Code-Vergleich ohne private.code_matches in: '+bad.join(', '))}
console.log(`CI-Check: ${required.length} Pflichtdateien, JSON und JavaScript-Syntax OK.`);
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-solitaire.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}

{const r=spawnSync(process.execPath,[path.join(root,'scripts','update-wordle-words.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
