const test = require("node:test");
const assert = require("node:assert");
Object.assign(process.env, { GITHUB_DATA_TOKEN: "x", GITHUB_DATA_REPO: "x/y", SESION_SECRET: "secreto-de-prueba", BACKEND_NUEVO_URL: "https://backend.prueba", BACKEND_NUEVO_TOKEN: "t" });
const u = require("../facturas-utils");
const misat = require("../lib/mi-sat");

test("nombre del archivo: N° de cliente y de factura", () => {
  const ok = { "cliente 7117-factura 0003-00036623.pdf": ["7117", "3", "36623", ""], "Cliente 7117 - Factura 0003-00036623 (1).PDF": ["7117", "3", "36623", ""], "cliente7117-factura36623.pdf": ["7117", "", "36623", ""],
    "cliente 0042-factura A 0003-00036623.pdf": ["42", "3", "36623", "A"], "cliente_7117-factura_B_0003-00000009.pdf": ["7117", "3", "9", "B"], "7117-factura 0003-00036623.pdf": ["7117", "3", "36623", ""], "cliente Nº 7117–factura Nº 0003-00036623.pdf": ["7117", "3", "36623", ""] };
  for (const [a, [cliente, punto, numero, letra]] of Object.entries(ok)) { const n = u.leerNombre(a); assert.ok(n, a); assert.deepStrictEqual([n.cliente, n.punto, n.numero, n.letra], [cliente, punto, numero, letra], a); }
  for (const a of ["FACTURA_A_0003-00036623_Aguirre.pdf", "FACTURA_A_0003-00036623.pdf", "factura 0003-00036623.pdf", "0003-00036623.pdf", "cliente 7117.pdf", "cliente 71178.pdf", "presupuesto 12.pdf", "cliente-factura 0003-00036623.pdf"]) assert.strictEqual(u.leerNombre(a), null, a);
});

const TEXTO = `A
COD. 01
FACTURA N° 0003-00036623
Fecha: 18/12/2026
CUIT: 30-11111111-1 Inicio de Actividades: 01/03/1998
Señor/es: PEREZ JUAN CARLOS
Período: 01/12/2026 al 31/12/2026 Vencimiento: 28/12/2026
Subtotal $ 590.909,09
IVA 21% $ 124.090,91
Total $ 715.000,00
CAE: 71234567890123 Fecha Vto. CAE: 30/12/2026`;
test("texto del PDF: letra, fechas y total, sin confundir CAE ni subtotal", () => {
  const n = u.leerNombre("cliente 7117-factura 0003-00036623.pdf"), d = u.leerTexto(TEXTO, n);
  assert.deepStrictEqual(d, { letra: "A", punto: "3", fecha: "2026-12-18", vence: "2026-12-28", total: 715000, numeroOk: true, conTexto: true });
  assert.strictEqual(u.leerTexto(TEXTO, u.leerNombre("cliente 7117-factura 0003-00036624.pdf")).numeroOk, false);
  assert.strictEqual(u.leerTexto("", n).conTexto, false);
});
test("el nombre del cliente tiene que figurar en la factura", () => {
  assert.ok(u.nombreCoincide("PEREZ, JUAN", TEXTO));
  assert.ok(!u.nombreCoincide("PEREZ, MARTA", TEXTO));
  assert.ok(!u.nombreCoincide("", TEXTO));
});

