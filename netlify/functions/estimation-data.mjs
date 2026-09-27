// Live numerical facts for Schätzfragen. No questions or answers are stored here.
import { createHash } from 'node:crypto';
const SERIES=['SP.POP.TOTL','AG.SRF.TOTL.K2','IS.AIR.PSGR','IT.NET.USER.ZS'];
export const config={path:'/api/estimation-data'};

function decode(value){try{return decodeURIComponent(String(value||''))}catch(_){return String(value||'')}}
function plainText(value){return decode(value).replace(/&(?:amp|quot|apos|lt|gt|#39);/gi,entity=>({'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>','&#39;':"'"}[entity.toLowerCase()]||entity)).replace(/\s+/g,' ').trim()}
function numericAnswer(value){
  const match=decode(value).trim().match(/^([\d,]+(?:\.\d+)?)\s*(thousand|million|billion)?$/i);
  if(!match)return null;
  const amount=Number(match[1].replace(/,/g,''))*({thousand:1000,million:1000000,billion:1000000000}[match[2]?.toLowerCase()]||1);
  return Number.isFinite(amount)&&amount>=100&&amount<=1e13?amount:null;
}
async function getTrivia(){
  const response=await fetch('https://opentdb.com/api.php?amount=50&type=multiple&encode=url3986',{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error(`OpenTDB HTTP ${response.status}`);
  const data=await response.json();
  if(data.response_code!==0||!Array.isArray(data.results))throw Error('OpenTDB unavailable');
  return data.results.map(row=>{
    const question=plainText(row.question),answer=numericAnswer(row.correct_answer);
    if(!/\b(how many|how much|what is the (population|height|length|area|capacity|distance|weight)|approximately how many)\b/i.test(question)||/\b(year|date|century|decade|born|died|released)\b/i.test(question)||answer===null)return null;
    return{id:'trivia:'+createHash('sha256').update(question).digest('hex').slice(0,20),question,answer,unit:'',text:'Open Trivia DB'};
  }).filter(Boolean);
}

async function getWikidata(kind){
  const configs={
    stadium:{classId:'Q483110',property:'P1083',min:1000,max:150000,question:name=>`Wie viele Menschen fasst das Stadion ${name} maximal?`,unit:'Plätze'},
    skyscraper:{classId:'Q11303',property:'P1101',min:10,max:250,question:name=>`Wie viele oberirdische Stockwerke hat ${name}?`,unit:'Stockwerke'},
    cruise:{classId:'Q39804',property:'P1083',min:100,max:20000,question:name=>`Wie viele Menschen fasst das Kreuzfahrtschiff ${name} maximal?`,unit:'Personen'},
    film:{classId:'Q11424',property:'P2142',min:1000000,max:10000000000,question:name=>`Wie viele US-Dollar spielte der Film ${name} an den Kinokassen ein?`,unit:'US-Dollar'}
  };
  const config=configs[kind];
  const fact=kind==='film'
    ?`?item wdt:P31 wd:${config.classId}; p:P2142 ?statement. ?statement psv:P2142 ?quantity. ?quantity wikibase:quantityAmount ?value; wikibase:quantityUnit wd:Q4917.`
    :`?item wdt:P31 wd:${config.classId}; wdt:${config.property} ?value.`;
  const query=`SELECT ?item ?itemLabel ?value WHERE { ${fact} FILTER(?value >= ${config.min} && ?value <= ${config.max}) SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en". } } LIMIT 120`;
  const url=new URL('https://query.wikidata.org/sparql');url.searchParams.set('query',query);url.searchParams.set('format','json');
  const response=await fetch(url,{headers:{Accept:'application/sparql-results+json','User-Agent':'SpioniroEstimation/1.0 (https://spioniro.de; support@spioniro.de)'},signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error(`Wikidata HTTP ${response.status}`);
  const data=await response.json(),byItem=new Map();
  for(const binding of data?.results?.bindings||[]){
    const id=String(binding.item?.value||'').split('/').pop(),name=String(binding.itemLabel?.value||'').trim(),value=Number(binding.value?.value);
    if(!/^Q\d+$/.test(id)||!name||name===id||!Number.isInteger(value)||value<config.min||value>config.max)continue;
    const previous=byItem.get(id);
    if(previous){if(previous.answer!==value)previous.ambiguous=true;continue}
    byItem.set(id,{id:`wikidata:${kind}:${id}`,question:config.question(name),answer:value,unit:config.unit,text:'Wikidata'});
  }
  return[...byItem.values()].filter(item=>!item.ambiguous);
}

async function getSeries(code){
  const url=new URL(`https://api.worldbank.org/v2/country/all/indicator/${code}`);
  url.searchParams.set('date','2023');
  url.searchParams.set('format','json');
  url.searchParams.set('per_page','500');
  const response=await fetch(url,{signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error(`World Bank HTTP ${response.status}`);
  const data=await response.json();
  if(!Array.isArray(data)||!Array.isArray(data[1]))throw Error('Invalid World Bank response');
  return data[1];
}

export default async function handler(request){
  if(request.method!=='GET')return new Response('Method not allowed',{status:405,headers:{Allow:'GET'}});
  const settled=await Promise.allSettled([...SERIES.map(getSeries),getTrivia(),...['stadium','skyscraper','cruise','film'].map(getWikidata)]);
  const rows=Object.fromEntries(SERIES.map((code,index)=>[code,settled[index].status==='fulfilled'?settled[index].value:[]]));
  const questions=settled.slice(SERIES.length).flatMap(item=>item.status==='fulfilled'?item.value:[]);
  if(SERIES.every(code=>rows[code].length===0)&&questions.length===0)return Response.json({error:'Zahlenfragen gerade nicht verfügbar.'},{status:503,headers:{'Cache-Control':'no-store'}});
  return Response.json({rows,questions},{headers:{'Cache-Control':'public, max-age=3600, s-maxage=3600','Access-Control-Allow-Origin':'*'}});
}
