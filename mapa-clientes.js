// Panel → Clientes → Mapa de clientes. Reglas en mapa-clientes-utils.js; servidor en
// lib/mapa-clientes.js (por /api/geocode). Usa funciones de admin.html: va después de ese script.
window.MapaClientes = (function () {
  const U = window.MapaClientesUtils, esc = (t) => escapeHtmlAdmin(t == null ? "" : String(t));
  const ROSARIO = [-32.9468, -60.6393];
  let raiz, ml, mapa, globoAbierto = null, tres = true, listo = null, datos = null, lista = [], sinCliente = [], conEstado = false, filtro = "todos", marcando = null, buscando = false, cargando = false, encuadrado = false;
  let marcas = [], dibujo = 0, avisoBusqueda = "";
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

  const guardado = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } return null; };
  const E = window.MapaClientesEstilo, elegido = () => $(".mcl-estilo").value;
  const paleta = () => (elegido() === "auto" ? (document.documentElement.dataset.tema === "noche" ? "noche" : "claro") : elegido());

  function montar() {
    raiz = document.getElementById("mapaClientesRaiz");
    raiz.innerHTML = `
      <div class="mcl-barra">
        <input type="search" class="field-input mcl-buscar" placeholder="Buscar por nombre, N° o dirección" aria-label="Buscar cliente">
        <select class="field-input mcl-localidad" aria-label="Localidad"><option value="">Todas las localidades</option></select>
        <select class="field-input mcl-alarma" aria-label="Sistema de alarma"><option value="">Todas las alarmas</option></select>
        <select class="field-input mcl-comunica" aria-label="Comunicador o chip"><option value="">Comunicador</option></select>
        <select class="field-input mcl-activos hidden" aria-label="Estado del cliente"><option value="activo">Solo clientes activos</option><option value="">Activos y no activos</option></select>
        <select class="field-input mcl-estilo" aria-label="Aspecto del mapa"><option value="auto">Mapa: como el panel</option>${Object.entries(E.PALETAS).map(([k, p]) => `<option value="${k}">Mapa: ${p.nombre}</option>`).join("")}</select>
        <button type="button" class="btn-secondary-admin mcl-actualizar" style="width:auto;">↻ Actualizar</button>
      </div>
      <div class="mcl-chips" role="group" aria-label="Qué clientes mostrar"></div>
      <form class="mcl-ir" role="search"><label for="mclIrTexto">Ir a una dirección</label><input type="search" id="mclIrTexto" class="field-input" placeholder="Mitre 800, Córdoba y Oroño, o Mitre 800, Funes" maxlength="160" autocomplete="off"><button type="submit" class="btn-secondary-admin">Ir</button><span class="mcl-ir-aviso" role="status"></span></form>
      <div class="mcl-estado" role="status"></div>
      <div class="mcl-cuerpo">
        <div class="mcl-mapa-caja"><div class="mcl-mapa"></div><button type="button" class="mcl-3d" title="Edificios en 3D al acercarse">3D</button>
          <div class="mcl-giro" role="group" aria-label="Girar el mapa"><button type="button" data-g="-45" title="Girar a la izquierda" aria-label="Girar a la izquierda"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v5h5"/></svg></button><button type="button" data-g="45" title="Girar a la derecha" aria-label="Girar a la derecha"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/></svg></button><button type="button" class="mcl-vuelta" title="Dar la vuelta completa" aria-label="Dar la vuelta completa" aria-pressed="false">360°</button></div><div class="mcl-frente hidden" role="dialog" aria-label="Frente del cliente"></div><div class="mcl-aviso hidden"><span></span><button type="button">Cancelar</button></div></div>
        <div class="mcl-lista"></div>
      </div>
      <p class="subtitle" style="margin:8px 0 0;font-size:12px;">El mapa se inclina en 3D al acercarse; se gira con las flechas, con el botón derecho o con dos dedos, y «360°» da la vuelta completa. La altura de los edificios es la cargada en OpenStreetMap: donde falta, se dibujan bajos. Ubicaciones: Servicio Georef (argentina.gob.ar/georef) y OpenStreetMap. Presupuesto en curso: los del tablero Presupuesto sin terminar y los express de los últimos ${U.DIAS_EXPRESS} días sin respuesta cargada.</p>`;
    let t; $(".mcl-buscar").addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => pintar(true), 200); });
    $(".mcl-localidad").addEventListener("change", () => pintar(true));
    $(".mcl-alarma").addEventListener("change", () => pintar(true));
    $(".mcl-comunica").addEventListener("change", () => pintar(true));
    $(".mcl-activos").addEventListener("change", () => pintar());
    $(".mcl-actualizar").addEventListener("click", cargar);
    $(".mcl-aviso button").addEventListener("click", () => marcar(null));
    const previo = guardado("mapaClientesEstilo"); $(".mcl-estilo").value = E.PALETAS[previo] ? previo : "auto";
    tres = guardado("mapaClientes3d") !== "no";
    try {
      mapa = new ml.Map({ container: $(".mcl-mapa"), style: E.estilo(paleta()), center: [ROSARIO[1], ROSARIO[0]], zoom: 11.5, maxZoom: 19.5, maxPitch: 70, attributionControl: { compact: false } });
    } catch (e) {
      $(".mcl-mapa").innerHTML = '<p class="status err" style="padding:16px;">Este navegador no puede dibujar el mapa. Probá con Chrome o Edge actualizado y la aceleración por hardware activada. La lista de clientes funciona igual.</p>';
      mapa = null; $(".mcl-3d").remove(); $(".mcl-giro").remove(); $(".mcl-estilo").remove(); $(".mcl-ir").remove(); return;
    }
    mapa.on("error", (e) => console.warn("[mapa]", e && e.error && e.error.message)); // sin fondo, los clientes se ven igual
    mapa.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-left");
    mapa.addControl(new ml.ScaleControl({ maxWidth: 90 }), "bottom-left");
    listo = Promise.all([E.cargarLogos(), new Promise((ok) => (mapa.isStyleLoaded() ? ok() : mapa.once("style.load", ok)))]);
    $(".mcl-ir").addEventListener("submit", (e) => { e.preventDefault(); irADireccion(); });
    mapa.on("click", (e) => {
      if (marcando) { guardarMano(marcando, e.lngLat); return; }
      const t = mapa.getLayer("clientes") && mapa.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers: ["clientes", "clientes-pin"] })[0];
      const c = t && lista.find((x) => x.num === t.properties.n);
      if (c) abrir(c, globo(c));
    });
    ["clientes", "clientes-pin"].forEach((k) => {
      mapa.on("mouseenter", k, () => { mapa.getCanvas().style.cursor = "pointer"; });
      mapa.on("mouseleave", k, () => { mapa.getCanvas().style.cursor = ""; });
    });
    const lejos = () => $(".mcl-mapa").classList.toggle("lejos", mapa.getZoom() < E.ZOOM_PIN);
    mapa.on("zoom", lejos); lejos();
    // Al acercarse con la rueda o los dedos el mapa se inclina solo; al alejarse vuelve a plano.
    mapa.on("zoomend", (e) => {
      if (!e.originalEvent || !tres || marcando) return;
      const z = mapa.getZoom(), inclinado = mapa.getPitch() > 5;
      if (z >= 16 && !inclinado) setTimeout(() => { if (!mapa.isMoving()) mapa.easeTo({ pitch: 55, bearing: -20, duration: 700 }); }, 60);
      else if (z < 14.5 && inclinado) setTimeout(() => { if (!mapa.isMoving()) mapa.easeTo({ pitch: 0, bearing: 0, duration: 500 }); }, 60);
    });
    $(".mcl-estilo").addEventListener("change", () => { guardado("mapaClientesEstilo", elegido()); pintarEstilo(); });
    new MutationObserver(pintarEstilo).observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
    $(".mcl-3d").addEventListener("click", () => {
      tres = !tres; guardado("mapaClientes3d", tres ? "si" : "no"); pintar3d();
      if (!tres) mapa.easeTo({ pitch: 0, bearing: 0 }); else if (mapa.getZoom() >= 14.5) mapa.easeTo({ pitch: 55, bearing: -20 });
    });
    raiz.querySelectorAll(".mcl-giro [data-g]").forEach((b) => b.addEventListener("click", () => {
      frenar();
      rumbo = (mapa.isRotating() && rumbo != null ? rumbo : mapa.getBearing()) + Number(b.dataset.g);
      mapa.easeTo({ bearing: rumbo, duration: 450, ...eje() });
    }));
    $(".mcl-vuelta").addEventListener("click", () => (vuelta ? frenar() : darVuelta()));
    // Tocar el mapa, usar la rueda o cambiar de pestaña frena la vuelta.
    ["mousedown", "touchstart", "wheel"].forEach((ev) => mapa.getCanvasContainer().addEventListener(ev, frenar, { passive: true }));
    listo.then(pintar3d);
    document.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; if (marcando) marcar(null); else { frenar(); cerrarFrente(); } });
  }

  // ---------- Girar ----------
  // Se gira alrededor del último cliente abierto, si está a la vista; si no, del centro.
  let foco = null, vuelta = 0, rumbo = null;
  const enfocado = () => (foco && mapa.getBounds().contains([foco.lon, foco.lat]) ? foco : null);
  const eje = () => { const c = enfocado(); return c ? { around: [c.lon, c.lat] } : {}; };
  function frenar() {
    if (!vuelta) return;
    vuelta = 0; mapa.stop();
    const b = $(".mcl-vuelta"); b.setAttribute("aria-pressed", "false"); b.textContent = "360°";
  }
  function darVuelta() {
    const turno = vuelta = Date.now(), c = enfocado(), b = $(".mcl-vuelta"), SEGUNDOS = 24;
    b.setAttribute("aria-pressed", "true"); b.textContent = "❚❚";
    cerrar(); // el globo taparía los edificios
    mapa.once("moveend", () => {
      let antes = performance.now();
      const paso = (t) => {
        if (vuelta !== turno) return;
        if (!raiz.offsetParent) { frenar(); return; }
        mapa.setBearing(mapa.getBearing() + Math.min(100, Math.max(0, t - antes)) * 360 / (SEGUNDOS * 1000)); antes = t;
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    });
    mapa.easeTo({ ...(c ? { center: [c.lon, c.lat] } : {}), zoom: Math.max(mapa.getZoom(), tres ? 16.5 : 0), pitch: tres ? 58 : 0, duration: 700 });
  }

  function pintarEstilo() { listo.then(() => E.aplicar(mapa, paleta())); }
  function pintar3d() {
    $(".mcl-3d").setAttribute("aria-pressed", String(tres));
    mapa.setLayoutProperty("edificios-3d", "visibility", tres ? "visible" : "none");
  }

  async function mostrar() {
    if (!ml) {
      try { ml = await import("./vendor/maplibre/maplibre-gl.mjs"); } catch (e) { document.getElementById("mapaClientesRaiz").innerHTML = '<p class="status err">No se pudo cargar el mapa. Revisá la conexión y volvé a entrar.</p>'; return; }
    }
    if (!raiz) montar();
    if (mapa) mapa.resize();
    if (!marcando) cargar();
  }

  async function cargar() {
    if (cargando) return;
    cargando = true;
    estado("Cargando clientes, services y presupuestos…");
    const fallas = [];
    const pedir = (url, nombre) => fetch(url, { headers: cabeceras(), cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(); return r.json(); }).catch(() => { fallas.push(nombre); return null; });
    try {
      const [clientes, servicios, partes, instalaciones, presencias, historicas, sims, mapaDatos, equipos, fichas] = await Promise.all([
        pedir("/api/datos?coleccion=clientes", "clientes"), pedir("/api/servicios", "services pendientes"), pedir("/api/historial", "partes"),
        pedir("/api/historial?tipo=instalaciones", "instalaciones"), pedir("/api/recurso-uso?recurso=presencia&historial=1", "presencias en obra"),
        pedir("/api/datos?coleccion=visitas_historicas", "estado de los clientes"), pedir("/api/datos?coleccion=sims_instaladas", "SIMs"), pedir("/api/geocode?mapa=1", "ubicaciones y presupuestos"),
        pedir("/api/datos?coleccion=equipos_clientes", "sistemas de alarma"), pedir("/api/datos?coleccion=mi_sat&fichas=1", "datos de Mi SAT"),
      ]);
      if (!Array.isArray(clientes) || !clientes.length || !mapaDatos || !mapaDatos.ubicaciones) { estado("No se pudieron cargar los clientes o sus ubicaciones. Tocá «Actualizar» para probar de nuevo.", true); return; }
      const sem = armarFilasSemaforo({ clientes, partes, instalaciones, presencias, historicas, sims });
      conEstado = sem.fuenteAbonado === "oficina"; // el estado real; por la SIM no alcanza (hay clientes sin SIM)
      const comunica = {}, sistemas = U.sistemasDeClientes({ clientes, partes, equipos, fichas, sims, comunica }, window.EquipoCliente);
      datos = { sistemas, comunica, filas: sem.filas, clientes, servicios, partes, presupuestos: mapaDatos.presupuestos, claveFrente: mapaDatos.clave_frente || "", ubicaciones: mapaDatos.ubicaciones, fallas: fallas.concat(mapaDatos.incompletas || []) };
      $(".mcl-activos").classList.toggle("hidden", !conEstado);
      armar();
      const cuantos = {}; lista.forEach((c) => { const k = c.sistema ? c.sistema.marca : "-"; cuantos[k] = (cuantos[k] || 0) + 1; });
      const selA = $(".mcl-alarma"), previaA = selA.value;
      selA.innerHTML = '<option value="">Todas las alarmas</option>' + Object.keys(E.MARCAS).filter((k) => cuantos[k]).map((k) => `<option value="${k}">${k === "Otra" ? "Otra marca" : k} (${cuantos[k]})</option>`).join("") + (cuantos["-"] ? `<option value="-">Sin dato de alarma (${cuantos["-"]})</option>` : "");
      selA.value = previaA; if (selA.selectedIndex < 0) selA.value = "";
      const selC = $(".mcl-comunica"), previaC = selC.value, grupoC = (titulo, k, valores) => { const o = valores.map((v) => [v, lista.filter((c) => usa(c, k + v)).length]).filter((x) => x[1]); return o.length ? `<optgroup label="${titulo}">${o.map(([v, n]) => `<option value="${k + esc(v)}">${esc(v)} (${n})</option>`).join("")}</optgroup>` : ""; };
      const sinDato = lista.filter((c) => usa(c, "-")).length;
      selC.innerHTML = '<option value="">Comunicador</option>' + grupoC("Equipo", "e:", window.EquipoCliente.EQUIPO_COMUNICADORES) + grupoC("Chip", "c:", ["Claro", "Movistar", "Personal"]) + (sinDato ? `<option value="-">Sin dato (${sinDato})</option>` : "");
      selC.value = previaC; if (selC.selectedIndex < 0) selC.value = "";
      const sel = $(".mcl-localidad"), previa = sel.value, locs = new Map();
      lista.forEach((c) => { const k = U.norm(c.localidad); if (k && !locs.has(k)) locs.set(k, c.localidad); });
      sel.innerHTML = '<option value="">Todas las localidades</option>' + [...locs].sort((a, b) => a[1].localeCompare(b[1], "es")).map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join("");
      sel.value = locs.has(previa) ? previa : "";
      pintar();
      if (!encuadrado) encuadrar();
      buscarFaltantes();
    } catch (e) { estado("No se pudo cargar: " + e.message, true); } finally { cargando = false; }
  }
  function armar() { const r = U.armarClientes(datos); lista = r.lista; lista.forEach((c) => { c.sistema = datos.sistemas[c.num] || null; c.comunica = datos.comunica[c.num] || null; }); sinCliente = r.sinCliente; }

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

  // Filtro de comunicador: "e:equipo", "c:empresa del chip" o "-" (sin dato).
  const usa = (c, v) => (v === "-" ? !c.comunica : !!c.comunica && (v[0] === "e" ? c.comunica.equipo === v.slice(2) : c.comunica.chips.includes(v.slice(2))));
  const textoComunica = (k) => [k.equipo ? `<b>${esc(k.equipo)}</b>` : "", k.chips.length ? `chip ${esc(k.chips.join(" y "))}` : ""].filter(Boolean).join(" · ") + (k.fuente ? ` <span class="sub">${esc(k.fuente)}</span>` : "");

  // ---------- Dibujo ----------
  function base() {
    const co = $(".mcl-comunica").value, al = $(".mcl-alarma").value, q = U.norm($(".mcl-buscar").value).split(" ").filter(Boolean), loc = $(".mcl-localidad").value, soloActivos = conEstado && $(".mcl-activos").value === "activo";
    return lista.filter((c) => {
      // Uno con service o presupuesto se ve siempre, aunque figure de baja.
      if (soloActivos && c.abonado === "inactivo" && !c.services.length && !c.presupuestos.length) return false;
      if (loc && U.norm(c.localidad) !== loc) return false;
      if (al && (c.sistema ? c.sistema.marca : "-") !== al) return false;
      if (co && !usa(c, co)) return false;
      if (!q.length) return true;
      const t = U.norm([c.nombre, c.numero, c.numero_abonado, c.direccion, c.localidad].join(" "));
      return q.every((p) => t.includes(p));
    });
  }
  const aspecto = (g) => ({ servicio: g.some((c) => c.services.length), presupuesto: g.some((c) => c.presupuestos.length), cantidad: g.length, marca: g.length === 1 && g[0].sistema ? g[0].sistema.marca : "" });
  function icono(grupo, p) {
    const el = document.createElement("button");
    el.type = "button"; el.className = `mcl-marca${p.servicio ? " s" : ""}${p.presupuesto ? " p" : ""}`; el.title = grupo.length > 1 ? `${grupo.length} clientes` : grupo[0].nombre; el.setAttribute("aria-label", el.title);
    el.innerHTML = `<img src="${E.pin(p).url}" alt="" width="46" height="52">`;
    el.style.zIndex = p.servicio ? 3 : p.presupuesto ? 2 : 1;
    return el;
  }
  function pintar(mover, conservar) {
    const enBase = base(), regla = FILTROS.find((f) => f[0] === filtro)[3], visibles = enBase.filter(regla);
    $(".mcl-chips").innerHTML = FILTROS.map(([k, t, ic, f]) => `<button type="button" class="mcl-chip" data-f="${k}" aria-pressed="${k === filtro}">${ic}${t} <b>${enBase.filter(f).length}</b></button>`).join("");
    raiz.querySelectorAll(".mcl-chip").forEach((b) => b.addEventListener("click", () => { filtro = b.dataset.f; pintar(filtro !== "todos"); }));
    if (mapa) {
      // Mientras se ubican direcciones no se cierra el globo que se está leyendo.
      if (!conservar) cerrar();
      marcas.forEach((m) => m.remove()); marcas = [];
      // Los que comparten dirección (un edificio) van en un solo punto con la cantidad.
      const grupos = new Map(), simples = [];
      visibles.filter(ubicado).forEach((c) => { const k = c.lat.toFixed(5) + "," + c.lon.toFixed(5); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(c); });
      const turno = ++dibujo;
      // Los pines esperan a que estén los logos. Los que no tienen nada pendiente los dibuja el
      // mapa (son cientos); los demás son botones, siempre por encima.
      listo.then(() => {
        if (turno !== dibujo) return;
        grupos.forEach((g) => {
          const p = aspecto(g);
          if (g.length === 1 && !p.servicio && !p.presupuesto) { simples.push({ type: "Feature", properties: { n: g[0].num, i: E.sumarPin(mapa, p) }, geometry: { type: "Point", coordinates: [g[0].lon, g[0].lat] } }); return; }
          const el = icono(g, p);
          el.addEventListener("click", (e) => { e.stopPropagation(); if (marcando) guardarMano(marcando, { lat: g[0].lat, lng: g[0].lon }); else abrir(g[0], g.length > 1 ? globoGrupo(g) : globo(g[0])); });
          marcas.push(new ml.Marker({ element: el, anchor: "bottom", offset: [0, 4] }).setLngLat([g[0].lon, g[0].lat]).addTo(mapa));
        });
        mapa.getSource("clientes").setData({ type: "FeatureCollection", features: simples });
      });
    }
    pintarLista(visibles); pintarEstado();
    if (mover) encuadrar(visibles);
  }
  function encuadrar(cuales) {
    const pts = (cuales || lista).filter(ubicado);
    if (!pts.length || !mapa) return;
    // Al abrir se muestra la zona de trabajo: uno solo muy lejos no aleja todo el mapa.
    const cerca = pts.filter((c) => Math.abs(c.lat - ROSARIO[0]) < .25 && Math.abs(c.lon - ROSARIO[1]) < .3);
    const limites = new ml.LngLatBounds();
    (cuales || !cerca.length ? pts : cerca).forEach((c) => limites.extend([c.lon, c.lat]));
    mapa.fitBounds(limites, { padding: 45, maxZoom: 15.5, pitch: 0, bearing: 0, duration: 0 });
    encuadrado = true;
  }
  const etiquetas = (c) => (c.sistema ? E.insignia(c.sistema.marca) : "") + (c.services.length ? `<span class="mcl-tag s">${c.services.length > 1 ? c.services.length + " services" : "Service pendiente"}</span>` : "") + (c.presupuestos.length ? `<span class="mcl-tag p">$ ${esc(c.presupuestos[0].estado)}</span>` : "");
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
    if (!mapa) { verFicha(c); return; }
    if (!ubicado(c)) { marcar(c); return; }
    if (window.innerWidth < 900) $(".mcl-mapa-caja").scrollIntoView({ block: "center" });
    acercar(c);
  }
  // Vuela hasta el cliente; con el 3D prendido llega inclinado, a la altura de los edificios.
  function acercar(c, el) {
    frenar();
    abrir(c, el || globo(c));
    mapa.flyTo({ center: [c.lon, c.lat], zoom: Math.max(mapa.getZoom(), 17.2), pitch: tres ? 58 : 0, bearing: tres ? -20 : 0, offset: [0, mapa.getContainer().clientHeight * (el ? .08 : .36)], duration: 1600 });
  }
  // ---------- Ir a una dirección ----------
  // Lleva el mapa a cualquier dirección y deja una marca; desde ahí se sigue moviendo normal.
  let marcaIr = null, turnoIr = 0;
  function quitarIr() { if (marcaIr) { marcaIr.remove(); marcaIr = null; } }
  async function irADireccion() {
    const texto = $("#mclIrTexto").value.trim(), aviso = $(".mcl-ir-aviso"), decir = (t, mal) => { aviso.textContent = t; aviso.classList.toggle("err", !!mal); };
    if (!texto) { decir("Escribí una dirección.", true); return; }
    const sel = $(".mcl-localidad"), pedido = U.leerDireccion(texto, sel.value ? sel.selectedOptions[0].textContent : "", [...new Set(lista.map((c) => c.localidad))]);
    const turno = ++turnoIr, boton = $(".mcl-ir button"); boton.disabled = true; decir("Buscando…");
    try {
      const r = await fetch("/api/geocode", { method: "POST", headers: cabeceras(), body: JSON.stringify({ accion: "mapa_direccion", ...pedido }) }), d = await r.json().catch(() => ({}));
      if (turno !== turnoIr) return;
      if (!r.ok) throw new Error(d.error || "Error " + r.status);
      if (!d.lugar) { decir(`No se encontró «${[pedido.direccion, pedido.localidad].filter(Boolean).join(", ")}». Revisá la calle o agregá la localidad después de una coma.`, true); return; }
      decir(""); mostrarLugar(d.lugar);
    } catch (e) { decir("No se pudo buscar: " + e.message, true); } finally { boton.disabled = false; }
  }
  function mostrarLugar(l) {
    quitarIr();
    const punto = { lat: l.lat, lon: l.lon, nombre: l.nombre, direccion: "", localidad: "" };
    const el = document.createElement("button"); el.type = "button"; el.className = "mcl-meta"; el.title = l.nombre; el.setAttribute("aria-label", l.nombre);
    el.addEventListener("click", (e) => { e.stopPropagation(); abrir(punto, globoLugar(punto, l.aprox)); });
    marcaIr = new ml.Marker({ element: el }).setLngLat([l.lon, l.lat]).addTo(mapa);
    if (window.innerWidth < 900) $(".mcl-mapa-caja").scrollIntoView({ block: "center" });
    acercar(punto, globoLugar(punto, l.aprox));
  }
  function globoLugar(p, aprox) {
    const el = document.createElement("div"), para = marcando; el.className = "mcl-pop";
    el.innerHTML = `<h3>${esc(p.nombre)}</h3>${aprox ? '<p class="sub">Ubicación aproximada: no se encontró el punto exacto.</p>' : ""}
      <div class="mcl-botones">${para ? `<button type="button" class="principal" data-a="aca">${esc(para.nombre)} queda acá</button>` : ""}<a href="${urlPano(p)}" target="_blank" rel="noopener" data-a="frente">📷 Ver el frente</a><a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}" target="_blank" rel="noopener">Cómo llegar</a><button type="button" data-a="quitar">Quitar marca</button></div>`;
    if (para) el.querySelector('[data-a="aca"]').addEventListener("click", () => { quitarIr(); guardarMano(para, { lat: p.lat, lng: p.lon }); });
    el.querySelector('[data-a="frente"]').addEventListener("click", (e) => { if (datos && datos.claveFrente) { e.preventDefault(); verFrente(p); } });
    el.querySelector('[data-a="quitar"]').addEventListener("click", () => { cerrar(); quitarIr(); });
    return el;
  }
  function cerrar() { if (globoAbierto) { globoAbierto.remove(); globoAbierto = null; } }
  function abrir(c, el) {
    cerrar(); foco = c;
    el.style.maxHeight = Math.max(200, mapa.getContainer().clientHeight * .86 - 95) + "px";
    globoAbierto = new ml.Popup({ maxWidth: "300px", offset: { bottom: [0, -46], "bottom-left": [0, -46], "bottom-right": [0, -46], top: [0, 8], "top-left": [0, 8], "top-right": [0, 8], left: [20, -26], right: [-20, -26] }, focusAfterOpen: false }).setLngLat([c.lon, c.lat]).setDOMContent(el).addTo(mapa);
    const caja = $(".mcl-mapa-caja"); caja.classList.add("con-globo");
    globoAbierto.on("close", () => caja.classList.remove("con-globo"));
  }
  function estado(t, mal) { $(".mcl-estado").innerHTML = `<p class="status${mal ? " err" : ""}">${esc(t)}</p>`; }
  function pintarEstado() {
    if (!datos) return;
    const avisos = [];
    if (datos.fallas.length) avisos.push(`<p class="status err">No se pudo leer: ${esc([...new Set(datos.fallas)].join(", "))}. El mapa puede estar incompleto; tocá «Actualizar».</p>`);
    if (sinCliente.length) avisos.push(`<details class="subtitle" style="margin:0 0 8px;"><summary>${sinCliente.length} service${sinCliente.length > 1 ? "s pendientes no coinciden" : " pendiente no coincide"} con ningún cliente de la base</summary>${sinCliente.slice(0, 60).map((s) => `<div>N° ${esc(s.numero_servicio)} · ${esc(s.cliente)} · ${esc(s.direccion)}</div>`).join("")}</details>`);
    $(".mcl-estado").innerHTML = avisoBusqueda + avisos.join("");
  }

  // ---------- Frente del cliente (Google Street View) ----------
  const urlPano = (c) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${c.lat},${c.lon}`;
  function verFrente(c) {
    const caja = $(".mcl-frente");
    caja.innerHTML = `<header><div><b>${esc(c.nombre)}</b><small>${dir(c)}</small></div><a href="${urlPano(c)}" target="_blank" rel="noopener">Abrir en Google Maps</a><button type="button" aria-label="Cerrar">×</button></header>
      <iframe title="Street View" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" src="https://www.google.com/maps/embed/v1/streetview?key=${encodeURIComponent(datos.claveFrente)}&location=${c.lat},${c.lon}&fov=80&language=es"></iframe>
      <p>Arrastrá para girar hacia el frente. Es la foto de Google más cercana al punto: puede ser vieja o faltar en algunas calles.</p>`;
    caja.classList.remove("hidden");
    caja.querySelector("button").addEventListener("click", cerrarFrente);
    caja.querySelector("button").focus();
  }
  function cerrarFrente() { const caja = $(".mcl-frente"); caja.classList.add("hidden"); caja.innerHTML = ""; }

  // ---------- Globo con la info ----------
  function globo(c) {
    const el = document.createElement("div"); el.className = "mcl-pop";
    const serv = (s) => `<p><b>${esc(String(s.tarea || "Sin detalle").slice(0, 160))}</b>N° ${esc(s.numero_servicio || "s/n")}${s.fecha_ingreso ? ` · cargado el ${esc(dia(s.fecha_ingreso))}` : ""}${s.tecnico_asignado ? ` · ${esc(s.tecnico_asignado)}` : ""}</p>`;
    const tel = String(c.telefono || "").trim(), marcable = (tel.match(/\d[\d\s-]{5,}/) || [""])[0].replace(/\D/g, "");
    el.innerHTML = `<h3>${esc(c.nombre)}</h3>
      <p class="sub">Cliente N° ${esc(c.numero)}${c.numero_abonado ? ` · Abonado ${esc(c.numero_abonado)}` : ""}${c.abonado === "inactivo" && conEstado ? " · <b>No activo</b>" : ""}</p>
      <p>${dir(c)}</p>${tel ? `<p>Tel. ${marcable ? `<a href="tel:${marcable}">${esc(tel)}</a>` : esc(tel)}</p>` : ""}
      <p>${c.sistema ? `Alarma: ${E.insignia(c.sistema.marca)} <span class="sub">${c.sistema.probable ? "probable, " : ""}${esc(c.sistema.fuente)}</span>` : '<span class="sub">Alarma: sin dato (se carga en la ficha)</span>'}</p>
      ${c.comunica ? `<p>Comunica: ${textoComunica(c.comunica)}</p>` : ""}
      <p class="sub">${c.ultima ? "Última visita: " + esc(dia(c.ultima)) : "Sin visitas registradas"}</p>
      ${c.services.length ? `<section class="s"><b>Service pendiente</b>${c.services.slice(0, 4).map(serv).join("")}</section>` : ""}
      ${c.hechos.length ? `<section><b>Service con parte hecho, sigue abierto en el sistema</b>${c.hechos.slice(0, 3).map((s) => `<p>N° ${esc(s.numero_servicio)} · parte del ${esc(dia(s.parte_fecha))}</p>`).join("")}</section>` : ""}
      ${c.presupuestos.length ? `<section class="p"><b>Presupuesto en curso</b>${c.presupuestos.slice(0, 4).map((p) => `<p><b>${esc(p.estado)}</b>${esc(p.titulo)}${p.fecha ? " · " + esc(diaTs(p.fecha)) : ""}${p.monto ? " · $ " + Math.round(p.monto).toLocaleString("es-AR") : ""}</p>`).join("")}</section>` : ""}
      ${c.aprox ? '<p class="sub">Ubicación aproximada: solo se encontró la calle.</p>' : ""}
      <div class="mcl-botones"><button type="button" class="principal" data-a="ficha">Ver ficha</button><a href="${urlPano(c)}" target="_blank" rel="noopener" data-a="frente">📷 Ver el frente</a><a href="https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}" target="_blank" rel="noopener">Cómo llegar</a>${mapa && tres ? '<button type="button" data-a="tres">Ver en 3D</button>' : ""}<button type="button" data-a="mover">Corregir ubicación</button></div>`;
    el.querySelector('[data-a="ficha"]').addEventListener("click", () => verFicha(c));
    // Con la clave de Google cargada se ve acá mismo; sin clave, el enlace abre Street View en otra pestaña.
    el.querySelector('[data-a="frente"]').addEventListener("click", (e) => { if (datos.claveFrente && mapa) { e.preventDefault(); verFrente(c); } });
    const b3 = el.querySelector('[data-a="tres"]'); if (b3) b3.addEventListener("click", () => acercar(c));
    el.querySelector('[data-a="mover"]').addEventListener("click", () => marcar(c));
    return el;
  }
  function globoGrupo(g) {
    const el = document.createElement("div"); el.className = "mcl-pop";
    el.innerHTML = `<h3>${g.length} clientes acá</h3><p class="sub">${dir(g[0])}</p>` + g.map((c, i) => `<button type="button" class="mcl-item" data-i="${i}"><b>${esc(c.nombre)}</b><small>N° ${esc(c.numero)} · ${esc(c.direccion)}</small>${etiquetas(c)}</button>`).join("");
    el.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", (e) => { e.stopPropagation(); const c = g[Number(b.dataset.i)]; abrir(c, globo(c)); }));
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
    frenar(); marcando = c; cerrar(); cerrarFrente();
    $(".mcl-mapa").classList.toggle("marcando", !!c);
    const a = $(".mcl-aviso"); a.classList.toggle("hidden", !c);
    if (c) { a.querySelector("span").textContent = `Tocá en el mapa dónde queda ${c.nombre} (${[c.direccion, c.localidad].filter(Boolean).join(", ")}), o escribí arriba otra dirección`; if (window.innerWidth < 900) $(".mcl-mapa-caja").scrollIntoView({ block: "center" }); }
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
