// ======================================================================
// TAREAS AUTOMÁTICAS — la APP SAT carga sola post-its a partir de lo que
// ya pasa en la app. Cada regla se prende/apaga y se configura (tablero y
// a quién se asigna) desde ⚡ Automáticas en la pestaña Tareas.
//
//   presupuesto  Servicio técnico de oficina (columna «Tipo» del listado de
//                pendientes) -> post-it en «Presupuesto». (Ver api/servicios.js)
//   stock        Artículos por debajo del mínimo (Stock › Pedidos) -> una
//                tarea por proveedor; se tildan solos al marcarlos pedidos.
//   venc         Algo de Vencimientos que entra en aviso o venció -> tarea
//                (al responsable si usa el tablero). Se cierra sola al renovarlo.
//   sims         Avisos de SIMs para revisar y SIMs que figuran en stock y en
//                un cliente a la vez -> tarea. Se cierra sola al resolverse.
//   emerg        Emergencia cargada y sin pasar después de X horas -> tarea
//                urgente. Se cierra sola cuando se marca como pasada.
//   bateria      Batería baja que avisa la estación por mail (lib/mail-estacion.js) ->
//                tarjeta en «Servicios Técnicos». Si la estación vuelve a avisar y sigue
//                abierta, se le pega la nota REITERADO. Se revisa cada 10 minutos.
//   resumen      Notificación de la mañana a cada uno con sus tareas.
//
// Corre: en el cron (también a la mañana, con el resumen) y cada vez que
// alguien abre el tablero (como mucho cada 10 minutos).
// Las tareas automáticas no se repiten: cada cosa se recuerda en
// `auto_vistos` aunque la tarea después se archive.
// ======================================================================
const T = require("./tareas");

const REGLAS_DEF = {
  presupuesto: { on: true, tablero: "presupuesto", asignado: "Marcos Pellegrini" },
  stock: { on: false, tablero: "oficina", asignado: "" },
  venc: { on: false, tablero: "oficina", asignado: "" },
  sims: { on: false, tablero: "oficina", asignado: "" },
  emerg: { on: false, tablero: "oficina", asignado: "", horas: 2 },
  bateria: { on: true, tablero: "servicios", asignado: "Sebastian Bartolozzi" },
  resumen: { on: true },
};
const NOMBRES = { presupuesto: "Servicios para presupuestar", stock: "Pedidos de materiales", venc: "Vencimientos", sims: "SIMs con problemas", emerg: "Emergencias sin pasar", bateria: "Batería baja (mails de la estación)", resumen: "Resumen de la mañana" };
const MIN_ENTRE_REVISIONES = 10 * 60e3;
let ultimaRevision = 0; // dentro de la misma instancia del servidor

const txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const sinTildes = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const numSim = (v) => String(v == null ? "" : v).replace(/\D/g, "").slice(-10);

function reglas(db) {
  const r = db.reglas && typeof db.reglas === "object" ? db.reglas : {};
  const out = {};
  Object.keys(REGLAS_DEF).forEach((k) => { out[k] = { ...REGLAS_DEF[k], ...(r[k] && typeof r[k] === "object" ? r[k] : {}) }; });
  return out;
}
function limpiarReglas(x, participantes, tableros) {
  const out = {};
  Object.keys(REGLAS_DEF).forEach((k) => {
    const v = x && x[k] && typeof x[k] === "object" ? x[k] : {};
    const d = REGLAS_DEF[k];
    out[k] = { on: !!v.on };
    if ("tablero" in d) out[k].tablero = tableros.some((b) => b.id === v.tablero && b.tipo === "compartido") ? v.tablero : d.tablero;
    if ("asignado" in d) out[k].asignado = participantes.includes(v.asignado) ? v.asignado : "";
    if ("horas" in d) out[k].horas = Math.min(72, Math.max(1, Math.round(Number(v.horas) || d.horas)));
  });
  return out;
}
const hoyAr = (ahora) => new Date(ahora - 3 * 3600e3).toISOString().slice(0, 10);

// ---------- piezas comunes ----------
function quienPara(regla, participantes, todos, preferido) {
  if (preferido && participantes.includes(preferido)) return preferido;
  if (regla.asignado && (participantes.includes(regla.asignado) || todos.includes(regla.asignado))) return regla.asignado;
  const parecido = regla.asignado && [...participantes, ...todos].find((n) => sinTildes(n).includes(sinTildes(regla.asignado).split(" ").pop()));
  return parecido || participantes[0] || "";
}
function tableroPara(db, regla) {
  const tb = db.tableros.find((b) => b.id === regla.tablero && b.tipo === "compartido");
  return (tb || db.tableros.find((b) => b.id === "oficina")).id;
}
function abierta(db, key) { return db.tareas.find((t) => t.auto && t.auto.key === key && t.estado !== "terminada"); }
function yaVista(db, key) { return !!(db.auto_vistos[key] || db.tareas.some((t) => t.auto && t.auto.key === key)); }
function crear(db, regla, datos, ahora) {
  const t = {
    id: T.nuevoId(), tablero: datos.tablero, titulo: txt(datos.titulo, 140), desc: String(datos.desc || "").slice(0, 2000),
    estado: "pendiente", orden: -1, creador: T.BOT, asignados: [...new Set([datos.asignado, ...(datos.otros || [])].filter(Boolean))], prioridad: datos.prioridad || "normal",
    vence: datos.vence || "", etiqueta: datos.etiqueta || "Administración", repetir: "", cliente: T.limpiarCliente(datos.cliente),
    checklist: (datos.checklist || []).map((c) => (typeof c === "string" ? { t: c, ok: false } : c)),
    comentarios: [], adjuntos: [], leidaPor: [], v: 1, creada: ahora, terminada_ts: 0,
    auto: { regla, origen: datos.origen, key: datos.key, editadoPor: null, ignorados: [], ...(datos.extra || {}) },
    historial: [{ a: T.BOT, t: `creó la tarea automáticamente desde ${datos.origen}`, ts: ahora }],
  };
  db.tareas.push(t);
  db.auto_vistos[datos.key] = ahora;
  return t;
}
function cerrar(t, motivo, ahora) {
  t.estado = "terminada"; t.terminada_ts = ahora; t.v = (Number(t.v) || 1) + 1;
  t.historial = [...(t.historial || []), { a: T.BOT, t: `la dio por Terminada: ${motivo}`, ts: ahora }].slice(-80);
}

