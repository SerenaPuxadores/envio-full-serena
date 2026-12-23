// Relaciona anúncio do Mercado Livre com o produto do sistema interno pela descrição:
// modelo, código do fabricante (IL950, ZP1073...), medida, tamanho (P/M/G), acabamento e marca.
export type Prod = { cod: string; ds: string };
type Any = any; // deno-lint-ignore-line no-explicit-any
const sem = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const MARCAS: [RegExp, string][] = [[/\bital[a-z]*( line)?\b/, "italy"], [/\bzen( design)?\b/, "zen"], [/\bto(r?)ralba\b|\btorr\b/, "torralba"], [/\bjador\b/, "jador"], [/\bgruppa\b/, "gruppa"], [/\bandr(ade)?\b/, "andrade"], [/\bmetalnox\b/, "metalnox"], [/\bmetalsinos?\b/, "metalsinos"], [/\bcriativa\b/, "criativa"]];
// acabamento: cor + textura (sinônimos usados pelos fabricantes)
const COR: [RegExp, string][] = [[/\bouro velho\b/, "ourovelho"], [/\bouro\b/, "dourado"], [/\bdour(ad[oa]|ad|a)?\b/, "dourado"], [/\bgold\b/, "gold"], [/\bcr(om(ad[oa]|ad|o)?)?\b/, "cromado"], [/\bniq(uel|ue|u)?\b/, "niquel"], [/\bpret[oa]\b|\bblack\b/, "preto"], [/\bbranc[oa]\b/, "branco"], [/\bbronze?\b/, "bronze"], [/\bonix\b/, "onix"], [/\bcobre\b/, "cobre"], [/\bros[ea]\b/, "rose"], [/\bchampan?h?e?\b|\bchampagne\b/, "champagne"], [/\bgrafi?te?\b/, "grafite"], [/\binox\b/, "inox"], [/\banodizad[oa]\b/, "anodizado"], [/\bacos?\b/, "aco"], [/\btitanio\b/, "titanio"], [/\bmarrom\b/, "marrom"], [/\blatao\b/, "latao"], [/\bcaramelo\b/, "caramelo"], [/\bcinza\b/, "cinza"], [/\bfreijo\b/, "freijo"], [/\bantracit[ae]\b/, "antracite"], [/\bverde\b/, "verde"], [/\bazul\b/, "azul"], [/\bvermelh[oa]\b/, "vermelho"], [/\bbege\b/, "bege"], [/\bcristal\b/, "cristal"], [/\bvecchio\b/, "vecchio"], [/\bfume\b/, "fume"], [/\bnatural\b/, "natural"]];
const TEX: [RegExp, string][] = [[/\besc(ov(ad[oa]|ad|a)?)?\b/, "escovado"], [/\bace(t(inad[oa]|inad)?)?\b/, "escovado"], [/\bfos(c(o|a|os)?)?\b|\bmat(te|t)?\b/, "fosco"], [/\bvelh[oa]\b/, "velho"], [/\bpol(id[oa])?\b/, "polido"], [/\bopac[oa]\b/, "opaco"], [/\bbrilh(o|ante)\b/, "brilho"], [/\bgraffiat[oa]\b/, "graffiato"]];
// classifica cada palavra uma vez só (o catálogo tem 8 mil descrições)
const CW = new Map<string, [string | null, string | null, string[]]>();
const cls = (w: string) => { let c = CW.get(w); if (!c) { c = [COR.find(([x]) => x.test(w))?.[1] || null, null, []]; if (!c[0]) c[1] = TEX.find(([x]) => x.test(w))?.[1] || null; c[2] = TIPO.filter(([x]) => x.test(w)).map((z) => z[1]); CW.set(w, c); } return c; };
const PARA = new Set("puxador puxadores pux puxe chic movel moveis armario armarios gaveta gavetas balcao para mdf metal kit com c de do da das dos e x un und unid unidade unidades peca pecas p/ cozinha organico organica unico unica zen total us sem furacao furo text texturizado conj b versao tipo ferro ponto pontos alca alcas concha haste sobrepor embutir embutido sob a em mm cm porta portas banheiro closet quarto guarda roupa combo ate design line no na o os as lado loja moderno luxo premium zamac aluminio decorativo compacto haste cor jogo conjunto pratico perfil pct".split(" "));
const TAM: Record<string, string> = { pp: "PP", p: "P", m: "M", g: "G", gg: "GG", mini: "MINI", maior: "G", menor: "P", pequeno: "P", medio: "M", grande: "G", peq: "P", gde: "G", med: "M" };
const TIPO: [RegExp, string][] = [[/\bcabid(e|es|eiro)\b/, "cabide"], [/\bduplo\b/, "duplo"], [/\bconcha\b/, "concha"], [/\bembut(ir|ido)\b/, "embutir"], [/\bpapeleira\b/, "papeleira"], [/\btoalh(a|eiro)\b/, "toalha"], [/\bsaboneteira\b|\bsabonete\b/, "sabonete"], [/\bperson\b/, "person"], [/\bgranad[oa]\b/, "granado"], [/\bbase\b/, "base"], [/\bnovo\b/, "novo"], [/\bquad(rad[oa]|ro)?\b/, "quad"], [/\bred(ond[oa])?\b/, "red"]];

