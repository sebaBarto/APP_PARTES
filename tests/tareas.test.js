const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { execFileSync } = require("child_process");
const T = require("../lib/tareas");

const P = ["Brenda", "Norma", "Paula", "Seba"];
const base = () => { const db = T.normalizar(null); T.asegurarOficina(db); return db; };
const ahora = Date.parse("2026-12-01T15:00:00Z");

test("Tareas: sintaxis del módulo de pantalla", () => {
  execFileSync(process.execPath, ["--check", path.join(__dirname, "..", "tareas.js")], { stdio: "pipe" });
});

test("Tareas: crear, avisar al asignado, mencionar y pasar a Realizada avisa a quien la pidió", () => {
  const db = base();
  let r = T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Llamar clientes", tablero: "oficina", asignados: ["Brenda", "Marcos"] } }, "Norma", P, false, ahora);
  assert.ok(r.id);
  const t = db.tareas[0];
  assert.deepStrictEqual(t.asignados, ["Brenda"], "solo se asigna a integrantes del tablero");
  assert.deepStrictEqual(r.avisos[0].a, ["Brenda"]);
  r = T.aplicar(db, { accion: "comentar", id: t.id, texto: "@Norma ya arranco, avisale a @Paula" }, "Brenda", P, false, ahora + 1);
  assert.deepStrictEqual(r.avisos[0].a.sort(), ["Norma", "Paula"]);
  r = T.aplicar(db, { accion: "mover", id: t.id, estado: "realizada", orden: [t.id] }, "Brenda", P, false, ahora + 2);
  assert.deepStrictEqual(r.avisos[0].a, ["Norma"]);
  assert.match(r.avisos[0].titulo, /controlar/i);
});

test("Tareas: no se pisa una edición de otro (versión) y una repetible se vuelve a crear al terminarla", () => {
  const db = base();
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Revisar partes", tablero: "oficina", asignados: ["Seba"], repetir: "semanal", vence: "2026-12-02" } }, "Norma", P, false, ahora);
  const t = db.tareas[0];
  const vieja = JSON.parse(JSON.stringify(t));
  T.aplicar(db, { accion: "guardar_tarea", tarea: { ...t, desc: "cambio de Norma" } }, "Norma", P, false, ahora + 1);
  const r = T.aplicar(db, { accion: "guardar_tarea", tarea: { ...vieja, desc: "cambio de Seba" } }, "Seba", P, false, ahora + 2);
  assert.strictEqual(r.status, 409);
  T.aplicar(db, { accion: "mover", id: t.id, estado: "terminada", orden: [t.id] }, "Seba", P, false, ahora + 3);
  assert.strictEqual(db.tareas.length, 2);
  const nueva = db.tareas[1];
  assert.strictEqual(nueva.estado, "pendiente");
  assert.strictEqual(nueva.vence, "2026-12-09");
  T.aplicar(db, { accion: "mover", id: t.id, estado: "terminada", orden: [t.id] }, "Seba", P, false, ahora + 4);
  assert.strictEqual(db.tareas.length, 2, "no se duplica si se vuelve a soltar en Terminada");
});

test("Tareas: los privados solo los ve quien los creó y los compartidos solo sus integrantes", () => {
  const db = base();
  let r = T.aplicar(db, { accion: "guardar_tablero", tablero: { nombre: "Mis cosas", tipo: "privado" } }, "Seba", P, true, ahora);
  const priv = r.id;
  r = T.aplicar(db, { accion: "guardar_tablero", tablero: { nombre: "Cobranzas", tipo: "compartido", miembros: ["Brenda"] } }, "Norma", P, false, ahora);
  const cob = r.id;
  assert.deepStrictEqual(r.avisos[0].a, ["Brenda"]);
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Privada", tablero: priv, asignados: ["Norma"] } }, "Seba", P, true, ahora);
  assert.deepStrictEqual(db.tareas[0].asignados, ["Seba"], "en un privado la tarea es siempre de quien lo creó");
  const vSeba = T.vista(db, "Seba", P, {}, true), vPaula = T.vista(db, "Paula", P, {}, false), vBrenda = T.vista(db, "Brenda", P, {}, false);
  assert.deepStrictEqual(vSeba.tableros.map((b) => b.id).sort(), ["oficina", "presupuesto", priv].sort());
  assert.deepStrictEqual(vPaula.tableros.map((b) => b.id).sort(), ["oficina", "presupuesto"]);
  assert.deepStrictEqual(vBrenda.tableros.map((b) => b.id).sort(), ["oficina", "presupuesto", cob].sort());
  assert.strictEqual(vPaula.tareas.length, 0);
  r = T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Colarse", tablero: priv, asignados: ["Paula"] } }, "Paula", P, false, ahora);
  assert.strictEqual(r.status, 403);
  r = T.aplicar(db, { accion: "guardar_tablero", tablero: { id: cob, nombre: "Cobranzas 2", tipo: "compartido", miembros: ["Brenda", "Paula"] } }, "Brenda", P, false, ahora);
  assert.strictEqual(r.status, 403, "solo quien lo creó lo configura");
});

