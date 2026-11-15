// Dedicated async Python/Stockfish service; account/Dev-role checks happen there.
const allowedOrigin=(origin:string)=>/^https:\/\/(www\.)?spioniro\.de$/.test(origin)||/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
Deno.serve(async(req:Request)=>{
  const origin=req.headers.get('origin')||'';
  const headers:Record<string,string>={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,GET,OPTIONS'};
  if(origin&&!allowedOrigin(origin))return new Response(JSON.stringify({error:'Diese Herkunft ist nicht freigeschaltet.'}),{status:403,headers});
  if(origin)headers['Access-Control-Allow-Origin']=origin;
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  const path=new URL(req.url).pathname.split('/chess-analysis')[1]||'/';
  if(!(req.method==='GET'&&path==='/health')&&!(req.method==='POST'&&(path==='/jobs'||path==='/session'||/^\/jobs\/[a-f0-9]{32}\/(read|cancel)$/.test(path))))return new Response(JSON.stringify({error:'Nicht gefunden.'}),{status:404,headers});
  let body:Uint8Array|undefined;
  if(req.method==='POST'){
    const reader=req.body?.getReader();let length=0;const chunks:Uint8Array[]=[];
    if(!reader)return new Response(JSON.stringify({error:'Leere Anfrage.'}),{status:400,headers});
    while(true){const item=await reader.read();if(item.done)break;length+=item.value.byteLength;if(length>65536){await reader.cancel();return new Response(JSON.stringify({error:'Die Anfrage ist zu groß.'}),{status:413,headers});}chunks.push(item.value);}
    body=new Uint8Array(length);let offset=0;for(const chunk of chunks){body.set(chunk,offset);offset+=chunk.byteLength;}
  }
  try{
    const response=await fetch('http://spioniro-chess-analysis:8092'+path,{method:req.method,headers:{'Content-Type':'application/json'},body,signal:AbortSignal.timeout(10000)});
    return new Response(response.body,{status:response.status,headers});
  }catch(_){return new Response(JSON.stringify({error:'Der Analyseserver ist gerade nicht erreichbar. Bitte später erneut versuchen.'}),{status:503,headers});}
});
