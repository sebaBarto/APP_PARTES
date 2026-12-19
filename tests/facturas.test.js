const test = require("node:test");
const assert = require("node:assert");
const F = require("../lib/facturas");
const { agregarAlCliente, mapaDeMails, clientePorMails, pareceFactura, normalizar } = F._prueba;

// Repo de datos y R2 en memoria
function falsos() {
  const archivos = {}, r2 = {};
  let v = 0;
  const gh = {
    async leer(ruta, def) { return archivos[ruta] ? { data: JSON.parse(archivos[ruta].t), sha: archivos[ruta].sha } : { data: def, sha: undefined }; },
    async escribir(ruta, data, sha) { if (archivos[ruta] && archivos[ruta].sha !== sha) return { ok: false, status: 409 }; archivos[ruta] = { t: JSON.stringify(data), sha: "s" + ++v }; return { ok: true }; },
  };
  const store = { async guardar(id, b) { r2[id] = b; }, async leer(id) { return r2[id]; }, async borrar(id) { delete r2[id]; } };
  return { gh, store, r2, db: async () => normalizar((await gh.leer(F.RUTA, {})).data) };
}
const pdf = (n) => Buffer.from(`%PDF-1.4\n% factura ${n}\n` + "x".repeat(200));

test("Facturas: cada cliente guarda solo las últimas 3 (la más nueva pisa a la más vieja) y borra el PDF viejo del R2", async () => {
  const { gh, store, r2, db } = falsos();
  for (const [i, f] of ["2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"].entries()) await F.guardarFactura({ gh, store, pdf: pdf(i), archivo: `0003-0000${i}.pdf`, fecha: f, origen: "mail", destino: { numero: "001234" } });
  const d = await db();
  assert.deepStrictEqual(d.clientes["1234"].map((x) => x.fecha), ["2026-12-05", "2026-11-05", "2026-10-05"]);
  assert.strictEqual(Object.keys(r2).length, 3, "la de septiembre se borró del R2");
  // El mismo PDF dos veces no se duplica
  const r = await F.guardarFactura({ gh, store, pdf: pdf(3), archivo: "otra.pdf", fecha: "2026-12-05", destino: { numero: "1234" } });
  assert.ok(r.repetida);
  // Una factura vieja cargada tarde no desplaza a las nuevas
  await F.guardarFactura({ gh, store, pdf: pdf(9), archivo: "vieja.pdf", fecha: "2026-01-05", destino: { numero: "1234" } });
  assert.deepStrictEqual((await db()).clientes["1234"].map((x) => x.fecha), ["2026-12-05", "2026-11-05", "2026-10-05"]);
  assert.strictEqual(Object.keys(r2).length, 3);
  // Lo que no es PDF se rechaza
  await assert.rejects(F.guardarFactura({ gh, store, pdf: Buffer.from("hola"), destino: { numero: "1" } }), /PDF/);
});

test("Facturas: el cliente sale del mail del destinatario (aprendido o de los partes); si hay dudas, «sin asignar»", () => {
  const mapa = mapaDeMails({ mails: { "juan@x.com": "77" } }, [
    { numero_cliente: "0012", cliente_email: "Ana@Mail.com" },
    { numero_cliente: "13", cliente_email: "consorcio@adm.com" }, { numero_cliente: "14", cliente_email: "consorcio@adm.com" },
    { numero_cliente: "50", cliente_email: "juan@x.com" },
  ]);
  assert.strictEqual(clientePorMails(mapa, ["ana@mail.com"]).numero, "12");
  assert.strictEqual(clientePorMails(mapa, ["juan@x.com"]).numero, "77", "lo que asignó la oficina manda");
  const dos = clientePorMails(mapa, ["consorcio@adm.com"]);
  assert.strictEqual(dos.numero, ""); assert.deepStrictEqual(dos.posibles.sort(), ["13", "14"]);
  assert.strictEqual(clientePorMails(mapa, ["nadie@x.com"]).numero, "");
});

test("Facturas: solo se toman los PDF que son facturas", () => {
  assert.ok(pareceFactura("Factura Diciembre", "doc.pdf"));
  assert.ok(pareceFactura("", "0003-00012345.pdf"));
  assert.ok(pareceFactura("Envío de comprobante", "x.pdf"));
  assert.ok(!pareceFactura("Presupuesto cámaras", "0003-00012345.pdf"));
  assert.ok(!pareceFactura("Orden de trabajo", "orden.pdf"));
  assert.ok(!pareceFactura("Hola", "manual-paradox.pdf"));
});

test("Facturas: la revisión de enviados reparte, deja sin asignar y al asignar recuerda el mail", async () => {
  const { gh, store, db } = falsos();
  const leer = async () => ({ estado: { validez: "1", uid: 40 }, faltan: 0, mails: [
    { uid: 10, fecha: "2026-12-10", para: ["ana@mail.com"], asunto: "Factura", pdfs: [{ archivo: "0003-00000010.pdf", pdf: pdf("a") }] },
    { uid: 11, fecha: "2026-12-10", para: ["nuevo@mail.com"], asunto: "Factura SAT", pdfs: [{ archivo: "f.pdf", pdf: pdf("b") }] },
    { uid: 12, fecha: "2026-12-11", para: ["ana@mail.com"], asunto: "Presupuesto", pdfs: [{ archivo: "p.pdf", pdf: pdf("c") }] },
  ] });
  const r = await F.revisarEnviados({ gh, store, leer, leerPartes: async () => [{ numero_cliente: "12", cliente_email: "ana@mail.com" }] });
  assert.deepStrictEqual([r.asignadas, r.sin_asignar, r.otros_pdf], [1, 1, 1]);
  let d = await db();
  assert.strictEqual(d.clientes["12"].length, 1);
  assert.deepStrictEqual(d.imap, { validez: "1", uid: 40 });
  // La oficina la asigna al cliente 99: el mail queda aprendido
  const id = d.sin_asignar[0].id;
  const res = { s: 0, j: null, status(x) { this.s = x; return this; }, json(x) { this.j = x; return this; }, setHeader() {} };
  await F.manejarAdmin({ method: "POST", query: {} }, res, { rol: "admin", nombre: "Brenda" }, gh, { accion: "asignar", id, numero_cliente: "99" }, { store });
  assert.strictEqual(res.s, 200);
  d = await db();
  assert.strictEqual(d.sin_asignar.length, 0);
  assert.strictEqual(d.clientes["99"].length, 1);
  assert.strictEqual(d.mails["nuevo@mail.com"], "99");
  // El cliente ve solo las suyas y baja el PDF; las de otro, no
  const suyas = await F.facturasDelCliente(gh, "0099");
  assert.strictEqual(suyas.length, 1);
  assert.ok((await F.pdfDelCliente(gh, "99", suyas[0].id, store)).base64);
  assert.strictEqual(await F.pdfDelCliente(gh, "12", suyas[0].id, store), null);
  // Un técnico no puede usar el panel de facturas
  await F.manejarAdmin({ method: "GET", query: {} }, res, { rol: "tecnico" }, gh, {}, { store });
  assert.strictEqual(res.s, 403);
});
