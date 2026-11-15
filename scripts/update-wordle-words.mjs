// --refresh [--revision <sha>] lädt die deutschen Listen (Standard: neuester Commit) und die Häufigkeitsliste.
// --cache <file> baut aus einem zuvor geladenen Cache. --check prüft die gebündelten Daten offline.
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync,existsSync } from 'node:fs';
import { buildWords,dailyAnswer,isFiveLetter,isExtraUsable,wordHash,parseFrequency,normalizeWord,FREQ_LIMIT } from './wordle-words-lib.mjs';
import { ANSWER_EXCLUSIONS } from './wordle-answer-review.mjs';
const root=new URL('../games/wordle/data/',import.meta.url),target=new URL('words.de.json',root);
const args=process.argv.slice(2),arg=n=>{const i=args.indexOf(n);return i>=0?args[i+1]:null};
const repo='marekventur/spielwoerter',headers={'User-Agent':'wordlist-update'};
// Häufigkeitsliste: hermitdave/FrequencyWords (OpenSubtitles 2018, 50.000 häufigste deutsche Wortformen), fest gepinnt.
const FREQ={name:'FrequencyWords de_50k (OpenSubtitles 2018)',repository:'https://github.com/hermitdave/FrequencyWords',revision:'525f9b560de45753a5ea01069454e72e9aa541c6',file:'content/2018/de/de_50k.txt',limit:FREQ_LIMIT};
const cacheDir='.cache/wordle-sources';
if(args.includes('--check')){
  const data=JSON.parse(readFileSync(target,'utf8'));
  assert.equal(data.language,'de');assert.equal(data.schema,2);assert.equal(data.source.license,'CC0-1.0');assert.match(data.source.revision,/^[a-f0-9]{40}$/);
  assert.equal(data.allowed.length,data.counts.allowed);assert.equal(data.answers.length,data.counts.answers);
  assert.ok(data.allowed.length>=5000&&data.answers.length>=1000);assert.equal(new Set(data.allowed).size,data.allowed.length);assert.equal(new Set(data.answers).size,data.answers.length);
  const allowed=new Set(data.allowed);assert.ok(data.allowed.every(w=>/^[A-Z]{5}$/.test(w)));assert.ok(data.answers.every(w=>allowed.has(w)));
  for(const w of data.answers)assert.ok(!ANSWER_EXCLUSIONS.has(w),'ausgeschlossene Lösung '+w);
  for(const key of ['allowed','answers'])assert.equal(wordHash(data[key]),data.checksums[key]);
  assert.match(readFileSync(new URL('LICENSE-spielwoerter.txt',root),'utf8'),/CC0 1\.0 Universal/);
  console.log(`German Wordle data: ${data.allowed.length} allowed words, ${data.answers.length} daily answers, checksums and CC0 license OK.`);
}else{
  const cached=arg('--cache');
  if(!args.includes('--refresh')&&!cached)throw Error('Use --refresh, --cache <file>, or --check');
  let cache;
  if(cached)cache=JSON.parse(readFileSync(cached,'utf8'));
  else{
    let revision=arg('--revision');
    if(!revision){const meta=await fetch('https://api.github.com/repos/'+repo+'/commits?per_page=1',{headers});if(!meta.ok)throw Error('GitHub metadata: '+meta.status);revision=(await meta.json())[0].sha;}
    const info=await fetch('https://api.github.com/repos/'+repo+'/commits/'+revision,{headers});const snapshotDate=info.ok?(await info.json()).commit.committer.date.slice(0,10):null;
    async function stream(file,keep){
      const response=await fetch(`https://raw.githubusercontent.com/${repo}/${revision}/${file}`);if(!response.ok)throw Error(file+': '+response.status);
      const reader=response.body.getReader(),decoder=new TextDecoder(),out=[];let rest='';
      const consume=line=>{if(line.trim()){const row=JSON.parse(line);if(keep(row))out.push(row);}};
      while(true){const {done,value}=await reader.read();if(done)break;rest+=decoder.decode(value,{stream:true});const lines=rest.split(String.fromCharCode(10));rest=lines.pop();for(const line of lines)consume(line);}rest+=decoder.decode();if(rest.trim())consume(rest);
      return out;
    }
    const records=await stream('wordlist_accepted.jsonl',row=>isFiveLetter(row.word));
    const extra=[...await stream('wordlist_rejected.jsonl',row=>isFiveLetter(row.word)&&isExtraUsable(row)),...await stream('wordlist_uncertain.jsonl',row=>isFiveLetter(row.word)&&isExtraUsable(row))];
    const license=await fetch(`https://raw.githubusercontent.com/${repo}/${revision}/LICENSE`);if(!license.ok)throw Error('License: '+license.status);const text=await license.text();assert.match(text,/CC0 1\.0 Universal/);mkdirSync(root,{recursive:true});writeFileSync(new URL('LICENSE-spielwoerter.txt',root),text);
    const freq=await fetch(`https://raw.githubusercontent.com/hermitdave/FrequencyWords/${FREQ.revision}/${FREQ.file}`);if(!freq.ok)throw Error('Frequency: '+freq.status);
    cache={revision,snapshotDate,records,extra,frequency:await freq.text()};
    mkdirSync(cacheDir,{recursive:true});writeFileSync(cacheDir+'/spielwoerter-full.json',JSON.stringify(cache));
  }
  const source={name:'spielwoerter',repository:'https://github.com/'+repo,revision:cache.revision,snapshotDate:cache.snapshotDate||'2026-11-12',license:'CC0-1.0'};
  const freqText=cache.frequency||readFileSync(cacheDir+'/de_50k.txt','utf8');
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date());let transition;
  // Das heute gültige Tageswort bleibt am Umstellungstag erhalten (gespeicherte Stände behalten ihre Lösung ohnehin).
  if(existsSync(target)){const previous=JSON.parse(readFileSync(target,'utf8'));transition={day,answer:normalizeWord(dailyAnswer(previous,day))};}
  const data=buildWords(cache.records,source,transition,cache.extra||[],parseFrequency(freqText),FREQ);
  mkdirSync(root,{recursive:true});writeFileSync(target,JSON.stringify(data)+'\n');
  console.log(`Bundled ${data.allowed.length} allowed German words and ${data.answers.length} daily answers (${source.revision}).`);
}
