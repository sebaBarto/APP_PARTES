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
