// ============================================================
// LÍNEA DE TIEMPO DEL CLIENTE
//
// Junta en una sola lista todo lo que pasó con un cliente: servicios
// técnicos, cambios de batería, instalaciones, presupuestos (express y de
// Tareas), pedidos desde Mi SAT y el formulario web, SIMs, comodatos y
// encuestas. La ficha del cliente (APP y panel) la dibuja como una línea
// de tiempo; cada evento trae su detalle para la ventanita.
//
// armarEventos() es pura (se prueba sin red). leerFuentes() trae los datos
// del backend nuevo (D1) y del repo de datos (GitHub), con un caché corto
// para que abrir varias fichas seguidas no repita las mismas lecturas.
// ============================================================
const EquipoCliente = require("../equipo-utils.js");

const sinAcentos = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const normNombre = (t) => sinAcentos(t).replace(/[^a-z0-9]+/g, " ").trim();
const normNumero = (n) => String(n == null ? "" : n).replace(/\D/g, "").replace(/^0+/, "");
const txt = (v, n = 400) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
// Textos largos del detalle: se respetan los renglones (ej.: el listado de zonas de un parte).
const largo = (v, n) => String(v == null ? "" : v).replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
const pesos = (v) => {
  const n = Number(String(v == null ? "" : v).replace(/[^\d.,-]/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) && n ? "$ " + Math.round(n).toLocaleString("es-AR") : "";
};

// Fecha y hora en Argentina (UTC-3) de lo que guarda el sistema:
// "2026-10-02" (ya local), "2026-09-17 20:25:36" (UTC, D1), ISO con Z, o milisegundos.
function fechaHoraLocal(v) {
  if (v == null || v === "") return { fecha: "", hora: "" };
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return { fecha: v.trim(), hora: "" };
  let ms;
  if (typeof v === "number") ms = v;
  else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v)) ms = Date.parse(v.replace(" ", "T") + "Z");
  else ms = Date.parse(v);
  if (!Number.isFinite(ms)) return { fecha: String(v).slice(0, 10), hora: "" };
  const d = new Date(ms - 3 * 3600 * 1000).toISOString();
  return { fecha: d.slice(0, 10), hora: d.slice(11, 16) };
}

