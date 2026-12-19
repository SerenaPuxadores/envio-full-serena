/* ===== GESTOR · DEVOLUÇÕES (Mercado Livre · vendas Full) ===== */
let DV_CARREGANDO=false;
async function dvCarregar(){ if(DV_CARREGANDO) return; DV_CARREGANDO=true; DB.dvErro=null;
  try{ DB.dv=await api("dev_painel",{dias:DB.dvDias||30}); }catch(x){ DB.dvErro=x.message; }
  DV_CARREGANDO=false;
  if(!DB.dvErro&&DB.dvDias&&DB.dv.dias!==DB.dvDias) return dvCarregar(); /* trocou o período enquanto carregava */
  if(DB.tab==="devolucoes") render(); }
async function dvSincronizar(){ if(DB.dvSync) return; DB.dvSync=true; render();
  try{ const r=await api("dev_sync",{}); toast(r.parcial?`Sincronizando… ${n0(r.devolucoes)} atualizadas, o resto continua sozinho`:`Devoluções sincronizadas · ${n0(r.devolucoes)}`); }catch(x){ toast(x.message); }
  DB.dvSync=false; await dvCarregar(); }

const DV_CAT={full:["Voltou ao Full","dv-full"],loja:["Voltou para nosso estoque","dv-loja"],nao:["Entrega não concluída","dv-nao"],sem:["Sem retorno do produto","dv-sem"],and:["Em andamento","dv-and"]};
const DV_RET={pending:"Aguardando o comprador enviar",label_generated:"Etiqueta de devolução gerada",shipped:"Devolução a caminho",delivered:"Devolução entregue",not_delivered:"Devolução não entregue",
  closed:"Encerrada",cancelled:"Cancelada",expired:"Expirada (comprador não enviou)",failed:"Falhou",nao_entregue:"Entrega não concluída"};
const DV_RES={warehouse_decision:"Decisão do Full após revisar o produto",return_expired:"Comprador não enviou o produto",item_returned:"Produto devolvido",payment_refunded:"Dinheiro devolvido ao comprador",
  already_shipped:"Produto já enviado",timeout:"Prazo esgotado",partial_refunded:"Reembolso parcial",low_cost:"Reembolso sem devolução (baixo custo)",worked_out_with_seller:"Resolvido com o vendedor",
  respondent_timeout:"Prazo do vendedor esgotado",coverage_decision:"Coberto pelo Mercado Livre",prepaid_refund:"Reembolso antecipado",warehouse_timeout:"Demora na revisão do Full",
  return_canceled:"Devolução cancelada",opened_claim_by_mistake:"Aberta por engano",product_delivered:"Produto entregue ao comprador",found_missing_parts:"Peças encontradas",item_changed:"Produto trocado",
  reimbursed:"Reembolsado",not_delivered:"Não entregue",refund:"Reembolso"};
const DV_COND={saleable:"vendável (voltou ao estoque)",unsaleable:"não vendável",discard:"descartado",damaged:"avariado",missing:"faltando peças",different:"produto diferente",not_received:"não recebido"};
const DV_IND={notSupported:["Não aceito pelo Full",true],damaged:["Avariado",true],withdrawal:["Reservado para retirada",true],noFiscalCoverage:["Sem cobertura fiscal",false],lost:["Extraviado",false],
  transfer:["Em transferência",false],internal_process:["Em processo interno",false],quarantine:["Em quarentena",false],inQuarantine:["Em quarentena",false]};
const DV_MONEY={refunded:"Dinheiro devolvido ao comprador",retained:"Dinheiro retido",available:"Dinheiro liberado para você"};
const dvRep=r=>r.reputacao==="affected";
/* custo do Mercado Livre que ficou com a loja: tarifa de devolução + tarifas da venda que não foram estornadas */
const dvCusto=r=>r.fat_em?(+r.tarifa_dev||0)+(+r.tarifas_cobr||0)-(+r.tarifas_est||0):null;
const dvData=d=>d?new Date(d).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit",year:"2-digit"}):"—";
const dvHora=d=>d?new Date(d).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"}):"—";

/* quem a resolução favoreceu: complainant = comprador, respondent = loja */
function dvFav(r){ const b=r.beneficiado||"";
  if(r.origem==="nao_entregue") return ["—",""];
  if(b.includes("complainant")&&b.includes("respondent")) return ["Ambos","dv-and"];
  if(b.includes("complainant")) return ["Comprador","dv-nao"];
  if(b.includes("respondent")) return ["Loja","dv-full"];
  return r.claim_status==="opened"?["Em andamento","dv-and"]:["Nenhum",""]; }
