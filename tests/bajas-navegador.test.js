// Baja del servicio en el navegador: el cliente la pide y la oficina la ve en el panel (datos inventados).
const test = require("node:test");
const assert = require("node:assert");
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
Object.assign(process.env, { SESION_SECRET: "prueba", SERVICIOS_API_TOKEN: "prueba", GITHUB_DATA_TOKEN: "x", GITHUB_DATA_REPO: "x/y" });
for (const k of ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "BACKEND_NUEVO_URL"]) delete process.env[k];
const raiz = path.join(__dirname, "..");
const mails = [];
require.cache[path.join(raiz, "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { mails.push(req.body); res.status(200).json({ ok: true }); } };
const B = require("../lib/bajas");
B._padron.leer = async () => [{ numero_cliente: "60", nombre: "Ejemplo Panaderia/Gomez Laura", direccion: "Calle Ejemplo 1250 - PB", localidad: "Rosario" }, { numero_cliente: "8185", nombre: "Ruiz Pedro", direccion: "Mitre 200", localidad: "Rosario" }];
let hora = "2026-12-31T15:58:00-03:00"; B._reloj.ahora = () => new Date(hora);
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const repo = {}; let n = 0, server, base, browser; const errores = [], fetchReal = global.fetch;
global.fetch = async (u, o = {}) => {
  if (!String(u).startsWith("https://api.github.com/")) return new Response("{}", { status: 404 });
  const r = String(u).split("/contents/")[1], a = repo[r];
  if (o.method === "PUT") { const b = JSON.parse(o.body); if ((a && a.sha !== b.sha) || (!a && b.sha)) return new Response("{}", { status: 409 }); repo[r] = { c: b.content, sha: "s" + ++n }; return new Response("{}", { status: 200 }); }
  return a ? new Response(JSON.stringify({ content: a.c, encoding: "base64", sha: a.sha }), { status: 200 }) : new Response("{}", { status: 404 });
};
test.before(async () => {
  const datos = require("../api/datos.js");
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname.startsWith("/api/")) {
      let t = ""; for await (const c of req) t += c;
      req.query = Object.fromEntries(u.searchParams); try { req.body = t ? JSON.parse(t) : undefined; } catch (e) { req.body = t; }
      res.status = (c) => { res.statusCode = c; return res; }; res.json = (d) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(d)); return res; };
      return u.searchParams.get("publico") === "baja" || u.searchParams.get("coleccion") === "bajas" ? datos(req, res) : res.json([]);
    }
    const f = path.join(raiz, u.pathname);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r)); base = "http://localhost:" + server.address().port;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => { await browser?.close(); server?.close(); global.fetch = fetchReal; });
const foto = (p, x) => (process.env.FOTOS ? p.screenshot({ path: path.join(process.env.FOTOS, x + ".png"), fullPage: true }) : null);
async function pagina(ancho) { const c = await browser.newContext({ serviceWorkers: "block", viewport: { width: ancho, height: 844 } }); const p = await c.newPage(); p.on("pageerror", (e) => errores.push(e.message)); return p; }

