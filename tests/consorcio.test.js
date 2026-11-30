const test = require("node:test");
const assert = require("node:assert");
process.env.GITHUB_DATA_TOKEN = process.env.GITHUB_DATA_TOKEN || "x";
process.env.GITHUB_DATA_REPO = process.env.GITHUB_DATA_REPO || "x/y";
process.env.SESION_SECRET = process.env.SESION_SECRET || "secreto-de-prueba";
const consorcio = require("../lib/consorcio");
const llaves = require("../lib/registro-llaves");
const { autorizar } = require("../lib/sesion");

function ghFalso() {
  const store = {}; let n = 0;
  return {
    store,
    leer: async (ruta, def) => (store[ruta] ? { data: JSON.parse(store[ruta].t), sha: store[ruta].sha } : { data: def, sha: undefined }),
    escribir: async (ruta, data, sha) => {
      if ((store[ruta] && store[ruta].sha !== sha) || (!store[ruta] && sha)) return { ok: false, status: 409 };
      store[ruta] = { t: JSON.stringify(data), sha: "s" + ++n };
      return { ok: true, status: 200 };
    },
  };
}
function llamar(fn, req, ...extra) {
  return new Promise((ok) => {
    const res = { statusCode: 200, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(d) { ok({ status: this.statusCode, data: d }); } };
    fn({ query: {}, headers: { "x-real-ip": "10.1." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250), ...(req.headers || {}) }, ...req, headers: { "x-real-ip": "10.1." + Math.floor(Math.random() * 250) + ".1", ...(req.headers || {}) } }, res, ...extra);
  });
}
const SAT = { nombre: "Seba", rol: "admin" };

async function preparar() {
  consorcio._reiniciar(); llaves._reiniciarTopes();
  const gh = ghFalso();
  await llamar(llaves.manejarAdmin, { method: "POST", body: { accion: "guardar_edificio", nombre: "MUELLE 12" } }, SAT, gh);
  const eds = (await llamar(llaves.manejarAdmin, { method: "GET", query: {} }, SAT, gh)).data;
  const m11 = eds.find((e) => e.nombre === "MUELLE 11").codigo, m12 = eds.find((e) => e.nombre === "MUELLE 12").codigo;
  const a = await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "guardar_admin", nombre: "Cristian Pizzi", email: "CP@admin.com", edificios: [m12] } }, SAT, gh);
  return { gh, m11, m12, clave: a.data.clave, adminId: a.data.admin.id };
}
const login = (gh, email, clave) => llamar(consorcio.manejarPortal, { method: "POST", body: { accion: "login", email, clave } }, gh);

test("consorcio: entra con mail y clave, y su pase NO sirve para el resto de la APP", async () => {
  const { gh, clave } = await preparar();
  assert.match(clave, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
  const mal = await login(gh, "cp@admin.com", "otra-clave");
  assert.strictEqual(mal.status, 401);
  const ok = await login(gh, "cp@admin.com", clave);
  assert.strictEqual(ok.status, 200);
  assert.ok(ok.data.pase.startsWith("c1."));
  // El pase del administrador no autoriza en la API de la APP.
  assert.strictEqual(autorizar({ headers: { authorization: "Bearer " + ok.data.pase } }), null);
  // La clave nunca se guarda en claro.
  assert.ok(!gh.store["registro-llaves/administradores.json"].t.includes(clave));
});

test("consorcio: solo ve y gestiona SUS edificios", async () => {
  const { gh, m11, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  const inicio = await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: {} }, gh);
  assert.deepStrictEqual(inicio.data.edificios.map((e) => e.nombre), ["MUELLE 12"]);
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: { que: "edificio", e: m11 } }, gh)).status, 403);
  const gestion = { accion: "gestion", tipo: "baja", piso: "3", unidad: "A", titular: "Juan", motivo: "robo", tag: "69,2561" };
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { ...gestion, edificio: m11 } }, gh)).status, 403);
  const g = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { ...gestion, edificio: m12 } }, gh);
  assert.strictEqual(g.status, 200);
  assert.strictEqual(g.data.gestion.tag, "069:02561");
  // Sin pase, o con un pase inventado, no entra.
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "GET", headers: { "x-consorcio": "c1.e30.xxx" }, query: {} }, gh)).status, 401);
  // SAT ve la gestión y la marca hecha.
  const lista = (await llamar(consorcio.manejarAdmin, { method: "GET", query: { gestiones: "1" } }, SAT, gh)).data;
  assert.strictEqual(lista.length, 1);
  assert.strictEqual((await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: lista[0].id, estado: "hecha", nota_sat: "Dada de baja en la estación" } }, SAT, gh)).status, 200);
  const vista = await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: { que: "edificio", e: m12 } }, gh);
  assert.strictEqual(vista.data.gestiones[0].estado, "hecha");
  assert.strictEqual(vista.data.gestiones[0].historial[1].por, undefined, "no ve quién de SAT la tocó");
});

test("consorcio: nueva clave o desactivar cierra la sesión; fuerza bruta frenada", async () => {
  const { gh, clave, adminId } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "nueva_clave", id: adminId } }, SAT, gh);
  consorcio._reiniciar();
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "GET", headers: { "x-consorcio": pase }, query: {} }, gh)).status, 401);
  consorcio._reiniciar(); llaves._reiniciarTopes();
  const estados = [];
  for (let i = 0; i < 8; i++) estados.push((await login(gh, "cp@admin.com", "mal" + i)).status);
  assert.deepStrictEqual(estados, [401, 401, 401, 401, 401, 401, 429, 429]);
});

test("consorcio: fotos en la gestión y solo de sus edificios", async () => {
  const { fotos } = llaves;
  const guardadas = {};
  fotos.fotosGh.subir = async (ruta, buf) => { guardadas[ruta] = buf; };
  fotos.fotosGh.leer = async (ruta) => guardadas[ruta] || null;
  const { gh, m11, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7)]).toString("base64");
  const g = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "gestion", edificio: m12, tipo: "reemplazo", piso: "1", unidad: "A", titular: "Juan", motivo: "rotura", fotos: [jpeg] } }, gh);
  assert.strictEqual(g.status, 200);
  const id = g.data.gestion.fotos[0];
  assert.ok(guardadas[`registro-llaves/fotos/${m12}/${id}.jpg`]);
  const ver = (e) => new Promise((fin) => {
    const res = { headers: {}, statusCode: 200, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.statusCode = c; return this; }, send() { fin(this.statusCode); }, json() { fin(this.statusCode); } };
    consorcio.manejarPortal({ method: "GET", query: { foto: id, e }, headers: { ...h, "x-real-ip": "10.9.9.9" } }, res, gh);
  });
  assert.strictEqual(await ver(m12), 200);
  assert.strictEqual(await ver(m11), 403);
});

