// --refresh downloads the latest accepted German list. --check validates bundled artifacts offline.
// --cache <file> builds from a previously reviewed five-letter source cache.
import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync,existsSync } from 'node:fs';
import { buildWords,dailyAnswer,isFiveLetter,isExtraUsable,wordHash } from './wordle-words-lib.mjs';
const root=new URL('../games/wordle/data/',import.meta.url),target=new URL('words.de.json',root);
const args=process.argv.slice(2),cached=args.indexOf('--cache');
const repo='marekventur/spielwoerter',headers={'User-Agent':'Spioniro-word-list-update'};
if(args.includes('--check')){
  const data=JSON.parse(readFileSync(target,'utf8'));
  assert.equal(data.language,'de');assert.equal(data.schema,1);assert.equal(data.source.license,'CC0-1.0');assert.match(data.source.revision,/^[a-f0-9]{40}$/);
  assert.equal(data.allowed.length,data.counts.allowed);assert.equal(data.answers.length,data.counts.answers);
  assert.ok(data.allowed.length>=5000&&data.answers.length>=1500);assert.equal(new Set(data.allowed).size,data.allowed.length);assert.equal(new Set(data.answers).size,data.answers.length);
  const allowed=new Set(data.allowed);assert.ok(data.allowed.every(w=>/^[A-Z]{5}$/.test(w)));assert.ok(data.answers.every(w=>allowed.has(w)));
  for(const key of ['allowed','answers'])assert.equal(wordHash(data[key]),data.checksums[key]);
  assert.match(readFileSync(new URL('LICENSE-spielwoerter.txt',root),'utf8'),/CC0 1\.0 Universal/);
  console.log(`German Wordle data: ${data.allowed.length} allowed words, ${data.answers.length} daily answers, checksums and CC0 license OK.`);
}else{
  if(!args.includes('--refresh')&&cached<0)throw Error('Use --refresh, --cache <file>, or --check');
  let source,records,extra=[];
  if(cached>=0){const cache=JSON.parse(readFileSync(args[cached+1],'utf8'));source={name:'spielwoerter',repository:'https://github.com/'+repo,revision:cache.revision,snapshotDate:'2026-11-12',license:'CC0-1.0'};records=cache.records;extra=cache.extra||[];}
  else{
    const meta=await fetch('https://api.github.com/repos/'+repo+'/commits?per_page=1',{headers});if(!meta.ok)throw Error('GitHub metadata: '+meta.status);const [commit]=await meta.json();
    source={name:'spielwoerter',repository:'https://github.com/'+repo,revision:commit.sha,snapshotDate:commit.commit.committer.date.slice(0,10),license:'CC0-1.0'};
    async function stream(file,keep){
      const response=await fetch(`https://raw.githubusercontent.com/${repo}/${source.revision}/${file}`);if(!response.ok)throw Error(file+': '+response.status);
      const reader=response.body.getReader(),decoder=new TextDecoder(),out=[];let rest='';
      const consume=line=>{if(line.trim()){const row=JSON.parse(line);if(keep(row))out.push(row);}};
      while(true){const {done,value}=await reader.read();if(done)break;rest+=decoder.decode(value,{stream:true});const lines=rest.split(String.fromCharCode(10));rest=lines.pop();for(const line of lines)consume(line);}rest+=decoder.decode();if(rest.trim())consume(rest);
      return out;
    }
    records=await stream('wordlist_accepted.jsonl',row=>isFiveLetter(row.word));
    extra=[...await stream('wordlist_rejected.jsonl',row=>isFiveLetter(row.word)&&isExtraUsable(row)),...await stream('wordlist_uncertain.jsonl',row=>isFiveLetter(row.word)&&isExtraUsable(row))];
    const license=await fetch(`https://raw.githubusercontent.com/${repo}/${source.revision}/LICENSE`);if(!license.ok)throw Error('License: '+license.status);const text=await license.text();assert.match(text,/CC0 1\.0 Universal/);mkdirSync(root,{recursive:true});writeFileSync(new URL('LICENSE-spielwoerter.txt',root),text);
  }
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(new Date());let transition;
  if(existsSync(target)){const previous=JSON.parse(readFileSync(target,'utf8'));transition={day,answer:dailyAnswer(previous,day)};}
  else if(existsSync('.cache/wordle-sources/transition.json'))transition=JSON.parse(readFileSync('.cache/wordle-sources/transition.json','utf8'));
  const data=buildWords(records,source,transition,extra);mkdirSync(root,{recursive:true});writeFileSync(target,JSON.stringify(data)+'\n');
  console.log(`Bundled ${data.allowed.length} allowed German words and ${data.answers.length} daily answers (${source.revision}).`);
}