test("Tareas: las terminadas hace más de 7 días salen del tablero", () => {
  const db = base();
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Vieja", tablero: "oficina", asignados: ["Seba"], estado: "terminada" } }, "Seba", P, true, ahora - 9 * 864e5);
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Nueva", tablero: "oficina", asignados: ["Seba"], estado: "terminada" } }, "Seba", P, true, ahora - 2 * 864e5);
  const viejas = T.separarViejas(db, ahora);
  assert.deepStrictEqual(viejas.map((t) => t.titulo), ["Vieja"]);
  assert.deepStrictEqual(db.tareas.map((t) => t.titulo), ["Nueva"]);
});

test("Tareas automáticas: un servicio técnico de oficina crea UNA vez su post-it en Presupuesto, asignado a Pellegrini", async () => {
  const archivos = {};
  let n = 0;
  const gh = {
    leer: async (r, def) => (archivos[r] ? { data: JSON.parse(archivos[r].t), sha: archivos[r].sha } : { data: def, sha: undefined }),
    escribir: async (r, data, sha) => { if (archivos[r] && archivos[r].sha !== sha) return { ok: false, status: 409 }; archivos[r] = { t: JSON.stringify(data), sha: "s" + ++n }; return { ok: true }; },
  };
  const tecnicos = [{ nombre: "Seba", permisos: { admin: true } }, { nombre: "Marcos Pellegrini", permisos: { tareas: true } }, { nombre: "Cristian", permisos: {} }];
  const avisos = [];
  const servicios = [
    { numero_servicio: "5501", cliente: "Panadería La Espiga", direccion: "Mendoza 3200", tarea: "Cotizar cámaras", numero_cliente: "1187", tipo: "SERVICIO TÉCNICO DE OFICINA" },
    { numero_servicio: "5502", cliente: "Juan Pérez", direccion: "Rioja 10", tarea: "No anda la sirena", tipo: "Servicio técnico" },
  ];
  const deps = { gh, leerTecnicos: async () => tecnicos, push: async (a, x) => avisos.push([a, x.titulo]) };
  let r = await T.sincronizarServicios(servicios, deps);
  assert.strictEqual(r.creadas, 1);
  const db = JSON.parse(archivos["tareas.json"].t);
  const t = db.tareas[0];
  assert.strictEqual(t.tablero, "presupuesto");
  assert.deepStrictEqual(t.asignados, ["Marcos Pellegrini"]);
  assert.strictEqual(t.creador, T.BOT);
  assert.deepStrictEqual(t.cliente, { numero: "1187", nombre: "Panadería La Espiga" });
  assert.match(t.desc, /Cotizar cámaras/);
  assert.ok(db.tableros.some((b) => b.id === "presupuesto" && b.todos));
  assert.deepStrictEqual(avisos, [[["Marcos Pellegrini"], "🧾 Nuevo presupuesto para hacer"]]);
  r = await T.sincronizarServicios(servicios, deps);
  assert.strictEqual(r.creadas, 0, "no se repite al volver a leer el listado");
  // Aunque la tarea se archive, el mismo servicio no vuelve a crearla
  const db2 = JSON.parse(archivos["tareas.json"].t); db2.tareas = []; await gh.escribir("tareas.json", db2, archivos["tareas.json"].sha);
  r = await T.sincronizarServicios(servicios, deps);
  assert.strictEqual(r.creadas, 0);
  // Y una acción común de un usuario no borra la memoria de lo ya procesado
  const db3 = T.normalizar(JSON.parse(archivos["tareas.json"].t));
  assert.ok(Object.keys(db3.auto_vistos).length === 1);
});

