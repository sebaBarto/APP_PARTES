const test = require("node:test");
const assert = require("node:assert");
const PP = require("../lib/pedido-pc");

const T0 = Date.parse("2026-12-14T13:00:00Z");

test("El panel pide, la PC lo toma una sola vez y avisa el resultado", () => {
  const db = PP.vacio();
  const a = PP.pedir(db, "guardar_app", "Sebastian Bartolozzi", T0);
  assert.ok(a.nuevo);
  const b = PP.pedir(db, "guardar_app", "Paula", T0 + 1000);
  assert.ok(!b.nuevo, "no se duplica si ya hay uno en curso");
  assert.strictEqual(b.pedido.id, a.pedido.id);

  const t1 = PP.tomar(db, T0 + 20000);
  assert.strictEqual(t1.pedido.id, a.pedido.id);
  assert.ok(t1.cambio);
  const t2 = PP.tomar(db, T0 + 50000);
  assert.strictEqual(t2.pedido, null, "la segunda consulta ya no lo devuelve");
  assert.ok(!t2.cambio, "y no hace falta escribir");

  assert.ok(!PP.terminar(db, { id: "otro", ok: true }, T0 + 60000).aceptado);
  assert.ok(PP.terminar(db, { id: a.pedido.id, ok: true, mensaje: "F7 10:01 · calendario guardado" }, T0 + 60000).aceptado);
  assert.strictEqual(db.pendiente, null);
  assert.deepStrictEqual([db.ultimo.ok, db.ultimo.mensaje, db.ultimo.por], [true, "F7 10:01 · calendario guardado", "Sebastian Bartolozzi"]);
});

test("Si la PC no lo toma en 10 minutos, se descarta y no se ejecuta después", () => {
  const db = PP.vacio();
  PP.pedir(db, "guardar_app", "Seba", T0);
  const t = PP.tomar(db, T0 + PP.VENCE_SIN_TOMAR_MS + 1000);
  assert.strictEqual(t.pedido, null);
  assert.ok(t.cambio);
  assert.strictEqual(db.ultimo.ok, false);
  assert.match(db.ultimo.mensaje, /no lo tomó/);
  assert.ok(PP.pedir(db, "guardar_app", "Seba", T0 + PP.VENCE_SIN_TOMAR_MS + 2000).nuevo, "se puede volver a pedir");
});

test("Si la PC lo tomó y no avisó, se libera a los 5 minutos", () => {
  const db = PP.vacio();
  PP.pedir(db, "guardar_app", "Seba", T0);
  PP.tomar(db, T0 + 1000);
  const e = PP.estado(db, T0 + 1000 + PP.VENCE_TOMADO_MS + 1);
  assert.strictEqual(e.pendiente, null);
  assert.match(e.ultimo.mensaje, /no avisó/);
  assert.ok(db.pendiente, "estado() no modifica el original");
});

test("Acción desconocida: error 400", () => {
  assert.throws(() => PP.pedir(PP.vacio(), "borrar_todo", "x", T0), (e) => e.status === 400);
});

test("conArchivo reintenta si otro escribió en el medio y no escribe si no hace falta", async () => {
  let guardado = null, sha = "a", escrituras = 0, conflicto = true;
  const gh = {
    async leer() { return { data: guardado, sha }; },
    async escribir(ruta, data) { escrituras++; if (conflicto) { conflicto = false; return { ok: false, status: 409 }; } guardado = JSON.parse(JSON.stringify(data)); return { ok: true }; },
  };
  const r = await PP.conArchivo(gh, (db) => PP.pedir(db, "guardar_app", "Seba", T0), "x");
  assert.ok(r.nuevo);
  assert.strictEqual(escrituras, 2);
  assert.ok(guardado.pendiente);
  const n = await PP.conArchivo(gh, (db) => { const t = PP.tomar(db, T0 + 1000); return t.cambio ? t : { ...t, sinEscribir: true }; }, "x");
  assert.ok(n.pedido);
  const m = await PP.conArchivo(gh, (db) => { const t = PP.tomar(db, T0 + 2000); return t.cambio ? t : { ...t, sinEscribir: true }; }, "x");
  assert.strictEqual(m.pedido, null);
  assert.strictEqual(escrituras, 3, "la consulta sin novedades no escribe");
});
