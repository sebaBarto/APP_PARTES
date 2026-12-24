const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const U = require("../mapa-clientes-utils.js");

const raiz = path.join(__dirname, "..");
const dir = (d, l = "Rosario") => { const x = U.separarDireccion(d, l); return x && `${x.calle}|${x.altura}${x.bis ? " bis" : ""}`; };
const g = (nombre, lat) => ({ calle: { nombre }, nomenclatura: nombre + " 1, Rosario", ubicacion: { lat: lat == null ? null : lat, lon: lat == null ? null : -60.6 } });

test("Direcciones como las escribe la oficina", () => {
  assert.strictEqual(dir("Av.25 de Mayo 384"), "Av. 25 de Mayo|384");
  assert.strictEqual(dir("Ov. Lagos 2174"), "Ovidio Lagos|2174");
  assert.strictEqual(dir("Pte. Peron 5444 (ex Godoy)"), "Presidente Peron|5444");
  assert.strictEqual(dir("Irazusta (1420) nº 1812"), "Irazusta|1812");
  assert.strictEqual(dir("Gonzalez del Solar 141bis"), "Gonzalez del Solar|141 bis");
  assert.strictEqual(dir("San Martin 525/27 - piso 8  B"), "San Martin|525");
  assert.strictEqual(dir("C.520 6999"), "Calle 520|6999");
  assert.strictEqual(dir("Parque Industrial AVANT - A012 Km 5"), null);
  assert.strictEqual(dir("Cordoba y Circunvalacion"), null);
  assert.strictEqual(U.separarDireccion("Cassaux 286", "Fisherton").localidad, "Rosario");
  assert.strictEqual(U.separarDireccion("España 373", "San Nicolas").provincia, "Buenos Aires");
});

test("Georef: elige la calle que tiene esa altura, sin confundir homónimas ni «bis»", () => {
  const lista = [g("MARIANO MORENO C"), g("FERNANDEZ MORENO", 1), g("MORENO BIS", 2), g("MORENO", 3)];
  assert.strictEqual(U.elegirGeoref(lista, U.separarDireccion("Moreno 2475", "Rosario")).lat, 3);
  assert.strictEqual(U.elegirGeoref(lista, U.separarDireccion("Moreno 100 bis", "Rosario")).lat, 2);
  assert.strictEqual(U.elegirGeoref([g("27 DE FEBRERO", 5)], U.separarDireccion("3 de Febrero 1200", "Rosario")), null);
  assert.strictEqual(U.elegirGeoref([g("SARMIENTO", 5)], U.separarDireccion("Mitre 800", "Rosario")), null);
});

test("Ir a una dirección: calle y altura, esquina, localidad", async () => {
  const l = (t, def) => { const r = U.leerDireccion(t, def, ["Funes", "Villa Gobernador Galvez", "Rosario"]); return r.direccion + "|" + r.localidad; };
  assert.deepStrictEqual([l("Mitre 800"), l("Mitre 800", "Funes"), l("Mitre 800, funes"), l("Mitre 800 Funes"), l("Mitre 800, piso 2"), l("Mitre 800, Rosario, Santa Fe"), l("funes"), l("Córdoba y Oroño"), l("25 de Mayo 384, Roldán")],
    ["Mitre 800|Rosario", "Mitre 800|Funes", "Mitre 800|Funes", "Mitre 800|Funes", "Mitre 800, piso 2|Rosario", "Mitre 800|Rosario", "|Funes", "Córdoba y Oroño|Rosario", "25 de Mayo 384|Roldán"]);
  const M = require("../lib/mapa-clientes.js"), pedidos = [], original = global.fetch;
  const buscar = async (direccion, rol = "admin") => { const r = { code: 200, setHeader() {}, status(c) { r.code = c; return r; }, json(d) { r.data = d; } }; await M.manejar({ method: "POST" }, r, { rol }, { accion: "mapa_direccion", direccion, localidad: "Rosario" }, { escribir: () => assert.fail("no guarda nada") }); return r; };
  let geo = [], osm = [], cae = false;
  global.fetch = async (u) => { pedidos.push(String(u)); if (/georef/.test(u)) { if (cae) throw new Error("caído"); return { ok: true, json: async () => ({ direcciones: geo }) }; } return { ok: true, json: async () => osm }; };
  try {
    geo = [{ nomenclatura: "BV NICASIO OROÑO (ESQUINA CORDOBA), Rosario", ubicacion: { lat: -32.94, lon: -60.65 } }];
    assert.strictEqual((await buscar("Cordoba y Oroño")).data.lugar.lat, -32.94);
    assert.strictEqual(pedidos.length, 1);
    geo = [g("MORENO", -32.9)]; assert.strictEqual((await buscar("Moreno 2475")).data.lugar.lat, -32.9);
    geo = []; assert.strictEqual((await buscar("Moreno 2475")).data.lugar, null);
    osm = [{ lat: "-32.95", lon: "-60.63", display_name: "Monumento, Rosario", address: {} }];
    assert.deepStrictEqual((await buscar("Monumento a la Bandera")).data.lugar, { lat: -32.95, lon: -60.63, nombre: "Monumento, Rosario", aprox: false });
    cae = true; assert.strictEqual((await buscar("Moreno 2475")).data.lugar.aprox, true);
    osm = []; assert.strictEqual((await buscar("Moreno 2475")).code, 502);
    assert.strictEqual((await buscar("Moreno 2475", "tecnico")).code, 403);
  } finally { global.fetch = original; }
});