test("consorcio: link único — el vecino carga el pedido, va directo a SAT con N° de pedido y avisa por mail", async () => {
  const { fotos } = llaves;
  fotos.fotosGh.subir = async () => {};
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m11, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  // No puede crear links de edificios que no son suyos.
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "crear_invitacion", edificio: m11 } }, gh)).status, 403);
  // El administrador carga una gestión él mismo: N° 1 y mail.
  const propia = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "gestion", edificio: m12, tipo: "baja", piso: "1", unidad: "A", titular: "Juan", motivo: "robo" } }, gh);
  assert.strictEqual(propia.data.numero, 1);
  const c = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "crear_invitacion", edificio: m12, tipo: "nuevo", destinatario: "Lucía", piso: "7", unidad: "D" } }, gh);
  assert.strictEqual(c.status, 200);
  const i = c.data.codigo;
  assert.match(i, /\.[a-f0-9]{24}$/);
  // El vecino ve solo lo mínimo: nada de otros vecinos.
  const ver = await llamar(consorcio.manejarLink, { method: "GET", query: { i } }, gh);
  assert.strictEqual(ver.status, 200);
  assert.deepStrictEqual(Object.keys(ver.data).sort(), ["administrador", "destinatario", "direccion", "edificio", "piso", "tipo", "unidad", "vence"]);
  assert.strictEqual((await llamar(consorcio.manejarLink, { method: "GET", query: { i: i.slice(0, -1) + (i.endsWith("0") ? "1" : "0") } }, gh)).status, 410);
  // Manda el pedido (aunque intente cambiar la gestión, queda la que eligió el administrador).
  const pedido = { i, tipo: "baja", piso: "7", unidad: "D", titular: "Lucía Fernández", telefono: "341 999 0000", cantidad: 1 };
  const env = await llamar(consorcio.manejarLink, { method: "POST", body: pedido }, gh);
  assert.strictEqual(env.status, 200);
  assert.strictEqual(env.data.numero, 2);
  assert.strictEqual((await llamar(consorcio.manejarLink, { method: "POST", body: pedido }, gh)).status, 410, "el link sirve una sola vez");
  // Llega directo a SAT, pendiente, marcada como cargada por el vecino.
  const sat = (await llamar(consorcio.manejarAdmin, { method: "GET", query: { gestiones: "1" } }, SAT, gh)).data;
  const g = sat.find((x) => x.numero === 2);
  assert.deepStrictEqual([g.tipo, g.estado, g.origen], ["nuevo", "pendiente", "vecino"]);
  // Un mail por cada gestión nueva.
  assert.deepStrictEqual(enviados.map((m) => [m.tipo, m.datos.numero, m.datos.tipo]), [["gestion_llaves", 1, "baja"], ["gestion_llaves", 2, "nuevo"]]);
  assert.strictEqual(enviados[0].datos.motivo_txt, "Robo");
  // Link cancelado no sirve.
  const c2 = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "crear_invitacion", edificio: m12 } }, gh);
  await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "cancelar_invitacion", edificio: m12, id: c2.data.invitacion.id } }, gh);
  assert.strictEqual((await llamar(consorcio.manejarLink, { method: "GET", query: { i: c2.data.codigo } }, gh)).status, 410);
});

test("padrón: al marcar Hecha, las gestiones actualizan solas la lista de llaves y se avisa al administrador", async () => {
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  const gestion = async (body) => (await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "gestion", edificio: m12, ...body } }, gh)).data.gestion;
  const hecha = (g, extra) => llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g.id, estado: "hecha", ...extra } }, SAT, gh);
  const padron = async () => JSON.parse(gh.store[`registro-llaves/${m12}.json`].t);

  // 1) Nuevo tag para Ana (4° B): SAT carga el número entregado.
  const g1 = await gestion({ tipo: "nuevo", piso: "4", unidad: "B", titular: "Ana Pérez", telefono: "341 555 1234", cantidad: 1 });
  const prev = await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "previsualizar_gestion", edificio: m12, id: g1.id, llaves_nuevas: [{ tag: "69,2561", usuario: "125" }] } }, SAT, gh);
  assert.ok(prev.data.acciones.some((a) => a.includes("069:02561")), prev.data.acciones.join(" | "));
  assert.ok(!gh.store[`registro-llaves/${m12}.json`], "la vista previa no guarda nada");
  enviados.length = 0;
  assert.strictEqual((await hecha(g1, { llaves_nuevas: [{ tag: "69,2561", usuario: "125" }], nota_sat: "Retirala por portería" })).status, 200);
  let p = await padron();
  assert.deepStrictEqual(p.map((r) => [r.nombre, r.llaves.map((l) => [l.tag, l.estado])]), [["Ana Pérez", [["069:02561", "conciliada"]]]]);
  assert.deepStrictEqual(enviados.map((m) => [m.tipo, m.datos.para, m.datos.estado, m.datos.nota]), [["aviso_gestion", "cp@admin.com", "hecha", "Retirala por portería"]]);

  // 2) Reemplazo: la vieja queda dada de baja y se suma la nueva.
  const g2 = await gestion({ tipo: "reemplazo", piso: "4", unidad: "B", titular: "Ana Pérez", motivo: "rotura", tag: "069:02561" });
  await hecha(g2, { llaves_nuevas: [{ tag: "070:11111" }] });
  p = await padron();
  assert.deepStrictEqual(p[0].llaves.map((l) => [l.tag, l.estado]), [["069:02561", "dada_de_baja"], ["070:11111", "conciliada"]]);

  // 3) Baja por robo, sin número: es la única llave activa de Ana.
  const g3 = await gestion({ tipo: "baja", piso: "4", unidad: "B", titular: "Ana Pérez", motivo: "robo" });
  await hecha(g3);
  p = await padron();
  assert.strictEqual(p[0].llaves[1].estado, "dada_de_baja");
  assert.match(p[0].llaves[1].nota, /Robo/);

  // 4) Titularidad con llaves nuevas: Ana deja de ser titular, Pablo entra con su llave.
  const g4 = await gestion({ tipo: "titularidad", piso: "4", unidad: "B", titular: "ana perez", nuevo_titular: "Pablo Gómez", nuevo_telefono: "341 111 2222", llaves_titularidad: "reemplazar" });
  await hecha(g4, { llaves_nuevas: [{ tag: "080:22222" }] });
  p = await padron();
  assert.deepStrictEqual(p.map((r) => r.nombre), ["Ana Pérez", "Pablo Gómez"]);
  assert.deepStrictEqual(p[1].llaves.map((l) => l.tag), ["080:22222"]);
  assert.ok(p[0].historial.length >= 4, "queda el historial");

  // Marcarla hecha dos veces no la aplica dos veces.
  await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g4.id, estado: "en_curso" } }, SAT, gh);
  await hecha(g4, { llaves_nuevas: [{ tag: "080:22222" }] });
  assert.strictEqual((await padron()).length, 2);
});

