// Envio Full Serena — Faturamento Full (financeiro e gestor; mesmo login usuário+PIN do full-api)
// A lista de pré-vendas Conferido + "E-commerce - FULL" vem do programa Monitor AdSomos (RPC full_fat_receber)
// ou da extensão do Chrome do financeiro, que lê a AdSomos logada.
// Para cada pré-venda: Pedido WEB → Magazord (código do pedido no ML + chave da NF) → Mercado Livre (status da venda e
// do envio; se a Magazord não tiver a nota, a nota emitida pelo ML). Tabela full_fat.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-full-token, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
class Erro extends Error { constructor(m: string, public s = 400) { super(m); } }
const must = (c: unknown, m: string, s = 403) => { if (!c) throw new Erro(m, s); };
const q = async <T>(p: PromiseLike<{ data: T; error: { message: string } | null }>) => { const { data, error } = await p; if (error) throw new Erro(error.message, 500); return data; };
const espera = (ms: number) => new Promise((z) => setTimeout(z, ms));
const FAT_DIAS = 30; // faturados ficam visíveis por 30 dias

async function quem(req: Request) {
  const t = req.headers.get("x-full-token"); if (!t) return null;
  const s: any = await q(db.from("full_sessions").select("login,expira").eq("token", t).maybeSingle());
  if (!s || new Date(s.expira) < new Date()) return null;
  const u: any = await q(db.from("full_users").select("login,nome,role,ativo").eq("login", s.login).maybeSingle());
  return u && u.ativo ? { login: u.login as string, nome: u.nome as string, role: u.role as string } : null;
}

