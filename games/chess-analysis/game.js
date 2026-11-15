(function(){
  'use strict';
  const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const META={brilliant:['Brillant','!!','#28b4af'],great:['Großartig','!','#69a6d2'],best:['Bester Zug','★','#91b66a'],excellent:['Ausgezeichnet','✓','#a5bb84'],good:['Gut','✓','#91b66a'],book:['Buchzug','▣','#b8a482'],inaccuracy:['Ungenauigkeit','?!','#e6b758'],mistake:['Fehler','?','#ed934c'],blunder:['Patzer','??','#eb655e'],miss:['Verpasste Chance','×','#de806d']};
  const BAD=new Set(['inaccuracy','mistake','blunder','miss']);
  const DEMO_SHORT='[Event "Kurze Demo"]\n[White "Weiß"]\n[Black "Schwarz"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  const DEMO_LONG='[Event "Legals Matt"]\n[White "Legals Angriff"]\n[Black "Schwarz"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 d6 4. Nc3 Bg4 5. Nxe5 Bxd1 6. Bxf7+ Ke7 7. Nd5# 1-0';
  let report=null,ply=0,flipped=false,variation=null,activeJob=null,timer=0,generation=0,owner=null,busy=false;
  const account=()=>window.SpioniroAccount;
  const creds=()=>({username:account().getUsername(),code:account().getCode()});
  const sanDE=s=>String(s||'').replace(/^[NBRQK]/,c=>({N:'S',B:'L',R:'T',Q:'D',K:'K'}[c])).replace(/=([NBRQ])/g,(_,c)=>'='+({N:'S',B:'L',R:'T',Q:'D'}[c]));
  const accuracyText=value=>value==null?'— Genauigkeit':Number(value).toLocaleString('de-DE',{minimumFractionDigits:1,maximumFractionDigits:1})+' % Genauigkeit';
  const explainDE=s=>String(s||'').replace(/\b[NBRQK][a-h1-8]?[a-h1-8]?x?[a-h][1-8](?:=[NBRQ])?[+#]?/g,sanDE);
  async function api(path,body){
    const env=window.ENV||{},key=env.SUPABASE_PUBLISHABLE_KEY;
    if(!env.SUPABASE_URL||!key)throw Error('Der Analyseserver ist nicht konfiguriert.');
    let response;
    try{response=await fetch(env.SUPABASE_URL+'/functions/v1/chess-analysis'+path,{method:body?'POST':'GET',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});}catch(_){throw Error('Der Analyseserver ist gerade nicht erreichbar. Bitte erneut versuchen.');}
    let data;try{data=await response.json();}catch(_){throw Error('Der Analyseserver hat nicht korrekt geantwortet.');}
    if(!response.ok){const error=Error(data?.error||data?.msg||'Die Analyse konnte nicht geladen werden.');error.status=response.status;throw error;}
    return data;
  }
  function error(message){$('#formError').textContent=message||'';}
  function setBusy(value){busy=value;$('#startBtn').disabled=value;$('#pgn').disabled=value;$('#quality').disabled=value;$('#pgnFile').disabled=value;}
  function forget(){clearTimeout(timer);timer=0;activeJob=null;generation++;setBusy(false);$('#progressCard').hidden=true;}
  async function handleAccount(){
    const a=account(),snap=a?.getSnapshot?.(),allowed=a?.isLoggedIn?.()&&['dev','support'].includes(snap?.role),next=allowed?a.getUserId():null;
    $('#gate').hidden=!!allowed;$('#workspace').hidden=!allowed;
    if(next===owner)return;
    forget();owner=next;report=null;$('#review').hidden=true;$('#importCard').hidden=false;error('');
    $('#pgn').value='';for(const selector of ['#board','#movesList','#qualityRows','#evalChart','#lineMoves'])$(selector).replaceChildren();
    for(const selector of ['#matchTitle','#moveExplanation','#whiteName','#blackName','#whiteAccuracy','#blackAccuracy'])$(selector).textContent='';
    if(!next)return;
    const id=generation;
    try{const saved=await api('/session',creds());if(id!==generation)return;if(saved)acceptJob(saved,id);}catch(e){if(id===generation)error(e.message);}
  }
  async function health(){
    const el=$('#serverStatus');
    try{const h=await api('/health');if(!h.ok)throw Error();el.textContent=h.engine+' · Server bereit';el.classList.add('ready');}
    catch(_){el.textContent='Analyseserver derzeit nicht erreichbar';el.classList.remove('ready');}
  }
  async function start(event){
    event?.preventDefault();if(busy||!owner)return;
    error('');const pgn=$('#pgn').value.trim();if(!pgn){error('Bitte zuerst eine PGN-Partie einfügen oder eine Demo laden.');return;}
    if(new TextEncoder().encode(pgn).length>32768){error('Die PGN-Datei darf höchstens 32 KB groß sein.');return;}
    forget();setBusy(true);$('#review').hidden=true;const id=generation;
    try{const job=await api('/jobs',{...creds(),pgn,profile:$('#quality').value});if(id!==generation)return;acceptJob(job,id);}
    catch(e){if(id===generation){setBusy(false);error(e.message);}}
  }
  function acceptJob(job,id){
    activeJob={id:job.id,token:job.token||activeJob?.token};
    if(job.status==='done'){forget();showReport(job.report);return;}
    if(job.status==='error'||job.status==='cancelled'){forget();error(job.error||(job.status==='cancelled'?'Analyse abgebrochen.':'Die Analyse ist fehlgeschlagen.'));return;}
    setBusy(true);$('#progressCard').hidden=false;
    $('#progressTitle').textContent=job.status==='queued'?'Deine Partie wartet auf den Server …':'Deine Partie wird analysiert …';
    $('#progressText').textContent=job.done+' von '+job.total+' Halbzügen geprüft';
    $('#progress').value=job.total?Math.round(job.done/job.total*100):0;
    clearTimeout(timer);timer=setTimeout(()=>poll(id),document.hidden?4000:800);
  }
  async function poll(id){
    if(id!==generation||!activeJob)return;
    const job=activeJob;
    try{const result=await api('/jobs/'+job.id+'/read',{token:job.token});if(id===generation)acceptJob(result,id);}
    catch(e){if(id===generation){if(e.status===404){forget();$('#importCard').hidden=false;error(e.message);return;}$('#progressText').textContent=e.message+' Die Serveranalyse läuft im Hintergrund weiter.';timer=setTimeout(()=>poll(id),4000);}}
  }
  function showReport(data){
    if(!data||data.schema!==1||!Array.isArray(data.rows)||!data.rows.length){error('Der Analysebericht ist unvollständig. Bitte neu starten.');return;}
    report=data;variation=null;ply=Math.max(1,data.rows.findIndex(r=>BAD.has(r.kind))+1);
    $('#importCard').hidden=true;$('#review').hidden=false;
    for(const color of ['w','b']){
      const prefix=color==='w'?'white':'black',player=data.summary[color];
      $('#'+prefix+'Name').textContent=player.name;
      $('#'+prefix+'Accuracy').textContent=accuracyText(player.accuracy);
      $('#summary'+(color==='w'?'White':'Black')).textContent=player.name;
    }
    $('#matchTitle').textContent=data.summary.w.name+' gegen '+data.summary.b.name;
    $('#reportMeta').textContent=data.rows.length+' Halbzüge · '+data.engine+' · '+(data.profile==='standard'?'Gründliche Analyse':'Schnellanalyse')+' · '+data.seconds+' s';
    $('#qualityRows').innerHTML=Object.entries(META).map(([kind,[name,,color]])=>{
      const w=data.summary.w.counts[kind]||0,b=data.summary.b.counts[kind]||0;
      return '<div class="quality-row'+(!w&&!b?' zero':'')+'" style="--tag:'+color+'"><span class="quality-label-name"><i class="quality-dot"></i>'+name+'</span><span>'+w+'</span><span>'+b+'</span></div>';
    }).join('');
    const pairs=new Map();data.rows.forEach((row,i)=>{if(!pairs.has(row.moveNumber))pairs.set(row.moveNumber,{});pairs.get(row.moveNumber)[row.color]={row,index:i+1};});
    const button=item=>{if(!item)return '<span></span>';const {row,index}=item,meta=META[row.kind]||META.best;return '<button type="button" data-ply="'+index+'" style="--tag:'+meta[2]+'" title="'+esc(meta[0])+'" aria-label="'+esc(row.moveNumber+(row.color==='w'?'. ':' … ')+sanDE(row.san)+': '+meta[0])+'"><span>'+esc(sanDE(row.san))+'</span><span class="move-mark" aria-hidden="true">'+meta[1]+'</span></button>';};
    $('#movesList').innerHTML=[...pairs].map(([number,pair])=>'<div class="move-pair"><span class="move-number">'+number+'.</span>'+button(pair.w)+button(pair.b)+'</div>').join('');
    $('#timeline').max=data.rows.length;renderSelection();
  }
  const current=()=>report&&ply>0?report.rows[ply-1]:null;
  function evaluation(){const row=current();return variation!==null?row.beforeEvaluation:row?.evaluation||report.rows[0].beforeEvaluation;}
  function valueOf(e){if(e?.mate!==null&&e?.mate!==undefined){if(e.winner)return e.winner==='w'?10:-10;return e.mate>0?10:e.mate<0?-10:0;}return Math.max(-10,Math.min(10,(e?.cp||0)/100));}
  function evalLabel(e){if(e?.winner)return(e.winner==='w'?'Weiß':'Schwarz')+' setzt matt';if(e?.mate!==null&&e?.mate!==undefined)return(e.mate<0?'-':'')+'M'+Math.abs(e.mate);const value=(e?.cp||0)/100;return(value>0?'+':'')+value.toLocaleString('de-DE',{minimumFractionDigits:1,maximumFractionDigits:2});}
  function coords(square){let col=square.charCodeAt(0)-97,row=8-Number(square[1]);if(flipped){row=7-row;col=7-col;}return[(col+.5)*100,(row+.5)*100];}
  function renderBoard(){
    const row=current(),line=row?.best?.line||[];
    const fen=variation===0?row.beforeFen:variation>0?line[variation-1].fen:row?.fen||report.initialFen;
    const last=variation>0?line[variation-1].uci:variation===null?row?.uci:null;
    const pieces=[];for(const rank of fen.split(' ')[0].split('/')){for(const char of rank){if(/[1-8]/.test(char))for(let i=0;i<Number(char);i++)pieces.push('');else pieces.push(char);}}
    if(pieces.length!==64)return;
    const meta=META[row?.kind]||META.best,html=[];
    for(let dr=0;dr<8;dr++)for(let dc=0;dc<8;dc++){
      const r=flipped?7-dr:dr,c=flipped?7-dc:dc,square='abcdefgh'[c]+(8-r),piece=pieces[r*8+c],color=piece&&piece===piece.toUpperCase()?'w':'b';
      const marked=last&&(last.slice(0,2)===square||last.slice(2,4)===square);
      html.push('<div class="square'+((r+c)%2?' dark':'')+(marked?' last':'')+'" data-square="'+square+'" data-color="'+(piece?color:'')+'">'+(piece&&/^[prnbqk]$/i.test(piece)?ChessPieces.svg(color,piece.toLowerCase()):'')+(dc===0?'<span class="coordinate rank">'+(8-r)+'</span>':'')+(dr===7?'<span class="coordinate file">'+'abcdefgh'[c]+'</span>':'')+(variation===null&&last?.slice(2,4)===square?'<span class="board-badge" style="--tag:'+meta[2]+'" aria-hidden="true">'+meta[1]+'</span>':'')+'</div>');
    }
    $('#board').innerHTML=html.join('');$('#board').setAttribute('aria-label',variation!==null?'Enginevariante, Schritt '+variation:ply?'Stellung nach '+row.moveNumber+(row.color==='w'?'. ':' … ')+sanDE(row.san):'Ausgangsstellung');
    const arrow=$('#bestArrow');arrow.toggleAttribute('hidden',variation!==0);
    if(variation===0){const from=coords(row.best.uci.slice(0,2)),to=coords(row.best.uci.slice(2,4));arrow.setAttribute('x1',from[0]);arrow.setAttribute('y1',from[1]);arrow.setAttribute('x2',to[0]);arrow.setAttribute('y2',to[1]);}
    const e=evaluation(),value=valueOf(e);$('#evalFill').style.height=(50+value*4.8)+'%';$('#evalFill').style.top=flipped?'0':'auto';$('#evalFill').style.bottom=flipped?'auto':'0';$('#evalText').textContent=e?.winner?(e.winner==='w'?'1–0':'0–1'):evalLabel(e);$('.eval-bar').title=(variation!==null?'Bewertung am Anfang der Enginevariante: ':'Bewertung aus Sicht von Weiß: ')+evalLabel(e);
    for(const [id,color]of [['black',flipped?'w':'b'],['white',flipped?'b':'w']]){const player=report.summary[color];$('#'+id+'Name').textContent=player.name;$('#'+id+'Accuracy').textContent=accuracyText(player.accuracy);$('#'+id+'Name').previousElementSibling.className='player-dot '+(color==='w'?'white':'black');}
  }
  function renderChart(){
    const values=[report.rows[0].beforeEvaluation,...report.rows.map(r=>r.evaluation)],n=report.rows.length;
    const point=(e,i)=>[i/n*600,55-valueOf(e)*4.7],points=values.map((e,i)=>point(e,i).join(',')),x=ply/n*600,y=point(values[ply],ply)[1];
    $('#evalChart').innerHTML='<line x1="0" y1="55" x2="600" y2="55" stroke="#5c6a5e" stroke-dasharray="3 4"/><polygon points="0,55 '+points.join(' ')+' 600,55" fill="#b7d89722"/><polyline points="'+points.join(' ')+'" fill="none" stroke="#b4d68b" stroke-width="2" vector-effect="non-scaling-stroke"/><line x1="'+x+'" y1="0" x2="'+x+'" y2="110" stroke="#d1e1bd" opacity=".5"/><circle cx="'+x+'" cy="'+y+'" r="4" fill="#e8f1dc"/>';
  }
  function renderSelection(){
    if(!report)return;const row=current(),meta=META[row?.kind]||['Ausgangsstellung','•','#a2cd78'];
    $('.move-card').style.setProperty('--tag',meta[2]);$('#moveSymbol').textContent=meta[1];$('#moveLabel').textContent=row?meta[0]:'Bereit für deinen Rückblick';
    $('#moveTitle').textContent=row?row.moveNumber+(row.color==='w'?'. ':' … ')+sanDE(row.san):'Ausgangsstellung';
    $('#moveExplanation').textContent=row?explainDE(row.explanation):'Gehe die Partie mit den Pfeilen oder der Zugliste durch. Die Bewertung gilt immer aus Sicht von Weiß.';
    $('#moveEval').textContent=evalLabel(evaluation());$('#showBest').hidden=!row;
    if(row)$('#showBest').firstChild.textContent=(row.uci===row.best.uci?'Beste Fortsetzung ansehen ':'Bessere Fortsetzung ansehen ');
    $('#variation').hidden=variation===null;
    if(variation!==null)$('#lineMoves').innerHTML='<button data-variation="0" class="'+(variation===0?'selected':'')+'">Vor dem Zug</button>'+row.best.line.map((move,i)=>'<button data-variation="'+(i+1)+'" class="'+(variation===i+1?'selected':'')+'">'+esc(sanDE(move.san))+'</button>').join('');
    $('#plyLabel').textContent=variation!==null?'Variante · Schritt '+variation:ply+' / '+report.rows.length;
    $('#firstMove').disabled=$('#prevMove').disabled=ply===0;$('#nextMove').disabled=$('#lastMove').disabled=ply===report.rows.length;
    $('#timeline').value=ply;
    document.querySelectorAll('#movesList button').forEach(b=>{const active=Number(b.dataset.ply)===ply;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
    const active=$('#movesList .active'),list=$('#movesList');if(active){const top=active.offsetTop-list.offsetTop;if(top<list.scrollTop)list.scrollTop=top;else if(top+active.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=top+active.offsetHeight-list.clientHeight;}
    renderBoard();renderChart();
  }
  function select(next){if(!report)return;ply=Math.min(report.rows.length,Math.max(0,next));variation=null;renderSelection();}
  function fillDemo(pgn){if(busy)return;$('#pgn').value=pgn;$('#importCard').hidden=false;error('');}
  $('#analysisForm').addEventListener('submit',start);
  $('#demoShort').onclick=()=>fillDemo(DEMO_SHORT);$('#demoLong').onclick=()=>fillDemo(DEMO_LONG);
  $('#pgnFile').onchange=async event=>{const file=event.target.files[0];if(!file)return;if(file.size>32768){error('Die PGN-Datei darf höchstens 32 KB groß sein.');return;}$('#pgn').value=await file.text();error('');};
  $('#loginBtn').onclick=()=>window.SpioniroAccountUI?.open?.();
  $('#cancelBtn').onclick=async()=>{if(!activeJob)return;const job=activeJob,id=generation;try{const result=await api('/jobs/'+job.id+'/cancel',{token:job.token});if(id===generation)acceptJob(result,id);}catch(e){error(e.message);}};
  $('#newReview').onclick=()=>{$('#importCard').hidden=false;$('#pgn').focus();};
  $('#firstMove').onclick=()=>select(0);$('#prevMove').onclick=()=>select(ply-1);$('#nextMove').onclick=()=>select(ply+1);$('#lastMove').onclick=()=>report&&select(report.rows.length);
  $('#flipBoard').onclick=()=>{flipped=!flipped;renderBoard();};
  $('#timeline').oninput=event=>select(Number(event.target.value));
  $('#evalChart').onclick=event=>{const rect=event.currentTarget.getBoundingClientRect();select(Math.round((event.clientX-rect.left)/rect.width*report.rows.length));};
  $('#movesList').onclick=event=>{const b=event.target.closest('[data-ply]');if(b)select(Number(b.dataset.ply));};
  $('#showBest').onclick=()=>{variation=0;renderSelection();};$('#returnGame').onclick=()=>{variation=null;renderSelection();};
  $('#lineMoves').onclick=event=>{const b=event.target.closest('[data-variation]');if(b){variation=Number(b.dataset.variation);renderSelection();}};
  $('#nextProblem').onclick=()=>{if(!report)return;const next=report.rows.findIndex((row,i)=>i+1>ply&&BAD.has(row.kind));const fallback=report.rows.findIndex(row=>BAD.has(row.kind));if(next>=0||fallback>=0)select((next>=0?next:fallback)+1);};
  document.addEventListener('keydown',event=>{if(!report||event.ctrlKey||event.altKey||event.metaKey||/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName))return;if(event.key==='ArrowLeft'){event.preventDefault();select(ply-1);}else if(event.key==='ArrowRight'){event.preventDefault();select(ply+1);}});
  account()?.onChange?.(handleAccount);setTimeout(handleAccount,0);health();
})();
