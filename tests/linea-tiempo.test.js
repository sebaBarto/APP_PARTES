// Línea de tiempo del cliente: arma bien los eventos de cada fuente (lib/linea-tiempo.js).
const test = require("node:test");
const assert = require("node:assert");
const { armarEventos, fechaHoraLocal } = require("../lib/linea-tiempo.js");

const cliente = { numero_cliente: "00003029", nombre: "De Gasperi Paula", direccion: "Mitre 100" };
const fuentes = {
  partes: [
    { id: "a", numero_cliente: "3029", cliente: "De Gasperi Paula", fecha: "2026-09-11", hora_entrada: "14:30", tarea: "Se reubican tres PIR", tecnico: "Cristian", importe: 35000, costo_final: 0 },
    { id: "b", numero_cliente: "3029", cliente: "De Gasperi Paula", fecha: "2026-10-22", hora_entrada: "13:15", tarea: "Se coloca teclado.\nZ1 SIRENA\nZ2 PUERTA", materiales: "Bateria 12V 7A x1", tecnico: "Cristian", foto_ref: "https://x.vercel.app/api/foto?id=ff" },
    { id: "c", numero_cliente: "3029", cliente: "De Gasperi Paula", fecha: "2026-08-01", tarea: "Instalación completa", es_instalacion: 1, tecnico: "Juan" },
    // Homónimo con otro N° de cliente: no es de este cliente.
    { id: "d", numero_cliente: "9999", cliente: "De Gasperi Paula", fecha: "2026-10-01", tarea: "Otro" },
    // Sin N°: se empareja por nombre (sin tildes ni mayúsculas).
    { id: "e", numero_cliente: "", cliente: "de gásperi paula", fecha: "2026-07-01", tarea: "Revisión", observaciones: "hay que cambiar la batería" },
  ],
  encuestas: [{ id: 1, parte_id: "b", puntaje: 5, creado_en: "2026-10-23 01:15:36", tecnico: "Cristian" }, { id: 2, parte_id: "zz", puntaje: 1, cliente: "Otro" }],
  simsHistorial: [
    { id: 9, accion: "usar", cliente: "De Gasperi Paula", numero: "1170308174", empresa: "Movistar", fecha: "2026-11-05", hora: "16:11", tecnico: "Oficina" },
    { id: 10, accion: "transferir", cliente: "De Gasperi Paula", fecha: "2026-11-06" },
    // Con N° de cliente: vale el número aunque el nombre haya cambiado; con otro N°, no es de este cliente.
    { id: 11, accion: "retirar_de_registro", cliente_anterior: "De Gasperi Paula (ex Pellegrini)", numero_cliente: "3029", numero: "341", fecha: "2026-09-16" },
    { id: 12, accion: "usar", cliente: "De Gasperi Paula", numero_cliente: "777", numero: "342", fecha: "2026-09-17" },
  ],
  instalaciones: [{ id: 3, numero_cliente: "", cliente: "De Gasperi Paula", fecha: "2026-08-01", estado: "cerrada", cerrada_en: "2026-08-02 20:00:00", tecnico: "Juan" }],
  comodatos: [{ id: 4, comodatario: "DE GASPERI PAULA", creado_en: "2026-08-02 12:00:00", articulos: "Hub Ajax x1", pdf_ref: "https://x.vercel.app/api/foto?id=a2&tipo=pdf" }, { id: 5, comodatario: "Otra persona", direccion: "Calle 1" }],
  emergencias: [
    { id: 6, cliente: "De Gasperi Paula", tarea: "Suena la alarma", fecha_carga: "2026-11-10T14:13:14.464Z", cargado_por: "", revisado: 0 },
    { id: 7, cliente: "De Gasperi Paula (Cliente N° 3029 · Mi SAT)", tarea: "dup", fecha_carga: "2026-11-11T14:00:00Z" },
    { id: 8, cliente: "Alguien (Cliente N° 3029)", tarea: "por número", fecha_carga: "2026-11-12T14:00:00Z", cargado_por: "Marcos Pellegrini" },
  ],
  presupuestosExpress: [{ numero: "E-0009", fecha: "2026-11-15T01:24:27.769Z", numero_cliente: "3029", cliente: "De Gasperi Paula", titulo: "Ampliación", total: 352000, pdf_id: "90f8" }, { numero: "E-0010", numero_cliente: "1", cliente: "X" }],
  tareas: [
    { id: "t1", titulo: "Presupuestar cámaras", cliente: { numero: "3029", nombre: "De Gasperi Paula" }, tablero: "presupuesto", estado: "terminada", creada: Date.parse("2026-11-20T15:00:00Z"), presupuesto: { resultado: "aprobado", monto: 150000, por: "Marcos" } },
    { id: "t2", titulo: "Llamar", cliente: { numero: "3029", nombre: "De Gasperi Paula" }, tablero: "general", estado: "pendiente", creada: Date.parse("2026-11-21T15:00:00Z") },
    { id: "t3", titulo: "Sin cliente", creada: 1 },
  ],
  pedidosService: [{ id: "mps1", numero_cliente: "3029", tarea: "No anda el teclado", preferencia: "Por la mañana", creado_en: "2026-11-25T12:00:00Z", estado: "recibido" }],
  solicitudesMiSat: [{ id: "sol1", tipo: "palabra_clave", numero_cliente: "03029", creado_en: "2026-11-26T12:00:00Z", estado: "pendiente", datos: { palabra_abonado: "SECRETO" } }],
};

