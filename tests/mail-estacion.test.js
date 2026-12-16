// Batería baja avisada por mail por la estación -> tarjetas en el tablero. Datos inventados.
const test = require("node:test");
const assert = require("node:assert");
const M = require("../lib/mail-estacion"), A = require("../lib/tareas-auto"), T = require("../lib/tareas");

const tabla = (filas) => `<table border=1><tr><th>FECHA</th><th><b>CSID</b></th><th>NOMBRE</th><th>DIRECCION</th><th>TELEFONO</th><th>TIPO<br>SERVICE</th></tr>${filas.map((f) => `<tr>${f.map((c) => `<td><p class=MsoNormal><span>${c}<o:p></o:p></span></p></td>`).join("")}</tr>`).join("")}</table>`;
const cita = (de, enviado, asunto) => `<div style='border-top:solid'><p class=MsoNormal><b>De:</b> ${de} &lt;${de}&gt; <br><b>Enviado el:</b> ${enviado}<br><b>Para:</b> x@sat365.com.ar<br><b>Asunto:</b> ${asunto}</p></div>`;
const service = (ab, nom, sello, enviado, nota, tipo = "BATERIA BAJA.") => ({ de: "thiesing@sat365.com.ar", asunto: `RV: SERVICE GENERADO PARA THI - ${sello}`, fecha: "2026-12-16T12:07:40Z",
  html: `<html><head><style>p{}</style></head><body><p><b>${nota}</b></p>${cita("services@security24.com.ar", enviado, "SERVICE GENERADO PARA THI - " + sello)}<table><tr><td><img></td><td><h3>Solicitud de Servicio</h3></td></tr></table>${tabla([["2026-12-16 00:00:00", ab, nom, "CALLE EJEMPLO 1879 1&ordm;.", "4000000", tipo]])}<p>*** POR FAVOR NO RESPONDER ***</p></body></html>` });
const TXT = (ab, nom, dia) => `DE LA CUENTA: ${ab} - ${nom}. DE PASAJE EJEMPLO 1050. NOTIFICAMOS AVISO\r\n AUTOMATICO: BATERIA BAJA DEL DIA ${dia}.`;
const notif = (ab, nom, dia, hora) => ({ de: "operadores@security24.com.ar", asunto: "NOTIFICACION DE SECURITY 24 POR FALLA", fecha: hora, html: `<p>${TXT(ab, nom, dia)}</p>` });
const notifRv = (ab, nom, dia, enviado, nota) => ({ de: "thiesing@sat365.com.ar", asunto: "RV: NOTIFICACION DE SECURITY 24 POR FALLA", fecha: "2026-12-15T18:32:00Z", html: `<p>${nota}</p>${cita("operadores@security24.com.ar", enviado, "NOTIFICACION DE SECURITY 24 POR FALLA")}<p>${TXT(ab, nom, dia)}</p>` });
const AR = (s) => new Date(s + "-03:00").getTime();

test("mail de la estación: lee la tabla de «Service generado» reenviada, con la nota", () => {
  assert.deepStrictEqual(M.leerAvisos(service("318C", "PEREZ EJEMPLO.", "16/12/2026 02:04", "miércoles, 16 de diciembre de 2026 2:04", "BATERIA 07/2024")),
    [{ tipo: "service", abonado: "318C", nombre: "PEREZ EJEMPLO", direccion: "CALLE EJEMPLO 1879 1º", telefono: "4000000", ts: AR("2026-12-16T02:04:00"), exacta: true, nota: "BATERIA 07/2024" }]);
  // «BATERIA» sola no dice nada
  assert.strictEqual(M.leerAvisos(service("1", "X Y", "16/12/2026 02:04", "miércoles, 16 de diciembre de 2026 2:04", "BATERIA"))[0].nota, "");
});
test("mail de la estación: el aviso directo y su reenvío son el mismo", () => {
  const a = M.leerAvisos(notif("2068", "GOMEZ EJEMPLO", "15/12/2026", "2026-12-15T17:02:41Z"))[0], b = M.leerAvisos(notifRv("2068", "GOMEZ EJEMPLO", "15/12/2026", "martes, 15 de diciembre de 2026 14:02", "01/01/022 BATERIA"))[0];
  assert.strictEqual(a.ts, AR("2026-12-15T14:02:00")); assert.strictEqual(b.ts, a.ts);
  assert.deepStrictEqual([a.abonado, a.nombre, a.direccion, a.nota, b.nota], ["2068", "GOMEZ EJEMPLO", "PASAJE EJEMPLO 1050", "", "01/01/022 BATERIA"]);
  assert.strictEqual(M.leerAvisos(notifRv("2068", "G E", "15/12/2026", "martes, 15 de diciembre de 2026 2:02 p. m.", ""))[0].ts, a.ts);
});
test("mail de la estación: no confunde otros avisos, otros services ni otros remitentes", () => {
  const zona = { de: "thiesing@sat365.com.ar", asunto: "RV: ZONA SIN DESCRIPCION", fecha: "2026-12-15T18:35:00Z", html: `<p>08/2025 BATERIA</p>${cita("supervisores@security24.com.ar", "martes, 15 de diciembre de 2026 13:32", "ZONA SIN DESCRIPCION")}<p>Abonado S3-1274 EJEMPLO. Reportó alarma de robo en zona 16.</p>` };
  assert.deepStrictEqual(M.leerAvisos(zona), []);
  assert.deepStrictEqual(M.leerAvisos(service("9", "A B", "16/12/2026 02:04", "miércoles, 16 de diciembre de 2026 2:04", "", "FALTA DE TEST")), []);
  assert.deepStrictEqual(M.leerAvisos({ ...notif("1", "AB CD", "15/12/2026", "2026-12-15T17:02:00Z"), de: "alguien@security24.com.ar.ejemplo.com" }), []);
  assert.deepStrictEqual(M.leerAvisos({ de: "ventas@sat365.com.ar", asunto: "Parte", fecha: new Date(), texto: "El cliente llamó por batería baja" }), [], "un mail interno no es un aviso de la estación");
  const otro = M.leerAvisos({ de: "supervisores@security24.com.ar", asunto: "Novedad", fecha: "2026-12-15T17:02:00Z", texto: "El abonado 55 sigue con batería baja." });
  assert.strictEqual(otro[0].tipo, "otro"); assert.match(otro[0].extracto, /abonado 55/);
});

