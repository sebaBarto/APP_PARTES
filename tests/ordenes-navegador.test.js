// Órdenes a firmar de punta a punta, en el navegador y con las funciones reales del servidor.
// GitHub y los mails se simulan: no sale nada afuera. Datos inventados.
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
Object.assign(process.env, { SESION_SECRET: "secreto-de-prueba", SERVICIOS_API_TOKEN: "token-de-prueba", GITHUB_DATA_TOKEN: "x", GITHUB_DATA_REPO: "x/y", SMTP_HOST: "x", SMTP_USER: "servicio@ejemplo.com", SMTP_PASS: "x", RESEND_API_KEY: "x" });
const raiz = path.join(__dirname, "..");
const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const mails = [], repo = {}, errores = [];
let n = 0, server, base, browser;

// Mails: SMTP (adentro de SAT) y Resend (afuera).
const nm = require.resolve("nodemailer", { paths: [raiz] });
require.cache[nm] = { id: nm, loaded: true, exports: { createTransport: () => ({ sendMail: async (m) => { mails.push({ por: "smtp", ...m }); } }) } };
const fetchReal = global.fetch;
global.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.startsWith("https://api.resend.com")) { mails.push({ por: "resend", ...JSON.parse(o.body) }); return new Response("{}", { status: 200 }); }
  if (!u.startsWith("https://api.github.com/repos/x/y/contents/")) return fetchReal(u, o);
  const r = u.split("/contents/")[1], a = repo[r];
  if (o.method === "PUT") {
    const b = JSON.parse(o.body);
    if ((a && a.sha !== b.sha) || (!a && b.sha)) return new Response("{}", { status: 409 });
    repo[r] = { c: b.content, sha: "s" + ++n }; return new Response("{}", { status: 200 });
  }
  if (!a) return new Response("{}", { status: 404 });
  if (/raw/.test(o.headers.Accept)) return new Response(Buffer.from(a.c, "base64"), { status: 200 });
  return new Response(JSON.stringify({ content: a.c, encoding: "base64", sha: a.sha }), { status: 200 });
};

test.before(async () => {
  const datos = require("../api/datos.js");
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/api/")) {
      let t = ""; for await (const c of req) t += c;
      req.query = Object.fromEntries(u.searchParams); try { req.body = t ? JSON.parse(t) : undefined; } catch (e) { req.body = t; }
      res.status = (c) => { res.statusCode = c; return res; };
      res.json = (d) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)); return res; };
      res.send = (d) => { res.end(d); return res; };
      if (u.searchParams.get("coleccion") === "clientes") return res.json([{ nombre: "Panadería Ejemplo", numero_cliente: "60", direccion: "Calle Ejemplo 1250", localidad: "Rosario", telefono: "155550142" }]);
      if (u.searchParams.get("coleccion") === "presupuestos_express" || ["ordenes"].includes(u.searchParams.get("coleccion")) || u.searchParams.get("publico")) return datos(req, res);
      return res.json([]);
    }
    const f = path.join(raiz, u.pathname === "/" ? "index.html" : u.pathname === "/firmar" ? "firmar-orden.html" : u.pathname);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  base = "http://localhost:" + server.address().port;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => { await browser?.close(); server?.close(); global.fetch = fetchReal; });

const foto = (p, nombre, todo) => (process.env.FOTOS ? p.screenshot({ path: path.join(process.env.FOTOS, nombre + ".png"), fullPage: !!todo }) : null);
async function pagina(ancho, opciones = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: ancho, height: 800 }, acceptDownloads: true, ...opciones });
  const p = await ctx.newPage(); p.on("pageerror", (e) => errores.push(e.message));
  return p;
}
const pase = () => require("../lib/sesion").crearSesion({ nombre: "Seba", rol: "admin" });
const sinDesborde = async (p, donde) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "se desborda: " + donde);
async function firmar(p) {
  await p.locator("#lienzo").scrollIntoViewIfNeeded();
  const r = await p.locator("#lienzo").boundingBox();
  await p.mouse.move(r.x + 40, r.y + 90); await p.mouse.down();
  for (let i = 1; i < 16; i++) await p.mouse.move(r.x + 40 + i * 14, r.y + (i % 2 ? 50 : 120));
  await p.mouse.up();
}