test("junta todas las fuentes del cliente y descarta lo ajeno", () => {
  const ev = armarEventos(cliente, fuentes);
  const ids = ev.map((e) => e.id);
  for (const id of ["parte:a", "parte:b", "parte:c", "parte:e", "enc:1", "sim:9", "sim:11", "inst:3", "com:4", "em:6", "em:8", "pre:E-0009", "tarea:t1", "tarea:t2", "mps:mps1", "msol:sol1"]) assert.ok(ids.includes(id), "falta " + id);
  for (const id of ["parte:d", "enc:2", "sim:10", "sim:12", "com:5", "em:7", "pre:E-0010", "tarea:t3"]) assert.ok(!ids.includes(id), "sobra " + id);
  // Orden: lo más nuevo primero.
  const fechas = ev.map((e) => e.fecha);
  assert.deepStrictEqual(fechas, [...fechas].sort().reverse());
});

test("tipos: batería por materiales, instalación, presupuesto de Tareas", () => {
  const ev = Object.fromEntries(armarEventos(cliente, fuentes).map((e) => [e.id, e]));
  assert.strictEqual(ev["parte:b"].tipo, "bateria");
  assert.strictEqual(ev["parte:a"].tipo, "servicio");
  assert.strictEqual(ev["parte:e"].tipo, "servicio", "«hay que cambiar la batería» no es un cambio hecho");
  assert.strictEqual(ev["parte:c"].tipo, "instalacion");
  assert.strictEqual(ev["tarea:t1"].tipo, "presupuesto");
  assert.strictEqual(ev["tarea:t1"].estado, "Aprobado");
  assert.strictEqual(ev["tarea:t2"].tipo, "tarea");
  assert.deepStrictEqual(ev["parte:b"].fotos, ["https://x.vercel.app/api/foto?id=ff"]);
  assert.match(ev["parte:b"].detalle.find((d) => d[0] === "Trabajo")[1], /Z1 SIRENA\nZ2 PUERTA/);
  assert.strictEqual(ev["pre:E-0009"].links[0].url, "/api/foto?id=90f8&tipo=pdf");
  assert.strictEqual(ev["enc:1"].fecha, "2026-10-22", "la hora UTC pasa a la fecha de Argentina");
  assert.strictEqual(ev["em:6"].titulo, "Pidió un service (formulario web)");
});

test("nunca expone los datos de un pedido de palabra clave", () => {
  const ev = armarEventos(cliente, fuentes).find((e) => e.id === "msol:sol1");
  assert.ok(!JSON.stringify(ev).includes("SECRETO"));
  assert.strictEqual(ev.titulo, "Cambio de palabra clave (Mi SAT)");
});

