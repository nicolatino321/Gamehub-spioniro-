(function () {
  'use strict';
  const G=window.AccountGameSync,A=window.SpioniroProfileAdapter;
  function merge(remote,base,local,conflicts) {
    const result=G.merge(Object.fromEntries(Object.entries(remote).filter(([k])=>!['categories','selectedCats','players','spyPresets','timePresets'].includes(k))),Object.fromEntries(Object.entries(base).filter(([k])=>!['categories','selectedCats','players','spyPresets','timePresets'].includes(k))),Object.fromEntries(Object.entries(local).filter(([k])=>!['categories','selectedCats','players','spyPresets','timePresets'].includes(k))),[],conflicts);
    result.categories=Object.create(null);
    for(const cat of new Set([...Object.keys(base.categories),...Object.keys(remote.categories),...Object.keys(local.categories)])){
      const r=remote.categories[cat],b=base.categories[cat],l=local.categories[cat];
      if(G.equal(l,b)){if(r!==undefined)result.categories[cat]=r;continue;}
      if(l===undefined)continue;
      if(r===undefined&&b!==undefined){if(!G.equal(l,b))conflicts.push('categories.'+cat);continue;}
      result.categories[cat]=r===undefined?l:G.mergeSet(r,b||[],l);
    }
    for(const k of ['selectedCats','players','spyPresets','timePresets'])result[k]=G.mergeSet(remote[k],base[k],local[k]);
    result.selectedCats=result.selectedCats.filter(cat=>Object.prototype.hasOwnProperty.call(result.categories,cat));return result;
  }
  A.ready.then(()=>{
    const sync=G.create({game:'spioniro',defaults:A.defaults,initial:A.get(),capture:A.get,apply:A.set,merge,ready:A.canSync,historyMount:'#tabMisc',notice:message=>window.toast(message,5000),beforeSwitch:A.beforeSwitch});
    A.changed=()=>sync.change(A.get());window.SpioniroPersonalSync=sync;
    window.SpioniroPersonalMerge=merge;
  });
})();