test("Agenda: une cada tarea con su cliente sin adivinar, numera por técnico y busca lo cercano", () => {
  const c = (num, nombre, direccion, lat, lon, services = [], localidad = "Rosario") => ({ num, nombre, direccion, localidad, lat, lon, services });
  const lista = [c("1", "PLAY ON 5 (Esteban Aguirre)", "San Martín 835", -32.95, -60.64), c("2", "PLAY ON 1 - Esteban Aguirre", "Mitre 10", -32.96, -60.64), c("3", "Landucci Francisco", "Salta 1", -32.94, -60.65), c("4", "Landucci Leonardo", "Salta 2", -32.94, -60.65),
    c("5", "Centro Hogar Español", "España 1", -32.945, -60.65), c("6", "Libreria Lader 09", "Mitre 900", -32.95, -60.63), c("7", "Libreria Lader 12", "Funes 1", -32.92, -60.8), c("8", "Perez Ana", "Salta 100", null, null), c("9", "Perez Ana", "Salta 200", -32.9, -60.6)];
  const de = (tarea) => (U.clienteDeTarea(U.separarTarea(tarea), lista) || {}).num || "";
  assert.deepStrictEqual(["Servicio: PLAY ON 5 (Esteban Aguirre)\nSan Martín 835 - Rosario", "Landucci con Cristian", "HOGAR ESPAÑOL", "Libreria Lader 12\nFunes 1 - Rosario", "Perez Ana", "Perez Ana\nSalta 200 - Rosario", "Otro Nombre\nMitre 900 - Rosario", "INSTALACION ARROYO", "Ana Perez\nSalta 100 - Rosario"].map(de), ["1", "", "5", "7", "", "9", "", "", "8"]);
  assert.deepStrictEqual(U.separarTarea("Servicio: X\nOroño 813 - piso 1 C - Rosario\nNo anda"), { cliente: "X", direccion: "Oroño 813 - piso 1 C", localidad: "Rosario", detalle: "No anda" });
  const t = (hora_inicio, tecnico, tarea, fecha = "2026-12-24") => ({ fecha, hora_inicio, tecnico, tarea });
  const ps = U.armarParadas([t("10:30", "Ana", "HOGAR ESPAÑOL"), t("9:00", "Ana", "Algo\nMitre 5 - Funes"), t("09:30", "Beto", "Nada"), { fecha: "", tarea: "x" }], lista);
  assert.deepStrictEqual(ps.map((x) => [x.tecnico, x.n, x.cliente]), [["Ana", 1, "Algo"], ["Beto", 1, "Nada"], ["Ana", 2, "HOGAR ESPAÑOL"]]);
  assert.deepStrictEqual(ps.map((x) => U.lugarDeParada(x, {})), [{ buscar: "mitre 5|funes" }, null, { lat: -32.945, lon: -60.65 }]);
  assert.strictEqual(U.lugarDeParada(ps[0], { "mitre 5|funes": null }), null);
  const pend = [c("a", "Lejos", "", -32.9, -60.7, [{}]), c("b", "Cerca", "", -32.951, -60.64, [{}]), c("d", "Sin service", "", -32.95, -60.64), c("e", "Sin ubicar", "", null, null, [{}]), c("f", "Excluido", "", -32.95, -60.64, [{}])];
  const r = U.pendientesCerca([{ lat: -32.95, lon: -60.64 }, { lat: 0, lon: 0 }], pend, ["f"]);
  assert.deepStrictEqual(r.map((x) => x.c.num), ["b", "a"]); assert.ok(Math.abs(r[0].m - 111) < 2);
  assert.deepStrictEqual([U.diasEspera("20/12/2026", "2026-12-24"), U.diasEspera("2026-12-24", "2026-12-24"), U.diasEspera("", "2026-12-24"), U.diasEspera("30/12/2026", "2026-12-24")], [4, 0, null, null]);
});

