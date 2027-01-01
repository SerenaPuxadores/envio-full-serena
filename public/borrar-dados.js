/* Serena · Borrar dados (modo gravação)
   Um arquivo só, igual em todos os painéis. Carregue no <head>, sem defer/async.

   Como funciona: com o modo ligado, TUDO que aparece na tela é tratado como dado e sai borrado,
   menos os textos fixos do próprio sistema (menus, títulos, botões). Texto fixo = o que está escrito
   no código do painel. Por isso tela nova já nasce protegida, sem precisar marcar campo por campo.

   No painel:
     BorrarDados.admin(true|false)   depois do login: só o Administrador pode usar
     <button data-borrar-botao>…</button>   conteúdo pronto em BorrarDados.html
     data-borrar-nao   nunca borra o elemento (nem o que está dentro)
     data-borrar       sempre borra o elemento */
(function () {
  "use strict";
  if (window.BorrarDados) return;
  var CHAVE = "serena-borrar-dados", raiz = document.documentElement;
  var ligado = false, pronto = false, podeUsar = null, fixos = null, memo = new Map(), obs = null, avisos = [];
  try { ligado = localStorage.getItem(CHAVE) === "1"; } catch (e) { /* sem armazenamento */ }

  /* estão no código, mas numa lista de resultados contam como dado (ranking por estado) */
  var SEMPRE = new Set(("AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO|Acre|Alagoas|Amapá|Amazonas|Bahia|Ceará|Distrito Federal|Espírito Santo|Goiás|Maranhão|Mato Grosso|Mato Grosso do Sul|Minas Gerais|Pará|Paraíba|Paraná|Pernambuco|Piauí|Rio de Janeiro|Rio Grande do Norte|Rio Grande do Sul|Rondônia|Roraima|Santa Catarina|São Paulo|Sergipe|Tocantins")
    .split("|").reduce(function (l, x, i) { return l.concat(i ? [x] : x.split(" ")); }, []));

  /* ---------- aparência ---------- */
  var CAMPO = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]):not([type=range]):not([type=color]):not([type=file])';
  var css = document.createElement("style");
  css.id = "borrar-dados-css";
  css.textContent =
    ".bd-on{display:none}html[data-borrar] .bd-on{display:inline-flex}html[data-borrar] .bd-off{display:none}.bd-off{display:inline-flex}" +
    ".bd-on,.bd-off{align-items:center;gap:8px}.bd-on svg,.bd-off svg{width:18px;height:18px;flex:none}" +
    /* só na tela: etiquetas e documentos impressos saem normais */
    "@media screen{" +
    "html[data-borrar=abrindo] body{filter:blur(16px)!important}" +
    /* a troca das letras por bolinhas vem antes do borrão: não dá para recuperar o texto pelo vídeo */
    "html[data-borrar] [data-bd=t]{-webkit-text-security:disc!important;overflow-wrap:break-word!important;filter:blur(.34em)!important;user-select:none!important}" +
    "html[data-borrar] [data-bd=m],html[data-borrar] [data-borrar]:not(html){-webkit-text-security:disc!important;filter:blur(14px)!important}" +
    "html[data-borrar] [data-bd] [data-bd]{filter:none!important}" +
    "html[data-borrar] :is(" + CAMPO + ",textarea):not(:placeholder-shown):not([data-borrar-nao] *){-webkit-text-security:disc!important;filter:blur(5px)!important}" +
    "html[data-borrar] :is(canvas,iframe,embed,object,video):not([data-borrar-nao]):not([data-borrar-nao] *){filter:blur(18px)!important}" +
    "}";
  (document.head || raiz).appendChild(css);

  /* ---------- o que é texto fixo ---------- */
  var limpa = function (s) { return s.replace(/[\s\u00a0\u200b]+/g, " ").trim(); };
  var decod = function (s) {
    return s.replace(/\\u([0-9a-fA-F]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\\x([0-9a-fA-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&middot;/g, "·");
  };
  function aprende(txt, set) {
    decod(txt).split(/["'`<>{}\n\r]|\\n/).forEach(function (p) {
      p = limpa(p); if (p && p.length < 400) set.add(p);
    });
  }
  async function montaFixos() {
    var set = new Set(), vistos = new Set(), base = location.origin;
    var baixa = async function (url) {
      if (vistos.has(url)) return; vistos.add(url);
      try {
        var r = await fetch(url, { credentials: "same-origin" }); if (!r.ok) return;
        var t = await r.text(); aprende(t, set);
        /* painéis em React: as telas ficam em arquivos separados, citados no principal */
        var outros = t.match(/assets\/[\w.-]+\.js/g) || [];
        await Promise.all(outros.filter(function (a) { return !/^assets\/(pdf|html2canvas|purify|index\.es)[-.]/.test(a); })
          .map(function (a) { return baixa(base + "/" + a); }));
      } catch (e) { /* o que não foi lido continua borrado */ }
    };
    document.querySelectorAll("script").forEach(function (s) { if (!s.src && !/json/.test(s.type)) aprende(s.textContent, set); });
    await baixa(location.pathname);
    await Promise.all([].map.call(document.querySelectorAll("script[src],link[rel=modulepreload]"), function (s) { return s.src || s.href; })
      .filter(function (u) { return u.indexOf(base + "/") === 0; }).map(baixa));
    return set;
  }
  function fixo(txt) {
    var t = limpa(txt); if (!t) return true;
    var m = memo.get(t); if (m !== undefined) return m;
    m = t.split(" · ").every(function (p) {
      p = limpa(p);
      if (!/[\p{L}\p{N}]/u.test(p)) return true;
      if (SEMPRE.has(p)) return false;
      var dig = (p.match(/\d/g) || []).length, let_ = (p.match(/\p{L}/gu) || []).length;
      if (dig && (dig > 3 || let_ < 3)) return false;
      return fixos.has(p);
    });
    if (memo.size > 20000) memo.clear();
    memo.set(t, m); return m;
  }

  /* ---------- varredura ---------- */
  var PULA = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|OPTION|HTML|HEAD|META|LINK|TITLE)$/;
  var livre = function (el) { return !!(el.closest && el.closest("[data-borrar-nao],[data-borrar-botao]")); };
  function midiaFixa(u) {
    if (!u) return true;
    if (/^data:/.test(u)) return fixos.has(u) || [].some.call(document.scripts, function (s) { return !s.src && s.textContent.indexOf(u) >= 0; });
    if (/^blob:/.test(u)) return false;
    try { var x = new URL(u, location.href); return x.origin === location.origin && /\.(png|svg|webp|ico|jpe?g|gif)$/i.test(x.pathname); } catch (e) { return false; }
  }
  function marca(el, v) {
    if (el.getAttribute("data-bd") === v) return;
    if (v) el.setAttribute("data-bd", v); else el.removeAttribute("data-bd");
  }
  function avalia(el) {
    if (!el || el.nodeType !== 1) return;
    var tag = el.tagName.toUpperCase(), v = null, n;
    if (tag === "OPTION") return opcao(el);
    if (tag === "TITLE" && el.namespaceURI !== "http://www.w3.org/1999/xhtml") return tituloSvg(el);
    if ((PULA.test(tag) && tag !== "TEXTAREA") || livre(el)) return;
    if (tag === "IMG") v = midiaFixa(el.currentSrc || el.getAttribute("src")) ? null : "m";
    else if (tag === "SVG") {
      var vb = (el.getAttribute("viewBox") || "").trim().split(/[\s,]+/), w = vb.length === 4 ? Math.max(+vb[2], +vb[3]) : parseFloat(el.getAttribute("width")) || 0;
      if (w > 64 || (vb.length !== 4 && !w && el.childElementCount > 2)) v = "m";   /* gráficos, mapas, códigos de barras; ícones não */
    } else {
      if (tag !== "TEXTAREA") for (n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && !fixo(n.nodeValue)) { v = "t"; break; }
      if (!v) {
        var st = el.getAttribute("style") || "";
        if (/(^|[;\s])(width|height|left|bottom|inset|flex-basis|stroke-dash\w+)\s*:\s*(calc\()?\d*\.?\d+%/.test(st) && !/width:\s*100%/.test(st) && !el.textContent.trim()) v = "m"; /* barras de gráfico */
        else if (/url\(/.test(st) && !midiaFixa((st.match(/url\(["']?(.*?)["']?\)/) || [])[1])) v = "m";
      }
    }
    marca(el, v);
    dica(el, "title");
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (!el.getAttribute("placeholder")) { el.setAttribute("data-bd-placeholder", ""); el.setAttribute("placeholder", " "); } /* campo vazio não borra */
      dica(el, "placeholder");
    }
    if (tag === "INPUT" && el.hasAttribute("list")) { el.setAttribute("data-bd-list", el.getAttribute("list")); el.removeAttribute("list"); }
  }
  /* balãozinho do navegador: não dá para borrar, então sai enquanto o modo estiver ligado */
  function dica(el, at) {
    var x = el.getAttribute(at); if (!x || x === "•••" || fixo(x)) return;
    el.setAttribute("data-bd-" + at, x);
    if (at === "title") el.removeAttribute(at); else el.setAttribute(at, "•••");
  }
  function opcao(o) {
    if (livre(o)) return;
    if (fixo(o.text)) { if (o.hasAttribute("data-bd-label")) { o.removeAttribute("label"); o.removeAttribute("data-bd-label"); } return; }
    if (!o.hasAttribute("data-bd-label")) o.setAttribute("data-bd-label", o.getAttribute("label") || "");
    if (o.getAttribute("label") !== "•••••") o.setAttribute("label", "•••••");
  }
  function tituloSvg(t) {
    var n = t.firstChild; if (!n || n.nodeType !== 3 || n.nodeValue === "•••" || fixo(t.textContent)) return;
    while (n.nextSibling && n.nextSibling.nodeType === 3) { guarda(n.nextSibling, ""); n = n.nextSibling; }
    guarda(t.firstChild, "•••");
  }
  function guarda(no, v) { avisos.push([no, no.nodeValue, v]); no.nodeValue = v; }
  function varre(r) {
    if (r.nodeType !== 1) return;
    avalia(r); var l = r.querySelectorAll("*"); for (var i = 0; i < l.length; i++) avalia(l[i]);
  }
  function desfaz() {
    document.querySelectorAll("[data-bd]").forEach(function (e) { e.removeAttribute("data-bd"); });
    ["title", "placeholder", "list", "label"].forEach(function (a) {
      document.querySelectorAll("[data-bd-" + a + "]").forEach(function (e) {
        var v = e.getAttribute("data-bd-" + a); e.removeAttribute("data-bd-" + a);
        if (v) e.setAttribute(a, v); else e.removeAttribute(a);
      });
    });
    avisos.forEach(function (x) { if (x[0].nodeValue === x[2]) x[0].nodeValue = x[1]; }); avisos = [];
  }
  function mudou(lista) {
    /* roda antes de o navegador pintar: o dado novo nunca aparece limpo */
    for (var i = 0; i < lista.length; i++) {
      var m = lista[i], j;
      if (m.type === "characterData") { if (m.target.parentElement) avalia(m.target.parentElement); }
      else if (m.type === "attributes") avalia(m.target);
      else { avalia(m.target); for (j = 0; j < m.addedNodes.length; j++) if (m.addedNodes[j].isConnected) varre(m.addedNodes[j]); }
    }
  }

  /* ---------- liga / desliga ---------- */
  var vez = 0;
  async function aplica() {
    var eu = ++vez;
    if (!ligado) {
      if (obs) { obs.disconnect(); obs = null; }
      raiz.removeAttribute("data-borrar"); desfaz(); pinta(); return;
    }
    raiz.setAttribute("data-borrar", pronto ? "1" : "abrindo"); pinta();
    if (!fixos) { if (document.readyState === "loading") await new Promise(function (r) { document.addEventListener("DOMContentLoaded", r, { once: true }); }); var s = await montaFixos(); fixos = fixos || s; }
    if (eu !== vez || !ligado) return;
    if (!obs) {
      obs = new MutationObserver(mudou);
      obs.observe(raiz, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["title", "placeholder", "src", "style", "viewBox", "label", "list", "data-bd"] });
    }
    if (document.body) varre(document.body);
    pronto = true; raiz.setAttribute("data-borrar", "1");
  }
  function pinta() { document.querySelectorAll("[data-borrar-botao]").forEach(function (b) { b.setAttribute("aria-pressed", String(ligado)); }); }
  function muda(v) {
    ligado = !!v;
    try { if (ligado) localStorage.setItem(CHAVE, "1"); else localStorage.removeItem(CHAVE); } catch (e) { /* vale só nesta página */ }
    aplica();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-borrar-botao]"); if (!b) return;
    e.preventDefault(); if (podeUsar) muda(!ligado);
  }, true);
  /* outras abas do mesmo painel acompanham */
  window.addEventListener("storage", function (e) { if (e.key === CHAVE || e.key === null) { ligado = e.key !== null && e.newValue === "1" && podeUsar !== false; aplica(); } });

  /* ---------- janelas do navegador (não dá para borrar: o texto é trocado) ---------- */
  function mascara(msg) {
    if (!ligado || msg == null) return msg;
    if (!fixos) return "•••";
    return String(msg).split("\n").map(function (lin) {
      var p = lin.replace(/["“”'`]/g, " ").split(/\s+/).filter(Boolean), out = [], i = 0, n, ok;
      while (i < p.length) {
        for (ok = 0, n = Math.min(40, p.length - i); n > 0; n--) { var t = p.slice(i, i + n).join(" "); if (fixo(t) || (n > 1 && fixo(t.replace(/[?.!,:(]+$/, "")))) { ok = n; break; } }
        if (ok) { out.push(p.slice(i, i + ok).join(" ")); i += ok; } else { if (out[out.length - 1] !== "•••") out.push("•••"); i++; }
      }
      return out.join(" ");
    }).join("\n");
  }
  ["alert", "confirm", "prompt"].forEach(function (k) {
    var nat = window[k]; if (typeof nat !== "function") return;
    window[k] = function (msg, val) { return k === "prompt" && !ligado ? nat.call(window, msg, val) : nat.call(window, mascara(msg)); };
  });
  if (typeof window.Notification === "function" && window.Proxy) {
    try {
      window.Notification = new Proxy(window.Notification, { construct: function (N, a) {
        return ligado ? new N("Nova notificação", Object.assign({}, a[1], { body: "" })) : new N(a[0], a[1]);
      } });
    } catch (e) { /* navegador não deixa trocar */ }
  }

  var OLHO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  window.BorrarDados = {
    html: '<span class="bd-off">' + OLHO + '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3 3.8M6.5 6.6C4 8.3 2.5 12 2.5 12S6 19 12 19a9.5 9.5 0 0 0 4.5-1.100M9.9 9.900a3 3 0 0 0 4.2 4.2"/></svg><span class="bd-t">Borrar dados</span></span>' +
      '<span class="bd-on">' + OLHO + '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg><span class="bd-t">Mostrar dados</span></span>',
    admin: function (v) {
      v = !!v; if (v === podeUsar) { pinta(); return; }
      podeUsar = v; if (!v && ligado) muda(false); else pinta();
    },
    get ligado() { return ligado; },
    alternar: function () { if (podeUsar) muda(!ligado); }
  };
  if (ligado) aplica();
})();
