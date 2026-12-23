// Envio Full Serena — Marketing do Mercado Livre: Precificação, Promoções e Histórico (só gestor; mesmo login do full-api)
// Guarda no banco os anúncios, vendas, visitas, Ads e convites de promoção (op "cron", a cada 5 min) e grava preço no ML.
// Toda gravação relê o anúncio antes, respeita a margem mínima ao baixar e fica registrada em full_pr_hist.
// Tabelas full_pr_*. Publicar com verify_jwt = false (autenticação própria: x-full-token ou x-full-int).
import { createClient } from "npm:@supabase/supabase-js@2";
import { relacionar } from "./casa.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, x-full-token, authorization, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
class Erro extends Error { constructor(m: string, public s = 400) { super(m); } }
const must = (c: unknown, m: string, s = 400) => { if (!c) throw new Erro(m, s); };
// deno-lint-ignore no-explicit-any
type Any = any;
const q = async (p: PromiseLike<{ data: Any; error: { message: string } | null }>): Promise<Any> => { const { data, error } = await p; if (error) throw new Erro(error.message, 500); return data; };
const espera = (ms: number) => new Promise((z) => setTimeout(z, ms));
const cent = (v: number) => Math.round(v * 100) / 100;
const agora = () => new Date().toISOString();
const antes = (ms: number) => new Date(Date.now() - ms).toISOString();
const H = 3600000;
const diaBR = (t: string | number) => new Date(new Date(t).getTime() - 3 * H).toISOString();

async function quem(req: Request) {
  const t = req.headers.get("x-full-token"); if (!t) return null;
  const s = await q(db.from("full_sessions").select("login,expira").eq("token", t).maybeSingle());
  if (!s || new Date(s.expira) < new Date()) return null;
  const u = await q(db.from("full_users").select("login,nome,role,ativo").eq("login", s.login).maybeSingle());
  return u && u.ativo ? { login: u.login as string, nome: u.nome as string, role: u.role as string } : null;
}
async function segredo(n: string) { const r = await q(db.from("app_secrets").select("value").eq("name", n).maybeSingle()); return r?.value as string | undefined; }
async function todas(f: (a: number, b: number) => PromiseLike<{ data: Any; error: { message: string } | null }>) { // o PostgREST entrega no máximo 1000 por vez
  const l: Any[] = []; for (let a = 0; ; a += 1000) { const r = await q(f(a, a + 999)); l.push(...r); if (r.length < 1000) return l; } }
async function emLotes<T>(l: T[], n: number, f: (x: T) => Promise<void>) { let k = 0; await Promise.all(Array.from({ length: Math.min(n, l.length) }, async () => { while (k < l.length) await f(l[k++]); })); }
async function grava(tab: string, l: Any[], conflito: string) { for (let k = 0; k < l.length; k += 500) await q(db.from(tab).upsert(l.slice(k, k + 500), { onConflict: conflito })); }

