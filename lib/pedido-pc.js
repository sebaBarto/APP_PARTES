// PEDIDOS A LA PC DE LA OFICINA (botón «Guardar servicios en la APP» del panel).
//
// El panel deja un pedido; el programita de la PC (herramientas/autocompletar-sat.ahk) pregunta
// cada 30 segundos con su llave, lo toma, hace F7 (exportar pendientes a la APP) y «Guardar
// Automático» en el calendario del sistema SAT, y avisa cómo le fue.
// Se guarda en el repo de datos, en un solo archivo: pedido-pc.json
//   { pendiente: { id, accion, por, creado, tomado? } | null, ultimo: { ...pendiente, terminado, ok, mensaje } | null }
const crypto = require("crypto");

const RUTA = "pedido-pc.json";
const ACCIONES = { guardar_app: "Guardar servicios en la APP" };
// Un pedido que la PC no tomó en este tiempo se descarta (PC apagada): que no se ejecute horas después.
const VENCE_SIN_TOMAR_MS = 10 * 60 * 1000;
// Si la PC lo tomó pero nunca avisó el resultado, se libera para poder pedirlo de nuevo.
const VENCE_TOMADO_MS = 5 * 60 * 1000;

const vacio = () => ({ pendiente: null, ultimo: null });
function normalizar(d) {
  const x = d && typeof d === "object" ? d : {};
  return { pendiente: x.pendiente || null, ultimo: x.ultimo || null };
}
const ms = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : 0; };

// Saca el pendiente si ya venció (devuelve true si cambió algo).
function limpiarVencido(db, ahora) {
  const p = db.pendiente;
  if (!p) return false;
  const vencido = p.tomado ? ahora - ms(p.tomado) > VENCE_TOMADO_MS : ahora - ms(p.creado) > VENCE_SIN_TOMAR_MS;
  if (!vencido) return false;
  db.ultimo = { ...p, terminado: new Date(ahora).toISOString(), ok: false, mensaje: p.tomado ? "La PC lo empezó pero no avisó cómo terminó." : "La PC de la oficina no lo tomó (¿apagada, bloqueada o sin el programa abierto?)." };
  db.pendiente = null;
  return true;
}

// Panel: pedir. Si ya hay uno en curso, se devuelve ese (no se duplica).
function pedir(db, accion, por, ahora) {
  if (!ACCIONES[accion]) { const e = new Error("Acción desconocida"); e.status = 400; throw e; }
  limpiarVencido(db, ahora);
  if (db.pendiente) return { db, pedido: db.pendiente, nuevo: false };
  db.pendiente = { id: crypto.randomBytes(6).toString("hex"), accion, por: por || "Oficina", creado: new Date(ahora).toISOString() };
  return { db, pedido: db.pendiente, nuevo: true };
}

// PC: ¿hay algo para hacer? Lo marca como tomado (una sola vez).
function tomar(db, ahora) {
  const cambio = limpiarVencido(db, ahora);
  const p = db.pendiente;
  if (!p || p.tomado) return { db, pedido: null, cambio };
  p.tomado = new Date(ahora).toISOString();
  return { db, pedido: p, cambio: true };
}

// PC: cómo terminó.
function terminar(db, { id, ok, mensaje }, ahora) {
  const p = db.pendiente;
  if (!p || p.id !== id) return { db, aceptado: false };
  db.ultimo = { ...p, terminado: new Date(ahora).toISOString(), ok: !!ok, mensaje: String(mensaje || "").slice(0, 300) };
  db.pendiente = null;
  return { db, aceptado: true };
}

// Para el panel: qué mostrar.
function estado(db, ahora) {
  const d = normalizar(JSON.parse(JSON.stringify(db || vacio())));
  limpiarVencido(d, ahora);
  return d;
}

// Lee, aplica y escribe con reintento si otro escribió en el medio.
async function conArchivo(gh, fn, mensaje) {
  for (let intento = 0; intento < 4; intento++) {
    const { data, sha } = await gh.leer(RUTA, null);
    const db = normalizar(data);
    const r = fn(db);
    if (r && r.sinEscribir) return r;
    const w = await gh.escribir(RUTA, db, sha, mensaje);
    if (w.ok) return r;
    if (w.status !== 409 && w.status !== 422) break;
  }
  const e = new Error("No se pudo guardar el pedido. Probá de nuevo."); e.status = 502; throw e;
}

module.exports = { RUTA, ACCIONES, VENCE_SIN_TOMAR_MS, VENCE_TOMADO_MS, vacio, normalizar, limpiarVencido, pedir, tomar, terminar, estado, conArchivo };