// ---------- reglas ----------
function reglaStock(db, R, fuentes, ctx) {
  const S = require("../stock-utils.js");
  if (!fuentes.catalogo || !fuentes.saldos) return;
  const { pedir, pedidos } = S.articulosParaPedir(fuentes.catalogo, fuentes.saldos);
  const enPedidos = new Set(pedidos.map((x) => x.c)), faltan = new Set(pedir.map((x) => x.c));
  const linea = (x) => `${x.c} · ${x.d} — pedir ${x.sugerido}${x.medida === "metros" ? " m" : " u."} (hay ${x.dep}, mín. ${x.min})`;
  // Lo que ya se pidió o volvió a estar bien se tilda solo; si todo quedó tildado, la tarea se cierra.
  db.tareas.filter((t) => t.auto && t.auto.regla === "stock" && t.estado !== "terminada").forEach((t) => {
    let cambio = false;
    t.checklist.forEach((c) => {
      if (!c.cod || c.ok) return;
      if (enPedidos.has(c.cod)) { c.ok = true; cambio = true; t.historial.push({ a: T.BOT, t: `tildó ${c.cod}: se marcó como pedido en Stock`, ts: ctx.ahora }); }
      else if (!faltan.has(c.cod)) { c.ok = true; cambio = true; t.historial.push({ a: T.BOT, t: `tildó ${c.cod}: ya está por encima del mínimo`, ts: ctx.ahora }); }
    });
    if (cambio) { t.v = (Number(t.v) || 1) + 1; ctx.cambios++; }
    if (t.checklist.length && t.checklist.every((c) => c.ok)) { cerrar(t, "ya se pidió todo", ctx.ahora); ctx.cambios++; }
  });
  const porProv = {};
  pedir.forEach((x) => { (porProv[x.prov] = porProv[x.prov] || []).push(x); });
  Object.entries(porProv).forEach(([prov, items]) => {
    const t = db.tareas.find((y) => y.auto && y.auto.regla === "stock" && y.auto.prov === prov && y.estado !== "terminada" && y.estado !== "realizada");
    // Un artículo que estuvo en una tarea en los últimos 7 días no se vuelve a cargar (la oficina ya lo vio).
    const nuevos = items.filter((x) => {
      if (t && (t.checklist.some((c) => c.cod === x.c) || (t.auto.ignorados || []).includes(x.c))) return false;
      const v = db.auto_vistos["stock:" + x.c];
      return !(v && ctx.ahora - v < 7 * 864e5);
    });
    if (!nuevos.length) return;
    nuevos.forEach((x) => { db.auto_vistos["stock:" + x.c] = ctx.ahora; });
    if (t) {
      t.checklist.push(...nuevos.map((x) => ({ cod: x.c, t: linea(x), ok: false })));
      t.historial.push({ a: T.BOT, t: `agregó ${nuevos.map((x) => x.c).join(", ")} (bajó del mínimo)`, ts: ctx.ahora });
      t.leidaPor = []; t.v = (Number(t.v) || 1) + 1; ctx.cambios++;
      ctx.avisos.push({ a: t.asignados, titulo: "📦 Más material para pedir", cuerpo: `${prov}: ${nuevos.map((x) => x.d).join(", ").slice(0, 120)}` });
    } else {
      const asignado = quienPara(R, ctx.participantes, ctx.todos);
      if (!asignado) return;
      const nt = crear(db, "stock", {
        key: `stock-prov:${prov}:${ctx.ahora}`, origen: "Stock › Pedidos", tablero: tableroPara(db, R), asignado, etiqueta: "Compras",
        titulo: `Pedido a ${prov}`, desc: "Artículos del depósito por debajo del stock mínimo. Se tildan solos cuando se marcan como pedidos en Stock › Pedidos.",
        checklist: nuevos.map((x) => ({ cod: x.c, t: linea(x), ok: false })), extra: { prov },
      }, ctx.ahora);
      ctx.nuevas.push(nt);
    }
  });
}

