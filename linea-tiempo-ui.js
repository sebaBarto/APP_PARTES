// ============================================================
// LÍNEA DE TIEMPO DEL CLIENTE — dibujo (APP y panel)
//
// LineaTiempo.dibujar(contenedor, eventos, { incompletas })
// Los eventos vienen armados del servidor (/api/historial?tipo=linea_tiempo,
// ver lib/linea-tiempo.js). Cada uno es un punto en una línea vertical, de
// lo más nuevo a lo más viejo, agrupado por año; al tocarlo se abre una
// ventanita con el detalle. Arriba, filtros por tipo.
// Trae sus propios estilos: toma los colores de la APP si están y, si no
// (panel), usa colores claros por defecto.
// ============================================================
(function (raiz) {
  const TIPOS = {
    servicio: { ic: "🔧", color: "#2E86DE", plural: "Servicios" },
    bateria: { ic: "🔋", color: "#2E9E4F", plural: "Baterías" },
    instalacion: { ic: "🏗️", color: "#7B4B94", plural: "Instalaciones" },
    presupuesto: { ic: "📄", color: "#C9932E", plural: "Presupuestos" },
    solicitud: { ic: "📲", color: "#E4402C", plural: "Solicitudes" },
    sim: { ic: "📶", color: "#17A2A0", plural: "SIMs" },
    comodato: { ic: "📝", color: "#8B5E3C", plural: "Comodatos" },
    encuesta: { ic: "⭐", color: "#E0A100", plural: "Encuestas" },
    tarea: { ic: "✅", color: "#5C7A8A", plural: "Tareas" },
  };
  const ORDEN = Object.keys(TIPOS);
  const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const POR_TANDA = 15;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fechaCorta = (f) => { const [a, m, d] = String(f || "").split("-"); return d ? `${Number(d)} ${MESES[Number(m) - 1] || ""}` : ""; };
  const fechaLarga = (f) => { const [a, m, d] = String(f || "").split("-"); return d ? `${Number(d)} ${MESES[Number(m) - 1] || ""} ${a}` : ""; };
  const urlSegura = (u) => (/^https?:\/\//i.test(u) || /^\/api\//.test(u) ? u : "");

  function ponerEstilos() {
    if (document.getElementById("lt-estilos")) return;
    const st = document.createElement("style");
    st.id = "lt-estilos";
    st.textContent = `
.lt { --lt-texto: var(--sat-texto, #1d2530); --lt-tenue: var(--sat-tenue, #6B7680); --lt-borde: var(--sat-borde, #dde2e6); --lt-sup: var(--sat-sup2, #fff); --lt-fondo: var(--sat-sup, #f6f7f8); color: var(--lt-texto); }
.lt-filtros { display: flex; gap: 6px; overflow-x: auto; padding: 2px 0 10px; scrollbar-width: none; }
.lt-filtros::-webkit-scrollbar { display: none; }
.lt-chip { flex: none; display: inline-flex; align-items: center; gap: 5px; padding: 6px 11px; border-radius: 999px; border: 1px solid var(--lt-borde); background: var(--lt-sup); color: var(--lt-texto); font: inherit; font-size: 13px; cursor: pointer; white-space: nowrap; }
.lt-chip b { font-weight: 600; color: var(--lt-tenue); font-size: 12px; }
.lt-chip.activo { background: var(--lt-c); border-color: var(--lt-c); color: #fff; }
.lt-chip.activo[data-f=""] { background: var(--lt-texto); border-color: var(--lt-texto); color: var(--lt-fondo); }
.lt-chip.activo[data-f=""] b { color: inherit; opacity: .75; }
.lt-chip.activo b { color: rgba(255,255,255,.85); }
.lt-anio { position: relative; margin: 6px 0 4px 0; padding-left: 46px; font-size: 12px; font-weight: 700; letter-spacing: .08em; color: var(--lt-tenue); }
.lt-lista { position: relative; }
.lt-lista::before { content: ""; position: absolute; left: 17px; top: 6px; bottom: 6px; width: 2px; background: var(--lt-borde); border-radius: 2px; }
.lt-ev { position: relative; display: flex; gap: 10px; width: 100%; text-align: left; padding: 6px 0; background: none; border: 0; color: inherit; font: inherit; cursor: pointer; animation: lt-entra .28s ease both; }
.lt-punto { position: relative; z-index: 1; flex: none; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-size: 17px; background: var(--lt-sup); border: 2px solid var(--lt-c); box-shadow: 0 0 0 3px var(--lt-fondo); }
.lt-caja { flex: 1; min-width: 0; padding: 8px 11px; border-radius: 10px; background: var(--lt-sup); border: 1px solid var(--lt-borde); border-left: 3px solid var(--lt-c); transition: transform .12s ease, box-shadow .12s ease; }
.lt-ev:hover .lt-caja, .lt-ev:focus-visible .lt-caja { transform: translateX(2px); box-shadow: 0 4px 14px -8px rgba(0,0,0,.35); }
.lt-ev:focus-visible { outline: none; }
.lt-cab { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.lt-tipo { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--lt-c); }
.lt-fecha { margin-left: auto; font-size: 12px; color: var(--lt-tenue); white-space: nowrap; }
.lt-tit { font-weight: 600; font-size: 15px; margin-top: 1px; }
.lt-res { font-size: 13px; color: var(--lt-tenue); margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.lt-est { display: inline-block; margin-top: 4px; font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--lt-fondo); border: 1px solid var(--lt-borde); color: var(--lt-tenue); }
.lt-mas { display: block; margin: 8px 0 0 46px; padding: 8px 14px; border-radius: 8px; border: 1px dashed var(--lt-borde); background: none; color: var(--lt-texto); font: inherit; font-size: 14px; cursor: pointer; }
.lt-vacio, .lt-aviso { font-size: 14px; color: var(--lt-tenue); margin: 6px 0; }
.lt-aviso { font-size: 12px; }
@keyframes lt-entra { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
.lt-modal { position: fixed; inset: 0; z-index: 100001; display: flex; align-items: flex-end; justify-content: center; background: rgba(10,14,20,.55); animation: lt-fondo .18s ease; }
@media (min-width: 640px) { .lt-modal { align-items: center; } }
.lt-ventana { width: 100%; max-width: 520px; max-height: 86vh; overflow-y: auto; background: #fff; color: #1d2530; border-radius: 16px 16px 0 0; padding: 0 0 18px; animation: lt-sube .22s ease; box-shadow: 0 -10px 40px rgba(0,0,0,.3); }
@media (min-width: 640px) { .lt-ventana { border-radius: 16px; } }
.lt-v-cab { position: sticky; top: 0; display: flex; align-items: center; gap: 12px; padding: 16px 16px 12px; background: #fff; border-bottom: 3px solid var(--lt-c); }
.lt-v-cab .lt-punto { box-shadow: none; background: #fff; }
.lt-v-tit { flex: 1; min-width: 0; }
.lt-v-tit small { display: block; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--lt-c); }
.lt-v-tit b { display: block; font-size: 17px; line-height: 1.25; }
.lt-v-tit span { display: block; font-size: 13px; color: #6B7680; margin-top: 2px; }
.lt-cerrar { flex: none; width: 36px; height: 36px; border-radius: 50%; border: 0; background: #eef0f2; color: #1d2530; font-size: 20px; line-height: 1; cursor: pointer; }
.lt-det { margin: 12px 16px 0; display: grid; grid-template-columns: max-content 1fr; gap: 8px 14px; font-size: 14px; }
.lt-det dt { color: #6B7680; }
.lt-det dd { margin: 0; white-space: pre-wrap; word-break: break-word; }
.lt-fotos { display: flex; gap: 8px; flex-wrap: wrap; margin: 14px 16px 0; }
.lt-fotos a { display: block; width: 92px; height: 92px; border-radius: 10px; overflow: hidden; border: 1px solid #dde2e6; background: #f2f3f4; }
.lt-fotos img { width: 100%; height: 100%; object-fit: cover; display: block; }
.lt-links { display: flex; gap: 8px; flex-wrap: wrap; margin: 14px 16px 0; }
.lt-links a { padding: 9px 14px; border-radius: 8px; background: var(--lt-c); color: #fff; text-decoration: none; font-size: 14px; font-weight: 600; }
@keyframes lt-fondo { from { opacity: 0; } to { opacity: 1; } }
@keyframes lt-sube { from { transform: translateY(24px); opacity: .4; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .lt-ev, .lt-modal, .lt-ventana { animation: none; } .lt-caja { transition: none; } }
`;
    document.head.appendChild(st);
  }

  function abrirDetalle(e) {
    const t = TIPOS[e.tipo] || TIPOS.tarea;
    const previo = document.activeElement;
    const modal = document.createElement("div");
    modal.className = "lt-modal";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.style.setProperty("--lt-c", t.color);
    const cuando = [fechaLarga(e.fecha), e.hora ? e.hora + " h" : ""].filter(Boolean).join(" · ");
    modal.innerHTML = `<div class="lt-ventana">
      <div class="lt-v-cab"><span class="lt-punto">${t.ic}</span><div class="lt-v-tit"><small>${esc(e.etiqueta)}</small><b>${esc(e.titulo)}</b><span>${esc(cuando)}${e.estado ? " · " + esc(e.estado) : ""}</span></div><button type="button" class="lt-cerrar" aria-label="Cerrar">×</button></div>
      ${(e.detalle || []).length ? `<dl class="lt-det">${e.detalle.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : `<p class="lt-vacio" style="margin:12px 16px 0;">${esc(e.resumen || "Sin más datos.")}</p>`}
      ${(e.fotos || []).filter(urlSegura).length ? `<div class="lt-fotos">${e.fotos.filter(urlSegura).map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Foto del trabajo" loading="lazy"></a>`).join("")}</div>` : ""}
      ${(e.links || []).filter((l) => urlSegura(l.url)).length ? `<div class="lt-links">${e.links.filter((l) => urlSegura(l.url)).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.texto)}</a>`).join("")}</div>` : ""}
    </div>`;
    const cerrar = () => { modal.remove(); document.removeEventListener("keydown", tecla); if (previo && previo.focus) previo.focus(); };
    const tecla = (ev) => { if (ev.key === "Escape") cerrar(); };
    modal.addEventListener("click", (ev) => { if (ev.target === modal) cerrar(); });
    modal.querySelector(".lt-cerrar").addEventListener("click", cerrar);
    document.addEventListener("keydown", tecla);
    document.body.appendChild(modal);
    modal.querySelector(".lt-cerrar").focus();
  }

  function dibujar(cont, eventos, opciones) {
    ponerEstilos();
    const ops = opciones || {};
    const todos = Array.isArray(eventos) ? eventos : [];
    let filtro = "";
    let mostrados = POR_TANDA;
    cont.classList.add("lt");
    const pintar = () => {
      const lista = filtro ? todos.filter((e) => e.tipo === filtro) : todos;
      const cuenta = {};
      todos.forEach((e) => { cuenta[e.tipo] = (cuenta[e.tipo] || 0) + 1; });
      const tipos = ORDEN.filter((k) => cuenta[k]);
      const chips = todos.length && tipos.length > 1
        ? `<div class="lt-filtros" role="toolbar" aria-label="Filtrar por tipo"><button type="button" class="lt-chip${filtro ? "" : " activo"}" data-f="">Todo <b>${todos.length}</b></button>${tipos.map((k) => `<button type="button" class="lt-chip${filtro === k ? " activo" : ""}" data-f="${k}" style="--lt-c:${TIPOS[k].color}">${TIPOS[k].ic} ${TIPOS[k].plural} <b>${cuenta[k]}</b></button>`).join("")}</div>`
        : "";
      let anio = "";
      const items = lista.slice(0, mostrados).map((e, i) => {
        const t = TIPOS[e.tipo] || TIPOS.tarea;
        const a = String(e.fecha).slice(0, 4);
        const cabAnio = a !== anio ? `<div class="lt-anio">${esc(a)}</div>` : "";
        anio = a;
        return `${cabAnio}<button type="button" class="lt-ev" data-i="${i}" style="--lt-c:${t.color};animation-delay:${Math.min(i, 10) * 25}ms"><span class="lt-punto" aria-hidden="true">${t.ic}</span><span class="lt-caja"><span class="lt-cab"><span class="lt-tipo">${esc(e.etiqueta)}</span><span class="lt-fecha">${esc(fechaCorta(e.fecha))}</span></span><span class="lt-tit" style="display:block">${esc(e.titulo)}</span>${e.resumen ? `<span class="lt-res">${esc(e.resumen)}</span>` : ""}${e.quien || e.estado ? `<span class="lt-est">${esc([e.quien, e.estado].filter(Boolean).join(" · "))}</span>` : ""}</span></button>`;
      }).join("");
      const resto = lista.length - mostrados;
      cont.innerHTML = !todos.length
        ? '<p class="lt-vacio">Todavía no hay nada registrado de este cliente.</p>'
        : `${chips}<div class="lt-lista">${items}</div>${resto > 0 ? `<button type="button" class="lt-mas">Ver ${Math.min(resto, POR_TANDA)} más (quedan ${resto})</button>` : ""}`;
      if (ops.incompletas && ops.incompletas.length) cont.insertAdjacentHTML("beforeend", `<p class="lt-aviso">No se pudo leer: ${esc(ops.incompletas.join(", "))}. Puede faltar algún evento.</p>`);
      cont.querySelectorAll(".lt-chip").forEach((b) => b.addEventListener("click", () => { filtro = b.dataset.f; mostrados = POR_TANDA; pintar(); }));
      cont.querySelectorAll(".lt-ev").forEach((b) => b.addEventListener("click", () => abrirDetalle(lista[Number(b.dataset.i)])));
      const mas = cont.querySelector(".lt-mas");
      if (mas) mas.addEventListener("click", () => { mostrados += POR_TANDA; pintar(); });
    };
    pintar();
  }

  const api = { dibujar, abrirDetalle, TIPOS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.LineaTiempo = api;
})(typeof window !== "undefined" ? window : globalThis);
