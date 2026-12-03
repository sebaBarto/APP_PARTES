const test = require("node:test");
const assert = require("node:assert");
process.env.SESION_SECRET = "secreto-de-prueba";
const SP = require("../lib/sistema-pc");

const PARTES = [
  { id: "p1", numero_servicio: "38032", numero_cliente: "5325", cliente: "Calvo Jorge", fecha: "2026-12-03", hora_entrada: "09:10", hora_salida: "10:40", tecnico: "Sebastian Purello", tecnico_segundo: "Cristian", tarea: "Se instaló sensor cortina.\nSe probó con el monitoreo.", observaciones: "Cliente conforme", costo_final: 150000, forma_pago: "Efectivo", pasado_sistema_offline: 0 },
  { id: "p0", numero_servicio: "037990", numero_cliente: "5325", fecha: "2026-11-20", hora_entrada: "23:30", hora_salida: "00:15", tecnico: "Marcos Torres", tarea: "Cambio de batería", importe: 20000, descuento_pct: 100, pasado_sistema_offline: 1 },
  { id: "p9", numero_servicio: "040001", numero_cliente: "999", fecha: "2026-12-01", tecnico: "Cristian", tarea: "x" },
];

test("Llave de la PC: firmada, se puede anular y no sirve con otra firma", () => {
  const { id, llave } = SP.crearLlavePc("Sebastian Bartolozzi", 1);
  const l = SP.leerLlavePc(llave);
  assert.deepStrictEqual(l, { nombre: "Sebastian Bartolozzi", id });
  assert.ok(SP.llaveVigente([{ id, nombre: "Sebastian Bartolozzi" }], l));
  assert.ok(!SP.llaveVigente([{ id: "otra", nombre: "Sebastian Bartolozzi" }], l), "anulada al generar otra");
  assert.strictEqual(SP.leerLlavePc(llave.slice(0, -2) + "xx"), null);
  assert.strictEqual(SP.leerLlavePc("s1.algo.firma"), null, "un pase común no es una llave de PC");
});

test("Busca por Nº de servicio aunque el sistema lo muestre con ceros adelante", () => {
  const r = SP.buscarParaSistema(PARTES, { numero_servicio: "038032", numero_cliente: "5325" });
  assert.strictEqual(r.por, "servicio");
  assert.strictEqual(r.partes.length, 1);
  const p = r.partes[0];
  assert.deepStrictEqual(
    [p.fecha, p.horas, p.horas_decimal, p.tecnicos, p.con_cargo, p.pasado],
    ["03-12-2026", "1:30", "1,5", ["Sebastian Purello", "Cristian"], true, false]
  );
  assert.strictEqual(p.monto, "150000");
  assert.strictEqual(SP.montoSistema({ importe: "$ 20.000", descuento_pct: 50 }), "10000");
  assert.strictEqual(SP.montoSistema({ costo_final: 1234.5 }), "1234,50");
  assert.strictEqual(SP.montoSistema({ importe: 20000, descuento_pct: 100 }), "", "sin cargo: sin monto");
});

test("Si no encuentra el servicio, ofrece los del cliente (primero los que no se pasaron)", () => {
  const r = SP.buscarParaSistema(PARTES, { numero_servicio: "11111", numero_cliente: "5325" });
  assert.strictEqual(r.por, "cliente");
  assert.deepStrictEqual(r.partes.map((x) => x.id), ["p1", "p0"]);
  const p0 = r.partes[1];
  assert.strictEqual(p0.horas, "0:45", "cruza la medianoche");
  assert.strictEqual(p0.con_cargo, false, "descuento del 100% = sin cargo");
  assert.strictEqual(SP.buscarParaSistema(PARTES, { numero_servicio: "1" }).partes.length, 0);
});

