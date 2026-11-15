(function () {
  'use strict';
  const G=window.AccountGameSync;
  function slot(remote,base,local,conflicts,name) {
    if(G.equal(local,base))return remote;
    if(G.equal(remote,base)||G.equal(local,remote))return local;
    if(!local)return null;
    if(!remote){if(base)conflicts.push(name);return base?null:local;}
    if(remote.id!==local.id){conflicts.push(name);return name==='daily'&&local.day>remote.day?local:remote;}
    if((remote.restart||'')!==(local.restart||'')){
      conflicts.push(name+'.restart');
      return (local.restart||'')===(base?.restart||'')?remote:local;
    }
    if(remote.completed&&!base?.completed)return remote;
    if(local.completed&&!base?.completed)return local;
    const original=base?.id===local.id?base:{...local,entries:local.puzzle.slice(),notes:Array(81).fill(0),elapsed:0,undo:[]};
    const omit=value=>Object.fromEntries(Object.entries(value).filter(([k])=>!['entries','notes','elapsed','undo','selected','noteMode'].includes(k)));
    const result=G.merge(omit(remote),omit(original),omit(local),[name],conflicts);
    result.selected=G.equal(local.selected,original.selected)?remote.selected:local.selected;
    result.noteMode=G.equal(local.noteMode,original.noteMode)?remote.noteMode:local.noteMode;
    result.entries=local.entries.map((v,i)=>G.merge(remote.entries[i],original.entries[i],v,[name,'entries',i],conflicts));
    result.notes=local.notes.map((v,i)=>result.entries[i]?0:((remote.notes[i]&~(original.notes[i]&~v))|(v&~original.notes[i]))&511);
    result.elapsed=Math.max(remote.elapsed||0,local.elapsed||0);
    result.completed=result.entries.every((v,i)=>v===result.solution[i]);
    result.undo=G.equal(result.entries,local.entries)&&G.equal(result.notes,local.notes)?local.undo||[]:G.equal(result.entries,remote.entries)&&G.equal(result.notes,remote.notes)?remote.undo||[]:[];
    return result;
  }
  function merge(remote,base,local,conflicts) {
    return {daily:slot(remote.daily,base.daily,local.daily,conflicts,'daily'),random:slot(remote.random,base.random,local.random,conflicts,'random'),prefs:G.merge(remote.prefs,base.prefs,local.prefs,['prefs'],conflicts),difficulty:G.merge(remote.difficulty,base.difficulty,local.difficulty,['difficulty'],conflicts)};
  }
  window.SudokuCloud={merge,mount:config=>G.create({game:'sudoku',...config,merge})};
})();