// ===== Mercado Livre (mesma conexão do Envio Full; o refresh_token só vale uma vez) =====
const ML = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") || "770978757588091";
async function mlAuth() { return await q(db.from("full_ml_auth").select("access_token,refresh_token,expira,user_id").eq("id", 1).maybeSingle()); }
async function mlToken() {
  const a = await mlAuth();
  must(a && (a.refresh_token || a.access_token), "Mercado Livre não conectado.");
  if (a.access_token && new Date(a.expira).getTime() > Date.now() + 600000) return a;
  must(a.refresh_token, "Conexão com o Mercado Livre expirada. Conecte de novo no Estoque Full.");
  const sec = Deno.env.get("ML_CLIENT_SECRET"); must(sec, "Falta a ML_CLIENT_SECRET.", 500);
  const r = await fetch(`${ML}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ grant_type: "refresh_token", client_id: ML_ID, client_secret: sec!, refresh_token: a.refresh_token }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    await espera(1500); const b = await mlAuth();
    if (b?.access_token && b.access_token !== a.access_token && new Date(b.expira).getTime() > Date.now() + 60000) return b;
    if (a.access_token && new Date(a.expira).getTime() > Date.now() + 30000) return a;
    throw new Erro(`Mercado Livre recusou a renovação do token: ${j.message || j.error || r.status}`);
  }
  const n = { access_token: j.access_token, refresh_token: j.refresh_token || a.refresh_token, expira: new Date(Date.now() + (j.expires_in || 21600) * 1000).toISOString(), msg: null, updated_at: agora() };
  await db.from("full_ml_auth").update(n).eq("id", 1).eq("refresh_token", a.refresh_token);
  return { ...a, ...n };
}
let NC = 0; const CHEIO = () => NC > 420; // consultas da rodada: rodadas curtas, para caber no limite de processamento da função
let LIM = false; // passou do limite de consultas do ML: para as tarefas longas desta rodada
async function mlGet(a: Any, path: string, h: Record<string, string> = {}, tent = 3) {
  for (let t = 0; t < tent; t++) {
    NC++; const r = await fetch(ML + path, { headers: { authorization: `Bearer ${a.access_token}`, accept: "application/json", ...h } });
    if (r.status === 429 || r.status >= 500) { await r.body?.cancel(); if (r.status === 429 && t === tent - 1) LIM = true; await espera(900 * 2 ** t); continue; }
    const j = await r.json().catch(() => null); return r.ok ? j : null;
  }
  return null;
}
async function mlEnvia(a: Any, metodo: string, path: string, b?: unknown) {
  const r = await fetch(ML + path, { method: metodo, headers: { authorization: `Bearer ${a.access_token}`, accept: "application/json", "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) });
  const j = await r.json().catch(() => null);
  if (!r.ok) { const c = (j?.cause || []).map((x: Any) => x?.message || x?.error_message).filter(Boolean).join("; "); throw new Erro(`Mercado Livre: ${c || j?.message || j?.error || r.status}`); }
  return j;
}

// ===== Margem (mesma conta da tela) =====
const PB = [0, 19, 49, 79, 100, 120, 150, 200], WB = [300, 500, 1000, 1500, 2000, 3000, 4000, 7000, 8000];
const FR = [[5.65, 6.85, 8.15, 12.95, 14.95, 16.95, 19.05, 21.65], [5.95, 6.95, 8.25, 13.85, 16.15, 18.15, 20.45, 23.25], [6.05, 7.15, 8.45, 14.45, 16.85, 19.05, 21.35, 24.45], [6.15, 7.35, 8.65, 14.75, 17.15, 19.45, 21.75, 25.45], [6.25, 7.45, 8.75, 15.05, 17.65, 19.85, 22.25, 25.55], [6.35, 8.65, 9.15, 16.45, 19.15, 21.65, 24.35, 27.05], [6.45, 8.75, 9.75, 17.85, 20.75, 23.35, 26.35, 29.25], [6.75, 9.05, 10.45, 27.55, 31.65, 36.75, 40.85, 45.25], [6.85, 9.25, 10.55, 29.45, 34.35, 39.25, 44.15, 49.35]];
const faixa = (p: number) => PB.reduce((j, b, k) => p >= b ? k : j, 0);
function frete(w: number | null, p: number): number | null { if (w == null) return null; const k = WB.findIndex((x) => w <= x); return k < 0 ? null : cent(Math.min(FR[k][faixa(p)], p / 2)); }
const TX: Any = { 0: [.115, .105, .115], 1: [.165, .135, .165] };
const taxa = (tx: Any, x: Any, p: number) => (tx?.[x.cat]?.[x.pr ? 1 : 0] || TX[x.pr ? 1 : 0])[p < 150 ? 0 : p < 700 ? 1 : 2];
function margem(tx: Any, im: number, x: Any, custo: number, p: number, ml = 0) { const f = frete(x.w, p); if (f == null) return null; return cent(p + ml - custo * x.m - cent(p * taxa(tx, x, p)) - f - cent(p * im)) / p; }

function kit(t: string) { const m = /^\s*(?:kit\s*(?:com\s*)?)?(\d{1,2})\s*(?:x|peças|pecas|pçs|un)/i.exec(t) || /^\s*kit\s*(?:com\s*)?(\d{1,2})(?!\d)/i.exec(t); return m ? Math.max(1, +m[1]) : 1; }
function marca(t: string, b?: string | null) { const x = `${t} ${b || ""}`.toLowerCase();
  for (const [k, n] of [["ital", "Italyline"], ["zen", "Zen Design"], ["jador", "Jador"], ["toralba", "Torralba"], ["torralba", "Torralba"]]) if (x.includes(k)) return n;
  return /\bil ?\d{3}/.test(x) ? "Italyline" : b && !/definid|gen[eé]ric|serena/i.test(b) ? b : "Outras"; }
const atr = (j: Any, id: string) => (j.attributes || []).find((x: Any) => x.id === id)?.value_name || null;

function linhaItem(j: Any) {
  const sku = String(atr(j, "SELLER_SKU") || j.seller_custom_field || "").trim() || null, a = /^(\d+)(?:-(\d+))?/.exec(sku || ""), fl = j.shipping?.logistic_type === "fulfillment";
  const upk = +(atr(j, "UNITS_PER_PACK") || 0) || null, t = kit(j.title), s = a?.[2] ? Math.max(1, +a[2]) : 1;
  const r: Any = { i: j.id, t: j.title, b: marca(j.title, atr(j, "BRAND")), cat: j.category_id, pr: j.listing_type_id === "gold_pro", st: j.status, lg: j.shipping?.logistic_type || null, fl, inv: j.inventory_id || null,
    sku, gtin: atr(j, "GTIN"), upk, p: j.price, po: j.original_price ?? null, d: j.available_quantity ?? 0, at_item: agora() };
  // peças do kit: título; depois o final do SKU (-005); na dúvida, a maior quantidade entre SKU e ficha (não infla a margem)
  r.m = t > 1 ? t : Math.max(s, upk || 1); r.cod = a ? a[1] : null;
  return r;
}
const ATR = "id,title,price,original_price,status,listing_type_id,category_id,available_quantity,seller_custom_field,attributes,shipping,inventory_id";

// ===== Sincronização =====
async function sVendas(a: Any, e: Any, fim: number) {
  const guarda = async (rs: Any[]) => {
    const l: Any[] = [], sids = new Map<string, number | null>();
    for (const o of rs) for (const it of o.order_items || []) {
      const ref = (o.payments || []).reduce((s: number, p: Any) => s + (+p.transaction_amount_refunded || 0), 0), q0 = +it.quantity || 0, u = +it.unit_price || 0;
      const qt = o.status === "cancelled" || o.status === "invalid" ? 0 : o.status === "partially_refunded" && ref && u ? Math.max(0, q0 - Math.round(ref / u)) : q0, sid = o.shipping?.id ? String(o.shipping.id) : null;
      l.push({ o: String(o.id), i: it.item.id, g: (o.tags || []).includes("splitted_order") ? `S${o.buyer?.id || ""}-${String(o.date_created).slice(0, 16)}` : String(o.pack_id || o.id), sid, dt: o.date_created, t: it.item.title, q: qt, q0, u, fee: +it.sale_fee || 0, st: o.status, fl: !!it.stock && it.stock.store_id == null && !!it.stock.node_id, atualizado: agora() });
      if (sid && qt) sids.set(sid, null);
    }
    if (!l.length) return;
    const os = [...new Set(l.map((x) => x.o))], ja = new Map<string, Any>();
    for (let k = 0; k < os.length; k += 200) for (const x of await q(db.from("full_pr_venda").select("o,f").in("o", os.slice(k, k + 200)))) ja.set(x.o, x.f);
    const falta = [...sids.keys()].filter((s) => !l.some((x) => x.sid === s && ja.get(x.o) != null));
    await emLotes(falta, 8, async (s) => { const c = await mlGet(a, `/shipments/${s}/costs`); const v = c?.senders?.[0]?.cost; if (v != null) sids.set(s, +v); });
    for (const x of l) x.f = ja.get(x.o) ?? (x.sid ? sids.get(x.sid) ?? null : 0);
    await grava("full_pr_venda", l, "o,i");
    const its = [...new Set(l.map((x) => x.i))]; await q(db.from("full_pr_item").upsert(its.map((i) => ({ i })), { onConflict: "i", ignoreDuplicates: true }));
  };
  // carga inicial, um dia por vez, desde 01/11/2026
  if (!e.bf_ok) {
    let d = e.bf || "2026-11-01"; const hoje = diaBR(Date.now()).slice(0, 10); if (!e.vendas_ate) e.vendas_ate = agora();
    while (d <= hoje && Date.now() < fim && !CHEIO()) {
      const n = new Date(Date.parse(d + "T12:00:00Z") + 24 * H).toISOString().slice(0, 10);
      for (let off = 0; ; off += 50) { const j = await mlGet(a, `/orders/search?seller=${a.user_id}&order.date_created.from=${d}T00:00:00.000-03:00&order.date_created.to=${n}T00:00:00.000-03:00&sort=date_asc&limit=50&offset=${off}`); if (!j) return; await guarda(j.results || []); if ((j.results || []).length < 50) break; }
      d = n; e.bf = d;
    }
    if (d > hoje) e.bf_ok = true;
    return;
  }
  const ini = agora(), de = new Date(Date.parse(e.vendas_ate) - 10 * 60000).getTime();
  for (let off = 0; off < 2000; off += 50) { const j = await mlGet(a, `/orders/search?seller=${a.user_id}&order.date_last_updated.from=${diaBR(de).slice(0, 23)}-03:00&sort=date_asc&limit=50&offset=${off}`); if (!j) return; await guarda(j.results || []); if ((j.results || []).length < 50) break; }
  e.vendas_ate = ini;
  // frete que o ML ainda não tinha informado
  const sem = await q(db.from("full_pr_venda").select("o,i,sid").is("f", null).gt("q", 0).not("sid", "is", null).order("dt", { ascending: false }).limit(40));
  await emLotes(sem, 6, async (x: Any) => { const c = await mlGet(a, `/shipments/${x.sid}/costs`); const v = c?.senders?.[0]?.cost; if (v != null) await q(db.from("full_pr_venda").update({ f: +v }).eq("sid", x.sid)); });
}
async function sLista(a: Any, e: Any) {
  const ids = new Set<string>(); let total = 0;
  for (const lg of ["fulfillment", "xd_drop_off", "cross_docking", "drop_off", "self_service"]) for (const ord of ["start_time_asc", "start_time_desc"]) for (let off = 0; off < 1000; off += 100) {
    const j = await mlGet(a, `/users/${a.user_id}/items/search?status=active&logistic_type=${lg}&limit=100&orders=${ord}&offset=${off}`); if (!j) return;
    if (ord === "start_time_asc" && !off) total += j.paging?.total || 0;
    (j.results || []).forEach((i: string) => ids.add(i)); if ((j.results || []).length < 100 || off + 100 >= (j.paging?.total || 0)) break;
  }
  if (ids.size < total * .9) return; // lista incompleta: tenta na próxima
  const l = [...ids]; for (let k = 0; k < l.length; k += 500) await q(db.from("full_pr_item").upsert(l.slice(k, k + 500).map((i) => ({ i })), { onConflict: "i", ignoreDuplicates: true }));
  // estava ativo e saiu da lista: relê para saber se pausou ou encerrou
  const at = await todas((x, y) => db.from("full_pr_item").select("i").eq("st", "active").order("i").range(x, y)), sai = at.map((x: Any) => x.i).filter((i: string) => !ids.has(i));
  for (let k = 0; k < sai.length; k += 200) await q(db.from("full_pr_item").update({ at_item: null }).in("i", sai.slice(k, k + 200)));
  e.lista = agora(); e.ativos = ids.size;
}
async function sItens(a: Any, e: Any, fim: number) {
  if (Date.now() < fim && !LIM) {
    const l = await q(db.from("full_pr_item").select("i").or(`at_item.is.null,and(at_item.lt.${antes(2 * H)},st.eq.active),at_item.lt.${antes(24 * H)}`).order("at_item", { ascending: true, nullsFirst: true }).limit(150));
    if (!l.length) return;
    const r: Any[] = []; await emLotes(l, 8, async (x: Any) => { const j = await mlGet(a, `/items/${x.i}?attributes=${ATR}`); if (j?.id) r.push(linhaItem(j)); else r.push({ i: x.i, at_item: agora() }); });
    // código e peças: no Full valem os Vínculos; sem SKU, o código de barras (full_pr_liga). Não apaga o que já está ligado
    const bom = r.filter((x) => x.t), sem = (x: Any, ...k: string[]) => Object.fromEntries(Object.entries(x).filter(([n]) => !k.includes(n)));
    await grava("full_pr_item", bom.filter((x) => !x.fl && x.cod), "i"); await grava("full_pr_item", bom.filter((x) => !x.fl && !x.cod).map((x) => sem(x, "cod")), "i"); await grava("full_pr_item", bom.filter((x) => x.fl).map((x) => sem(x, "cod", "m")), "i");
    const ruim = r.filter((x) => !x.t).map((x) => x.i); if (ruim.length) await q(db.from("full_pr_item").update({ at_item: agora() }).in("i", ruim));
    await q(db.rpc("full_pr_liga")); e.itens = agora();
  }
}
async function sPeso(a: Any, fim: number) {
  if (Date.now() < fim && !LIM) {
    const l = await q(db.from("full_pr_item").select("i,p").not("p", "is", null).or(`at_peso.is.null,at_peso.lt.${antes(7 * 24 * H)}`).order("at_peso", { ascending: true, nullsFirst: true }).limit(150));
    if (!l.length) return;
    await emLotes(l, 8, async (x: Any) => { const j = await mlGet(a, `/users/${a.user_id}/shipping_options/free?item_id=${x.i}&verbose=true`), c = j?.coverage?.all_country; if (LIM) return;
      const w = c?.billable_weight ?? null, f = frete(w, +x.p); await q(db.from("full_pr_item").update({ w, fr_ok: w != null && f != null && Math.abs(f - +c.list_cost) < .02, at_peso: agora() }).eq("i", x.i)); });
  }
}
async function sVisitas(a: Any, e: Any) {
  const l = await q(db.from("full_pr_item").select("i").not("p", "is", null).or(`at_vis.is.null,at_vis.lt.${antes(22 * H)}`).order("at_vis", { ascending: true, nullsFirst: true }).limit(130));
  const de = diaBR(Date.now() - 29 * 24 * H).slice(0, 10);
  await emLotes(l, 4, async (x: Any) => { if (LIM) return; const j = await mlGet(a, `/items/${x.i}/visits/time_window?last=30&unit=day`, {}, 1); if (!j) return;
    await q(db.from("full_pr_item").update({ vi: (j.results || []).reduce((s: number, r: Any) => s + (String(r.date).slice(0, 10) >= de ? +r.total || 0 : 0), 0), at_vis: agora() }).eq("i", x.i)); });
  if (l.length) e.visitas = agora();
}
async function sAds(a: Any, e: Any) {
  const adv = (await mlGet(a, `/advertising/advertisers?product_id=PADS`, { "api-version": "1" }))?.advertisers?.[0]; if (!adv) return;
  const de = diaBR(Date.now() - 29 * 24 * H).slice(0, 10), ate = diaBR(Date.now()).slice(0, 10), m = new Map<string, Any>();
  for (let off = 0; off < 6000; off += 100) {
    const j = await mlGet(a, `/advertising/${adv.site_id || "MLB"}/advertisers/${adv.advertiser_id}/product_ads/ads/search?limit=100&offset=${off}&date_from=${de}&date_to=${ate}&metrics=clicks,prints,cost,total_amount,units_quantity&sort_by=cost&sort_order=desc`, { "api-version": "2" });
    if (!j) return; for (const x of j.results || []) { const k = m.get(x.item_id) || { im: 0, cl: 0, in: 0, re: 0, at: 0 }, y = x.metrics || {}; k.im += +y.prints || 0; k.cl += +y.clicks || 0; k.in = cent(k.in + (+y.cost || 0)); k.re = cent(k.re + (+y.total_amount || 0)); if (x.status === "active") k.at = 1; m.set(x.item_id, k); }
    if ((j.results || []).length < 100) break;
  }
  const ids = new Set((await todas((x, y) => db.from("full_pr_item").select("i").order("i").range(x, y))).map((x: Any) => x.i));
  await grava("full_pr_item", [...m].filter(([i]) => ids.has(i)).map(([i, ad]) => ({ i, ad })), "i"); e.ads = agora();
}
function linhaPromo(p: Any) {
  const ty = p.type, r: Any = { k: p.id || ty, ty, o: p.original_price, st: p.status, rf: p.ref_id || null };
  if (["SMART", "SMART_LIGHTNING", "UNHEALTHY_STOCK"].includes(ty)) { r.p = p.price || cent(p.original_price * (1 - (p.seller_percentage || 0) / 100)); r.mp = p.meli_percentage || 0; if (p.flex_max_price) Object.assign(r, { lo: p.flex_min_price, hi: p.flex_max_price, r: p.ratio_meli, mx: p.suggestion_meli_amount }); }
  else Object.assign(r, { p: p.status === "started" ? p.price : p.suggested_discounted_price, lo: p.min_discounted_price, hi: p.max_discounted_price, mp: 0 });
  if (p.stock) r.s = [p.stock.min, p.stock.max]; return r;
}
async function sPromo(a: Any, cfg: Any, e: Any) {
  const l = await q(db.from("full_pr_item").select("i").eq("fl", true).eq("st", "active").or(`at_promo.is.null,at_promo.lt.${antes(6 * H)}`).order("at_promo", { ascending: true, nullsFirst: true }).limit(90));
  const cs = new Map((cfg.camp || []).map((c: Any) => [c.id, c]));
  await emLotes(l, 5, async (x: Any) => { if (LIM) return; const j = await mlGet(a, `/seller-promotions/items/${x.i}?app_version=v2`); if (!Array.isArray(j)) return;
    const v = j.filter((p: Any) => p.original_price > 0 && (p.price > 0 || p.suggested_discounted_price > 0 || p.seller_percentage != null));
    v.forEach((p: Any) => cs.set(p.id || p.type, { id: p.id || p.type, ty: p.type, n: p.name || (({ PRICE_DISCOUNT: "Desconto individual", LIGHTNING: "Oferta relâmpago" }) as Any)[p.type] || p.type, de: p.start_date?.slice(0, 10) || null, ate: p.finish_date?.slice(0, 10) || null }));
    await q(db.from("full_pr_item").update({ q: v.map(linhaPromo), at_promo: agora() }).eq("i", x.i)); });
  if (l.length) { cfg.camp = [...cs.values()]; await q(db.from("full_pr_cfg").update({ camp: cfg.camp }).eq("id", 1)); e.promo = agora(); }
}
async function sCustos(e: Any) { // custos do Painel de Envios (outro projeto); se falhar, fica a última cópia
  const [u, k] = await Promise.all([segredo("envios_url"), segredo("envios_key")]); if (!u || !k) return; const l: Any[] = [];
  for (let off = 0; ; off += 1000) { const r = await fetch(`${u}/rest/v1/product_costs?select=code,cost_price,description&order=code&limit=1000&offset=${off}`, { headers: { apikey: k } }); if (!r.ok) throw new Error(`Painel de Envios respondeu ${r.status}`); const j = await r.json(); l.push(...j); if (j.length < 1000) break; }
  if (l.length < 1000) throw new Error("Painel de Envios devolveu poucos custos"); await grava("full_pr_custo", l.map((x) => ({ cod: String(x.code).trim(), c: +x.cost_price || null, ds: x.description || null })), "cod"); e.custos = agora(); e.ncustos = l.length; e.custos_ds = true;
}
async function sTaxas(a: Any, cfg: Any, e: Any) {
  const cats = [...new Set((await todas((x, y) => db.from("full_pr_item").select("cat").not("cat", "is", null).order("i").range(x, y))).map((x: Any) => x.cat))], tx: Any = { ...cfg.taxas };
  for (const c of cats as string[]) { const r: Any = { 0: [], 1: [] }; let ok = true; for (const k of [0, 1]) for (const p of [100, 300, 900]) { const j = await mlGet(a, `/sites/MLB/listing_prices?price=${p}&category_id=${c}&listing_type_id=${k ? "gold_pro" : "gold_special"}`), v = (Array.isArray(j) ? j[0] : j)?.sale_fee_details?.percentage_fee; if (v == null) ok = false; else r[k].push(+(v / 100).toFixed(4)); } if (ok) tx[c] = r; }
  cfg.taxas = tx; await q(db.from("full_pr_cfg").update({ taxas: tx }).eq("id", 1)); e.taxas = agora();
}
async function sincroniza() {
  const cfg = await q(db.from("full_pr_cfg").select("*").eq("id", 1).single()), e: Any = { ...cfg.estado };
  if (e.rodando && Date.parse(e.rodando) > Date.now() - 4 * 60000) return { ocupado: true };
  e.rodando = agora(); await q(db.from("full_pr_cfg").update({ estado: e }).eq("id", 1));
  const t0 = Date.now(), fim = t0 + 95000, erros: string[] = [], feito: string[] = []; LIM = false; NC = 0;
  const faz = async (n: string, f: () => Promise<unknown>) => { if (Date.now() > fim || LIM || CHEIO()) return; try { await f(); feito.push(n); } catch (x) { erros.push(`${n}: ${(x as Error).message}`); } await q(db.from("full_pr_cfg").update({ estado: e }).eq("id", 1)); };
  const velho = (k: string, ms: number) => !e[k] || Date.parse(e[k]) < Date.now() - ms;
  try {
    const a = await mlToken();
    await faz("vendas", () => sVendas(a, e, t0 + 60000));
    if (velho("custos", 24 * H) || !e.custos_ds) await faz("custos", () => sCustos(e));
    if (velho("lista", H)) await faz("lista", () => sLista(a, e));
    e.vez = ((e.vez || 0) + 1) % 2; const grupo = [async () => { await faz("itens", () => sItens(a, e, fim - 5000)); await faz("peso", () => sPeso(a, fim - 5000)); }, async () => { await faz("promo", () => sPromo(a, cfg, e)); await faz("visitas", () => sVisitas(a, e)); }];
    if (e.vez) grupo.reverse(); await grupo[0](); if (NC < 200) await grupo[1]();
    if (velho("taxas", 7 * 24 * H)) await faz("taxas", () => sTaxas(a, cfg, e));
    if (velho("ads", 6 * H)) await faz("ads", () => sAds(a, e));
  } catch (x) { erros.push((x as Error).message); }
  e.rodando = null; e.ult = agora(); e.erros = erros; e.limite = LIM; await q(db.from("full_pr_cfg").update({ estado: e }).eq("id", 1));
  return { feito, erros, limite: LIM, ms: Date.now() - t0 };
}

// ===== Anúncio × produto do sistema =====
// ordem: escolha feita na tela (full_pr_vinc) > Vínculos do Full > SKU do anúncio > código de barras > descrição
async function relaciona() {
  const [cs, pr, its] = await Promise.all([todas((x, y) => db.from("full_pr_custo").select("cod,ds").not("ds", "is", null).order("cod").range(x, y)), todas((x, y) => db.from("products").select("id,ds:data->>name").order("id").range(x, y)),
    todas((x, y) => db.from("full_pr_item").select("i,t,b,cod,fl").not("t", "is", null).order("i").range(x, y))]);
  const tem = new Set(cs.map((x: Any) => x.cod)), ps = [...cs, ...pr.filter((x: Any) => x.ds && !tem.has(String(x.id))).map((x: Any) => ({ cod: String(x.id), ds: x.ds }))];
  const r = relacionar(ps, its.map((x: Any) => ({ i: x.i, t: x.t, b: x.b, cod: x.cod, fixo: x.fl }))); let mudou = 0; const n: Any = {};
  const l = r.map(({ i, ...rel }) => { n[rel.st] = (n[rel.st] || 0) + 1; if (rel.st === "ok" || rel.st === "misto") rel.sg = []; return { i, rel }; });
  for (let k = 0; k < l.length; k += 700) mudou += await q(db.rpc("full_pr_rel_grava", { l: l.slice(k, k + 700) })) || 0;
  return { produtos: ps.length, anuncios: its.length, ...n, mudou };
}
async function vincDe(ids?: string[]) { const m = new Map<string, Any>(); const l = ids ? await q(db.from("full_pr_vinc").select("i,cod,m").in("i", ids)) : await todas((x, y) => db.from("full_pr_vinc").select("i,cod,m").order("i").range(x, y)); for (const x of l) m.set(x.i, x); return m; }
// aplica a escolha final no anúncio; org = de onde veio o código
function liga(x: Any, V: Map<string, Any>) { const v = V.get(x.i), r = x.rel || {}; if (v) { x.cod = v.cod; x.m = v.m; x.org = "man"; } else if (x.cod) x.org = x.fl ? "full" : "sku"; else if (r.st === "auto" && r.sg?.[0]) { x.cod = r.sg[0].cod; x.org = "desc"; } x.cf = !v && (r.st === "dif" || r.st === "talvez"); return x; }

// ===== Dados para a tela =====
async function custosDe(cods: string[], ds?: Map<string, string>) { const m = new Map<string, number>(), l = [...new Set(cods.filter(Boolean))]; for (let k = 0; k < l.length; k += 300) for (const x of await q(db.from("full_pr_custo").select(ds ? "cod,c,ds" : "cod,c").in("cod", l.slice(k, k + 300)))) { if (+x.c > 0) m.set(x.cod, +x.c); if (ds && x.ds) ds.set(x.cod, x.ds); } return m; }
async function dados() {
  const de = diaBR(Date.now() - 59 * 24 * H).slice(0, 10) + "T03:00:00Z";
  const [cfg, its, vs, hist, V] = await Promise.all([q(db.from("full_pr_cfg").select("*").eq("id", 1).single()),
    todas((x, y) => db.from("full_pr_item").select("i,t,b,cat,pr,st,fl,sku,cod,m,p,po,d,w,fr_ok,vi,ad,q,mg,mn,rel").not("t", "is", null).order("i").range(x, y)),
    todas((x, y) => db.from("full_pr_venda").select("o,i,g,sid,dt,t,q,q0,u,fee,f,fl").gte("dt", de).order("dt", { ascending: false }).order("o").order("i").range(x, y)),
    q(db.from("full_pr_hist").select("id,em,por,i,k,antes,depois,m,origem,lote,dados").is("desfeito_em", null).order("em", { ascending: false }).limit(300)), vincDe()]);
  its.forEach((x: Any) => liga(x, V));
  const ds = new Map<string, string>(), cs = await custosDe(its.flatMap((x: Any) => [x.cod, ...(x.cf ? x.rel.sg.map((y: Any) => y.cod) : [])]), ds), I = new Map<string, Any>(its.map((x: Any) => [x.i, x])), v30: Any = {}, d30 = diaBR(Date.now() - 29 * 24 * H).slice(0, 10);
  // frete: um por envio, dividido entre os produtos da compra pelo frete de tabela de cada um
  const S = new Map<string, number>(), F = new Map<string, Map<string, number>>();
  for (const v of vs) { v.pe = (frete(I.get(v.i)?.w ?? 300, +v.u) ?? FR[8][faixa(+v.u)]) * v.q0; if (!v.q && !v.q0) continue; S.set(v.g, (S.get(v.g) || 0) + v.pe); if (!F.has(v.g)) F.set(v.g, new Map()); F.get(v.g)!.set(v.sid || v.o, +v.f || 0); }
  const vd: Any[] = [];
  for (const v of vs) { if (v.q <= 0) continue; const d = diaBR(v.dt), x = I.get(v.i), c = x && cs.get(x.cod); if (d.slice(0, 10) >= d30) v30[v.i] = (v30[v.i] || 0) + v.q; const tot = [...F.get(v.g)!.values()].reduce((a, b) => a + b, 0);
    vd.push([v.o, v.g, d.slice(0, 10), d.slice(11, 16), v.i, v.q, +v.u, cent(+v.fee * v.q), cent(tot * v.pe / (S.get(v.g) || 1)), c ? cent(c * x.m * v.q) : null, v.fl ? 1 : 0, v.q !== v.q0 ? 1 : 0, x?.cod ? 0 : 1, v.t]); }
  const an = its.map((x: Any) => ({ i: x.i, t: x.t, b: x.b, cat: x.cat, pr: x.pr ? 1 : 0, st: x.st, fl: x.fl ? 1 : 0, sku: x.sku || x.cod || "", cod: x.cod, m: x.m, p: +x.p, po: x.po == null ? null : +x.po, d: x.d, w: x.w, c: x.fr_ok === false || x.w == null ? null : cs.get(x.cod) ?? null, nf: x.fr_ok === false || x.w == null ? 1 : 0, vi: x.vi, ad: x.ad, v: v30[x.i] || 0, org: x.org, ds: ds.get(x.cod) || null, rel: x.cf ? { st: x.rel.st, mot: x.rel.mot, certo: x.rel.certo, sg: x.rel.sg.map((y: Any) => ({ ...y, c: cs.get(y.cod) ?? null })) } : !x.cod && x.rel?.st === "misto" ? { st: "misto", sg: [] } : null, q: (x.q || []).filter((y: Any) => y.st === "candidate"), qa: (x.q || []).filter((y: Any) => y.st === "started").map((y: Any) => y.k), mt: x.mg != null || x.mn != null ? { mg: +(x.mg ?? cfg.mg), mn: +(x.mn ?? cfg.mn) } : null }));
  const e = cfg.estado || {};
  return { an, vd, camp: cfg.camp, taxas: cfg.taxas, hist, cfg: { mg: +cfg.mg, mn: +cfg.mn, im: +cfg.im, regras: cfg.regras, promo_ok: cfg.promo_ok }, st: { ult: e.ult, vendas: e.vendas_ate, itens: e.itens, visitas: e.visitas, ads: e.ads, promo: e.promo, custos: e.custos, pronto: !!e.bf_ok, erros: e.erros || [] } };
}

async function vincula(me: Any, l: Any[]) {
  must(Array.isArray(l) && l.length && l.length <= 200, "Envie de 1 a 200 anúncios."); const ds = new Map<string, string>(), cs = await custosDe(l.map((x) => String(x.cod || "").trim()), ds), r: Any[] = [];
  // produto novo, ainda sem custo no Painel de Envios: vale o cadastro do Picking
  const falta = [...new Set(l.map((x) => String(x.cod || "").trim()))].filter((c) => c && !ds.has(c) && !cs.has(c)); if (falta.length) for (const p of await q(db.from("products").select("id,ds:data->>name").in("id", falta))) ds.set(String(p.id), p.ds || "");
  const g = l.map((x) => { const cod = String(x.cod || "").trim(), m = Math.round(+x.m || 1); must(ds.has(cod) || cs.has(cod), `Código ${cod || "vazio"} não encontrado no sistema.`); must(m >= 1 && m <= 500, "Quantidade de peças inválida."); r.push({ i: String(x.i), cod, m, c: cs.get(cod) ?? null, ds: ds.get(cod) || null }); return { i: String(x.i), cod, m, por: me.nome || me.login, em: agora() }; });
  await grava("full_pr_vinc", g, "i"); return { r };
}
async function busca(t: string) { const w = String(t || "").replace(/[%_,()*\\]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 6); if (!w.length) return { r: [] };
  if (w.length === 1 && /^\d{4,6}$/.test(w[0])) return { r: await q(db.from("full_pr_custo").select("cod,ds,c").eq("cod", w[0])) };
  let c = db.from("full_pr_custo").select("cod,ds,c"); for (const x of w) c = c.ilike("ds", `%${x}%`); return { r: await q(c.order("ds").limit(12)) }; }

// ===== Gravação no Mercado Livre =====
async function mudaPreco(a: Any, cfg: Any, me: Any, i: string, de: number, pa: number, o: { origem: string; lote: string | null; livre?: boolean }) {
  const x = await q(db.from("full_pr_item").select("*").eq("i", i).maybeSingle()); must(x, "Anúncio não encontrado."); liga(x, await vincDe([i]));
  pa = cent(+pa); must(pa > 0 && pa < 100000, "Preço inválido.");
  const L = await mlGet(a, `/items/${i}?attributes=id,price,original_price,status`); must(L, "O Mercado Livre não respondeu. Tente de novo.");
  if (Math.abs(+L.price - +de) > .004) { await q(db.from("full_pr_item").update({ p: L.price, po: L.original_price ?? null }).eq("i", i)); throw new Erro(`O preço mudou no Mercado Livre: agora é R$ ${(+L.price).toFixed(2).replace(".", ",")}.`, 409); }
  must(["active", "paused"].includes(L.status), "O anúncio não está ativo.");
  must(L.original_price == null || +L.original_price <= +L.price, "O anúncio está em promoção. Saia da promoção antes de mudar o preço.");
  const c = (await custosDe([x.cod])).get(x.cod), m = c && x.fr_ok !== false ? margem(cfg.taxas, +cfg.im, x, c, pa) : null, mn = +(x.mn ?? cfg.mn);
  if (!o.livre) { must(m != null, "Falta o custo ou o frete deste anúncio."); if (pa < +L.price) must(m! >= mn - 1e-6, `Abaixo da margem mínima (${(mn * 100).toFixed(1).replace(".", ",")}%).`); must(pa <= +L.price * 10, "Aumento acima do limite."); }
  const r = await mlEnvia(a, "PUT", `/items/${i}`, { price: pa });
  must(Math.abs(+r?.price - pa) < .005, `O Mercado Livre respondeu com outro preço: ${r?.price}.`, 502);
  await q(db.from("full_pr_item").update({ p: pa, po: null }).eq("i", i));
  if (o.livre) return { i, p: pa };
  const h = await q(db.from("full_pr_hist").insert({ por: me.nome || me.login, i, k: "p", antes: L.price, depois: pa, m, origem: o.origem, lote: o.lote }).select("id,em,por").single());
  return { i, p: pa, ...h };
}
async function entraPromo(a: Any, cfg: Any, me: Any, i: string, k: string, p: number) {
  const x = await q(db.from("full_pr_item").select("*").eq("i", i).maybeSingle()); must(x, "Anúncio não encontrado."); liga(x, await vincDe([i]));
  const j = await mlGet(a, `/seller-promotions/items/${i}?app_version=v2`); must(Array.isArray(j), "O Mercado Livre não respondeu. Tente de novo.");
  const P = j.find((y: Any) => (y.id || y.type) === k && y.status === "candidate"); must(P, "O convite não está mais disponível.", 409); const y = linhaPromo(P); p = cent(+p);
  must(["SMART", "DEAL"].includes(P.type), "Este tipo de promoção ainda não entra pelo painel. Use a central do Mercado Livre.");
  if (P.type === "SMART") must(Math.abs(p - y.p) < .005, "Nesta campanha o preço é definido pelo Mercado Livre."); else must(p >= y.lo - .001 && p <= y.hi + .001, "Preço fora da faixa aceita.");
  const c = (await custosDe([x.cod])).get(x.cod); must(c && x.fr_ok !== false, "Falta o custo ou o frete deste anúncio.");
  const m = margem(cfg.taxas, +cfg.im, x, c!, p, cent((y.mp || 0) * y.o / 100)); must(m != null && m >= +(x.mn ?? cfg.mn) - 1e-6, "Abaixo da margem mínima.");
  const b: Any = { promotion_id: P.id, promotion_type: P.type }; if (P.type === "SMART") b.offer_id = P.ref_id; else b.deal_price = p;
  const r = await mlEnvia(a, "POST", `/seller-promotions/items/${i}?app_version=v2`, b);
  await q(db.from("full_pr_item").update({ at_promo: null }).eq("i", i)); if (!cfg.promo_ok) await q(db.from("full_pr_cfg").update({ promo_ok: true }).eq("id", 1));
  const camp = (cfg.camp || []).find((z: Any) => z.id === k)?.n || "Promoção";
  const h = await q(db.from("full_pr_hist").insert({ por: me.nome || me.login, i, k: "q", antes: y.o, depois: p, m, origem: camp, dados: { promotion_id: P.id, promotion_type: P.type, offer_id: r?.offer_id || P.ref_id || null } }).select("id,em,por").single());
  return { i, ...h };
}
async function desfaz(a: Any, cfg: Any, me: Any, id: number) {
  const h = await q(db.from("full_pr_hist").select("*").eq("id", id).maybeSingle()); must(h && !h.desfeito_em, "Esta alteração já foi desfeita.");
  if (h.k === "p") await mudaPreco(a, cfg, me, h.i, +h.depois, +h.antes, { origem: "", lote: null, livre: true });
  else { const d = h.dados || {}, u = new URLSearchParams({ app_version: "v2", promotion_type: d.promotion_type, promotion_id: d.promotion_id }); if (d.offer_id && d.promotion_type === "SMART") u.set("offer_id", d.offer_id); await mlEnvia(a, "DELETE", `/seller-promotions/items/${h.i}?${u}`); await q(db.from("full_pr_item").update({ at_promo: null }).eq("i", h.i)); }
  await q(db.from("full_pr_hist").update({ desfeito_em: agora(), desfeito_por: me.nome || me.login }).eq("id", id)); return { id };
}
async function agente(ms: Any[]) {
  must(Array.isArray(ms) && ms.length && ms.length <= 9, "Pedido inválido."); const m = ms.map((x) => ({ role: x.role === "assistant" ? "assistant" : "user", content: String(x.content || "") })); must(m.reduce((s, x) => s + x.content.length, 0) < 60000, "Pedido grande demais.");
  const key = await segredo("anthropic_api_key"); must(key, "A chave do Claude não está cadastrada no Picking."); const model = (await segredo("lucas_model")) || "claude-sonnet-5-5";
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key!, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model, max_tokens: 3000, messages: m }) });
  const j = await r.json().catch(() => ({})); must(r.ok, `O Claude não respondeu: ${j?.error?.message || r.status}`, 502);
  const t = (j.content || []).map((c: Any) => c.text || "").join(""), z = /\{[\s\S]*\}/.exec(t); try { return { json: JSON.parse(z![0]) }; } catch { throw new Erro("Não consegui montar as regras. Tente escrever de outro jeito.", 502); }
}
const pct = (v: unknown, max: number, n: string) => { const x = Number(v); must(isFinite(x) && x >= 0 && x <= max, `${n} inválida.`); return x; };
// roda várias gravações e devolve o resultado de cada uma
async function varias(l: Any[], f: (x: Any) => Promise<Any>) { const r: Any[] = []; await emLotes(l, 2, async (x) => { try { r.push({ ok: true, ref: x, ...(await f(x)) }); } catch (e) { r.push({ ok: false, ref: x, erro: (e as Error).message }); } }); return { r }; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const b = await req.json().catch(() => ({})), op = String(b.op || "");
    const int = req.headers.get("x-full-int"); // chave interna do banco: só sincroniza ou lê
    if (int) { const a = await q(db.from("full_ml_auth").select("cron_token").eq("id", 1).maybeSingle()); must(a?.cron_token && int === a.cron_token && ["cron", "dados", "relaciona"].includes(op), "Não autorizado.", 401); return out(op === "cron" ? await sincroniza() : op === "relaciona" ? await relaciona() : await dados()); }
    const me = await quem(req); must(me, "Sessão expirada. Entre de novo.", 401); must(me!.role === "gestor", "Só o gestor acessa este módulo.", 403);
    if (op === "dados") return out(await dados());
    if (op === "cfg") { const mg = pct(b.mg, .6, "Margem desejada"), mn = pct(b.mn, .6, "Margem mínima"), im = pct(b.im, .5, "Porcentagem de impostos"); must(mn <= mg, "A mínima não pode passar da desejada."); await q(db.from("full_pr_cfg").update({ mg, mn, im }).eq("id", 1)); return out({ ok: true }); }
    if (op === "metas") { const ids = (b.ids || []).map(String).slice(0, 5000); let v: Any = { mg: null, mn: null }; if (b.mg != null) { v = { mg: pct(b.mg, .6, "Margem desejada"), mn: pct(b.mn, .6, "Margem mínima") }; must(v.mn <= v.mg, "A mínima não pode passar da desejada."); } for (let k = 0; k < ids.length; k += 200) await q(db.from("full_pr_item").update(v).in("i", ids.slice(k, k + 200))); return out({ ok: true }); }
    if (op === "regras") { must(Array.isArray(b.regras) && JSON.stringify(b.regras).length < 60000, "Regras inválidas."); await q(db.from("full_pr_cfg").update({ regras: b.regras.slice(0, 30) }).eq("id", 1)); return out({ ok: true }); }
    if (op === "vincular") return out(await vincula(me, b.itens));
    if (op === "buscar") return out(await busca(b.t));
    if (op === "agente") return out(await agente(b.messages));
    const cfg = await q(db.from("full_pr_cfg").select("*").eq("id", 1).single());
    if (op === "preco") { const l = b.itens; must(Array.isArray(l) && l.length && l.length <= 10, "Envie de 1 a 10 anúncios."); const a = await mlToken(); return out(await varias(l, (x) => mudaPreco(a, cfg, me, String(x.i), +x.de, +x.pa, { origem: String(b.origem || "Preços").slice(0, 40), lote: b.lote ? String(b.lote).slice(0, 40) : null }))); }
    if (op === "promo") { const a = await mlToken(); return out(await varias([b.item || {}], (x) => entraPromo(a, cfg, me, String(x.i), String(x.k), +x.p))); }
    if (op === "desfazer") { const l = b.ids; must(Array.isArray(l) && l.length && l.length <= 10, "Envie de 1 a 10 alterações."); const a = await mlToken(); return out(await varias(l.map(Number), (x) => desfaz(a, cfg, me, x))); }
    throw new Erro("Operação desconhecida.");
  } catch (e) { return out({ erro: (e as Error).message }, e instanceof Erro ? e.s : 500); }
});
