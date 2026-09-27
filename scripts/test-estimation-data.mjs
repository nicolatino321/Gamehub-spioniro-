import assert from 'node:assert/strict';
import handler from '../netlify/functions/estimation-data.mjs';

const originalFetch=globalThis.fetch;
const called=[];
try{
  globalThis.fetch=async url=>{
    const requestUrl=new URL(url);called.push(requestUrl);
    if(requestUrl.hostname==='opentdb.com')return Response.json({response_code:0,results:[{question:encodeURIComponent('How many crew members work aboard a ship?'),correct_answer:'2,500'},{question:encodeURIComponent('In which year was a ship built?'),correct_answer:'2024'},{question:encodeURIComponent('How many sails does it have?'),correct_answer:'unknown'}]});
    if(requestUrl.hostname==='query.wikidata.org'){
      const query=requestUrl.searchParams.get('query');
      const bindings=query.includes('Q483110')?[
        {item:{value:'http://www.wikidata.org/entity/Q123'},itemLabel:{value:'Beispielstadion'},value:{value:'45000'}},
        {item:{value:'http://www.wikidata.org/entity/Q124'},itemLabel:{value:'Unklares Stadion'},value:{value:'40000'}},
        {item:{value:'http://www.wikidata.org/entity/Q124'},itemLabel:{value:'Unklares Stadion'},value:{value:'50000'}}
      ]:query.includes('Q11303')?[{item:{value:'http://www.wikidata.org/entity/Q125'},itemLabel:{value:'Beispielturm'},value:{value:'72'}}]
        :query.includes('Q39804')?[{item:{value:'http://www.wikidata.org/entity/Q126'},itemLabel:{value:'Beispielschiff'},value:{value:'7600'}}]
        :[{item:{value:'http://www.wikidata.org/entity/Q127'},itemLabel:{value:'Beispielfilm'},value:{value:'125000000'}}];
      return Response.json({results:{bindings}});
    }
    return Response.json([{page:1,pages:1},[{country:{id:'DE'},countryiso3code:'DEU',date:'2023',value:requestUrl.pathname.includes('SP.POP.TOTL')?83280000:357600}]]);
  };
  const response=await handler(new Request('http://localhost/api/estimation-data'));
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.rows['SP.POP.TOTL'][0].value,83280000);
  assert.equal(data.rows['AG.SRF.TOTL.K2'][0].value,357600);
  assert.equal(data.questions.length,5);
  assert.equal(data.questions[0].answer,2500);
  assert.equal(data.questions[1].answer,45000);
  assert.equal(data.questions[2].answer,72);
  assert.equal(data.questions[3].answer,7600);
  assert.equal(data.questions[4].answer,125000000);
  assert.equal(called.length,9);
  assert.ok(called.filter(url=>url.hostname==='api.worldbank.org').every(url=>url.searchParams.get('format')==='json'&&url.searchParams.get('date')==='2023'));
  assert.equal((await handler(new Request('http://localhost/',{method:'POST'}))).status,405);
  globalThis.fetch=async url=>new URL(url).pathname.includes('AG.SRF.TOTL.K2')?Promise.reject(Error('area unavailable')):Response.json([{page:1,pages:1},[{country:{id:'DE'},countryiso3code:'DEU',date:'2023',value:83280000}]]);
  const partial=await handler(new Request('http://localhost/'));
  assert.equal(partial.status,200);
  assert.equal((await partial.json()).rows['AG.SRF.TOTL.K2'].length,0);
  globalThis.fetch=async()=>{throw Error('network down')};
  assert.equal((await handler(new Request('http://localhost/'))).status,503);
  console.log('Schätzfragen-API: Antworten, Parameter und Fehlerfall OK');
}finally{globalThis.fetch=originalFetch}
