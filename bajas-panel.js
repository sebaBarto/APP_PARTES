// Pedidos de baja del servicio en el panel (Administración → Bajas).
// Servidor: /api/datos?coleccion=bajas (lib/bajas.js) · Página del cliente: baja.html
(function () {
  const ESTADOS = { nueva: "Nueva", en_gestion: "En gestión", finalizada: "Finalizada", anulada: "Anulada" };
  const RETIROS = { "": "Sin definir", no: "No corresponde", coordinar: "A coordinar", hecho: "Hecho" };
  let lista = [], q = "", filtro = "abiertas", abierta = "";
  const raiz = () => document.getElementById("bajasRaizAdmin");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const cuando = (iso) => new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

  const css = document.createElement("style");
  css.textContent = `
.bjs { max-width: 900px; font-size: 16px; line-height: 1.45; }
.bjs .b-filtros { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.bjs .b-filtros button { width: auto; min-height: 44px; margin: 0; padding: 6px 14px; font: inherit; font-size: 15px; font-weight: 600; border: 1.5px solid #8A857A; border-radius: 6px; background: transparent; color: inherit; box-shadow: none; cursor: pointer; }
.bjs .b-filtros button[aria-pressed=true] { background: #191816; border-color: #191816; color: #FFC033; }
.bjs details { border-bottom: 1px solid #DDD8CC; }
.bjs summary { cursor: pointer; padding: 14px 4px; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; list-style: none; } .bjs summary::-webkit-details-marker { display: none; }
.bjs summary:focus-visible { outline: 3px solid #2E86DE; }
.bjs .b-sub { font-size: 14px; color: #5C5850; }
.bjs .b-est { font-size: 14px; font-weight: 600; padding: 2px 8px; border-radius: 4px; align-self: start; background: #DDD8CC; color: #45423B; } .bjs .b-est.nueva { background: #FFD9CE; color: #84240F; } .bjs .b-est.en_gestion { background: #FFE9B8; color: #5E4100; } .bjs .b-est.finalizada { background: #CDEBD6; color: #0F5127; }
.bjs .b-deuda { font-size: 14px; font-weight: 600; color: #84240F; } .bjs .b-aviso { background: #FFD9CE; color: #5F1808; padding: 12px 14px; border-radius: 6px; margin: 4px 4px 14px; }
.bjs dl { display: grid; grid-template-columns: minmax(110px, .3fr) 1fr; gap: 6px 12px; margin: 4px 4px 14px; } .bjs dt { color: #5C5850; } .bjs dd { margin: 0; overflow-wrap: anywhere; }
.bjs .b-form { padding: 0 4px 18px; } .bjs .b-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0 14px; }
.bjs label { display: block; font-size: 14px; font-weight: 600; margin: 10px 0 4px; }
.bjs .b-form button { width: auto; margin: 14px 0 0; }
.bjs .b-log { margin: 16px 0 0; padding: 0; list-style: none; font-size: 14px; color: #5C5850; } .bjs .b-log li { padding: 4px 0; overflow-wrap: anywhere; }
.bjs .b-err { color: #84240F; font-weight: 600; } .bjs .b-err:empty { display: none; }`;
  document.head.appendChild(css);

  async function pedir(cuerpo) {
    const r = await fetch("/api/datos?coleccion=bajas", { method: cuerpo ? "POST" : "GET", headers: { Authorization: "Bearer " + SERVICIOS_API_TOKEN, ...(cuerpo ? { "Content-Type": "application/json" } : {}) }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "No se pudo completar. Revisá la conexión y probá de nuevo.");
    return d;
  }
  function numerito() {
    const n = lista.filter((x) => x.estado === "nueva").length, b = document.getElementById("bajasTabBadge");
    b.textContent = n; b.classList.toggle("hidden", !n);
  }
  const opciones = (o, v) => Object.entries(o).map(([k, t]) => `<option value="${k}" ${k === (v || "") ? "selected" : ""}>${t}</option>`).join("");
  // Deuda según los Excel de estado de cuenta (ver lib/bajas.js). Es para cobrar: no frena la baja.
  const debe = (d) => !!d && (d.abono.estado === "debe" || d.servicios.estado === "debe");
  const plata = (n) => "$ " + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
  const fecha = (f) => (f ? f.slice(8, 10) + "/" + f.slice(5, 7) : "");
  function deudaTxt(d) {
    if (!d) return "No se puede saber: no puso N° de cliente. Buscalo a mano";
    const parte = (t, p) => `${t}: ${p.estado === "debe" ? "debe" + (p.saldo ? " " + plata(p.saldo) : "") : p.estado === "al_dia" ? "al día" : "sin datos"}${p.actualizado ? ` (Excel del ${fecha(p.actualizado)})` : ""}`;
    return parte("Abono", d.abono) + ". " + parte("Services y presupuestos", d.servicios);
  }
  function ficha(x) {
    const deudas = x.deuda || [], conDeuda = deudas.some(debe);
    const datos = [["Trámite", x.numero], ["Recibido", cuando(x.fecha)], ["Se factura hasta", x.ultima_txt], ["No facturar desde", x.no_se_emite_txt], ["Monitoreo hasta el", x.monitoreo_txt + (x.monitoreo_pedido ? " (lo pidió el cliente)" : "")], ["Baja de", x.alcance === "parte" ? "Solo una parte: " + x.parte : "Todo el servicio"], ...x.cuentas.map((c, i) => [x.cuentas.length > 1 ? `Dirección ${i + 1}` : "Dirección", c.domicilio + (c.numero_cliente ? ` (cliente N° ${c.numero_cliente})` : " (no puso N° de cliente)")]), ["Otras direcciones", x.varias ? "Tiene servicio en más de una. Dar de baja solo las de este pedido" : ""], ...deudas.map((d, i) => [deudas.length > 1 ? `Deuda dirección ${i + 1}` : "Deuda", deudaTxt(d)]), ["DNI o CUIT", x.doc], ["Teléfono", x.telefono], ["Mail", x.email], ["Motivo", x.motivo], ["Comentario", x.comentario], ["Aceptó", (x.aceptado || []).join(" ")]];
    return `<details data-id="${esc(x.id)}" ${abierta === x.id ? "open" : ""}><summary><b>${esc(x.nombre)}</b><span class="b-est ${esc(x.estado)}">${ESTADOS[x.estado] || esc(x.estado)}</span><span class="b-sub">${esc(x.numero)} · ${esc(cuando(x.fecha))} · se factura hasta ${esc(x.ultima_txt)}${x.cuentas.length > 1 ? ` · ${x.cuentas.length} direcciones` : ""}${x.retiro === "coordinar" ? " · retiro a coordinar" : ""}</span>${conDeuda ? '<span class="b-deuda">Figura con deuda</span>' : ""}</summary>
      ${conDeuda ? '<p class="b-aviso">Figura con deuda según el N° de cliente que escribió. Confirmá que sea él y contactalo para cobrar mientras tramitás la baja.</p>' : ""}
      <dl>${datos.filter((d) => d[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      <form class="b-form"><div class="b-2"><div><label for="e_${x.id}">Estado</label><select id="e_${x.id}" name="estado">${opciones(ESTADOS, x.estado)}</select></div><div><label for="r_${x.id}">Retiro de equipos o SIM</label><select id="r_${x.id}" name="retiro">${opciones(RETIROS, x.retiro)}</select></div></div>
        <label for="n_${x.id}">Nota interna</label><textarea id="n_${x.id}" name="nota" rows="2" maxlength="600">${esc(x.nota)}</textarea>
        <p class="b-err" role="alert"></p><button type="submit">Guardar</button>
        <ul class="b-log">${(x.historial || []).slice().reverse().map((h) => `<li>${esc(cuando(h.fecha))}${h.por ? " · " + esc(h.por) : ""}: ${esc(h.texto)}</li>`).join("")}</ul></form></details>`;
  }
  function filas() {
    const p = norm(q).split(/\s+/).filter(Boolean);
    const v = lista.filter((x) => (filtro === "todas" || (filtro === "abiertas" ? ["nueva", "en_gestion"].includes(x.estado) : x.estado === filtro)) && p.every((w) => norm([x.numero, x.nombre, ...x.cuentas.flatMap((c) => [c.domicilio, c.numero_cliente]), x.doc, x.telefono].join(" ")).includes(w)));
    if (v.length) return v.map(ficha).join("");
    return `<p>${lista.length ? "No hay pedidos con ese filtro." : "Todavía no hay pedidos de baja."}</p>`;
  }
  function pintar() {
    raiz().innerHTML = `<div class="bjs"><input type="search" id="bajasBuscar" placeholder="Buscar titular, domicilio, DNI o trámite" aria-label="Buscar" value="${esc(q)}">
      <div class="b-filtros">${[["abiertas", "Sin terminar"], ["finalizada", "Finalizadas"], ["anulada", "Anuladas"], ["todas", "Todas"]].map(([k, t]) => `<button type="button" data-f="${k}" aria-pressed="${filtro === k}">${t}</button>`).join("")}</div><div id="bajasFilas">${filas()}</div></div>`;
    const r = raiz();
    r.querySelector("#bajasBuscar").oninput = (e) => { q = e.target.value; r.querySelector("#bajasFilas").innerHTML = filas(); };
    r.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { filtro = b.dataset.f; pintar(); }; });
    r.onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, id = f.closest("details").dataset.id, boton = f.querySelector("button");
      boton.disabled = true; f.querySelector(".b-err").textContent = "";
      try {
        const d = await pedir({ accion: "actualizar_baja", id, estado: f.estado.value, retiro: f.retiro.value, nota: f.nota.value });
        lista = lista.map((x) => (x.id === id ? d.baja : x)); abierta = id;
        numerito(); pintar(); avisoAdmin("Baja guardada");
      } catch (e) { f.querySelector(".b-err").textContent = e.message; boton.disabled = false; }
    };
  }
  window.Bajas = {
    async contar() { try { lista = await pedir(); numerito(); } catch (e) { /* el numerito es un extra */ } },
    async mostrar() {
      if (!lista.length) raiz().innerHTML = "<p>Cargando…</p>";
      try { lista = await pedir(); numerito(); pintar(); } catch (e) { raiz().innerHTML = `<p class="status err">${esc(e.message)}</p>`; }
    },
  };
})();