function dvCat(r){
  if(r.origem==="nao_entregue") return "nao";
  if(r.destino==="seller_address") return "loja";
  if(r.destino==="warehouse") return "full";
  if(r.claim_status==="opened") return "and";
  return "sem"; }
function dvSituacao(r){
  if(r.origem==="nao_entregue") return "O comprador não recebeu e o pedido voltou ao Full";
  const p=[]; if(r.ret_status) p.push(DV_RET[r.ret_status]||r.ret_status);
  if(r.claim_status==="opened") p.push("reclamação aberta"); else if(r.resolucao) p.push(DV_RES[r.resolucao]||r.resolucao);
  return p.join(" · ")||"—"; }

/* eventos do pedido: os do Mercado Livre + as movimentações do estoque do Full ligadas ao pedido */
function dvEventos(r){
  const dest=x=>x==="warehouse"?"Full":x==="seller_address"?"nosso estoque":"—";
  const ev=(r.eventos||[]).map(e=>{ const [a,b]=String(e.x||"").split("|"); let t;
    switch(e.t){
      case "venda": t=`Venda realizada${a?` · ${n0(+a)} un × ${BRL(+b)}`:""}`; break;
      case "envio_saiu": t="Pedido saiu do Full para o comprador"; break;
      case "envio_visita": t="Primeira tentativa de entrega"; break;
      case "envio_entregue": t="Pedido entregue ao comprador"; break;
      case "envio_nao_entregue": t="Entrega ao comprador não concluída"; break;
      case "envio_retornou": t="Pedido voltou ao remetente"; break;
      case "envio_cancelado": t="Envio cancelado"; break;
      case "pedido_cancelado": t="Pedido cancelado"+(a==="mediations"?" pela mediação":""); break;
      case "reclamacao": t=a==="opened"?"Comprador abriu a devolução":a==="closed"?"Reclamação encerrada":`Reclamação: ${a}`; break;
      case "mediacao": t=a==="opened"?"Mercado Livre entrou como mediador":a==="closed"?"Mediação encerrada":`Mediação: ${a}`; break;
      case "retorno_criado": t=`Devolução criada · destino ${dest(a)}`; break;
      case "retorno_enviado": t="Comprador postou a devolução"; break;
      case "retorno_entregue": t=`Devolução recebida no ${dest(a)}`; break;
      case "retorno_nao_entregue": t="Devolução não entregue"; break;
      case "retorno_cancelado": t="Envio da devolução cancelado"; break;
      case "revisao": t=`Full revisou o produto: ${DV_COND[a]||a}`; break;
      case "resolucao": t=`Resolução: ${DV_RES[a]||a}${b?` · a favor do ${b.includes("complainant")?"comprador":b.includes("respondent")?"vendedor":b}`:""}`; break;
      case "retorno_fechado": t=`Devolução encerrada${b?` · ${DV_MONEY[b]||b}`:""}`; break;
      default: t=e.t; }
    return {d:e.d,t,src:"ml"}; });
  ((DB.dv||{}).ops||[]).filter(o=>String(o.value)===r.order_id).forEach(o=>{
    const q=Math.abs(o.disp||0)+Math.abs(o.indisp||0);
    ev.push({d:o.data,t:o.tipo==="sale_return"?`Produto reentrou no estoque do Full (${o.disp>0?`+${n0(o.disp)} disponível`:`${n0(q)} indisponível`}) · ${o.inv}`
      :o.tipo==="sale_delivery_cancelation"?`Voltou ao estoque do Full (+${n0(q)}) · ${o.inv}`
      :o.tipo==="quarantine_reservation"?`Produto em quarentena no Full · ${o.inv}`:`Produto saiu da quarentena · ${o.inv}`,src:"full"}); });
  return ev.filter(e=>e.d).sort((a,b)=>Date.parse(a.d)-Date.parse(b.d)); }

/* número que anima: o valor fica em data-v e o formato em data-f */
const DV_FMT={n:v=>n0(Math.round(v)),brl:v=>BRL(v),dec:v=>v.toLocaleString("pt-BR",{maximumFractionDigits:1}),pct:v=>v.toLocaleString("pt-BR",{maximumFractionDigits:1})+"%"};
const dvNum=(k,v,f="n")=>v==null?`<span class="num">—</span>`:`<span class="num" data-nk="${k}" data-v="${v}" data-f="${f}">${DV_FMT[f](v)}</span>`;

