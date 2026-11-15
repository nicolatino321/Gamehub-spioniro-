// Migration/test bundle: changed legacy entry points plus the new account gateway.
import { readFileSync } from 'node:fs';
export function roomReentrySchema(){
  const root=new URL('../supabase/schema/',import.meta.url),parts=[];
  for(const [file,name]of [['55_game_rooms.sql','game_room_join'],['62_draw_guess.sql','draw_join'],['64_stille_post.sql','tel_join']]){
    const source=readFileSync(new URL(file,root),'utf8');
    const start=source.indexOf('create or replace function public.'+name+'('),end=source.indexOf('end $$;',start);
    if(start<0||end<start)throw Error('Missing function '+name);
    parts.push(source.slice(start,end+7));
  }
  parts.push(readFileSync(new URL('72_room_reentry.sql',root),'utf8'));
  return parts.join('\n\n');
}