function reglaVenc(db, R, fuentes, ctx) {
  if (!Array.isArray(fuentes.vencimientos)) return;
  const { estadoVencimiento, estadoDebito, responsablesDe } = require("./vencimientos");
  const hoy = new Date(ctx.ahora - 3 * 3600e3);
  const hoyIso = new Date(ctx.ahora - 3 * 3600e3).toISOString().slice(0, 10);
  const porId = new Map(fuentes.vencimientos.map((v) => [v.id, v]));
  // Si se renovó (cambió la fecha) o se borró, la tarea se cierra sola.
  db.tareas.filter((t) => t.auto && t.auto.regla === "venc" && t.estado !== "terminada").forEach((t) => {
    const v = porId.get(t.auto.vid);
    if (!v) { cerrar(t, "se sacó de Vencimientos", ctx.ahora); ctx.cambios++; }
    else if (t.auto.fin) { if (t.auto.fin < hoyIso) { cerrar(t, "terminó el período de carga de débitos", ctx.ahora); ctx.cambios++; } }
    else if (v.fecha !== t.auto.fecha) { cerrar(t, `se renovó en Vencimientos (ahora vence el ${v.fecha.split("-").reverse().join("/")})`, ctx.ahora); ctx.cambios++; }
  });
  fuentes.vencimientos.forEach((v) => {
    if (v && v.id && v.debito) {
      // Débito automático: una tarea por período, desde el aviso hasta el último día de carga.
      const e = estadoDebito(v, hoy);
      if (e.nivel !== "pronto" || !e.inicio) return;
      const key = `deb:${v.id}:${e.inicio}`;
      if (yaVista(db, key)) return;
      const asignado = quienPara(R, ctx.participantes, ctx.todos, v.responsable);
      if (!asignado) return;
      const dm = (f) => f.split("-").reverse().slice(0, 2).join("/");
      ctx.nuevas.push(crear(db, "venc", {
        key, origen: "Vencimientos", tablero: tableroPara(db, R), asignado, otros: responsablesDe(v).filter((n) => ctx.participantes.includes(n)), vence: e.fin, prioridad: "normal", etiqueta: "Administración",
        titulo: `Cargar débitos: ${v.nombre}`,
        desc: [`Período de carga: del ${dm(e.inicio)} al ${dm(e.fin)}.`, responsablesDe(v).length && `Avisa a: ${responsablesDe(v).join(", ")}`, v.nota && `Nota: ${v.nota}`, "Se cierra sola cuando termina el período."].filter(Boolean).join("\n"),
        extra: { vid: v.id, fin: e.fin },
      }, ctx.ahora));
      return;
    }
    if (!v || !v.id || !v.fecha) return;
    const e = estadoVencimiento(v.fecha, v.aviso_dias, hoy);
    if (e.nivel !== "pronto" && e.nivel !== "vencido") return;
    const key = `venc:${v.id}:${v.fecha}`;
    if (yaVista(db, key)) return;
    const asignado = quienPara(R, ctx.participantes, ctx.todos, v.responsable);
    if (!asignado) return;
    const cuando = e.dias < 0 ? `Venció hace ${-e.dias} día(s)` : e.dias === 0 ? "Vence hoy" : `Vence en ${e.dias} día(s)`;
    ctx.nuevas.push(crear(db, "venc", {
      key, origen: "Vencimientos", tablero: tableroPara(db, R), asignado, otros: responsablesDe(v).filter((n) => ctx.participantes.includes(n)), vence: v.fecha, prioridad: e.nivel === "vencido" ? "alta" : "normal",
      etiqueta: /veh|matafuego|seguro/i.test(v.categoria || "") ? "Vehículos" : "Administración",
      titulo: `Vence: ${v.nombre}`, cliente: v.cliente ? { numero: v.cliente.numero, nombre: v.cliente.nombre } : null,
      desc: [`${cuando} (${v.fecha.split("-").reverse().join("/")}).`, v.categoria && `Categoría: ${v.categoria}`, responsablesDe(v).length && `Avisa a: ${responsablesDe(v).join(", ")}`, v.nota && `Nota: ${v.nota}`, "Al renovarlo en Vencimientos, esta tarea se cierra sola."].filter(Boolean).join("\n"),
      extra: { vid: v.id, fecha: v.fecha },
    }, ctx.ahora));
  });
}