function dvGrafico(lst,dias){
  const D=864e5, hoje=new Date(); hoje.setHours(0,0,0,0);
  const passo=dias<=31?1:7, nb=Math.ceil(dias/passo), ini=hoje.getTime()-(nb-1)*passo*D;
  const bins=Array.from({length:nb},(_,i)=>({t:ini+i*passo*D,full:0,loja:0,nao:0,sem:0,and:0}));
  lst.forEach(r=>{ const k=Math.floor((new Date(r.devol_em).setHours(0,0,0,0)-ini)/(passo*D)); if(k>=0&&k<nb) bins[k][dvCat(r)]++; });
  const ordem=["full","loja","nao","and","sem"], soma=b=>ordem.reduce((t,k)=>t+b[k],0);
  /* eixo só com números inteiros e intervalos iguais */
  const max=Math.max(1,...bins.map(soma)), st=[1,2,5,10,20,50,100,200,500].find(x=>max/x<=4)||1000, topo=Math.ceil(max/st)*st;
  const ticks=Array.from({length:topo/st+1},(_,i)=>i*st);
  const dm=t=>new Date(t).toLocaleDateString("pt-BR",{day:"2-digit",month:"2-digit"}), cada=Math.ceil(nb/15);
  const cols=bins.map((b,i)=>{ const n=soma(b), per=passo>1?`${dm(b.t)} a ${dm(b.t+6*D)}`:dm(b.t), ks=ordem.filter(k=>b[k]);
    return `<div class="dvcol ${i<nb*.34?"ini":i>=nb*.66?"fim":""}" ${n?`tabindex="0" role="img" aria-label="${per}: ${ks.map(k=>`${DV_CAT[k][0]} ${b[k]}`).join(", ")}"`:""}>
      ${ks.map(k=>`<i class="dvbar ${DV_CAT[k][1]}" data-b="${b.t}-${k}" data-i="${i/nb}" style="height:${(b[k]/topo*100).toFixed(2)}%"></i>`).join("")}
      ${n?`<div class="dvtip" style="bottom:calc(${(n/topo*100).toFixed(2)}% + 8px)"><b>${per}</b>${ks.map(k=>`<span><i class="${DV_CAT[k][1]}"></i>${DV_CAT[k][0]}<em class="num">${b[k]}</em></span>`).join("")}</div>`:""}
      ${(nb-1-i)%cada===0?`<time ${(nb-1-i)%(cada*Math.ceil(nb/cada/5))?'class="ex"':""}>${dm(b.t)}</time>`:""}</div>`; }).join("");
  return `<figure class="dvchart"><figcaption><h3>Devoluções por ${passo===1?"dia":"semana"}</h3>
    <span class="dvleg">${ordem.filter(k=>bins.some(b=>b[k])).map(k=>`<span><i class="${DV_CAT[k][1]}"></i>${DV_CAT[k][0]}</span>`).join("")}</span></figcaption>
    <div class="dvplot">${ticks.map(v=>`<div class="dvtick" style="bottom:${v/topo*100}%"><span class="num">${v}</span></div>`).join("")}
      <div class="dvcols">${cols}</div></div></figure>`; }

/* ---- animações (Devoluções e Ads): antes de redesenhar, guarda o que está na tela; depois, cada peça parte de onde estava.
   Redesenho sem mudança não anima nada. Com "reduzir movimento" ligado no sistema, tudo aparece pronto. ---- */
let DV_FOTO=null;
const DV_EASE="cubic-bezier(.22,.8,.24,1)";
const dvParado=()=>matchMedia("(prefers-reduced-motion: reduce)").matches||!Element.prototype.animate;
function dvFoto(tela){
  const pg=document.querySelector(`.dvpg[data-pg="${tela}"]:not(.esq)`); DV_FOTO=null; if(!pg||dvParado()) return;
  const m=(sel,k,f)=>new Map([...pg.querySelectorAll(sel)].map(e=>[e.dataset[k],f(e)]));
  const plot=pg.querySelector(".dvcols")?.clientHeight||1, tb=pg.querySelector("[data-lista] tbody")?.getBoundingClientRect().top||0;
  DV_FOTO={num:m("[data-nk]","nk",e=>e._v??+e.dataset.v), bar:m("[data-b]","b",e=>e.offsetHeight/plot*100), larg:m("[data-w]","w",e=>e.offsetWidth/(e.parentNode.offsetWidth||1)*100),
    seg:new Map([...pg.querySelectorAll(".seg")].map(g=>{ const t=g.querySelector(".dvthumb")||g.querySelector('[aria-pressed="true"]'), a=g.getBoundingClientRect(), r=t?.getBoundingClientRect(); return [g.getAttribute("aria-label"),r&&{x:r.left-a.left,y:r.top-a.top,w:r.width}]; })),
    lin:m("[data-ln]","ln",e=>e.getBoundingClientRect().top-tb), aberto:pg.querySelector(".dvrow.on")?.dataset.o||null, busca:!!document.activeElement?.closest?.(".busca2")}; }
