// ¿Le llegó al cliente la copia del parte? Los mails al cliente salen por Resend, que
// registra si el servidor del destinatario los recibió o los rebotó.
//
//  - Al enviar, el mail queda anotado como «pendiente» (mails-seguimiento.json).
//  - La APP pregunta el estado durante los minutos siguientes y avisa en el momento.
//  - Si el técnico ya cerró la APP, la revisión de cada 10 minutos (cron-diario?solo=mails)
//    le manda la notificación.
//  - El mail que rebotó no se vuelve a sugerir; si se corrigió, se sugiere el nuevo.
//
// Consultar el estado necesita una clave de Resend con permiso «Full access»
// (RESEND_LECTURA_KEY o, si ya lo tiene, la misma RESEND_API_KEY). Con una clave que solo
// envía, todo sigue como siempre pero sin aviso de rebote.

const RUTA = "mails-seguimiento.json";
const DIAS = 3;
const ES_ID = /^[a-f0-9]{8}-[a-f0-9-]{27}$/i;
const clave = (m) => String(m || "").trim().toLowerCase();

const ESTADO = {
  delivered: "entregado", opened: "entregado", clicked: "entregado", complained: "entregado",
  bounced: "rebotado", suppressed: "rebotado", // «failed» no: puede ser un problema de la cuenta, no de la casilla
};

// { estado: entregado | rebotado | pendiente | sin_permiso | error, mail }
async function consultar(id) {
  const llave = process.env.RESEND_LECTURA_KEY || process.env.RESEND_API_KEY;
  if (!llave || !ES_ID.test(String(id || ""))) return { estado: "error" };
  try {
    const r = await fetch(`https://api.resend.com/emails/${id}`, { headers: { Authorization: `Bearer ${llave}` } });
    if (r.status === 401 || r.status === 403) return { estado: "sin_permiso" };
    if (!r.ok) return { estado: "error" };
    const d = await r.json();
    return { estado: ESTADO[d.last_event] || "pendiente", mail: clave(Array.isArray(d.to) ? d.to[0] : d.to) };
  } catch (e) { return { estado: "error" }; }
}

const ghDatos = () => require("./tareas").ghDatos();
const normal = (d) => ({ pendientes: Array.isArray(d && d.pendientes) ? d.pendientes : [], rebotados: (d && d.rebotados && typeof d.rebotados === "object" && d.rebotados) || {} });

// cambiar(db) devuelve false si no hay nada que guardar.
async function modificar(cambiar, mensaje, gh = ghDatos()) {
  if (!gh) return null;
  for (let i = 0; i < 4; i++) {
    const { data, sha } = await gh.leer(RUTA, null);
    const db = normal(data);
    const res = cambiar(db);
    if (res === false) return db;
    const w = await gh.escribir(RUTA, db, sha, mensaje);
    if (w.ok) { cache = { t: Date.now(), rebotados: db.rebotados }; return db; }
    if (w.status !== 409 && w.status !== 422) throw new Error("No se pudo guardar el seguimiento de mails");
  }
  throw new Error("No se pudo guardar el seguimiento de mails");
}

function marcarRebotado(db, p) {
  const k = clave(p.mail);
  if (!k || db.rebotados[k]) return false;
  db.rebotados[k] = { cuando: new Date().toISOString(), cliente: p.cliente || "", correcto: "" };
  return true;
}

// Se llamó al mandar la copia al cliente. corrige = el mail que había rebotado.
function anotarEnvio({ id, mail, cliente, tecnico, parte, corrige }, gh) {
  if (!ES_ID.test(String(id || ""))) return Promise.resolve(null);
  return modificar((db) => {
    const limite = Date.now() - DIAS * 864e5;
    db.pendientes = db.pendientes.filter((p) => p.t > limite && p.id !== id).slice(-200);
    db.pendientes.push({ id, mail: clave(mail), cliente: String(cliente || "").slice(0, 120), tecnico: String(tecnico || "").slice(0, 80), parte: String(parte || "").slice(0, 40), t: Date.now() });
    const k = clave(corrige);
    if (k && k !== clave(mail)) db.rebotados[k] = { cuando: new Date().toISOString(), cliente: String(cliente || "").slice(0, 120), ...(db.rebotados[k] || {}), correcto: clave(mail) };
    // Si alguien lo volvió a usar a propósito, se le da otra oportunidad.
    delete db.rebotados[clave(mail)];
  }, "Mail al cliente en seguimiento", gh);
}