// ---------- tablero ----------
function ghFalso(a = {}) { let n = 0; const f = {}; Object.entries(a).forEach(([k, v]) => (f[k] = { t: JSON.stringify(v), sha: "s" + ++n }));
  return { f, leer: async (r, d) => (f[r] ? { data: JSON.parse(f[r].t), sha: f[r].sha } : { data: d }), escribir: async (r, x, sha) => { if (f[r] && f[r].sha !== sha) return { ok: false, status: 409 }; f[r] = { t: JSON.stringify(x), sha: "s" + ++n }; return { ok: true }; }, db: () => JSON.parse(f["tareas.json"].t) }; }
const TECS = [{ nombre: "Brenda", permisos: { admin: true } }, { nombre: "Sebastian Bartolozzi", permisos: { admin: true } }];
async function correr(gh, mails, extra = {}) {
  const avisos = []; A._reiniciar();
  const r = await A.revisarAutomaticas({ gh, forzar: true, soloRegla: "bateria", conMail: true, leerTecnicos: async () => TECS, push: async (a, x) => avisos.push({ a, ...x }), leerCasilla: async () => ({ avisos: mails.flatMap(M.leerAvisos), leidos: mails.length, estado: { validez: "1", uid: Date.now() } }), ...extra });
  return { r, avisos };
}
const tarjetas = (gh) => gh.db().tareas;
const directo = notif("2068", "GOMEZ EJEMPLO", "15/12/2026", "2026-12-15T17:02:41Z"), reenvio = notifRv("2068", "GOMEZ EJEMPLO", "15/12/2026", "martes, 15 de diciembre de 2026 14:02", "01/2022 BATERIA");