test("Formato texto para el programita: una clave por línea y saltos de línea escapados", () => {
  const t = SP.comoTexto(SP.buscarParaSistema(PARTES, { numero_servicio: "38032" }));
  assert.match(t, /^encontrados=1\npor=servicio\n---\n/);
  assert.match(t, /\ntarea=Se instaló sensor cortina\.\\nSe probó con el monitoreo\.\n/);
  assert.match(t, /\ntecnicos=Sebastian Purello\|Cristian\n/);
  assert.match(t, /\ncon_cargo=1\n/);
});

test("Endpoint: la llave de la PC solo lee partes para el sistema y marca pasados; anulada no sirve", async () => {
  process.env.GITHUB_DATA_TOKEN = "x"; process.env.GITHUB_DATA_REPO = "o/r";
  process.env.BACKEND_NUEVO_URL = "https://backend"; process.env.BACKEND_NUEVO_TOKEN = "t";
  const { id, llave } = SP.crearLlavePc("Sebastian Bartolozzi");
  let vigentes = [{ id, nombre: "Sebastian Bartolozzi" }];
  const marcados = [];
  global.fetch = async (url, op = {}) => {
    const json = (o, st = 200) => ({ ok: st < 300, status: st, json: async () => o, text: async () => JSON.stringify(o) });
    if (url.includes("api.github.com")) return json({ content: Buffer.from(JSON.stringify(vigentes)).toString("base64"), encoding: "base64", sha: "s" });
    if (url === "https://backend/api/partes") return json(PARTES);
    if (url.includes("/marcar-pasado-sistema")) { marcados.push([url, JSON.parse(op.body)]); return json({ ok: true }); }
    return json({}, 404);
  };
  const Module = require("module"), cargarViejo = Module._load;
  Module._load = function (pedido, ...resto) { return pedido === "nodemailer" ? { createTransport: () => ({ sendMail: async () => ({}) }) } : cargarViejo.call(this, pedido, ...resto); };
  const handler = require("../api/historial.js");
  Module._load = cargarViejo;
  const llamar = (method, query, body, tok = llave) => new Promise((resolve) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, json(o) { resolve({ status: this.statusCode, body: o }); }, send(t) { resolve({ status: this.statusCode, body: t }); }, end() { resolve({ status: this.statusCode }); } };
    handler({ method, query, body, headers: { authorization: "Bearer " + tok }, url: "/api/historial" }, res);
  });
  let r = await llamar("GET", { tipo: "para_sistema", numero_servicio: "038032", formato: "txt" });
  assert.strictEqual(r.status, 200);
  assert.match(r.body, /encontrados=1\npor=servicio/);
  r = await llamar("GET", { tipo: "stock" });
  assert.strictEqual(r.status, 403, "no sirve para otra cosa");
  r = await llamar("POST", {}, { accion: "marcar_pasado_sistema", id_parte: "p1", pasado: true });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(marcados[0][1], { pasado: true, tecnico: "Sebastian Bartolozzi" });
  vigentes = [{ id: "otra", nombre: "Sebastian Bartolozzi" }];
  r = await llamar("GET", { tipo: "para_sistema", numero_servicio: "038032" });
  assert.strictEqual(r.status, 401, "anulada");
  r = await llamar("GET", { tipo: "para_sistema" }, null, "p1.falsa.firma");
  assert.strictEqual(r.status, 401);
  // Solo Seba: una llave de otra persona (aunque esté vigente) no sirve, y no puede generarla
  const otra = SP.crearLlavePc("Brenda");
  vigentes = [{ id: otra.id, nombre: "Brenda" }];
  r = await llamar("GET", { tipo: "para_sistema", numero_servicio: "038032" }, null, otra.llave);
  assert.strictEqual(r.status, 401);
  const { crearSesion } = require("../lib/sesion");
  r = await llamar("POST", {}, { accion: "llave_pc" }, crearSesion({ nombre: "Brenda", rol: "admin" }));
  assert.strictEqual(r.status, 403);
  assert.ok(SP.puedeAutocompletar("sebastian bartolozzi") && !SP.puedeAutocompletar("Brenda"));
});
