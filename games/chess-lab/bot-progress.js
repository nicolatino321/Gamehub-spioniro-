// Practice wins are local to this fork. Never writes production bot counters.
window.ChessBotProgress=(function(){
const listeners=new Set(),owner=()=>window.SpioniroAccount?.getUsername?.()||null;
const key=user=>'chessLab:botWins:'+(user||'guest');
function wins(user=owner()){try{return JSON.parse(localStorage.getItem(key(user))||'{}')}catch(_){return{}}}
function record(id,user=owner()){if(!window.ChessBots.get(id))return;const value=wins(user);value[id]=(value[id]||0)+1;try{localStorage.setItem(key(user),JSON.stringify(value))}catch(_){}for(const fn of listeners)fn();}
return{owner,wins,record,sync:async()=>wins(),onChange:fn=>{listeners.add(fn);return()=>listeners.delete(fn)}};
})();