test("ordenes: de la APP al cliente y a los mails", async () => {
  const app = await pagina(390);
  await app.goto(base + "/");
  await app.evaluate((t) => { SERVICIOS_API_TOKEN = t; tecnicoLogueado = ""; actualizarAccesoSeccionesPanel(); showScreen("home"); }, pase());
  assert.ok(await app.isVisible("#tileOrdenesBtn"));
  await app.locator("#tileOrdenesBtn").scrollIntoViewIfNeeded(); await foto(app, "1-tile");
  await app.click("#tileOrdenesBtn"); await app.click('[data-a="nueva"]');
  await app.waitForTimeout(400);
  await app.fill("#ordCliente", "panaderia"); await app.click("[data-cliente]");
  assert.strictEqual(await app.inputValue("#ord_direccion"), "Calle Ejemplo 1250, Rosario");
  await app.click('[data-a="previa"]'); assert.match(await app.textContent("#ordErr"), /quién firma/);
  await app.fill("#ord_firmante", "Laura Méndez"); await app.fill("#ord_desc", "Cubrir el depósito"); await app.fill('[data-k="d"]', "Detector infrarrojo"); await app.fill('[data-k="u"]', "Depósito");
  await app.fill("#ord_materiales", "310.000"); await app.fill("#ord_mano_obra", "140.000");
  assert.match(await app.textContent("#ordTotal"), /\$ 450\.000/);
  await sinDesborde(app, "formulario"); await foto(app, "2-form");
  await app.click('[data-a="previa"]'); await foto(app, "3-previa"); await app.click('[data-enviar="whatsapp"]');
  const wa = decodeURIComponent(await app.getAttribute('a[href*="whatsapp"]', "href"));
  assert.match(wa, /phone=5493415550142&text=Hola Laura[\s\S]*firmar\?t=/);
  await foto(app, "4-detalle"); await sinDesborde(app, "detalle");
  const t = /firmar\?t=([\w-]{32})/.exec(wa)[1];

  const cel = await pagina(360);
  await cel.goto(base + "/firmar?t=" + t); await cel.waitForSelector("#doc h1");
  await sinDesborde(cel, "cliente"); await foto(cel, "5-cliente", true);
  await cel.click("#btnFirmar"); assert.match(await cel.textContent("#err"), /casilla/);
  await cel.check("#acepta"); await cel.fill("#nombre", "Laura Méndez"); await cel.fill("#dni", "12.345.678"); await cel.fill("#mail", "laura@example.com");
  await cel.click("#btnFirmar"); assert.match(await cel.textContent("#err"), /firma/);
  await firmar(cel); await foto(cel, "6-firma");
  await cel.click("#btnFirmar"); await cel.waitForSelector(".cartel.ok"); await foto(cel, "7-firmada");
  const [d] = await Promise.all([cel.waitForEvent("download"), cel.click("#cartelBot a")]);
  assert.strictEqual(d.suggestedFilename(), "Orden OT-0001 firmada.pdf");
  if (process.env.FOTOS) await d.saveAs(path.join(process.env.FOTOS, "orden.pdf"));

  const aSat = mails.find((m) => m.por === "smtp"), alCliente = mails.find((m) => m.por === "resend");
  assert.strictEqual(aSat.to, "administracion@sat365.com.ar"); assert.strictEqual(aSat.attachments[0].contentType, "application/pdf");
  assert.deepStrictEqual(alCliente.to, ["laura@example.com"]); assert.strictEqual(alCliente.attachments[0].filename, "Orden OT-0001 firmada.pdf");
  if (process.env.FOTOS) { fs.writeFileSync(path.join(process.env.FOTOS, "mail-sat.html"), aSat.html); fs.writeFileSync(path.join(process.env.FOTOS, "mail-cliente.html"), alCliente.html); }
  assert.deepStrictEqual(errores, []);
});

test("ordenes: en el panel queda la copia firmada, y se puede mandar por mail y corregir", async () => {
  const p = await pagina(1280);
  await p.goto(base + "/admin.html");
  await p.evaluate((t) => { SERVICIOS_API_TOKEN = t; entrarAlPanel(); }, pase());
  await p.click("#tabOrdenesBtn"); await p.waitForSelector("#panelOrdenes .o-fila"); await foto(p, "8-admin");
  await p.click("#panelOrdenes .o-fila");
  const [d] = await Promise.all([p.waitForEvent("download"), p.click('[data-a="pdf"]')]);
  assert.strictEqual(d.suggestedFilename(), "Orden OT-0001 firmada.pdf"); await foto(p, "9-admin-detalle");
  await p.click('[data-a="adicional"]');
  assert.strictEqual(await p.inputValue("#ord_firmante"), "Laura Méndez");
  await p.fill("#ord_desc", "Sumar una sirena"); await p.fill('[data-k="d"]', "Sirena"); await p.fill("#ord_materiales", "50000"); await p.fill("#ord_mail", "laura@example.com");
  await p.click('[data-a="previa"]'); assert.match(await p.textContent(".o-hoja"), /Adicional de obra de la orden OT-0001/);
  const antes = mails.length;
  await p.click('[data-enviar="mail"]'); await p.waitForSelector('a[href*="whatsapp"]');
  assert.match(mails[antes].html, /Ver y firmar la orden/);
  if (process.env.FOTOS) fs.writeFileSync(path.join(process.env.FOTOS, "mail-enviar.html"), mails[antes].html);
  const t = /firmar\?t=([\w-]{32})/.exec(await p.textContent(".o-link"))[1];
  const cel = await pagina(390); await cel.goto(base + "/firmar?t=" + t); await cel.click("#btnCambio"); await cel.fill("#texto", "Que sea exterior"); await cel.click("#btnMandar");
  await cel.waitForFunction(() => /pedido de cambio/.test(document.getElementById("cartelTit").textContent));
  await p.click('[data-a="lista"]'); await p.waitForSelector(".o-est.cambio"); await p.click(".o-fila:has(.cambio)"); await p.click('[data-a="corregir"]');
  assert.match(await p.textContent(".o-aviso"), /exterior/);
  const viejo = await pagina(390);
  await p.click('[data-a="previa"]'); await p.click('[data-enviar="whatsapp"]'); await p.waitForSelector('a[href*="whatsapp"]');
  await viejo.goto(base + "/firmar?t=" + t); await viejo.waitForSelector(".cartel.mal"); assert.match(await viejo.textContent("#cartelTxt"), /reemplazado/);
  assert.deepStrictEqual(errores, []);
});

