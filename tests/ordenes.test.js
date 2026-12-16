// Órdenes a firmar: carga de la oficina, firma del cliente, PDF y copias por mail — datos inventados.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
process.env.SESION_SECRET = process.env.SESION_SECRET || "secreto-de-prueba";
process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";

// Los mails no salen: se juntan para revisarlos.
let enviados = [], mailRoto = false;
require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { if (mailRoto) { res.status(500).json({ error: "caído" }); return; } enviados.push(req.body); res.status(200).json({ ok: true }); } };
const O = require("../lib/ordenes"), D = require("../orden-doc.js");
const pdfs = {};
O._prueba.archivos.guardar = async (r, b) => { pdfs[r] = b; };
O._prueba.archivos.leer = async (r) => pdfs[r];

function ghFalso() {
  const store = {}; let n = 0;
  return {
    store,
    leer: async (r, def) => { await new Promise((ok) => setImmediate(ok)); return store[r] ? { data: JSON.parse(store[r].t), sha: store[r].sha } : { data: def, sha: undefined }; },
    escribir: async (r, data, sha) => { await new Promise((ok) => setImmediate(ok)); if ((store[r] && store[r].sha !== sha) || (!store[r] && sha)) return { ok: false, status: 409 }; store[r] = { t: JSON.stringify(data), sha: "s" + ++n }; return { ok: true, status: 200 }; },
  };
}
function png(w = 400, h = 150) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
  const parte = (t, d) => { const c = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), k = Buffer.alloc(4); l.writeUInt32BE(d.length); k.writeUInt32BE(crc(c)); return Buffer.concat([l, c, k]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  const filas = Buffer.alloc(h * (w * 4 + 1)); for (let i = 0; i < w; i++) filas[(h >> 1) * (w * 4 + 1) + 1 + i * 4 + 3] = 255;
  return "data:image/png;base64," + Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), parte("IHDR", ih), parte("IDAT", zlib.deflateSync(filas)), parte("IEND", Buffer.alloc(0))]).toString("base64");
}
const llamar = (fn, req, ...x) => new Promise((ok) => {
  const res = { statusCode: 200, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, data: d }); }, send(d) { ok({ status: this.statusCode, data: d, h: this.h }); } };
  fn({ query: {}, headers: { "x-forwarded-for": "10.1.1.1", "user-agent": "Prueba" }, ...req }, res, ...x);
});
const SEBA = { nombre: "Seba", rol: "admin" }, deps = { tienePermisoAdmin: async (n) => n === "Brenda" };
const oficina = (gh, body, quien = SEBA) => llamar(O.manejarAdmin, { method: "POST" }, quien, gh, body, deps);
const cliente = (gh, t, body) => llamar(O.manejarPublico, body ? { method: "POST", query: { t }, body } : { method: "GET", query: { t } }, gh, {});
const tokenDe = (r) => new URL(r.data.orden.link).searchParams.get("t");
const ORDEN = { nombre: "Panadería Ejemplo", firmante: "Laura Méndez", direccion: "Calle Ejemplo 1250, Rosario", telefono: "341 555-0142", mail: "laura@example.com", tipo: "Ampliación", desc: "Cubrir el depósito", items: [{ cant: 2, d: "Detector infrarrojo", u: "Depósito" }], materiales: "310.000", mano_obra: "140.000", anticipo: 50, garantia: 12, validez: 3, no_incluye: "Pintura", plazo: "10 días hábiles" };
const FIRMA = { accion: "firmar", acepta: true, nombre: "Laura Méndez", dni: "12.345.678", mail: "laura@example.com", firma: png() };
const crear = (gh, extra = {}) => oficina(gh, { accion: "crear_orden", via: "whatsapp", orden: { ...ORDEN, ...extra } });

