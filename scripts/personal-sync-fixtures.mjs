import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),E=require('../games/sudoku/engine.js');
export function sudokuFixture(day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date())){
  const g=E.generate('daily-'+day.replaceAll('-',''),'medium');
  return {daily:{...g,day,submitted:false,entries:g.puzzle.slice(),notes:Array(81).fill(0),elapsed:0,selected:g.puzzle.findIndex(v=>!v),noteMode:false,completed:false,undo:[]},random:null,prefs:{errors:true},difficulty:'medium'};
}
export const spioniroFixture={categories:{'Eigene Wörter':['Apfel','Birne'],'Weitere':['Rot','Blau']},selectedCats:['Eigene Wörter'],players:['Alex','Bea'],spyCount:1,minutes:'∞',hint:true,voting:false,spyPresets:[{spies:4}],timePresets:[{minutes:'37'}]};