// Lo pregunta la APP. Si rebotó queda anotado, y ya no hace falta la notificación.
async function estadoParaApp(id, gh) {
  const r = await consultar(id);
  if (r.estado === "rebotado") {
    try {
      await modificar((db) => {
        const p = db.pendientes.find((x) => x.id === id);
        const antes = db.pendientes.length;
        db.pendientes = db.pendientes.filter((x) => x.id !== id);
        const nuevo = p ? marcarRebotado(db, p) : false;
        return nuevo || db.pendientes.length !== antes ? undefined : false;
      }, "Mail de cliente rebotado", gh);
    } catch (e) { console.error("[rebotes]", e.message); }
  }
  return { estado: r.estado };
}

// Cada 10 minutos: los que la APP no llegó a ver.
async function revisarPendientes({ push, gh = ghDatos(), pausa = 300, ahora = Date.now() }) {
  if (!gh) return { revisados: 0 };
  const db = normal((await gh.leer(RUTA, null)).data);
  // Los de hace menos de 3 minutos los está mirando la APP del técnico.
  const mirar = db.pendientes.filter((p) => ahora - p.t > 3 * 60e3 && ahora - p.t < DIAS * 864e5).slice(-15);
  const entregados = new Set(), rebotes = [];
  for (const p of mirar) {
    const { estado } = await consultar(p.id);
    if (estado === "sin_permiso") return { revisados: 0, sin_permiso: true };
    if (estado === "entregado") entregados.add(p.id);
    if (estado === "rebotado") rebotes.push(p);
    if (pausa) await new Promise((r) => setTimeout(r, pausa));
  }
  if (!entregados.size && !rebotes.length) return { revisados: mirar.length, rebotados: 0 };
  let avisar = [];
  await modificar((d) => {
    avisar = rebotes.filter((p) => d.pendientes.some((x) => x.id === p.id)); // si la APP ya avisó, no se repite
    avisar.forEach((p) => marcarRebotado(d, p));
    d.pendientes = d.pendientes.filter((x) => !entregados.has(x.id) && !rebotes.some((p) => p.id === x.id));
  }, "Revisión de mails a clientes", gh);
  for (const p of avisar) {
    if (!p.tecnico || !push) continue;
    try { await push([p.tecnico], { titulo: "Rebotó el mail de un cliente", cuerpo: `${p.cliente}: ${p.mail} no existe o no recibe mails. Abrí la APP para corregirlo y reenviarle el parte.`, url: "/", importante: true }); } catch (e) { console.error("[rebotes] push:", e.message); }
  }
  return { revisados: mirar.length, rebotados: avisar.length };
}

let cache = { t: 0, rebotados: {} };
// Para el historial: { "malo@x.com": "bueno@x.com" | "" }. Si no se puede leer, no se corrige nada.
async function correcciones(gh = ghDatos()) {
  if (gh && Date.now() - cache.t > 60e3) {
    try { cache = { t: Date.now(), rebotados: normal((await gh.leer(RUTA, null)).data).rebotados }; } catch (e) { cache.t = Date.now() - 45e3; }
  }
  return cache.rebotados;
}
function mailVigente(mail, rebotados) {
  let m = String(mail || "").trim();
  for (let i = 0; i < 5 && m && rebotados[clave(m)]; i++) m = rebotados[clave(m)].correcto || "";
  return m && rebotados[clave(m)] ? "" : m;
}

module.exports = { RUTA, consultar, anotarEnvio, estadoParaApp, revisarPendientes, correcciones, mailVigente };