test("padrón: con varias llaves a su nombre, SAT elige cuáles pasan al nuevo titular y cuál se reemplaza (el anterior se queda con las demás)", async () => {
  const path = require("path");
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  const gestion = async (body) => { const r = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "gestion", edificio: m12, ...body } }, gh); assert.ok(r.data.gestion, JSON.stringify(r.data)); return r.data.gestion; };
  const prev = async (g, extra) => (await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "previsualizar_gestion", edificio: m12, id: g.id, ...extra } }, SAT, gh)).data;
  const hecha = (g, extra) => llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g.id, estado: "hecha", ...extra } }, SAT, gh);
  const padron = async () => JSON.parse(gh.store[`registro-llaves/${m12}.json`].t);
  // Ana (4° B) tiene dos llaves
  const g1 = await gestion({ tipo: "nuevo", piso: "4", unidad: "B", titular: "Ana Pérez", telefono: "341 555 1234", cantidad: 2 });
  await hecha(g1, { llaves_nuevas: [{ tag: "069:02561", usuario: "125" }, { tag: "069:02562", usuario: "126" }] });

  // Reemplazo sin número: la vista previa ofrece sus dos llaves; SAT elige la del usuario 126
  const g2 = await gestion({ tipo: "reemplazo", piso: "4", unidad: "B", titular: "Ana Pérez", motivo: "rotura" });
  let v = await prev(g2, {});
  assert.deepStrictEqual(v.llaves_persona.map((l) => [l.clave, l.tag, l.usuario]), [["t:069:02561", "069:02561", "125"], ["t:069:02562", "069:02562", "126"]]);
  assert.ok(v.acciones.some((a) => /No se encontró en el padrón la llave a reemplazar/.test(a)), "sin elegir no adivina");
  v = await prev(g2, { llaves_elegidas: ["t:069:02562"], llaves_nuevas: [{ tag: "070:11111" }] });
  assert.ok(v.acciones.some((a) => /Dada de baja la llave 069:02562 de Ana Pérez/.test(a)), v.acciones.join(" | "));
  await hecha(g2, { llaves_elegidas: ["t:069:02562"], llaves_nuevas: [{ tag: "070:11111" }] });
  let p = await padron();
  assert.deepStrictEqual(p[0].llaves.map((l) => [l.tag, l.estado]), [["069:02561", "conciliada"], ["069:02562", "dada_de_baja"], ["070:11111", "conciliada"]]);

  // Cambio de titularidad «se queda con las llaves»: Ana le cede solo una a Pablo y se queda con la otra
  const g3 = await gestion({ tipo: "titularidad", piso: "4", unidad: "B", titular: "Ana Pérez", nuevo_titular: "Pablo Gómez", nuevo_telefono: "341 111 2222", llaves_titularidad: "transferir" });
  v = await prev(g3, {});
  assert.deepStrictEqual(v.llaves_persona.map((l) => l.tag), ["069:02561", "070:11111"], "solo las activas");
  v = await prev(g3, { llaves_elegidas: ["t:070:11111"] });
  assert.deepStrictEqual(v.acciones, ["Nueva persona en el padrón: Pablo Gómez (4° 2)", "La llave 070:11111 pasa de Ana Pérez a Pablo Gómez", "Ana Pérez se queda con: llave 069:02561 (usuario 125)"]);
  await hecha(g3, { llaves_elegidas: ["t:070:11111"] });
  p = await padron();
  assert.deepStrictEqual(p.map((r) => [r.nombre, r.llaves.filter((l) => l.estado !== "dada_de_baja").map((l) => l.tag)]), [["Ana Pérez", ["069:02561"]], ["Pablo Gómez", ["070:11111"]]]);
  assert.match(p[1].llaves[0].nota, /Cedida por Ana Pérez/);
  assert.ok(p[0].historial.some((x) => /Le cedió la llave 070:11111 a Pablo Gómez/.test(x.que)));

  // Titularidad con llaves nuevas: se da de baja solo la elegida
  const g4 = await gestion({ tipo: "titularidad", piso: "4", unidad: "B", titular: "Ana Pérez", nuevo_titular: "Luz Díaz", nuevo_telefono: "341 333 4444", llaves_titularidad: "reemplazar" });
  await hecha(g4, { llaves_elegidas: [], llaves_nuevas: [{ tag: "080:22222" }] });
  p = await padron();
  assert.deepStrictEqual(p.find((r) => r.nombre === "Ana Pérez").llaves.filter((l) => l.estado !== "dada_de_baja").map((l) => l.tag), ["069:02561"], "sin marcar ninguna, Ana conserva la suya");
  // Sin elegir nada (como antes): pasan todas
  const g5 = await gestion({ tipo: "titularidad", piso: "4", unidad: "B", titular: "Pablo Gómez", nuevo_titular: "Marta Ruiz", nuevo_telefono: "341 555 6666", llaves_titularidad: "transferir" });
  await hecha(g5);
  p = await padron();
  assert.ok(p.some((r) => r.nombre === "Marta Ruiz" && r.llaves.some((l) => l.tag === "070:11111")));
});