test("Recorrido por calle: valida, no repite pedidos y avisa si el servicio falla", async () => {
  const M = require("../lib/mapa-clientes.js"), original = global.fetch, pedidos = [];
  const pedir = async (puntos, rol = "admin") => { const r = { code: 200, setHeader() {}, status(c) { r.code = c; return r; }, json(d) { r.data = d; } }; await M.manejar({ method: "POST" }, r, { rol }, { accion: "mapa_ruta", puntos }, {}); return r; };
  let resp = { ok: true, status: 200, json: async () => ({ code: "Ok", routes: [{ distance: 4012.7, duration: 446.8, geometry: { coordinates: [[-60.63, -32.94], [-60.64, -32.94], [-60.64, -32.95]] } }] }) };
  global.fetch = async (u, o) => { pedidos.push([String(u), o.headers["User-Agent"]]); return resp; };
  try {
    const p = [[-32.94, -60.63], [-32.95, -60.64]], a = await pedir(p);
    assert.deepStrictEqual([a.data.camino.metros, a.data.camino.segundos, a.data.camino.linea.length], [4013, 447, 3]);
    assert.match(pedidos[0][0], /driving\/-60\.63000,-32\.94000;-60\.64000,-32\.95000\?overview=full/); assert.match(pedidos[0][1], /SAT/);
    await pedir(p); assert.strictEqual(pedidos.length, 1);
    for (const malo of [[], [p[0]], [p[0], [10, 10]], [p[0], ["x", 1]], "x", Array(26).fill(p[0])]) assert.strictEqual((await pedir(malo)).code, 400);
    assert.strictEqual((await pedir(p, "tecnico")).code, 403); assert.strictEqual(pedidos.length, 1);
    resp = { ok: false, status: 429, json: async () => ({}) }; assert.strictEqual((await pedir([p[1], p[0]])).code, 502);
    resp = { ok: false, status: 400, json: async () => ({ code: "NoRoute" }) }; assert.strictEqual((await pedir([p[1], p[0]])).data.camino, null);
  } finally { global.fetch = original; }
});

test("Presupuestos: en curso, cerrados, última revisión y express viejos", () => {
  const ahora = Date.parse("2026-12-24T12:00:00Z"), hace = (d) => ahora - d * 864e5;
  const r = U.resumirPresupuestos({ ahora, tareas: [
    { tablero: "presupuesto", cliente: { numero: "1" }, titulo: "A", creada: hace(3), checklist: [{ t: "Enviárselo al cliente", ok: true }] },
    { tablero: "presupuesto", cliente: { numero: "2" }, titulo: "B", creada: hace(9), presupuesto: { resultado: "rechazado", ts: hace(1) } },
    { tablero: "otro", cliente: { numero: "3" }, titulo: "No es presupuesto" },
  ], express: [
    { numero: "E-0001", numero_cliente: "5", fecha: new Date(hace(10)).toISOString(), total: 1 }, { numero: "E-0001-R1", numero_cliente: "5", fecha: new Date(hace(8)).toISOString(), total: 2 },
    { numero: "E-0002", numero_cliente: "6", fecha: new Date(hace(90)).toISOString() }, { numero: "E-0003", numero_cliente: "0002", fecha: new Date(hace(5)).toISOString() },
  ] });
  assert.deepStrictEqual(r.map((p) => [p.numero_cliente, p.estado, p.cerrado]), [["1", "Enviado, sin respuesta", false], ["2", "No aprobado", true], ["5", "Enviado", false]]);
  assert.strictEqual(r[2].monto, 2);
});

test("Une cada service con su cliente sin confundir homónimos", () => {
  const filas = [["1", "Juan Perez", "Mitre 1"], ["2", "Juan Perez", "Mitre 2"], ["3", "Bar Sol", "Mitre 3"], ["4", "Kiosco", "Mitre 4"]].map(([numero, nombre, direccion]) => ({ numero, nombre, direccion, localidad: "Rosario" }));
  const { lista, sinCliente } = U.armarClientes({ filas, clientes: filas.map((f) => ({ numero_cliente: f.numero, numero_abonado: "9" + f.numero })),
    servicios: [{ numero_servicio: "10", cliente: "JUAN PEREZ", direccion: "Mitre 2" }, { numero_servicio: "11", cliente: "Juan Perez", direccion: "Otra 5" }, { numero_servicio: "12", numero_cliente: "0003", cliente: "x" },
      { numero_servicio: "13", numero_cliente: "3" }, { numero_servicio: "14", numero_cliente: "4", tipo: "Servicio técnico de oficina", tarea: "Cotizar" }],
    partes: [{ numero_servicio: "13", fecha: "2026-12-20" }], presupuestos: [],
    ubicaciones: { 1: { d: "mitre 1|rosario", lat: 1, lon: 2, f: "georef" }, 2: { d: "mitre 999|rosario", lat: 1, lon: 2, f: "mano" } } });
  assert.deepStrictEqual(lista.map((c) => c.services.map((s) => s.numero_servicio).join()), ["", "10", "12", ""]);
  assert.deepStrictEqual(sinCliente.map((s) => s.numero_servicio), ["11"]);
  assert.strictEqual(lista[2].hechos.length, 1);
  assert.strictEqual(lista[3].presupuestos[0].estado, "Para hacer");
  assert.strictEqual(lista[0].lat, 1);
  assert.strictEqual(lista[1].lat, null, "si cambió la dirección, la ubicación vieja no vale");
});