function reglaSims(db, R, fuentes, ctx) {
  const MOTIVOS = (() => { try { return require("./sims-avisos").MOTIVOS; } catch (e) { return {}; } })();
  // 1) Avisos de SIMs que dejaron los instaladores
  if (Array.isArray(fuentes.simsAvisos)) {
    const porId = new Map(fuentes.simsAvisos.map((a) => [a.id, a]));
    db.tareas.filter((t) => t.auto && t.auto.regla === "sims" && t.auto.tipo === "aviso" && t.estado !== "terminada").forEach((t) => {
      const a = porId.get(t.auto.aid);
      if (!a || a.estado !== "pendiente") { cerrar(t, a ? `se resolvió el aviso (${a.resuelto_por || "Oficina"})` : "el aviso ya no está", ctx.ahora); ctx.cambios++; }
    });
    fuentes.simsAvisos.filter((a) => a && a.estado === "pendiente" && a.id).forEach((a) => {
      const key = `sim-aviso:${a.id}`;
      if (yaVista(db, key)) return;
      const asignado = quienPara(R, ctx.participantes, ctx.todos); if (!asignado) return;
      ctx.nuevas.push(crear(db, "sims", {
        key, origen: "Avisos de SIMs", tablero: tableroPara(db, R), asignado, etiqueta: "Técnica",
        titulo: `Revisar SIM ${a.numero}${a.cliente ? " — " + a.cliente : ""}`, cliente: { numero: a.numero_cliente, nombre: a.cliente },
        desc: [...(a.motivos || []).map((m) => "• " + (MOTIVOS[m] || m)), a.empresa && `Empresa: ${a.empresa}`, a.tecnico && `La cargó: ${a.tecnico}`, a.direccion && `Dirección: ${a.direccion}`, a.detalle && `Detalle: ${a.detalle}`, "Al resolver el aviso de SIMs en el panel, esta tarea se cierra sola."].filter(Boolean).join("\n"),
        checklist: ["Revisar la SIM y el cliente", "Corregir en SIMs", "Resolver el aviso"], extra: { tipo: "aviso", aid: a.id },
      }, ctx.ahora));
    });
  }
  // 2) La misma SIM en stock y en un cliente a la vez
  if (Array.isArray(fuentes.simsStock) && Array.isArray(fuentes.simsInstaladas)) {
    const inst = new Map(fuentes.simsInstaladas.map((s) => [numSim(s.numero), s]).filter(([n]) => n.length >= 6));
    const dups = new Map(fuentes.simsStock.map((s) => [numSim(s.numero), s]).filter(([n]) => n.length >= 6 && inst.has(n)));
    db.tareas.filter((t) => t.auto && t.auto.regla === "sims" && t.auto.tipo === "dup" && t.estado !== "terminada").forEach((t) => {
      if (!dups.has(t.auto.num)) { cerrar(t, "la SIM ya está en un solo lugar", ctx.ahora); ctx.cambios++; }
    });
    dups.forEach((s, n) => {
      const key = `sim-dup:${n}:${hoyAr(ctx.ahora).slice(0, 7)}`;
      if (yaVista(db, key) || abierta(db, key)) return;
      if (db.tareas.some((t) => t.auto && t.auto.tipo === "dup" && t.auto.num === n && t.estado !== "terminada")) return;
      const asignado = quienPara(R, ctx.participantes, ctx.todos); if (!asignado) return;
      const i = inst.get(n);
      ctx.nuevas.push(crear(db, "sims", {
        key, origen: "Control de SIMs", tablero: tableroPara(db, R), asignado, etiqueta: "Técnica", prioridad: "alta",
        titulo: `SIM ${s.numero} figura en stock y en un cliente`, cliente: { numero: i.numero_cliente, nombre: i.cliente },
        desc: [`En stock: ${s.tecnico_actual || "Oficina"}${s.empresa ? " · " + s.empresa : ""}`, `Instalada en: ${i.cliente || "?"}${i.direccion ? " (" + i.direccion + ")" : ""}`, "Hay que ver dónde está de verdad y corregirla en SIMs. La tarea se cierra sola cuando quede en un solo lugar."].join("\n"),
        extra: { tipo: "dup", num: n },
      }, ctx.ahora));
    });
  }
}

function reglaEmerg(db, R, fuentes, ctx) {
  if (!Array.isArray(fuentes.emergencias)) return;
  const porId = new Map(fuentes.emergencias.map((e) => [String(e.id), e]));
  db.tareas.filter((t) => t.auto && t.auto.regla === "emerg" && t.estado !== "terminada").forEach((t) => {
    const e = porId.get(String(t.auto.eid));
    if (!e || e.revisado) { cerrar(t, e ? "se marcó como pasada en Emergencias" : "se borró de Emergencias", ctx.ahora); ctx.cambios++; }
  });
  const horas = Number(R.horas) || 2;
  fuentes.emergencias.forEach((e) => {
    if (!e || e.revisado || !e.id) return;
    const carga = Date.parse(e.fecha_carga || ""); if (!carga || ctx.ahora - carga < horas * 3600e3) return;
    const key = `emerg:${e.id}`;
    if (yaVista(db, key)) return;
    const asignado = quienPara(R, ctx.participantes, ctx.todos); if (!asignado) return;
    const hs = Math.floor((ctx.ahora - carga) / 3600e3);
    ctx.nuevas.push(crear(db, "emerg", {
      key, origen: "Emergencias", tablero: tableroPara(db, R), asignado, prioridad: "alta", etiqueta: "Técnica",
      titulo: `Emergencia sin pasar: ${e.cliente || "sin cliente"}`, cliente: { nombre: e.cliente },
      desc: [e.tarea && `Pedido: ${e.tarea}`, e.direccion && `Dirección: ${e.direccion}`, e.telefono && `Teléfono: ${e.telefono}`, (e.fecha_deseada || e.hora_deseada) && `Para: ${[e.fecha_deseada, e.hora_deseada].filter(Boolean).join(" ")}`, `La cargó ${e.cargado_por || "?"} hace ${hs} h y todavía nadie la marcó como pasada.`, "Al marcarla como pasada en Emergencias, esta tarea se cierra sola."].filter(Boolean).join("\n"),
      checklist: ["Llamar al cliente", "Agendar técnico", "Marcarla como pasada en Emergencias"], extra: { eid: String(e.id) },
    }, ctx.ahora));
  });
}

