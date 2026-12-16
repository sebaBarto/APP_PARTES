// Tablero de tareas de la oficina (tipo Trello, con notas post-it).
//
// Todo se guarda en el repo de datos, igual que Vencimientos o Stock:
//   tareas.json           -> tableros, tareas abiertas, áreas y última entrada de cada uno
//   tareas-archivo.json   -> tareas terminadas hace más de 7 días (se mueven solas)
//   tareas-avatares.json  -> avatar de cada persona (foto chica, dibujito o color)
//
// Quién participa: los usuarios con el permiso "Tablero de tareas" o con
// "Panel de Administración". Cada uno ve solo los tableros donde está:
// los compartidos los ven sus integrantes, los privados solo quien los creó.
//
// Cada acción devuelve la vista completa del que pidió, así la pantalla se
// redibuja con lo que quedó guardado de verdad.

const RUTA = "tareas.json";
const RUTA_ARCHIVO = "tareas-archivo.json";
const RUTA_AVATARES = "tareas-avatares.json";
// Personajes dibujados (los dibujos están en tareas-avatares.js, del lado de la APP)
const DIBUJOS_AVATAR = ["piloto", "vikingo", "princesa", "monstruo", "robot", "tecnico", "bombero", "gaucho", "pirata", "mago"];
const ESTADOS = ["pendiente", "proceso", "espera", "realizada", "terminada"];
const NOMBRE_ESTADO = { pendiente: "Pendiente", proceso: "En proceso", espera: "En espera", realizada: "Realizada", terminada: "Terminada" };
// Columnas de cada tablero (configurables). La primera es siempre «pendiente»
// (donde entran las tareas nuevas) y la última «terminada» (se archivan a los
// 7 días). «realizada» es la de control: al llegar ahí se le avisa a quien la pidió.
const COLORES_COL = ["amarillo", "azul", "naranja", "lima", "verde", "rosa", "violeta", "celeste", "gris"];
const COLS_DEF = [
  { id: "pendiente", t: "Pendiente", color: "amarillo", hint: "" },
  { id: "proceso", t: "En proceso", color: "azul", hint: "" },
  { id: "espera", t: "En espera", color: "naranja", hint: "de un tercero" },
  { id: "realizada", t: "Realizada", color: "lima", hint: "a controlar" },
  { id: "terminada", t: "Terminada", color: "verde", hint: "" },
];
const MAX_COLS = 8;
// Fondo del tablero que elige cada uno (se guarda por persona, sirve en el admin y en la APP).
const FONDOS = ["liso", "corcho", "pizarra", "blanca", "madera"];
const FONDO_DEF = "corcho";
function columnasDe(tb) {
  return tb && Array.isArray(tb.columnas) && tb.columnas.length >= 2 ? tb.columnas : COLS_DEF;
}
function limpiarColumnas(lista) {
  const entrada = Array.isArray(lista) ? lista.filter((c) => c && typeof c === "object") : [];
  const def = (id) => COLS_DEF.find((c) => c.id === id);
  const una = (c, id) => {
    const base = def(id) || { t: "Columna", color: "gris", hint: "" };
    return { id, t: txt(c && c.t, 24) || base.t, color: COLORES_COL.includes(c && c.color) ? c.color : base.color, hint: txt(c && c.hint, 24), ...(c && c.oculta ? { oculta: true } : {}) };
  };
  const vistos = new Set(["pendiente", "terminada"]);
  const medio = [];
  for (const c of entrada) {
    let id = String(c.id || "");
    if (id === "pendiente" || id === "terminada") continue;
    if (!["proceso", "espera", "realizada"].includes(id) && !/^c_[a-z0-9]{3,14}$/.test(id)) id = "c_" + nuevoId().slice(-8);
    if (vistos.has(id)) continue;
    vistos.add(id);
    medio.push(una(c, id));
  }
  const cols = [una(entrada.find((c) => c.id === "pendiente"), "pendiente"), ...medio.slice(0, MAX_COLS - 2), una(entrada.find((c) => c.id === "terminada"), "terminada")];
  // Ocultas: se pueden ocultar todas menos una (alguna tiene que verse).
  if (cols.every((c) => c.oculta)) delete cols[0].oculta;
  return cols;
}
const AREAS_DEF = { "Administración": 0, "Técnica": 1, "Cobranzas": 2, "Compras": 3, "Clientes": 4, "Vehículos": 5 };
const DIAS_ARCHIVO = 7;
const BOT = "APP SAT";

const txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const txtLargo = (v, n) => String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, n);
const esFecha = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || ""));
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function baseVacia() {
  return { version: 1, tableros: [], tareas: [], areas: { ...AREAS_DEF }, visitas: {} };
}
function normalizar(db) {
  const d = db && typeof db === "object" ? db : {};
  return {
    version: 1,
    tableros: Array.isArray(d.tableros) ? d.tableros : [],
    tareas: Array.isArray(d.tareas) ? d.tareas : [],
    areas: d.areas && typeof d.areas === "object" && Object.keys(d.areas).length ? d.areas : { ...AREAS_DEF },
    visitas: d.visitas && typeof d.visitas === "object" ? d.visitas : {},
    auto_vistos: d.auto_vistos && typeof d.auto_vistos === "object" ? d.auto_vistos : {},
    reglas: d.reglas && typeof d.reglas === "object" ? d.reglas : {},
    auto_ultima: Number(d.auto_ultima) || 0,
    resumen_dia: typeof d.resumen_dia === "string" ? d.resumen_dia : "",
    fondos: d.fondos && typeof d.fondos === "object" ? d.fondos : {},
    // Preferencias de cada persona: orden de los tableros, cuál abre al entrar y cuándo vio cada uno.
    prefs: d.prefs && typeof d.prefs === "object" ? d.prefs : {},
    // Resultado de cada presupuesto (aprobado / no aprobado). Queda aunque la tarea se archive,
    // así el resumen del mes no pierde nada.
    presupuestos: Array.isArray(d.presupuestos) ? d.presupuestos : [],
  };
}
// El tablero "Oficina" existe siempre: lo ven todos los que participan
// (también los que se sumen después), hasta que alguien elija integrantes.
function asegurarOficina(db) {
  if (!db.tableros.some((b) => b.id === "oficina")) {
    db.tableros.unshift({ id: "oficina", nombre: "Oficina", emoji: "🏢", tipo: "compartido", creador: "", todos: true, miembros: [], altas: [] });
  }
  // Tablero donde caen solos los servicios técnicos de oficina para presupuestar.
  if (!db.tableros.some((b) => b.id === "presupuesto")) {
    db.tableros.push({ id: "presupuesto", nombre: "Presupuesto", emoji: "🧾", tipo: "compartido", creador: "", todos: true, miembros: [], altas: [] });
  }
}
function miembrosDe(b, participantes) {
  if (b.tipo === "privado") return [b.creador];
  if (b.todos) return participantes.slice();
  return (b.miembros || []).filter((m) => participantes.includes(m));
}
function veTablero(b, yo, participantes) {
  return miembrosDe(b, participantes).includes(yo);
}
function puedeConfigurar(b, yo, esAdmin) {
  if (b.tipo === "privado") return b.creador === yo;
  return b.creador === yo || (!b.creador && esAdmin);
}

