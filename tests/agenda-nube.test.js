const test = require("node:test");
const assert = require("node:assert");
const { armarAgenda, guardarAgendaNube } = require("../lib/agenda-nube");

const AHORA = Date.parse("2026-12-16T13:00:00Z");
const tarea = (fecha, hora_inicio, tarea, tecnico = "Torres") => ({ fecha, hora_inicio, hora_fin: "10:00", tecnico, tarea });

test("Copia lo mínimo, ordenado, y no el detalle de la tarea", () => {
  const a = armarAgenda({
    tecnicos: ["Torres", "Purello"],
    tareas: [
      tarea("2026-12-17", "9:00", "Servicio: Kiosco Sur\nMitre 10"),
      tarea("2026-12-16", "10:00", "Servicio: Panadería Uno\nSan Martín 100 - 2 B - Avellaneda\nTel 1144445555 clave 1234"),
      tarea("2026-12-16", "9:00", "Edificio Dos\nBelgrano 5 - Lanús"),
    ],
  }, AHORA);
  assert.deepStrictEqual(a.tareas.map((t) => t.cliente), ["Edificio Dos", "Panadería Uno", "Kiosco Sur"]);
  assert.deepStrictEqual([a.tareas[1].direccion, a.tareas[1].localidad], ["San Martín 100 - 2 B", "Avellaneda"]);
  assert.ok(!/1144445555|1234/.test(JSON.stringify(a)));
  assert.deepStrictEqual(a.tecnicos, ["Torres", "Purello"]);
});

test("Deja afuera lo viejo, lo lejano y lo que no tiene fecha", () => {
  const a = armarAgenda({ tareas: ["2026-11-01", "2026-12-14", "2027-03-01", null].map((f) => tarea(f, "9:00", "X")) }, AHORA);
  assert.deepStrictEqual(a.tareas.map((t) => t.fecha), ["2026-12-14"]);
  assert.deepStrictEqual(armarAgenda(null, AHORA), { tareas: [], tecnicos: [] });
});

test("Si Cloudflare falla no rompe, y lo repetido no se vuelve a mandar", async () => {
  const original = global.fetch, error = console.error;
  console.error = () => {};
  process.env.BACKEND_NUEVO_URL = "https://backend.test";
  process.env.BACKEND_NUEVO_TOKEN = "prueba";
  const datos = { tecnicos: ["Torres"], tareas: [tarea("2026-12-16", "9:00", "Uno")] };
  try {
    global.fetch = async () => { throw new Error("sin red"); };
    assert.strictEqual(await guardarAgendaNube(datos, AHORA), false);
    global.fetch = async () => ({ ok: false, status: 404 });
    assert.strictEqual(await guardarAgendaNube(datos, AHORA), false);
    const pedidos = [];
    global.fetch = async (url, o) => { pedidos.push([url, JSON.parse(o.body)]); return { ok: true }; };
    assert.strictEqual(await guardarAgendaNube(datos, AHORA), true);
    assert.strictEqual(await guardarAgendaNube(datos, AHORA + 1000), false);
    assert.strictEqual(await guardarAgendaNube(datos, AHORA + 6 * 60e3), true);
    assert.strictEqual(pedidos.length, 2);
    assert.strictEqual(pedidos[0][0], "https://backend.test/api/agenda-semana");
    assert.strictEqual(pedidos[0][1].tareas[0].cliente, "Uno");
  } finally { global.fetch = original; console.error = error; }
});
