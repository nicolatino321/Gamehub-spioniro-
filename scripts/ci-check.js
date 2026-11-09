#!/usr/bin/env node
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const required=[
  'pencil-hint.js','pencil-hint.css',
  'games/solitaire/index.html','games/solitaire/style.css','games/solitaire/engine.js','games/solitaire/store.js','games/solitaire/net.js','games/solitaire/game.js','supabase/schema/68_solitaire.sql',
  'index.html','manifest.webmanifest','sw.js',
  'games/connect-four/index.html','games/connect-four/game.js',
  'games/estimation/index.html','games/estimation/game.js','games/estimation/estimation-input.js','games/estimation/calculator.js','games/estimation/style.css',
  'games/wordle/index.html','games/wordle/game.js',
  'games/party/index.html','games/party/party.js',
  'games/shared/game-shell.css','games/shared/room-net.js',
  'supabase/schema/55_game_rooms.sql','supabase/schema/60_estimation_questions.sql',
  'supabase/seed/estimation_questions.sql',
  'games/draw/index.html','games/draw/game.js','games/draw/board.js','games/draw/logic.js','games/draw/style.css','supabase/schema/62_draw_guess.sql','supabase/seed/draw_words.sql',
  'games/sudoku/index.html','games/sudoku/game.js','games/sudoku/engine.js','games/sudoku/style.css','supabase/schema/61_sudoku_daily.sql','games/battleships/index.html','games/battleships/game.js','games/suika/game.js',
  'games/chess/bots.js','games/chess/bot-engine.js','games/chess/bot-worker.js',
  'games/blockboom/index.html','games/blockboom/style.css','games/blockboom/logic.js','games/blockboom/store.js','games/blockboom/net.js','games/blockboom/fx.js','games/blockboom/input.js','games/blockboom/leaderboard.js','games/blockboom/game.js','supabase/schema/65_blockboom.sql'
];
for(const file of required){if(!fs.existsSync(path.join(root,file)))throw new Error(`Pflichtdatei fehlt: ${file}`)}
for(const file of ['package.json','manifest.webmanifest'])JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
for(const file of required.filter(x=>x.endsWith('.js'))){const check=spawnSync(process.execPath,['--check',path.join(root,file)],{encoding:'utf8'});if(check.status!==0)throw new Error(`${file}: ${check.stderr||check.stdout}`)}
// Schätzfragen-Katalog: 500 Fragen, 50 Daily, keine Duplikate, generierte SQL aktuell
{const r=spawnSync(process.execPath,[path.join(root,'scripts','build-estimation-questions.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Schätzfragen: Zahleneingabe, Einheiten und Taschenrechner (reine Logik)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-estimation-input.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Imposter: Wortliste bereinigt (keine Dubletten/Entfernen-Liste)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','clean-imposter-words.mjs'),'--check'],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Zeichnen & Raten: Punkteformel, Antwortvergleich, Zeichen-Ops, Wortliste (≥ 1.000 Begriffe, SQL aktuell)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-draw-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-stille-post-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Schach-Bots: Such-Engine (Perft, Zuglisten = engine.js, Taktik, legale Züge aller Bot-Stufen)
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-chess-bot-engine.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
// Block Boom: Regeln, Punkte, Combos, Blockgenerierung, Speicher-Abgleich, Formen = SQL
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-blockboom-logic.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
console.log(`CI-Check: ${required.length} Pflichtdateien, JSON und JavaScript-Syntax OK.`);
{const r=spawnSync(process.execPath,[path.join(root,'scripts','test-solitaire.mjs')],{encoding:'utf8'});if(r.status!==0)throw new Error(r.stderr||r.stdout)}