function limpiarChecklist(lista) {
  return (Array.isArray(lista) ? lista : []).slice(0, 60).map((c) => ({
    t: txt(c && c.t, 200), ok: !!(c && c.ok), ...(c && c.cod ? { cod: txt(c.cod, 40) } : {}),
  })).filter((c) => c.t);
}
function limpiarCliente(c) {
  if (!c) return null;
  if (typeof c === "string") return txt(c, 120) ? { nombre: txt(c, 120) } : null;
  const numero = txt(c.numero, 30), nombre = txt(c.nombre, 120);
  return numero || nombre ? { ...(numero ? { numero } : {}), nombre } : null;
}
function limpiarAdjuntos(lista, previos) {
  const prev = new Map((previos || []).map((a) => [a.id, a]));
  return (Array.isArray(lista) ? lista : []).slice(0, 20).map((a) => {
    const id = String(a && a.id || "");
    if (!/^[a-f0-9]{16}$/.test(id)) return null;
    const p = prev.get(id);
    return p || { id, tipo: a.tipo === "pdf" ? "pdf" : "img", nombre: txt(a.nombre, 80) || "archivo", por: txt(a.por, 60), ts: Number(a.ts) || Date.now() };
  }).filter(Boolean);
}
// Quiénes aparecen mencionados con @Nombre en un texto (solo integrantes del tablero).
function menciones(texto, miembros) {
  const t = String(texto || "");
  return miembros.filter((n) => new RegExp("@" + escRe(n) + "(?![\\wáéíóúñÁÉÍÓÚÑ])", "i").test(t));
}
function sumarFecha(f, tipo, hoyIso) {
  const base = esFecha(f) && f > hoyIso ? f : hoyIso;
  const [y, m, d] = base.split("-").map(Number);
  const r = tipo === "semanal" ? new Date(y, m - 1, d + 7) : new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
  return `${r.getFullYear()}-${String(r.getMonth() + 1).padStart(2, "0")}-${String(r.getDate()).padStart(2, "0")}`;
}
function hoyArgentina(ahora) {
  const f = new Date((ahora || Date.now()) - 3 * 3600e3);
  return f.toISOString().slice(0, 10);
}

// Lo que ve cada uno: solo sus tableros y las tareas de esos tableros.
function vista(db, yo, participantes, avatares, esAdmin) {
  const tabs = db.tableros.filter((b) => veTablero(b, yo, participantes)).map((b) => ({
    id: b.id, nombre: b.nombre, emoji: b.emoji, tipo: b.tipo, creador: b.creador, todos: !!b.todos,
    miembros: miembrosDe(b, participantes), altas: (b.altas || []).filter((a) => a.n === yo).slice(-5),
    configura: puedeConfigurar(b, yo, esAdmin), columnas: columnasDe(b),
  }));
  const ids = new Set(tabs.map((b) => b.id));
  return {
    ok: true, yo, esAdmin, participantes, avatares: avatares || {},
    tableros: tabs, tareas: db.tareas.filter((t) => ids.has(t.tablero)),
    areas: db.areas, visita: Number(db.visitas[yo]) || 0, ahora: Date.now(),
    fondo: FONDOS.includes(db.fondos && db.fondos[yo]) ? db.fondos[yo] : FONDO_DEF,
    prefs: (() => { const p = (db.prefs && db.prefs[yo]) || {}; const ok = (id) => ids.has(id); return { orden: (p.orden || []).filter(ok), inicio: ok(p.inicio) ? p.inicio : "", vistos: Object.fromEntries(Object.entries(p.vistos || {}).filter(([k]) => ok(k))) }; })(),
    presupuestos: (db.presupuestos || []).filter((p) => ids.has(p.tablero)),
    ...(esAdmin ? { reglas: require("./tareas-auto").reglas(db), reglasNombres: require("./tareas-auto").NOMBRES, autoUltima: db.auto_ultima || 0 } : {}),
  };
}