test("consorcio: olvidé mi clave, cancelar pedido, links en lote y resumen al entrar", async () => {
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  // Olvidé mi clave: misma respuesta exista o no el mail; el link llega por mail y sirve una vez.
  const r1 = await llamar(consorcio.manejarPortal, { method: "POST", body: { accion: "olvide_clave", email: "nadie@x.com" } }, gh);
  const r2 = await llamar(consorcio.manejarPortal, { method: "POST", body: { accion: "olvide_clave", email: "CP@admin.com" } }, gh);
  assert.deepStrictEqual(r1.data, r2.data);
  const mail = enviados.find((m) => m.tipo === "restablecer_clave");
  assert.ok(mail && mail.datos.para === "cp@admin.com");
  const codigo = mail.datos.link.split("?r=")[1];
  assert.ok(!gh.store["registro-llaves/administradores.json"].t.includes(codigo.split(".")[1]), "el token no se guarda en claro");
  const nueva = await llamar(consorcio.manejarPortal, { method: "POST", body: { accion: "restablecer_clave", codigo, nueva: "mi-clave-nueva-1" } }, gh);
  assert.strictEqual(nueva.status, 200);
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", body: { accion: "restablecer_clave", codigo, nueva: "otra-clave-22" } }, gh)).status, 400, "sirve una sola vez");
  consorcio._reiniciar();
  assert.strictEqual((await login(gh, "cp@admin.com", clave)).status, 401, "la clave vieja ya no sirve");
  const { pase } = (await login(gh, "cp@admin.com", "mi-clave-nueva-1")).data;
  const h = { "x-consorcio": pase };
  // Cancelar: solo si está pendiente; avisa a SAT.
  const g = (await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "gestion", edificio: m12, tipo: "nuevo", piso: "1", unidad: "A", titular: "Juan", telefono: "341 555 5555" } }, gh)).data.gestion;
  enviados.length = 0;
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "cancelar_gestion", edificio: m12, id: g.id, motivo: "Se mudó" } }, gh)).status, 200);
  assert.ok(enviados[0].datos.cancelado);
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "cancelar_gestion", edificio: m12, id: g.id } }, gh)).status, 409);
  // Links en lote.
  const lote = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "crear_invitacion", edificio: m12, tipo: "nuevo", lote: [{ destinatario: "A", piso: "1", unidad: "A" }, { destinatario: "B", piso: "1", unidad: "B" }, { piso: "2", unidad: "A" }] } }, gh);
  assert.strictEqual(lote.data.invitaciones.length, 3);
  assert.strictEqual(new Set(lote.data.invitaciones.map((i) => i.codigo)).size, 3);
  // Resumen al entrar.
  const inicio = (await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: {} }, gh)).data;
  assert.deepStrictEqual(Object.keys(inicio.edificios[0].resumen).sort(), ["abiertos", "controles", "emergencias", "hechos_30", "personas", "tags", "unidades"]);
});

test("entrega de llaves: con firma, descuenta stock, anota en el padrón y no se entrega dos veces", async () => {
  const entregas = require("../lib/entregas-llaves");
  const { fotos } = llaves;
  fotos.fotosGh.subir = async () => {};
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const g = (await llamar(consorcio.manejarPortal, { method: "POST", headers: { "x-consorcio": pase }, body: { accion: "gestion", edificio: m12, tipo: "nuevo", piso: "7", unidad: "D", titular: "Lucía Fernández", telefono: "341 999 0000", cantidad: 2 } }, gh)).data.gestion;
  const tecnico = { nombre: "Cristian Rossetti", rol: "tecnico" };
  const oficina = { nombre: "Brenda", rol: "tecnico" };
  const descuentos = [];
  const deps = {
    gh,
    descontarStock: async (x) => { descuentos.push(x); return { ok: true, descontados: x.items.map((i) => ({ c: i.c, cant: i.cant, de: x.de })), paraAprobar: 0 }; },
    leerTecnicos: async () => [{ nombre: "Cristian Rossetti", permisos: { stock_responsable: true, admin: true } }, { nombre: "Brenda", permisos: { entrega_llaves: true } }],
  };
  const llamarE = (req, aut) => llamar((rq, rs) => entregas.manejar(rq, rs, aut, deps), req);
  // Todavía no está hecha: no aparece ni se puede entregar.
  assert.deepStrictEqual((await llamarE({ method: "GET", query: {} }, oficina)).data, []);
  // SAT la marca hecha con las 2 llaves programadas.
  await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g.id, estado: "hecha", llaves_nuevas: [{ tag: "090:12345" }, { tag: "090:12346" }] } }, SAT, gh);
  const pend = (await llamarE({ method: "GET", query: {} }, oficina)).data;
  assert.strictEqual(pend.length, 1);
  assert.deepStrictEqual(pend[0].llaves.map((l) => l.tag), ["090:12345", "090:12346"]);
  // Un técnico sin el permiso de oficina no la ve ni la puede entregar ni habilitarse.
  assert.deepStrictEqual((await llamarE({ method: "GET", query: {} }, tecnico)).data, []);
  const firma = "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 9)]).toString("base64");
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "entregar", edificio: m12, id: g.id, recibio: "Lucía", firma } }, tecnico)).status, 403);
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "habilitar", edificio: m12, id: g.id, tecnico: "Cristian Rossetti" } }, tecnico)).status, 403);
  assert.strictEqual((await llamarE({ method: "GET", query: { firma: "x", edificio: m12 } }, tecnico)).status, 403);
  // La oficina se la habilita (solo a técnicos que existen).
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "habilitar", edificio: m12, id: g.id, tecnico: "Fulano" } }, oficina)).status, 400);
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "habilitar", edificio: m12, id: g.id, tecnico: "Cristian Rossetti" } }, oficina)).status, 200);
  const suya = (await llamarE({ method: "GET", query: {} }, tecnico)).data;
  assert.strictEqual(suya.length, 1);
  assert.strictEqual(suya[0].habilitada_a, "Cristian Rossetti");
  // Configuración del artículo de stock (solo admin).
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "config", articulo_tag: "9001" } }, tecnico)).status, 403);
  await llamarE({ method: "POST", body: { accion: "config", articulo_tag: "9001", articulo_control: "9002" } }, SAT);
  // Sin firma no se entrega.
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "entregar", edificio: m12, id: g.id, recibio: "Lucía" } }, tecnico)).status, 400);
  // El técnico no puede elegir sacarla del depósito: sale de su stock.
  const ok = await llamarE({ method: "POST", body: { accion: "entregar", edificio: m12, id: g.id, recibio: "Lucía Fernández", dni: "30111222", firma, de: "dep" } }, tecnico);
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual([descuentos[0].de, descuentos[0].items[0].c, descuentos[0].items[0].cant], ["tec:Cristian Rossetti", "9001", 2]);
  assert.strictEqual(ok.data.entrega.stock.ok, true);
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "entregar", edificio: m12, id: g.id, recibio: "Otra", firma } }, tecnico)).status, 409, "no se entrega dos veces");
  assert.deepStrictEqual((await llamarE({ method: "GET", query: {} }, tecnico)).data, []);
  // Padrón: las llaves figuran entregadas a Lucía.
  const padron = JSON.parse(gh.store[`registro-llaves/${m12}.json`].t);
  assert.ok(padron[0].llaves.every((l) => l.entregada && l.entregada.recibio === "Lucía Fernández"));
  assert.ok(padron[0].historial.some((h) => /Recibió 2 llaves/.test(h.que)));
  // Al administrador le llegó el aviso de entrega.
  assert.ok(enviados.some((m) => m.tipo === "aviso_gestion" && /Entregada a Lucía/.test(m.datos.estado_txt)));
  // Otro pedido: lo entrega Brenda (oficina) desde la APP, sale del depósito; se puede habilitar y quitar.
  const g2 = (await llamar(consorcio.manejarPortal, { method: "POST", headers: { "x-consorcio": pase }, body: { accion: "gestion", edificio: m12, tipo: "nuevo", piso: "3", unidad: "A", titular: "Juan Pérez", telefono: "341 555 0000", cantidad: 1 } }, gh)).data.gestion;
  await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g2.id, estado: "hecha", llaves_nuevas: [{ tag: "090:12347" }] } }, SAT, gh);
  await llamarE({ method: "POST", body: { accion: "habilitar", edificio: m12, id: g2.id, tecnico: "Cristian Rossetti" } }, SAT);
  await llamarE({ method: "POST", body: { accion: "habilitar", edificio: m12, id: g2.id, tecnico: "" } }, SAT);
  assert.deepStrictEqual((await llamarE({ method: "GET", query: {} }, tecnico)).data, [], "sin habilitación ya no la ve");
  const ok2 = await llamarE({ method: "POST", body: { accion: "entregar", edificio: m12, id: g2.id, recibio: "Juan Pérez", firma } }, oficina);
  assert.strictEqual(ok2.status, 200);
  assert.strictEqual(descuentos[1].de, "dep");
});

