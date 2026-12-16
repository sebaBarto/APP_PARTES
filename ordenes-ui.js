// Órdenes a firmar: pantalla de la oficina. La misma sirve en la APP (tile) y en el
// panel de administración (sección «Órdenes a firmar»): se monta en un contenedor.
// Servidor: /api/datos?coleccion=ordenes (lib/ordenes.js) · Documento: orden-doc.js
//
//   Ordenes.montar(elemento)          arma la pantalla
//   Ordenes.mostrar()                 trae la lista y la muestra
//   Ordenes.nuevaDesde(datos)         abre una orden nueva con datos cargados (Presupuesto express)
//   Ordenes.volver()                  false si ya estaba en la lista
//   Ordenes.alContar = (n) => {}      cuántas esperan algo (para el numerito)
(function () {
  const D = window.OrdenDoc, esc = D.esc;
  const API = "/api/datos?coleccion=ordenes", BORRADOR = "orden_a_firmar_borrador";
  const ESTADOS = { pendiente: "Espera firma", firmada: "Firmada", cambio: "Pide cambio", vencida: "Vencida", anulada: "Anulada" };
  let raiz = null, lista = [], vista = "lista", actual = null, o = null, corrigiendo = null, clave = "", filtro = "", q = "", clientes = null, ocupado = false;

  const css = document.createElement("style");
  css.textContent = `
.ord { max-width: 1100px; font-size: 16px; line-height: 1.45; }
.ord h2 { font-size: 22px; line-height: 1.15; margin: 0 0 4px; color: inherit; }
.ord h3 { font-size: 17px; margin: 26px 0 8px; color: inherit; }
.ord p { margin: 6px 0; }
.ord .o-sub { font-size: 14px; opacity: .78; }
.ord button.o-b { font: inherit; font-weight: 700; width: auto; min-height: 46px; margin: 0; padding: 10px 18px; border: 1.5px solid #FFC033; border-radius: 6px; background: #FFC033; color: #191816; cursor: pointer; box-shadow: none; }
.ord a.o-b { display: inline-flex; align-items: center; justify-content: center; font-weight: 700; min-height: 46px; padding: 10px 18px; border-radius: 6px; background: #FFC033; color: #191816; text-decoration: none; }
.ord button.o-s { background: transparent; color: inherit; border-color: currentColor; font-weight: 600; }
.ord button:disabled { opacity: .55; cursor: default; }
.ord .o-botones { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0; }
.ord .o-volver { background: none; border: 0; color: inherit; font: inherit; font-weight: 600; width: auto; min-height: 44px; padding: 0 12px 0 0; margin: 0 0 6px; cursor: pointer; box-shadow: none; text-align: left; }
.ord input:not([type=checkbox]), .ord select, .ord textarea { font: inherit; font-size: 16px; width: 100%; min-height: 46px; margin: 0; padding: 10px 12px; border: 1.5px solid rgba(127,127,127,.6); border-radius: 6px; background: rgba(127,127,127,.08); color: inherit; box-sizing: border-box; }
.ord select option { color: #191816; background: #fff; }
.ord textarea { min-height: 84px; resize: vertical; display: block; }
.ord label { display: block; font-size: 14px; font-weight: 500; margin: 12px 0 4px; color: inherit; text-transform: none; letter-spacing: 0; }
.ord label.o-check { display: flex; align-items: center; gap: 10px; font-size: 16px; min-height: 44px; margin: 6px 0 0; }
.ord .o-check input { width: 22px; height: 22px; margin: 0; accent-color: #FFC033; }
.ord .o-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0 12px; }
.ord .o-item { display: grid; grid-template-columns: 64px minmax(0,1fr) 44px; gap: 6px; padding: 10px 0; border-bottom: 1px solid rgba(127,127,127,.35); }
.ord .o-item .o-u { grid-column: 2; }
.ord .o-item button { width: 44px; min-height: 44px; margin: 0; padding: 0; background: none; border: 0; color: inherit; font-size: 24px; cursor: pointer; box-shadow: none; }
.ord .o-total { display: flex; justify-content: space-between; gap: 12px; font-size: 20px; font-weight: 700; margin-top: 16px; }
.ord .o-filtros { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0; }
.ord .o-filtros button { font: inherit; font-size: 15px; font-weight: 600; width: auto; min-height: 44px; margin: 0; padding: 6px 14px; border: 1.5px solid rgba(127,127,127,.6); border-radius: 6px; background: transparent; color: inherit; cursor: pointer; box-shadow: none; }
.ord .o-filtros button[aria-pressed=true] { background: #191816; border-color: #FFC033; color: #FFC033; }
.ord .o-fila { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 2px 12px; width: 100%; margin: 0; padding: 14px 4px; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-bottom: 1px solid rgba(127,127,127,.35); border-radius: 0; box-shadow: none; cursor: pointer; }
.ord .o-fila > span:nth-child(even) { text-align: right; }
.ord .o-est { display: inline-block; font-size: 14px; font-weight: 600; padding: 2px 8px; border-radius: 4px; white-space: nowrap; }
.ord .o-est.pendiente { background: #FFE9B8; color: #5E4100; } .ord .o-est.firmada { background: #CDEBD6; color: #0F5127; }
.ord .o-est.cambio { background: #FFD9CE; color: #84240F; } .ord .o-est.vencida, .ord .o-est.anulada { background: #DDD8CC; color: #45423B; }
.ord .o-err { color: #84240F; background: #FFD9CE; padding: 10px 12px; border-radius: 6px; font-weight: 600; }
.ord .o-err:empty { display: none; }
.ord .o-aviso { background: #FFF3D1; color: #191816; padding: 12px 14px; border-radius: 6px; }
.ord .o-log { list-style: none; margin: 0; padding: 0; } .ord .o-log li { padding: 8px 0; border-bottom: 1px solid rgba(127,127,127,.35); font-size: 15px; overflow-wrap: anywhere; }
.ord .o-res button { display: block; width: 100%; margin: 0; padding: 10px 4px; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-bottom: 1px solid rgba(127,127,127,.35); border-radius: 0; box-shadow: none; cursor: pointer; }
.ord .o-link { font-size: 14px; overflow-wrap: anywhere; user-select: all; }
.ord :focus-visible { outline: 3px solid #2E86DE; outline-offset: 2px; }
.ord .o-hoja { background: #fff; color: #191816; max-width: 720px; padding: clamp(16px, 4vw, 32px); border-radius: 4px; box-shadow: 0 2px 14px rgba(0,0,0,.22); margin: 14px 0; }
.ord .o-hoja h3 { margin: 22px 0 6px; padding-bottom: 4px; border-bottom: 2px solid #FFC033; }
.ord .o-hoja dl { display: grid; grid-template-columns: minmax(100px,.4fr) 1fr; gap: 4px 12px; margin: 0; } .ord .o-hoja dt { color: #5C5850; } .ord .o-hoja dd { margin: 0; overflow-wrap: anywhere; } .ord .o-hoja .od-total { font-weight: 700; font-size: 20px; }
.ord .o-hoja table { width: 100%; border-collapse: collapse; } .ord .o-hoja th, .ord .o-hoja td { text-align: left; vertical-align: top; padding: 7px 8px 7px 0; border-bottom: 1px solid #E4E0D6; background: none; color: inherit; font-size: 15px; overflow-wrap: anywhere; }
.ord .o-hoja ol { margin: 0; padding-left: 22px; } .ord .o-hoja li { margin: 5px 0; }`;
  document.head.appendChild(css);

  const $ = (s) => raiz.querySelector(s);
  const avisar = (t) => { if (typeof window.showToast === "function") window.showToast(t); else if (typeof avisoAdmin === "function") avisoAdmin(t); };
  const preguntar = (t) => (typeof window.confirmarApp === "function" ? window.confirmarApp(t) : typeof confirmarAdmin === "function" ? confirmarAdmin(t) : Promise.resolve(window.confirm(t)));
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const cuando = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); };
  const estado = (e) => `<span class="o-est ${esc(e)}">${ESTADOS[e] || esc(e)}</span>`;
  const iguales = (a) => JSON.parse(JSON.stringify(a));

  async function pedir(opciones) {
    const r = await fetch(API + ((opciones && opciones.extra) || ""), { method: opciones && opciones.cuerpo ? "POST" : "GET", headers: { Authorization: "Bearer " + SERVICIOS_API_TOKEN, ...(opciones && opciones.cuerpo ? { "Content-Type": "application/json" } : {}) }, cache: "no-store", ...(opciones && opciones.cuerpo ? { body: JSON.stringify(opciones.cuerpo) } : {}) });
    if (opciones && opciones.archivo && r.ok) return r.blob();
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "No se pudo completar. Revisá la conexión y probá de nuevo.");
    return d;
  }
  function contar() { if (typeof window.Ordenes.alContar === "function") window.Ordenes.alContar(lista.filter((x) => x.estado === "pendiente" || x.estado === "cambio").length); }
  async function traer() { const d = await pedir(); lista = Array.isArray(d) ? d : []; contar(); }
  const poner = (x) => { const i = lista.findIndex((y) => y.id === x.id); if (i < 0) lista.unshift(x); else lista[i] = x; contar(); };

  // Celular para WhatsApp: con característica (341 si faltaba), sin 0 ni 15.
  function celular(tel) {
    let n = String(tel || "").replace(/\D/g, "");
    if (n.startsWith("54")) n = n.slice(2);
    if (n.startsWith("9") && n.length === 11) n = n.slice(1);
    n = n.replace(/^0/, "");
    if (n.length === 9 && n.startsWith("15")) n = n.slice(2);
    if (n.length === 7) n = "341" + n;
    const m = n.match(/^(\d{2,4})15(\d{6,8})$/);
    if (m && (m[1] + m[2]).length === 10) n = m[1] + m[2];
    return n.length === 10 ? "549" + n : "";
  }
  function linkWhatsapp(e) {
    const t = `Hola ${e.orden.firmante.split(" ")[0]}, te escribimos de SAT. Te pasamos la orden de trabajo ${e.numero} con lo que nos pediste. Revisala y, si está todo bien, firmala desde el celular:\n\n${e.link}\n\nSe puede firmar hasta el ${D.fechaAR(e.vence)}. Si hay algo para corregir, en la misma página podés pedir el cambio.`;
    const n = celular(e.orden.telefono);
    return `https://api.whatsapp.com/send?${n ? `phone=${n}&` : ""}text=${encodeURIComponent(t)}`;
  }

  // ---------- Pantallas ----------
  function filas() {
    const p = norm(q).split(/\s+/).filter(Boolean);
    const v = lista.filter((x) => (!filtro || x.estado === filtro) && p.every((w) => norm([x.numero, x.orden.nombre, x.orden.firmante, x.orden.direccion, x.orden.numero_cliente, x.orden.presupuesto].join(" ")).includes(w)));
    if (!lista.length) return '<p style="padding:18px 0;">Todavía no hay órdenes. Cargá la primera con «Nueva orden».</p>';
    return v.map((x) => `<button type="button" class="o-fila" data-ver="${esc(x.id)}"><b>${esc(x.orden.nombre)}</b><span>${estado(x.estado)}</span><span class="o-sub">${esc(x.numero)} · ${esc(x.orden.tipo)} · ${esc(cuando(x.creado).slice(0, 10))}${x.estado === "pendiente" && x.visto ? " · la abrió" : ""}</span><span class="o-sub">${D.pesos(D.totales(x.orden).total)}</span></button>`).join("") || '<p style="padding:18px 0;">Ninguna orden coincide.</p>';
  }
  function vLista() {
    const n = (e) => lista.filter((x) => x.estado === e).length;
    const hay = leerBorrador();
    return `<div class="o-botones" style="margin-top:4px;"><button type="button" class="o-b" data-a="nueva">Nueva orden</button>${hay ? '<button type="button" class="o-b o-s" data-a="seguir">Seguir la que quedó sin mandar</button>' : ""}</div>
      <input type="search" id="ordBuscar" placeholder="Buscar cliente, dirección o número" aria-label="Buscar" value="${esc(q)}">
      <div class="o-filtros">${[["", "Todas"], ["pendiente", "Esperan firma"], ["cambio", "Piden cambio"], ["firmada", "Firmadas"], ["vencida", "Vencidas"]].map(([k, t]) => `<button type="button" data-filtro="${k}" aria-pressed="${filtro === k}">${t}${k && n(k) ? " " + n(k) : ""}</button>`).join("")}</div>
      <p class="o-err" id="ordErr" role="alert"></p><div id="ordFilas">${filas()}</div>`;
  }
  const campo = (k, t, x = "") => `<div><label for="ord_${k}">${t}</label><input id="ord_${k}" data-c="${k}" value="${esc(o[k])}" ${x}></div>`;
  const select = (k, t, ops) => `<div><label for="ord_${k}">${t}</label><select id="ord_${k}" data-c="${k}">${ops.map(([v, n]) => `<option value="${esc(v)}" ${o[k] === v ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>`;
  function resumen() { const t = D.totales(D.limpiar(o)); return `<span>Total</span><span>${D.pesos(t.total)}</span>`; }
  function vForm() {
    return `<button type="button" class="o-volver" data-a="lista">‹ Volver a las órdenes</button>
      <h2>${corrigiendo ? `Corregir ${esc(corrigiendo.numero)}` : "Nueva orden"}</h2>
      ${corrigiendo && corrigiendo.cambio ? `<p class="o-aviso"><b>El cliente pidió:</b> ${esc(corrigiendo.cambio.texto)}</p>` : ""}
      ${o.presupuesto ? `<p class="o-sub">Sale del presupuesto ${esc(o.presupuesto)}.</p>` : ""}
      <h3>Cliente</h3>
      <label for="ordCliente">Buscar en el listado</label><input type="search" id="ordCliente" placeholder="Nombre, N° de cliente o dirección" autocomplete="off"><div class="o-res" id="ordClientes"></div>
      <div class="o-2">${campo("nombre", "Nombre o razón social *")}${campo("firmante", "Quién firma *")}${campo("direccion", "Domicilio de obra *")}${campo("doc", "DNI o CUIT")}${campo("telefono", "Celular", 'inputmode="tel"')}${campo("mail", "Mail", 'type="email" inputmode="email" autocapitalize="none"')}${campo("numero_cliente", "N° de cliente", 'inputmode="numeric"')}</div>
      <h3>Trabajo</h3>
      ${select("tipo", "Tipo", D.TIPOS.map((t) => [t, t]))}
      <label for="ord_desc">Qué pidió el cliente *</label><textarea id="ord_desc" data-c="desc">${esc(o.desc)}</textarea>
      <h3>Equipos y ubicación</h3>
      ${o.items.map((i, n) => `<div class="o-item"><input data-i="${n}" data-k="cant" inputmode="numeric" aria-label="Cantidad" value="${esc(i.cant)}"><input data-i="${n}" data-k="d" aria-label="Equipo o trabajo" placeholder="Equipo o trabajo" value="${esc(i.d)}"><button type="button" data-quitar="${n}" aria-label="Quitar">×</button><input class="o-u" data-i="${n}" data-k="u" aria-label="Dónde va" placeholder="Dónde va" value="${esc(i.u)}"></div>`).join("")}
      <div class="o-botones"><button type="button" class="o-b o-s" data-a="item">Agregar equipo</button></div>
      <label for="ord_no_incluye">No incluye</label><textarea id="ord_no_incluye" data-c="no_incluye">${esc(o.no_incluye)}</textarea>
      <h3>Precio y condiciones</h3>
      <label class="o-check"><input type="checkbox" id="ord_solo_global" ${o.solo_global ? "checked" : ""}> Mostrar solo un precio global</label>
      ${o.solo_global ? '<p class="o-sub">El cliente no ve el detalle de materiales y mano de obra.</p>' : ""}
      <div class="o-2">${o.solo_global ? campo("precio_global", "Precio global $", 'inputmode="decimal"') : campo("materiales", "Materiales $", 'inputmode="decimal"') + campo("mano_obra", "Mano de obra $", 'inputmode="decimal"')}${select("iva", "IVA", Object.entries(D.IVAS).filter(([k]) => !o.solo_global || k !== "mas_mo" || o.iva === k).map(([k, n]) => [k, o.solo_global && k === "mas_mo" ? "Elegí una opción" : n]))}${campo("anticipo", "Anticipo %", 'inputmode="numeric"')}${campo("forma_pago", "Forma de pago", 'placeholder="Opcional"')}${campo("abono", "Abono mensual $", 'inputmode="decimal" placeholder="Opcional"')}${campo("garantia", "Garantía, en meses", 'inputmode="numeric"')}${campo("validez", "Días para firmar", 'inputmode="numeric"')}</div>
      <label class="o-check"><input type="checkbox" id="ord_abono_iva" ${o.abono_iva ? "checked" : ""}> El abono es más IVA</label>
      ${campo("plazo", "Plazo del trabajo")}
      ${o.ajuste && !o.solo_global ? `<p class="o-sub">Incluye el ajuste por redondeo del presupuesto: ${o.ajuste < 0 ? "- " : ""}${D.pesos(Math.abs(o.ajuste))}. <button type="button" class="o-volver" style="text-decoration:underline;margin:0;" data-a="sinajuste">Sacarlo</button></p>` : ""}
      <div class="o-total" id="ordTotal">${resumen()}</div>
      <p class="o-err" id="ordErr" role="alert"></p>
      <div class="o-botones"><button type="button" class="o-b" data-a="previa">Ver el documento</button></div>`;
  }
  const hoja = (orden, vence, numero) => `<div class="o-hoja"><h2>Orden de trabajo ${esc(numero || "")}</h2>${D.html(D.secciones(orden, vence))}<p class="o-aviso" style="margin-top:16px;"><b>${D.CONFIRMACION}</b></p></div>`;
  function vPrevia() {
    const l = D.limpiar(o), v = new Date(); v.setDate(v.getDate() + l.validez);
    const vence = `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
    return `<button type="button" class="o-volver" data-a="form">‹ Volver a los datos</button><h2>Así la va a ver el cliente</h2>
      ${hoja(l, vence, corrigiendo ? corrigiendo.numero : "")}
      <p class="o-err" id="ordErr" role="alert"></p>
      <div class="o-botones"><button type="button" class="o-b" data-enviar="whatsapp">Crear y mandar por WhatsApp</button><button type="button" class="o-b o-s" data-enviar="mail">Mandar por mail</button></div>`;
  }
  function vDetalle() {
    const e = actual, t = D.totales(e.orden), abierta = e.estado === "pendiente" || e.estado === "vencida";
    return `<button type="button" class="o-volver" data-a="lista">‹ Volver a las órdenes</button>
      <h2>${esc(e.orden.nombre)}</h2><p>${esc(e.numero)}${e.version > 1 ? `, versión ${e.version}` : ""} ${estado(e.estado)}</p>
      <p class="o-sub">${esc(e.orden.direccion)}${e.orden.telefono ? " · " + esc(e.orden.telefono) : ""}${e.orden.mail ? " · " + esc(e.orden.mail) : ""}<br>La cargó ${esc(e.por)}</p>
      ${e.cambio && e.estado === "cambio" ? `<p class="o-aviso"><b>El cliente pidió un cambio:</b> ${esc(e.cambio.texto)}</p>` : ""}
      ${e.firma ? `<p><b>Firmó ${esc(e.firma.nombre)}</b>, DNI ${esc(e.firma.dni)}, el ${esc(cuando(e.firma.fecha))}</p>` : ""}
      ${e.estado === "firmada" && !(e.copias && e.copias.sat && e.copias.cliente) ? '<p class="o-err">Alguna copia no salió por mail. Tocá «Reenviar copias».</p>' : ""}
      ${e.estado === "pendiente" ? `<p>Se puede firmar hasta el ${D.fechaAR(e.vence)}.${e.visto ? ` La abrió el ${esc(cuando(e.visto))}.` : " Todavía no la abrió."}</p>` : ""}
      <p class="o-err" id="ordErr" role="alert"></p>
      <div class="o-botones">
        ${e.estado === "firmada" ? '<button type="button" class="o-b" data-a="pdf">Descargar PDF firmado</button><button type="button" class="o-b o-s" data-a="copias">Reenviar copias</button><button type="button" class="o-b o-s" data-a="adicional">Crear adicional</button>' : ""}
        ${e.estado === "pendiente" ? `<a class="o-b" href="${esc(linkWhatsapp(e))}" target="_blank" rel="noopener">Abrir WhatsApp con el mensaje</a>${e.orden.mail ? '<button type="button" class="o-b o-s" data-re="mail">Mandar por mail</button>' : ""}<button type="button" class="o-b o-s" data-a="copiar">Copiar enlace</button>` : ""}
        ${e.estado === "vencida" ? '<button type="button" class="o-b" data-re="whatsapp">Renovar y mandar de nuevo</button>' : ""}
        ${e.estado !== "firmada" ? '<button type="button" class="o-b o-s" data-a="corregir">Corregir</button>' : ""}
        ${abierta || e.estado === "cambio" ? '<button type="button" class="o-b o-s" data-a="anular">Anular</button>' : ""}
      </div>
      ${e.estado === "pendiente" ? `<p class="o-link">${esc(e.link)}</p>` : ""}
      <div class="o-total" style="max-width:420px;"><span>Total</span><span>${D.pesos(t.total)}</span></div>
      <h3>Historial</h3><ul class="o-log">${(e.historial || []).slice().reverse().map((h) => `<li>${esc(cuando(h.fecha))}. ${esc(h.texto)}${h.por ? ` (${esc(h.por)})` : ""}</li>`).join("")}</ul>
      <h3>Documento</h3>${hoja(e.orden, e.vence, e.numero)}`;
  }
  function dibujar(arriba) {
    if (!raiz) return;
    raiz.innerHTML = { lista: vLista, form: vForm, previa: vPrevia, detalle: vDetalle }[vista]();
    if (arriba) { const s = raiz.closest(".review-scroll"); if (s) s.scrollTop = 0; else raiz.scrollIntoView({ block: "start" }); }
  }
  function fallo(t) { const e = $("#ordErr"); if (e) { e.textContent = t || ""; if (t) e.scrollIntoView({ block: "center" }); } else if (t) avisar(t); }

  // ---------- Borrador (si se cierra la pantalla no se pierde lo cargado) ----------
  function leerBorrador() { try { const b = JSON.parse(localStorage.getItem(BORRADOR) || "null"); return b && b.o && Array.isArray(b.o.items) && (b.o.nombre || b.o.desc) ? b : null; } catch (e) { return null; } }
  function guardarBorrador() { if (corrigiendo) return; try { localStorage.setItem(BORRADOR, JSON.stringify({ o, clave })); } catch (e) { /* nada */ } }
  function borrarBorrador() { try { localStorage.removeItem(BORRADOR); } catch (e) { /* nada */ } }
  const nuevaClave = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  function abrirForm(datos, corregir) {
    o = { ...D.nueva(), ...iguales(datos || {}) };
    if (!o.items.length) o.items = [{ cant: 1, d: "", u: "" }];
    corrigiendo = corregir || null; clave = nuevaClave(); vista = "form";
    dibujar(true); traerClientes();
  }
  async function traerClientes() {
    if (clientes) return;
    try { const r = await fetch("/api/datos?coleccion=clientes", { headers: { Authorization: "Bearer " + SERVICIOS_API_TOKEN }, cache: "no-store" }); const d = await r.json(); if (r.ok && Array.isArray(d)) { clientes = d; buscarCliente(); } } catch (e) { /* se carga a mano */ }
  }
  function buscarCliente() {
    const caja = raiz && $("#ordCliente"); if (!caja) return;
    const p = norm(caja.value).split(/\s+/).filter(Boolean), cont = $("#ordClientes");
    if (p.join("").length < 2) { cont.innerHTML = ""; return; }
    const v = (clientes || []).map((c, i) => ({ c, i })).filter(({ c }) => { const t = norm([c.nombre, c.numero_cliente, c.direccion, c.localidad].join(" ")); return p.every((w) => t.includes(w)); }).slice(0, 8);
    cont.innerHTML = v.map(({ c, i }) => `<button type="button" data-cliente="${i}"><b>${esc(c.nombre)}</b><br><span class="o-sub">N° ${esc(c.numero_cliente || "?")} · ${esc([c.direccion, c.localidad].filter(Boolean).join(", "))}</span></button>`).join("") || `<p class="o-sub">${clientes ? "No está en el listado. Cargalo abajo como cliente nuevo." : "Cargando clientes…"}</p>`;
  }

  // ---------- Acciones ----------
  async function mandar(cuerpo, aviso) {
    if (ocupado) return null;
    ocupado = true; fallo("");
    const botones = [...raiz.querySelectorAll("button")]; botones.forEach((b) => (b.disabled = true));
    try {
      const d = await pedir({ cuerpo });
      poner(d.orden); actual = d.orden; vista = "detalle";
      dibujar(true);
      if (d.mail_ok === false) fallo("La orden quedó creada, pero el mail no salió. Mandala por WhatsApp o probá de nuevo.");
      else if (aviso) avisar(aviso);
      return d.orden;
    } catch (e) { botones.forEach((b) => (b.disabled = false)); fallo(e.message); return null; } finally { ocupado = false; }
  }
  const datosLog = () => ({ numero: actual && actual.numero, cliente: actual && actual.orden.nombre });
  const ACC = {
    lista() { vista = "lista"; dibujar(true); traer().then(() => { if (vista === "lista") dibujar(); }).catch(() => {}); },
    nueva() { abrirForm(); },
    seguir() { const b = leerBorrador(); abrirForm(b.o); clave = b.clave || clave; },
    form() { vista = "form"; dibujar(true); },
    item() { o.items.push({ cant: 1, d: "", u: "" }); dibujar(); const x = raiz.querySelectorAll('[data-k="d"]'); x[x.length - 1].focus(); },
    sinajuste() { o.ajuste = 0; dibujar(); },
    previa() { const f = D.falta(D.limpiar(o)); if (f) { fallo(f); return; } vista = "previa"; dibujar(true); },
    corregir() { abrirForm(actual.orden, actual); },
    adicional() {
      const b = actual.orden;
      abrirForm({ ...["nombre", "numero_cliente", "firmante", "doc", "direccion", "telefono", "mail", "iva", "anticipo", "garantia", "validez", "no_incluye"].reduce((a, k) => ((a[k] = b[k]), a), {}), tipo: "Adicional de obra", adicional_de: actual.numero });
    },
    async anular() { if (await preguntar(`¿Anular la orden ${actual.numero} de ${actual.orden.nombre}? El enlace que tiene el cliente deja de servir.`)) mandar({ accion: "anular_orden", id: actual.id, ...datosLog() }, "Orden anulada."); },
    copias() { mandar({ accion: "reenviar_copias_orden", id: actual.id, ...datosLog() }, "Listo. Fijate en el historial si salieron las dos copias."); },
    async copiar() { try { await navigator.clipboard.writeText(actual.link); avisar("Enlace copiado."); } catch (e) { avisar("No se pudo copiar: mantené apretado el enlace de abajo."); } },
    async pdf() {
      const nombre = `Orden ${actual.numero} firmada.pdf`;
      try {
        const b = await pedir({ extra: "&pdf=" + encodeURIComponent(actual.id), archivo: true });
        const f = new File([b], nombre, { type: "application/pdf" });
        if (/iPhone|iPad|Android/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; } }
        const a = document.createElement("a"), u = URL.createObjectURL(f);
        a.href = u; a.download = nombre; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000);
      } catch (e) { fallo(e.message); }
    },
  };
  async function click(ev) {
    const b = ev.target.closest("button"); if (!b || ocupado) return;
    const d = b.dataset;
    if (d.a) return ACC[d.a]();
    if (d.ver) { actual = lista.find((x) => x.id === d.ver); vista = "detalle"; return dibujar(true); }
    if (d.filtro !== undefined) { filtro = d.filtro; return dibujar(); }
    if (d.quitar) { o.items.splice(Number(d.quitar), 1); if (!o.items.length) o.items.push({ cant: 1, d: "", u: "" }); guardarBorrador(); return dibujar(); }
    if (d.cliente) {
      const c = clientes[Number(d.cliente)];
      Object.assign(o, { nombre: c.nombre || "", numero_cliente: String(c.numero_cliente || ""), direccion: [c.direccion, c.localidad].filter(Boolean).join(", "), telefono: c.telefono || "", mail: c.email || c.mail || "", firmante: "", doc: "" });
      guardarBorrador(); dibujar(); $("#ord_firmante").focus(); return;
    }
    if (d.re) return mandar({ accion: "reenviar_orden", id: actual.id, via: d.re, ...datosLog() }, d.re === "mail" ? "Mail enviado." : "Renovada. Ahora abrí WhatsApp.");
    if (d.enviar) {
      const l = D.limpiar(o), f = D.falta(l, d.enviar);
      if (f) return fallo(f);
      const era = corrigiendo;
      const r = await mandar({ accion: era ? "corregir_orden" : "crear_orden", ...(era ? { id: era.id, numero: era.numero } : { clave }), cliente: l.nombre, via: d.enviar, orden: l }, d.enviar === "mail" ? "Orden enviada por mail." : "Orden lista. Ahora abrí WhatsApp para mandarla.");
      if (r && !era) borrarBorrador();
    }
  }
  function input(ev) {
    const t = ev.target, d = t.dataset;
    // Los buscadores ya respondieron a cada letra: el «change» llega al tocar un resultado y, si se
    // volviera a armar la lista, el toque se perdería.
    if (ev.type === "change" && t.type === "search") return;
    if (t.id === "ordBuscar") { q = t.value; $("#ordFilas").innerHTML = filas(); return; }
    if (t.id === "ordCliente") return buscarCliente();
    if (vista !== "form") return;
    fallo("");
    if (t.id === "ord_solo_global") {
      if (o.solo_global === t.checked) return; // «input» y «change» llegan los dos
      const antes = D.totales(D.limpiar(o)).total;
      o.solo_global = t.checked;
      // Arranca con la suma de lo ya cargado. Al destildar vuelven materiales y mano de obra como estaban.
      if (t.checked && antes > 0) o.precio_global = antes;
      guardarBorrador(); dibujar(); $(t.checked ? "#ord_precio_global" : "#ord_materiales").focus();
      return;
    }
    if (t.id === "ord_abono_iva") o.abono_iva = t.checked;
    else if (d.c) o[d.c] = t.value;
    else if (d.k) o.items[Number(d.i)][d.k] = t.value;
    else return;
    $("#ordTotal").innerHTML = resumen();
    guardarBorrador();
  }

  window.Ordenes = {
    alContar: null, _celular: celular,
    montar(el) { if (raiz === el) return; raiz = el; raiz.classList.add("ord"); raiz.addEventListener("click", click); raiz.addEventListener("input", input); raiz.addEventListener("change", input); },
    async mostrar() { vista = "lista"; dibujar(true); try { await traer(); if (vista === "lista") dibujar(); } catch (e) { fallo(e.message); } },
    nuevaDesde(datos) { abrirForm(datos); guardarBorrador(); traer().catch(() => {}); },
    volver() { if (vista === "lista") return false; if (vista === "previa") ACC.form(); else ACC.lista(); return true; },
    contar: () => traer().catch(() => {}),
  };
})();
