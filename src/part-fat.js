/* ===== FATURAMENTO FULL (financeiro + gestor) =====
   A lista de pré-vendas Conferido + "E-commerce - FULL" vem da AdSomos pela extensão do Chrome "Serena · Faturamento Full",
   se estiver neste computador, ou pelo programa Monitor AdSomos (computador dedicado, a cada 3 min). O servidor guarda, busca NF/chave na Magazord
   ou no Mercado Livre e o status da venda no ML (canceladas ficam fora da lista principal). */
const FAT_SERIE="54";
/* o programa lê a cada 3 min no expediente e a cada 30 min fora dele */
const fatMonLim=()=>{ const h=new Date().getHours(); return (h>=7&&h<20&&new Date().getDay()?12:45)*60000; };
let FAT_BUSY=false, FAT_T=0;
const API_FAT=API.replace(/full-api$/,"full-fat");
async function fatApi(op,body={}){
  let r; try{ r=await fetch(API_FAT,{method:"POST",headers:{"content-type":"application/json","x-full-token":PREF.token||""},body:JSON.stringify({op,...body})}); }catch(e){ throw new Error("Sem conexão com o servidor. Verifique a internet."); }
  const j=await r.json().catch(()=>({erro:"Resposta inválida do servidor."}));
  if(r.status===401){ PREF.token=null; DB.me=null; DB.meObj=null; save(); render(); throw new Error(j.erro||"Sessão expirada."); }
  if(j.erro) throw new Error(j.erro); return j; }
DB.fatF=DB.fatF||"todos"; DB.fatQ=DB.fatQ||""; DB.fatCp=DB.fatCp||{};
/* pede a lista à extensão (content script na página); null se a extensão não respondeu */
function fatExtensao(){ return new Promise(res=>{ const id=Math.random().toString(36).slice(2);
  const fim=v=>{ window.removeEventListener("message",on); clearTimeout(t); res(v); };
  const on=ev=>{ const d=ev.data; if(ev.source===window&&d&&d.tipo==="serena-fat-resp"&&d.id===id) fim(d); };
  window.addEventListener("message",on); const t=setTimeout(()=>fim(null),25000);
  window.postMessage({tipo:"serena-fat-pedir",id},location.origin);
  /* se a extensão nem está instalada, o content script não confirma em 2 s */
  setTimeout(()=>{ if(!document.documentElement.dataset.serenaFat) fim(null); },2000); }); }
async function fatCarregar(forca=false){
  if(FAT_BUSY) return; if(!forca&&DB.fat&&Date.now()-FAT_T<60000) return;
  FAT_BUSY=true; FAT_T=Date.now(); DB.fatLendo=true; if(DB.tab==="faturamento") render();
  try{
    const r=await fatExtensao();
    if(r&&r.ok&&Array.isArray(r.itens)){ const j=await fatApi("fat_sync",{itens:r.itens}); DB.fat=j.itens; DB.fatExt={ok:true,em:Date.now(),n:r.itens.length}; DB.fatErro=null;
      if(j.saiu) toast(`${j.saiu} pré-venda${j.saiu>1?"s":""} saiu da lista: já não está Conferido na AdSomos`); }
    else { const j=await fatApi("fat_monitor"), em=j.leitura?new Date(j.leitura.em).getTime():0; DB.fat=j.itens; DB.fatErro=null;
      DB.fatExt=em&&Date.now()-em<fatMonLim()?{ok:true,mon:true,em}:{ok:false,em,msg:em?"Monitor AdSomos sem leitura recente.":r?(r.erro||"A AdSomos não respondeu."):"Extensão do Chrome não encontrada neste computador."}; }
  }catch(x){ DB.fatErro=x.message; }
  FAT_BUSY=false; DB.fatLendo=false; if(DB.tab==="faturamento") render(); }
setInterval(()=>{ if(DB.tab==="faturamento"&&!document.hidden&&DB.me&&!DB.qr) fatCarregar(); },15000);

const fatGrupo=r=>r.cancelado?"can":r.faturado_em?"fat":r.chave?"ok":"wa";
const fatDia=d=>d?String(d).slice(0,10).split("-").reverse().slice(0,2).join("/"):"";
const fatBrl=v=>(+v||0).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
function fatChip(r,k,n,lab,val,cls=""){
  if(val==null||val==="") return `<button class="cp ${cls}" disabled><small><span class="n">${n}</span>${lab}</small><b>aguardando NF</b></button>`;
  const off=r.faturado_em||r.cancelado, on=DB.fatCp[r.pv+":"+k];
  return `<button class="cp ${cls} ${on?"ok":""}" ${off?`tabindex="-1" aria-disabled="true"`:`data-fcp="${k}" data-pv="${r.pv}"`} aria-label="Copiar ${lab} ${esc(val)}"><small><span class="n">${n}</span>${lab}</small><b>${esc(val)}</b></button>`; }