// ---------- servidor ----------
const store = {}, r2 = {}; let n = 0;
const gh = {
  leer: async (r, def) => (store[r] ? { data: JSON.parse(store[r].t), sha: store[r].sha } : { data: def }),
  escribir: async (r, data, sha) => { if ((store[r] || {}).sha !== sha) return { ok: false, status: 409 }; store[r] = { t: JSON.stringify(data), sha: "s" + ++n }; return { ok: true, status: 200 }; },
};
const resp = (status, d) => ({ ok: status < 300, status, json: async () => d, arrayBuffer: async () => d });
global.fetch = async (url, o = {}) => {
  const p = new URL(url).pathname, m = p.match(/^\/api\/instalaciones\/misat-facturas\/fotos(?:\/([^/]+)(\/borrar)?)?$/);
  if (m && !m[1]) { const b = JSON.parse(o.body); r2[b.nombre_archivo] = Buffer.from(b.base64, "base64"); return resp(200, { ok: true }); }
  if (m && m[2]) { delete r2[m[1]]; return resp(200, {}); }
  if (m) return r2[m[1]] ? resp(200, r2[m[1]]) : resp(404, {});
  if (p === "/api/clientes") return resp(200, [{ numero_cliente: "7117", nombre: "PEREZ JUAN" }, { numero_cliente: "0042", nombre: "GOMEZ ANA" }]);
  if (p.startsWith("/api/admin-login")) return resp(200, { bloqueado: false });
  return resp(200, []);
};
const llamar = (fn, req, ...extra) => new Promise((ok) => {
  const res = { c: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.c = c; return this; }, json(d) { ok({ status: this.c, d }); }, send(d) { ok({ status: this.c, d, h: this.h }); } };
  fn({ query: {}, method: "POST", ...req, headers: { "x-real-ip": "10.1.1." + ++n, ...(req.headers || {}) } }, res, ...extra);
});
const admin = (body, query, rol = "admin") => llamar(misat.manejarAdmin, { body, query: query || {}, method: body ? "POST" : "GET" }, { nombre: "Seba", rol }, gh);
const PDF = Buffer.from("%PDF-1.4 " + "x".repeat(200)).toString("base64");
const subir = async (f) => { const { d } = await admin({ accion: "subir_factura", base64: PDF }); return { cliente: "7117", letra: "A", punto: "3", numero: "36623", fecha: "2026-12-18", vence: "", total: 715000, archivo: d.archivo, ...f }; };
async function entrar(numero) {
  await llamar(misat.manejarPortal, { body: { accion: "pedir_acceso", numero_cliente: numero, celular: "3415551234", dni: "20333444", clave: "unaClave77x" } }, gh);
  const id = JSON.parse(store["mi-sat/cuentas.json"].t).find((c) => c.numero_cliente === numero).id;
  await admin({ accion: "aprobar", id });
  return (await llamar(misat.manejarPortal, { body: { accion: "login", numero_cliente: numero, clave: "unaClave77x" } }, gh)).d.pase;
}

test("cargar, no repetir, y que cada cliente vea y baje solo las suyas", async () => {
  assert.strictEqual((await admin({ accion: "subir_factura", base64: PDF }, {}, "tecnico")).status, 403);
  assert.strictEqual((await admin({ accion: "subir_factura", base64: Buffer.from("<html>".repeat(50)).toString("base64") })).status, 400);
  const r = await admin({ accion: "registrar_facturas", facturas: [await subir(), await subir({ cliente: "42", numero: "36624" }), await subir({ cliente: "42" }), await subir({ cliente: "999", numero: "1" }), await subir({ letra: "B" }), { ...(await subir({ numero: "5" })), archivo: "../../planos/x.pdf" }] });
  assert.strictEqual(r.d.cargadas.length, 3);
  assert.deepStrictEqual(r.d.rechazadas.map((x) => x.error), ["Ya estaba cargada", "Ese número de cliente no está en la base", "Falta el PDF"]);
  const otra = await admin({ accion: "registrar_facturas", facturas: [await subir()] });
  assert.strictEqual(otra.d.cargadas.length, 0);

  const paseA = await entrar("7117"), paseB = await entrar("0042");
  const portal = (pase, body) => llamar(misat.manejarPortal, { body, headers: { "x-misat": pase } }, gh);
  const a = (await portal(paseA, { accion: "datos" })).d.facturas, b = (await portal(paseB, { accion: "datos" })).d.facturas;
  assert.deepStrictEqual(a.map((f) => f.letra + f.comprobante).sort(), ["A0003-00036623", "B0003-00036623"]);
  assert.deepStrictEqual(b.map((f) => f.comprobante), ["0003-00036624"]);
  assert.ok(!JSON.stringify(a).includes(".pdf"), "no se manda el nombre interno del archivo");
  const pdf = await portal(paseA, { accion: "factura", id: a[0].id });
  assert.strictEqual(pdf.h["Content-Type"], "application/pdf"); assert.ok(pdf.d.toString().startsWith("%PDF-"));
  assert.strictEqual((await portal(paseB, { accion: "factura", id: a[0].id })).status, 404, "la de otro cliente no se baja");
  assert.strictEqual((await llamar(misat.manejarPortal, { body: { accion: "factura", id: a[0].id } }, gh)).status, 401);

  assert.strictEqual((await admin(null, { facturas: "1" })).d.length, 3);
  assert.strictEqual((await admin({ accion: "borrar_factura", id: a[0].id })).status, 200);
  assert.strictEqual((await portal(paseA, { accion: "factura", id: a[0].id })).status, 404);
  assert.strictEqual(Object.keys(r2).filter((k) => JSON.parse(store[Object.keys(store).find((s) => /facturas/.test(s))].t).some((f) => f.archivo === k)).length, 2);
});
test("el cliente ve solo sus últimas 5, de la más nueva a la más vieja", async () => {
  const items = []; for (let i = 1; i <= 7; i++) items.push(await subir({ cliente: "42", numero: String(500 + i), fecha: `2026-0${i}-10` }));
  await admin({ accion: "registrar_facturas", facturas: items });
  const f = await require("../lib/facturas").deCliente(gh, "0042");
  assert.deepStrictEqual(f.map((x) => x.fecha.slice(5, 7)), ["12", "07", "06", "05", "04"]);
});
