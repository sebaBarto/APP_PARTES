const test = require("node:test");
const assert = require("node:assert");
process.env.RESEND_API_KEY = "re_prueba";
const RB = require("../lib/rebotes.js");
const ID = (n) => `37e4414c-5e25-4dbc-a071-43552a4bd53${n}`;
function repo(inicial) {
  const r = { data: inicial || null, v: 0, escrituras: 0, choques: 0, leer: async () => ({ data: r.data ? JSON.parse(JSON.stringify(r.data)) : null, sha: String(r.v) }),
    escribir: async (_, d, sha) => { if (r.choques-- > 0 || sha !== String(r.v)) return { ok: false, status: 409 }; r.data = JSON.parse(JSON.stringify(d)); r.v++; r.escrituras++; return { ok: true, status: 200 }; } };
  return r;
}
const resend = (estados) => { global.fetch = async (u) => { const id = String(u).split("/").pop(), e = estados[id]; return e === 401 ? new Response("{}", { status: 401 }) : new Response(JSON.stringify({ id, to: ["x@x.com"], last_event: e || "sent" })); }; };

test("rebotes: la APP ve el rebote, queda anotado y no se repite el aviso", async () => {
  const gh = repo(); gh.choques = 1;
  await RB.anotarEnvio({ id: ID(1), mail: "Malo@Gmail.com", cliente: "Kiosco", tecnico: "Juan", parte: "45" }, gh);
  assert.strictEqual(gh.data.pendientes.length, 1);
  resend({ [ID(1)]: "sent" }); assert.deepStrictEqual(await RB.estadoParaApp(ID(1), gh), { estado: "pendiente" });
  resend({ [ID(1)]: "bounced" }); assert.deepStrictEqual(await RB.estadoParaApp(ID(1), gh), { estado: "rebotado" });
  assert.deepStrictEqual(gh.data.pendientes, []); assert.ok(gh.data.rebotados["malo@gmail.com"]);
  const n = gh.escrituras; await RB.estadoParaApp(ID(1), gh); assert.strictEqual(gh.escrituras, n, "no se vuelve a escribir");
  const avisos = []; await RB.revisarPendientes({ gh, pausa: 0, ahora: Date.now() + 600e3, push: async (...a) => avisos.push(a) }); assert.strictEqual(avisos.length, 0);
  assert.strictEqual(RB.mailVigente("MALO@gmail.com", gh.data.rebotados), "");
  await RB.anotarEnvio({ id: ID(2), mail: "bueno@gmail.com", cliente: "Kiosco", tecnico: "Juan", corrige: "malo@gmail.com" }, gh);
  assert.strictEqual(RB.mailVigente("Malo@gmail.com", gh.data.rebotados), "bueno@gmail.com");
  assert.strictEqual(RB.mailVigente("otro@gmail.com", gh.data.rebotados), "otro@gmail.com");
});

test("rebotes: con la APP cerrada avisa la revisión, una sola vez y solo a ese técnico", async () => {
  const gh = repo();
  for (const [n, mail, tecnico] of [[1, "a@x.com", "Juan"], [2, "b@x.com", "Ana"], [3, "c@x.com", "Ana"]]) await RB.anotarEnvio({ id: ID(n), mail, cliente: "C" + n, tecnico }, gh);
  resend({ [ID(1)]: "bounced", [ID(2)]: "delivered", [ID(3)]: "failed" });
  const avisos = [], push = async (a, b) => avisos.push([a, b.cuerpo]);
  await RB.revisarPendientes({ gh, pausa: 0, push }); assert.strictEqual(avisos.length, 0, "recién mandado: lo mira la APP");
  const ahora = Date.now() + 600e3;
  await RB.revisarPendientes({ gh, pausa: 0, push, ahora }); await RB.revisarPendientes({ gh, pausa: 0, push, ahora });
  assert.strictEqual(avisos.length, 1); assert.deepStrictEqual(avisos[0][0], ["Juan"]); assert.match(avisos[0][1], /C1: a@x\.com/);
  assert.deepStrictEqual(gh.data.pendientes.map((p) => p.mail), ["c@x.com"]); assert.ok(!gh.data.rebotados["c@x.com"]);
});

test("rebotes: con una clave que solo envía no se rompe ni se marca nada", async () => {
  const gh = repo(); await RB.anotarEnvio({ id: ID(1), mail: "a@x.com", tecnico: "Juan" }, gh);
  resend({ [ID(1)]: 401 });
  assert.deepStrictEqual(await RB.estadoParaApp(ID(1), gh), { estado: "sin_permiso" });
  assert.strictEqual((await RB.revisarPendientes({ gh, pausa: 0, ahora: Date.now() + 600e3 })).sin_permiso, true);
  assert.deepStrictEqual(gh.data.rebotados, {});
  assert.deepStrictEqual(await RB.consultar("../domains"), { estado: "error" });
});