function gFat(){
  const busy=DB.fatLendo, X=DB.fatExt;
  const hdr=`<div class="hdr"><div><span class="eyebrow">AdSomos · Pré-vendas Conferido · E-commerce - FULL</span><h1>Faturamento Full</h1></div>
    <div class="acts"><button class="btn" data-act="fat-atu" ${busy?"disabled":""}>${busy?"Lendo a AdSomos…":"Atualizar da AdSomos"}</button></div></div>`;
  if(!DB.fat&&!DB.fatErro){ fatCarregar(true); return hdr+`<div class="panel"><p class="muted">Lendo as pré-vendas na AdSomos e buscando as notas…</p></div>`; }
  if(DB.fatErro&&!DB.fat) return hdr+`<div class="note warn"><span>${esc(DB.fatErro)}</span></div>`;
  const L=DB.fat||[], cnt={ok:0,wa:0,fat:0,can:0}; L.forEach(r=>cnt[fatGrupo(r)]++);
  const valOk=L.filter(r=>fatGrupo(r)==="ok").reduce((t,r)=>t+(+r.valor||0),0);
  const st=X?(X.ok?`<span class="ft-dot">${X.mon?"Monitor AdSomos conectado":"Extensão conectada · AdSomos logada"}</span><span>${X.mon?"AdSomos lida às":"Atualizado às"} ${new Date(X.em).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})}</span>`
      :`<span class="ft-dot off">${esc(X.msg)}</span><span>${X.em?`Mostrando a leitura de ${new Date(X.em).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}. Confira o computador do Monitor.`:"Mostrando a última leitura salva. Abra a AdSomos logada neste Chrome e toque em Atualizar."}</span>`):"";
  const F=DB.fatF, qn=norm(DB.fatQ);
  let l=L.filter(r=>{ const g=fatGrupo(r); return F==="todos"?g!=="can":F===g; });
  if(qn) l=l.filter(r=>norm([r.pv,r.pedido_web,r.nf||"",r.cliente,r.ml_order||""].join(" ")).includes(qn));
  const ord={ok:0,wa:1,fat:2,can:3}; l.sort((a,b)=>ord[fatGrupo(a)]-ord[fatGrupo(b)]||a.pv-b.pv);
  const P=pager("fat",l.length,40), pg=l.slice(P.ini,P.fim);
  const seg=[["todos","Todas"],["ok","Pronto pra faturar"],["wa","Aguardando NF"],["fat","Faturados"],["can","Canceladas no ML"]]
    .map(([k,t])=>`<button data-act="fat-f" data-f="${k}" aria-pressed="${F===k}">${t}${k!=="todos"&&cnt[k]?` · ${cnt[k]}`:""}</button>`).join("");
  const lado=r=>{ const g=fatGrupo(r);
    return g==="can"?`<span class="tag tag-err">Cancelada no ML</span>`
      :g==="fat"?`<span class="tag tag-off">Faturado</span><button class="lnk2" data-act="fat-desf" data-pv="${r.pv}">Desfazer</button>`
      :g==="ok"?`<span class="tag tag-ok">Pronto pra faturar</span><button class="btn btn-sm btn-dark" data-act="fat-ok" data-pv="${r.pv}">Faturado</button>`
      :`<span class="tag tag-warn">Aguardando NF</span><button class="btn btn-sm" data-act="fat-busca" data-pv="${r.pv}">Buscar NF de novo</button>`; };
  const meta=r=>{ const g=fatGrupo(r);
    return `Emitida ${fatDia(r.emissao)} · Pedido WEB <span class="mono">${esc(r.pedido_web||"—")}</span>`
      +(g==="can"?` · cancele a pré-venda na AdSomos`:g==="fat"?` · faturado por ${esc(r.faturado_por||"")} em ${dfmt(r.faturado_em)}`
        :r.chave?` · <span class="ft-src">NF via ${esc(r.fonte||"")}</span>`:r.erro?` · ${esc(r.erro)}`:r.checado_em?` · buscou na Magazord e no Mercado Livre, ainda sem nota`:` · buscando a nota…`)
      +(!r.ativo&&g==="fat"?` · saiu da AdSomos`:""); };
  const linhas=pg.map(r=>{ const g=fatGrupo(r);
    return `<article class="ft-row ${g==="fat"||g==="can"?"fat":""}">
    <div><div class="ft-top"><span class="ft-pv">PV ${r.pv}</span><span class="ft-cli">${esc(r.cliente)}</span><span class="ft-val">${fatBrl(r.valor)}</span>${r.ml_status?`<span class="ft-ml ${r.cancelado?"x":""}">ML: ${esc(r.ml_status)}</span>`:""}</div>
      <div class="ft-meta">${meta(r)}</div></div>
    <div class="ft-side">${lado(r)}</div>
    <div class="ft-steps">${fatChip(r,"pv",1,"Nº pré-venda",String(r.pv))}${fatChip(r,"se",2,"Série",FAT_SERIE)}${fatChip(r,"nf",3,"Nº da NF",r.nf==null?"":String(r.nf))}${fatChip(r,"ch",4,"Chave do XML",r.chave||"","chave")}</div>
  </article>`; }).join("");
  const vazio=F==="fat"?"Nenhuma pré-venda faturada nos últimos 30 dias.":F==="can"?"Nenhuma venda cancelada no Mercado Livre.":L.length?"Nenhuma pré-venda com esse filtro.":"Nenhuma pré-venda Conferido do Full na AdSomos.";
  return hdr+`<div class="ft-stat">${st}${cnt.can&&F!=="can"?`<button class="lnk2" data-act="fat-f" data-f="can">${cnt.can} fora da lista: venda cancelada no Mercado Livre</button>`:""}</div>
  ${DB.fatErro?`<div class="note warn"><span>${esc(DB.fatErro)}</span></div>`:""}
  <div class="ft-sums"><div class="sum k-ok"><b class="num">${cnt.ok}</b><span>Pronto pra faturar</span></div><div class="sum k-wa"><b class="num">${cnt.wa}</b><span>Aguardando NF</span></div>
    <div class="sum"><b class="num">${fatBrl(valOk)}</b><span>Valor pronto pra faturar</span></div><div class="sum"><b class="num">${cnt.fat}</b><span>Faturados (30 dias)</span></div></div>
  <div class="fbar" style="margin:0"><div class="busca2"><span><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M11 11l3.5 3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span><input class="inp" id="fatQ" value="${esc(DB.fatQ)}" placeholder="Buscar pré-venda, pedido, NF ou cliente" aria-label="Buscar"></div>
    <div class="ft-seg" role="group" aria-label="Filtro">${seg}</div></div>
  <div class="ft-list">${linhas||`<div class="ft-empty">${vazio}</div>`}</div>${P.html}
  <p class="hint">Ordem do faturamento no ERP: copie o Nº da pré-venda, a série 54, o Nº da NF emitida pelo Mercado Livre e a chave do XML. Cada campo copiado muda de cor. Ao tocar em Faturado a linha fica esmaecida e vai para o filtro Faturados. Pré-vendas que deixam de estar Conferido na AdSomos saem sozinhas, e vendas canceladas no Mercado Livre não entram na lista.</p>`;
}
async function fatCopiar(t){ try{ await navigator.clipboard.writeText(t); return true; }catch(e){ const a=document.createElement("textarea"); a.value=t; document.body.appendChild(a); a.select(); let ok=false; try{ ok=document.execCommand("copy"); }catch(_){} a.remove(); return ok; } }
document.addEventListener("click",async ev=>{
  const c=ev.target.closest("[data-fcp]"); if(!c) return;
  const r=(DB.fat||[]).find(x=>String(x.pv)===c.dataset.pv); if(!r) return; const k=c.dataset.fcp;
  const v={pv:String(r.pv),se:FAT_SERIE,nf:String(r.nf),ch:r.chave}[k];
  if(await fatCopiar(v)){ DB.fatCp[r.pv+":"+k]=1; c.classList.add("ok"); } else toast(`Não deu para copiar: ${v}`);
});
async function fatAcao(act,b){
  const pv=+b.dataset.pv;
  try{
    if(act==="fat-ok"||act==="fat-desf"){ const r=DB.fat.find(x=>x.pv===pv), fat=act==="fat-ok";
      if(r){ r.faturado_em=fat?new Date().toISOString():null; r.faturado_por=fat?(DB.meObj?.nome||""):null; render(); }
      await fatApi("fat_marcar",{pv,faturado:fat}); if(fat) toast(`PV ${pv} marcada como faturada`); }
    else if(act==="fat-busca"){ b.disabled=true; b.textContent="Buscando…"; const j=await fatApi("fat_buscar",{pv}); DB.fat=j.itens;
      const r=DB.fat.find(x=>x.pv===pv); toast(r?.chave?`PV ${pv}: NF ${r.nf} encontrada`:r?.cancelado?`PV ${pv}: venda cancelada no Mercado Livre`:`PV ${pv}: NF ainda não emitida`); render(); }
  }catch(x){ toast(x.message); FAT_T=0; fatCarregar(true); }
}