// ---------- Tareas automáticas ----------
const A = require("../lib/tareas-auto");
function ghFalso(archivos) {
  let n = 0;
  const f = {}; Object.entries(archivos || {}).forEach(([k, v]) => (f[k] = { t: JSON.stringify(v), sha: "s" + ++n }));
  return {
    f,
    leer: async (r, def) => (f[r] ? { data: JSON.parse(f[r].t), sha: f[r].sha } : { data: def, sha: undefined }),
    escribir: async (r, data, sha) => { if (f[r] && f[r].sha !== sha) return { ok: false, status: 409 }; f[r] = { t: JSON.stringify(data), sha: "s" + ++n }; return { ok: true }; },
    db: () => JSON.parse(f["tareas.json"].t),
  };
}
const TECS = [{ nombre: "Seba", permisos: { admin: true } }, { nombre: "Norma", permisos: { tareas: true } }, { nombre: "Marcos Pellegrini", permisos: { admin: true } }];
const reglasOn = (extra) => ({ presupuesto: { on: true, tablero: "presupuesto", asignado: "Marcos Pellegrini" }, stock: { on: true, tablero: "oficina", asignado: "Marcos Pellegrini" }, venc: { on: true, tablero: "oficina", asignado: "Norma" }, sims: { on: true, tablero: "oficina", asignado: "Seba" }, emerg: { on: true, tablero: "oficina", asignado: "Seba", horas: 2 }, resumen: { on: true }, ...(extra || {}) });

test("Automáticas: stock bajo mínimo -> una tarea por proveedor; se tilda al pedirlo y se cierra sola", async () => {
  const catalogo = { articulos: { BAT: { c: "BAT", d: "Batería 12V 7Ah", tipo: "cantidad", min: 10, prov: "Propiedad Protegida" }, SIR: { c: "SIR", d: "Sirena", tipo: "cantidad", min: 3, prov: "Propiedad Protegida" }, UTP: { c: "UTP", d: "Cable UTP", tipo: "cantidad", medida: "metros", min: 100, prov: "Cables SA" } } };
  const saldos = { ubic: { dep: { BAT: 4, SIR: 1, UTP: 500 } }, unidades: {}, pedidos: {} };
  const gh = ghFalso({ "tareas.json": { reglas: reglasOn() }, "stock/catalogo.json": catalogo, "stock/saldos.json": saldos });
  const avisos = [];
  const op = { gh, backend: null, forzar: true, leerTecnicos: async () => TECS, push: async (a, x) => avisos.push([a, x.titulo]) };
  let r = await A.revisarAutomaticas(op);
  assert.strictEqual(r.nuevas, 1);
  let t = gh.db().tareas.find((x) => x.auto.regla === "stock");
  assert.strictEqual(t.titulo, "Pedido a Propiedad Protegida");
  assert.deepStrictEqual(t.checklist.map((c) => c.cod).sort(), ["BAT", "SIR"]);
  assert.deepStrictEqual(t.asignados, ["Marcos Pellegrini"]);
  r = await A.revisarAutomaticas(op);
  assert.strictEqual(r.nuevas, 0, "no se repite");
  // Se marca BAT como pedido y la SIR se repone: la tarea se tilda y se cierra
  const sal2 = { ...saldos, ubic: { dep: { BAT: 4, SIR: 9, UTP: 500 } }, pedidos: { BAT: { fecha: "2026-12-01", cantidad: 20 } } };
  await gh.escribir("stock/saldos.json", sal2, gh.f["stock/saldos.json"].sha);
  await A.revisarAutomaticas(op);
  t = gh.db().tareas.find((x) => x.auto.regla === "stock");
  assert.ok(t.checklist.every((c) => c.ok));
  assert.strictEqual(t.estado, "terminada");
});