function dvAnimar(){
  const pg=document.querySelector(".dvpg:not(.esq)"), F=DV_FOTO; DV_FOTO=null; if(!pg||dvParado()) return;
  const an=(e,de,para,o)=>e.animate([de,para],{duration:620,easing:DV_EASE,fill:"backwards",...o});
  if(!F) pg.querySelectorAll(".dvb").forEach((e,i)=>an(e,{opacity:0,transform:"translateY(10px)"},{opacity:1,transform:"none"},{duration:420,delay:i*55}));
  /* números contam do valor anterior até o novo */
  const ns=[...pg.querySelectorAll("[data-nk]")].map(e=>({e,a:F?.num.get(e.dataset.nk)??0,b:+e.dataset.v,f:DV_FMT[e.dataset.f]})).filter(x=>x.a!==x.b);
  if(ns.length){ const t0=performance.now(), q=t=>{ const p=Math.min(1,Math.max(0,(t-t0)/750)), k=1-Math.pow(1-p,4);
      ns.forEach(x=>{ x.e._v=p<1?x.a+(x.b-x.a)*k:x.b; x.e.textContent=x.f(x.e._v); }); if(p<1&&ns[0].e.isConnected) requestAnimationFrame(q); }; q(t0); }
  /* barras do gráfico e faixas de proporção */
  pg.querySelectorAll("[data-b]").forEach(e=>{ const a=F?.bar.get(e.dataset.b)??0, b=parseFloat(e.style.height); if(Math.abs(a-b)>.6) an(e,{height:a+"%"},{height:b+"%"},{delay:a?0:e.dataset.i*260}); });
  pg.querySelectorAll("[data-w]").forEach(e=>{ const a=F?.larg.get(e.dataset.w)??0, b=e.offsetWidth/(e.parentNode.offsetWidth||1)*100; if(Math.abs(a-b)>.6) an(e,{width:a+"%"},{width:b+"%"},{duration:720}); });
  if(!F) return;
  /* a marca do filtro desliza até a opção escolhida */
  pg.querySelectorAll(".seg").forEach(g=>{ const a=F.seg.get(g.getAttribute("aria-label")), p=g.querySelector('[aria-pressed="true"]'); if(!a||!p) return;
    const G=g.getBoundingClientRect(), r=p.getBoundingClientRect(), b={x:r.left-G.left,y:r.top-G.top,w:r.width}; if(Math.abs(a.x-b.x)<1&&Math.abs(a.y-b.y)<1) return;
    const t=document.createElement("i"); t.className="dvthumb"; t.style.height=r.height+"px"; g.prepend(t); g.classList.add("mov");
    const cs=v=>({transform:`translate(${v.x-g.clientLeft}px,${v.y-g.clientTop}px)`,width:v.w+"px"});
    an(p,{color:"#5B6970"},{color:"#F7F4EF"},{duration:200});
    an(t,cs(a),cs(b),{duration:340,fill:"both"}).onfinish=()=>{ t.remove(); g.classList.remove("mov"); }; });
  /* linhas: as que continuam deslizam para o novo lugar, as novas aparecem; a busca por texto não anima */
  const L=[...pg.querySelectorAll("[data-ln]")], ids=[...F.lin.keys()];
  if(!F.busca&&(L.length!==ids.length||L.some((e,i)=>e.dataset.ln!==ids[i]))){ const tb=pg.querySelector("[data-lista] tbody").getBoundingClientRect().top;
    const top=L.map(e=>e.getBoundingClientRect().top-tb);
    L.forEach((e,i)=>{ const a=F.lin.get(e.dataset.ln); if(a==null) an(e,{opacity:0},{opacity:1},{duration:260,delay:Math.min(i,10)*18}); else if(Math.abs(a-top[i])>1) an(e,{transform:`translateY(${a-top[i]}px)`},{transform:"none"},{duration:380}); }); }
  /* detalhe do pedido abre empurrando as linhas de baixo */
  const on=pg.querySelector(".dvrow.on"); if(on&&on.dataset.o!==F.aberto){ const d=pg.querySelector(".dvabre"); an(d,{height:"0px",opacity:0},{height:d.scrollHeight+"px",opacity:1},{duration:340}); an(on.querySelector(".dvchev"),{transform:"rotate(0)"},{transform:"rotate(180deg)"},{duration:340}); }
}
/* abrir/fechar uma linha: o detalhe aberto recolhe antes de redesenhar */
function dvAbrir(o){
  const prox=DB.dvOpen===o?null:o, d=document.querySelector(".dvabre"), fim=()=>{ if(fim.ok) return; fim.ok=true; DB.dvOpen=prox; render(); };
  if(!d||dvParado()) return fim();
  const op={duration:200,easing:DV_EASE,fill:"forwards"}; d.animate([{height:d.offsetHeight+"px",opacity:1},{height:"0px",opacity:0}],op);
  document.querySelector(".dvrow.on .dvchev")?.animate([{transform:"rotate(180deg)"},{transform:"rotate(0)"}],op); setTimeout(fim,200); }