// Aplica una acción sobre la base. Devuelve { error } o { avisos } (push a mandar).
function aplicar(db, b, yo, participantes, esAdmin, ahora) {
  const avisos = [];
  const tablero = (id) => db.tableros.find((x) => x.id === id);
  const tarea = (id) => db.tareas.find((x) => x.id === id);
  const hist = (t, texto) => { t.historial = [...(t.historial || []), { a: yo, t: texto, ts: ahora }].slice(-80); };
  const accesible = (t) => { const tb = t && tablero(t.tablero); return tb && veTablero(tb, yo, participantes) ? tb : null; };
  const hoy = hoyArgentina(ahora);

  function repetirSiCorresponde(t) {
    if (t.estado !== "terminada" || !t.repetir || t.repetida) return;
    t.repetida = true;
    const n = {
      ...JSON.parse(JSON.stringify(t)), id: nuevoId(), estado: "pendiente", orden: -1, repetida: false, v: 1,
      vence: sumarFecha(t.vence, t.repetir, hoy), checklist: (t.checklist || []).map((c) => ({ ...c, ok: false })),
      comentarios: [], adjuntos: [], leidaPor: [], creada: ahora, terminada_ts: 0,
      historial: [{ a: BOT, t: `la volvió a crear (se repite ${t.repetir === "semanal" ? "cada semana" : "cada mes"})`, ts: ahora }],
    };
    db.tareas.push(n);
    return n;
  }
  function cambiarEstado(t, estado) {
    if (t.estado === estado) return;
    t.estado = estado;
    const col = columnasDe(tablero(t.tablero)).find((c) => c.id === estado);
    const nom = (col && col.t) || NOMBRE_ESTADO[estado] || estado;
    hist(t, estado === "realizada" ? "la marcó como " + nom : estado === "terminada" ? "la dio por " + nom : "la pasó a " + nom);
    t.terminada_ts = estado === "terminada" ? ahora : 0;
    t.estado_ts = ahora;
    if (estado === "realizada" && t.creador && t.creador !== yo && t.creador !== BOT) {
      avisos.push({ a: [t.creador], titulo: "✅ Para controlar", cuerpo: `${yo} terminó “${t.titulo}”. Controlala y dala por terminada.` });
    }
    repetirSiCorresponde(t);
  }

  switch (b.accion) {
    case "visita": db.visitas[yo] = ahora; return { avisos };
    case "prefs": {
      // Orden de los tableros, el que abre al entrar y cuándo se vio cada uno (para el aviso que vibra).
      db.prefs = db.prefs && typeof db.prefs === "object" ? db.prefs : {};
      const p = db.prefs[yo] && typeof db.prefs[yo] === "object" ? db.prefs[yo] : {};
      const valido = (id) => typeof id === "string" && /^[\w-]{1,40}$/.test(id);
      if (Array.isArray(b.orden)) p.orden = [...new Set(b.orden.filter(valido))].slice(0, 60);
      if (typeof b.inicio === "string") p.inicio = valido(b.inicio) ? b.inicio : "";
      if (b.visto && valido(b.visto)) p.vistos = { ...(p.vistos || {}), [b.visto]: ahora };
      db.prefs[yo] = p;
      return { avisos };
    }
    case "fondo": {
      if (!FONDOS.includes(b.fondo)) return { error: "Ese fondo no existe", status: 400 };
      db.fondos = db.fondos && typeof db.fondos === "object" ? db.fondos : {};
      db.fondos[yo] = b.fondo;
      return { avisos };
    }
    case "nota": {
      // Nota pegada arriba del post-it (llamado de atención para quien hace la tarea).
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      const texto = txt(b.texto, 300);
      const otrosDe = (lista) => [...new Set(lista)].filter((n) => n && n !== yo && n !== BOT);
      if (!texto) {
        if (!t.nota) return { avisos };
        const ant = t.nota; delete t.nota;
        hist(t, ant.por === yo ? "sacó su nota" : `leyó y sacó la nota de ${ant.por}`);
        if (ant.por !== yo && otrosDe([ant.por]).length) avisos.push({ a: otrosDe([ant.por]), titulo: `✓ ${yo} leyó tu nota`, cuerpo: `${t.titulo} · «${ant.texto}»` });
      } else {
        t.nota = { texto, por: yo, ts: ahora };
        hist(t, `pegó una nota: «${texto}»`);
        const a = otrosDe(t.asignados.length ? t.asignados : [t.creador]);
        if (a.length) avisos.push({ a, titulo: `📌 Nota de ${yo}`, cuerpo: `${t.titulo}: ${texto}` });
        t.leidaPor = [yo];
      }
      t.v = (Number(t.v) || 1) + 1;
      return { avisos };
    }
    case "presupuesto": {
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      const resultado = ["aprobado", "rechazado"].includes(b.resultado) ? b.resultado : "";
      // Monto: número, o texto argentino («450.000,50»)
      const montoN = typeof b.monto === "number" ? b.monto : Number(String(b.monto == null ? "" : b.monto).replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", "."));
      const monto = Math.round(Math.max(0, Math.min(1e11, Number.isFinite(montoN) ? montoN : 0)) * 100) / 100;
      const motivo = txt(b.motivo, 200);
      db.presupuestos = (db.presupuestos || []).filter((p) => p.id !== t.id);
      if (!resultado) {
        if (!t.presupuesto) return { avisos };
        delete t.presupuesto; hist(t, "borró el resultado del presupuesto");
      } else {
        t.presupuesto = { resultado, monto, motivo, ts: ahora, por: yo };
        const cli = t.cliente ? (t.cliente.nombre || (t.cliente.numero ? "cl. " + t.cliente.numero : "")) : "";
        db.presupuestos.push({ id: t.id, tablero: t.tablero, titulo: t.titulo, cliente: cli, resultado, monto, motivo, ts: ahora, por: yo });
        db.presupuestos = db.presupuestos.slice(-1500);
        const pesos = monto ? " ($ " + monto.toLocaleString("es-AR") + ")" : "";
        hist(t, (resultado === "aprobado" ? "marcó el presupuesto como APROBADO" : "marcó el presupuesto como NO APROBADO") + pesos + (motivo ? " · " + motivo : ""));
        const otros = [...new Set([t.creador, ...t.asignados])].filter((n) => n && n !== yo && n !== BOT);
        if (otros.length) avisos.push({ a: otros, titulo: resultado === "aprobado" ? "✅ Presupuesto aprobado" : "❌ Presupuesto no aprobado", cuerpo: `${t.titulo}${pesos}${cli ? " · " + cli : ""}` });
      }
      t.v = (Number(t.v) || 1) + 1;
      return { avisos };
    }
    case "leida": {
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      if (!t.leidaPor.includes(yo)) t.leidaPor.push(yo);
      return { avisos };
    }
    case "guardar_tarea": {
      const x = b.tarea && typeof b.tarea === "object" ? b.tarea : {};
      const previo = x.id ? tarea(x.id) : null;
      if (x.id && !previo) return { error: "Esa tarea ya no existe (¿la archivaron?)", status: 404 };
      if (previo && !accesible(previo)) return { error: "No tenés acceso a esa tarea", status: 403 };
      if (previo && Number(x.v) !== Number(previo.v)) return { error: "Alguien cambió esta tarea recién. Cerrala y volvé a abrirla para ver lo último.", status: 409 };
      const tb = tablero(x.tablero || (previo && previo.tablero));
      if (!tb || !veTablero(tb, yo, participantes)) return { error: "No estás en ese tablero", status: 403 };
      const miembros = miembrosDe(tb, participantes);
      const titulo = txt(x.titulo, 140);
      if (!titulo) return { error: "Falta qué hay que hacer", status: 400 };
      let asignados = [...new Set((Array.isArray(x.asignados) ? x.asignados : []).map((n) => txt(n, 60)))].filter((n) => miembros.includes(n));
      if (tb.tipo === "privado") asignados = [yo];
      if (!asignados.length) return { error: "Asignala al menos a una persona del tablero", status: 400 };
      const estado = columnasDe(tb).some((c) => c.id === x.estado) ? x.estado : "pendiente";
      const campos = {
        titulo, desc: txtLargo(x.desc, 2000), tablero: tb.id, asignados,
        prioridad: ["alta", "normal", "baja"].includes(x.prioridad) ? x.prioridad : "normal",
        vence: esFecha(x.vence) ? x.vence : "", etiqueta: txt(x.etiqueta, 40) || "Administración",
        repetir: ["semanal", "mensual"].includes(x.repetir) ? x.repetir : "",
        cliente: limpiarCliente(x.cliente), checklist: limpiarChecklist(x.checklist),
        adjuntos: limpiarAdjuntos(x.adjuntos, previo && previo.adjuntos),
      };
      if (!previo) {
        const t = {
          id: nuevoId(), ...campos, estado, orden: -1, creador: yo, comentarios: [], leidaPor: [yo], v: 1, creada: ahora, estado_ts: ahora, terminada_ts: estado === "terminada" ? ahora : 0,
          historial: [{ a: yo, t: "creó la tarea y se la asignó a " + asignados.join(", "), ts: ahora }],
        };
        db.tareas.push(t);
        const otros = asignados.filter((n) => n !== yo);
        if (otros.length) avisos.push({ a: otros, titulo: "📋 Nueva tarea", cuerpo: `${yo} te asignó: ${titulo}` });
        return { avisos, id: t.id };
      }
      const t = previo;
      const nuevos = asignados.filter((n) => !t.asignados.includes(n) && n !== yo);
      if (t.tablero !== tb.id) hist(t, "la pasó al tablero " + tb.nombre);
      if (nuevos.length) { hist(t, "sumó a " + nuevos.join(", ")); avisos.push({ a: nuevos, titulo: "📋 Te asignaron una tarea", cuerpo: `${yo}: ${titulo}` }); t.leidaPor = t.leidaPor.filter((n) => !nuevos.includes(n)); }
      const adjNuevos = campos.adjuntos.filter((a) => !(t.adjuntos || []).some((p) => p.id === a.id));
      if (adjNuevos.length) hist(t, "adjuntó " + adjNuevos.map((a) => a.nombre).join(", "));
      if (t.auto) {
        const firma = (z) => JSON.stringify([z.titulo, z.desc, z.asignados, z.vence, z.prioridad, z.checklist.map((c) => c.t)]);
        if (firma(campos) !== firma(t)) {
          const quitados = (t.checklist || []).filter((c) => c.cod && !campos.checklist.some((n) => n.cod === c.cod)).map((c) => c.cod);
          t.auto = { ...t.auto, editadoPor: yo, ignorados: [...new Set([...(t.auto.ignorados || []), ...quitados])] };
          hist(t, "editó la tarea que cargó la APP SAT" + (quitados.length ? ` (sacó ${quitados.join(", ")})` : ""));
        }
      }
      Object.assign(t, campos);
      cambiarEstado(t, estado);
      t.v = (Number(t.v) || 1) + 1;
      return { avisos, id: t.id };
    }
    case "mover": {
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      if (!columnasDe(tablero(t.tablero)).some((c) => c.id === b.estado)) return { error: "Esa columna ya no existe. Actualizá el tablero.", status: 400 };
      cambiarEstado(t, b.estado);
      const orden = Array.isArray(b.orden) ? b.orden.map(String) : [];
      orden.forEach((id, i) => { const x = tarea(id); if (x && x.tablero === t.tablero && x.estado === t.estado) x.orden = i; });
      t.v = (Number(t.v) || 1) + 1;
      return { avisos };
    }
    case "devolver": {
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      const m = txtLargo(b.motivo, 1000);
      if (m) t.comentarios = [...(t.comentarios || []), { a: yo, t: m, ts: ahora, men: [] }].slice(-200);
      const cols = columnasDe(tablero(t.tablero));
      cambiarEstado(t, cols.some((c) => c.id === "proceso") ? "proceso" : (cols.find((c) => !["pendiente", "realizada", "terminada"].includes(c.id)) || cols[0]).id);
      t.leidaPor = t.leidaPor.filter((n) => n === yo);
      t.v = (Number(t.v) || 1) + 1;
      const a = t.asignados.filter((n) => n !== yo);
      if (a.length) avisos.push({ a, titulo: "↩️ Te devolvieron una tarea", cuerpo: `${yo}: “${t.titulo}”${m ? " — " + m.slice(0, 80) : ""}` });
      return { avisos };
    }
    case "comentar": {
      const t = tarea(b.id); const tb = accesible(t); if (!tb) return { error: "No existe esa tarea", status: 404 };
      const texto = txtLargo(b.texto, 1000); if (!texto) return { error: "El comentario está vacío", status: 400 };
      const men = menciones(texto, miembrosDe(tb, participantes)).filter((n) => n !== yo);
      t.comentarios = [...(t.comentarios || []), { a: yo, t: texto, ts: ahora, men }].slice(-200);
      t.v = (Number(t.v) || 1) + 1;
      if (men.length) avisos.push({ a: men, titulo: "🔔 Te mencionaron", cuerpo: `${yo} en “${t.titulo}”: ${texto.slice(0, 90)}` });
      const resto = [...new Set([...t.asignados, t.creador])].filter((n) => n && n !== yo && n !== BOT && !men.includes(n));
      if (resto.length) avisos.push({ a: resto, titulo: "💬 Nuevo comentario", cuerpo: `${yo} en “${t.titulo}”: ${texto.slice(0, 90)}` });
      return { avisos };
    }
    case "archivar": {
      const t = tarea(b.id); if (!accesible(t)) return { error: "No existe esa tarea", status: 404 };
      hist(t, "la archivó"); t.archivada_ts = ahora;
      db.tareas = db.tareas.filter((x) => x.id !== t.id);
      return { avisos, archivar: [t] };
    }
    case "guardar_tablero": {
      const x = b.tablero && typeof b.tablero === "object" ? b.tablero : {};
      const previo = x.id ? tablero(x.id) : null;
      if (previo && !puedeConfigurar(previo, yo, esAdmin)) return { error: "Solo quien creó el tablero puede cambiarlo", status: 403 };
      const nombre = txt(x.nombre, 40); if (!nombre) return { error: "Poné un nombre al tablero", status: 400 };
      const tipo = x.tipo === "privado" ? "privado" : "compartido";
      const creador = previo ? previo.creador : yo;
      let miembros = tipo === "privado" ? [creador || yo] : [...new Set((Array.isArray(x.miembros) ? x.miembros : []).map((n) => txt(n, 60)))].filter((n) => participantes.includes(n));
      if (tipo === "compartido" && creador && !miembros.includes(creador)) miembros.unshift(creador);
      if (tipo === "compartido" && miembros.length < 2) return { error: "Sumá al menos a otra persona, o hacelo privado", status: 400 };
      const antes = previo ? miembrosDe(previo, participantes) : [yo];
      const sumados = tipo === "compartido" ? miembros.filter((n) => !antes.includes(n) && n !== yo) : [];
      const altas = [...((previo && previo.altas) || []), ...sumados.map((n) => ({ n, por: yo, ts: ahora }))].slice(-50);
      const emoji = txt(x.emoji, 8) || "📋";
      let tb;
      if (previo) { Object.assign(previo, { nombre, emoji, tipo, miembros, todos: false, altas }); tb = previo; }
      else { tb = { id: "t" + nuevoId(), nombre, emoji, tipo, creador: yo, todos: false, miembros, altas }; db.tableros.push(tb); }
      // Si alguien dejó de ser integrante, se lo saca de las tareas (si una queda sin nadie, vuelve a quien la pidió).
      const ahoraMiembros = miembrosDe(tb, participantes);
      db.tareas.filter((t) => t.tablero === tb.id).forEach((t) => {
        t.asignados = t.asignados.filter((n) => ahoraMiembros.includes(n));
        if (!t.asignados.length) t.asignados = [ahoraMiembros.includes(t.creador) ? t.creador : ahoraMiembros[0]];
      });
      if (sumados.length) avisos.push({ a: sumados, titulo: "📋 Te sumaron a un tablero", cuerpo: `${yo} te sumó a “${nombre}”` });
      return { avisos, id: tb.id };
    }
    case "columnas": {
      const tb = tablero(b.id); if (!tb || !veTablero(tb, yo, participantes)) return { error: "No estás en ese tablero", status: 404 };
      if (!puedeConfigurar(tb, yo, esAdmin)) return { error: "Solo quien creó el tablero puede cambiar sus columnas", status: 403 };
      const nuevas = b.restablecer ? COLS_DEF.map((c) => ({ ...c })) : limpiarColumnas(b.columnas);
      const ids = new Set(nuevas.map((c) => c.id));
      // Las tareas de una columna que se borró vuelven a la primera.
      const primera = nuevas[0];
      db.tareas.filter((t) => t.tablero === tb.id && !ids.has(t.estado)).forEach((t) => {
        t.estado = primera.id; t.terminada_ts = 0; t.orden = -1; t.v = (Number(t.v) || 1) + 1;
        hist(t, `volvió a ${primera.t} (se sacó su columna)`);
      });
      if (b.restablecer) delete tb.columnas; else tb.columnas = nuevas;
      return { avisos };
    }
    case "restaurar": {
      // Vuelve una tarea del archivo al tablero (la busca manejar() y la pasa en b._item).
      const it = b._item; if (!it || !it.id) return { error: "Esa tarea no está en el archivo", status: 404 };
      if (tarea(it.id)) return { avisos, id: it.id }; // ya estaba (doble click)
      let tb = tablero(it.tablero); if (!tb || !veTablero(tb, yo, participantes)) tb = tablero("oficina");
      const cols = columnasDe(tb);
      const estado = cols.some((c) => c.id === b.estado) ? b.estado : cols[0].id;
      const t = { ...it, tablero: tb.id, estado, orden: -1, v: (Number(it.v) || 1) + 1, estado_ts: ahora, terminada_ts: estado === "terminada" ? ahora : 0 };
      delete t.archivada_ts; delete t.tablero_borrado;
      const miembros = miembrosDe(tb, participantes);
      t.asignados = (t.asignados || []).filter((n) => miembros.includes(n)); if (!t.asignados.length) t.asignados = [yo];
      t.historial = [...(t.historial || []), { a: yo, t: b.deshacer ? "deshizo el archivado" : "la recuperó del archivo", ts: ahora }].slice(-80);
      db.tareas.push(t);
      return { avisos, id: t.id, sacarDelArchivo: t.id };
    }
    case "salir_tablero": {
      const tb = tablero(b.id); if (!tb || !veTablero(tb, yo, participantes)) return { error: "No estás en ese tablero", status: 404 };
      if (tb.tipo === "privado" || tb.todos) return { error: "De este tablero no se puede salir", status: 400 };
      tb.miembros = (tb.miembros || []).filter((n) => n !== yo);
      const m = miembrosDe(tb, participantes);
      db.tareas.filter((t) => t.tablero === tb.id).forEach((t) => {
        t.asignados = t.asignados.filter((n) => n !== yo);
        if (!t.asignados.length) t.asignados = [m.includes(t.creador) ? t.creador : (m[0] || tb.creador)];
      });
      return { avisos };
    }
    case "borrar_tablero": {
      const tb = tablero(b.id); if (!tb) return { avisos };
      if (tb.id === "oficina") return { error: "El tablero Oficina no se puede borrar", status: 400 };
      if (!puedeConfigurar(tb, yo, esAdmin)) return { error: "Solo quien lo creó puede borrarlo", status: 403 };
      const sus = db.tareas.filter((t) => t.tablero === tb.id);
      db.tareas = db.tareas.filter((t) => t.tablero !== tb.id);
      db.tableros = db.tableros.filter((x) => x.id !== tb.id);
      return { avisos, archivar: sus.map((t) => ({ ...t, archivada_ts: ahora, tablero_borrado: tb.nombre })) };
    }
    case "areas": {
      const lista = Array.isArray(b.areas) ? b.areas : [];
      const nuevas = {};
      lista.slice(0, 20).forEach((a) => { const n = txt(a && a.n, 40); if (n && !(n in nuevas)) nuevas[n] = Math.max(0, Math.min(8, Number(a.c) || 0)); });
      if (!Object.keys(nuevas).length) return { error: "Tiene que quedar al menos un área", status: 400 };
      lista.forEach((a) => { const o = txt(a && a.orig, 40), n = txt(a && a.n, 40); if (o && n && o !== n) db.tareas.forEach((t) => { if (t.etiqueta === o) t.etiqueta = n; }); });
      db.areas = nuevas;
      return { avisos };
    }
    default: return { error: "Acción inválida", status: 400 };
  }
}

// Las terminadas hace más de una semana salen del tablero (quedan en el archivo).
function separarViejas(db, ahora) {
  const limite = ahora - DIAS_ARCHIVO * 864e5;
  const viejas = db.tareas.filter((t) => t.estado === "terminada" && t.terminada_ts && t.terminada_ts < limite);
  if (viejas.length) db.tareas = db.tareas.filter((t) => !viejas.includes(t));
  return viejas;
}

async function manejar(req, res, autorizacion, { gh, leerTecnicos, push, cuerpo }) {
  res.setHeader("Cache-Control", "no-store");
  const yo = txt(autorizacion && autorizacion.nombre, 60);
  const tecnicos = await leerTecnicos().catch(() => []);
  const participantes = tecnicos.filter((t) => t && t.nombre && t.permisos && (t.permisos.tareas || t.permisos.admin)).map((t) => t.nombre).sort((a, b) => a.localeCompare(b, "es"));
  if (!yo || !participantes.includes(yo)) {
    res.status(403).json({ error: "El tablero de tareas es para la oficina: entrá con tu usuario (que tenga el permiso «Tablero de tareas»).", sin_acceso: true });
    return;
  }
  const yoT = tecnicos.find((t) => t.nombre === yo);
  const esAdmin = !!(yoT && yoT.permisos && yoT.permisos.admin);
  const leerAvatares = async () => { const { data } = await gh.leer(RUTA_AVATARES, {}); return data && typeof data === "object" ? data : {}; };
  try {
    if (req.method === "GET") {
      // Abrir el tablero también sirve de «reloj» para las tareas automáticas (como mucho cada 10 min).
      // Si tarda, la vista sale igual y la revisión termina en segundo plano.
      const revision = require("./tareas-auto").revisarAutomaticas({ gh, push, leerTecnicos: async () => tecnicos });
      require("./segundo-plano").enSegundoPlano(revision);
      await Promise.race([revision, new Promise((r) => setTimeout(r, 4500))]).catch(() => {});
      const [{ data }, avatares] = await Promise.all([gh.leer(RUTA, null), leerAvatares().catch(() => ({}))]);
      const db = data ? normalizar(data) : baseVacia();
      asegurarOficina(db);
      res.status(200).json(vista(db, yo, participantes, avatares, esAdmin));
      return;
    }
    const b = cuerpo && typeof cuerpo === "object" ? cuerpo : {};

    // ⚡ Automáticas: configurar las reglas o correrlas ahora (solo administradores).
    if (b.accion === "reglas" || b.accion === "revisar_auto") {
      if (!esAdmin) { res.status(403).json({ error: "Las tareas automáticas las configura un administrador" }); return; }
      const A = require("./tareas-auto");
      if (b.accion === "reglas") {
        let ok = false;
        for (let i = 0; i < 4 && !ok; i++) {
          const { data, sha } = await gh.leer(RUTA, null);
          const db = normalizar(data); asegurarOficina(db);
          db.reglas = A.limpiarReglas(b.reglas, participantes, db.tableros);
          const w = await gh.escribir(RUTA, db, sha, `Tareas: ${yo} cambió las tareas automáticas`);
          if (w.ok) ok = true; else if (w.status !== 409 && w.status !== 422) break;
        }
        if (!ok) { res.status(502).json({ error: "No se pudieron guardar las reglas" }); return; }
      } else {
        const r = await A.revisarAutomaticas({ gh, push, leerTecnicos: async () => tecnicos, forzar: true, soloRegla: b.regla || null, conMail: b.regla === "bateria", resumen: b.regla === "resumen" });
        if (r.error) { res.status(502).json({ error: "No se pudo revisar: " + r.error }); return; }
        b._resultado = r;
      }
      const { data } = await gh.leer(RUTA, null); const db = normalizar(data); asegurarOficina(db);
      res.status(200).json({ ...vista(db, yo, participantes, await leerAvatares().catch(() => ({})), esAdmin), resultado: b._resultado || null });
      return;
    }

    // 🗄 Archivo: buscar entre las terminadas que ya salieron del tablero.
    if (b.accion === "archivo") {
      const [{ data }, a] = await Promise.all([gh.leer(RUTA, null), gh.leer(RUTA_ARCHIVO, [])]);
      const db = normalizar(data); asegurarOficina(db);
      const q = txt(b.q, 80).toLowerCase();
      const ve = (t) => { const tb = db.tableros.find((x) => x.id === t.tablero); return tb ? veTablero(tb, yo, participantes) : (t.creador === yo || (t.asignados || []).includes(yo) || esAdmin); };
      const lista = (Array.isArray(a.data) ? a.data : []).filter((t) => t && t.id && ve(t))
        .filter((t) => !q || [t.titulo, t.desc, t.etiqueta, t.cliente && t.cliente.nombre, t.cliente && t.cliente.numero, (t.asignados || []).join(" ")].join(" ").toLowerCase().includes(q))
        .sort((x, y) => (y.archivada_ts || y.terminada_ts || 0) - (x.archivada_ts || x.terminada_ts || 0)).slice(0, 150)
        .map((t) => ({ id: t.id, titulo: t.titulo, etiqueta: t.etiqueta, cliente: t.cliente || null, asignados: t.asignados || [], creador: t.creador,
          tablero: t.tablero, tableroNombre: (db.tableros.find((x) => x.id === t.tablero) || {}).nombre || t.tablero_borrado || "(tablero borrado)",
          estado: t.estado, terminada_ts: t.terminada_ts || 0, archivada_ts: t.archivada_ts || 0, desc: txt(t.desc, 220), checklist: (t.checklist || []).length, auto: !!t.auto }));
      res.status(200).json({ ok: true, archivo: lista });
      return;
    }
    if (b.accion === "restaurar") {
      const a = await gh.leer(RUTA_ARCHIVO, []);
      const it = (Array.isArray(a.data) ? a.data : []).find((t) => t && t.id === String(b.id || ""));
      if (!it) { res.status(404).json({ error: "Esa tarea ya no está en el archivo" }); return; }
      if (!(it.creador === yo || (it.asignados || []).includes(yo) || esAdmin)) {
        const { data } = await gh.leer(RUTA, null); const db0 = normalizar(data);
        const tb = db0.tableros.find((x) => x.id === it.tablero);
        if (!tb || !veTablero(tb, yo, participantes)) { res.status(403).json({ error: "No tenés acceso a esa tarea" }); return; }
      }
      b._item = it;
    }

    // El avatar va en su propio archivo (una foto chica por persona).
    if (b.accion === "avatar") {
      const a = b.avatar && typeof b.avatar === "object" ? b.avatar : {};
      const foto = typeof a.foto === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(a.foto) && a.foto.length < 60000 ? a.foto : "";
      const dib = DIBUJOS_AVATAR.includes(a.dib) ? a.dib : "";
      const limpio = foto ? { foto } : dib ? { dib } : { ...(txt(a.emoji, 8) ? { emoji: txt(a.emoji, 8) } : {}), ...(/^#[0-9a-fA-F]{6}$/.test(a.bg || "") ? { bg: a.bg } : {}) };
      for (let i = 0; i < 4; i++) {
        const { data, sha } = await gh.leer(RUTA_AVATARES, {});
        const av = data && typeof data === "object" ? data : {};
        if (Object.keys(limpio).length) av[yo] = limpio; else delete av[yo];
        const r = await gh.escribir(RUTA_AVATARES, av, sha, `Tareas: ${yo} cambió su avatar`);
        if (r.ok) break;
        if (r.status !== 409 && r.status !== 422) { res.status(502).json({ error: "No se pudo guardar el avatar" }); return; }
      }
      b.accion = "nada";
    }

    for (let intento = 0; intento < 5; intento++) {
      const { data, sha } = await gh.leer(RUTA, null);
      const db = data ? normalizar(data) : baseVacia();
      asegurarOficina(db);
      const ahora = Date.now();
      if (b.accion === "nada") {
        res.status(200).json(vista(db, yo, participantes, await leerAvatares().catch(() => ({})), esAdmin));
        return;
      }
      const r = aplicar(db, b, yo, participantes, esAdmin, ahora);
      if (r.error) { res.status(r.status || 400).json({ error: r.error }); return; }
      const archivar = [...(r.archivar || []), ...separarViejas(db, ahora)];
      const w = await gh.escribir(RUTA, db, sha, `Tareas: ${b.accion} (por ${yo})`);
      if (!w.ok) {
        if (w.status === 409 || w.status === 422) continue; // otro guardó justo: se reintenta sobre lo último
        res.status(502).json({ error: "No se pudo guardar" }); return;
      }
      if (archivar.length || r.sacarDelArchivo) {
        for (let k = 0; k < 3; k++) {
          const a = await gh.leer(RUTA_ARCHIVO, []).catch(() => null); if (!a) break;
          const lista = [...archivar, ...(Array.isArray(a.data) ? a.data : []).filter((t) => !t || t.id !== r.sacarDelArchivo)].slice(0, 3000);
          const wa = await gh.escribir(RUTA_ARCHIVO, lista, a.sha, `Tareas: archivo (${archivar.length})`).catch(() => null);
          if (!wa || wa.ok || (wa.status !== 409 && wa.status !== 422)) break;
        }
      }
      for (const a of r.avisos || []) {
        try { await push(a.a, { titulo: a.titulo, cuerpo: a.cuerpo, url: "/?ir=tareas" }); } catch (e) { /* un aviso que no sale no rompe el guardado */ }
      }
      res.status(200).json({ ...vista(db, yo, participantes, await leerAvatares().catch(() => ({})), esAdmin), id: r.id });
      return;
    }
    res.status(409).json({ error: "Había mucha gente guardando a la vez, probá de nuevo" });
  } catch (e) {
    res.status(502).json({ error: String((e && e.message) || e) });
  }
}

// ======================================================================
// TAREAS AUTOMÁTICAS
// ======================================================================
// Servicio técnico de oficina -> post-it en el tablero «Presupuesto».
// Se dispara cada vez que entra el listado de servicios pendientes (desde
// Drive o subido a mano). Cada servicio crea UNA sola tarea: se recuerda
// en `auto_vistos` aunque después la tarea se archive o la borren.
const REGLA_PRESUPUESTO = {
  textoTipo: "oficina",          // el «Tipo» del servicio contiene esta palabra
  asignarA: "pellegrini",        // a quién va (se busca por nombre en la lista de usuarios)
  tablero: { id: "presupuesto", nombre: "Presupuesto", emoji: "🧾" },
  area: "Presupuestos",
};
const sinTildes = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Un servicio va al tablero Presupuesto si su Tipo es «Serv. Téc. Oficina» o,
// como el listado del Drive todavía no trae el Tipo, si el pedido habla de
// presupuestar o cotizar («Presupuestar un comunicador nuevo», «Cotizar cámaras»).
const PIDE_PRESUPUESTO = /presupuest|cotiz/;
const esPorTipo = (s) => !!s && sinTildes(s.tipo).includes(REGLA_PRESUPUESTO.textoTipo);
const esPorTexto = (s) => !!s && PIDE_PRESUPUESTO.test(sinTildes(s.tarea));
const esServicioDeOficina = (s) => esPorTipo(s) || esPorTexto(s);
const claveServicio = (s) => "serv-oficina:" + (txt(s.numero_servicio, 40) || sinTildes(s.cliente + "|" + s.tarea).slice(0, 80));

function asegurarTableroAuto(db, def) {
  let tb = db.tableros.find((b) => b.id === def.id);
  if (!tb) { tb = { id: def.id, nombre: def.nombre, emoji: def.emoji, tipo: "compartido", creador: "", todos: true, miembros: [], altas: [] }; db.tableros.push(tb); }
  return tb;
}

// Arma (sin guardar) las tareas que faltan. Devuelve las nuevas.
function tareasDePresupuesto(db, servicios, usuarios, ahora) {
  const regla = require("./tareas-auto").reglas(db).presupuesto;
  if (!regla.on) return [];
  const vistos = db.auto_vistos && typeof db.auto_vistos === "object" ? db.auto_vistos : {};
  const nuevas = [];
  const deOficina = (Array.isArray(servicios) ? servicios : []).filter(esServicioDeOficina).filter((s) => s.numero_servicio || s.cliente);
  if (!deOficina.length) return nuevas;
  const quien = usuarios.find((n) => n === regla.asignado)
    || usuarios.find((n) => sinTildes(n).includes(sinTildes(regla.asignado || REGLA_PRESUPUESTO.asignarA).split(" ").pop()))
    || usuarios[0] || "";
  if (!quien) return nuevas;
  for (const s of deOficina) {
    const key = claveServicio(s);
    if (vistos[key] || db.tareas.some((t) => t.auto && t.auto.key === key)) continue;
    const tb = db.tableros.find((b) => b.id === regla.tablero && b.tipo === "compartido") || asegurarTableroAuto(db, REGLA_PRESUPUESTO.tablero);
    if (!(REGLA_PRESUPUESTO.area in db.areas)) db.areas[REGLA_PRESUPUESTO.area] = 8;
    const lineas = [
      s.tarea && `Pedido: ${txt(s.tarea, 600)}`,
      s.direccion && `Dirección: ${txt(s.direccion, 160)}${s.localidad ? ", " + txt(s.localidad, 60) : ""}`,
      s.telefono && `Teléfono: ${txt(s.telefono, 60)}`,
      s.numero_servicio && `Servicio N° ${txt(s.numero_servicio, 40)}${s.fecha_ingreso ? " · cargado el " + txt(s.fecha_ingreso, 30) : ""}`,
      s.tipo && `Tipo: ${txt(s.tipo, 60)}`,
      s.tecnico_asignado && `Técnico asignado: ${txt(s.tecnico_asignado, 60)}`,
    ].filter(Boolean);
    const t = {
      id: nuevoId(), tablero: tb.id, titulo: txt(`Presupuestar: ${s.cliente || "cliente"}`, 140), desc: lineas.join("\n").slice(0, 2000),
      estado: "pendiente", orden: -1, creador: BOT, asignados: [quien], prioridad: "normal", vence: "", etiqueta: REGLA_PRESUPUESTO.area, repetir: "",
      cliente: limpiarCliente({ numero: s.numero_cliente, nombre: s.cliente }),
      checklist: [{ t: "Armar el presupuesto", ok: false }, { t: "Enviárselo al cliente", ok: false }, { t: "Respuesta del cliente", ok: false }],
      comentarios: [], adjuntos: [], leidaPor: [], v: 1, creada: ahora, terminada_ts: 0,
      auto: { regla: "presupuesto", origen: "Servicios pendientes", key, editadoPor: null, ignorados: [] },
      historial: [{ a: BOT, t: `creó la tarea automáticamente: ${esPorTipo(s) ? "servicio técnico de oficina" : "el servicio pide presupuestar/cotizar"}${s.numero_servicio ? " N° " + txt(s.numero_servicio, 40) : ""}`, ts: ahora }],
    };
    db.tareas.push(t);
    vistos[key] = ahora;
    nuevas.push(t);
  }
  // Se recuerda lo procesado (los más nuevos), así no se repite nunca.
  db.auto_vistos = Object.fromEntries(Object.entries(vistos).sort((a, b) => b[1] - a[1]).slice(0, 3000));
  return nuevas;
}

// Acceso al repo de datos para cuando se llama desde otra función (api/servicios.js).
function ghDatos() {
  const { GITHUB_DATA_TOKEN, GITHUB_DATA_REPO } = process.env;
  if (!GITHUB_DATA_TOKEN || !GITHUB_DATA_REPO) return null;
  const h = (x) => ({ Authorization: `Bearer ${GITHUB_DATA_TOKEN}`, Accept: "application/vnd.github+json", ...(x || {}) });
  const url = (r) => `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${r}`;
  return {
    async leer(ruta, def) {
      const r = await fetch(url(ruta), { headers: h() });
      if (r.status === 404) return { data: def, sha: undefined };
      if (!r.ok) throw new Error("No se pudo leer " + ruta);
      const meta = await r.json();
      let texto;
      if (meta.content && meta.encoding === "base64") texto = Buffer.from(meta.content, "base64").toString("utf-8");
      else { const rr = await fetch(url(ruta), { headers: h({ Accept: "application/vnd.github.raw" }) }); if (!rr.ok) throw new Error("No se pudo leer " + ruta); texto = await rr.text(); }
      return { data: JSON.parse(texto), sha: meta.sha };
    },
    escribir(ruta, data, sha, mensaje) {
      return fetch(url(ruta), { method: "PUT", headers: h({ "Content-Type": "application/json" }), body: JSON.stringify({ message: mensaje, content: Buffer.from(JSON.stringify(data)).toString("base64"), sha }) });
    },
  };
}

// Llamar cada vez que llega el listado de servicios pendientes. Nunca tira error.
async function sincronizarServicios(servicios, deps = {}) {
  try {
    if (!(Array.isArray(servicios) && servicios.some(esServicioDeOficina))) return { creadas: 0 };
    const gh = deps.gh || ghDatos(); if (!gh) return { creadas: 0 };
    // Primero se mira si hay alguno nuevo (una sola lectura); casi siempre no hay nada que hacer.
    const previo = (await gh.leer(RUTA, null)).data || {};
    const vistos = previo.auto_vistos || {}, claves = new Set((previo.tareas || []).map((t) => t.auto && t.auto.key).filter(Boolean));
    if (!servicios.filter(esServicioDeOficina).some((s) => !vistos[claveServicio(s)] && !claves.has(claveServicio(s)))) return { creadas: 0 };
    const tecnicos = deps.leerTecnicos ? await deps.leerTecnicos() : ((await gh.leer("tecnicos.json", [])).data || []);
    const usuarios = (Array.isArray(tecnicos) ? tecnicos : []).filter((t) => t && t.nombre && t.permisos && (t.permisos.tareas || t.permisos.admin)).map((t) => t.nombre);
    const todos = (Array.isArray(tecnicos) ? tecnicos : []).filter((t) => t && t.nombre).map((t) => t.nombre);
    // Primero entre los que usan el tablero; si la persona elegida no tiene el permiso todavía, igual se le asigna.
    const candidatos = [...usuarios, ...todos.filter((n) => !usuarios.includes(n))];
    for (let intento = 0; intento < 4; intento++) {
      const { data, sha } = await gh.leer(RUTA, null);
      const db = data ? normalizar(data) : baseVacia();
      asegurarOficina(db);
      const nuevas = tareasDePresupuesto(db, servicios, candidatos, Date.now());
      if (!nuevas.length) return { creadas: 0 };
      const w = await gh.escribir(RUTA, db, sha, `Tareas: ${nuevas.length} presupuesto(s) automático(s) desde servicios pendientes`);
      if (w.ok) {
        if (deps.push) {
          // Si entran varios juntos (ej. la primera vez), un solo aviso en vez de una catarata.
          if (nuevas.length > 2) { try { await deps.push(nuevas[0].asignados, { titulo: `🧾 ${nuevas.length} presupuestos para hacer`, cuerpo: nuevas.slice(0, 4).map((t) => t.titulo.replace(/^Presupuestar: /, "")).join(" · ") + (nuevas.length > 4 ? "…" : ""), url: "/?ir=tareas" }); } catch (e) { /* sigue */ } }
          else for (const t of nuevas) { try { await deps.push(t.asignados, { titulo: "🧾 Nuevo presupuesto para hacer", cuerpo: `${t.titulo.replace(/^Presupuestar: /, "")}${t.auto && t.desc ? " — " + t.desc.split("\n")[0].replace(/^Pedido: /, "").slice(0, 80) : ""}`, url: "/?ir=tareas" }); } catch (e) { /* sigue */ } }
        }
        return { creadas: nuevas.length };
      }
      if (w.status !== 409 && w.status !== 422) break;
    }
  } catch (e) { console.error("[tareas] presupuestos automáticos:", e.message); }
  return { creadas: 0 };
}

module.exports = { columnasDe, limpiarColumnas, COLS_DEF, COLORES_COL, manejar, aplicar, vista, normalizar, asegurarOficina, miembrosDe, menciones, sumarFecha, separarViejas, BOT, sincronizarServicios, tareasDePresupuesto, esServicioDeOficina, REGLA_PRESUPUESTO, nuevoId, limpiarCliente, ghDatos, RUTA, baseVacia };