test("entrega de llaves: una persona retira varios pedidos con una sola firma (todo o nada)", async () => {
  const entregas = require("../lib/entregas-llaves");
  const { fotos } = llaves;
  const subidas = [];
  fotos.fotosGh.subir = async (...a) => { subidas.push(a); };
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const pedir = async (body, llavesNuevas) => {
    const g = (await llamar(consorcio.manejarPortal, { method: "POST", headers: { "x-consorcio": pase }, body: { accion: "gestion", edificio: m12, ...body } }, gh)).data.gestion;
    if (llavesNuevas) await llamar(consorcio.manejarAdmin, { method: "POST", body: { accion: "estado_gestion", edificio: m12, id: g.id, estado: "hecha", llaves_nuevas: llavesNuevas } }, SAT, gh);
    return g;
  };
  const gA = await pedir({ tipo: "nuevo", piso: "4", unidad: "B", titular: "Ana Pérez", telefono: "341 555 1234", cantidad: 2 }, [{ tag: "090:20001" }, { tag: "090:20002" }]);
  const gB = await pedir({ tipo: "nuevo", piso: "4", unidad: "B", titular: "Ana Pérez", telefono: "341 555 1234", cantidad: 1, dispositivo: "control" }, [{ tag: "C-77", tipo: "control" }]);
  const gC = await pedir({ tipo: "nuevo", piso: "5", unidad: "A", titular: "Luis Gómez", telefono: "341 555 9999", cantidad: 1 }); // sin marcar Hecha
  const oficina = { nombre: "Brenda", rol: "tecnico" };
  const descuentos = [];
  const deps = {
    gh,
    descontarStock: async (x) => { descuentos.push(x); return { ok: true, descontados: x.items.map((i) => ({ c: i.c, cant: i.cant, de: x.de })), paraAprobar: 0 }; },
    leerTecnicos: async () => [{ nombre: "Brenda", permisos: { entrega_llaves: true } }],
  };
  const llamarE = (req) => llamar((rq, rs) => entregas.manejar(rq, rs, oficina, deps), req);
  await llamar((rq, rs) => entregas.manejar(rq, rs, SAT, deps), { method: "POST", body: { accion: "config", articulo_tag: "9001", articulo_control: "9002" } });
  const firma = "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 9)]).toString("base64");
  // Si uno de los elegidos no está listo, no se entrega ninguno.
  const mal = await llamarE({ method: "POST", body: { accion: "entregar", pedidos: [{ edificio: m12, id: gA.id }, { edificio: m12, id: gC.id }], recibio: "Ana Pérez", firma } });
  assert.strictEqual(mal.status, 409);
  assert.strictEqual(descuentos.length, 0);
  assert.strictEqual((await llamarE({ method: "GET", query: {} })).data.length, 2, "siguen pendientes las dos");
  // Repetido o vacío: rechazado.
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "entregar", pedidos: [{ edificio: m12, id: gA.id }, { edificio: m12, id: gA.id }], recibio: "Ana", firma } })).status, 400);
  // Las dos juntas, una sola firma.
  subidas.length = 0;
  const ok = await llamarE({ method: "POST", body: { accion: "entregar", pedidos: [{ edificio: m12, id: gA.id }, { edificio: m12, id: gB.id }], recibio: "Ana Pérez", dni: "30111222", firma } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.data.entregas.length, 2);
  assert.deepStrictEqual(ok.data.errores, []);
  assert.strictEqual(subidas.length, 1, "la firma se guarda una sola vez");
  const [eA, eB] = ok.data.entregas.map((x) => x.entrega);
  assert.strictEqual(eA.firma, eB.firma);
  assert.strictEqual(eA.grupo.id, eB.grupo.id);
  assert.strictEqual(eA.grupo.pedidos.length, 2);
  // Stock: un solo descuento para el depto, con un renglón de tags y uno de controles.
  assert.strictEqual(descuentos.length, 1);
  assert.deepStrictEqual(descuentos[0].items.map((i) => [i.c, i.cant]), [["9001", 2], ["9002", 1]]);
  assert.strictEqual(descuentos[0].de, "dep");
  assert.deepStrictEqual((await llamarE({ method: "GET", query: {} })).data, []);
  const gest = JSON.parse(gh.store[`registro-llaves/${m12}.gestiones.json`].t);
  assert.ok([gA.id, gB.id].every((id) => gest.find((g) => g.id === id).entrega.recibio === "Ana Pérez"));
  // Al administrador le llega un aviso por cada pedido.
  assert.strictEqual(enviados.filter((m) => m.tipo === "aviso_gestion" && /Entregada a Ana/.test(m.datos.estado_txt)).length, 2);
  // Ya entregadas: no se repite.
  assert.strictEqual((await llamarE({ method: "POST", body: { accion: "entregar", pedidos: [{ edificio: m12, id: gA.id }], recibio: "Ana", firma } })).status, 409);
});

