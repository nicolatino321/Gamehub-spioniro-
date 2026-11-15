import { createHash } from 'node:crypto';
import { ANSWER_EXCLUSIONS, ANSWER_INCLUSIONS } from './wordle-answer-review.mjs';
// Einheitliche Schreibweise für Auswahl, Eingabe und Auswertung (Schema 2):
// Großbuchstaben, Ä/Ö/Ü → AE/OE/UE, ß → SS, danach genau fünf Zeichen A–Z.
// So entstehen keine Scheinwörter wie HORER (Hörer) oder KUCHE (Küche).
export const normalizeWord=value=>String(value||'').trim().toLocaleUpperCase('de-DE').replace(/Ä/g,'AE').replace(/Ö/g,'OE').replace(/Ü/g,'UE').replace(/ẞ|ß/g,'SS');
// Frühere Bezeichnung, bleibt für ältere Aufrufer erhalten.
export const expandWord=normalizeWord;
export const isFiveLetter=value=>/^[A-Z]{5}$/.test(normalizeWord(value));
export const wordHash=words=>createHash('sha256').update(words.join('\n')+'\n').digest('hex');
export function dailyAnswer(data,day){
  if(data.transition?.day===day)return data.transition.answer;
  const index=Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
  return data.answers[((index%data.answers.length)+data.answers.length)%data.answers.length];
}
// Zusätzliche Eingaben aus wordlist_rejected/uncertain: nur Einträge mit Beschreibung, ohne Namen, Abkürzungen,
// Orte, Schimpfwörter und ohne als rein englisch/fremdsprachig beschriebene Wörter. Lösungen kommen nie von hier.
const EXTRA_EXCLUDE=/eigenname|vorname|nachname|familienname|ortsname|abkürzung|kürzel|siedlung|gemeinde|\bstadt\b|dorf|fluss|berg|insel|kfz|chemisch|symbol|schimpf|vulgär|beleidig|abwert|diskrimin|rassist|englisch|engl\.|französisch|franz\.|spanisch|italienisch|lateinisch|latein\.|fremdsprachig|kein deutsches wort/i;
export const isExtraUsable=row=>{const d=String(row?.description||'').trim();return d.length>0&&!EXTRA_EXCLUDE.test(d)};
const UNSUITABLE=/veraltet|archaisch|eigenname|abkürzung|rassistisch|diskriminierend|beleidigend|schimpfwort|vulgär|abwertend|pejorativ|obszön|ethnophaulismus/i;
// Lösungskriterien (alle müssen erfüllt sein):
//  1. akzeptierter Eintrag der Quelle und Grundform (kein base-Verweis)
//  2. ursprüngliche Schreibweise nur a–z, also ohne Umlaut/ß → eindeutig zu tippen
//  3. im deutschen Hunspell-Wörterbuch und mit Korpusbeleg in Wortschatz Leipzig
//  4. mindestens zwei Wörterbuchquellen (dict_source_count >= 2)
//  5. unter den FREQ_LIMIT häufigsten Wortformen der Häufigkeitsliste (geläufig)
//  6. keine Markierung als veraltet, Eigenname, Abkürzung, vulgär oder abwertend
//  7. nicht in der redaktionellen Ausschlussliste (scripts/wordle-answer-review.mjs)
export const FREQ_LIMIT=50000;
//  Ausnahme zu 5 und 6: redaktionelle Aufnahmen (ANSWER_INCLUSIONS), siehe scripts/wordle-answer-review.mjs.
export function isAnswerCandidate(row,freqRank){
  const cs=row.corpus_sources||[],upper=row.word.toUpperCase();
  if(row.base||!/^[a-z]{5}$/.test(row.word)||!cs.includes('hunspell')||!cs.includes('wortschatz')||(row.dict_source_count||0)<2||ANSWER_EXCLUSIONS.has(upper))return false;
  if(ANSWER_INCLUSIONS.has(upper))return true;
  return (freqRank.get(row.word)||Infinity)<=FREQ_LIMIT&&!UNSUITABLE.test(row.description||'');
}
export function parseFrequency(text){
  const rank=new Map();text.split(/\r?\n/).forEach((line,i)=>{const w=line.split(' ')[0];if(w&&!rank.has(w))rank.set(w,i+1)});return rank;
}
export function buildWords(records,source,transition,extra=[],freqRank=new Map(),frequency=null){
  const allowed=new Set(),answers=new Set();
  for(const row of records){
    const word=normalizeWord(row.word);if(!/^[A-Z]{5}$/.test(word))continue;allowed.add(word);
    if(isAnswerCandidate(row,freqRank))answers.add(word);
  }
  for(const row of extra){if(!isExtraUsable(row))continue;const w=normalizeWord(row.word);if(/^[A-Z]{5}$/.test(w))allowed.add(w);}
  // A fixed shuffle makes the daily sequence varied and repeat-free for an entire cycle.
  const pool=[...answers].sort();let seed=2166136261;
  for(const c of source.revision+'|schema2')seed=Math.imul(seed^c.charCodeAt(0),16777619);
  for(let i=pool.length-1;i>0;i--){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;const j=(seed>>>0)%(i+1);[pool[i],pool[j]]=[pool[j],pool[i]];}
  if(transition)allowed.add(transition.answer);
  const words=[...allowed].sort();
  if(words.length<5000||pool.length<1000)throw Error('Unexpectedly small German word list');
  return {schema:2,language:'de',source,frequency,normalization:'uppercase; Ä/Ö/Ü → AE/OE/UE; ß → SS; five A–Z letters; answers only from words spelled without umlaut/ß',transition:transition||null,counts:{allowed:words.length,answers:pool.length},checksums:{allowed:wordHash(words),answers:wordHash(pool)},allowed:words,answers:pool};
}
