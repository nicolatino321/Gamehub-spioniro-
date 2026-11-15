import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
mkdirSync('.cache/chess-analysis',{recursive:true});
function run(cmd,args,timeout=600000){const r=spawnSync(cmd,args,{stdio:'inherit',timeout});if(r.status!==0)throw Error(cmd+' failed: '+(r.error?.message||r.status));}
run('tar',['-cf','.cache/chess-analysis/service.tar','-C','server/chess-analysis','.']);
run('scp',['.cache/chess-analysis/service.tar','spioniro-pi:/home/nico/spioniro-chess-analysis.tar']);
run('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','mkdir -p /home/nico/spioniro-chess-analysis && tar -xf /home/nico/spioniro-chess-analysis.tar -C /home/nico/spioniro-chess-analysis && cd /home/nico/spioniro-chess-analysis && docker compose build && docker compose run --rm chess-analysis python -m unittest -v && docker compose up -d']);
run('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=8','spioniro-pi','mkdir -p /home/nico/supabase-project/volumes/functions/chess-analysis']);
run('scp',['supabase/functions/chess-analysis/index.ts','spioniro-pi:/home/nico/supabase-project/volumes/functions/chess-analysis/index.ts']);
console.log('Analysis backend deployed. Website files remain local.');
