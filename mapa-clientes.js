// Panel → Clientes → Mapa de clientes. Reglas en mapa-clientes-utils.js; servidor en
// lib/mapa-clientes.js (por /api/geocode). Usa funciones de admin.html: va después de ese script.
window.MapaClientes = (function () {
  const U = window.MapaClientesUtils, esc = (t) => escapeHtmlAdmin(t == null ? "" : String(t));
  const ROSARIO = [-32.9468, -60.6393];
  let raiz, mapa, capa, datos = null, lista = [], sinCliente = [], conEstado = false, filtro = "todos", marcando = null, buscando = false, cargando = false, encuadrado = false;
  let marcas = new Map(), avisoBusqueda = "";
  const $ = (c) => raiz.querySelector(c);
  const dia = (f) => { const m = String(f || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f || ""); };
  const diaTs = (ts) => (ts ? new Date(ts).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
  const cabeceras = () => ({ Authorization: "Bearer " + SERVICIOS_API_TOKEN, "Content-Type": "application/json" });
  const ubicado = (c) => c.lat != null && c.lon != null;

  const FILTROS = [
    ["todos", "Todos", "", () => true],
    ["service", "Service pendiente", '<span class="mcl-pin s"></span>', (c) => c.services.length > 0],
    ["presupuesto", "Presupuesto en curso", '<span class="mcl-pin solo"><i>$</i></span>', (c) => c.presupuestos.length > 0],
    ["ambos", "Los dos", '<span class="mcl-pin s"></span><span class="mcl-pin solo"><i>$</i></span>', (c) => c.services.length > 0 && c.presupuestos.length > 0],
    ["sin", "Sin ubicar", "", (c) => !ubicado(c)],
  ];

  function script(src) {
    return new Promise((ok, mal) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("no se pudo cargar el mapa")); document.head.appendChild(s); });
  }

  function montar() {
    raiz = document.getElementById("mapaClientesRaiz");
    raiz.innerHTML = `
      <div class="mcl-barra">
        <input type="search" class="field-input mcl-buscar" placeholder="Buscar por nombre, N° o dirección" aria-label="Buscar cliente">
        <select class="field-input mcl-localidad" aria-label="Localidad"><option value="">Todas las localidades</option></select>
        <select class="field-input mcl-activos hidden" aria-label="Estado del cliente"><option value="activo">Solo clientes activos</option><option value="">Activos y no activos</option></select>
        <button type="button" class="btn-secondary-admin mcl-actualizar" style="width:auto;">↻ Actualizar</button>
      </div>
      <div class="mcl-chips" role="group" aria-label="Qué clientes mostrar"></div>
      <div class="mcl-estado" role="status"></div>
      <div class="mcl-cuerpo">
        <div class="mcl-mapa-caja"><div class="mcl-mapa"></div><div class="mcl-aviso hidden"><span></span><button type="button">Cancelar</button></div></div>
        <div class="mcl-lista"></div>
      </div>
      <p class="subtitle" style="margin:8px 0 0;font-size:12px;">Ubicaciones: Servicio Georef (argentina.gob.ar/georef) y OpenStreetMap. Presupuesto en curso: los del tablero Presupuesto sin terminar y los express de los últimos ${U.DIAS_EXPRESS} días sin respuesta cargada.</p>`;
    let t; $(".mcl-buscar").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => pintar(true), 200); });
    $(".mcl-localidad").addEventListener("change", () => pintar(true));
    $(".mcl-activos").addEventListener("change", () => pintar());
    $(".mcl-actualizar").addEventListener("click", cargar);
    $(".mcl-aviso button").addEventListener("click", () => marcar(null));
    mapa = L.map($(".mcl-mapa"), { preferCanvas: true }).setView(ROSARIO, 12);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; colaboradores de <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(mapa);
    capa = L.layerGroup().addTo(mapa);
    mapa.getContainer().addEventListener("scroll", (e) => { e.currentTarget.scrollTop = 0; e.currentTarget.scrollLeft = 0; }); // navegadores sin overflow: clip
    mapa.on("click", (e) => { if (marcando) guardarMano(marcando, e.latlng); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && marcando) marcar(null); });
  }

  async function mostrar() {
    if (!window.L) {
      try { await script("vendor/leaflet/leaflet.js"); } catch (e) { document.getElementById("mapaClientesRaiz").innerHTML = '<p class="status err">No se pudo cargar el mapa. Revisá la conexión y volvé a entrar.</p>'; return; }
    }
    if (!mapa) montar();
    setTimeout(() => mapa.invalidateSize(), 0);
    if (!marcando) cargar();
  }

  async function cargar() {
    if (cargando) return;
    cargando = true;
    estado("Cargando clientes, services y presupuestos…");
    const fallas = [];
    const pedir = (url, nombre) => fetch(url, { headers: cabeceras(), cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => { fallas.push(nombre); return null; });
    try {
      const [clientes, servicios, partes, instalaciones, presencias, historicas, sims, mapaDatos] = await Promise.all([
        pedir("/api/datos?coleccion=clientes", "clientes"), pedir("/api/servicios", "services pendientes"), pedir("/api/historial", "partes"),
        pedir("/api/historial?tipo=instalaciones", "instalaciones"), pedir("/api/recurso-uso?recurso=presencia&historial=1", "presencias en obra"),
        pedir("/api/datos?coleccion=visitas_historicas", "estado de los clientes"), pedir("/api/datos?coleccion=sims_instaladas", "SIMs"), pedir("/api/geocode?mapa=1", "ubicaciones y presupuestos"),
      ]);
      if (!Array.isArray(clientes) || !clientes.length || !mapaDatos || !mapaDatos.ubicaciones) { estado("No se pudieron cargar los clientes o sus ubicaciones. Tocá «Actualizar» para probar de nuevo.", true); return; }
      const sem = armarFilasSemaforo({ clientes, partes, instalaciones, presencias, historicas, sims });
      conEstado = sem.fuenteAbonado === "oficina"; // el estado real; por la SIM no alcanza (hay clientes sin SIM)
      datos = { filas: sem.filas, clientes, servicios, partes, presupuestos: mapaDatos.presupuestos, ubicaciones: mapaDatos.ubicaciones, fallas: fallas.concat(mapaDatos.incompletas || []) };
      $(".mcl-activos").classList.toggle("hidden", !conEstado);
      armar();
      const sel = $(".mcl-localidad"), previa = sel.value, locs = new Map();
      lista.forEach((c) => { const k = U.norm(c.localidad); if (k && !locs.has(k)) locs.set(k, c.localidad); });
      sel.innerHTML = '<option value="">Todas las localidades</option>' + [...locs].sort((a, b) => a[1].localeCompare(b[1], "es")).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join("");
      sel.value = locs.has(previa) ? previa : "";
      pintar();
      if (!encuadrado) encuadrar();
      buscarFaltantes();
    } catch (e) { estado("No se pudo cargar: " + e.message, true); } finally { cargando = false; }
  }
  function armar() { const r = U.armarClientes(datos); lista = r.lista; sinCliente = r.sinCliente; }

  // ---------- Buscar las direcciones que faltan (solo la primera vez y cuando cambia una dirección) ----------
  async function buscarFaltantes() {
    if (buscando) return;
    buscando = true; avisoBusqueda = "";
    try {
      for (const [paso, lote, toca] of [["georef", 100, (c) => !c.buscado], ["osm", 6, (c) => !ubicado(c) && c.buscado === "georef"]]) {
        const cola = lista.filter((c) => c.direccion && toca(c)).sort((a, b) => (b.services.length + b.presupuestos.length) - (a.services.length + a.presupuestos.length));
        let fallos = 0;
        for (let i = 0; i < cola.length;) {
          avisoBusqueda = `<p class="status">${paso === "georef" ? "Ubicando las direcciones" : "Buscando en OpenStreetMap las que faltan"}: ${i} de ${cola.length}. Podés usar el mapa mientras tanto; dejá el panel abierto.</p><div class="mcl-progreso"><span style="width:${Math.round(i / cola.length * 100)}%"></span></div>`;
          pintarEstado();
          const tanda = cola.slice(i, i + lote);
          try {
            const r = await fetch("/api/geocode", { method: "POST", headers: cabeceras(), body: JSON.stringify({ accion: "mapa_buscar", paso, items: tanda.map((c) => ({ numero_cliente: c.numero, direccion: c.direccion, localidad: c.localidad })) }) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw Object.assign(new Error(d.error || "Error " + r.status), { definitivo: r.status === 401 || r.status === 403 });
            Object.assign(datos.ubicaciones, d.ubicaciones);
            fallos = 0; i += lote;
            armar(); if (!marcando) pintar(false, true);
          } catch (e) {
            if (e.definitivo || ++fallos >= 3) throw e;
            await new Promise((r) => setTimeout(r, 4000 * fallos));
          }
        }
      }
      avisoBusqueda = "";
    } catch (e) { avisoBusqueda = `<p class="status err">La búsqueda de direcciones se cortó (${esc(e.message)}). Lo encontrado quedó guardado; tocá «Actualizar» para seguir.</p>`; }
    buscando = false;
    pintarEstado();
  }

  // ---------- Dibujo ----------
  function base() {
    const q = U.norm($(".mcl-buscar").value).split(" ").filter(Boolean), loc = $(".mcl-localidad").value, soloActivos = conEstado && $(".mcl-activos").value === "activo";
    return lista.filter((c) => {
      // Uno con service o presupuesto se ve siempre, aunque figure de baja.
      if (soloActivos && c.abonado === "inactivo" && !c.services.length && !c.presupuestos.length) return false;
      if (loc && U.norm(c.localidad) !== loc) return false;
      if (!q.length) return true;
      const t = U.norm([c.nombre, c.numero, c.numero_abonado, c.direccion, c.localidad].join(" "));
      return q.every((p) => t.includes(p));
    });
  }
  function icono(grupo) {
    const s = grupo.some((c) => c.services.length), p = grupo.some((c) => c.presupuestos.length);
    if (!s && !p && grupo.length === 1) return null;
    return L.divIcon({ className: "", iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -10], html: `<div class="mcl-pin${s ? " s" : ""}">${grupo.length > 1 ? grupo.length : ""}${p ? "<i>$</i>" : ""}</div>` });
  }
  function pintar(mover, conservar) {
    const enBase = base(), regla = FILTROS.find((f) => f[0] === filtro)[3], visibles = enBase.filter(regla);
    $(".mcl-chips").innerHTML = FILTROS.map(([k, t, ic, f]) => `<button type="button" class="mcl-chip" data-f="${k}" aria-pressed="${k === filtro}">${ic}${t} <b>${enBase.filter(f).length}</b></button>`).join("");
    raiz.querySelectorAll(".mcl-chip").forEach((b) => b.addEventListener("click", () => { filtro = b.dataset.f; pintar(filtro !== "todos"); }));
    // Mientras se ubican direcciones no se cierra el globo que se está leyendo.
    const abierta = conservar && [...marcas].find(([, m]) => m.isPopupOpen());
    capa.clearLayers(); marcas = new Map();
    // Los que comparten dirección (un edificio) van en un solo punto con la cantidad.
    const grupos = new Map();
    visibles.filter(ubicado).forEach((c) => { const k = c.lat.toFixed(5) + "," + c.lon.toFixed(5); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); });
    grupos.forEach((g) => {
      const ic = icono(g), pos = [g[0].lat, g[0].lon], prioridad = g.some((c) => c.services.length) ? 1000 : 500;
      const m = ic ? L.marker(pos, { icon: ic, zIndexOffset: prioridad, title: g.length > 1 ? `${g.length} clientes` : g[0].nombre, alt: g[0].nombre })
        : L.circleMarker(pos, { radius: 6, weight: 2, color: "#fff", fillColor: "#3D6E8F", fillOpacity: .95 });
      m.bindPopup(() => (g.length > 1 ? globoGrupo(g, m) : globo(g[0])), { maxWidth: 300, maxHeight: Math.max(240, mapa.getSize().y - 80) });
      m.on("click", (e) => { if (marcando) { m.closePopup(); guardarMano(marcando, e.latlng); } });
      m.addTo(capa);
      g.forEach((c) => marcas.set(c.num, m));
    });
    if (abierta && marcas.has(abierta[0])) marcas.get(abierta[0]).openPopup();
    pintarLista(visibles); pintarEstado();
    if (mover) encuadrar(visibles);
  }
  function encuadrar(cuales) {
    const pts = (cuales || lista).filter(ubicado);
    if (!pts.length) return;
    // Al abrir se muestra la zona de trabajo: uno solo muy lejos no aleja todo el mapa.
    const cerca = pts.filter((c) => Math.abs(c.lat - ROSARIO[0]) < .25 && Math.abs(c.lon - ROSARIO[1]) < .3);
    mapa.fitBounds((cuales || !cerca.length ? pts : cerca).map((c) => [c.lat, c.lon]), { padding: [30, 30], maxZoom: 16 });
    encuadrado = true;
  }
  const etiquetas = (c) => (c.services.length ? `<span class="mcl-tag s">${c.services.length > 1 ? c.services.length + " services" : "Service pendiente"}</span>` : "") + (c.presupuestos.length ? `<span class="mcl-tag p">$ ${esc(c.presupuestos[0].estado)}</span>` : "");
  const dir = (c) => esc([c.direccion, c.localidad].filter(Boolean).join(", "));
  function pintarLista(visibles) {
    const MAX = 200, orden = visibles.slice().sort((a, b) => (b.services.length > 0) - (a.services.length > 0) || (b.presupuestos.length > 0) - (a.presupuestos.length > 0) || String(a.nombre).localeCompare(String(b.nombre), "es"));
    const caja = $(".mcl-lista");
    caja.innerHTML = !orden.length ? '<p class="status">Ningún cliente con ese filtro.</p>'
      : orden.slice(0, MAX).map((c) => `<button type="button" class="mcl-item" data-n="${esc(c.num)}"><b>${esc(c.nombre)}</b><small>N° ${esc(c.numero)} · ${dir(c)}</small>${etiquetas(c)}${ubicado(c) ? "" : '<small>Sin ubicar: tocá para marcarlo en el mapa</small>'}</button>`).join("")
        + (orden.length > MAX ? `<p class="subtitle">Se muestran ${MAX} de ${orden.length}: usá el buscador.</p>` : "");
    caja.querySelectorAll(".mcl-item").forEach((b) => b.addEventListener("click", () => ir(b.dataset.n)));
  }
  function ir(n) {
    const c = lista.find((x) => x.num === n);
    if (!c) return;
    if (!ubicado(c)) { marcar(c); return; }
    const m = marcas.get(n); if (!m) return;
    if (window.innerWidth < 900) $(".mcl-mapa-caja").scrollIntoView({ block: "center" });
    mapa.setView([c.lat, c.lon], Math.max(mapa.getZoom(), 16), { animate: false });
    m.openPopup();
    m.setPopupContent(globo(c));
  }
  function estado(t, mal) { $(".mcl-estado").innerHTML = `<p class="status${mal ? " err" : ""}">${esc(t)}</p>`; }
  function pintarEstado() {
    if (!datos) return;
    const avisos = [];
    if (datos.fallas.length) avisos.push(`<p class="status err">No se pudo leer: ${esc([...new Set(datos.fallas)].join(", "))}. El mapa puede estar incompleto; tocá «Actualizar».</p>`);
    if (sinCliente.length) avisos.push(`<details class="subtitle" style="margin:0 0 8px;"><summary>${sinCliente.length} service${sinCliente.length > 1 ? "s pendientes no coinciden" : " pendiente no coincide"} con ningún cliente de la base</summary>${sinCliente.slice(0, 60).map((s) => `<div>N° ${esc(s.numero_servicio)} · ${esc(s.cliente)} · ${esc(s.direccion)}</div>`).join("")}</details>`);
    $(".mcl-estado").innerHTML = avisoBusqueda + avisos.join("");
  }

  // ---------- Globo con la info ----------
  function globo(c) {
    const el = document.createElement("div"); el.className = "mcl-pop";
    const serv = (s) => `<p><b>${esc(String(s.tarea || "Sin detalle").slice(0, 160))}</b>N° ${esc(s.numero_servicio || "s/n")}${s.fecha_ingreso ? ` · cargado el ${esc(dia(s.fecha_ingreso))}` : ""}${s.tecnico_asignado ? ` · ${esc(s.tecnico_asignado)}` : ""}</p>`;
    const tel = String(c.telefono || "").trim(), marcable = (tel.match(/\d[\d\s-]{5,}/) || [""])[0].replace(/\D/g, "");
    el.innerHTML = `<h3>${esc(c.nombre)}</h3>
      <p class="sub">Cliente N° ${esc(c.numero)}${c.numero_abonado ? ` · Abonado ${esc(c.numero_abonado)}` : ""}${c.abonado === "inactivo" && conEstado ? " · <b>No activo</b>" : ""}</p>
      <p>${dir(c)}</p>${tel ? `<p>Tel. ${marcable ? `<a href="tel:${marcable}">${esc(tel)}</a>` : esc(tel)}</p>` : ""}
      <p class="sub">${c.ultima ? "Última visita: " + esc(dia(c.ultima)) : "Sin visitas registradas"}</p>
      ${c.services.length ? `<section class="s"><b>Service pendiente</b>${c.services.slice(0, 4).map(serv).join("")}</section>` : ""}
      ${c.hechos.length ? `<section><b>Service con parte hecho, sigue abierto en el sistema</b>${c.hechos.slice(0, 3).map((s) => `<p>N° ${esc(s.numero_servicio)} · parte del ${esc(dia(s.parte_fecha))}</p>`).join("")}</section>` : ""}
      ${c.presupuestos.length ? `<section class="p"><b>Presupuesto en curso</b>${c.presupuestos.slice(0, 4).map((p) => `<p><b>${esc(p.estado)}</b>${esc(p.titulo)}${p.fecha ? " · " + esc(diaTs(p.fecha)) : ""}${p.monto ? " · $ " + Math.round(p.monto).toLocaleString("es-AR") : ""}</p>`).join("")}</section>` : ""}
      ${c.aprox ? '<p class="sub">Ubicación aproximada: solo se encontró la calle.</p>' : ""}
      <div class="mcl-botones"><button type="button" class="principal" data-a="ficha">Ver ficha</button><a href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}" target="_blank" rel="noopener">Cómo llegar</a><button type="button" data-a="mover">Corregir ubicación</button></div>`;
    el.querySelector('[data-a="ficha"]').addEventListener("click", () => verFicha(c));
    el.querySelector('[data-a="mover"]').addEventListener("click", () => marcar(c));
    return el;
  }
  function globoGrupo(g, m) {
    const el = document.createElement("div"); el.className = "mcl-pop";
    el.innerHTML = `<h3>${g.length} clientes acá</h3><p class="sub">${dir(g[0])}</p>` + g.map((c, i) => `<button type="button" class="mcl-item" data-i="${i}"><b>${esc(c.nombre)}</b><small>N° ${esc(c.numero)} · ${esc(c.direccion)}</small>${etiquetas(c)}</button>`).join("");
    el.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); m.setPopupContent(globo(g[Number(b.dataset.i)])); }));
    return el;
  }
  async function verFicha(c) {
    irAPestana("tabInicioBtn");
    const caja = document.getElementById("inicioFichaCliente");
    caja.innerHTML = '<p class="status">Cargando la ficha…</p>';
    caja.scrollIntoView({ block: "start" });
    await datosParaFichaAdmin();
    mostrarFichaClienteAdmin(c.base);
    caja.scrollIntoView({ block: "start" });
  }

  // ---------- Marcar a mano ----------
  function marcar(c) {
    marcando = c; mapa.closePopup();
    $(".mcl-mapa").classList.toggle("marcando", !!c);
    const a = $(".mcl-aviso"); a.classList.toggle("hidden", !c);
    if (c) { a.querySelector("span").textContent = `Tocá en el mapa dónde queda ${c.nombre} (${[c.direccion, c.localidad].filter(Boolean).join(", ")})`; if (window.innerWidth < 900) $(".mcl-mapa-caja").scrollIntoView({ block: "center" }); }
  }
  async function guardarMano(c, p) {
    marcar(null);
    try {
      const r = await fetch("/api/geocode", { method: "POST", headers: cabeceras(), body: JSON.stringify({ accion: "mapa_mano", numero_cliente: c.numero, direccion: c.direccion, localidad: c.localidad, lat: p.lat, lon: p.lng }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Error " + r.status);
      Object.assign(datos.ubicaciones, d.ubicaciones);
      armar(); pintar();
      avisoAdmin(`Ubicación de ${c.nombre} guardada.`, "ok");
    } catch (e) { avisoAdmin("No se pudo guardar la ubicación: " + e.message, "err"); }
  }
  return { mostrar };
})();