// Batería baja avisada por la estación. fuentes.mail.avisos: ver lib/mail-estacion.js
const abonadoIgual = (a, b) => { const n = (x) => String(x || "").toUpperCase().replace(/^S\d+-/, "").replace(/[^A-Z0-9]/g, "").replace(/^0+/, ""); return !!n(a) && n(a) === n(b); };
function clienteDelAviso(clientes, a) {
  const c = (Array.isArray(clientes) ? clientes : []).filter((x) => x && abonadoIgual(x.numero_abonado, a.abonado));
  if (c.length === 1) return c[0];
  // Abonado repetido (MicroKey y SoftGuard tienen su propia numeración): tiene que coincidir una palabra del nombre.
  const p = sinTildes(a.nombre).split(/[^a-z0-9]+/).filter((w) => w.length > 3);
  const d = c.filter((x) => { const n = sinTildes(x.nombre); return p.some((w) => n.includes(w)); });
  return d.length === 1 ? d[0] : null;
}
function tableroServicios(db, R) {
  const elegido = db.tableros.find((b) => b.id === R.tablero && b.tipo === "compartido");
  if (elegido) return elegido.id;
  const mismo = db.tableros.find((b) => b.tipo === "compartido" && /^servicios? tecnicos?$/.test(sinTildes(b.nombre).trim()));
  if (mismo) return mismo.id;
  db.tableros.push({ id: "servicios", nombre: "Servicios Técnicos", emoji: "🔧", tipo: "compartido", creador: "", todos: true, miembros: [], altas: [] });
  return "servicios";
}
function reglaBateria(db, R, fuentes, ctx) {
  const avisos = fuentes.mail && Array.isArray(fuentes.mail.avisos) ? [...fuentes.mail.avisos].sort((a, b) => a.ts - b.ts) : [];
  const cuando = (a) => { const f = new Date(a.ts - 3 * 3600e3).toISOString(); const d = `${f.slice(8, 10)}/${f.slice(5, 7)}`; return a.exacta ? `${d} ${f.slice(11, 16)}` : d; };
  const deA = (t, a) => t.auto && t.auto.regla === "bateria" && t.auto.abonado && t.auto.abonado === a.abonado;
  const mismoDia = (x, y) => hoyAr(x) === hoyAr(y);
  // Al reenviar, Alfredo escribe «REPETIDO» cuando el abonado ya venía avisando: también lleva la
  // tachuela. Una sola vez por tarjeta: si alguien la saca, no se vuelve a pegar por la misma nota.
  const marcarRepetidos = () => db.tareas.forEach((t) => {
    if (!t.auto || t.auto.regla !== "bateria" || t.estado === "terminada" || t.auto.marcada || !(t.auto.notas || []).some((x) => /repetid|reiterad/.test(sinTildes(x)))) return;
    t.auto.marcada = true; ctx.cambios++;
    if (t.nota && t.nota.por === T.BOT) return; // ya tiene REITERADO con la cantidad
    const previa = t.nota ? ` · ${t.nota.por}: ${t.nota.texto}` : "";
    if (t.nota) t.auto.nota_persona = `${t.nota.por}: ${t.nota.texto}`;
    t.nota = { texto: txt(`REITERADO. Último: ${cuando(t.auto.avisos[t.auto.avisos.length - 1])}${previa}`, 300), por: T.BOT, ts: ctx.ahora };
    t.orden = Math.min(0, ...db.tareas.filter((x) => x.tablero === t.tablero && x.estado === t.estado).map((x) => Number(x.orden) || 0)) - 1;
    t.historial = [...(t.historial || []), { a: T.BOT, t: "REITERADO: el reenvío dice que es repetido", ts: ctx.ahora }].slice(-80);
    t.v = (Number(t.v) || 1) + 1;
  });
  if (!fuentes.mail) return;
  if (!avisos.length) { marcarRepetidos(); return; }
  const asignado = quienPara(R, ctx.participantes, ctx.todos); if (!asignado) return;
  const detalle = (t) => [
    t.auto.abonado && `Abonado: ${t.auto.abonado}`, t.auto.direccion && `Dirección: ${t.auto.direccion}`, t.auto.telefono && `Teléfono: ${t.auto.telefono}`,
    `Avisos de la estación: ${t.auto.avisos.map(cuando).join(", ")}`,
    (t.auto.notas || []).length && `Nota del reenvío: ${t.auto.notas.join(" · ")}`, t.auto.extracto && `El mail dice: ${t.auto.extracto}`,
  ].filter(Boolean).join("\n");
  // La descripción la actualiza la APP mientras nadie la haya editado a mano.
  const refrescar = (t) => { if (!t.auto.editadoPor) t.desc = detalle(t).slice(0, 2000); t.v = (Number(t.v) || 1) + 1; };
  const sumarNota = (t, a) => {
    if (!a.nota || (t.auto.notas || []).includes(a.nota)) return false;
    t.auto.notas = [...(t.auto.notas || []), a.nota].slice(-5);
    if (a.telefono && !t.auto.telefono) t.auto.telefono = a.telefono;
    return true;
  };
  avisos.forEach((a) => {
    const key = a.tipo === "otro" ? `bat:otro:${a.ts}:${a.asunto}` : `bat:${a.abonado}:${a.tipo}:${a.ts}`;
    const suyas = a.abonado ? db.tareas.filter((t) => deA(t, a)) : [];
    // ¿Es el mismo aviso otra vez (un reenvío)? Sin hora original, alcanza con que sea del mismo día.
    const conEse = suyas.find((t) => t.auto.avisos.some((x) => x.tipo === a.tipo && (x.ts === a.ts || ((!x.exacta || !a.exacta) && mismoDia(x.ts, a.ts)))));
    if (conEse || db.auto_vistos[key]) {
      const t = conEse || suyas.find((x) => x.estado !== "terminada");
      if (conEse && t.estado !== "terminada" && sumarNota(t, a)) { refrescar(t); ctx.cambios++; }
      return;
    }
    const abiertaYa = suyas.find((t) => t.estado !== "terminada");
    const dato = { tipo: a.tipo, ts: a.ts, exacta: !!a.exacta };
    if (abiertaYa) {
      const t = abiertaYa;
      t.auto.avisos = [...t.auto.avisos, dato].sort((x, y) => x.ts - y.ts).slice(-30);
      sumarNota(t, a);
      if (a.telefono && !t.auto.telefono) t.auto.telefono = a.telefono;
      // Si alguien había pegado su propia nota, no se pierde: queda a continuación.
      if (t.nota && t.nota.por !== T.BOT) t.auto.nota_persona = `${t.nota.por}: ${t.nota.texto}`; else if (!t.nota) delete t.auto.nota_persona;
      const n = t.auto.avisos.length;
      t.nota = { texto: txt(`REITERADO (${n} avisos). Último: ${cuando(t.auto.avisos[n - 1])}${t.auto.nota_persona ? ` · ${t.auto.nota_persona}` : ""}`, 300), por: T.BOT, ts: ctx.ahora };
      t.orden = Math.min(0, ...db.tareas.filter((x) => x.tablero === t.tablero && x.estado === t.estado).map((x) => Number(x.orden) || 0)) - 1;
      t.leidaPor = [];
      t.historial = [...(t.historial || []), { a: T.BOT, t: `REITERADO: la estación volvió a avisar batería baja (${cuando(a)})`, ts: ctx.ahora }].slice(-80);
      refrescar(t);
      db.auto_vistos[key] = ctx.ahora; ctx.cambios++;
      const ya = ctx.avisos.find((x) => x._id === t.id), cuerpo = `${t.titulo.replace(/^Batería baja: /, "")} (${n} avisos)`;
      if (ya) ya.cuerpo = cuerpo; else if (!ctx.nuevas.includes(t)) ctx.avisos.push({ _id: t.id, a: t.asignados, titulo: "🔋 REITERADO: batería baja", cuerpo });
      return;
    }
    db.auto_vistos[key] = ctx.ahora;
    // Aviso viejo que recién ahora se reenvía y ya se había resuelto: no se abre otra tarjeta.
    if (suyas.some((t) => t.terminada_ts && a.ts <= t.terminada_ts)) { ctx.cambios++; return; }
    const c = a.abonado ? clienteDelAviso(fuentes.clientes, a) : null;
    const t = crear(db, "bateria", {
      key, origen: "Estación de monitoreo", tablero: tableroServicios(db, R), asignado, etiqueta: "Técnica",
      titulo: a.tipo === "otro" ? `Batería baja, revisar el mail: ${a.asunto}` : `Batería baja: ${a.nombre || "abonado " + a.abonado}`,
      cliente: c ? { numero: c.numero_cliente, nombre: c.nombre } : a.nombre ? { nombre: a.nombre } : null,
      extra: { abonado: a.abonado, direccion: a.direccion, telefono: a.telefono || (c && c.telefono) || "", avisos: [dato], notas: a.nota ? [a.nota] : [], ...(a.extracto ? { extracto: a.extracto } : {}) },
    }, ctx.ahora);
    t.desc = detalle(t).slice(0, 2000);
    ctx.nuevas.push(t);
  });
  marcarRepetidos();
}