test("ordenes: se crea, el cliente la ve, la firma, y salen el PDF y las dos copias", async () => {
  enviados = []; const gh = ghFalso();
  const c = await crear(gh);
  assert.strictEqual(c.status, 200);
  assert.strictEqual(c.data.orden.numero, "OT-0001");
  assert.match(c.data.orden.link, /^https:\/\/pedido\.sat365\.com\.ar\/firmar\?t=[\w-]{32}$/);
  assert.strictEqual(enviados.length, 0, "por WhatsApp no sale ningún mail al crearla");
  const t = tokenDe(c), v = await cliente(gh, t);
  assert.strictEqual(v.data.estado, "pendiente");
  const texto = JSON.stringify(v.data);
  for (const x of ["$ 450.000", "$ 225.000", "10 días corridos", "12 meses"]) assert.ok(texto.includes(x), x);
  assert.ok(!texto.includes(t) && !/historial|"por"|10\.1\.1\.1/.test(texto), "el cliente no ve datos internos");
  const f = await cliente(gh, t, { ...FIRMA, huella: v.data.huella });
  assert.strictEqual(f.status, 200, JSON.stringify(f.data));
  assert.strictEqual(f.data.orden.estado, "firmada");
  assert.deepStrictEqual(enviados.map((m) => m.tipo).sort(), ["orden_firmada_cliente", "orden_firmada_sat"]);
  assert.ok(enviados.every((m) => Buffer.from(m.datos.adjuntos[0].base64, "base64").subarray(0, 5).toString() === "%PDF-"));
  const lista = (await llamar(O.manejarAdmin, { method: "GET" }, SEBA, gh, null, deps)).data;
  assert.strictEqual(lista[0].firma.dni, "12345678");
  assert.ok(lista[0].copias.sat && lista[0].copias.cliente && lista[0].visto);
  const bajada = await llamar(O.manejarPublico, { method: "GET", query: { t, pdf: "1" } }, gh, {});
  assert.strictEqual(bajada.h["Content-Type"], "application/pdf");
  const deOficina = await llamar(O.manejarAdmin, { method: "GET", query: { pdf: lista[0].id } }, SEBA, gh, null, deps);
  assert.ok(deOficina.data.equals(bajada.data));
  if (process.env.GUARDAR_PDF) fs.writeFileSync(process.env.GUARDAR_PDF, bajada.data);
});

test("ordenes: solo la oficina (o un técnico con permiso de panel) puede verlas y mandarlas", async () => {
  const gh = ghFalso();
  assert.strictEqual((await oficina(gh, { accion: "crear_orden", orden: ORDEN }, { nombre: "Técnico", rol: "tecnico" })).status, 403);
  assert.strictEqual((await llamar(O.manejarAdmin, { method: "GET" }, { nombre: "Técnico", rol: "tecnico" }, gh, null, deps)).status, 403);
  assert.strictEqual((await oficina(gh, { accion: "crear_orden", orden: ORDEN }, { nombre: "Brenda", rol: "tecnico" })).status, 200);
});

test("ordenes: no se firma con datos incompletos, un enlace inventado ni una versión vieja", async () => {
  const gh = ghFalso(), t = tokenDe(await crear(gh)), huella = (await cliente(gh, t)).data.huella;
  for (const [x, dice] of [[{ acepta: false }, /casilla/], [{ nombre: "Laura" }, /apellido/], [{ dni: "123" }, /DNI/], [{ mail: "a@b" }, /mail/], [{ firma: "" }, /firma/], [{ firma: "data:image/png;base64,AAAA" }, /firma/], [{ firma: png(9000, 100) }, /firma/]]) {
    const r = await cliente(gh, t, { ...FIRMA, huella, ...x });
    assert.strictEqual(r.status, 400); assert.match(r.data.error, dice);
  }
  assert.strictEqual((await cliente(gh, t, { ...FIRMA, huella: "otra" })).status, 409);
  assert.strictEqual((await cliente(gh, "x".repeat(32))).status, 404);
  assert.strictEqual((await cliente(gh, "")).status, 404);
  assert.strictEqual((await llamar(O.manejarPublico, { method: "GET", query: { t, pdf: "1" } }, gh, {})).status, 404, "sin firmar no hay PDF");
});