// Fotos de un parte: una o varias URLs en el mismo campo.
const urls = (v) => String(v || "").split(/[\s,;]+/).filter((u) => /^https?:\/\/|^\/api\//.test(u));

const TIPOS = {
  servicio: "Servicio técnico",
  bateria: "Cambio de batería",
  instalacion: "Instalación",
  presupuesto: "Presupuesto",
  solicitud: "Solicitud",
  sim: "SIM",
  comodato: "Comodato",
  encuesta: "Encuesta",
  tarea: "Tarea",
};

const ESTADOS_TAREA = { pendiente: "Pendiente", espera: "En espera", proceso: "En proceso", realizada: "Realizada", terminada: "Terminada" };
const ACCIONES_SIM = {
  usar: "SIM instalada", alta: "SIM dada de alta", reemplazar: "Cambio de SIM", retirar_de_registro: "SIM retirada",
  baja: "SIM dada de baja", editar_instalada: "Datos de la SIM corregidos", corregir_numero: "Número de SIM corregido",
};
const TIPOS_SOLICITUD_MISAT = { viaje: "Aviso de viaje", llamadas: "Cambio del listado de llamadas", palabra_clave: "Cambio de palabra clave" };

/**
 * cliente: { numero_cliente, nombre, direccion }
 * f: { partes, instalaciones, encuestas, comodatos, emergencias, simsHistorial,
 *      presupuestosExpress, tareas, pedidosService, solicitudesMiSat }
 * Devuelve [{ id, tipo, etiqueta, fecha, hora, titulo, resumen, quien, estado, detalle: [[k,v]], fotos: [url], links: [{texto,url}] }]
 * ordenado de lo más nuevo a lo más viejo.
 */
function armarEventos(cliente, f) {
  const num = normNumero(cliente && cliente.numero_cliente);
  const nom = normNombre(cliente && cliente.nombre);
  const dir = normNombre(cliente && cliente.direccion);
  const esDelCliente = (numero, nombre) => (num && normNumero(numero) === num) || (!!nom && normNombre(nombre) === nom);
  // Cuando el registro trae N° de cliente y es otro, no se lo empareja por nombre (homónimos).
  const esDelClienteEstricto = (numero, nombre) => (normNumero(numero) ? !!num && normNumero(numero) === num : !!nom && normNombre(nombre) === nom);
  const ev = [];
  const agregar = (e) => {
    if (!e.fecha) return;
    ev.push({ hora: "", resumen: "", quien: "", estado: "", detalle: [], fotos: [], links: [], ...e, etiqueta: TIPOS[e.tipo] || e.tipo });
  };
  const lista = (x) => (Array.isArray(x) ? x : []);

  // ---------- Partes: servicio técnico / cambio de batería / instalación ----------
  const partesCliente = lista(f.partes).filter((p) => esDelClienteEstricto(p.numero_cliente, p.cliente));
  const idsPartes = new Map();
  partesCliente.forEach((p) => {
    const mats = [p.materiales, p.materiales_otros].filter(Boolean).join(", ");
    const bat = EquipoCliente.bateriaDeParte({ ...p, materiales: mats, es_instalacion: !!p.es_instalacion });
    const cambioBat = bat && (bat.fuente === "materiales" || bat.fuente === "hecho");
    const tipo = p.es_instalacion ? "instalacion" : cambioBat ? "bateria" : "servicio";
    const tecnicos = [p.tecnico, p.tecnico_segundo].filter(Boolean).join(" y ");
    const importe = pesos(p.importe);
    const final = pesos(p.costo_final);
    idsPartes.set(String(p.id), p);
    agregar({
      id: "parte:" + p.id, tipo, fecha: txt(p.fecha, 10), hora: txt(p.hora_entrada, 5),
      titulo: (p.es_instalacion ? "Instalación" : cambioBat ? "Cambio de batería" : "Servicio") + (txt(p.numero_servicio, 30) ? ` N° ${txt(p.numero_servicio, 30)}` : ""),
      resumen: txt(p.tarea || p.observaciones, 140), quien: tecnicos,
      detalle: [
        ["N° de servicio", txt(p.numero_servicio, 30)],
        ["Técnico", tecnicos],
        ["Horario", [txt(p.hora_entrada, 5), txt(p.hora_salida, 5)].filter(Boolean).join(" a ")],
        ["Trabajo", largo(p.tarea, 1500)],
        ["Observaciones", largo(p.observaciones, 1500)],
        ["Materiales", txt(mats, 800)],
        ["SIM", txt(p.sim_instalada_texto, 200)],
        ["Imprevisto", largo(p.imprevisto, 400)],
        ["Importe", importe],
        ["Cobrado", final && final !== importe ? final : ""],
        ["Forma de pago", txt(p.forma_pago, 80)],
        ["Presupuesto", txt(p.numero_presupuesto, 40)],
        ["Firmó", [txt(p.firma_aclaracion, 80), txt(p.firma_cargo, 60)].filter(Boolean).join(" · ")],
      ].filter((x) => x[1]),
      fotos: urls(p.foto_ref),
    });
  });

  // ---------- Instalaciones (obras abiertas/cerradas desde la APP) ----------
  lista(f.instalaciones).filter((i) => i.estado !== "borrada" && esDelClienteEstricto(i.numero_cliente, i.cliente)).forEach((i) => {
    const cierre = fechaHoraLocal(i.cerrada_en);
    agregar({
      id: "inst:" + i.id, tipo: "instalacion", fecha: txt(i.fecha, 10) || fechaHoraLocal(i.creado_en).fecha, hora: txt(i.hora, 5),
      titulo: "Obra de instalación", resumen: txt(i.observaciones, 140) || (i.estado === "cerrada" ? "Instalación terminada" : "Instalación en curso"),
      quien: txt(i.tecnico, 60), estado: i.estado === "cerrada" ? "Terminada" : "En curso",
      detalle: [
        ["Técnico", txt(i.tecnico, 60)],
        ["Dirección", txt(i.direccion, 150)],
        ["Estado", i.estado === "cerrada" ? `Terminada el ${cierre.fecha.split("-").reverse().join("/")}` : "En curso"],
        ["Observaciones", largo(i.observaciones, 1500)],
      ].filter((x) => x[1]),
    });
  });

  // ---------- Encuestas (van atadas a un parte del cliente) ----------
  lista(f.encuestas).filter((e) => idsPartes.has(String(e.parte_id)) || (!e.parte_id && nom && normNombre(e.cliente) === nom)).forEach((e) => {
    const p = idsPartes.get(String(e.parte_id));
    const fh = fechaHoraLocal(e.creado_en);
    const estrellas = Math.max(0, Math.min(5, Number(e.puntaje) || 0));
    agregar({
      id: "enc:" + e.id, tipo: "encuesta", fecha: fh.fecha, hora: fh.hora,
      titulo: "Encuesta de satisfacción", resumen: `${"★".repeat(estrellas)}${"☆".repeat(5 - estrellas)} · ${estrellas} de 5`,
      quien: txt(e.tecnico, 60),
      detalle: [["Puntaje", `${estrellas} de 5`], ["Técnico", txt(e.tecnico, 60)], ["Servicio del", p ? txt(p.fecha, 10).split("-").reverse().join("/") : txt(e.fecha_parte, 10)]].filter((x) => x[1]),
    });
  });

  // ---------- Comodatos (no guardan N° de cliente: por nombre o dirección) ----------
  lista(f.comodatos).filter((k) => (nom && normNombre(k.comodatario) === nom) || (dir && dir.length > 5 && normNombre(k.direccion) === dir)).forEach((k) => {
    const fh = fechaHoraLocal(k.creado_en);
    agregar({
      id: "com:" + k.id, tipo: "comodato", fecha: fh.fecha, hora: fh.hora,
      titulo: "Contrato de comodato", resumen: txt(k.articulos, 140), quien: txt(k.tecnico, 60),
      detalle: [["Equipos", txt(k.articulos, 800)], ["Firmó", [txt(k.firma_aclaracion, 80), txt(k.firma_cargo, 60)].filter(Boolean).join(" · ")], ["Técnico", txt(k.tecnico, 60)], ["Abono", pesos(k.abono)]].filter((x) => x[1]),
      links: /^https?:\/\/|^\/api\//.test(String(k.pdf_ref || "")) ? [{ texto: "Ver contrato (PDF)", url: k.pdf_ref }] : [],
    });
  });

  // ---------- SIMs ----------
  // Desde el 05/12/2026 cada movimiento guarda el N° de cliente (triggers en D1, ver
  // herramientas/migracion-sims-historial-numero-cliente.sql); los viejos sin N°, por nombre.
  const SIM_SALE = ["retirar_de_registro", "baja", "corregir_numero"];
  lista(f.simsHistorial).filter((s) => ACCIONES_SIM[s.accion] && esDelClienteEstricto(s.numero_cliente, SIM_SALE.includes(s.accion) ? s.cliente_anterior || s.cliente : s.cliente)).forEach((s) => {
    agregar({
      id: "sim:" + s.id, tipo: "sim", fecha: txt(s.fecha, 10), hora: txt(s.hora, 5),
      titulo: ACCIONES_SIM[s.accion], resumen: [txt(s.numero, 30), txt(s.empresa, 30)].filter(Boolean).join(" · "), quien: txt(s.tecnico, 60),
      detalle: [
        ["Línea", txt(s.numero, 30)], ["Compañía", txt(s.empresa, 30)], ["Técnico", txt(s.tecnico, 60)],
        ["Línea retirada", [txt(s.sim_retirada, 30), txt(s.empresa_retirada, 30)].filter(Boolean).join(" · ")],
        ["N° de servicio", txt(s.numero_servicio, 30)],
      ].filter((x) => x[1]),
    });
  });

  // ---------- Presupuestos express ----------
  lista(f.presupuestosExpress).filter((p) => esDelClienteEstricto(p.numero_cliente, p.cliente)).forEach((p) => {
    const fh = fechaHoraLocal(p.fecha);
    agregar({
      id: "pre:" + p.numero, tipo: "presupuesto", fecha: fh.fecha, hora: fh.hora,
      titulo: `Presupuesto ${txt(p.numero, 20)}`, resumen: [txt(p.titulo, 100), pesos(p.total)].filter(Boolean).join(" · "), quien: txt(p.emitido_por, 60),
      detalle: [
        ["Número", txt(p.numero, 20)], ["Qué", txt(p.titulo, 200)], ["Materiales", pesos(p.total_materiales)], ["Mano de obra", pesos(p.mano_obra)],
        ["Total", pesos(p.total)], ["Abono", pesos(p.abono)], ["Forma de pago", txt(p.forma_pago, 120)], ["Hecho por", txt(p.emitido_por, 60)],
      ].filter((x) => x[1]),
      links: p.pdf_id ? [{ texto: "Ver presupuesto (PDF)", url: `/api/foto?id=${encodeURIComponent(p.pdf_id)}&tipo=pdf` }] : [],
    });
  });

  // ---------- Tareas (las del tablero de presupuestos cuentan como presupuesto) ----------
  lista(f.tareas).filter((t) => t && t.cliente && typeof t.cliente === "object" && esDelClienteEstricto(t.cliente.numero, t.cliente.nombre)).forEach((t) => {
    const fh = fechaHoraLocal(t.creada);
    const esPres = t.tablero === "presupuesto" || !!t.presupuesto;
    const pr = t.presupuesto && typeof t.presupuesto === "object" ? t.presupuesto : null;
    const resultado = pr ? (pr.resultado === "aprobado" ? "Aprobado" : pr.resultado === "rechazado" ? "Rechazado" : txt(pr.resultado, 30)) : "";
    const estado = resultado || ESTADOS_TAREA[t.estado] || txt(t.estado, 30);
    agregar({
      id: "tarea:" + t.id, tipo: esPres ? "presupuesto" : "tarea", fecha: fh.fecha, hora: fh.hora,
      titulo: txt(t.titulo, 100) || (esPres ? "Presupuesto" : "Tarea"), resumen: txt(t.desc, 140), quien: txt(t.creador, 60), estado,
      detalle: [
        ["Tarea", txt(t.titulo, 300)], ["Descripción", largo(t.desc, 1200)], ["Estado", ESTADOS_TAREA[t.estado] || txt(t.estado, 30)],
        ["Resultado", resultado], ["Monto", pr ? pesos(pr.monto) : ""], ["Motivo", pr ? txt(pr.motivo, 300) : ""],
        ["Respondió", pr ? txt(pr.por, 60) : ""], ["Asignada a", lista(t.asignados).map((a) => txt(a, 40)).join(", ")], ["Creada por", txt(t.creador, 60)],
      ].filter((x) => x[1]),
    });
  });

  // ---------- Pedidos de service desde Mi SAT ----------
  lista(f.pedidosService).filter((p) => num && normNumero(p.numero_cliente) === num).forEach((p) => {
    const fh = fechaHoraLocal(p.creado_en);
    agregar({
      id: "mps:" + p.id, tipo: "solicitud", fecha: fh.fecha, hora: fh.hora,
      titulo: "Pidió un service desde Mi SAT", resumen: txt(p.tarea, 140), estado: txt(p.estado, 30) === "recibido" ? "Recibido" : txt(p.estado, 30),
      detalle: [["Qué pasa", largo(p.tarea, 800)], ["Cuándo prefiere", txt(p.preferencia, 150)], ["Teléfono", txt(p.telefono, 30)], ["Origen", "Mi SAT"]].filter((x) => x[1]),
    });
  });
  // Otros pedidos de Mi SAT (viaje, listado de llamadas, palabra clave). Nunca se muestran
  // los datos del pedido: la palabra clave va cifrada y no tiene por qué salir de ahí.
  lista(f.solicitudesMiSat).filter((s) => num && normNumero(s.numero_cliente) === num).forEach((s) => {
    const fh = fechaHoraLocal(s.creado_en);
    const label = TIPOS_SOLICITUD_MISAT[s.tipo] || "Pedido";
    const estado = s.estado === "pendiente" ? "Pendiente" : s.estado === "hecha" || s.estado === "hecho" ? "Hecho" : txt(s.estado, 30);
    agregar({
      id: "msol:" + s.id, tipo: "solicitud", fecha: fh.fecha, hora: fh.hora,
      titulo: `${label} (Mi SAT)`, resumen: estado ? `Estado: ${estado}` : "", estado,
      detalle: [["Pedido", label], ["Estado", estado], ["Origen", "Mi SAT"]].filter((x) => x[1]),
    });
  });

  // ---------- Formulario web / agenda de emergencias ----------
  // Los de Mi SAT ya entran arriba (se agendan con «(Cliente N° X · Mi SAT)» en el nombre).
  lista(f.emergencias).filter((e) => {
    const nombre = String(e.cliente || "");
    if (/·\s*Mi SAT\)/.test(nombre)) return false;
    const m = nombre.match(/Cliente N°\s*(\d+)/i);
    if (m) return !!num && normNumero(m[1]) === num;
    return !!nom && normNombre(nombre) === nom;
  }).forEach((e) => {
    const fh = fechaHoraLocal(e.fecha_carga);
    const web = !e.cargado_por || /formulario|web|p[uú]blic/i.test(e.cargado_por);
    agregar({
      id: "em:" + e.id, tipo: "solicitud", fecha: fh.fecha || txt(e.fecha_deseada, 10), hora: fh.hora,
      titulo: web ? "Pidió un service (formulario web)" : "Servicio de emergencia agendado", resumen: txt(e.tarea, 140), quien: web ? "" : txt(e.cargado_por, 60),
      estado: e.revisado ? "Revisado" : "Sin revisar",
      detalle: [["Pedido", largo(e.tarea, 800)], ["Para el día", txt(e.fecha_deseada, 10).split("-").reverse().join("/")], ["Hora", txt(e.hora_deseada, 10)], ["Teléfono", txt(e.telefono, 30)], ["Cargado por", web ? "El cliente, desde la web" : txt(e.cargado_por, 60)]].filter((x) => x[1]),
    });
  });

  return ev.sort((a, b) => `${b.fecha} ${b.hora || "99:99"}`.localeCompare(`${a.fecha} ${a.hora || "99:99"}`));
}