test("Sistema de alarma: ficha, partes y Mi SAT, sin mezclar homónimos", () => {
  const comunica = {}, r = U.sistemasDeClientes({ hoy: "2026-12-24", comunica, sims: [{ numero_cliente: "1", empresa: "Claro", estado_linea: "Activo" }, { numero_cliente: "4", empresa: "Personal", estado_linea: "Inactivo" }, { cliente: "Juan", empresa: "Movistar" }],
    clientes: [{ numero_cliente: "1", nombre: "A" }, { numero_cliente: "2", nombre: "Juan" }, { numero_cliente: "3", nombre: "Juan" }, { numero_cliente: "4", nombre: "D" }, { numero_cliente: "5", nombre: "E" }],
    partes: [{ numero_cliente: "0001", fecha: "2026-10-01", materiales: "Hub 2 Ajax, GPRS CityMesh x1" }, { cliente: "Juan", fecha: "2026-10-01", materiales: "Central Paradox SP5500" }],
    equipos: { "n:4": { sistema: "DSC" } }, fichas: { 4: { alarma_marca: "ajax" }, 5: { alarma_marca: "paradox" } } }, require("../equipo-utils.js"));
  assert.deepStrictEqual(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.marca])), { 1: "Ajax", 4: "DSC", 5: "Paradox" });
  assert.deepStrictEqual(comunica, { 1: { equipo: "CityMesh", fuente: "según los partes", chips: ["Claro"] } });
});

test("Servidor: solo el panel, reintenta si otro guardó, no pisa lo marcado a mano", async () => {
  const M = require("../lib/mapa-clientes.js");
  const res = () => { const r = { code: 200, setHeader() {}, status(c) { r.code = c; return r; }, json(d) { r.data = d; return r; } }; return r; };
  let archivo = { 1: { d: "moreno 2475|rosario", lat: 9, lon: 9, f: "mano" } }, choques = 1;
  const gh = { leer: async (ruta, def) => ({ data: ruta === M.RUTA ? JSON.parse(JSON.stringify(archivo)) : def, sha: "x" }), escribir: async (ruta, d) => (choques-- > 0 ? { ok: false, status: 409 } : ((archivo = d), { ok: true })) };
  const admin = { tipo: "servicio", rol: "admin" };
  let r = res(); await M.manejar({ method: "GET" }, r, { rol: "tecnico" }, {}, gh); assert.strictEqual(r.code, 403);
  const original = global.fetch; let pedido;
  global.fetch = async (u, o) => { pedido = JSON.parse(o.body); return { ok: true, json: async () => ({ resultados: pedido.direcciones.map(() => ({ direcciones: [g("MORENO", -32.9)] })) }) }; };
  try {
    r = res();
    await M.manejar({ method: "POST" }, r, admin, { accion: "mapa_buscar", paso: "georef", items: [{ numero_cliente: "1", direccion: "Moreno 2475", localidad: "Rosario" }, { numero_cliente: "2", direccion: "Moreno 100", localidad: "Rosario", nombre: "NO SALE" }, { numero_cliente: "3", direccion: "Lote 53", localidad: "Funes" }] }, gh);
  } finally { global.fetch = original; }
  assert.strictEqual(r.code, 200);
  assert.doesNotMatch(JSON.stringify(pedido), /NO SALE/, "al buscador va solo la dirección");
  assert.strictEqual(pedido.direcciones.length, 2);
  assert.strictEqual(archivo[1].lat, 9); assert.strictEqual(r.data.ubicaciones[1].f, "mano");
  assert.strictEqual(archivo[2].lat, -32.9);
  assert.deepStrictEqual(archivo[3], { d: "lote 53|funes", f: "georef" });
  r = res(); await M.manejar({ method: "POST" }, r, admin, { accion: "mapa_mano", numero_cliente: "3", direccion: "Lote 53", localidad: "Funes", lat: 0, lon: 0 }, gh); assert.strictEqual(r.code, 400);
  r = res(); await M.manejar({ method: "POST" }, r, admin, { accion: "mapa_mano", numero_cliente: "3", direccion: "Lote 53", localidad: "Funes", lat: -32.9, lon: -60.8 }, gh); assert.strictEqual(archivo[3].f, "mano");
});