// Resumen de la mañana: a cada uno, sus tareas abiertas.
function armarResumen(db, participantes, ahora) {
  const hoy = hoyAr(ahora), avisos = [];
  const ve = (b, n) => b && (b.tipo === "privado" ? b.creador === n : b.todos || (b.miembros || []).includes(n));
  participantes.forEach((n) => {
    const mias = db.tareas.filter((t) => t.asignados.includes(n) && t.estado !== "terminada" && t.estado !== "realizada" && ve(db.tableros.find((b) => b.id === t.tablero), n));
    const control = db.tareas.filter((t) => t.creador === n && t.estado === "realizada" && !t.asignados.includes(n)).length;
    if (!mias.length && !control) return;
    const hoyN = mias.filter((t) => t.vence === hoy).length, venc = mias.filter((t) => t.vence && t.vence < hoy).length, alta = mias.filter((t) => t.prioridad === "alta").length;
    const partes = [`${mias.length} abierta${mias.length === 1 ? "" : "s"}`, hoyN && `${hoyN} vence${hoyN > 1 ? "n" : ""} hoy`, venc && `${venc} vencida${venc > 1 ? "s" : ""}`, alta && `${alta} urgente${alta > 1 ? "s" : ""}`, control && `${control} para controlar`].filter(Boolean);
    avisos.push({ a: [n], titulo: `☀️ Buen día ${n.split(" ")[0]} — tus tareas`, cuerpo: partes.join(" · ") });
  });
  return avisos;
}