// ---------- Lectura de las fuentes ----------
let cacheFuentes = null; // { ts, datos }
const VIDA_CACHE = 60 * 1000;

async function leerJsonGithub(ruta, porDefecto) {
  const { GITHUB_DATA_TOKEN, GITHUB_DATA_REPO } = process.env;
  if (!GITHUB_DATA_TOKEN || !GITHUB_DATA_REPO) return porDefecto;
  const r = await fetch(`https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${ruta}`, {
    headers: { Authorization: `Bearer ${GITHUB_DATA_TOKEN}`, Accept: "application/vnd.github.raw" }, signal: AbortSignal.timeout(10000),
  });
  if (r.status === 404) return porDefecto;
  if (!r.ok) throw new Error("No se pudo leer " + ruta);
  try { return JSON.parse(await r.text()); } catch (e) { return porDefecto; }
}

async function leerFuentes({ backendUrl, headers, forzar }) {
  if (!forzar && cacheFuentes && Date.now() - cacheFuentes.ts < VIDA_CACHE) return { ...cacheFuentes.datos, incompletas: cacheFuentes.incompletas };
  const incompletas = [];
  const seguro = (nombre, prom, porDefecto) => prom.catch(() => { incompletas.push(nombre); return porDefecto; });
  const backend = (ruta) => fetch(`${backendUrl}${ruta}`, { headers, signal: AbortSignal.timeout(10000) }).then((r) => { if (!r.ok) throw new Error(ruta); return r.json(); });
  const [partes, instalaciones, encuestas, comodatos, emergencias, simsHistorial, presu, tareas, tareasArchivo, pedidosService, solicitudesMiSat] = await Promise.all([
    seguro("servicios", backend("/api/partes"), []),
    seguro("instalaciones", backend("/api/instalaciones"), []),
    seguro("encuestas", backend("/api/encuestas"), []),
    seguro("comodatos", backend("/api/comodatos"), []),
    seguro("pedidos web", backend("/api/emergencias"), []),
    seguro("SIMs", backend("/api/sims/historial"), []),
    seguro("presupuestos", leerJsonGithub("presupuestos-express.json", { presupuestos: [] }), { presupuestos: [] }),
    seguro("tareas", leerJsonGithub("tareas.json", { tareas: [] }), { tareas: [] }),
    seguro("tareas", leerJsonGithub("tareas-archivo.json", []), []),
    seguro("Mi SAT", leerJsonGithub("mi-sat/pedidos-service.json", []), []),
    seguro("Mi SAT", leerJsonGithub("mi-sat/solicitudes.json", []), []),
  ]);
  const arr = (x) => (Array.isArray(x) ? x : []);
  const datos = {
    partes: arr(partes), instalaciones: arr(instalaciones), encuestas: arr(encuestas), comodatos: arr(comodatos),
    emergencias: arr(emergencias), simsHistorial: arr(simsHistorial),
    presupuestosExpress: arr(presu && presu.presupuestos),
    tareas: [...arr(tareas && tareas.tareas), ...arr(tareasArchivo && !Array.isArray(tareasArchivo) ? tareasArchivo.tareas : tareasArchivo)],
    pedidosService: arr(pedidosService), solicitudesMiSat: arr(solicitudesMiSat),
  };
  const sinRepetir = [...new Set(incompletas)];
  // Solo se guarda en caché una lectura completa: si algo falló, el próximo pedido reintenta.
  if (!sinRepetir.length) cacheFuentes = { ts: Date.now(), datos, incompletas: [] };
  return { ...datos, incompletas: sinRepetir };
}

module.exports = { armarEventos, leerFuentes, fechaHoraLocal, TIPOS };