test("ordenes: si se toca dos veces «Firmar» queda una sola firma", async () => {
  enviados = []; const gh = ghFalso(), t = tokenDe(await crear(gh)), huella = (await cliente(gh, t)).data.huella;
  const r = await Promise.all([1, 2, 3].map(() => cliente(gh, t, { ...FIRMA, huella })));
  assert.deepStrictEqual(r.map((x) => x.status).sort(), [200, 409, 409]);
  assert.strictEqual(enviados.filter((m) => m.tipo === "orden_firmada_cliente").length, 1);
});

test("ordenes: el cliente pide un cambio, se corrige y el enlace anterior deja de servir", async () => {
  enviados = []; const gh = ghFalso(), c = await crear(gh), t = tokenDe(c), huella = (await cliente(gh, t)).data.huella;
  const r = await cliente(gh, t, { accion: "cambio", texto: "Falta la sirena" });
  assert.strictEqual(r.data.orden.estado, "cambio");
  assert.strictEqual(enviados[0].tipo, "orden_cambio");
  assert.strictEqual((await cliente(gh, t, { ...FIRMA, huella })).status, 409);
  const k = await oficina(gh, { accion: "corregir_orden", id: c.data.orden.id, via: "mail", orden: { ...ORDEN, desc: "Cubrir el depósito y agregar sirena" } });
  assert.strictEqual(k.data.orden.version, 2);
  assert.strictEqual(k.data.mail_ok, true);
  assert.strictEqual(enviados[1].datos.email, "laura@example.com");
  assert.strictEqual((await cliente(gh, t)).status, 404);
  const t2 = tokenDe(k), h2 = (await cliente(gh, t2)).data.huella;
  assert.notStrictEqual(h2, huella);
  assert.strictEqual((await cliente(gh, t2, { ...FIRMA, huella: h2 })).status, 200);
  // Firmada: no se toca más.
  for (const a of ["corregir_orden", "anular_orden", "reenviar_orden"]) assert.strictEqual((await oficina(gh, { accion: a, id: c.data.orden.id, orden: ORDEN })).status, 409, a);
});

test("ordenes: vencida no se firma, al reenviarla se renueva; anulada no abre", async () => {
  const gh = ghFalso(), c = await crear(gh), t = tokenDe(c), huella = (await cliente(gh, t)).data.huella;
  const d = JSON.parse(gh.store["ordenes-firma.json"].t); d.ordenes[0].vence = O._prueba.sumarDias(O._prueba.hoyAR(), -1); gh.store["ordenes-firma.json"].t = JSON.stringify(d);
  assert.strictEqual((await cliente(gh, t)).data.estado, "vencida");
  assert.strictEqual((await cliente(gh, t, { ...FIRMA, huella })).status, 410);
  const r = await oficina(gh, { accion: "reenviar_orden", id: c.data.orden.id, via: "whatsapp" });
  assert.strictEqual(r.data.orden.estado, "pendiente");
  assert.strictEqual((await oficina(gh, { accion: "anular_orden", id: c.data.orden.id })).status, 200);
  assert.strictEqual((await cliente(gh, t)).status, 404);
});

test("ordenes: si el mail se cae, la firma vale igual y la oficina puede reenviar las copias", async () => {
  enviados = []; const gh = ghFalso(), c = await crear(gh), t = tokenDe(c), huella = (await cliente(gh, t)).data.huella;
  mailRoto = true; const errorOriginal = console.error; console.error = () => {};
  const r = await cliente(gh, t, { ...FIRMA, huella });
  mailRoto = false; console.error = errorOriginal;
  assert.strictEqual(r.status, 200); assert.strictEqual(r.data.copia_enviada, false);
  const k = await oficina(gh, { accion: "reenviar_copias_orden", id: c.data.orden.id });
  assert.ok(k.data.orden.copias.sat && k.data.orden.copias.cliente);
});