test("tablero de SIMs: notas, mínimo, registro y avisos al técnico (solo admin)", async () => {
  const tsim = require("../lib/sims-tablero");
  const store = {};
  const gh = { leer: async (r, d) => ({ data: store[r] ? JSON.parse(store[r]) : d, sha: store[r] ? "x" : null }), escribir: async (r, data) => { store[r] = JSON.stringify(data); return { ok: true }; } };
  const avisos = [];
  const deps = { enviarASeleccionados: async (n, a) => { avisos.push({ n, ...a }); } };
  const llamarT = (req, quien = { nombre: "Brenda", rol: "admin" }) => llamar((rq, rs) => tsim.manejar(rq, rs, quien, gh, rq.body, deps), req);
  assert.strictEqual((await llamarT({ method: "GET", query: {} }, { nombre: "Juan", rol: "tecnico" })).status, 403);
  const vacio = (await llamarT({ method: "GET", query: {} })).data;
  assert.deepStrictEqual([vacio.minimo, vacio.log.length], [2, 0]);
  await llamarT({ method: "POST", body: { accion: "nota", numero: "341 555-0001", texto: "Probada" } });
  assert.strictEqual(JSON.parse(store["sims-tablero.json"]).notas["3415550001"].texto, "Probada");
  await llamarT({ method: "POST", body: { accion: "nota", numero: "3415550001", texto: "" } });
  assert.strictEqual(JSON.parse(store["sims-tablero.json"]).notas["3415550001"], undefined, "vacía la borra");
  assert.strictEqual((await llamarT({ method: "POST", body: { accion: "minimo", valor: 99 } })).status, 400);
  await llamarT({ method: "POST", body: { accion: "minimo", valor: 3 } });
  const ok = await llamarT({ method: "POST", body: { accion: "avisar", tecnico: "Pablo Sosa", tipo: "transferidas", cantidad: 2, numeros: ["3415550001", "3415550002"] } });
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(avisos[0].n, ["Pablo Sosa"]);
  assert.match(avisos[0].cuerpo, /Brenda te pasó 2 SIMs\. Aceptalas en la APP/);
  assert.strictEqual((await llamarT({ method: "POST", body: { accion: "avisar", tecnico: "Oficina", tipo: "recordar" } })).status, 400);
  await llamarT({ method: "POST", body: { accion: "registrar", que: "transferir", numeros: ["3415550001"], destino: "Pablo Sosa" } });
  const d = JSON.parse(store["sims-tablero.json"]);
  assert.strictEqual(d.minimo, 3);
  assert.deepStrictEqual(d.log.map((l) => l.accion), ["transferir", "aviso_transferidas", "nota_borrada", "nota"]);
  assert.strictEqual(d.log[0].por, "Brenda");
  // Mínimo por empresa y registro con «antes» para poder deshacer desde «Movimientos de hoy».
  assert.strictEqual((await llamarT({ method: "POST", body: { accion: "minimo_empresa", valores: { Claro: 80 } } })).status, 400);
  await llamarT({ method: "POST", body: { accion: "minimo_empresa", valores: { Claro: "1", Personal: 2, Movistar: 0, Otra: 5 } } });
  assert.deepStrictEqual(JSON.parse(store["sims-tablero.json"]).minimo_empresa, { Claro: 1, Personal: 2 }, "el 0 no se guarda");
  const r1 = await llamarT({ method: "POST", body: { accion: "registrar", que: "estado", numeros: ["3415550002"], destino: "", detalle: "Defectuosa", antes: [{ numero: "3415550002", quien: "Oficina", estado: "Disponible", clave: "no" }] } });
  const id = r1.data.registrado;
  assert.match(id, /^[0-9a-f]{10}$/);
  await llamarT({ method: "POST", body: { accion: "registrar", que: "deshacer_estado", numeros: ["3415550002"], ref: id } });
  const d2 = JSON.parse(store["sims-tablero.json"]);
  assert.deepStrictEqual(d2.log[1].antes, [{ numero: "3415550002", quien: "Oficina", estado: "Disponible" }], "solo los campos conocidos");
  assert.strictEqual(d2.log[0].ref, id);
});

test("credencial para el cliente: link con token, sin DNI completo, vence después de la visita, se anula y queda «visto»", async () => {
  const cv = require("../lib/credencial-visita");
  const store = {}, shas = {};
  // Como GitHub: para pisar un archivo hay que mandar el sha que tiene ahora (si no, 409).
  const gh = { leer: async (r, d) => ({ data: store[r] ? JSON.parse(store[r]) : d, sha: shas[r] }), escribir: async (r, data, sha, mensaje) => { assert.strictEqual(typeof mensaje, "string"); if (sha !== shas[r]) return { ok: false, status: 409 }; store[r] = JSON.stringify(data); shas[r] = "s" + Math.random(); return { ok: true, status: 200 }; } };
  const creds = [{ id: 1, nombre: "Juan Pérez", dni: "30.123.456", cargo: "Técnico", foto_base64: "data:image/jpeg;base64,AAA", telefono_contacto: "341 4400000", vigencia: "2099-12-31" }, { id: 2, nombre: "Luis Gómez", dni: "1" }];
  const deps = { leerCredenciales: async () => creds };
  const adm = (req, quien = { nombre: "Brenda", rol: "admin" }) => llamar((rq, rs) => cv.manejarAdmin(rq, rs, quien, gh, rq.body, deps), req);
  const pub = (t) => llamar((rq, rs) => cv.manejarPublico(rq, rs, gh, deps), { method: "GET", query: { t } });
  const hoy = cv._hoyAR();
  assert.strictEqual((await adm({ method: "GET", query: {} }, { nombre: "Juan", rol: "tecnico" })).status, 403);
  assert.strictEqual((await adm({ method: "POST", body: { accion: "crear", tecnico: "Pedro", cliente: "X" } })).status, 400, "sin credencial");
  assert.match((await adm({ method: "POST", body: { accion: "crear", tecnico: "Luis Gómez", cliente: "X" } })).data.error, /no tiene foto/);
  assert.strictEqual((await adm({ method: "POST", body: { accion: "crear", tecnico: "Juan Pérez", cliente: "X", fecha: "2020-01-01" } })).status, 400, "fecha pasada");
  const ok = await adm({ method: "POST", body: { accion: "crear", tecnico: "juan perez", cliente: "Panadería Sur", numero_cliente: "1203", telefono: "341 555-1111", fecha: hoy, horario: "entre 9 y 13" } });
  assert.strictEqual(ok.status, 200);
  const e = ok.data.envio;
  assert.strictEqual(e.tecnico, "Juan Pérez");
  assert.ok(e.vence > hoy, "vale hasta el día siguiente");
  const vista = await pub(e.token);
  assert.strictEqual(vista.status, 200);
  assert.deepStrictEqual([vista.data.nombre, vista.data.dni, vista.data.vigente, vista.data.cliente, vista.data.horario], ["Juan Pérez", "••.•••.456", true, "Panadería Sur", "entre 9 y 13"]);
  assert.ok(!JSON.stringify(vista.data).includes("30.123.456") && !JSON.stringify(vista.data).includes("30123456"), "el DNI completo no sale");
  assert.ok(JSON.parse(store["credenciales-enviadas.json"]).envios[0].visto, "queda visto");
  assert.strictEqual((await pub("x".repeat(24))).status, 404);
  const lista = (await adm({ method: "GET", query: {} })).data;
  assert.strictEqual(lista[0].vencido, false);
  await adm({ method: "POST", body: { accion: "anular", id: e.id } });
  const anulado = await pub(e.token);
  assert.strictEqual(anulado.status, 410);
  assert.match(anulado.data.error, /anulado/);
  // Vencido: la visita fue hace días.
  const d = JSON.parse(store["credenciales-enviadas.json"]); d.envios[0].anulado = null; d.envios[0].vence = "2020-01-02"; store["credenciales-enviadas.json"] = JSON.stringify(d);
  assert.match((await pub(e.token)).data.error, /venció/);
});

