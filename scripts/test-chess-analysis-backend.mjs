import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync } from 'node:fs';
import { removeTestAccounts } from './live-test-accounts.mjs';
import { analysisRequest,createAnalysisAccount,auth,FOOLS_PGN } from './chess-analysis-test-helpers.mjs';
try{
  const health=await analysisRequest('/health');assert.equal(health.status,200);assert.equal(health.data.engine,'Stockfish 19');
  assert.equal((await analysisRequest('/jobs',{pgn:FOOLS_PGN})).status,401);
  const normal=await createAnalysisAccount('normal'),dev=await createAnalysisAccount(),other=await createAnalysisAccount('support');
  assert.equal((await analysisRequest('/jobs',{...auth(normal),role:'dev',pgn:FOOLS_PGN})).status,403,'client role cannot grant access');
  assert.equal((await analysisRequest('/session',{...auth(dev),code:'ZZZZ'})).status,401);
  assert.equal((await analysisRequest('/jobs',{...auth(dev),pgn:'1. e4 e5 2. Ke3 *'})).status,400);
  assert.equal((await analysisRequest('/jobs',{...auth(dev),pgn:FOOLS_PGN,profile:{}})).status,400);
  const start=await analysisRequest('/jobs',{...auth(dev),pgn:FOOLS_PGN,profile:'quick'});assert.equal(start.status,202);
  assert.equal((await analysisRequest('/jobs/'+start.data.id+'/read',{token:'wrong'})).status,404);
  assert.equal((await analysisRequest('/jobs/'+start.data.id+'/read',{token:'ä'})).status,404);
  assert.equal((await analysisRequest('/session',auth(other))).data,null,'other Dev account cannot restore this report');
  let job;for(let n=0;n<90;n++){job=(await analysisRequest('/jobs/'+start.data.id+'/read',{token:start.data.token})).data;if(['done','error'].includes(job.status))break;await new Promise(r=>setTimeout(r,500));}
  assert.equal(job.status,'done',job.error);assert.equal(job.report.rows.length,4);assert.equal(job.report.rows.at(-1).evaluation.winner,'b');
  assert.equal((await analysisRequest('/session',auth(dev))).data.id,start.data.id,'same account restores server report');
  assert.equal((await analysisRequest('/health',undefined,{Origin:'https://untrusted.example'})).status,403);
  assert.equal(JSON.stringify(job).includes(dev.code),false,'no credential in result');
  mkdirSync('test-artifacts/chess-analysis',{recursive:true});writeFileSync('test-artifacts/chess-analysis/report.json',JSON.stringify(job.report,null,2));
  const again=await analysisRequest('/jobs',{...auth(dev),pgn:FOOLS_PGN});assert.equal(again.status,202);
  const cancel=await analysisRequest('/jobs/'+again.data.id+'/cancel',{token:again.data.token});assert.ok(['cancelled','done'].includes(cancel.data.status));
  console.log('Analysis API: real Stockfish report, private account restore, Dev role checks, invalid PGN, token isolation, CORS and cancellation passed.');
}finally{await removeTestAccounts();}
