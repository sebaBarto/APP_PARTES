// Portal del cliente (mi-sat.html): lo que ve cada uno según tenga o no monitoreo, y que los formularios no se pisen.
const test = require("node:test"), assert = require("node:assert"), http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const raiz = path.join(__dirname, "..");
const { nombreVisible } = require("../lib/mi-sat")._prueba;
const base = { numero_cliente: "7117", nombre_completo: "Pérez Juan", direccion: "San Martín 1 · Rosario", celular: "3415551234", comunicadores: [], services: [], productos: [], facturas: [], en_curso: [], solicitudes: [], ficha: null, cuenta: null, servicios_deuda: null, mantenimiento: null };
let srv, url, br, monitoreo = true; const pedidos = [];
test.before(async () => {
  srv = http.createServer((q, s) => {
    const p = q.url.split("?")[0];
    if (p.startsWith("/api/")) { let b = ""; q.on("data", (c) => (b += c)).on("end", () => { const a = JSON.parse(b || "{}"); pedidos.push(a.accion); s.setHeader("Content-Type", "application/json"); s.end(JSON.stringify(a.accion === "login" ? { pase: "x" } : a.accion === "datos" ? { ...base, monitoreo, abonado: monitoreo ? "12" : "" } : { ok: true, pedido: { tipo: "pedido", id: "1", tarea: a.tarea, estado: "recibido", creado_en: "2026-12-01T10:00:00Z" } })); }); return; }
    const f = path.join(raiz, p); if (!fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
    s.setHeader("Content-Type", { ".html": "text/html", ".png": "image/png" }[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(s);
  });
  await new Promise((r) => srv.listen(0, r)); url = `http://localhost:${srv.address().port}/mi-sat.html`;
  br = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => { await br?.close(); srv?.close(); });
async function entrar() {
  const p = await (await br.newContext({ viewport: { width: 390, height: 844 } })).newPage(); p.errores = []; p.on("pageerror", (e) => p.errores.push(e.message));
  await p.goto(url); await p.fill("#lNum", "7117"); await p.fill("#lClave", "x"); await p.click("#lBtn"); await p.waitForSelector("#pPanel:not(.cargando) #lSistema .fila"); return p;
}
test("sin monitoreo no aparecen el cartel ni los avisos a la central", async () => {
  monitoreo = false; let p = await entrar();
  for (const s of ["#pMonit", ".nav [data-monit]", "#pAtajos [data-monit]"]) assert.strictEqual(await p.isVisible(s), false, s);
  monitoreo = true; p = await entrar();
  for (const s of ["#pMonit", ".nav [data-monit]", "#pAtajos [data-monit]"]) assert.strictEqual(await p.isVisible(s), true, s);
});
test("pedir un service funciona después de pasar por Avisos, y Atrás vuelve a la sección anterior", async () => {
  monitoreo = true; const p = await entrar();
  await p.click('#pAtajos [data-ir-av="llamadas"]'); assert.ok(await p.isVisible("#fLlamadas"));
  await p.goBack(); assert.ok(await p.isVisible("#vInicio"));
  await p.click(".cab-acc [data-pedir]"); await p.fill("#psTarea", "La alarma suena sola");
  pedidos.length = 0; await p.click("#fPedir button[type=submit]"); await p.waitForSelector("#fPedir .ok-box");
  assert.deepStrictEqual(pedidos, ["pedir_service"]); assert.deepStrictEqual(p.errores, []);
});
test("desde Tu cuenta se pide la baja con los datos cargados y sin datos en la dirección", async () => {
  const p = await entrar(); await p.evaluate(() => { document.querySelectorAll(".vista").forEach((v) => v.classList.toggle("on", v.id === "vCuenta")); });
  if (process.env.FOTOS) await p.waitForTimeout(900), await p.screenshot({ path: path.join(process.env.FOTOS, "8-misat.png"), fullPage: true });
  await p.click("#bBaja"); await p.waitForURL("**/baja.html");
  assert.deepStrictEqual([await p.inputValue("#nombre"), await p.inputValue("#domicilio_0"), await p.inputValue("#cliente_0"), await p.inputValue("#telefono")], ["Pérez Juan", "San Martín 1, Rosario", "7117", "3415551234"]);
  assert.strictEqual(await p.evaluate(() => sessionStorage.getItem("sat-baja")), null);
});
test("el nombre se muestra sin las aclaraciones internas", () => {
  assert.strictEqual(nombreVisible("Acuña Graciela (Seivane)"), "Acuña Graciela"); assert.strictEqual(nombreVisible("ABI -  Hiskin Sergio"), "ABI - Hiskin Sergio"); assert.strictEqual(nombreVisible("(x)"), "(x)");
});

test("la marca de la alarma sale de los partes si la ficha no la tiene", () => {
  const { sistemaDesdePartes: s, limpiarFicha } = require("../lib/mi-sat")._prueba;
  const c = { numero_cliente: "9001", nombre: "Cliente Prueba" }, otro = { numero_cliente: "5", nombre: "Cliente Prueba" };
  const parte = (marca, x = {}) => ({ numero_cliente: "09001", cliente: c.nombre, fecha: "2026-12-30", observaciones: `Equipo del cliente: sistema ${marca}.`, ...x });
  assert.strictEqual(s({ bateria: "2026-03" }, c, [c], [parte("Paradox")], {}), "paradox");
  assert.strictEqual(s(null, c, [c], [parte("Caddx")], {}), "caddx");
  assert.strictEqual(s(null, c, [c], [parte("X-28")], {}), "x28");
  assert.strictEqual(s(null, c, [c], [parte("Otro")], {}), "otra");
  assert.strictEqual(s({ alarma: true, alarma_marca: "dsc" }, c, [c], [parte("Paradox")], {}), "", "lo que cargó la oficina manda");
  assert.strictEqual(s({ alarma: false, camaras: true }, c, [c], [parte("Hikvision")], {}), "", "solo cámaras");
  assert.strictEqual(s(null, c, [c], [parte("Hikvision")], { "n:9001": { sistema: "Paradox", sistema_fecha: "2026-12-30" } }), "paradox", "corregido por la oficina");
  assert.strictEqual(s(null, c, [c], [{ numero_cliente: "9001", fecha: "2026-12-30", tarea: "Revisar Paradox" }], {}), "", "una mención suelta no alcanza");
  assert.strictEqual(s(null, c, [c], [parte("Paradox", { numero_cliente: "" })], {}), "paradox", "parte sin número, nombre único");
  assert.strictEqual(s(null, c, [c, otro], [parte("Paradox", { numero_cliente: "" })], {}), "", "homónimos");
  assert.strictEqual(s(null, c, [c], [parte("Paradox", { numero_cliente: "5" })], {}), "", "parte de otro cliente");
  assert.strictEqual(limpiarFicha({ alarma_marca: "caddx" }).alarma_marca, "caddx");
});
