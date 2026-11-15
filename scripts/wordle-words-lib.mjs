import { createHash } from 'node:crypto';
export const normalizeWord=value=>String(value||'').trim().toLocaleUpperCase('de-DE').replace(/Ä/g,'A').replace(/Ö/g,'O').replace(/Ü/g,'U').replace(/ẞ|ß/g,'SS');
// Zusätzliche Eingabeschreibweise: Ä/Ö/Ü → AE/OE/UE (KÄSE → KAESE). Nur für erlaubte Eingaben, nie für Lösungen.
export const expandWord=value=>String(value||'').trim().toLocaleUpperCase('de-DE').replace(/Ä/g,'AE').replace(/Ö/g,'OE').replace(/Ü/g,'UE').replace(/ẞ|ß/g,'SS');
export const isFiveLetter=value=>/^[A-Z]{5}$/.test(normalizeWord(value))||/^[A-Z]{5}$/.test(expandWord(value));
export const wordHash=words=>createHash('sha256').update(words.join('\n')+'\n').digest('hex');
export function dailyAnswer(data,day){
  if(data.transition?.day===day)return data.transition.answer;
  const index=Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
  return data.answers[((index%data.answers.length)+data.answers.length)%data.answers.length];
}
// Zusätzliche Eingaben aus wordlist_rejected/uncertain: nur Einträge mit Beschreibung, ohne Namen, Abkürzungen, Orte und Schimpfwörter.
// Die Liste ist für Scrabble streng; für Wordle-Eingaben ist eine großzügigere Annahme gewollt. Lösungen kommen nie von hier.
const EXTRA_EXCLUDE=/eigenname|vorname|nachname|familienname|ortsname|abkürzung|kürzel|siedlung|gemeinde|\bstadt\b|dorf|fluss|berg|insel|kfz|chemisch|symbol|schimpf|vulgär|beleidig|abwert|diskrimin|rassist/i;
export const isExtraUsable=row=>{const d=String(row?.description||'').trim();return d.length>0&&!EXTRA_EXCLUDE.test(d)};
export function buildWords(records,source,transition,extra=[]){
  const allowed=new Set(),answers=new Set();
  const unsuitable=/veraltet|archaisch|eigenname|abkürzung|rassistisch|diskriminierend|beleidigend|schimpfwort|vulgär|abwertend|pejorativ|obszön|ethnophaulismus/i;
  for(const row of records){
    const alt=expandWord(row.word);if(/^[A-Z]{5}$/.test(alt))allowed.add(alt);
    const word=normalizeWord(row.word);if(!/^[A-Z]{5}$/.test(word))continue;allowed.add(word);
    if(!row.base&&row.dict_source_count>=2&&row.corpus_sources?.includes('wortschatz')&&!unsuitable.test(row.description||'')&&word!=='BIMBO')answers.add(word);
  }
  for(const row of extra){if(!isExtraUsable(row))continue;for(const w of [normalizeWord(row.word),expandWord(row.word)])if(/^[A-Z]{5}$/.test(w))allowed.add(w);}
  // A fixed shuffle makes the daily sequence varied and repeat-free for an entire cycle.
  const pool=[...answers].sort();let seed=2166136261;
  for(const c of source.revision)seed=Math.imul(seed^c.charCodeAt(0),16777619);
  for(let i=pool.length-1;i>0;i--){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const j=(seed>>>0)%(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
  if(transition)allowed.add(transition.answer);
  const words=[...allowed].sort();
  if(words.length<5000||pool.length<1500)throw Error('Unexpectedly small German word list');
  return {schema:1,language:'de',source,normalization:'uppercase; Ä/Ö/Ü → A/O/U; ß → SS; five A–Z letters',transition:transition||null,counts:{allowed:words.length,answers:pool.length},checksums:{allowed:wordHash(words),answers:wordHash(pool)},allowed:words,answers:pool};
}
