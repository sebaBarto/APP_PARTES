// Pedido de baja del servicio: plazos, formulario público, mails y panel (datos inventados).
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
process.env.SESION_SECRET = process.env.SESION_SECRET || "secreto-de-prueba";
process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
let enviados = [], mailAnda = true;
require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(mailAnda ? 200 : 500).json({ ok: mailAnda }); } };
const P = require("../lib/baja-plazos");
const B = require("../lib/bajas");
const RL = require("../lib/registro-llaves");
const ar = (t) => new Date(t + "-03:00");

function ghFalso() {
  const store = {}; let n = 0;
  return { store, leer: async (r, def) => (store[r] ? { data: JSON.parse(store[r].t), sha: store[r].sha } : { data: JSON.parse(JSON.stringify(def)), sha: undefined }),
    escribir: async (r, data, sha) => { if ((store[r] && store[r].sha !== sha) || (!store[r] && sha)) return { ok: false, status: 409 }; store[r] = { t: JSON.stringify(data), sha: "s" + ++n }; return { ok: true, status: 200 }; } };
}
let ip = 0;
const llamar = (fn, req, ...extra) => new Promise((ok) => {
  const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, data: d }); } };
  fn({ query: {}, headers: { "x-real-ip": "10.1.0." + ++ip }, ...req }, res, ...extra);
});
const PEDIDO = { nombre: "Laura Gómez", doc: "30.111.222", cuentas: [{ domicilio: "Calle Ejemplo 1250, Rosario" }], telefono: "341 555 0142", email: "laura@mail.com", alcance: "todo", acepta: true, ultima_factura: "2026-12", clave: "clave-de-prueba-1" };
const post = (gh, x) => llamar(B.manejarPublico, { method: "POST", body: { ...PEDIDO, ...x } }, gh);
const PADRON = [
  { numero_cliente: "60", nombre: "Autotecnica/Gomez Laura (ex Moine)", direccion: "San Luis 100 3º Piso", localidad: "Rosario" },
  { numero_cliente: "99", nombre: "Gómez Laura", direccion: "Av. Salta 300", localidad: "Rosario" },
  { numero_cliente: "7", nombre: "Moine Carlos", direccion: "27 de Febrero 1500 - Alberdi", localidad: "Rosario" },
];
B._padron.leer = async () => PADRON;
const preparar = (t = "2026-12-29T12:00:00") => { RL._reiniciarTopes(); enviados = []; mailAnda = true; B._reloj.ahora = () => ar(t); return ghFalso(); };