test("batería baja: crea la tarjeta en «Servicios Técnicos», asignada, con los datos", async () => {
  const gh = ghFalso(); const { r, avisos } = await correr(gh, [directo]);
  assert.strictEqual(r.nuevas, 1);
  const t = tarjetas(gh)[0], tb = gh.db().tableros.find((b) => b.id === t.tablero);
  assert.strictEqual(tb.nombre, "Servicios Técnicos"); assert.ok(tb.todos, "lo ve toda la oficina");
  assert.deepStrictEqual([t.titulo, t.estado, t.asignados], ["Batería baja: GOMEZ EJEMPLO", "pendiente", ["Sebastian Bartolozzi"]]);
  assert.match(t.desc, /Abonado: 2068\nDirección: PASAJE EJEMPLO 1050\nAvisos de la estación: 15\/12 14:02/);
  assert.ok(!t.nota); assert.deepStrictEqual(avisos[0].a, ["Sebastian Bartolozzi"]);
  assert.ok(gh.f["mail-estacion.json"]);
});
test("batería baja: los reenvíos no son REITERADO, solo suman la nota", async () => {
  const gh = ghFalso(); await correr(gh, [directo]); await correr(gh, [reenvio]); await correr(gh, [reenvio, directo]);
  assert.strictEqual(tarjetas(gh).length, 1); assert.ok(!tarjetas(gh)[0].nota); assert.match(tarjetas(gh)[0].desc, /Nota del reenvío: 01\/2022 BATERIA/);
});
test("batería baja: otro aviso del mismo abonado pega la tachuela REITERADO y sube la tarjeta", async () => {
  const gh = ghFalso(); await correr(gh, [directo, notif("77", "OTRO CLIENTE", "15/12/2026", "2026-12-15T19:00:00Z")]);
  const { avisos } = await correr(gh, [notif("2068", "GOMEZ EJEMPLO", "16/12/2026", "2026-12-16T13:30:00Z")]);
  let t = tarjetas(gh).find((x) => x.auto.abonado === "2068");
  assert.strictEqual(tarjetas(gh).length, 2); assert.deepStrictEqual([t.nota.texto, t.nota.por], ["REITERADO (2 avisos). Último: 16/12 10:30", "APP SAT"]);
  assert.ok(t.orden < tarjetas(gh).find((x) => x.auto.abonado === "77").orden); assert.match(avisos[0].titulo, /REITERADO/); assert.strictEqual(avisos.length, 1);
  // Una nota pegada por alguien no se pierde
  const db = gh.db(); db.tareas.find((x) => x.id === t.id).nota = { texto: "Llamar a la tarde", por: "Brenda", ts: 1 }; gh.f["tareas.json"].t = JSON.stringify(db);
  await correr(gh, [service("2068", "GOMEZ EJEMPLO", "17/12/2026 08:00", "jueves, 17 de diciembre de 2026 8:00", "")]);
  t = tarjetas(gh).find((x) => x.auto.abonado === "2068"); assert.strictEqual(t.nota.texto, "REITERADO (3 avisos). Último: 17/12 08:00 · Brenda: Llamar a la tarde");
});
test("batería baja: terminada y vuelve a avisar, va una tarjeta nueva; un aviso viejo no la abre", async () => {
  const gh = ghFalso(); await correr(gh, [directo]);
  const db = gh.db(); Object.assign(db.tareas[0], { estado: "terminada", terminada_ts: AR("2026-12-16T09:00:00") }); gh.f["tareas.json"].t = JSON.stringify(db);
  await correr(gh, [reenvio, notif("2068", "GOMEZ EJEMPLO", "15/12/2026", "2026-12-15T21:00:00Z")]); assert.strictEqual(tarjetas(gh).length, 1);
  await correr(gh, [notif("2068", "GOMEZ EJEMPLO", "20/12/2026", "2026-12-20T13:00:00Z")]);
  assert.deepStrictEqual(tarjetas(gh).map((t) => [t.estado, !!t.nota]), [["terminada", false], ["pendiente", false]]);
});
test("batería baja: usa un tablero «Servicios Tecnicos» que ya exista y la ficha del cliente", async () => {
  const gh = ghFalso({ "tareas.json": { tableros: [{ id: "t9", nombre: "SERVICIOS TECNICOS", tipo: "compartido", creador: "Brenda", miembros: ["Brenda", "Sebastian Bartolozzi"] }] } });
  const f = global.fetch; global.fetch = async () => new Response(JSON.stringify([{ numero_cliente: "60", nombre: "Gomez, Juan", numero_abonado: "2068" }, { numero_cliente: "61", nombre: "Otro", numero_abonado: "S3-2068" }]));
  try { await correr(gh, [directo], { backend: { url: "http://x", token: "" } }); } finally { global.fetch = f; }
  assert.strictEqual(tarjetas(gh)[0].tablero, "t9"); assert.deepStrictEqual(tarjetas(gh)[0].cliente, { numero: "60", nombre: "Gomez, Juan" });
});
test("batería baja: si no se pudo guardar, no se da por leído; sin clave avisa que falta", async () => {
  const gh = ghFalso(); const e = gh.escribir; gh.escribir = async (r, ...x) => (r === T.RUTA ? { ok: false, status: 500 } : e(r, ...x));
  assert.ok((await correr(gh, [directo])).r.error); assert.ok(!gh.f["mail-estacion.json"]);
  delete process.env.MAIL_ESTACION_CLAVE; assert.ok((await M.leerCasilla({})).sinConfigurar);
});
test("batería baja: si el reenvío dice REPETIDO pega la tachuela, también en tarjetas ya cargadas, y no insiste si la sacan", async () => {
  const gh = ghFalso(), con = (n) => service("318C", "PEREZ EJEMPLO", "16/12/2026 02:04", "miércoles, 16 de diciembre de 2026 2:04", n);
  await correr(gh, [con("REPETIDO")]);
  let t = tarjetas(gh)[0]; assert.strictEqual(t.nota.texto, "REITERADO. Último: 16/12 02:04");
  // La sacan: no vuelve
  let db = gh.db(); db.tareas[0].nota = null; gh.f["tareas.json"].t = JSON.stringify(db);
  await correr(gh, [con("REPETIDO")]); assert.ok(!tarjetas(gh)[0].nota);
  // Cargada antes de que existiera la marca: se pega en la próxima revisión aunque no haya mails nuevos
  db = gh.db(); delete db.tareas[0].auto.marcada; gh.f["tareas.json"].t = JSON.stringify(db);
  await correr(gh, []); assert.match(tarjetas(gh)[0].nota.texto, /^REITERADO/);
  // Y si la estación avisa de nuevo, pasa a decir la cantidad
  await correr(gh, [notif("318C", "PEREZ EJEMPLO", "17/12/2026", "2026-12-17T13:00:00Z")]); assert.match(tarjetas(gh)[0].nota.texto, /^REITERADO \(2 avisos\)/);
});