test("Panel: puntos por estado, globo con la info, filtros y marcar a mano", async () => {
  const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
  const server = http.createServer((q, s) => { const f = path.join(raiz, decodeURIComponent(q.url.split("?")[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { "Content-Type": TIPOS[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(s); });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"], ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1360, height: 900 } }), page = await ctx.newPage(), errores = [], posts = [];
    page.on("pageerror", (e) => errores.push(e.message));
    await page.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    await page.route(/openfreemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"tilejson":"3.0.0","tiles":[],"vector_layers":[]}' }));
    const cli = (n, nombre, direccion, localidad = "Rosario") => ({ numero_cliente: n, nombre, direccion, localidad, telefono: "341 555-0000", numero_abonado: "7" + n });
    const clientes = [cli("1", "Panadería <b>Sur</b>", "Moreno 2475"), cli("2", "Farmacia Centro", "Cordoba 1101"), cli("3", "Estudio Lagos", "Ov. Lagos 2174"), cli("4", "Kiosco Laprida", "Laprida 3858"), cli("5", "Casa Lote", "Lote 53", "Funes"), cli("6", "Consultorio 2A", "Cordoba 1101 2A"), cli("7", "Bar Cerrado", "Mitre 1")];
    for (let i = 10; i < 70; i++) clientes.push(cli(String(i), "Cliente " + i, "Calle " + i));
    const h = new Date(), HOY = `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}`;
    let claveFrente = "", rutaCae = true; const rutas = [];
    const ubicaciones = {}, poner = (n, lat, lon) => { const c = clientes.find((x) => x.numero_cliente === n); ubicaciones[n] = { d: U.claveDir(c.direccion, c.localidad), lat, lon, f: "georef" }; };
    poner("1", -32.96395, -60.65555); poner("2", -32.94643, -60.63823); poner("3", -32.95857, -60.6655); poner("6", -32.94643, -60.63823); poner("7", -32.95, -60.65);
    for (let i = 10; i < 70; i++) poner(String(i), -32.93 - ((i * 37) % 60) / 1000, -60.63 - ((i * 53) % 70) / 1000);
    await page.route("**/api/**", (route) => {
      const q = route.request(), u = q.url(), json = (o) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(o) }), body = q.postData() || "";
      if (body.includes("verificar_admin")) return json({ ok: true, sesion: "s1.A.F", nombre: "Juan" });
      if (u.includes("/api/geocode") && q.method() === "GET") return json({ ubicaciones, clave_frente: claveFrente, presupuestos: [{ numero_cliente: "2", titulo: "Cámaras", estado: "Enviado, sin respuesta", fecha: Date.now(), monto: 450000 }, { numero_cliente: "1", titulo: "Comunicador", estado: "Para hacer" }], incompletas: [] });
      if (u.includes("/api/geocode")) {
        const b = JSON.parse(body);
        if (b.accion === "mapa_direccion") return json({ ok: true, lugar: /nada/i.test(b.direccion) ? null : { lat: -32.9437, lon: -60.6533, nombre: b.direccion + ", " + b.localidad, aprox: false } });
        if (b.accion === "mapa_ruta") { rutas.push(b.puntos); return rutaCae ? route.fulfill({ status: 502, contentType: "application/json", body: '{"error":"x"}' }) : json({ ok: true, camino: { metros: 6200, segundos: 900, linea: [[-60.63823, -32.94643], [-60.6385, -32.9448], [-60.6455, -32.9456], [-60.6458, -32.9435], [-60.6533, -32.9437]] } }); }
        posts.push(b);
        if (b.accion === "mapa_mano") return json({ ok: true, ubicaciones: { [b.numero_cliente]: { d: U.claveDir(b.direccion, b.localidad), lat: b.lat, lon: b.lon, f: "mano" } } });
        return json({ ok: true, ubicaciones: Object.fromEntries(b.items.map((x) => [x.numero_cliente, { d: U.claveDir(x.direccion, x.localidad), f: b.paso, ...(x.numero_cliente === "4" ? { lat: -32.98274, lon: -60.64321 } : {}) }])) });
      }
      if (u.includes("/api/cronograma")) return json({ fuente: "drive", tecnicos: ["Cristian Alberto Rossetti", "Marcos David Torres"], tareas: [
        { fecha: HOY, hora_inicio: "09:00", hora_fin: "10:00", tecnico: "Cristian Alberto Rossetti", tarea: "Servicio: Farmacia Centro\nCordoba 1101 - Rosario\nRevisar <i>teclado</i>" },
        { fecha: HOY, hora_inicio: "09:00", hora_fin: "10:00", tecnico: "Marcos David Torres", tarea: "Farmacia Centro\nCordoba 1101 - Rosario" },
        { fecha: HOY, hora_inicio: "11:00", hora_fin: "12:00", tecnico: "Cristian Alberto Rossetti", tarea: "Shopping Paso\nShopping Paso - Rosario" },
        { fecha: HOY, hora_inicio: "13:00", hora_fin: "14:00", tecnico: "Cristian Alberto Rossetti", tarea: "INSTALACION ARROYO" },
        { fecha: "2099-01-05", hora_inicio: "09:30", tecnico: "Marcos David Torres", tarea: "Estudio Lagos\nOv. Lagos 2174 - Rosario" }] });
      if (u.includes("/api/servicios")) return json([{ numero_servicio: "900", numero_cliente: "1", cliente: "Panadería", tarea: "No anda la sirena", fecha_ingreso: "20/12/2026" }, { numero_servicio: "901", numero_cliente: "3", tarea: "Cambio de batería" }, { numero_servicio: "902", cliente: "Nadie", direccion: "X 1" }]);
      if (u.includes("coleccion=equipos_clientes")) return json({ "n:1": { sistema: "Ajax" }, "n:12": { sistema: "Ajax" }, "n:13": { sistema: "Paradox" }, "n:14": { sistema: "DSC" }, "n:15": { sistema: "Caddx" }, "n:16": { sistema: "Otro" } });
      if (u.includes("coleccion=sims_instaladas")) return json([{ numero: "1", numero_cliente: "1", empresa: "Claro", estado_linea: "Activo" }, { numero: "2", numero_cliente: "12", empresa: "Movistar", estado_linea: "Activo" }]);
      if (u.includes("/api/historial") && !u.includes("tipo=")) return json([{ numero_cliente: "1", fecha: "2026-08-01", tarea: "Se instala City mesh" }]);
      if (u.includes("fichas=1")) return json({ 3: { alarma: true, alarma_marca: "paradox" } });
      if (u.includes("coleccion=clientes")) return json(clientes);
      if (u.includes("coleccion=tecnicos")) return json([{ nombre: "Juan" }]);
      if (u.includes("coleccion=visitas_historicas")) return json(clientes.map((c) => ({ numero_cliente: c.numero_cliente, ultima_visita: "2026-09-01", estado: c.numero_cliente === "7" ? "Baja" : "Activo" })));
      json([]);
    });
    await page.goto(`http://localhost:${server.address().port}/admin.html`);
    await page.waitForFunction(() => document.querySelectorAll("#loginUsuario option").length > 1);
    await page.selectOption("#loginUsuario", "Juan"); await page.fill("#pw", "x"); await page.click("#pwBtn");
    await page.waitForSelector("#mainCard:not(.hidden)");
    await page.click("#tabMapaClientesBtn");
    await page.waitForFunction(() => /Sin ubicar\s*1/.test((document.querySelector(".mcl-chips") || {}).textContent) && !document.querySelector(".mcl-progreso"));
    assert.match(await page.textContent(".mcl-chips"), /Todos 66\s*Service pendiente 2\s*\$Presupuesto en curso 2\s*\$Los dos 1\s*Sin ubicar 1/);
    assert.deepStrictEqual(posts.map((p) => [p.paso, p.items.length]), [["georef", 2], ["osm", 1]]);
    assert.match(await page.textContent(".mcl-estado"), /1 service pendiente no coincide/);
    assert.strictEqual(await page.locator(".mcl-marca.s").count(), 2);
    if (process.env.CAPTURA) { await page.waitForTimeout(500); await page.screenshot({ path: process.env.CAPTURA + "-1.png" }); }
    assert.strictEqual(await page.locator(".mcl-aviso").isVisible(), false);
    await page.click('.mcl-item[data-n="1"]');
    assert.match(await page.textContent(".mcl-pop"), /Panadería <b>Sur<\/b>[\s\S]*N° 1 · Abonado 71[\s\S]*Moreno 2475[\s\S]*Última visita: 01\/09\/2026[\s\S]*No anda la sirena[\s\S]*N° 900[\s\S]*Para hacer/);
    if (process.env.CAPTURA) { await page.waitForTimeout(500); await page.screenshot({ path: process.env.CAPTURA + "-2.png" }); }
    // Frente: sin clave es un enlace a Street View; con clave se ve adentro del mapa
    assert.strictEqual(await page.getAttribute('.mcl-pop [data-a="frente"]', "href"), "https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=-32.96395,-60.65555");
    claveFrente = "CLAVE&x"; await page.click(".mcl-barra .mcl-actualizar"); await page.waitForTimeout(900);
    await page.click('.mcl-item[data-n="1"]'); await page.waitForTimeout(2000); await page.click('.mcl-pop [data-a="frente"]');
    assert.match(await page.getAttribute(".mcl-frente iframe", "src"), /embed\/v1\/streetview\?key=CLAVE%26x&location=-32\.96395,-60\.65555/);
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-4.png" });
    await page.click(".mcl-frente button"); assert.strictEqual(await page.locator(".mcl-frente iframe").count(), 0);
    // Sistema de alarma: en la info, en la lista y como filtro
    assert.match(await page.textContent('.mcl-item[data-n="1"]'), /Ajax/);
    await page.selectOption(".mcl-alarma", "Paradox"); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.locator(".mcl-item b").allTextContents(), ["Estudio Lagos", "Cliente 13"]);
    await page.selectOption(".mcl-alarma", ""); await page.waitForTimeout(300);
    await page.click('.mcl-item[data-n="1"]'); await page.waitForTimeout(1900);
    assert.match(await page.textContent(".mcl-pop"), /Alarma: Ajax cargado por la oficina/);
    assert.match(await page.textContent(".mcl-pop"), /Comunica: CityMesh · chip Claro según los partes/);
    await page.selectOption(".mcl-comunica", "c:Movistar"); await page.waitForTimeout(400);
    assert.deepStrictEqual(await page.locator(".mcl-item b").allTextContents(), ["Cliente 12"]);
    await page.selectOption(".mcl-comunica", ""); await page.waitForTimeout(300);
    await page.click('.mcl-item[data-n="1"]'); await page.waitForTimeout(1900);
    // Girar: 45° por toque y vuelta completa que se frena al tocar el mapa
    const rumbo = () => page.evaluate(() => -Number(document.querySelector(".maplibregl-ctrl-compass .maplibregl-ctrl-icon").style.transform.match(/rotateZ\((-?[\d.e-]+)deg\);?$/)[1]));
    const r0 = await rumbo(); await page.click('.mcl-giro [data-g="45"]'); await page.waitForTimeout(900);
    const giro = Math.abs((((await rumbo()) - r0) % 360 + 540) % 360 - 180); assert.ok(Math.abs(giro - 45) < 1, `giró ${giro}`);
    await page.click(".mcl-vuelta"); await page.waitForTimeout(1500);
    const r1 = await rumbo(); await page.waitForTimeout(700); assert.notStrictEqual(await rumbo(), r1, "da vueltas");
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-5.png" });
    await page.mouse.click(420, 760); await page.waitForTimeout(200);
    assert.strictEqual(await page.getAttribute(".mcl-vuelta", "aria-pressed"), "false");
    const r2 = await rumbo(); await page.waitForTimeout(400); assert.strictEqual(await rumbo(), r2, "se frenó");
    // Mismo edificio: un punto con los dos
    await page.fill(".mcl-buscar", "cordoba 1101"); await page.waitForTimeout(400);
    await page.locator(".mcl-marca").click();
    assert.match(await page.textContent(".mcl-pop"), /2 clientes acá/);
    await page.locator(".mcl-pop .mcl-item", { hasText: "Farmacia" }).click();
    assert.match(await page.textContent(".mcl-pop"), /Farmacia Centro[\s\S]*450\.000/);
    // Sin ubicar -> marcar a mano
    await page.fill(".mcl-buscar", ""); await page.waitForTimeout(400);
    await page.click('.mcl-chip[data-f="sin"]'); await page.click('.mcl-item[data-n="5"]');
    assert.match(await page.textContent(".mcl-aviso"), /dónde queda Casa Lote/);
    await page.click(".mcl-mapa", { position: { x: 300, y: 400 } });
    await page.waitForFunction(() => /Sin ubicar\s*0/.test(document.querySelector(".mcl-chips").textContent));
    assert.strictEqual(posts.at(-1).numero_cliente, "5");
    // Ir a una dirección: mueve el mapa, deja la marca y se puede seguir moviendo
    await page.fill("#mclIrTexto", "Nada 1"); await page.press("#mclIrTexto", "Enter");
    await page.waitForFunction(() => /No se encontró «Nada 1, Rosario»/.test(document.querySelector(".mcl-ir-aviso").textContent));
    await page.fill("#mclIrTexto", "Córdoba y Oroño"); await page.click(".mcl-ir button"); await page.waitForTimeout(2300);
    assert.match(await page.textContent(".mcl-pop h3"), /Córdoba y Oroño, Rosario/);
    const lugarMeta = () => page.evaluate(() => { const m = document.querySelector(".mcl-meta").getBoundingClientRect(), c = document.querySelector(".mcl-mapa").getBoundingClientRect(); return [m.x - c.x, m.y - c.y, c.width, c.height]; });
    const m0 = await lugarMeta(); assert.ok(m0[0] > 0 && m0[0] < m0[2] && m0[1] > 0 && m0[1] < m0[3], `marca a la vista ${m0}`);
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-6.png" });
    const cj = await page.locator(".mcl-mapa").boundingBox();
    await page.mouse.move(cj.x + 120, cj.y + 400); await page.mouse.down(); await page.mouse.move(cj.x + 220, cj.y + 400, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(900);
    assert.ok((await lugarMeta())[0] - m0[0] > 50, "se desplaza desde ese punto");
    await page.click('.mcl-pop [data-a="quitar"]'); assert.strictEqual(await page.locator(".mcl-meta").count(), 0);
    // Marcando un cliente, la dirección encontrada sirve como su ubicación
    await page.click('.mcl-chip[data-f="todos"]'); await page.click('.mcl-item[data-n="5"]'); await page.waitForTimeout(1900); await page.click('.mcl-pop [data-a="mover"]');
    await page.fill("#mclIrTexto", "Mitre 800, Funes"); await page.click(".mcl-ir button"); await page.waitForTimeout(2000);
    await page.click('.mcl-pop [data-a="aca"]'); await page.waitForTimeout(400);
    assert.deepStrictEqual([posts.at(-1).numero_cliente, posts.at(-1).lat], ["5", -32.9437]); assert.strictEqual(await page.locator(".mcl-meta").count(), 0);
    // Pendientes cerca de un cliente: primero los que no están agendados
    await page.click('.mcl-item[data-n="1"]'); await page.waitForTimeout(1900); await page.click('.mcl-pop [data-a="cerca"]'); await page.waitForTimeout(300);
    assert.match(await page.textContent(".mcl-lista"), /Pendientes cerca de Panadería <b>Sur<\/b>[\s\S]*No hay services pendientes sin agendar[\s\S]*Ya agendados[\s\S]*Estudio Lagos[\s\S]*Agendado 05\/01 09:30 · Marcos Torres/);
    await page.click(".mcl-cerca button"); assert.ok(await page.locator(".mcl-item").count() > 50);
    // Agenda del día
    await page.click('.mcl-modo [data-m="agenda"]'); await page.waitForTimeout(900);
    assert.match(await page.textContent(".mcl-ruta"), /Sin recorrido[\s\S]*No se pudo calcular el camino por calle/);
    rutaCae = false; await page.click(".mcl-agenda .mcl-actualizar"); await page.waitForFunction(() => /6,2 km · 15 min/.test((document.querySelector(".mcl-ruta header") || {}).textContent || ""));
    const SAT = [-32.934482, -60.677873], dos = [SAT, [-32.94643, -60.63823], [-32.9437, -60.6533]], una = dos.slice(0, 2);
    await page.waitForFunction(() => document.querySelectorAll(".mcl-sale").length === 2 && !/Calculando/.test(document.querySelector(".mcl-lista").textContent));
    assert.deepStrictEqual(rutas.slice(-2), [dos, una], "todos salen de la oficina, también con una sola parada");
    assert.strictEqual(await page.locator(".mcl-oficina").count(), 1);
    assert.match(await page.getAttribute('.mcl-ruta a[href*="maps/dir"]', "href"), /origin=-32\.934482,-60\.677873&destination=-32\.9437,-60\.6533&waypoints=-32\.94643/);
    await page.waitForTimeout(500);
    assert.match(await page.textContent(".mcl-dia option:checked"), /^Hoy, .*\(4\)$/);
    assert.strictEqual(await page.locator(".mcl-barra").isVisible(), false);
    assert.deepStrictEqual((await page.locator(".mcl-parada").allTextContents()).sort(), ["11", "2"], "dos técnicos en el mismo lugar van juntos");
    assert.match(await page.textContent(".mcl-lista"), /Cristian Rossetti[\s\S]*09:00–10:00 · Farmacia Centro[\s\S]*INSTALACION ARROYO[\s\S]*Sin ubicar: la agenda no dice la dirección[\s\S]*Marcos Torres/);
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-8.png" });
    await page.click('.mcl-ruta [data-j="0"]'); await page.waitForTimeout(1900);
    assert.match(await page.textContent(".mcl-pop"), /Farmacia Centro[\s\S]*1\. 09:00–10:00 · Cristian Rossetti[\s\S]*Revisar <i>teclado<\/i>/);
    await page.click(".mcl-ruta [data-cerca]"); await page.waitForTimeout(400);
    assert.match(await page.textContent(".mcl-lista"), /Pendientes cerca del recorrido de Cristian Rossetti[\s\S]*Panadería <b>Sur<\/b>[\s\S]*Ya agendados[\s\S]*Estudio Lagos/);
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-9.png" });
    await page.click(".mcl-cerca button");
    await page.click('.mcl-tecnicos [data-t^="Cristian"]'); await page.waitForTimeout(300);
    assert.deepStrictEqual(await page.locator(".mcl-parada").allTextContents(), ["1"]);
    await page.click('.mcl-agenda [data-d="1"]'); await page.waitForTimeout(300);
    assert.match(await page.textContent(".mcl-lista"), /Estudio Lagos/); assert.strictEqual(await page.locator('.mcl-agenda [data-d="1"]').isDisabled(), true);
    await page.click('.mcl-modo [data-m="clientes"]'); await page.waitForTimeout(300); assert.strictEqual(await page.locator(".mcl-parada").count(), 0);
    // Ficha completa
    await page.click('.mcl-chip[data-f="service"]'); await page.click('.mcl-item[data-n="3"]'); await page.click('.mcl-pop [data-a="ficha"]');
    await page.waitForSelector(".ficha-adm");
    assert.match(await page.textContent(".ficha-adm h3"), /Estudio Lagos/);
    // En el celular: el globo entra completo y el contenedor no se corre
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dataset.tema = "noche"; irAPestana("tabMapaClientesBtn"); });
    await page.waitForTimeout(900); await page.click('.mcl-item[data-n="3"]'); await page.waitForTimeout(2200);
    const [caja, globo, corrido] = await page.evaluate(() => { const r = (x) => { const b = document.querySelector(x).getBoundingClientRect(); return [b.top, b.bottom]; }; return [r(".mcl-mapa-caja"), r(".maplibregl-popup"), document.querySelector(".mcl-mapa").scrollTop]; });
    assert.ok(globo[0] >= caja[0] && globo[1] <= caja[1], `globo ${globo} en ${caja}`); assert.strictEqual(corrido, 0);
    assert.strictEqual(await page.locator(".mcl-3d").isVisible(), false, "los controles no tapan la info");
    if (process.env.CAPTURA) await page.screenshot({ path: process.env.CAPTURA + "-3.png" });
    assert.deepStrictEqual(errores, []);
  } finally { await browser.close(); server.close(); }
});
