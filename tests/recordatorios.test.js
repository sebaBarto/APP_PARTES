const test = require("node:test");
const assert = require("node:assert");

process.env.RECORDATORIOS_SECRET = "clave-de-prueba";
const R = require("../lib/recordatorios");

const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123def456", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
function ghFalso() {
  const archivos = {};
  return {
    archivos,
    leer: async (r, d) => (archivos[r] ? JSON.parse(JSON.stringify(archivos[r])) : { data: d, sha: null }),
    escribir: async (r, data, sha) => { archivos[r] = { data, sha: String(Number(sha || 0) + 1) }; return { ok: true }; },
  };
}

test("Recordar más tarde: solo se aceptan avisos firmados por el servidor", () => {
  const t = R.firmar({ titulo: "📅 Seguro de la Partner", cuerpo: "vence en 3 día(s)", url: "/" });
  assert.strictEqual(R.verificar(t).titulo, "📅 Seguro de la Partner");
  // Cambiar el contenido rompe la firma
  const [datos, firma] = t.split(".");
  const otro = Buffer.from(JSON.stringify({ titulo: "Aviso inventado", cuerpo: "spam", ts: Date.now() })).toString("base64url");
  assert.strictEqual(R.verificar(`${otro}.${firma}`), null);
  assert.strictEqual(R.verificar("cualquier cosa"), null);
  // Una firma de hace más de 7 días ya no sirve
  assert.strictEqual(R.verificar(t, Date.now() + 8 * 864e5), null);
  assert.ok(datos.length > 10);
});

test("Recordar más tarde: se guarda y se manda cuando pasa la hora (y se puede volver a posponer)", async () => {
  const gh = ghFalso();
  const ahora = Date.now();
  const token = R.firmar({ titulo: "💳 Débitos Banco", cuerpo: "Hoy finaliza el período", url: "/", importante: true }, ahora);
  assert.strictEqual((await R.posponer({ gh, token, sub: { endpoint: "http://malo" }, ahora })).status, 400, "suscripción inválida");
  assert.strictEqual((await R.posponer({ gh, token: "falso.falso", sub: SUB, ahora })).status, 400, "firma inválida");
  const r = await R.posponer({ gh, token, sub: SUB, minutos: 60, ahora });
  assert.ok(r.ok);
  // Tocar dos veces no duplica
  await R.posponer({ gh, token, sub: SUB, minutos: 60, ahora });
  assert.strictEqual(gh.archivos[R.RUTA].data.length, 1);
  const mandados = [];
  const enviar = async (sub, payload) => { mandados.push({ sub, payload: JSON.parse(payload) }); };
  // Antes de la hora: nada
  assert.strictEqual((await R.enviarVencidos({ gh, enviar, ahora: ahora + 30 * 60e3 })).enviados, 0);
  // Pasada la hora: se manda, con el botón para volver a posponer, y sale de la lista
  const e = await R.enviarVencidos({ gh, enviar, ahora: ahora + 61 * 60e3 });
  assert.strictEqual(e.enviados, 1);
  assert.strictEqual(mandados[0].sub.endpoint, SUB.endpoint);
  assert.match(mandados[0].payload.titulo, /^⏰ 💳 Débitos Banco/);
  assert.ok(R.verificar(mandados[0].payload.posponer), "se puede volver a posponer");
  assert.strictEqual(gh.archivos[R.RUTA].data.length, 0);
  // Si el celular ya no existe (410), igual sale de la lista
  await R.posponer({ gh, token, sub: SUB, minutos: 5, ahora });
  await R.enviarVencidos({ gh, enviar: async () => { const err = new Error("gone"); err.statusCode = 410; throw err; }, ahora: ahora + 10 * 60e3 });
  assert.strictEqual(gh.archivos[R.RUTA].data.length, 0);
});

test("Recordar más tarde: si lo piden varios a la vez se manda una sola vez", async () => {
  const gh = ghFalso(), ahora = Date.now(), mandados = [];
  // Guardado con control de versión, como GitHub: si otro escribió antes, 409.
  const guardar = gh.escribir;
  gh.leer = async (r, d) => { await new Promise((ok) => setImmediate(ok)); return gh.archivos[r] ? JSON.parse(JSON.stringify(gh.archivos[r])) : { data: d, sha: null }; };
  gh.escribir = async (r, data, sha) => { await new Promise((ok) => setImmediate(ok)); const a = gh.archivos[r]; if (a && a.sha !== sha) return { ok: false, status: 409 }; return guardar(r, data, sha); };
  await R.posponer({ gh, token: R.firmar({ titulo: "Seguro", cuerpo: "vence hoy", url: "/" }, ahora), sub: SUB, minutos: 60, ahora });
  const r = await Promise.all([1, 2, 3, 4].map(() => R.enviarVencidos({ gh, enviar: async (s, p) => { mandados.push(p); }, ahora: ahora + 61 * 60e3 })));
  assert.strictEqual(mandados.length, 1);
  assert.strictEqual(r.reduce((n, x) => n + x.enviados, 0), 1);
});

test("Recordar más tarde: una falla pasajera se reintenta (hasta 3 veces) y si no se pudo guardar no se manda", async () => {
  const gh = ghFalso(), ahora = Date.now(), min = (n) => ahora + n * 60e3;
  await R.posponer({ gh, token: R.firmar({ titulo: "Seguro", cuerpo: "vence hoy", url: "/" }, ahora), sub: SUB, minutos: 60, ahora });
  const falla = async () => { const e = new Error("caído"); e.statusCode = 503; throw e; };
  await R.enviarVencidos({ gh, enviar: falla, ahora: min(61) });
  assert.strictEqual(gh.archivos[R.RUTA].data.length, 1, "queda para reintentar");
  await R.enviarVencidos({ gh, enviar: falla, ahora: min(67) });
  await R.enviarVencidos({ gh, enviar: falla, ahora: min(73) });
  assert.strictEqual(gh.archivos[R.RUTA].data.length, 0, "a la tercera se deja");
  await R.posponer({ gh, token: R.firmar({ titulo: "Otro", cuerpo: "x", url: "/" }, ahora), sub: SUB, minutos: 60, ahora });
  let n = 0; const sano = gh.escribir; gh.escribir = async () => ({ ok: false, status: 500 });
  await R.enviarVencidos({ gh, enviar: async () => { n++; }, ahora: min(61) });
  assert.strictEqual(n, 0); gh.escribir = sano; assert.strictEqual(gh.archivos[R.RUTA].data.length, 1);
});
