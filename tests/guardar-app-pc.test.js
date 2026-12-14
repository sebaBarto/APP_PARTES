const test = require("node:test"); const assert = require("node:assert");
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const raiz = path.join(__dirname, "..");
test("Botón Guardar en la APP (celu y PC)", async () => {
  const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split("?")[0]); const f = path.join(raiz, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : "application/octet-stream" }); fs.createReadStream(f).pipe(res); });
  await new Promise((r) => server.listen(0, r));
  const base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const vp of [{ width: 390, height: 800 }, { width: 1366, height: 768 }]) {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: vp });
    const page = await ctx.newPage(); const err = [];
    page.on("pageerror", (e) => err.push(e.message));
    let estado = { pendiente: null, ultimo: null }, consultas = 0;
    await page.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.route("**/api/**", (route) => {
      const req = route.request(), u = req.url();
      if (u.includes("pc_pedido_estado")) { consultas++; if (estado.pendiente && consultas >= 3) estado = { pendiente: null, ultimo: { ...estado.pendiente, ok: true, mensaje: "Servicios actualizados en la APP (F7 10:15) y calendario guardado.", terminado: new Date().toISOString() } }; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(estado) }); }
      if (req.method() === "POST" && (req.postData() || "").includes("pc_pedido")) { estado = { pendiente: { id: "a1", accion: "guardar_app", por: "Sebastian Bartolozzi", creado: new Date().toISOString() }, ultimo: null }; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, nuevo: true, pedido: estado.pendiente }) }); }
      route.fulfill({ status: 200, contentType: "application/json", body: u.includes("tecnicos") ? "[]" : "{}" });
    });
    await page.goto(base + "/admin.html"); await page.waitForTimeout(600);
    assert.ok(!(await page.locator("#btnGuardarAppPc").isVisible()), "sin login no se ve");
    await page.evaluate(() => sessionStorage.setItem("admin_nombre", "Sebastian Bartolozzi")); await page.waitForTimeout(3200);
    await page.evaluate(() => { document.getElementById("mainCard")?.classList.remove("hidden"); document.querySelectorAll(".admin-header, header").forEach((h) => h.classList.remove("hidden")); });
    const b = page.locator("#btnGuardarAppPc");
    assert.ok(await b.isVisible(), "botón visible en " + vp.width);
    await b.click();
    await page.waitForTimeout(300);
    assert.match(await page.locator("#guardarAppEstado").innerText(), /no se pidió nunca/);
    await page.click("#guardarAppIr");
    await page.waitForTimeout(300);
    assert.match(await page.locator("#guardarAppEstado").innerText(), /Esperando que la PC/);
    await page.waitForTimeout(9000);
    assert.match(await page.locator("#guardarAppEstado").innerText(), /calendario guardado/);
    assert.deepStrictEqual(err, []);
    await ctx.close();
  }
  await browser.close(); server.close();
});
