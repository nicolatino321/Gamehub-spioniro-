import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), E = require('../games/solitaire/engine.js'), Store = require('../games/solitaire/store.js');
let checks = 0;
function check(name, fn) { fn(); checks++; console.log('✓ ' + name); }
const from = (index, card = 0) => ({ pile: 'tableau', index, card });
const to = index => ({ pile: 'tableau', index });
const move = (f, t) => ({ type: 'move', from: f, to: t });
function fixture(columns, foundations = [[], [], [], []], waste = []) {
  const s = E.create(1); s.tableau = Array.from({ length: 7 }, (_, i) => (columns[i] || []).map(c => typeof c === 'number' ? { id: c, up: true } : c));
  s.foundations = E.clone(foundations); s.waste = [...waste];
  const used = new Set([...s.tableau.flat().map(c => c.id), ...foundations.flat(), ...waste]); s.stock = Array.from({ length: 52 }, (_, i) => i).filter(id => !used.has(id));
  return s;
}
check('52 eindeutige Karten, 7 Spalten, 24 Vorratskarten und korrekte verdeckte Karten', () => {
  for (let seed = 1; seed <= 150; seed++) for (const mode of [1, 3]) { const s = E.create(seed, mode); assert(E.valid(s)); assert.equal(s.stock.length, 24); assert.deepEqual(s.tableau.map(p => p.length), [1,2,3,4,5,6,7]); assert.equal(s.tableau.flat().filter(c => c.up).length, 7); assert.deepEqual(s, E.create(seed, mode)); }
});
check('Fisher-Yates: gleiche Seeds reproduzierbar, verschiedene Seeds unterschiedlich', () => { assert.deepEqual(E.shuffled(2147483646), E.shuffled(2147483646)); assert.notDeepEqual(E.shuffled(1), E.shuffled(2)); assert.throws(() => E.create(0)); assert.throws(() => E.create(1, 2)); });
check('Absteigende Werte und wechselnde Farben; ungültige Ziele und Quellen abweisen', () => {
  const s = fixture([[19], [7], [32], [8]]); // Herz 7, Pik 8, Kreuz 7, Pik 9
  assert(E.canMove(s, from(0), to(1))); assert(!E.canMove(s, from(2), to(1))); assert(!E.canMove(s, from(0), to(3)));
  for (const f of [from(-1), from(8), from(0,-1), {pile:'tableau',index:'0',card:0}]) assert(!E.canMove(s, f, to(1)));
  assert(!E.canMove(s, from(0), to(0))); assert(!E.canMove(s, from(0), to(99)));
});
check('Ganze Folgen, automatisches Aufdecken, keine verlorenen Karten', () => {
  const s = fixture([[{id:4,up:false},19,5], [7]]); const next = E.apply(s, move(from(0,1), to(1)));
  assert(next); assert.deepEqual(next.tableau[1].map(c=>c.id), [7,19,5]); assert(next.tableau[0][0].up); assert.deepEqual(next.revealed,[4]); assert.equal(E.score(next),5); assert(E.valid(next)); assert(!s.tableau[0][0].up);
  const invalid = fixture([[19,4], [7]]); assert(!E.canMove(invalid,from(0),to(1)));
});
check('Nur Könige oder mit König beginnende Folgen auf freie Spalten', () => { const s = fixture([[12,24],[19]]); assert(E.canMove(s,from(0),to(2))); assert(!E.canMove(s,from(1),to(2))); });
check('Zielstapel: Ass zuerst, gleiche Farbe, einzeln und aufsteigend', () => {
  const s = fixture([[0],[1],[13],[19,5]]); assert(E.canMove(s,from(0),{pile:'foundation',index:0})); assert(!E.canMove(s,from(1),{pile:'foundation',index:0})); assert(!E.canMove(s,from(2),{pile:'foundation',index:0})); assert(!E.canMove(s,from(3),{pile:'foundation',index:1}));
  const n = E.apply(s,move(from(0),{pile:'foundation',index:0})); assert(E.canMove(n,from(1),{pile:'foundation',index:0}));
});
check('Keine Punkte durch wiederholtes Ablegen und Zurücklegen derselben Karte', () => {
  let s = fixture([[14]], [[0],[],[],[]]); const initial = E.score(s);
  for(let i=0;i<10;i++){ s=E.apply(s,move({pile:'foundation',index:0},to(0))); assert.equal(E.score(s),initial-10); s=E.apply(s,move(from(0,1),{pile:'foundation',index:0})); assert.equal(E.score(s),initial); }
});
check('Draw 1 und Draw 3, oberste Ablagekarte, korrekte Reihenfolge beim Recycling', () => {
  for(const mode of [1,3]) { let s=E.create(5,mode), original=[...s.stock]; const first=E.apply(s,{type:'draw'}); assert.equal(first.waste.length,mode); assert.deepEqual(E.source(first,{pile:'waste',index:0}),[original.at(-mode)]); assert.deepEqual(E.source(first,{pile:'waste',index:1}),[]); while(s.stock.length) s=E.apply(s,{type:'draw'}); s=E.apply(s,{type:'draw'}); assert.deepEqual(s.stock,original); assert.equal(s.passes,1); assert.equal(s.waste.length,0); }
  let s=E.create(3,3); s.stock=[1,2];s.waste=[];s=E.apply(s,{type:'draw'});assert.deepEqual(s.waste,[2,1]);
});
check('Mehrfaches Undo und Speichern: exakte Wiederherstellung inklusive Punktzahl', () => {
  const events=[{type:'draw'},{type:'draw'},{type:'undo'},{type:'undo'}]; const {state,history}=E.replay(5,3,events); assert.deepEqual(state,E.create(5,3)); assert.equal(history.length,0); assert.throws(()=>E.replay(5,3,[{type:'undo'}]));
  const memory=new Map(),storage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v)}; const save={fmt:1,id:'test',seed:5,mode:3,events,elapsed:12345,paused:true};assert(Store.write('a',save,storage));assert.deepEqual(Store.read('a',storage),save);assert.equal(Store.read('b',storage),null);assert.deepEqual(E.replay(5,3,Store.read('a',storage).events).state,state);
});
check('Sicheres Auto-Finish, 52 Zielkarten, einmaliger Gewinnbonus', () => {
  const goals=Array.from({length:4},(_,s)=>Array.from({length:12},(_,r)=>s*13+r)); const s=fixture([[12],[25],[38],[51]],goals); assert.equal(s.stock.length,0);const plan=E.finishPlan(s);assert.equal(plan.length,4);let n=s;for(const a of plan)n=E.apply(n,a);assert(n.won);assert(E.valid(n));assert.equal(E.score(n),1020);assert.equal(E.apply(n,{type:'draw'}),null);assert.equal(E.finishPlan(E.create(1)),null);
});
check('Tipps sind legal und verändern den Spielstand nicht', () => { for(let seed=1;seed<25;seed++){const s=E.create(seed,seed%2?1:3),before=E.clone(s),a=E.hint(s);if(a)assert(E.apply(s,a));assert.deepEqual(s,before);} });
check('Kein endloser Nachziehtipp ohne erreichbare legale Ablage', () => { const s=E.create(1);s.tableau=Array.from({length:7},()=>[{id:5,up:false}]);s.stock=[4];s.waste=[];assert.equal(E.hint(s),null); });
check('Konflikte: divergente Verläufe werden nicht überschrieben', () => { const a={id:'a',events:[{type:'draw'}]},b={id:'b',events:[]};assert.equal(Store.relation(a,b),'conflict');assert.equal(Store.relation({...a,events:[]},a),'remote');assert.equal(Store.relation(a,{...a,events:[{type:'undo'}]}),'conflict'); });
check('JSONB-Schlüsselreihenfolge verursacht keinen falschen Speicherkonflikt', () => {
  const a={id:'a',events:[{type:'move',from:{pile:'tableau',index:1,card:2},to:{pile:'foundation',index:0}}]};
  const b={id:'a',events:[{to:{index:0,pile:'foundation'},from:{card:2,index:1,pile:'tableau'},type:'move'}]};
  assert.equal(Store.relation(a,b),'remote');
});
check('Schnelle Zugfolgen in beiden Modi bewahren alle 52 Karten', () => {
  for(let seed=1;seed<=30;seed++) for(const mode of [1,3]) { let s=E.create(seed,mode);const events=[];for(let i=0;i<140&&!s.won;i++){const legal=E.legalMoves(s);const a=i%5===0||!legal.length?{type:'draw'}:legal[(seed+i*17)%legal.length];const n=E.apply(s,a);if(!n)break;s=n;events.push(a);assert(E.valid(s));}assert.deepEqual(E.replay(seed,mode,events).state,s); }
});
check('Kontostatistik und lokale Ergebnisse werden nach Partie-ID zusammengeführt', () => {
  const records={'local':{id:'local',mode:1,won:true,score:1000,elapsed:12000,ended:1}};
  const storage={getItem:()=>JSON.stringify(records)};
  const remote=[{id:'online',mode:1,won:true,score:1100,elapsed:10000,ended:2},{id:'local',mode:1,won:true,score:1000,elapsed:12000,ended:1}];
  const s=Store.stats('test',1,storage,remote);assert.equal(s.games,2);assert.equal(s.wins,2);assert.equal(s.best,1100);assert.equal(s.streak,2);
});
console.log(`${checks} Solitär-Prüfgruppen bestanden.`);