test("bajas: última factura según el día y la hora", () => {
  const casos = [
    ["2026-12-29T12:28:00", "2026-12", true], ["2026-12-31T15:59:59", "2026-12", true],
    ["2026-12-31T16:00:00", "2027-01", false], ["2026-12-31T23:30:00", "2027-01", false], // ya es 1/1 en UTC
    ["2027-01-01T10:00:00", "2027-01", true], // antes del primer día hábil: la de enero igual sale
    ["2027-01-29T15:00:00", "2027-01", true], ["2027-01-29T16:00:00", "2027-02", false], ["2027-01-30T10:00:00", "2027-02", false], // el 31 es domingo
  ];
  for (const [t, ultima, aTiempo] of casos) { const c = P.calcular(ar(t)); assert.deepStrictEqual([c.ultima_factura, c.a_tiempo], [ultima, aTiempo], t); }
  const c = P.calcular(ar("2026-12-31T16:00:00"));
  assert.deepStrictEqual([c.ultima_txt, c.no_se_emite_txt, c.corte_txt], ["enero de 2027", "febrero de 2027", "jueves 31 de diciembre"]);
});
test("bajas: el último día hábil saltea fines de semana y feriados", () => {
  const u = (a, m) => P.ultimoHabil(a, m - 1).toISOString().slice(0, 10);
  assert.strictEqual(u(2027, 2), "2027-02-26");
  assert.strictEqual(u(2028, 2), "2028-02-25"); // 28 y 29: Carnaval
  assert.strictEqual(u(2024, 3), "2024-03-28"); // el 29 fue Viernes Santo
});
test("bajas: guarda, numera y manda los dos mails", async () => {
  const gh = preparar();
  const r = await post(gh, { comentario: "<b>hola</b>" });
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.constancia.numero, "BAJA-0001"); assert.strictEqual(r.data.copia_enviada, true);
  assert.deepStrictEqual(enviados.map((m) => [m.tipo, m.datos.para]).sort(), [["baja_cliente", "laura@mail.com"], ["baja_sat", "administracion@sat365.com.ar"]]);
  const g = JSON.parse(gh.store["bajas.json"].t);
  assert.strictEqual(g.bajas[0].ultima_factura, "2026-12"); assert.ok(!/[<>]/.test(g.bajas[0].comentario));
  // El mismo pedido repetido no entra dos veces ni manda otro mail.
  const otra = await post(gh, {}); assert.strictEqual(otra.data.constancia.numero, "BAJA-0001"); assert.strictEqual(enviados.length, 2);
  assert.strictEqual((await post(gh, { clave: "clave-de-prueba-2" })).data.constancia.numero, "BAJA-0002");
});
test("bajas: si pasó el corte con la página abierta, no se guarda y muestra el plazo nuevo", async () => {
  const gh = preparar("2026-12-31T16:01:00");
  const r = await post(gh, {});
  assert.strictEqual(r.status, 409); assert.strictEqual(r.data.plazo.ultima_factura, "2027-01"); assert.ok(!gh.store["bajas.json"]);
  assert.strictEqual((await post(gh, { ultima_factura: "2027-01" })).status, 200);
});
test("bajas: valida los datos y sigue aunque no salga el mail", async () => {
  const gh = preparar();
  for (const [x, campo] of [[{ nombre: "" }, "nombre"], [{ doc: "12" }, "doc"], [{ cuentas: [] }, "domicilio_0"], [{ varias: true, cuentas: [{ domicilio: "San Luis 100" }, { domicilio: "" }] }, "domicilio_1"], [{ varias: true, cuentas: [{ domicilio: "San Luis 100" }, { domicilio: "san luis 100" }] }, "domicilio_1"], [{ telefono: "1" }, "telefono"], [{ email: "a@b" }, "email"], [{ alcance: "parte" }, "parte"], [{ acepta: false }, "acepta"]]) {
    const r = await post(gh, x); assert.deepStrictEqual([r.status, r.data.campo], [400, campo]);
  }
  assert.strictEqual((await post(gh, { sitio_web: "x" })).status, 400);
  mailAnda = false; const r = await post(gh, {});
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.copia_enviada, false);
});
test("bajas: el panel lista y actualiza solo con permiso", async () => {
  const gh = preparar(); await post(gh, {});
  const deps = { tienePermisoAdmin: async () => false }, admin = { nombre: "Seba", rol: "admin" };
  assert.strictEqual((await llamar(B.manejarAdmin, { method: "GET" }, { nombre: "Otro", rol: "tecnico" }, gh, null, deps)).status, 403);
  const l = await llamar(B.manejarAdmin, { method: "GET" }, admin, gh, null, deps);
  assert.ok(l.data.length === 1 && !("clave" in l.data[0]));
  const r = await llamar(B.manejarAdmin, { method: "POST" }, admin, gh, { accion: "actualizar_baja", id: l.data[0].id, estado: "en_gestion", nota: "Llamar" }, deps);
  assert.strictEqual(r.data.baja.estado, "en_gestion"); assert.match(r.data.baja.historial.at(-1).texto, /En gestión.*Llamar/);
  assert.strictEqual((await llamar(B.manejarAdmin, { method: "POST" }, admin, gh, { accion: "actualizar_baja", id: "no", estado: "nueva", nota: "" }, deps)).status, 404);
});
test("bajas: cliente con varias direcciones: van solo las que cargó y las demás siguen", async () => {
  const gh = preparar();
  const r = await post(gh, { varias: true, cuentas: [{ domicilio: "San Luis 100", numero_cliente: "60" }, { domicilio: "Mitre 200" }] });
  assert.strictEqual(r.data.constancia.cuentas.length, 2);
  assert.match(r.data.constancia.cierre, /las direcciones que das de baja.*no figuran en este pedido siguen con servicio/);
  assert.deepStrictEqual(enviados[0].datos.cuentas.map((c) => c.domicilio), ["San Luis 100", "Mitre 200"]);
  // Con «una sola» nunca entra más de una, aunque hayan quedado cargadas.
  const una = await post(gh, { clave: "clave-de-prueba-3", varias: false, cuentas: [{ domicilio: "San Luis 100" }, { domicilio: "Mitre 200" }] });
  assert.strictEqual(una.data.constancia.cuentas.length, 1);
});
test("bajas: el monitoreo sigue hasta el último día del mes facturado, o antes si lo pide", async () => {
  const gh = preparar();
  const r = await post(gh, {}); assert.deepStrictEqual([r.data.constancia.monitoreo_txt, r.data.constancia.monitoreo_pedido], ["31 de diciembre de 2026", false]);
  const o = await post(gh, { clave: "clave-de-prueba-4", monitoreo: "otra", monitoreo_hasta: "2026-12-30" }); assert.deepStrictEqual([o.data.constancia.monitoreo_txt, o.data.constancia.monitoreo_pedido], ["30 de diciembre de 2026", true]);
  for (const f of ["", "2026-12-28", "2027-01-01", "2026-13-40", "x"]) { const x = await post(gh, { clave: "clave-de-prueba-5", monitoreo: "otra", monitoreo_hasta: f }); assert.deepStrictEqual([x.status, x.data.campo], [400, "monitoreo_hasta"], f); }
  assert.deepStrictEqual([P.calcular(ar("2026-12-31T16:00:00")).fin, P.calcular(ar("2027-01-29T17:00:00")).fin], ["2027-01-31", "2027-02-28"]);
});
test("bajas: el panel avisa la deuda y no inventa «al día» cuando falta el dato", async () => {
  const gh = preparar(), admin = { nombre: "Seba", rol: "admin" };
  await post(gh, { varias: true, cuentas: [{ domicilio: "San Luis 100", numero_cliente: "0060" }, { domicilio: "Mitre 200" }, { domicilio: "Salta 300", numero_cliente: "99" }] });
  const ver = async () => (await llamar(B.manejarAdmin, { method: "GET" }, admin, gh, null, {})).data[0].deuda;
  assert.deepStrictEqual((await ver())[0], { abono: { estado: "sin_dato" }, servicios: { estado: "sin_dato" } });
  await gh.escribir("mi-sat/estado-cuenta.json", { actualizado_en: "2026-12-20T10:00:00Z", clientes: { 60: { estado: "pendiente", saldo: 45000 } } });
  await gh.escribir("mi-sat/deuda-servicios.json", { actualizado_en: "2026-12-21T10:00:00Z", clientes: {} });
  const d = await ver();
  assert.deepStrictEqual(d[0].abono, { actualizado: "2026-12-20", estado: "debe", saldo: 45000 });
  assert.strictEqual(d[0].servicios.estado, "al_dia"); assert.strictEqual(d[1], null); assert.strictEqual(d[2].abono.estado, "sin_dato");
});
test("bajas: busca el N° de cliente por nombre y dirección, y controla el que escribió", () => {
  const { buscar } = require("../lib/buscar-numero");
  const b = (nombre, domicilio, numero_cliente) => { const r = buscar({ nombre, domicilio, numero_cliente }, PADRON); return [r.estado, r.cliente ? r.cliente.numero_cliente : (r.candidatos || []).map((c) => c.numero_cliente).join()]; };
  assert.deepStrictEqual(b("Laura Beatriz Gómez", "Calle San Luis 100, Rosario"), ["coincide", "60"]);
  assert.deepStrictEqual(b("carlos moine", "27 de febrero 1500"), ["coincide", "7"]);
  assert.deepStrictEqual(b("Moine", "San Luis 100"), ["dudoso", "60"]); // dueño anterior: no alcanza
  assert.deepStrictEqual(b("Laura Gomez", "Mitre 5000"), ["dudoso", "60,99"]);
  assert.deepStrictEqual(b("Pedro Ruiz", "Mendoza 1"), ["no_encontrado", ""]);
  assert.deepStrictEqual(b("Laura Gomez", "San Luis 100", "060"), ["coincide", "60"]);
  assert.deepStrictEqual(b("Laura Gomez", "San Luis 100", "7"), ["no_corresponde", "7,60,99"]);
  assert.strictEqual(b("Laura Gomez", "San Luis 100", "123456")[0], "no_existe");
});
test("bajas: la oficina confirma el N°, y al cliente nunca se le informa", async () => {
  const gh = preparar(), admin = { nombre: "Seba", rol: "admin" }, adm = (body) => llamar(B.manejarAdmin, { method: body ? "POST" : "GET" }, admin, gh, body, {});
  const p = await post(gh, { cuentas: [{ domicilio: "San Luis 100" }] });
  assert.ok(!/"60"|cruce/.test(JSON.stringify(p.data)));
  const x = (await adm()).data[0]; assert.strictEqual(x.cruce[0].cliente.numero_cliente, "60");
  const r = await adm({ accion: "confirmar_numero_baja", id: x.id, cuenta: 0, numero_cliente: "60" });
  assert.strictEqual(r.data.baja.cuentas[0].confirmado.numero_cliente, "60"); assert.match(r.data.baja.historial.at(-1).texto, /San Luis 100 es el cliente N° 60/);
  assert.strictEqual((await adm({ accion: "confirmar_numero_baja", id: x.id, cuenta: 0, numero_cliente: "555" })).status, 404);
  assert.ok(!(await adm({ accion: "confirmar_numero_baja", id: x.id, cuenta: 0, numero_cliente: "" })).data.baja.cuentas[0].confirmado);
  B._padron.leer = async () => { throw new Error("caída"); };
  const c = await adm(); assert.strictEqual(c.status, 200); assert.strictEqual(c.data[0].cruce[0].estado, "sin_listado");
  B._padron.leer = async () => PADRON;
});
test("bajas: se finaliza con todos los pasos resueltos y el mail final sale una sola vez", async () => {
  const gh = preparar(), admin = { nombre: "Norma", rol: "admin" }, adm = (body) => llamar(B.manejarAdmin, { method: body ? "POST" : "GET" }, admin, gh, body, {});
  await post(gh, { motivo: "El precio", varias: true, cuentas: [{ domicilio: "San Luis 100" }, { domicilio: "Mitre 200" }] });
  assert.strictEqual(enviados.find((m) => m.tipo === "baja_sat").datos.llamar, true);
  const x = (await adm()).data[0], fin = { accion: "actualizar_baja", id: x.id, estado: "finalizada", nota: "" }; assert.strictEqual(x.llamar, true); enviados = [];
  const paso = (cuenta, p, valor) => adm({ accion: "paso_baja", id: x.id, cuenta, paso: p, valor });
  assert.strictEqual((await paso(0, "constructor", "hecho")).status, 400); assert.strictEqual((await paso(9, "s24", "hecho")).status, 404);
  const u = await paso(0, "s24", "hecho"); assert.deepStrictEqual([u.data.baja.estado, u.data.baja.cuentas[0].pasos.s24.valor, u.data.baja.cuentas[0].pasos.s24.por], ["en_gestion", "hecho", "Norma"]);
  assert.ok(!(await paso(0, "s24", "")).data.baja.cuentas[0].pasos.s24);
  for (const i of [0, 1]) for (const p of ["sistema", "s24", "chip", "nube", "retiro"]) if (!(i && p === "retiro")) await paso(i, p, p === "nube" ? "no" : "hecho");
  const f = await adm(fin); assert.strictEqual(f.status, 409); assert.match(f.data.error, /Retiro de equipos \(Mitre 200\)/); assert.strictEqual(enviados.length, 0);
  await paso(1, "retiro", "no");
  mailAnda = false; const g = await adm(fin); assert.deepStrictEqual([g.data.baja.estado, g.data.mail, g.data.baja.mails.final], ["finalizada", false, false]);
  mailAnda = true; assert.strictEqual((await adm({ accion: "mail_final_baja", id: x.id })).data.mail, true);
  assert.strictEqual((await adm({ accion: "mail_final_baja", id: x.id })).status, 409); assert.strictEqual((await paso(0, "s24", "")).status, 409);
  await adm({ ...fin, estado: "en_gestion" }); await adm(fin);
  assert.deepStrictEqual(enviados.map((m) => [m.tipo, m.datos.para]), [["baja_final", "laura@mail.com"], ["baja_final", "laura@mail.com"]]); // el que falló y el que salió
  assert.ok(!JSON.stringify(enviados).includes("pasos"));
});