test("fechas de Argentina", () => {
  assert.deepStrictEqual(fechaHoraLocal("2026-09-17 02:25:36"), { fecha: "2026-09-16", hora: "23:25" });
  assert.deepStrictEqual(fechaHoraLocal("2026-09-17"), { fecha: "2026-09-17", hora: "" });
  assert.deepStrictEqual(fechaHoraLocal(""), { fecha: "", hora: "" });
});

// ---------- En la APP: la ficha del cliente dibuja la línea y abre el detalle ----------
test("APP: la ficha del cliente muestra la línea de tiempo, filtra y abre la ventanita", async () => {
  const http = require("http"), fs = require("fs"), path = require("path");
  const { chromium } = require("playwright");
  const raiz = path.join(__dirname, "..");
  const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
    const f = path.join(raiz, p);
    if (!f.startsWith(raiz) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 400, height: 860 } });
    const page = await ctx.newPage();
    const errores = [];
    page.on("pageerror", (e) => errores.push(e.message));
    let pedido = "";
    const eventos = armarEventos(cliente, fuentes);
    await page.route("**/api/**", (route) => {
      const u = route.request().url();
      const json = (o) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(o) });
      if (u.includes("tipo=linea_tiempo")) { pedido = u; return json({ eventos, incompletas: [] }); }
      if (u.includes("coleccion=clientes")) return json([{ nombre: "De Gasperi Paula", direccion: "Mitre 100", numero_cliente: "00003029", telefono: "341" }]);
      return json([]);
    });
    await page.goto(`http://localhost:${server.address().port}/`);
    await page.evaluate(() => localStorage.setItem("ajustes_app", JSON.stringify({ estiloInicio: "nuevo", avisoFelicitacion: false })));
    await page.reload();
    await page.waitForTimeout(300);
    await page.evaluate(() => { tecnicoLogueado = "Juan Pérez"; showScreen("home"); });
    await page.evaluate(() => abrirFichaCliente({ nombre: "De Gasperi Paula", direccion: "Mitre 100", numero_cliente: "00003029", telefono: "341" }));
    await page.waitForSelector("#fichaLineaTiempo .lt-ev");
    assert.match(pedido, /numero_cliente=00003029/);
    assert.match(pedido, /cliente=De(\+|%20)Gasperi/);
    // Muestra de a 15; el resto con «Ver más».
    assert.strictEqual(eventos.length, 16);
    assert.strictEqual(await page.locator("#fichaLineaTiempo .lt-ev").count(), 15);
    await page.click("#fichaLineaTiempo .lt-mas");
    assert.strictEqual(await page.locator("#fichaLineaTiempo .lt-ev").count(), 16);
    assert.match(await page.locator("#fichaLineaTiempo .lt-filtros").textContent(), /Todo\s*16[\s\S]*Servicios\s*2[\s\S]*Baterías\s*1/);
    await page.locator("#fichaLineaBloque").scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    if (process.env.CAPTURAS) await page.screenshot({ path: path.join(process.env.CAPTURAS, "linea.png") });
    // Filtro
    await page.click('.lt-chip[data-f="bateria"]');
    assert.strictEqual(await page.locator("#fichaLineaTiempo .lt-ev").count(), 1);
    // Ventanita
    await page.click("#fichaLineaTiempo .lt-ev");
    await page.waitForSelector(".lt-modal");
    const det = await page.locator(".lt-ventana").textContent();
    assert.match(det, /Cambio de batería[\s\S]*22 oct 2026[\s\S]*Técnico\s*Cristian[\s\S]*Trabajo[\s\S]*Z1 SIRENA[\s\S]*Bateria 12V/);
    assert.strictEqual(await page.locator(".lt-fotos img").count(), 1);
    await page.waitForTimeout(400);
    if (process.env.CAPTURAS) await page.screenshot({ path: path.join(process.env.CAPTURAS, "detalle.png") });
    await page.keyboard.press("Escape");
    assert.strictEqual(await page.locator(".lt-modal").count(), 0);
    // Volver a Todo
    await page.click('.lt-chip[data-f=""]');
    assert.strictEqual(await page.locator("#fichaLineaTiempo .lt-ev").count(), 15);
    assert.deepStrictEqual(errores, []);
    await ctx.close();
  } finally { await browser.close(); server.close(); }
});
