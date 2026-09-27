#!/usr/bin/env node
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const required=[
  'index.html','manifest.webmanifest','sw.js',
  'games/connect-four/index.html','games/connect-four/game.js',
  'games/estimation/index.html','games/estimation/game.js',
  'games/wordle/index.html','games/wordle/game.js',
  'games/party/index.html','games/party/party.js',
  'games/shared/game-shell.css','games/shared/room-net.js',
  'supabase/schema/55_game_rooms.sql'
];
for(const file of required){if(!fs.existsSync(path.join(root,file)))throw new Error(`Pflichtdatei fehlt: ${file}`)}
for(const file of ['package.json','manifest.webmanifest'])JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
for(const file of required.filter(x=>x.endsWith('.js'))){const check=spawnSync(process.execPath,['--check',path.join(root,file)],{encoding:'utf8'});if(check.status!==0)throw new Error(`${file}: ${check.stderr||check.stdout}`)}
console.log(`CI-Check: ${required.length} Pflichtdateien, JSON und JavaScript-Syntax OK.`);