test("ordenes: tilde de precio global en el formulario", async () => {
  const app = await pagina(390);
  await app.goto(base + "/");
  await app.evaluate((t) => { SERVICIOS_API_TOKEN = t; tecnicoLogueado = ""; abrirOrdenes({ nombre: "Panadería Ejemplo", firmante: "Laura Méndez", direccion: "Calle 1", desc: "Trabajo", items: [{ cant: 1, d: "Sirena", u: "" }], materiales: 310000, mano_obra: 140000, iva: "mas_mo" }); }, pase());
  await app.click("#ord_solo_global");
  assert.strictEqual(await app.inputValue("#ord_precio_global"), "450000");
  assert.strictEqual(await app.locator("#ord_materiales, #ord_mano_obra").count(), 0);
  await app.click('[data-a="previa"]'); assert.match(await app.textContent("#ordErr"), /IVA/);
  await app.selectOption("#ord_iva", "final"); await app.fill("#ord_precio_global", "440.000");
  await app.locator("#ord_solo_global").scrollIntoViewIfNeeded(); await foto(app, "11-global-form");
  await app.click('[data-a="previa"]');
  const t = await app.textContent(".o-hoja"); assert.match(t, /Precio global\$ 440\.000/); assert.ok(!/Materiales|Mano de obra/.test(t));
  await app.locator(".o-hoja h3", { hasText: "Precio" }).scrollIntoViewIfNeeded(); await foto(app, "12-global-doc");
  // Destildar devuelve el detalle como estaba
  await app.click('[data-a="form"]'); await app.click("#ord_solo_global");
  assert.deepStrictEqual([await app.inputValue("#ord_materiales"), await app.inputValue("#ord_mano_obra")], ["310000", "140000"]); assert.match(await app.textContent("#ordTotal"), /450\.000/);
  assert.deepStrictEqual(errores, []);
});

test("ordenes: desde Presupuesto express llega todo cargado", async () => {
  const app = await pagina(390);
  await app.goto(base + "/");
  await app.evaluate((t) => { SERVICIOS_API_TOKEN = t; tecnicoLogueado = ""; actualizarAccesoSeccionesPanel(); navigator.canShare = () => false; }, pase());
  await app.evaluate(() => document.getElementById("tilePresupuestoBtn").click()); await app.waitForTimeout(400);
  await app.fill("#peClienteBuscar", "panaderia"); await app.click(".pe-res");
  await app.click("#peManualAbrirBtn"); await app.fill("#peManualDesc", "Sirena exterior"); await app.fill("#peManualCant", "2"); await app.fill("#peManualPrecio", "60.000"); await app.click("#peManualAgregarBtn");
  await app.fill("#peManoObra", "80.000"); await app.click('[data-tipo="ampliacion"]'); await app.check("#peManoObraIva");
  await app.click("#peGenerarBtn"); await app.waitForSelector("#peFirmarBtn"); await foto(app, "10-presupuesto");
  assert.ok(await app.isVisible("[data-firmar]"), "también desde «Mis últimos presupuestos»");
  await app.click("#peFirmarBtn");
  assert.deepStrictEqual(await app.evaluate(() => ["nombre", "materiales", "mano_obra", "iva", "tipo"].map((k) => document.getElementById("ord_" + k).value)), ["Panadería Ejemplo", "120000", "80000", "mas_mo", "Ampliación"]);
  assert.strictEqual(await app.inputValue('[data-k="cant"]'), "2"); assert.match(await app.textContent("#ordTotal"), /200\.000/);
  assert.match(await app.textContent("#ordenesRaizApp"), /presupuesto E-0001/);
  assert.deepStrictEqual(errores, []);
});