test("bajas: del formulario al panel, con el corte de las 16 en el medio", async () => {
  const p = await pagina(390);
  await p.goto(base + "/baja.html"); await p.waitForSelector("#plazo:not([hidden])"); await p.evaluate(() => document.fonts.ready);
  assert.strictEqual(await p.textContent("#ultima"), "diciembre de 2026");
  assert.match(await p.textContent("#plazoTxt"), /enero de 2027 no se emite.*jueves 31 de diciembre a las 16 hs/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await foto(p, "1-cel");
  await p.click("#enviar"); await p.waitForFunction(() => document.getElementById("err").textContent);
  assert.strictEqual(await p.evaluate(() => document.activeElement.id), "nombre");
  for (const [k, v] of Object.entries({ nombre: "Panadería Ejemplo", doc: "30-11122233-4", domicilio_0: "Calle Ejemplo 1250, Rosario", telefono: "341 555 0142", email: "laura@mail.com" })) await p.fill("#" + k, v);
  await p.check('[name=varias][value="si"]'); assert.strictEqual(await p.inputValue("#domicilio_0"), "Calle Ejemplo 1250, Rosario");
  await p.click("#agregar"); await p.fill("#domicilio_1", "Mitre 200, Rosario"); await p.fill("#cliente_1", "8185");
  await p.click("#agregar"); await p.click('[data-quitar="2"]'); assert.strictEqual(await p.locator(".cuenta").count(), 2); await p.check('[name=monitoreo][value="otra"]'); await p.fill("#monitoreo_hasta", "2026-12-31"); await p.selectOption("#motivo", "El precio"); await p.check("#acepta");
  hora = "2026-12-31T16:01:00-03:00"; // pasó el corte con la página abierta
  await p.click("#enviar"); await p.waitForFunction(() => /Cambió el plazo/.test(document.getElementById("err").textContent));
  assert.strictEqual(await p.textContent("#ultima"), "enero de 2027"); assert.strictEqual(await p.isChecked("#acepta"), false); await foto(p, "2-corte");
  await p.check("#acepta"); const leido = await p.locator("#declara li").allTextContents(); assert.strictEqual(leido.length, 6);
  await p.click("#enviar"); await p.waitForSelector("#listo:not([hidden])");
  // Lo guardado y la constancia tienen el mismo texto que leyó.
  assert.deepStrictEqual(await p.locator("#acepto li").allTextContents(), leido); assert.deepStrictEqual(mails[0].datos.aceptado, leido);
  assert.deepStrictEqual(JSON.parse(Buffer.from(repo["bajas.json"].c, "base64")).bajas[0].aceptado, leido);
  assert.strictEqual(await p.textContent("#num"), "BAJA-0001"); await foto(p, "3-listo"); assert.match(await p.textContent("#datos"), /Monitoreo hasta31 de diciembre de 2026/); assert.match(await p.textContent("#cierre"), /no figuran en este pedido siguen con servicio/);
  assert.strictEqual(mails.length, 2);

  repo["mi-sat/estado-cuenta.json"] = { c: Buffer.from(JSON.stringify({ actualizado_en: "2026-12-20T10:00:00Z", clientes: { 60: { estado: "pendiente", saldo: 45000 } } })).toString("base64"), sha: "e" };
  const a = await pagina(1200);
  await a.goto(base + "/admin.html");
  await a.evaluate((t) => { SERVICIOS_API_TOKEN = t; entrarAlPanel(); }, require("../lib/sesion").crearSesion({ nombre: "Seba", rol: "admin" }));
  await a.waitForFunction(() => document.getElementById("bajasTabBadge").textContent === "1");
  await a.evaluate(() => document.getElementById("tabBajasBtn").click());
  await a.click("#panelBajas summary"); assert.match(await a.locator(".b-cuenta").nth(0).textContent(), /no puso su N°.*Propuesto.*N° 60/s); assert.match(await a.locator(".b-cuenta").nth(1).textContent(), /No es seguro.*8185/s); await foto(a, "4a-panel");
  await a.fill("#panelBajas [name=nota]", "sin guardar"); await a.click('.b-cuenta [data-num="60"]'); await a.waitForSelector(".b-ok"); assert.strictEqual(await a.inputValue("#panelBajas [name=nota]"), "sin guardar");
  await a.click('[data-paso="sistema"][data-i="0"]'); await a.waitForSelector('.b-pasos .hecho'); assert.strictEqual(await a.inputValue("#panelBajas [name=nota]"), "sin guardar");
  await a.click('[data-nocorr="nube"][data-i="0"]'); await a.waitForSelector('.b-pasos li.no'); await a.waitForSelector("#panelBajas .b-est.en_gestion");
  assert.match(await a.textContent("#panelBajas"), /2 de 10 pasos[\s\S]*Conviene llamar[\s\S]*debe \$ 45\.000/); await foto(a, "4-panel");
  // Cortar S24 antes del fin del monitoreo pide confirmación.
  await a.evaluate(() => { window.preguntas = []; window.confirmarAdmin = async (t) => { window.preguntas.push(t); return true; }; });
  for (const i of [0, 1]) for (const k of ["sistema", "s24", "chip", "nube", "retiro"]) { const c = a.locator(`[data-paso="${k}"][data-i="${i}"]`); if (await c.isEnabled() && !(await c.isChecked())) { await c.click(); await a.waitForSelector(`.b-pasos .hecho [data-paso="${k}"][data-i="${i}"]`); } }
  await a.selectOption("#panelBajas [name=estado]", "finalizada"); await a.click("#panelBajas .b-form button[type=submit]"); await a.waitForFunction(() => /No hay pedidos con ese filtro/.test(document.getElementById("bajasFilas").textContent));
  const preguntas = await a.evaluate(() => window.preguntas); assert.match(preguntas.at(-1), /mail a laura@mail.com/); assert.strictEqual(mails.at(-1).tipo, "baja_final");
  await a.click('[data-f="finalizada"]'); await a.waitForSelector("#panelBajas .b-est.finalizada"); assert.match(await a.textContent("#panelBajas"), /Mail final enviado/); await foto(a, "6-final");
  await a.click('[data-f="resumen"]'); await foto(a, "7-resumen");
  assert.strictEqual(await a.textContent("#bajasTabBadge"), "0");
  const w = await pagina(1200); await w.goto(base + "/baja.html"); await w.waitForSelector("#plazo:not([hidden])"); await foto(w, "5-pc");
  assert.deepStrictEqual(errores, []);
});
