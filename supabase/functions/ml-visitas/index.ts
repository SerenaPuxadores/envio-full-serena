// Visitas dos anúncios do Mercado Livre (hoje e ontem) para a TV de Vendas ao vivo do Painel de Envios.
// Usa a mesma conexão do Envio Full (tabela full_ml_auth). Acesso só servidor a servidor, com o token
// guardado em app_secrets.ml_visitas_token (cabeçalho x-visitas-token). Publicar com verify_jwt = false.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const espera = (ms: number) => new Promise((z) => setTimeout(z, ms));
const ML = "https://api.mercadolibre.com";
const ML_ID = Deno.env.get("ML_CLIENT_ID") || "770978757588091";

async function segredo(n: string) {
  const { data } = await db.from("app_secrets").select("value").eq("name", n).maybeSingle();
  return (data as { value?: string } | null)?.value;
}
function igual(a: string, b: string) { // comparação em tempo constante
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// ===== Mercado Livre (mesma lógica do full-fat: o refresh_token só vale uma vez) =====
// deno-lint-ignore no-explicit-any
async function mlAuth(): Promise<any> { const { data } = await db.from("full_ml_auth").select("access_token,refresh_token,expira,user_id").eq("id", 1).maybeSingle(); return data; }
async function mlToken() {
  const a = await mlAuth();
  if (!a || (!a.refresh_token && !a.access_token)) throw new Error("Mercado Livre não conectado no Envio Full.");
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

Deno.serve(async (req) => {
  try {
    const esperado = await segredo("ml_visitas_token");
    const dado = req.headers.get("x-visitas-token") || "";
    if (!esperado || !igual(dado, esperado)) return out({ error: "Token inválido." }, 401);
    const a = await mlToken();
    const r = await fetch(`${ML}/users/${a.user_id}/items_visits/time_window?last=2&unit=day`, { headers: { authorization: `Bearer ${a.access_token}`, accept: "application/json" } });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) return out({ error: `Mercado Livre respondeu ${r.status}: ${j?.message || j?.error || "sem dados"}` }, 502);
    // results vem em ordem de data; o último é hoje
    const dias = (Array.isArray(j.results) ? j.results : []).map((d: { date: string; total: number }) => ({ data: String(d.date).slice(0, 10), total: Number(d.total) || 0 }));
    dias.sort((x: { data: string }, y: { data: string }) => x.data.localeCompare(y.data));
    const hoje = dias.at(-1), ontem = dias.length > 1 ? dias.at(-2) : null;
    return out({ hoje: hoje?.total ?? 0, ontem: ontem?.total ?? null, dia: hoje?.data ?? null, em: new Date().toISOString() });
  } catch (e) {
    return out({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