test("reseñas pedidas: se anota quién, a qué parte y teléfono (sin 54/9), y se valida", async () => {
  const resenas = require("../lib/resenas");
  const store = {};
  const gh = { leer: async (r, d) => ({ data: store[r] ? JSON.parse(store[r]) : d, sha: store[r] ? "x" : null }), escribir: async (r, data) => { store[r] = JSON.stringify(data); return { ok: true }; } };
  const tec = { nombre: "Juan Pérez", rol: "tecnico" };
  const llamarR = (req) => llamar((rq, rs) => resenas.manejar(rq, rs, tec, gh, rq.body), req);
  assert.strictEqual((await llamarR({ method: "POST", body: { accion: "pedida", id_parte: "p1" } })).status, 400, "sin ningún dato del cliente");
  assert.strictEqual((await llamarR({ method: "POST", body: { accion: "pedida", id_parte: "p0", numero_cliente: "77" } })).status, 200, "sin teléfono, con N° de cliente");
  assert.strictEqual((await llamarR({ method: "POST", body: { accion: "otra" } })).status, 400);
  const ok = await llamarR({ method: "POST", body: { accion: "pedida", id_parte: "p1", numero_cliente: "1203", cliente: "Panadería", telefono: "+54 9 341 555-1111", por: "otro" } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.data.registro.telefono, "3415551111");
  assert.strictEqual(ok.data.registro.por, "Juan Pérez", "el nombre sale de la sesión, no del pedido");
  const lista = (await llamarR({ method: "GET", query: {} })).data;
  assert.strictEqual(lista.length, 2);
});

test("campaña de registro: fecha límite, propuesta de llaves sin dueño, aprobación del administrador y conciliación marcada", async () => {
  const campana = require("../lib/campana-llaves");
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12, clave } = await preparar();
  const adm = (req) => llamar(llaves.manejarAdmin, req, SAT, gh);
  // Padrón: un vecino con su tag; estación: ese tag + 2 que nadie registró (uno ya decidido por SAT).
  await llamar(llaves.manejarPublico, { method: "POST", body: { edificio: m12, nombre: "Ana Pérez", telefono: "341 555 1234", relacion: "titular", tipo: "vivienda", piso: "4", unidad: "B", llaves: [{ tipo: "tag", tag: "069:02561" }], acepta: true } }, gh);
  await adm({ method: "POST", body: { accion: "guardar_conciliacion", edificio: m12, archivo: "estacion.xlsx", filas: [
    { tag: "69:2561", usuario: "125", nombre: "ANA PEREZ" },
    { tag: "100:00001", usuario: "7", nombre: "VIEJO INQUILINO", piso: "2", depto: "A" },
    { tag: "100:00002", usuario: "8", nombre: "ENCARGADO" },
    { tag: "100:00003", usuario: "9", nombre: "YA DECIDIDO" },
  ] } });
  await adm({ method: "POST", body: { accion: "decision_conciliacion", edificio: m12, indices: [3], decision: "mantener" } });

  // Sin campaña: no se puede armar la propuesta. Fecha inválida o pasada: rechazada.
  assert.strictEqual((await adm({ method: "POST", body: { accion: "campana_propuesta", edificio: m12 } })).status, 409);
  assert.strictEqual((await adm({ method: "POST", body: { accion: "campana_iniciar", edificio: m12, limite: "2020-01-01" } })).status, 400);
  const limite = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  const ini = await adm({ method: "POST", body: { accion: "campana_iniciar", edificio: m12, limite } });
  assert.strictEqual(ini.status, 200);
  assert.strictEqual(ini.data.avisados, 1, "le avisa al administrador");
  assert.ok(enviados.some((m) => m.tipo === "campana_admin" && m.datos.etapa === "inicio" && m.datos.para === "cp@admin.com"));
  assert.strictEqual((await adm({ method: "POST", body: { accion: "campana_iniciar", edificio: m12, limite } })).status, 409, "no hay dos campañas a la vez");
  // El formulario público muestra la fecha límite.
  llaves._reiniciarTopes();
  const pub = await llamar(llaves.manejarPublico, { method: "GET", query: { e: m12 } }, gh);
  assert.strictEqual(pub.data.limite, limite);
  // Avance (SAT y portal): 1 de 3 llaves vivas de la estación con dueño.
  const est = await adm({ method: "GET", query: { edificio: m12, campana: "1" } });
  assert.deepStrictEqual([est.data.progreso.estacion.total, est.data.progreso.estacion.con_dueno, est.data.sin_dueno], [4, 1, 2]);
  const { pase } = (await login(gh, "cp@admin.com", clave)).data;
  const h = { "x-consorcio": pase };
  const vista = (await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: { que: "edificio", e: m12 } }, gh)).data.campana;
  assert.strictEqual(vista.estado, "activa");
  assert.ok(vista.link_registro.includes(m12));
  const inicio = (await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: {} }, gh)).data;
  assert.strictEqual(inicio.edificios[0].campana.estado, "activa");

  // Cron: 7 días antes, recordatorio (una sola vez).
  const enSieteDias = Date.parse(`${limite}T12:00:00-03:00`) - 6 * 864e5;
  await campana.chequearCampanas(gh, enSieteDias);
  await campana.chequearCampanas(gh, enSieteDias + 3600e3);
  assert.strictEqual(enviados.filter((m) => m.datos && m.datos.etapa === "recordatorio").length, 1);
  // Cron: al vencer arma la propuesta solo con las llaves sin dueño y sin decidir.
  await campana.chequearCampanas(gh, Date.parse(`${limite}T23:59:59-03:00`) + 3600e3);
  const rev = (await llamar(consorcio.manejarPortal, { method: "GET", headers: h, query: { que: "edificio", e: m12 } }, gh)).data.campana;
  assert.strictEqual(rev.estado, "en_revision");
  assert.deepStrictEqual(rev.propuesta.filas.map((f) => f.tag).sort(), ["100:00001", "100:00002"]);
  assert.ok(enviados.some((m) => m.datos && m.datos.etapa === "revision" && m.datos.cantidad === 2));
  // El administrador tiene que decidir todas; otro administrador no puede responder.
  const [viejo, encargado] = ["100:00001", "100:00002"].map((t) => rev.propuesta.filas.find((f) => f.tag === t).k);
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "campana_responder", edificio: m12, bajas: [viejo] } }, gh)).status, 409);
  const ok = await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "campana_responder", edificio: m12, bajas: [viejo], conservar: [{ k: encargado, motivo: "Es del encargado" }] } }, gh);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual((await llamar(consorcio.manejarPortal, { method: "POST", headers: h, body: { accion: "campana_responder", edificio: m12, bajas: [viejo, encargado] } }, gh)).status, 409, "no se responde dos veces");
  // Conciliación: la aprobada queda «Dar de baja»; la conservada, «Mantener» con el motivo.
  const conc = JSON.parse(gh.store[`registro-llaves/${m12}.conciliacion.json`].t);
  assert.deepStrictEqual(conc.filas.map((f) => f.decision), ["", "dar_de_baja", "mantener", "mantener"]);
  assert.match(conc.filas[2].nota, /encargado/);
  assert.ok(enviados.some((m) => m.tipo === "campana_sat" && m.datos.etapa === "aprobada" && m.datos.bajas === 1));
  // SAT cierra la campaña: el formulario ya no muestra fecha.
  assert.strictEqual((await adm({ method: "POST", body: { accion: "campana_cerrar", edificio: m12 } })).status, 200);
  llaves._reiniciarTopes();
  assert.strictEqual((await llamar(llaves.manejarPublico, { method: "GET", query: { e: m12 } }, gh)).data.limite, undefined);
});