test("Automáticas: vencimiento en aviso -> tarea al responsable; al renovarlo se cierra sola", async () => {
  const hoy = new Date(Date.now() - 3 * 3600e3), f = (d) => new Date(hoy.getTime() + d * 864e5).toISOString().slice(0, 10);
  const venc = [{ id: "abc123", nombre: "Seguro de la Partner", categoria: "Seguros", fecha: f(5), aviso_dias: 10, responsable: "Norma" }, { id: "zzz999", nombre: "Matafuegos", fecha: f(90), aviso_dias: 10 }];
  const gh = ghFalso({ "tareas.json": { reglas: reglasOn() }, "vencimientos.json": venc });
  const op = { gh, backend: null, forzar: true, leerTecnicos: async () => TECS };
  const r = await A.revisarAutomaticas(op);
  assert.strictEqual(r.nuevas, 1);
  let t = gh.db().tareas.find((x) => x.auto.regla === "venc");
  assert.strictEqual(t.titulo, "Vence: Seguro de la Partner");
  assert.deepStrictEqual(t.asignados, ["Norma"]);
  assert.strictEqual(t.vence, f(5));
  await gh.escribir("vencimientos.json", [{ ...venc[0], fecha: f(370) }, venc[1]], gh.f["vencimientos.json"].sha);
  await A.revisarAutomaticas(op);
  t = gh.db().tareas.find((x) => x.auto.regla === "venc");
  assert.strictEqual(t.estado, "terminada");
  assert.match(t.historial.slice(-1)[0].t, /renovó/);
});

test("Automáticas: avisos de SIMs y emergencias sin pasar se cargan y se cierran solos; apagadas no hacen nada", () => {
  const db = T.normalizar(null); T.asegurarOficina(db);
  const ctx = { ahora: Date.now(), participantes: ["Seba", "Norma"], todos: ["Seba", "Norma"], nuevas: [], avisos: [], cambios: 0 };
  const R = reglasOn();
  A.reglaSims(db, R.sims, { simsAvisos: [{ id: "a1", numero: "3415551234", cliente: "Panadería", estado: "pendiente", motivos: ["sim_no_en_stock"] }], simsStock: [{ numero: "341-555-9999" }], simsInstaladas: [{ numero: "3415559999", cliente: "Kiosco" }] }, ctx);
  assert.strictEqual(ctx.nuevas.length, 2);
  A.reglaEmerg(db, R.emerg, { emergencias: [{ id: 7, cliente: "Rioja 1450", fecha_carga: new Date(Date.now() - 3 * 3600e3).toISOString(), revisado: 0 }, { id: 8, cliente: "Nueva", fecha_carga: new Date().toISOString(), revisado: 0 }] }, ctx);
  assert.strictEqual(ctx.nuevas.length, 3, "solo la que lleva más de 2 h");
  assert.strictEqual(ctx.nuevas[2].prioridad, "alta");
  A.reglaSims(db, R.sims, { simsAvisos: [{ id: "a1", estado: "resuelto" }], simsStock: [], simsInstaladas: [] }, ctx);
  A.reglaEmerg(db, R.emerg, { emergencias: [{ id: 7, revisado: 1 }] }, ctx);
  assert.ok(db.tareas.every((t) => t.estado === "terminada"));
});

test("Automáticas: el resumen de la mañana sale una vez por día y solo a quien tiene tareas", async () => {
  const db = T.normalizar(null); T.asegurarOficina(db);
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "A", tablero: "oficina", asignados: ["Norma"], vence: "2000-01-01" } }, "Seba", ["Seba", "Norma"], true, Date.now());
  const gh = ghFalso({ "tareas.json": db });
  const avisos = [];
  const op = { gh, backend: null, forzar: true, resumen: true, leerTecnicos: async () => TECS, push: async (a, x) => avisos.push([a[0], x.cuerpo]) };
  await A.revisarAutomaticas(op);
  await A.revisarAutomaticas(op);
  assert.deepStrictEqual(avisos, [["Norma", "1 abierta · 1 vencida"]]);
});

test("Automáticas: abrir el tablero crea el post-it de presupuesto aunque nadie abra Servicios pendientes", async () => {
  const gh = ghFalso({ "tareas.json": { reglas: reglasOn({ stock: { on: false }, venc: { on: false }, sims: { on: false }, emerg: { on: false } }) } });
  const servicios = [{ numero_servicio: "9001", cliente: "Kiosco Pepe", tarea: "Cambiar teclado", tipo: "Serv. Téc. Oficina" }, { numero_servicio: "9002", cliente: "Otro", tipo: "Serv. Técnico" }];
  const op = { gh, backend: null, forzar: true, leerTecnicos: async () => TECS, leerServicios: async () => servicios };
  let r = await A.revisarAutomaticas(op);
  assert.strictEqual(r.nuevas, 1);
  const t = gh.db().tareas.find((x) => x.auto && x.auto.regla === "presupuesto");
  assert.strictEqual(t.tablero, "presupuesto");
  assert.deepStrictEqual(t.asignados, ["Marcos Pellegrini"]);
  r = await A.revisarAutomaticas(op);
  assert.strictEqual(r.nuevas, 0, "no se repite");
  // Si Drive falla, no rompe el resto
  const r2 = await A.revisarAutomaticas({ ...op, leerServicios: async () => { throw new Error("sin Drive"); } });
  assert.ok(!r2.error);
});