function gDevol(){ dvFoto("devolucoes"); return dvTela(); }
function dvTela(){
  const pag=(h,cls="",at="")=>`<div class="dvpg ${cls}" data-pg="devolucoes" ${at}>${h}</div>`;
  const hdr=`<div class="hdr"><div><span class="eyebrow">Mercado Livre · Full</span><h1>Devoluções</h1></div>
    <div class="acts">${DB.dv?.dev_sync?`<span class="muted">Atualizado ${dvHora(DB.dv.dev_sync)}</span>`:""}<button class="btn ${DB.dvSync?"dvgira":""}" data-act="dv-sync" ${DB.dvSync?"disabled":""}>${DB.dvSync?"Sincronizando…":"Sincronizar devoluções"}</button></div></div>`;
  if(!DB.dv&&!DB.dvErro){ dvCarregar(); return pag(hdr+`<p class="muted" role="status">Carregando devoluções…</p><div class="dvbento" aria-hidden="true"><div class="dvb dvtaxa"></div><div class="dvb dvdest"></div><div class="dvb"></div><div class="dvb"></div></div><div class="dvb dvesq" aria-hidden="true"></div>`,"esq"); }
  if(DB.dvErro) return pag(hdr+`<div class="note warn"><span>${esc(DB.dvErro)}</span></div>`,"esq");
  const c=DB.dv, dias=c.dias;
  if(!c.conectado) return pag(hdr+`<div class="note warn"><span>Conecte o Mercado Livre na aba Estoque Full para ver as devoluções.</span></div>`,"esq");
  const orig=DB.dvOrig||"full", ehFull=r=>r.logistica==="fulfillment";
  const semClass=(c.devolucoes||[]).filter(r=>!r.logistica).length;
  const todos=orig==="full"?(c.devolucoes||[]).filter(ehFull):(c.devolucoes||[]);
  const fullDev=(c.devolucoes||[]).filter(ehFull);
  const cnt=k=>todos.filter(r=>dvCat(r)===k);
  const un=l=>l.reduce((t,r)=>t+(+r.qtd||0),0);
  /* taxas por pedido: pedidos devolvidos ÷ pedidos vendidos no período (Full com Full; geral com o total da conta) */
  const unDev=un(todos), todasDev=c.devolucoes||[];
  const tx=(a,b)=>b?a/b*100:null, txF=tx(fullDev.length,c.pedFull), txG=tx(todasDev.length,c.pedTotal);
  const reemb=todos.filter(r=>r.status_money==="refunded").reduce((t,r)=>t+(+r.valor||0),0);
  const repL=todos.filter(dvRep), tarL=todos.filter(r=>+r.tarifa_dev>0);
  const tarTot=tarL.reduce((t,r)=>t+(+r.tarifa_dev||0),0), naoEst=todos.reduce((t,r)=>t+(r.fat_em?Math.max(0,(+r.tarifas_cobr||0)-(+r.tarifas_est||0)):0),0);
  const semFat=todos.filter(r=>!r.fat_em&&/^2000/.test(r.order_id)).length;
  const favC=todos.filter(r=>dvFav(r)[0]==="Comprador").length, favL=todos.filter(r=>dvFav(r)[0]==="Loja").length;
  /* peças indisponíveis no Full: as que o Full não vende e podem ser retiradas */
  const ind=[]; (c.indisp||[]).forEach(e=>(e.detalhe||[]).forEach(d=>{ if(d.status==="transfer"||!d.quantity) return; ind.push({...e,st:d.status,q:d.quantity}); }));
  const ret=ind.filter(x=>(DV_IND[x.st]||[0,true])[1]);
  const filtro=DB.dvF||"todas", qs=normB(DB.dvQ||"");
  let lst=filtro==="todas"?todos:filtro==="rep"?todos.filter(dvRep):cnt(filtro);
  if(qs) lst=lst.filter(r=>buscaAprox(qs,[r.order_id,r.titulo,r.sku,r.item_id,dvSituacao(r)].join(" ")));
  const P=pager("dv",lst.length,20), pg=lst.slice(P.ini,P.fim);
  const PER=[[15,"15 dias"],[30,"30 dias"],[60,"60 dias"],[90,"90 dias"],[180,"180 dias"]];
  const linhas=pg.map(r=>{ const k=dvCat(r), aberto=DB.dvOpen===r.order_id;
    const dd=r.venda_em&&r.devol_em?Math.round((Date.parse(r.devol_em)-Date.parse(r.venda_em))/864e5):null;
    return `<tr class="dvrow ${aberto?"on":""}" data-act="dv-open" data-o="${esc(r.order_id)}" data-ln="${esc(r.order_id)}" tabindex="0" aria-expanded="${aberto}">
      <td class="mono">${esc(r.order_id)}${r.origem==="mediacao"||r.mediacao_id?`<div><span class="tag dv-and">mediação</span></div>`:""}${dvRep(r)?`<div><span class="tag dv-rep">afeta reputação</span></div>`:""}</td>
      <td><div class="dvtit">${esc(r.titulo||"—")}</div>${r.sku?`<span class="t2">SKU ${esc(r.sku)}</span>`:""}</td>
      <td class="num">${dvData(r.venda_em)}</td><td class="num">${dvData(r.devol_em)}${dd!==null?`<div class="t2">${dd} dia${dd===1?"":"s"} depois</div>`:""}</td>
      <td><span class="tag ${DV_CAT[k][1]}">${DV_CAT[k][0]}</span>${orig==="todas"&&r.logistica!=="fulfillment"?`<div class="t2">${r.logistica==="proprio"||r.logistica&&r.logistica!=="desconhecida"?"venda do estoque próprio":"origem não identificada"}</div>`:""}</td>
      <td class="dvsit">${esc(dvSituacao(r))}</td>
      <td>${(f=>f[1]?`<span class="tag ${f[1]}">${f[0]}</span>`:`<span class="t2">${f[0]}</span>`)(dvFav(r))}</td>
      <td class="r num">${n0(+r.qtd)}</td><td class="r num">${BRL(+r.valor)}</td>
      <td class="r num">${(v=>v==null?`<span class="t2">—</span>`:`<span class="${v>0?"dv-neg":""}" title="Tarifa de devolução ${BRL(+r.tarifa_dev||0)} · tarifas da venda cobradas ${BRL(+r.tarifas_cobr||0)} · estornadas ${BRL(+r.tarifas_est||0)}">${BRL(v)}</span>${+r.tarifa_dev>0?`<div class="t2">etiqueta ${BRL(+r.tarifa_dev)}</div>`:""}`)(dvCusto(r))}</td>
      <td class="r"><span class="dvchev" aria-hidden="true">▾</span></td></tr>
      ${aberto?`<tr class="dvdet"><td colspan="11"><div class="dvabre">${dvCard(r)}</div></td></tr>`:""}`; }).join("");
  /* a taxa em destaque acompanha o filtro; a comparação Full × geral aparece sempre */
  const ehF=orig==="full", txA=ehF?txF:txG, nD=ehF?fullDev.length:todasDev.length, nV=ehF?c.pedFull:c.pedTotal, esc100=Math.max(txF||0,txG||0)*1.15||1;
  const comp=(k,t,v,on)=>`<div class="${on?"on":""}"><span>${t}</span><div class="dvtrilho"><i data-w="tx-${k}" style="width:${((v||0)/esc100*100).toFixed(1)}%"></i></div><b>${dvNum("tx-"+k,v,"pct")}</b></div>`;
  const dest=["full","loja","nao","and","sem"].map(k=>({k,n:cnt(k).length,u:un(cnt(k))})).filter(x=>x.n||x.k!=="sem");
  const DN={full:"voltaram ao Full",loja:"voltaram para nosso estoque",nao:"entregas não concluídas",and:"em andamento",sem:"sem retorno do produto"};
  const lin=(t,s,v,cls="")=>`<div class="${cls}"><dt>${t}${s?`<small>${s}</small>`:""}</dt><dd>${v}</dd></div>`;
  const repA=repL.filter(r=>r.claim_status!=="closed").length, per=DB.dvDias||dias, busy=DV_CARREGANDO&&per!==dias;
  return pag(hdr+`
    <div class="dvfil"><div class="seg" role="group" aria-label="Origem da venda">${[["full","Vendas do Full"],["todas","Todas as vendas"]].map(([k,t])=>`<button aria-pressed="${orig===k}" data-act="dv-orig" data-o="${k}">${t}</button>`).join("")}</div><div class="seg" role="group" aria-label="Período">${PER.map(([d,t])=>`<button aria-pressed="${per===d}" data-act="dv-dias" data-d="${d}">${t}</button>`).join("")}</div></div>
    <div class="dvbento">
      <section class="dvb dvtaxa"><h3>Taxa de devolução ${ehF?"do Full":"geral"}</h3>
        <div class="dvbig">${dvNum("taxa",txA,"pct")}</div>
        <p>${nV==null?"Total de pedidos indisponível agora":`${dvNum("tx-d",nD)} de ${dvNum("tx-v",nV)} pedidos vendidos nos últimos ${dias} dias`}</p>
        <div class="dvcomp">${comp("full","Full",txF,ehF)}${comp("geral","Geral",txG,!ehF)}</div></section>
      <section class="dvb dvdest"><header><h3>Para onde foram</h3><p><b>${dvNum("ped",todos.length)}</b> pedido${todos.length===1?"":"s"} devolvido${todos.length===1?"":"s"}, ${dvNum("un",unDev)} un</p></header>
        <div class="dvfaixa" aria-hidden="true">${dest.filter(x=>x.n).map(x=>`<i class="${DV_CAT[x.k][1]}" data-w="d-${x.k}" style="width:${(x.n/todos.length*100).toFixed(2)}%"></i>`).join("")}</div>
        <ul>${dest.map(x=>`<li class="${DV_CAT[x.k][1]} ${x.n?"":"zero"}"><b>${dvNum("d-"+x.k,x.n)}</b><span>${DN[x.k]}</span><small class="num">${n0(x.u)} un</small></li>`).join("")}</ul></section>
      <section class="dvb"><h3>Valores</h3><dl>
        ${lin("Reembolsado ao comprador","",dvNum("reemb",reemb,"brl"))}
        ${lin("Tarifas da venda não estornadas","",dvNum("naoest",naoEst,"brl"))}
        ${lin("Tarifa de devolução cobrada",`${n0(tarL.length)} pedido${tarL.length===1?"":"s"}`,dvNum("tar",tarTot,"brl"),tarTot>0?"alerta":"")}</dl></section>
      <section class="dvb"><h3>Reclamações</h3><dl>
        ${lin("Favorecido","comprador × loja",`${dvNum("favc",favC)} <i class="dvx">×</i> ${dvNum("favl",favL)}`)}
        ${lin("Sem favorecido definido","",dvNum("favn",todos.length-favC-favL))}
        ${lin("Afetaram a reputação",repL.length?(repA?`${n0(repA)} ainda em aberto`:"todas encerradas"):"nenhuma no período",dvNum("rep",repL.length),repL.length?"alerta":"")}</dl></section>
    </div>
    ${semFat?`<div class="lmsg">Consultando o faturamento do Mercado Livre de ${n0(semFat)} pedido${semFat>1?"s":""} (tarifa de devolução e estornos). Os valores aparecem conforme a sincronização avança.</div>`:""}
    ${semClass?`<div class="lmsg">Identificando a origem de ${n0(semClass)} devolução${semClass>1?"ões":""} (Full ou estoque próprio). ${orig==="full"?"Elas aparecem neste filtro assim que forem identificadas.":""}</div>`:""}
    <div class="panel dvb">
      ${todos.length?dvGrafico(todos,dias):`<p class="muted">Nenhuma devolução nos últimos ${dias} dias.${c.dev_sync?"":" Clique em “Sincronizar devoluções” para buscar no Mercado Livre."}</p>`}</div>
    <div class="panel dvb"><div class="phd"><h3>Vendas devolvidas</h3></div>
      <div class="fbar"><div class="busca2"><span aria-hidden="true">${LUPA}</span><input class="inp" id="dvQ" placeholder="Buscar pedido, produto ou SKU" value="${esc(DB.dvQ||"")}" autocomplete="off"></div>
        <div class="seg" role="group" aria-label="Filtrar devoluções">${[["todas","Todas",todos.length],["full","Voltou ao Full",cnt("full").length],["loja","Nosso estoque",cnt("loja").length],["nao","Não entregues",cnt("nao").length],["and","Em andamento",cnt("and").length],["sem","Sem retorno",cnt("sem").length],["rep","Afetam reputação",repL.length]].filter(([k,,n])=>k==="todas"||n).map(([k,t,n])=>`<button aria-pressed="${filtro===k}" data-act="dv-f" data-f="${k}">${t} <small>${n}</small></button>`).join("")}</div></div>
      <div class="tbox"><table class="t dvt" data-lista><thead><tr><th>Pedido</th><th>Produto</th><th>Venda</th><th>Devolução</th><th>Destino</th><th>Situação</th><th>Favorecido</th><th class="r">Qtd</th><th class="r">Valor</th><th class="r" title="Tarifa de devolução + tarifas da venda não estornadas">Custo ML</th><th></th></tr></thead>
      <tbody>${linhas||`<tr><td colspan="11" class="muted">Nenhuma devolução encontrada.</td></tr>`}</tbody></table></div>${P.html}
</div>
    <div class="panel dvb"><div class="phd"><h3>Disponível para retirada no Full</h3><span class="muted">${n0(ret.reduce((t,x)=>t+x.q,0))} peças</span></div>
      <p class="hint">Peças que estão no Full mas não podem ser vendidas. As marcadas como “retirar” vocês podem solicitar a retirada no Mercado Livre; as demais são informativas.</p>
      ${ind.length?`<div class="tbox"><table class="t"><thead><tr><th>Anúncio</th><th>Produto</th><th>Motivo</th><th class="r">Qtd</th><th></th></tr></thead><tbody>
      ${ind.sort((a,b)=>((DV_IND[b.st]||[0,1])[1]-(DV_IND[a.st]||[0,1])[1])||b.q-a.q).map(x=>{ const m=DV_IND[x.st]||[x.st,true]; const v=V(x.inv);
        return `<tr><td class="mono">${esc(x.inv)}</td><td>${v.cod?`${esc(v.cod)} · ${esc(nomeCod(v.cod))}`:esc(x.titulo||"")}</td><td>${esc(m[0])}</td><td class="r num">${n0(x.q)}</td><td>${m[1]?`<span class="tag dv-loja">retirar</span>`:""}</td></tr>`; }).join("")}
      </tbody></table></div>`:`<p class="muted">Nenhuma peça indisponível no Full.</p>`}</div>`,busy?"busy":"",busy?'aria-busy="true"':"");
}
function dvCard(r){
  const ev=dvEventos(r);
  const info=[["Pedido",r.order_id],["Reclamação",r.claim_id||"—"],["Destino",r.destino==="warehouse"?"Full":r.destino==="seller_address"?"Nosso estoque":"—"],
    ["Devolução",r.ret_status?(DV_RET[r.ret_status]||r.ret_status):"—"],["Resolução",r.resolucao?(DV_RES[r.resolucao]||r.resolucao):r.claim_status==="opened"?"Em andamento":"—"],
    ["Dinheiro",r.status_money?(DV_MONEY[r.status_money]||r.status_money):"—"],["Favorecido",dvFav(r)[0]],["Revisão do Full",r.condicao?(DV_COND[r.condicao]||r.condicao):"—"],
    ["Mediação",r.mediacao_id||"—"],["Reputação",r.reputacao==="affected"?"Afeta a reputação":r.reputacao==="not_affected"?"Não afeta":r.claim_id?"Consultando…":"—"],
    ["Tarifa de devolução",r.fat_em?BRL(+r.tarifa_dev||0):"Consultando…"],["Tarifas da venda",r.fat_em?`${BRL(+r.tarifas_cobr||0)} cobradas · ${BRL(+r.tarifas_est||0)} estornadas`:"Consultando…"],
    ["Custo ML líquido",(v=>v==null?"Consultando…":BRL(v))(dvCusto(r))]];
  return `<div class="dvcard"><dl class="dvinfo">${info.map(([a,b])=>`<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>
    <h4>Histórico do pedido</h4>
    ${ev.length?`<ol class="dvtl">${ev.map(e=>`<li class="${e.src}"><time>${dvHora(e.d)}</time><span>${esc(e.t)}</span></li>`).join("")}</ol>`:`<p class="muted">Sem eventos registrados para este pedido.</p>`}</div>`; }