test("campaña: si vence sin Excel de la estación, avisa a SAT una sola vez", async () => {
  const campana = require("../lib/campana-llaves");
  const path = require("path");
  const enviados = [];
  process.env.SERVICIOS_API_TOKEN = process.env.SERVICIOS_API_TOKEN || "token-de-prueba";
  require.cache[path.join(__dirname, "..", "api", "enviar-mail.js")] = { id: "x", loaded: true, exports: async (req, res) => { enviados.push(req.body); res.status(200).json({ ok: true }); } };
  const { gh, m12 } = await preparar();
  const limite = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  await llamar(llaves.manejarAdmin, { method: "POST", body: { accion: "campana_iniciar", edificio: m12, limite, avisar: false } }, SAT, gh);
  const despues = Date.parse(`${limite}T23:59:59-03:00`) + 864e5;
  await campana.chequearCampanas(gh, despues);
  await campana.chequearCampanas(gh, despues + 864e5);
  assert.strictEqual(enviados.filter((m) => m.tipo === "campana_sat" && m.datos.etapa === "vencida_sin_estacion").length, 1);
  assert.strictEqual(enviados.filter((m) => m.tipo === "campana_admin").length, 0, "avisar: false no manda mail");
});

test("captcha: sin claves no se pide; con claves se verifica con Cloudflare y si no responde se deja pasar", async () => {
  const { gh, m12 } = await preparar();
  const cuerpo = { edificio: m12, nombre: "Ana Pérez", telefono: "341 555 1234", relacion: "titular", tipo: "vivienda", piso: "4", unidad: "B", llaves: [{ tipo: "tag", tag: "069:02561" }], acepta: true };
  assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: cuerpo }, gh)).status, 200);
  const fetchOriginal = global.fetch;
  process.env.TURNSTILE_SITE_KEY = "0x4AAA"; process.env.TURNSTILE_SECRET_KEY = "0x4BBB";
  const pedidos = [];
  let respuesta = { success: false };
  global.fetch = async (url, opt) => { pedidos.push({ url: String(url), body: String(opt && opt.body) }); if (respuesta === "caido") throw new Error("timeout"); return { ok: true, json: async () => respuesta }; };
  try {
    llaves._reiniciarTopes();
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "GET", query: { e: m12 } }, gh)).data.captcha, "0x4AAA");
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: cuerpo }, gh)).status, 400, "sin token");
    const malo = await llamar(llaves.manejarPublico, { method: "POST", body: { ...cuerpo, captcha: "token-malo" } }, gh);
    assert.strictEqual(malo.status, 400);
    assert.strictEqual(malo.data.captcha, true);
    assert.ok(pedidos[0].url.includes("challenges.cloudflare.com") && pedidos[0].body.includes("secret=0x4BBB") && pedidos[0].body.includes("response=token-malo"));
    respuesta = { success: true };
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: { ...cuerpo, captcha: "token-bueno" } }, gh)).status, 200);
    respuesta = "caido";
    llaves._reiniciarTopes();
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: { ...cuerpo, nombre: "Otro Vecino", piso: "5", captcha: "x" } }, gh)).status, 200, "Cloudflare caído: pasa");
    // Clave secreta mal cargada en Vercel: no se traba a los vecinos.
    respuesta = { success: false, "error-codes": ["invalid-input-secret"] };
    llaves._reiniciarTopes();
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: { ...cuerpo, nombre: "Tercer Vecino", piso: "6", captcha: "x" } }, gh)).status, 200, "clave mal configurada: pasa");
    respuesta = { success: false, "error-codes": ["invalid-input-response"] };
    llaves._reiniciarTopes();
    assert.strictEqual((await llamar(llaves.manejarPublico, { method: "POST", body: { ...cuerpo, nombre: "Cuarto Vecino", piso: "7", captcha: "x" } }, gh)).status, 400, "token inválido: no pasa");
  } finally {
    global.fetch = fetchOriginal;
    delete process.env.TURNSTILE_SITE_KEY; delete process.env.TURNSTILE_SECRET_KEY;
  }
});