test("Tareas: columnas configurables por tablero (renombrar, agregar, sacar, permisos)", () => {
  const db = base();
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "A", tablero: "oficina", asignados: ["Brenda"] } }, "Norma", P, false, ahora);
  const t = db.tareas[0];
  T.aplicar(db, { accion: "mover", id: t.id, estado: "espera", orden: [t.id] }, "Brenda", P, false, ahora + 1);
  // Oficina solo la configura un administrador
  let r = T.aplicar(db, { accion: "columnas", id: "oficina", columnas: [] }, "Brenda", P, false, ahora + 2);
  assert.strictEqual(r.status, 403);
  const cols = [
    { id: "pendiente", t: "Para hacer", color: "rosa" },
    { id: "c_revision1", t: "Revisión", color: "violeta", hint: "de Norma" },
    { id: "nueva-x", t: "Otra", color: "inventado" },
    { id: "proceso", t: "Haciendo", color: "azul" },
    { id: "terminada", t: "Listo", color: "verde" },
  ];
  r = T.aplicar(db, { accion: "columnas", id: "oficina", columnas: cols }, "Seba", P, true, ahora + 3);
  assert.ok(!r.error, r.error);
  const tb = db.tableros.find((b) => b.id === "oficina");
  assert.deepStrictEqual(tb.columnas.map((c) => c.id).slice(0, 2), ["pendiente", "c_revision1"]);
  assert.match(tb.columnas[2].id, /^c_/, "un id raro se reemplaza");
  assert.strictEqual(tb.columnas[2].color, "gris", "color inválido -> gris");
  assert.strictEqual(tb.columnas[0].t, "Para hacer");
  // La tarea que estaba en «espera» (que se sacó) vuelve a la primera
  assert.strictEqual(t.estado, "pendiente");
  // Se puede mover a una columna nueva, y no a una que no existe
  r = T.aplicar(db, { accion: "mover", id: t.id, estado: "c_revision1", orden: [t.id] }, "Brenda", P, false, ahora + 4);
  assert.ok(!r.error);
  assert.match(t.historial.slice(-1)[0].t, /Revisión/);
  r = T.aplicar(db, { accion: "mover", id: t.id, estado: "espera", orden: [t.id] }, "Brenda", P, false, ahora + 5);
  assert.strictEqual(r.status, 400);
  // La vista manda las columnas; el resto de los tableros sigue con las de siempre
  const v = T.vista(db, "Seba", P, {}, true);
  assert.strictEqual(v.tableros.find((b) => b.id === "oficina").columnas.length, 5);
  assert.strictEqual(v.tableros.find((b) => b.id === "presupuesto").columnas[2].id, "espera");
  // Volver a las de siempre
  T.aplicar(db, { accion: "columnas", id: "oficina", restablecer: true }, "Seba", P, true, ahora + 6);
  assert.strictEqual(t.estado, "pendiente");
  assert.ok(!tb.columnas);
  // Nunca más de 8, y siempre empieza en pendiente y termina en terminada
  const muchas = Array.from({ length: 12 }, (_, i) => ({ id: "c_col" + i, t: "C" + i }));
  T.aplicar(db, { accion: "columnas", id: "oficina", columnas: muchas }, "Seba", P, true, ahora + 7);
  assert.strictEqual(tb.columnas.length, 8);
  assert.strictEqual(tb.columnas[0].id, "pendiente");
  assert.strictEqual(tb.columnas[7].id, "terminada");
});

