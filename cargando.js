// Aviso animado "Guardando…" para toda la APP y el admin.
// Cuando algo que pidió la persona (un clic o un Enter) tarda más de un momento,
// aparece abajo un cartelito con un post-it que gira y su chinche, y el botón que
// tocó queda con una ruedita. Lo que la APP hace sola en segundo plano (sincronizar,
// refrescar listas) no muestra nada, para no molestar.
// El tablero de Tareas usa SatCargando.ocupado() con sus propios textos.
(function () {
  if (window.SatCargando) return;
  const ESPERA_MS = 380; // si tarda menos, no se muestra nada (no parpadea)
  const MINIMO_MS = 550; // si se muestra, queda al menos esto
  const VENTANA_CLIC_MS = 1500; // un pedido cuenta como "del usuario" si sale hasta 1,5 s después del clic

  let ultimoGesto = 0, ultimoBoton = null;
  const marcarGesto = (e) => {
    ultimoGesto = Date.now();
    const b = e.target && e.target.closest && e.target.closest("button, .btn, [role=button], input[type=submit]");
    ultimoBoton = b || null;
  };
  document.addEventListener("click", marcarGesto, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter") marcarGesto({ target: document.activeElement }); }, true);
  document.addEventListener("submit", (e) => { ultimoGesto = Date.now(); ultimoBoton = e.submitter || ultimoBoton; }, true);

  // Después de un "¿Seguro?" (confirm) el pedido sale más tarde: cuenta igual como del usuario.
  ["confirm", "prompt"].forEach((fn) => {
    const orig = window[fn]; if (typeof orig !== "function") return;
    window[fn] = function () { const b = ultimoBoton; const r = orig.apply(window, arguments); ultimoGesto = Date.now(); ultimoBoton = b; return r; };
  });

  // ---------- estilos (van acá para que el archivo sea independiente) ----------
  const css = `
.sat-oc{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom,0px));z-index:2147483000;display:flex;align-items:center;gap:12px;
  padding:10px 18px 10px 12px;border-radius:999px;background:linear-gradient(180deg,#FFFFFF,#F4F2EC);color:#2A2823;
  font:650 14px/1.2 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;border:1px solid #E2DED3;
  box-shadow:0 1px 0 #fff inset,0 2px 4px rgba(16,24,32,.12),0 14px 30px -10px rgba(16,24,32,.38);
  transform:translateX(-50%);animation:sat-oc-entra 260ms cubic-bezier(.2,.9,.3,1.3) both;pointer-events:none;max-width:90vw}
.sat-oc.noche{background:linear-gradient(180deg,#2E2C28,#24231F);color:#F2EFE6;border-color:#3A3833;box-shadow:0 14px 30px -10px rgba(0,0,0,.7)}
.sat-oc.sale{animation:sat-oc-sale 240ms ease-in both}
@keyframes sat-oc-entra{from{opacity:0;transform:translate(-50%,14px) scale(.92)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
@keyframes sat-oc-sale{to{opacity:0;transform:translate(-50%,10px) scale(.95)}}
.sat-oc-nota{position:relative;width:30px;height:30px;flex:0 0 30px;perspective:120px}
.sat-oc-nota::before{content:"";position:absolute;inset:3px 2px 1px;border-radius:2px;
  background:linear-gradient(135deg,#FFF3A8 0%,#FFE66B 70%,#E9C944 72%,#D9B52A 100%);box-shadow:0 2px 3px rgba(60,40,0,.3);
  clip-path:polygon(0 0,100% 0,100% 72%,72% 100%,0 100%);animation:sat-oc-gira 1.4s cubic-bezier(.45,.05,.55,.95) infinite;transform-origin:50% 0}
.sat-oc-pin{position:absolute;left:50%;top:-1px;width:10px;height:10px;margin-left:-5px;border-radius:50%;z-index:2;
  background:radial-gradient(circle at 35% 30%,#FF8A80,#E53935 55%,#9E1E1A);box-shadow:0 2px 2px rgba(0,0,0,.35);animation:sat-oc-pin 1.4s ease-in-out infinite}
@keyframes sat-oc-gira{0%{transform:rotateY(0) rotateZ(-6deg)}50%{transform:rotateY(180deg) rotateZ(6deg)}100%{transform:rotateY(360deg) rotateZ(-6deg)}}
@keyframes sat-oc-pin{0%,100%{transform:translateY(0) scale(1)}45%{transform:translateY(-3px) scale(1.08)}55%{transform:translateY(1px) scale(.95)}}
.sat-oc-t{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sat-oc-pts{display:inline-flex;gap:3px;margin-left:-6px}
.sat-oc-pts i{width:4px;height:4px;border-radius:50%;background:#B08A12;animation:sat-oc-pt 1s ease-in-out infinite}
.sat-oc-pts i:nth-child(2){animation-delay:.15s}.sat-oc-pts i:nth-child(3){animation-delay:.3s}
@keyframes sat-oc-pt{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}
.sat-cargando{color:transparent!important;pointer-events:none!important;cursor:progress!important}
.sat-cargando>*{visibility:hidden}
.sat-cargando::after{content:"";position:absolute;left:50%;top:50%;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;
  border:2.5px solid color-mix(in srgb,var(--sat-spc,#888) 30%,transparent);border-top-color:var(--sat-spc,#888);animation:sat-rueda .7s linear infinite}
@keyframes sat-rueda{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.sat-oc-nota::before,.sat-oc-pin,.sat-oc-pts i{animation-duration:2.8s}}`;
  const st = document.createElement("style"); st.id = "satCargandoCss"; st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  // ---------- el cartelito ----------
  let ocupados = [], el = null, timer = null, desde = 0, sale = null;
  function esNoche() {
    const fondo = getComputedStyle(document.body || document.documentElement).backgroundColor || "";
    const m = fondo.match(/\d+(\.\d+)?/g); if (!m || m.length < 3) return false;
    const [r, g, b] = m.map(Number); return (r * 299 + g * 587 + b * 114) / 1000 < 90;
  }
  function pintar() {
    if (ocupados.length) {
      clearTimeout(sale); sale = null;
      const txt = ocupados[ocupados.length - 1].texto;
      if (el) { el.classList.remove("sale"); el.querySelector(".sat-oc-t").textContent = txt; return; }
      if (!timer) timer = setTimeout(() => {
        timer = null; if (!ocupados.length || el || !document.body) return;
        el = document.createElement("div"); el.className = "sat-oc" + (esNoche() ? " noche" : "");
        el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
        el.innerHTML = '<span class="sat-oc-nota"><span class="sat-oc-pin"></span></span><span class="sat-oc-t"></span><span class="sat-oc-pts"><i></i><i></i><i></i></span>';
        el.querySelector(".sat-oc-t").textContent = ocupados[ocupados.length - 1].texto;
        document.body.appendChild(el); desde = Date.now();
      }, ESPERA_MS);
      return;
    }
    clearTimeout(timer); timer = null;
    if (!el || sale) return;
    sale = setTimeout(() => {
      sale = null; if (ocupados.length || !el) return;
      const x = el; el = null; x.classList.add("sale"); setTimeout(() => x.remove(), 260);
    }, Math.max(0, MINIMO_MS - (Date.now() - desde)));
  }
  function botonOcupado(b, on) {
    if (!b || !b.isConnected) return;
    if (on) {
      try {
        const cs = getComputedStyle(b); b.style.setProperty("--sat-spc", cs.color);
        if (cs.position === "static") { b.style.position = "relative"; b.dataset.satPos = "1"; }
      } catch (e) { /* nada */ }
      b.classList.add("sat-cargando"); b.setAttribute("aria-busy", "true");
    } else {
      b.classList.remove("sat-cargando"); b.removeAttribute("aria-busy");
      if (b.dataset.satPos) { b.style.position = ""; delete b.dataset.satPos; }
    }
  }
  // Muestra el aviso mientras dure la promesa. boton: el que queda con ruedita (opcional).
  function ocupado(promesa, texto, boton) {
    const it = { texto: texto || "Guardando" }; ocupados.push(it); pintar();
    let b = boton;
    if (b === undefined) { b = ultimoBoton && Date.now() - ultimoGesto < VENTANA_CLIC_MS ? ultimoBoton : null; }
    ultimoBoton = null;
    const tb = b ? setTimeout(() => botonOcupado(b, true), ESPERA_MS) : null;
    const fin = () => { clearTimeout(tb); ocupados = ocupados.filter((x) => x !== it); pintar(); if (b) botonOcupado(b, false); };
    Promise.resolve(promesa).then(fin, fin);
    return promesa;
  }

  // ---------- se engancha a fetch ----------
  const fetchOriginal = window.fetch.bind(window);
  function textoPara(url, metodo) {
    if (/\/api\/foto/.test(url)) return metodo === "DELETE" ? "Borrando la foto" : "Subiendo";
    if (/\/api\/geocode/.test(url)) return "Buscando la dirección";
    if (/\/api\/planos/.test(url)) return metodo === "GET" ? "Abriendo el plano" : "Guardando el plano";
    if (metodo === "DELETE") return "Borrando";
    if (metodo === "GET") return "Cargando";
    return "Guardando";
  }
  window.fetch = function (input, init) {
    const p = fetchOriginal(input, init);
    try {
      if (init && init.sinIndicador) return p;
      const url = typeof input === "string" ? input : (input && input.url) || "";
      if (!/^\/api\/|\/api\//.test(url) || /\/api\/(push|log|ping)/.test(url)) return p;
      const metodo = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
      // Solo lo que pidió la persona: lo que sale enseguida de un clic o un Enter.
      if (Date.now() - ultimoGesto > VENTANA_CLIC_MS) return p;
      ocupado(p, textoPara(url, metodo), metodo === "GET" ? null : undefined);
    } catch (e) { /* nunca frena el pedido */ }
    return p;
  };

  window.SatCargando = { ocupado, botonOcupado };
})();