// ---------- lectura de las fuentes ----------
async function leerFuentes(R, gh, backend, op = {}) {
  const f = {};
  const ghL = async (ruta, def) => { try { return (await gh.leer(ruta, def)).data; } catch (e) { return null; } };
  const bk = async (ruta) => {
    if (!backend || !backend.url) return null;
    try { const r = await fetch(backend.url + ruta, { headers: { Authorization: `Bearer ${backend.token}` } }); if (!r.ok) return null; const d = await r.json(); return Array.isArray(d) ? d : null; } catch (e) { return null; }
  };
  const tareas = [];
  if (R.stock.on) tareas.push(ghL("stock/catalogo.json", null).then((d) => (f.catalogo = d)), ghL("stock/saldos.json", null).then((d) => (f.saldos = d)));
  if (R.venc.on) tareas.push(ghL("vencimientos.json", []).then((d) => (f.vencimientos = Array.isArray(d) ? d : null)));
  if (R.sims.on) tareas.push(ghL("sims-avisos.json", []).then((d) => (f.simsAvisos = Array.isArray(d) ? d : null)), bk("/api/sims").then((d) => (f.simsStock = d)), bk("/api/sims/instaladas").then((d) => (f.simsInstaladas = d)));
  if (R.emerg.on) tareas.push(bk("/api/emergencias").then((d) => (f.emergencias = d)));
  // Servicios pendientes: se leen del Drive (el mismo archivo que la lista de la APP),
  // así el post-it de presupuesto aparece aunque nadie abra «Servicios pendientes».
  if (R.presupuesto.on) {
    // Igual que la lista de la APP: primero el Drive; si no está configurado o falla,
    // el último listado guardado (el que se importa a mano desde el admin).
    const leerServ = op.leerServicios || (async () => {
      let errDrive = null;
      try { const { leerDesdeDrive } = require("./servicios-drive"); const d = await leerDesdeDrive(); if (Array.isArray(d)) return d; } catch (e) { errDrive = e; }
      const ruta = process.env.GITHUB_DATA_PATH;
      if (!ruta) { if (errDrive) throw errDrive; return null; }
      const r = (await gh.leer(ruta, [])).data;
      if (Array.isArray(r)) Object.defineProperty(r, "_info", { value: { archivo: "último listado importado" + (errDrive ? " (el Drive falló: " + String(errDrive.message || errDrive).slice(0, 80) + ")" : ""), encabezados: [], columnaTipo: r.some((s) => s && s.tipo) ? "Tipo" : "" }, enumerable: false });
      return r;
    });
    tareas.push(Promise.resolve().then(leerServ).then((d) => { f.servicios = Array.isArray(d) ? d : null; if (!f.servicios) f.servError = d === null ? "Drive no configurado" : "el listado vino vacío o con otro formato"; })
      .catch((e) => { console.error("[tareas-auto] servicios:", e.message); f.servicios = null; f.servError = String(e.message || e).slice(0, 200); }));
  }
  // Mails de la estación: solo en las corridas que lo piden (entrar a la casilla tarda unos segundos).
  if (R.bateria.on && op.conMail) {
    const M = require("./mail-estacion");
    tareas.push((async () => {
      const previo = await ghL(M.RUTA, {});
      if (previo === null) { f.mail = { avisos: [], error: "No se pudo leer hasta qué mail se había revisado" }; return; }
      f.mail = await (op.leerCasilla || M.leerCasilla)(previo);
      f.mail.previo = previo;
      if (f.mail.error) console.error("[mail-estacion]", f.mail.error);
      if (f.mail.avisos.length) f.clientes = await bk("/api/clientes");
    })());
  }
  await Promise.all(tareas);
  return f;
}