test("Tareas: cada uno elige el fondo del tablero (corcho por defecto)", () => {
  const db = base();
  assert.strictEqual(T.vista(db, "Brenda", P, {}, false).fondo, "corcho");
  let r = T.aplicar(db, { accion: "fondo", fondo: "pizarra" }, "Brenda", P, false, ahora);
  assert.ok(!r.error);
  assert.strictEqual(T.vista(db, "Brenda", P, {}, false).fondo, "pizarra");
  assert.strictEqual(T.vista(db, "Norma", P, {}, false).fondo, "corcho", "no cambia el de los demás");
  r = T.aplicar(db, { accion: "fondo", fondo: "<script>" }, "Brenda", P, false, ahora);
  assert.strictEqual(r.status, 400);
  assert.strictEqual(T.normalizar(JSON.parse(JSON.stringify(db))).fondos.Brenda, "pizarra");
});

test("Tareas: recuperar del archivo (y deshacer el archivado) vuelve al tablero sin duplicar", () => {
  const db = base();
  T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Llamar a Pepe", tablero: "oficina", asignados: ["Brenda"] } }, "Norma", P, false, ahora);
  const t = db.tareas[0];
  T.aplicar(db, { accion: "mover", id: t.id, estado: "espera", orden: [t.id] }, "Brenda", P, false, ahora + 1);
  assert.strictEqual(t.estado_ts, ahora + 1, "guarda cuándo cambió de columna");
  const r = T.aplicar(db, { accion: "archivar", id: t.id }, "Brenda", P, false, ahora + 2);
  const archivada = r.archivar[0];
  assert.strictEqual(db.tareas.length, 0);
  // deshacer: vuelve a la misma columna
  let r2 = T.aplicar(db, { accion: "restaurar", id: t.id, estado: "espera", deshacer: true, _item: archivada }, "Brenda", P, false, ahora + 3);
  assert.strictEqual(r2.sacarDelArchivo, t.id);
  assert.strictEqual(db.tareas[0].estado, "espera");
  assert.ok(!("archivada_ts" in db.tareas[0]));
  assert.match(db.tareas[0].historial.slice(-1)[0].t, /deshizo/);
  // doble click: no duplica
  T.aplicar(db, { accion: "restaurar", id: t.id, _item: archivada }, "Brenda", P, false, ahora + 4);
  assert.strictEqual(db.tareas.length, 1);
  // una terminada vieja que se recupera sin columna elegida va a la primera
  db.tareas = [];
  const vieja = { ...archivada, estado: "terminada", terminada_ts: ahora - 30 * 864e5 };
  T.aplicar(db, { accion: "restaurar", id: t.id, _item: vieja }, "Brenda", P, false, ahora + 5);
  assert.strictEqual(db.tareas[0].estado, "pendiente");
  assert.strictEqual(T.separarViejas(db, ahora + 6).length, 0, "no se vuelve a archivar enseguida");
});

test("Presupuesto: sin columna Tipo, el pedido que dice presupuestar/cotizar crea el post-it con la ficha del cliente", () => {
  const db = base();
  const servicios = [
    { numero_servicio: "38016", numero_cliente: "3311", cliente: "Guardia Florencia - Bosco Nicolas", direccion: "Pago Largo 438", localidad: "La Florida", tarea: "Presupuestar un comunicador nuevo" },
    { numero_servicio: "38017", numero_cliente: "120", cliente: "Kiosco Pepe", tarea: "Cotizar 4 cámaras para el depósito" },
    { numero_servicio: "38014", numero_cliente: "55", cliente: "Aguirre Esteban", tarea: "Revisar frente de portero que no funciona" },
    { numero_servicio: "38018", cliente: "Otro", tarea: "Cambiar batería", tipo: "Serv. Téc. Oficina" },
  ];
  const nuevas = T.tareasDePresupuesto(db, servicios, ["Marcos Pellegrini", "Norma"], ahora);
  assert.deepStrictEqual(nuevas.map((t) => t.auto.key).sort(), ["serv-oficina:38016", "serv-oficina:38017", "serv-oficina:38018"]);
  const g = nuevas.find((t) => t.auto.key === "serv-oficina:38016");
  assert.strictEqual(g.tablero, "presupuesto");
  assert.deepStrictEqual(g.asignados, ["Marcos Pellegrini"]);
  assert.strictEqual(g.cliente.numero, "3311");
  assert.match(g.cliente.nombre, /Guardia Florencia/);
  assert.match(g.desc, /Presupuestar un comunicador nuevo/);
  assert.match(g.historial[0].t, /presupuestar\/cotizar/);
  assert.strictEqual(T.tareasDePresupuesto(db, servicios, ["Marcos Pellegrini"], ahora + 1).length, 0, "no se repite");
});