test("ordenes: un pedido repetido por mala señal no duplica la orden", async () => {
  const gh = ghFalso(), b = { accion: "crear_orden", via: "whatsapp", clave: "abcdef123456", orden: ORDEN };
  const r = [await oficina(gh, b), await oficina(gh, b)];
  assert.strictEqual(r[0].data.orden.id, r[1].data.orden.id);
});

test("ordenes: documento — montos, textos raros y PDF largo", async () => {
  assert.strictEqual(D.numero("1.450"), 1450); assert.strictEqual(D.numero("1.450,50"), 1450.5); assert.strictEqual(D.pesos(1234567), "$ 1.234.567");
  assert.match(D.falta(D.limpiar({ ...ORDEN, mail: "" }), "mail"), /mail/);
  assert.strictEqual(D.falta(D.limpiar({ ...ORDEN, mail: "" }), "whatsapp"), "");
  assert.ok(!D.html(D.secciones(D.limpiar({ ...ORDEN, desc: "<img src=x onerror=alert(1)>" }), "2026-12-19")).includes("<img"));
  const sin = JSON.stringify(D.secciones(D.limpiar({ ...ORDEN, anticipo: 0 }), "2026-12-19"));
  assert.ok(sin.includes("Sin anticipo") && !sin.includes("anticipo acreditado"));
  const gh = ghFalso(), c = await crear(gh, { desc: "🔔 " + "Trabajo larguísimo ".repeat(60) + "x".repeat(200), items: Array.from({ length: 100 }, (_, i) => ({ cant: 1, d: "Equipo " + i + " con descripción “larga” – detalle", u: "Lugar " + i })) });
  const t = tokenDe(c), h = (await cliente(gh, t)).data.huella;
  assert.strictEqual((await cliente(gh, t, { ...FIRMA, huella: h })).status, 200);
});

test("ordenes: precio global — el cliente ve un solo importe, sin el detalle", async () => {
  const gh = ghFalso(), c = await crear(gh, { solo_global: true, precio_global: "500.000", ajuste: -123 });
  assert.strictEqual(c.status, 200, JSON.stringify(c.data));
  const t = tokenDe(c), v = (await cliente(gh, t)).data, texto = JSON.stringify(v);
  const precio = v.secciones.find((s) => s.titulo === "Precio y pago").datos;
  assert.deepStrictEqual(precio.slice(0, 4), [["Precio global", "$ 500.000"], ["IVA", "Final, IVA incluido"], ["Anticipo 50%", "$ 250.000"], ["Saldo al finalizar", "$ 250.000"]]);
  assert.ok(!/310\.?000|140\.?000|Mano de obra|"Materiales"|redondeo/.test(texto), "no se filtra el detalle");
  assert.strictEqual((await cliente(gh, t, { ...FIRMA, huella: v.huella })).status, 200);
  const x = await crear(gh, { solo_global: true, precio_global: 500000, iva: "mas_mo" });
  assert.strictEqual(x.status, 400); assert.match(x.data.error, /IVA/);
  assert.strictEqual((await crear(gh, { solo_global: true, precio_global: "" })).status, 400);
});
test("ordenes: sin el tilde, el documento queda igual que antes (no cambia lo que ya se mandó)", () => {
  const s = D.secciones(D.limpiar(ORDEN), "2026-12-19").find((x) => x.titulo === "Precio y pago").datos;
  assert.deepStrictEqual(s, [["Materiales", "$ 310.000"], ["Mano de obra", "$ 140.000"], ["Total", "$ 450.000"], ["IVA", "Final, IVA incluido"], ["Anticipo 50%", "$ 225.000"], ["Saldo al finalizar", "$ 225.000"]]);
});
