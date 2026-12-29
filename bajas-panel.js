// Pedidos de baja del servicio en el panel (Administración → Bajas).
// Servidor: /api/datos?coleccion=bajas (lib/bajas.js) · Página del cliente: baja.html
(function () {
  const ESTADOS = { nueva: "Nueva", en_gestion: "En gestión", finalizada: "Finalizada", anulada: "Anulada" };
  const PASOS = { sistema: "Baja en sistema", s24: "Baja en S24", chip: "Baja del chip (SIM)", nube: "Baja de la app o la nube", retiro: "Retiro de equipos" };
  const CORTAN = ["s24", "chip", "nube"]; // si se hacen antes de tiempo, el cliente se queda sin monitoreo
  let lista = [], q = "", filtro = "abiertas", abierta = "", periodo = 3;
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
.bjs .b-cuenta { border: 1px solid #DDD8CC; border-radius: 8px; padding: 14px; margin: 4px 4px 14px; } .bjs .b-cuenta h3 { margin: 0; font-size: 17px; } .bjs .b-cuenta p { margin: 6px 0; } .bjs .b-prop { font-weight: 600; }
.bjs .b-cand { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid #DDD8CC; } .bjs .b-cand > span { min-width: 0; overflow-wrap: anywhere; } .bjs .b-cand.b-ok { background: #CDEBD6; color: #0F5127; border: 0; border-radius: 6px; padding: 10px 12px; } .bjs .b-ok .b-sub { color: inherit; }
.bjs .b-cuenta button { width: auto; flex: none; min-height: 44px; margin: 0; padding: 8px 14px; font: inherit; font-weight: 600; border: 1.5px solid #191816; border-radius: 6px; background: #fff; color: #191816; box-shadow: none; cursor: pointer; } .bjs .b-cuenta button.b-si { background: #191816; color: #FFC033; } .bjs .b-cuenta button:disabled { opacity: .55; }
.bjs .b-mano { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; border-top: 1px solid #DDD8CC; padding-top: 10px; } .bjs .b-mano label { margin: 0; } .bjs .b-mano input { width: 110px; min-height: 44px; margin: 0; }
.bjs .b-llamar { background: #FFE9B8; color: #4A3300; }
.bjs .b-pasos { list-style: none; margin: 12px 0 0; padding: 0; border-top: 1px solid #DDD8CC; } .bjs .b-pasos li { display: flex; align-items: center; justify-content: space-between; gap: 10px; border-bottom: 1px solid #DDD8CC; min-height: 54px; } .bjs .b-pasos li:last-child { border-bottom: 0; }
.bjs .b-pasos label { display: flex; align-items: center; gap: 12px; flex: 1; min-height: 48px; margin: 0; font-size: 16px; cursor: pointer; } .bjs .b-pasos input { width: 24px; height: 24px; flex: none; margin: 0; accent-color: #17703A; } .bjs .b-pasos small { display: block; font-size: 14px; font-weight: 400; color: #5C5850; }
.bjs .b-pasos .hecho label { color: #0F5127; } .bjs .b-pasos .no label { color: #5C5850; } .bjs .b-pasos button { border: 0; background: none; color: inherit; text-decoration: underline; text-underline-offset: 3px; font-size: 14px; padding: 8px; }
.bjs h3 { margin: 22px 0 8px; font-size: 17px; } .bjs .b-total { font-size: 18px; } .bjs .b-total b { font-size: 28px; }
.bjs .b-barras { list-style: none; margin: 0; padding: 0; } .bjs .b-barras li { display: grid; grid-template-columns: minmax(120px, 230px) 1fr 34px; align-items: center; gap: 12px; padding: 5px 0; } .bjs .b-barras li i { display: block; height: 18px; background: #FFC033; border-radius: 0 4px 4px 0; } .bjs .b-barras b { text-align: right; }
.bjs .b-coment { margin: 0; padding: 0 0 0 18px; } .bjs .b-coment li { padding: 4px 0; overflow-wrap: anywhere; }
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
    if (!d) return "se va a ver cuando confirmes el N° de cliente";
    const parte = (t, p) => `${t}: ${p.estado === "debe" ? "debe" + (p.saldo ? " " + plata(p.saldo) : "") : p.estado === "al_dia" ? "al día" : "sin datos"}${p.actualizado ? ` (Excel del ${fecha(p.actualizado)})` : ""}`;
    return parte("Abono", d.abono) + ". " + parte("Services y presupuestos", d.servicios);
  }
  // De qué cliente es cada dirección (ver lib/buscar-numero.js): lo propone el sistema y lo confirma la oficina.
  const ESTADO_NUM = { dudoso: "No es seguro. Elegí cuál es", no_corresponde: "⚠️ El N° que escribió es de otro cliente", no_existe: "⚠️ El N° que escribió no está en el listado", no_encontrado: "No encontré a nadie con ese nombre y dirección. Buscalo a mano", sin_listado: "No se pudo leer el listado de clientes. Probá de nuevo en un rato" };
  function cuenta(x, i) {
    const c = x.cuentas[i], k = (x.cruce || [])[i], d = (x.deuda || [])[i];
    const uno = (r, prim) => `<div class="b-cand"><span><b>N° ${esc(r.numero_cliente)}</b> · ${esc(r.nombre)}<br><span class="b-sub">${esc(r.direccion)}. Coincide: ${esc(r.porque)}</span></span><button type="button" data-num="${esc(r.numero_cliente)}" data-i="${i}" class="${prim ? "b-si" : ""}">Es este</button></div>`;
    let cuerpo = "";
    if (c.confirmado) cuerpo = `<div class="b-cand b-ok"><span><b>✓ Cliente N° ${esc(c.confirmado.numero_cliente)}</b> · ${esc(c.confirmado.nombre)}<br><span class="b-sub">${esc(c.confirmado.direccion)}. Lo confirmó ${esc(c.confirmado.por)}</span></span><button type="button" data-num="" data-i="${i}">Cambiar</button></div>`;
    else if (k) {
      const otros = (k.candidatos || []).map((r) => (k.estado === "no_corresponde" || k.estado === "no_existe" || r.porque ? uno(r) : "")).join("");
      cuerpo = (k.estado === "coincide" ? `<p class="b-prop">Propuesto: confirmalo antes de dar la baja</p>${uno(k.cliente, true)}` : `<p class="b-prop">${ESTADO_NUM[k.estado] || ""}</p>${otros}`)
        + `<div class="b-mano"><label for="m_${x.id}_${i}">Otro N° de cliente</label><input id="m_${x.id}_${i}" maxlength="12"><button type="button" data-mano="${i}">Confirmar este N°</button></div>`;
    }
    return `<section class="b-cuenta"><h3>${x.cuentas.length > 1 ? `Dirección ${i + 1}: ` : ""}${esc(c.domicilio)}</h3><p class="b-sub">${c.numero_cliente ? `N° que escribió el cliente: ${esc(c.numero_cliente)}` : "El cliente no puso su N°"}</p>${cuerpo}${c.confirmado || k ? `<p><b>Deuda:</b> ${esc(deudaTxt(d))}</p>` : ""}${pasos(x, i)}</section>`;
  }
  const cerrada = (x) => x.estado === "finalizada" || x.estado === "anulada";
  const cuantos = (x) => { const t = x.cuentas.length * Object.keys(PASOS).length; return [x.cuentas.reduce((n, c) => n + Object.keys(PASOS).filter((k) => c.pasos && c.pasos[k]).length, 0), t]; };
  function pasos(x, i) {
    return `<ul class="b-pasos">${Object.entries(PASOS).map(([k, t]) => {
      const p = (x.cuentas[i].pasos || {})[k], v = p ? p.valor : "", no = cerrada(x) ? "disabled" : "";
      return `<li class="${v}"><label><input type="checkbox" data-paso="${k}" data-i="${i}" ${v === "hecho" ? "checked" : ""} ${v === "no" ? "disabled" : no}><span>${t}${p ? `<small>${v === "no" ? "No corresponde. " : ""}${esc(p.por)}, ${esc(cuando(p.fecha))}</small>` : ""}</span></label>${v === "hecho" ? "" : `<button type="button" data-nocorr="${k}" data-i="${i}" ${no}>${v === "no" ? "Sí corresponde" : "No corresponde"}</button>`}</li>`;
    }).join("")}</ul>`;
  }
  function ficha(x) {
    const deudas = x.deuda || [], conDeuda = deudas.some(debe);
    const datos = [["Trámite", x.numero], ["Recibido", cuando(x.fecha)], ["Se factura hasta", x.ultima_txt], ["No facturar desde", x.no_se_emite_txt], ["Monitoreo hasta el", x.monitoreo_txt + (x.monitoreo_pedido ? " (lo pidió el cliente)" : "")], ["Baja de", x.alcance === "parte" ? "Solo una parte: " + x.parte : "Todo el servicio"], ["Otras direcciones", x.varias ? "Tiene servicio en más de una. Dar de baja solo las de este pedido" : ""], ["DNI o CUIT", x.doc], ["Teléfono", x.telefono], ["Mail", x.email], ["Motivo", x.motivo], ["Comentario", x.comentario], ["Aceptó", (x.aceptado || []).join(" ")]];
    return `<details data-id="${esc(x.id)}" ${abierta === x.id ? "open" : ""}><summary><b>${esc(x.nombre)}</b><span class="b-est ${esc(x.estado)}">${ESTADOS[x.estado] || esc(x.estado)}</span><span class="b-sub">${esc(x.numero)} · ${esc(cuando(x.fecha))} · se factura hasta ${esc(x.ultima_txt)}${x.cuentas.length > 1 ? ` · ${x.cuentas.length} direcciones` : ""}${x.estado === "anulada" ? "" : ` · ${cuantos(x)[0]} de ${cuantos(x)[1]} pasos`}</span>${conDeuda || (x.llamar && !cerrada(x)) ? `<span class="b-deuda">${[conDeuda ? "Figura con deuda" : "", x.llamar && !cerrada(x) ? "Conviene llamar" : ""].filter(Boolean).join(" · ")}</span>` : ""}</summary>
      ${x.llamar && !cerrada(x) ? `<p class="b-aviso b-llamar">Se va por: ${esc(x.motivo)}. Conviene llamarlo al ${esc(x.telefono)}. La baja sigue su curso aunque no atienda.</p>` : ""}
      ${conDeuda ? `<p class="b-aviso">Figura con deuda. Contactalo para cobrar mientras tramitás la baja.${x.cuentas.some((c, i) => debe(deudas[i]) && !c.confirmado) ? " Antes confirmá que el N° de cliente sea el correcto." : ""}</p>` : ""}
      ${x.cuentas.map((c, i) => cuenta(x, i)).join("")}
      <dl>${datos.filter((d) => d[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}</dl>
      <form class="b-form"><label for="e_${x.id}">Estado</label><select id="e_${x.id}" name="estado">${opciones(ESTADOS, x.estado)}</select>
        <label for="n_${x.id}">Nota interna</label><textarea id="n_${x.id}" name="nota" rows="2" maxlength="600">${esc(x.nota)}</textarea>
        <p class="b-err" role="alert"></p><button type="submit">Guardar</button>
        ${x.estado === "finalizada" ? (x.mails && x.mails.final ? `<p>✓ Mail final enviado a ${esc(x.email)}</p>` : `<p><b>El mail final no salió.</b></p><button type="button" data-mailfinal>Mandar el mail final</button>`) : ""}
        <ul class="b-log">${(x.historial || []).slice().reverse().map((h) => `<li>${esc(cuando(h.fecha))}${h.por ? " · " + esc(h.por) : ""}: ${esc(h.texto)}</li>`).join("")}</ul></form></details>`;
  }
  function filas() {
    const p = norm(q).split(/\s+/).filter(Boolean);
    const v = lista.filter((x) => (filtro === "todas" || (filtro === "abiertas" ? ["nueva", "en_gestion"].includes(x.estado) : x.estado === filtro)) && p.every((w) => norm([x.numero, x.nombre, ...x.cuentas.flatMap((c) => [c.domicilio, c.numero_cliente, c.confirmado && c.confirmado.numero_cliente]), x.doc, x.telefono].join(" ")).includes(w)));
    if (v.length) return v.map(ficha).join("");
    return `<p>${lista.length ? "No hay pedidos con ese filtro." : "Todavía no hay pedidos de baja."}</p>`;
  }
  // Cuántas y por qué. No cuenta las anuladas.
  function resumen() {
    const mes = (iso) => new Date(Date.parse(iso) - 3 * 3600e3).toISOString().slice(0, 7), hoy = mes(new Date().toISOString());
    const meses = Array.from({ length: 12 }, (_, i) => { const d = new Date(hoy + "-15T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); });
    const nom = (m) => new Date(m + "-15T00:00:00Z").toLocaleDateString("es-AR", { month: "long", year: "numeric", timeZone: "UTC" });
    const v = lista.filter((x) => x.estado !== "anulada" && meses.slice(0, periodo).includes(mes(x.fecha)));
    const porMotivo = Object.entries(v.reduce((o, x) => { const k = x.motivo || "No lo dijo"; o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]);
    const barra = (t, n, max) => `<li><span>${esc(t)}</span><i style="width:${Math.round((n / max) * 100)}%"></i><b>${n}</b></li>`;
    const dirs = v.reduce((n, x) => n + x.cuentas.length, 0), porMes = meses.slice(0, periodo).map((m) => [m, v.filter((x) => mes(x.fecha) === m).length]), maxMes = Math.max(1, ...porMes.map((m) => m[1]));
    const comentarios = v.filter((x) => x.comentario);
    return `<div class="b-filtros">${[[1, "Este mes"], [3, "3 meses"], [12, "12 meses"]].map(([n, t]) => `<button type="button" data-per="${n}" aria-pressed="${periodo === n}">${t}</button>`).join("")}</div>
      <p class="b-total"><b>${v.length}</b> ${v.length === 1 ? "pedido" : "pedidos"} de baja, ${dirs} ${dirs === 1 ? "dirección" : "direcciones"}</p>
      ${v.length ? `<h3>Por qué se van</h3><ul class="b-barras">${porMotivo.map(([t, n]) => barra(t, n, porMotivo[0][1])).join("")}</ul>${periodo > 1 ? `<h3>Por mes</h3><ul class="b-barras">${porMes.map(([m, n]) => barra(nom(m), n, maxMes)).join("")}</ul>` : ""}${comentarios.length ? `<h3>Qué comentaron</h3><ul class="b-coment">${comentarios.slice(0, 30).map((x) => `<li>«${esc(x.comentario)}»<span class="b-sub"> ${esc(x.nombre)}${x.motivo ? ", " + esc(x.motivo) : ""}</span></li>`).join("")}</ul>` : ""}` : "<p>No hubo pedidos en ese período.</p>"}`;
  }
  function pintar() {
    raiz().innerHTML = `<div class="bjs"><input type="search" id="bajasBuscar" placeholder="Buscar titular, domicilio, DNI o trámite" aria-label="Buscar" value="${esc(q)}">
      <div class="b-filtros">${[["abiertas", "Sin terminar"], ["finalizada", "Finalizadas"], ["anulada", "Anuladas"], ["todas", "Todas"], ["resumen", "Resumen"]].map(([k, t]) => `<button type="button" data-f="${k}" aria-pressed="${filtro === k}">${t}</button>`).join("")}</div><div id="bajasFilas">${filtro === "resumen" ? resumen() : filas()}</div></div>`;
    const r = raiz();
    r.querySelector("#bajasBuscar").hidden = filtro === "resumen";
    r.querySelectorAll("[data-per]").forEach((b) => { b.onclick = () => { periodo = Number(b.dataset.per); pintar(); }; });
    r.querySelector("#bajasBuscar").oninput = (e) => { q = e.target.value; r.querySelector("#bajasFilas").innerHTML = filas(); };
    r.querySelectorAll("[data-f]").forEach((b) => { b.onclick = () => { filtro = b.dataset.f; pintar(); }; });
    // Guarda un cambio de la ficha sin perder lo que se estaba escribiendo abajo.
    const cambiar = async (det, cuerpo, aviso) => {
      const id = det.dataset.id, f = det.querySelector("form"), inicial = lista.find((x) => x.id === id), eligio = f.estado.value !== inicial.estado ? f.estado.value : "", nota = f.nota.value, alto = scrollY;
      const d = await pedir({ ...cuerpo, id });
      lista = lista.map((x) => (x.id === id ? d.baja : x)); abierta = id; numerito(); pintar();
      const g = r.querySelector(`details[data-id="${id}"] form`); if (g) { g.nota.value = nota; if (eligio) g.estado.value = eligio; }
      scrollTo(0, alto); avisoAdmin(aviso);
    };
    const paso = async (el, k, valor) => {
      const det = el.closest("details"), x = lista.find((y) => y.id === det.dataset.id), hoy = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
      el.disabled = true;
      try {
        if (valor === "hecho" && CORTAN.includes(k) && x.monitoreo_hasta && hoy <= x.monitoreo_hasta && !(await confirmarAdmin(`Este cliente tiene monitoreo hasta el ${x.monitoreo_txt}. Si se corta antes, se queda sin servicio.\n¿«${PASOS[k]}» quedó pedida para después de esa fecha?`))) { pintar(); return; }
        await cambiar(det, { accion: "paso_baja", cuenta: Number(el.dataset.i), paso: k, valor }, valor === "hecho" ? `${PASOS[k]}: hecho` : valor === "no" ? `${PASOS[k]}: no corresponde` : `${PASOS[k]}: pendiente`);
      } catch (e) { avisoAdmin(e.message, "error"); pintar(); }
    };
    r.onchange = (ev) => { const c = ev.target.closest("[data-paso]"); if (c) paso(c, c.dataset.paso, c.checked ? "hecho" : ""); };
    r.onclick = async (ev) => {
      const nc = ev.target.closest("[data-nocorr]"); if (nc) return paso(nc, nc.dataset.nocorr, nc.textContent === "No corresponde" ? "no" : "");
      const mf = ev.target.closest("[data-mailfinal]"); if (mf) { mf.disabled = true; try { await cambiar(mf.closest("details"), { accion: "mail_final_baja" }, "Listo: fijate abajo si salió"); } catch (e) { avisoAdmin(e.message, "error"); mf.disabled = false; } return; }
      const b = ev.target.closest("[data-num], [data-mano]"); if (!b) return;
      const det = b.closest("details"), id = det.dataset.id, mano = b.dataset.mano !== undefined, i = Number(mano ? b.dataset.mano : b.dataset.i);
      const num = mano ? det.querySelector(`#m_${id}_${i}`).value.trim() : b.dataset.num;
      if (mano && !num) { det.querySelector(`#m_${id}_${i}`).focus(); return; }
      b.disabled = true;
      try {
        const d = await pedir({ accion: "confirmar_numero_baja", id, cuenta: i, numero_cliente: num });
        // Lo que estaba escribiendo abajo (estado, retiro, nota) no se pierde.
        const f = det.querySelector("form"), antes = [f.estado.value, f.nota.value];
        lista = lista.map((x) => (x.id === id ? d.baja : x)); abierta = id; pintar();
        const g = r.querySelector(`details[data-id="${id}"] form`); if (g) [g.estado.value, g.nota.value] = antes;
        avisoAdmin(num ? "N° de cliente confirmado" : "Confirmación deshecha");
      } catch (e) { avisoAdmin(e.message, "error"); b.disabled = false; }
    };
    r.onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, id = f.closest("details").dataset.id, boton = f.querySelector("button");
      const x = lista.find((y) => y.id === id);
      if (f.estado.value === "finalizada" && x.estado !== "finalizada" && !(x.mails && x.mails.final) && cuantos(x)[0] === cuantos(x)[1] && !(await confirmarAdmin(`¿Finalizar la baja de ${x.nombre}?\nSe le manda un mail a ${x.email} avisando que la baja está hecha.`))) return;
      boton.disabled = true; f.querySelector(".b-err").textContent = "";
      try {
        const d = await pedir({ accion: "actualizar_baja", id, estado: f.estado.value, nota: f.nota.value });
        lista = lista.map((x) => (x.id === id ? d.baja : x)); abierta = id;
        numerito(); pintar(); avisoAdmin(d.mail === true ? "Baja finalizada. Mail enviado al cliente" : d.mail === false ? "Baja finalizada, pero el mail no salió" : "Baja guardada", d.mail === false ? "error" : undefined);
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