test("Tareas: cada uno elige el orden de los tableros, cuál abre al entrar y queda registrado cuándo vio cada uno", () => {
  const db = base();
  let v = T.vista(db, "Brenda", P, {}, false);
  assert.deepStrictEqual(v.prefs, { orden: [], inicio: "", vistos: {} });
  T.aplicar(db, { accion: "prefs", orden: ["presupuesto", "oficina", "<mal>"], inicio: "presupuesto" }, "Brenda", P, false, ahora);
  T.aplicar(db, { accion: "prefs", visto: "oficina" }, "Brenda", P, false, ahora + 5);
  v = T.vista(db, "Brenda", P, {}, false);
  assert.deepStrictEqual(v.prefs.orden, ["presupuesto", "oficina"]);
  assert.strictEqual(v.prefs.inicio, "presupuesto");
  assert.strictEqual(v.prefs.vistos.oficina, ahora + 5);
  // No pisa lo de los demás y sobrevive a normalizar
  assert.deepStrictEqual(T.vista(db, "Norma", P, {}, false).prefs.orden, []);
  assert.strictEqual(T.normalizar(JSON.parse(JSON.stringify(db))).prefs.Brenda.inicio, "presupuesto");
  // Un tablero que no ve no aparece en sus preferencias
  T.aplicar(db, { accion: "prefs", inicio: "secreto" }, "Brenda", P, false, ahora + 6);
  assert.strictEqual(T.vista(db, "Brenda", P, {}, false).prefs.inicio, "");
});

test("Presupuestos: marcar aprobado / no aprobado, con monto; queda en el registro aunque se archive", () => {
  const db = base();
  let r = T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Presupuestar cámaras", tablero: "oficina", asignados: ["Brenda"], cliente: { numero: "77", nombre: "Gómez" } } }, "Norma", P, false, ahora);
  const t = db.tareas.find((x) => x.id === r.id);
  r = T.aplicar(db, { accion: "presupuesto", id: t.id, resultado: "aprobado", monto: "450.000,50", motivo: "" }, "Brenda", P, false, ahora + 1);
  assert.deepStrictEqual(t.presupuesto, { resultado: "aprobado", monto: 450000.5, motivo: "", ts: ahora + 1, por: "Brenda" });
  assert.strictEqual(r.avisos[0].titulo, "✅ Presupuesto aprobado");
  assert.deepStrictEqual(r.avisos[0].a, ["Norma"], "le avisa a quien la pidió, no a quien lo marcó");
  assert.ok(/APROBADO \(\$ 450\.000,5\)/.test(t.historial.slice(-1)[0].t));
  assert.strictEqual(db.presupuestos.length, 1);
  assert.strictEqual(db.presupuestos[0].cliente, "Gómez");
  // Cambiar a no aprobado reemplaza (no duplica); monto numérico tal cual
  T.aplicar(db, { accion: "presupuesto", id: t.id, resultado: "rechazado", monto: 1200.5, motivo: "Le pareció caro" }, "Brenda", P, false, ahora + 2);
  assert.strictEqual(db.presupuestos.length, 1);
  assert.strictEqual(db.presupuestos[0].resultado, "rechazado");
  assert.strictEqual(db.presupuestos[0].monto, 1200.5);
  // Archivar no borra el registro y la vista lo devuelve
  T.aplicar(db, { accion: "archivar", id: t.id }, "Brenda", P, false, ahora + 3);
  const v = T.vista(T.normalizar(JSON.parse(JSON.stringify(db))), "Paula", P, {}, false);
  assert.strictEqual(v.presupuestos.length, 1);
  // Borrar el resultado lo saca del registro
  const db2 = base();
  r = T.aplicar(db2, { accion: "guardar_tarea", tarea: { titulo: "Cotizar", tablero: "oficina", asignados: ["Brenda"] } }, "Brenda", P, false, ahora);
  T.aplicar(db2, { accion: "presupuesto", id: r.id, resultado: "aprobado" }, "Brenda", P, false, ahora + 1);
  r = T.aplicar(db2, { accion: "presupuesto", id: r.id, resultado: "" }, "Brenda", P, false, ahora + 2);
  assert.strictEqual(db2.presupuestos.length, 0);
  assert.strictEqual(db2.tareas[0].presupuesto, undefined);
  assert.strictEqual(r.avisos.length, 0, "marcó él mismo y es el único: no avisa a nadie");
});

