/* Self-hosted German-only vocabulary; origin and CC0 license are bundled with the data. */
(function () {
  'use strict';
  const url=new URL('./data/words.de.json',document.currentScript.src).href;
  function answerForDay(data,day){
    if(data.transition?.day===day)return data.transition.answer;
    const index=Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
    return data.answers[((index%data.answers.length)+data.answers.length)%data.answers.length];
  }
  async function load(){
    const response=await fetch(url,{cache:'no-cache'});if(!response.ok)throw Error('Wortliste: HTTP '+response.status);
    const data=await response.json();
    if((data.schema!==1&&data.schema!==2)||data.language!=='de'||!Array.isArray(data.allowed)||!Array.isArray(data.answers)||data.allowed.length<500||data.answers.length<500)throw Error('Ungültige deutsche Wortliste');
    const allowed=new Set(data.allowed);
    if(!data.allowed.every(w=>typeof w==='string'&&/^[A-Z]{5}$/.test(w))||!data.answers.every(w=>allowed.has(w)))throw Error('Ungültige Wörter');
    if(data.transition&&!allowed.has(data.transition.answer))throw Error('Ungültiges Tageswort');
    return {allowed,answers:data.answers,data};
  }
  window.WordleWords={load,answerForDay};
})();