// ===== Magazord (credenciais do Picking, tabela app_secrets) =====
async function segredo(n: string) { const r: any = await q(db.from("app_secrets").select("value").eq("name", n).maybeSingle()); return r?.value as string | undefined; }
let MZ: { url: string; auth: string } | null = null;
async function mzGet(path: string) {
  if (!MZ) {
    const [u, t, s] = await Promise.all([segredo("magazord_url"), segredo("magazord_token"), segredo("magazord_senha")]);
    must(u && t && s, "Integração Magazord não configurada no Picking.", 500);
    let base = String(u).trim().replace(/\/+$/, ""); if (!/^https?:\/\//i.test(base)) base = "https://" + base; base = base.replace(/\/api(\/.*)?$/i, "");
    MZ = { url: base, auth: "Basic " + btoa(`${t}:${s}`) };
  }
  const r = await fetch(MZ.url + "/api" + path, { headers: { Authorization: MZ.auth, Accept: "application/json" } });
  return { status: r.status, body: await r.json().catch(() => null) as any };
}

// ===== Mercado Livre (mesma conexão do Envio Full, tabela full_ml_auth) =====
const ML = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") || "770978757588091";
async function mlAuth() { return await q(db.from("full_ml_auth").select("access_token,refresh_token,expira,user_id").eq("id", 1).maybeSingle()) as any; }
// o refresh_token do ML só vale uma vez: só grava se ninguém renovou no meio do caminho
async function mlToken() {
  const a = await mlAuth();
  if (!a || (!a.refresh_token && !a.access_token)) throw new Error("Mercado Livre não conectado.");
  if (a.access_token && new Date(a.expira).getTime() > Date.now() + 600000) return a;
  if (!a.refresh_token) throw new Error("Conexão com o Mercado Livre expirada.");
  const sec = Deno.env.get("ML_CLIENT_SECRET"); if (!sec) throw new Error("Falta a ML_CLIENT_SECRET.");
  const r = await fetch(`${ML}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: sec, refresh_token: a.refresh_token }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    await espera(1500); const b = await mlAuth();
    if (b?.access_token && b.access_token !== a.access_token && new Date(b.expira).getTime() > Date.now() + 60000) return b;
    if (a.access_token && new Date(a.expira).getTime() > Date.now() + 30000) return a;
    throw new Error(`Mercado Livre recusou a renovação do token: ${j.message || j.error || r.status}`);
  }
  const n = { access_token: j.access_token, refresh_token: j.refresh_token || a.refresh_token, expira: new Date(Date.now() + (j.expires_in || 21600) * 1000).toISOString(), msg: null, updated_at: new Date().toISOString() };
  await db.from("full_ml_auth").update(n).eq("id", 1).eq("refresh_token", a.refresh_token);
  return { ...a, ...n };
}
async function mlGet(a: any, path: string) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch(ML + path, { headers: { authorization: `Bearer ${a.access_token}`, accept: "application/json" } });
    if (r.status === 429 || r.status >= 500) { await espera(1000 * 2 ** t); continue; }
    const txt = (await r.text()).replace(/"id"\s*:\s*(\d{16,})/g, '"id":"$1"');
    let j: any = null; try { j = JSON.parse(txt); } catch { /* vazio */ }
    return r.ok ? j : null;
  }
  return null;
}

// chave de NF-e: 44 dígitos, modelo 55 nas posições 21-22; série = 23-25; número = 26-34
const ehChave = (x: string) => /^\d{44}$/.test(x) && x.slice(20, 22) === "55";
function achaChave(o: unknown, d = 0): string | null {
  if (o == null || d > 8) return null;
  if (typeof o === "string" || typeof o === "number") { const t = String(o).replace(/\D/g, ""); return ehChave(t) ? t : null; }
  if (Array.isArray(o)) { for (const x of o) { const c = achaChave(x, d + 1); if (c) return c; } return null; }
  if (typeof o === "object") { for (const v of Object.values(o as Record<string, unknown>)) { const c = achaChave(v, d + 1); if (c) return c; } }
  return null;
}
const daChave = (ch: string, fonte: string) => ({ chave: ch, serie: +ch.slice(22, 25), nf: +ch.slice(25, 34), fonte });
const ML_ST: Record<string, string> = { pending: "Em preparação", handling: "Em preparação", ready_to_ship: "Pronta para envio", shipped: "A caminho", delivered: "Entregue", not_delivered: "Não entregue", cancelled: "Cancelada" };

async function enriquecer(r: any, ml: any) {
  const p: Record<string, unknown> = { checado_em: new Date().toISOString(), erro: null };
  const erros: string[] = [];
  // 1) Magazord: código do pedido no ML, situação e chave da NF
  if (r.pedido_web && (!r.chave || !r.ml_order)) {
    try {
      // a AdSomos guarda o Pedido WEB como número (sem os zeros); na Magazord o código tem 13 dígitos (0012611943567)
      const pw = String(r.pedido_web);
      let d = await mzGet(`/v2/site/pedido/${encodeURIComponent(pw.padStart(13, "0"))}`);
      if (d.status === 404 && pw.length !== 13) d = await mzGet(`/v2/site/pedido/${encodeURIComponent(pw)}`);
      const det = d.body?.data ?? d.body;
      if (d.status >= 400 || !det || typeof det !== "object") erros.push(`Magazord respondeu ${d.status}`);
      else {
        if (det.codigoMarketplace && !r.ml_order) { const c = String(det.codigoMarketplace).replace(/\D/g, ""); if (c) p.ml_order = r.ml_order = c; }
        if (Number(det.pedidoSituacao) === 2) { p.cancelado = true; p.ml_status = "Cancelada na Magazord"; }
        const ch = !r.chave && achaChave(det);
        if (ch) { Object.assign(p, daChave(ch, "Magazord")); r.chave = ch; }
      }
    } catch (e) { erros.push("Magazord: " + (e as Error).message); }
  }
  // 2) Mercado Livre: status da venda e do envio (a cada 30 min) e a nota emitida pelo ML se a Magazord não tiver
  if (ml && r.ml_order) {
    const velho = !r.ml_checado_em || Date.now() - new Date(r.ml_checado_em).getTime() > 30 * 60000;
    if (velho || !r.chave) {
      try {
        let ord: any = await mlGet(ml, `/orders/${r.ml_order}`);
        if (!ord?.id) { // o código pode ser de um carrinho (pack)
          const pk = await mlGet(ml, `/packs/${r.ml_order}`);
          const oid = pk?.orders?.[0]?.id; if (oid) { p.ml_pack = String(r.ml_order); ord = await mlGet(ml, `/orders/${oid}`); }
        }
        if (ord?.id) {
          const sid = ord.shipping?.id; const sh = sid ? await mlGet(ml, `/shipments/${sid}`) : null;
          const cancel = ord.status === "cancelled" || ord.status === "invalid" || sh?.status === "cancelled";
          p.ml_envio = sh?.status || null;
          p.ml_status = cancel ? "Cancelada" : (sh?.status && ML_ST[sh.status]) || (ord.status === "paid" ? "Aprovada" : String(ord.status || ""));
          p.cancelado = cancel || p.cancelado === true;
          p.ml_checado_em = new Date().toISOString();
          if (!r.chave) {
            const inv = await mlGet(ml, `/users/${ml.user_id}/invoices/orders/${ord.id}`);
            const ch = achaChave(inv); if (ch) Object.assign(p, daChave(ch, "Mercado Livre"));
          }
        } else erros.push("pedido não encontrado no Mercado Livre");
      } catch (e) { erros.push("Mercado Livre: " + (e as Error).message); }
    }
  } else if (!r.ml_order) erros.push("sem o código do Mercado Livre na Magazord");
  if (erros.length) p.erro = erros.join(" · ").slice(0, 300);
  await q(db.from("full_fat").update(p).eq("pv", r.pv));
}
async function lista() {
  const desde = new Date(Date.now() - FAT_DIAS * 864e5).toISOString();
  return await q(db.from("full_fat").select("pv,emissao,cliente,valor,pedido_web,ml_order,ml_status,cancelado,nf,serie,chave,fonte,ativo,checado_em,erro,faturado_em,faturado_por")
    .or(`and(ativo.eq.true,faturado_em.is.null),faturado_em.gte.${desde}`).order("pv"));
}
async function lote(pvs?: number[], forca = false) {
  const t0 = Date.now();
  let sel = db.from("full_fat").select("*").eq("ativo", true).is("faturado_em", null);
  if (pvs?.length) sel = sel.in("pv", pvs);
  const rows: any[] = await q(sel.order("checado_em", { ascending: true, nullsFirst: true }).limit(300)) as any[];
  const alvo = rows.filter((r) => forca || !r.checado_em || (!r.chave && Date.now() - new Date(r.checado_em).getTime() > 10 * 60000)
    || (!r.cancelado && Date.now() - new Date(r.ml_checado_em || 0).getTime() > 30 * 60000));
  let ml: any = null; try { ml = await mlToken(); } catch { /* segue só com a Magazord */ }
  let n = 0;
  for (let i = 0; i < alvo.length; i += 4) { // 4 por vez; para antes do limite de tempo da função
    if (Date.now() - t0 > 35000) break;
    await Promise.all(alvo.slice(i, i + 4).map((r) => enriquecer(r, ml).catch(() => {}))); n += Math.min(4, alvo.length - i);
  }
  return { checados: n, faltam: alvo.length - n };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({}));
    const op = String(b.op || "");
    const me = await quem(req);
    if (!me) throw new Erro("Sessão expirada. Entre de novo.", 401);
    must(me.role === "gestor" || me.role === "financeiro", "Só o financeiro e o gestor acessam o faturamento.");
    switch (op) {
      case "fat_lista": return out({ ok: true, itens: await lista() });
      // sem a extensão: a lista é a que o programa Monitor AdSomos entregou; aqui só busca as notas que faltam
      case "fat_monitor": {
        const e = await lote(), leitura = await q(db.rpc("full_fat_leitura"));
        return out({ ok: true, ...e, leitura, itens: await lista() });
      }
      case "fat_sync": {
        const its = Array.isArray(b.itens) ? b.itens : null; must(its, "Lista inválida.", 400);
        const agora = new Date().toISOString();
        const lin = its.map((x: any) => ({ pv: Math.trunc(+x.pv), emissao: /^\d{4}-\d{2}-\d{2}/.test(String(x.emissao || "")) ? String(x.emissao).slice(0, 10) : null,
          cliente: String(x.cliente || "").slice(0, 120), valor: +x.valor || 0, pedido_web: String(x.pw || "").replace(/\D/g, "") || null, ativo: true, visto_em: agora }))
          .filter((x: any) => x.pv > 0);
        for (let i = 0; i < lin.length; i += 500) await q(db.from("full_fat").upsert(lin.slice(i, i + 500), { onConflict: "pv" }));
        // pré-venda que deixou de estar Conferido na AdSomos sai da lista (a marcada como faturada fica no filtro Faturados)
        const ids = new Set(lin.map((x: any) => x.pv));
        const ativos = await q(db.from("full_fat").select("pv").eq("ativo", true)) as any[];
        const sair = ativos.map((x) => +x.pv).filter((pv) => !ids.has(pv));
        for (let i = 0; i < sair.length; i += 200) await q(db.from("full_fat").update({ ativo: false }).in("pv", sair.slice(i, i + 200)));
        const e = await lote();
        return out({ ok: true, ...e, saiu: sair.length, itens: await lista() });
      }
      case "fat_marcar": {
        const pv = Math.trunc(+b.pv); must(pv > 0, "Pré-venda inválida.", 400);
        await q(db.from("full_fat").update(b.faturado === false ? { faturado_em: null, faturado_por: null } : { faturado_em: new Date().toISOString(), faturado_por: me.nome }).eq("pv", pv));
        return out({ ok: true });
      }
      case "fat_buscar": {
        const pv = Math.trunc(+b.pv); must(pv > 0, "Pré-venda inválida.", 400);
        await lote([pv], true);
        return out({ ok: true, itens: await lista() });
      }
      default: throw new Erro("Operação desconhecida.", 400);
    }
  } catch (e) {
    const s = e instanceof Erro ? e.s : 500;
    return out({ erro: e instanceof Error ? e.message : String(e) }, s);
  }
});