test("Nota pegada arriba del post-it: avisa a quien hace la tarea y, al sacarla, a quien la pegó", () => {
  const db = base();
  let r = T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "Instalar cámaras", tablero: "oficina", asignados: ["Brenda"] } }, "Norma", P, false, ahora);
  const t = db.tareas.find((x) => x.id === r.id);
  r = T.aplicar(db, { accion: "nota", id: t.id, texto: "  Ojo: el cliente cambió el horario a la tarde  " }, "Paula", P, false, ahora + 1);
  assert.deepStrictEqual(t.nota, { texto: "Ojo: el cliente cambió el horario a la tarde", por: "Paula", ts: ahora + 1 });
  assert.deepStrictEqual(r.avisos[0].a, ["Brenda"]);
  assert.strictEqual(r.avisos[0].titulo, "📌 Nota de Paula");
  assert.deepStrictEqual(t.leidaPor, ["Paula"], "queda como no leída para el resto");
  assert.ok(/pegó una nota/.test(t.historial.slice(-1)[0].t));
  // Brenda la lee y la saca: le avisa a Paula
  r = T.aplicar(db, { accion: "nota", id: t.id, texto: "" }, "Brenda", P, false, ahora + 2);
  assert.strictEqual(t.nota, undefined);
  assert.deepStrictEqual(r.avisos[0].a, ["Paula"]);
  assert.strictEqual(r.avisos[0].titulo, "✓ Brenda leyó tu nota");
  assert.ok(/leyó y sacó la nota de Paula/.test(t.historial.slice(-1)[0].t));
  // Sin nota no hace nada
  r = T.aplicar(db, { accion: "nota", id: t.id, texto: "" }, "Brenda", P, false, ahora + 3);
  assert.strictEqual(r.avisos.length, 0);
  // Se guarda al recargar
  T.aplicar(db, { accion: "nota", id: t.id, texto: "Llamar antes" }, "Norma", P, false, ahora + 4);
  const v = T.vista(T.normalizar(JSON.parse(JSON.stringify(db))), "Brenda", P, {}, false);
  assert.strictEqual(v.tareas.find((x) => x.id === t.id).nota.texto, "Llamar antes");
});

test("Columnas: se puede ocultar cualquiera (también Terminada), pero no todas", () => {
  const C = T.limpiarColumnas([{ id: "pendiente", t: "Pendiente" }, { id: "proceso", t: "En proceso", oculta: true }, { id: "terminada", t: "Terminada", oculta: true }]);
  assert.deepStrictEqual(C.map((c) => [c.id, !!c.oculta]), [["pendiente", false], ["proceso", true], ["terminada", true]]);
  const todas = T.limpiarColumnas([{ id: "pendiente", t: "P", oculta: true }, { id: "terminada", t: "T", oculta: true }]);
  assert.deepStrictEqual(todas.map((c) => !!c.oculta), [false, true], "si se ocultan todas, la primera vuelve a verse");
  // Una tarea se puede mover a una columna oculta (Terminar sigue andando)
  const db = base();
  T.aplicar(db, { accion: "columnas", id: "oficina", columnas: [{ id: "pendiente", t: "Pendiente" }, { id: "terminada", t: "Terminada", oculta: true }] }, "Norma", P, true, ahora);
  assert.strictEqual(db.tableros.find((b) => b.id === "oficina").columnas[1].oculta, true);
  const r = T.aplicar(db, { accion: "guardar_tarea", tarea: { titulo: "x", tablero: "oficina", asignados: ["Norma"] } }, "Norma", P, false, ahora);
  T.aplicar(db, { accion: "mover", id: r.id, estado: "terminada", orden: [r.id] }, "Norma", P, false, ahora + 1);
  assert.strictEqual(db.tareas.find((t) => t.id === r.id).estado, "terminada");
});

test("Avatares dibujados: los mismos en el servidor y en la APP", () => {
  const A = require("../tareas-avatares.js");
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "lib", "tareas.js"), "utf8");
  const lista = JSON.parse(/const DIBUJOS_AVATAR = (\[[^\]]*\])/.exec(src)[1]);
  assert.deepStrictEqual(lista, A.ids);
  for (const k of A.ids) assert.match(A.DIBUJOS[k].svg, /^<svg viewBox="0 0 64 64"[\s\S]*<\/svg>$/);
});