function ler(txt: string, anuncio: boolean): Any {
  let s = " " + sem(txt).replace(/[´`'"]/g, "").replace(/\bc\/\s*/g, "com ").replace(/\bs\/\s*/g, "sem ") + " ";
  if (!anuncio) s = s.replace(/\s?\br\d+[.,]\s?l[a-z]?.*$/, " ").replace(/\bjad\s?\d+/g, " ").replace(/\s(p\d{1,3}|\d{4,5})\s*$/g, " ");
  s = s.replace(/\b(il\d+)mm\b/g, "$1").replace(/\bnu[eo]vo\b/g, "novo").replace(/\bvec+hio\b/g, "vecchio");
  const r: Any = { marca: null, med: new Set<number>(), cods: new Set<string>(), nums: new Set<string>(), cor: new Set<string>(), tex: new Set<string>(), tam: null, tipo: new Set<string>(), dim: null, tk: new Set<string>(), misto: false };
  // no anúncio, o que vem depois da marca é a cor da ficha (repetida e às vezes errada): só vale se antes não houver cor
  let pos = -1; for (const [x, n] of MARCAS) { const m = x.exec(s); if (m) { r.marca = n; if (anuncio && m.index > 12) pos = m.index; s = s.slice(0, m.index) + " | " + s.slice(m.index + m[0].length); break; } }
  if (anuncio) { const q = [...s.matchAll(/(?:^|\s|\/)\d{1,2}x?\s*(?:x?\s+(?=[a-z]*\s*\d{2,3}(?:\s*mm|x\d|\b))|(?=(?:9\d|\d{3})\s*mm))/g)].filter((z) => z[0].includes("x")).length; if (q > 1 && !/\d+x\d+x\d+/.test(s)) r.misto = true; if ((s.match(/(?:^|\s)\d{1,2}\s*x\s+[a-z]/g) || []).length > 1) r.misto = true; s = s.replace(/^\s*(kit\s*)?(com\s*)?\d{1,2}\s*(x|unidades?|pecas?|un)\b/, " ").replace(/\bkit\s*(com\s*)?\d{0,2}\s*(x|unidades?|pecas?)?\b/, " ").replace(/^\s*\d{1,2}\s+(?=pux)/, " "); }
  s = s.replace(/\b(il|zp|pv|df|vp|dr)\s*\.?-?\s*(\d{2,5})\b(\.\w+)*/g, (_, a, b) => { r.cods.add(a + String(+b)); r.nums.add(String(+b)); return " "; }).replace(/\bh\s*\.?\s*(\d{4})\b/g, (_, b) => { r.cods.add("h" + b); return " "; });
  s = s.replace(/(\d{1,3}(?:,\d)?)\s*x\s*(\d{2,3})(?!\d)(\s*x\s*\d{2,4})?\s*(mm)?/g, (_, a, b, c) => { r.dim = [parseFloat(a.replace(",", ".")), +b].sort((x, y) => x - y); if (c) r.med.add(+c.replace(/\D/g, "")); return " "; });
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/g, (_, a, u) => { const v = parseFloat(a.replace(",", ".")) * (u === "cm" ? 10 : 1); if (v >= 20) r.med.add(Math.round(v)); return " "; }).replace(/\bf\s?\.?\s?(\d{2,4})(?!\d)/g, (_, a) => { r.med.add(+a); return " "; });
  const cores = (p: string) => { const c = new Set<string>(), e = new Set<string>(); let t = p; if (t.includes("ouro velho")) { c.add("ourovelho"); t = t.replace(/\bouro velho\b/g, " "); }
    t = t.split(/([^a-z0-9|]+)/).filter((w) => { if (w.length < 2) return true; const z = cls(w); if (z[0]) { c.add(z[0]); return false; } if (z[1]) { e.add(z[1]); return false; } return true; }).join(""); return { c, e, t }; };
  const k = s.indexOf(" | "), a = anuncio && pos >= 0 ? s.slice(0, k) : s, b = anuncio && pos >= 0 ? s.slice(k) : "";
  const A = cores(a), B = cores(b); r.cor = A.c; r.tex = A.e; if (!A.c.size && b) { r.cor = B.c; if (!A.e.size) r.tex = B.e; } r.cor2 = B.c;
  s = A.t + " " + (b ? B.t : "");
  for (let w of s.split(/[^a-z0-9]+/)) { if (!w) continue; const tp = w.length > 1 ? cls(w)[2] : []; tp.forEach((n) => r.tipo.add(n)); if (/^\d+$/.test(w)) { if (w.length >= 2 && w.length <= 4) r.nums.add(w); continue; }
    if (TAM[w] && !r.tam) { r.tam = TAM[w]; continue; } if (PARA.has(w) || w.length < 3 || tp.length) continue; if (w.length > 4) w = w.replace(/s$/, ""); r.tk.add(w.replace(/(.)\1/g, "$1")); }
  if (!anuncio && !r.tk.size) for (const k of ["concha", "embutir"]) if (r.tipo.has(k)) r.tk.add(k); if (anuncio && r.tipo.has("concha")) r.conc = true;
  return r;
}
const ED = (a: string, b: string) => { if (a === b) return true; if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
const tem = (s: Set<string>, w: string) => s.has(w) || [...s].some((x) => ED(x, w));

export function catalogo(ps: Prod[]) {
  const L = ps.map((p) => ({ ...p, a: ler(p.ds, false) })), df = new Map<string, number>(), ix = new Map<string, Any[]>();
  for (const x of L) { for (const t of x.a.tk) df.set(t, (df.get(t) || 0) + 1); for (const t of [...x.a.tk, ...x.a.cods]) { const k = String(t).slice(0, 4); if (!ix.has(k)) ix.set(k, []); ix.get(k)!.push(x); } }
  for (const x of L) if (!x.a.tk.size) for (const t of x.a.nums) if (String(t).length >= 3) { const k = "#" + t; if (!ix.has(k)) ix.set(k, []); ix.get(k)!.push(x); }
  const idf = (t: string) => Math.log((L.length + 1) / ((df.get(t) || 0) + .5));
  return { L, ix, idf, por: new Map(L.map((x) => [x.cod, x])) };
}
// nota de 0 a 1; motivo = primeira diferença que elimina
export function nota(cat: Any, a: Any, x: Any): { n: number; por?: string } {
  const p = x.a; let n = 0, W = 0, perto = 0;
  if (a.marca && p.marca && a.marca !== p.marca) return { n: 0, por: "marca" };
  const ci = [...a.cods].filter((c) => /^il|^h|^pv/.test(c as string)), cj = [...p.cods].filter((c) => /^il|^h|^pv/.test(c as string)); const bate = ci.some((c) => p.cods.has(c)) || [...a.cods].some((c) => p.cods.has(c)) || (!p.tk.size && [...a.nums].some((c) => String(c).length >= 3 && p.nums.has(c)));
  const inv = (c: Any) => [...String(c)].sort().join(""); const troca = !bate && ci.some((c) => cj.some((z) => inv(c) === inv(z)));
  if (ci.length && cj.length && !bate && !troca) return { n: 0, por: "modelo" }; if (troca) perto = 1;
  for (const t of p.tk) { const w = cat.idf(t); W += w; if (tem(a.tk, t) || (t === "concha" && a.conc)) n += w; } let sobra = 0; for (const t of a.tk) if (!tem(p.tk, t)) sobra += (cat.idf(t) > 8.5 ? .5 : cat.idf(t) * .22);
  if (!W && !bate) return { n: 0, por: "modelo" }; if (W && n / W < .55 && !(bate && ci.length)) return { n: 0, por: "modelo" };
  if (a.med.size && p.med.size && ![...a.med].some((m) => p.med.has(m))) { if ([...a.med].some((m: Any) => [...p.med].some((z: Any) => Math.abs(m - z) <= 3))) perto = 1; else return { n: 0, por: "medida" }; }
  if (a.dim && p.dim && !(Math.abs(a.dim[0] - p.dim[0]) < 1 && Math.abs(a.dim[1] - p.dim[1]) < 1)) { if (Math.abs(a.dim[0] - p.dim[0]) <= 3 && Math.abs(a.dim[1] - p.dim[1]) <= 3) perto = 1; else return { n: 0, por: "medida" }; }
  if (a.tam && p.tam && a.tam !== p.tam) return { n: 0, por: "tamanho" };
  const gd = p.marca === "italy" || a.marca === "italy", eq = (s: Set<string>) => [...s].some((c) => p.cor.has(c) || (gd && ((c === "gold" && p.cor.has("dourado")) || (c === "dourado" && p.cor.has("gold"))))) || p.cor.has("inox"); if (a.cor.size && p.cor.size && !eq(a.cor)) return { n: 0, por: "acabamento" };
  for (const k of ["granado", "cabide", "duplo", "person", "papeleira", "toalha", "sabonete"]) if (a.tipo.has(k) !== p.tipo.has(k) && !(bate && k === "duplo")) return { n: 0, por: k === "granado" ? "granado" : "tipo" };
  if ((a.tipo.has("quad") && p.tipo.has("red")) || (a.tipo.has("red") && p.tipo.has("quad"))) return { n: 0, por: "modelo" };
  let v = W ? .55 + .45 * (n / W) : .9; if (bate) v += .08; v -= Math.min(.25, sobra * .05) + perto * .12;
  if (a.med.size !== 0 !== (p.med.size !== 0)) v -= .08; if ((!!a.tam) !== (!!p.tam)) v -= .1;
  if (!a.cor.size || !p.cor.size) v -= a.cor.size === p.cor.size ? 0 : .12; else if ([...a.cor].sort().join() !== [...p.cor].sort().join()) v -= .06;
  const ta = [...a.tex], tp = [...p.tex]; if (ta.length && tp.length && !ta.some((t) => p.tex.has(t))) { if ((ta.includes("velho") || tp.includes("velho") || ta.includes("escovado") || tp.includes("escovado"))) return { n: 0, por: "acabamento" }; v -= .08; } else if (ta.length !== tp.length) v -= (ta.includes("escovado") || tp.includes("escovado") || ta.includes("velho") || tp.includes("velho")) ? .16 : .03;
  if (p.dim && !a.dim) v -= .1; if (a.dim && !p.dim) v -= .15; if (a.tipo.has("base") !== p.tipo.has("base")) v -= .1; if (a.tipo.has("novo") !== p.tipo.has("novo")) v -= .04; if (a.tipo.has("concha") !== p.tipo.has("concha")) v -= .03;
  const nn = [...p.nums].filter((z) => (z as string).length >= 3), an = [...a.nums].filter((z) => (z as string).length >= 3); if (nn.length && an.length) v += an.some((z) => p.nums.has(z)) ? .06 : -.2;
  if (!a.marca || !p.marca) v -= .03; if (/com us\b|c\/ ?us/i.test(x.ds) && a.tk.has("reto")) v -= .2;
  return { n: Math.max(0, v) };
}
// título sem modelo nenhum ("10 Puxadores Ponto Redondo"): não dá para conferir
export const vago = (a: Any) => !a.tk.size && !a.cods.size && ![...a.nums].some((n) => String(n).length >= 3);
export function casar(cat: Any, titulo: string, marca: string | null) {
  const a = ler(titulo, true); if (!a.marca && marca) { const m = ler(marca, false).marca; if (m) a.marca = m; }
  const v = new Set<Any>(), k4 = new Set([...a.tk, ...a.cods].map((t) => String(t).slice(0, 4)).concat([...a.nums].map((t) => "#" + t)).concat(a.conc ? ["conc"] : [])); for (const k of k4) for (const x of cat.ix.get(k) || []) v.add(x);
  const r: Any[] = []; for (const x of v) { const z = nota(cat, a, x); if (z.n >= .6) r.push({ cod: x.cod, ds: x.ds, n: +z.n.toFixed(3) }); }
  r.sort((p, q) => q.n - p.n); return { a, r: r.slice(0, 5) };
}

// chave da descrição: anúncios iguais no que importa são o mesmo produto
const chave = (a: Any) => [a.marca || "", [...a.tk].sort().join("+"), [...a.cods].sort().join("+"), [...a.nums].filter((n) => String(n).length >= 3).sort().join("+"), [...a.med].sort().join("+"), a.dim ? a.dim.join("x") : "", a.tam || "", [...a.cor].sort().join("+"), [...a.tex].sort().join("+"), [...a.tipo].filter((t) => t !== "concha").sort().join("+")].join("|");
export type Anun = { i: string; t: string; b: string | null; cod: string | null; fixo: boolean };
export type Res = { i: string; st: "ok" | "dif" | "auto" | "talvez" | "misto" | "nd"; sg: { cod: string; ds: string }[]; mot?: string };
// ok: código bate com a descrição · dif: não bate (sg = o que parece certo) · auto: sem código e descrição certeira
// talvez: sem código, com opções · misto: kit de modelos/medidas diferentes · nd: sem como conferir
export function relacionar(ps: Prod[], as: Anun[]): Res[] {
  const cat = catalogo(ps), L = as.map((x) => { const c = casar(cat, x.t, x.b), P = x.cod ? cat.por.get(x.cod) : null; return { x, a: c.a, r: c.r, s: P ? nota(cat, c.a, P) : null, k: chave(c.a) }; });
  const irmao = new Map<string, Map<string, number>>(); for (const z of L) if (z.x.cod && z.s && z.s.n >= .75 && !z.a.misto && !vago(z.a)) { if (!irmao.has(z.k)) irmao.set(z.k, new Map()); const m = irmao.get(z.k)!; m.set(z.x.cod, (m.get(z.x.cod) || 0) + 1); }
  return L.map(({ x, a, r, s, k }) => {
    const o: Res = { i: x.i, st: "nd", sg: [] }; if (vago(a)) return o; const im = [...(irmao.get(k) || [])].filter(([c]) => c !== x.cod), D = (c: string) => ({ cod: c, ds: cat.por.get(c)?.ds || "" });
    if (im.length === 1 && a.tam && cat.por.get(im[0][0])?.a.tam == null && im[0][1] < 2) im.length = 0;
    const topo = r[0], so = topo && topo.n >= .88 && topo.n - (r[1]?.n ?? 0) >= .045, certo = im.length === 1 && !(irmao.get(k)!.has(x.cod || "")) ? im[0][0] : so ? topo.cod : null;
    const op = [...new Set([...(certo ? [certo] : []), ...im.map((z) => z[0]), ...r.filter((z: Any) => z.n >= Math.max(.75, (topo?.n || 0) - .13)).map((z: Any) => z.cod)])].filter((c) => c !== x.cod).slice(0, 4).map(D);
    if (a.misto) { o.st = "misto"; if (x.cod && s && s.n >= .6) o.st = "ok"; return o; }
    if (!x.cod) { o.st = certo ? "auto" : op.length ? "talvez" : "nd"; o.sg = op; return o; }
    if (!s) return o; if (s.n < .6 || (so && topo.cod !== x.cod && topo.n - s.n >= .12 && !(irmao.get(k)?.size))) { o.st = "dif"; o.mot = s.por || "acabamento"; o.sg = op; (o as Any).certo = !!certo; return o; }
    o.st = "ok"; return o; });
}