// Punto de entrada. opciones: { gh, push, leerTecnicos, leerServicios, backend, forzar, resumen, soloRegla }
async function revisarAutomaticas(op = {}) {
  const ahora = Date.now();
  if (!op.forzar && ahora - ultimaRevision < MIN_ENTRE_REVISIONES) return { salteado: true };
  ultimaRevision = ahora;
  const gh = op.gh || T.ghDatos(); if (!gh) return { error: "sin acceso a datos" };
  const backend = op.backend || (process.env.BACKEND_NUEVO_URL ? { url: process.env.BACKEND_NUEVO_URL, token: process.env.BACKEND_NUEVO_TOKEN || "" } : null);
  try {
    const inicial = (await gh.leer(T.RUTA, null)).data;
    const db0 = T.normalizar(inicial);
    const R = reglas(db0);
    if (op.soloRegla) Object.keys(R).forEach((k) => { if (k !== op.soloRegla && k !== "resumen") R[k] = { ...R[k], on: false }; });
    if (!op.forzar && db0.auto_ultima && ahora - db0.auto_ultima < MIN_ENTRE_REVISIONES) return { salteado: true };
    const tecnicos = op.leerTecnicos ? await op.leerTecnicos() : ((await gh.leer("tecnicos.json", [])).data || []);
    const lista = Array.isArray(tecnicos) ? tecnicos : [];
    const participantes = lista.filter((t) => t && t.nombre && t.permisos && (t.permisos.tareas || t.permisos.admin)).map((t) => t.nombre);
    const todos = lista.filter((t) => t && t.nombre).map((t) => t.nombre);
    const fuentes = await leerFuentes(R, gh, backend, op);
    const mail = fuentes.mail ? { leidos: fuentes.mail.leidos || 0, faltan: fuentes.mail.faltan || 0, avisos: fuentes.mail.avisos.length, error: fuentes.mail.error || "", sinConfigurar: !!fuentes.mail.sinConfigurar } : null;
    // Recién con las tarjetas guardadas se anota hasta qué mail se leyó: si algo falla, se vuelve a leer.
    const mailListo = async () => {
      const m = fuentes.mail; if (!m || !m.estado || (m.previo && m.previo.uid === m.estado.uid && m.previo.validez === m.estado.validez)) return;
      for (let i = 0; i < 3; i++) { const { sha } = await gh.leer(require("./mail-estacion").RUTA, {}); const w = await gh.escribir(require("./mail-estacion").RUTA, m.estado, sha, "Mails de la estación: revisados"); if (w.ok || (w.status !== 409 && w.status !== 422)) return; }
    };
    for (let intento = 0; intento < 4; intento++) {
      const { data, sha } = await gh.leer(T.RUTA, null);
      const db = T.normalizar(data); T.asegurarOficina(db);
      const ctx = { ahora, participantes, todos, nuevas: [], avisos: [], cambios: 0 };
      if (R.stock.on) reglaStock(db, R.stock, fuentes, ctx);
      if (R.venc.on) reglaVenc(db, R.venc, fuentes, ctx);
      if (R.sims.on) reglaSims(db, R.sims, fuentes, ctx);
      if (R.emerg.on) reglaEmerg(db, R.emerg, fuentes, ctx);
      if (R.bateria.on) reglaBateria(db, R.bateria, fuentes, ctx);
      if (R.presupuesto.on && fuentes.servicios) {
        const cand = [...participantes, ...todos.filter((n) => !participantes.includes(n))];
        T.tareasDePresupuesto(db, fuentes.servicios, cand, ahora).forEach((t) => ctx.nuevas.push(t));
      }
      let resumen = [];
      if (op.resumen && R.resumen.on && db.resumen_dia !== hoyAr(ahora)) { resumen = armarResumen(db, participantes, ahora); db.resumen_dia = hoyAr(ahora); ctx.cambios++; }
      // Diagnóstico del presupuesto (se muestra al tocar «Revisar ahora»).
      let diag = null;
      if (R.presupuesto.on) {
        const lista = fuentes.servicios || [];
        const deOf = lista.filter(T.esServicioDeOficina);
        const tipos = {}; lista.forEach((s) => { const k = String(s.tipo || "(sin tipo)").trim() || "(sin tipo)"; tipos[k] = (tipos[k] || 0) + 1; });
        const info = (fuentes.servicios && fuentes.servicios._info) || {};
        diag = { archivo: info.archivo || "", columnas: info.encabezados || [], columnaTipo: info.columnaTipo || "", leidos: fuentes.servicios ? lista.length : null, deOficina: deOf.length, error: fuentes.servError || "", tipos: Object.entries(tipos).sort((a, b) => b[1] - a[1]).slice(0, 8) };
      }
      const hay = ctx.nuevas.length || ctx.cambios;
      if (!hay) { await mailListo(); return { nuevas: 0, cambios: 0, diag, mail }; }
      db.auto_ultima = ahora;
      db.auto_vistos = Object.fromEntries(Object.entries(db.auto_vistos).sort((a, b) => b[1] - a[1]).slice(0, 4000));
      const w = await gh.escribir(T.RUTA, db, sha, `Tareas automáticas: ${ctx.nuevas.length} nueva(s), ${ctx.cambios} cambio(s)`);
      if (!w.ok) { if (w.status === 409 || w.status === 422) continue; return { error: "no se pudo guardar" }; }
      await mailListo();
      const avisos = [...ctx.avisos, ...resumen];
      const porPersona = {};
      ctx.nuevas.forEach((t) => t.asignados.forEach((n) => (porPersona[n] = porPersona[n] || []).push(t)));
      Object.entries(porPersona).forEach(([n, ts]) => avisos.push({ a: [n], titulo: ts.length === 1 ? "⚡ Tarea nueva de la APP SAT" : `⚡ ${ts.length} tareas nuevas de la APP SAT`, cuerpo: ts.map((t) => t.titulo).join(" · ").slice(0, 170) }));
      if (op.push) for (const a of avisos) { try { await op.push(a.a, { titulo: a.titulo, cuerpo: a.cuerpo, url: "/?ir=tareas" }); } catch (e) { /* sigue */ } }
      return { nuevas: ctx.nuevas.length, cambios: ctx.cambios, resumen: resumen.length, diag, mail };
    }
    return { error: "muchos guardando a la vez" };
  } catch (e) {
    console.error("[tareas-auto]", e.message);
    return { error: e.message };
  }
}

module.exports = { revisarAutomaticas, reglas, limpiarReglas, armarResumen, REGLAS_DEF, NOMBRES, reglaStock, reglaVenc, reglaSims, reglaEmerg, reglaBateria, _reiniciar: () => { ultimaRevision = 0; } };
