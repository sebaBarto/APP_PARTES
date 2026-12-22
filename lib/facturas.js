// ============================================================
// FACTURAS DE MI SAT
//
// La oficina exporta cada factura en PDF («cliente 7117-factura 0003-00036623.pdf») a una
// carpeta y las sube desde admin.html → Portal de clientes → 🧾 Facturas.
//
//  - El PDF va al almacenamiento privado de Cloudflare (R2, bucket sat-archivos). Se usa la
//    ruta de archivos que el backend ya tiene publicada (/api/instalaciones/:id/fotos), con la
//    carpeta propia CARPETA y un nombre al azar de 32 letras: no hace falta publicar otro backend.
//  - El índice (de qué cliente es cada una, fecha, total) va al repo privado de datos, un
//    archivo por año de carga: mi-sat/facturas-AAAA.json. Se graba una vez por tanda.
//  - El cliente nunca recibe el nombre del archivo: pide la factura por id y se comprueba
//    en cada pedido que sea suya.
// ============================================================
const crypto = require("crypto");
const { util } = require("./registro-llaves");
const { mismaFactura, comprobante } = require("../facturas-utils");

const CARPETA = "misat-facturas";
const VISIBLES = 5; // el cliente ve solo las últimas 5 (las anteriores quedan guardadas y se ven en el panel)
const MAX_BYTES = 3 * 1024 * 1024; // Vercel corta los pedidos a los 4,5 MB (en base64 son 3 MB de PDF)
const anioAR = () => Number(new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 4));
const ruta = (anio) => `mi-sat/facturas-${anio}.json`;
const sinCero = (n) => String(n == null ? "" : n).trim().replace(/^0+/, "");
const esFecha = (f) => (/^\d{4}-\d{2}-\d{2}$/.test(String(f || "")) && !isNaN(Date.parse(f + "T12:00:00Z")) ? f : "");

function backend(camino, opciones = {}) {
  const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
  return fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${CARPETA}/fotos${camino}`, {
    ...opciones, headers: { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
  });
}

// Año actual y el anterior: lo que se ve en el portal y contra lo que se controlan repetidas.
async function leerTodas(gh) {
  const a = anioAR();
  const listas = await Promise.all([a, a - 1].map(async (anio) => { const { data, corrupto } = await gh.leer(ruta(anio), []); if (corrupto) throw new Error("El índice de facturas está dañado"); return Array.isArray(data) ? data : []; }));
  return listas.flat();
}
const orden = (a, b) => String(b.fecha || b.subida_en).localeCompare(String(a.fecha || a.subida_en)) || Number(b.numero) - Number(a.numero);

async function deCliente(gh, numero) {
  const n = sinCero(numero);
  if (!n) return [];
  return (await leerTodas(gh)).filter((f) => f.cliente === n).sort(orden).slice(0, VISIBLES)
    .map((f) => ({ id: f.id, letra: f.letra, comprobante: comprobante(f.punto, f.numero), fecha: f.fecha, vence: f.vence, total: f.total }));
}
async function pdfDeCliente(gh, numero, id) {
  const n = sinCero(numero);
  const f = n && (await leerTodas(gh)).find((x) => x.id === String(id || "") && x.cliente === n);
  if (!f) return null;
  const r = await backend("/" + f.archivo);
  if (!r.ok) throw new Error("El almacenamiento respondió " + r.status);
  return { nombre: `Factura-SAT-${f.letra ? f.letra + "-" : ""}${comprobante(f.punto, f.numero)}.pdf`, pdf: Buffer.from(await r.arrayBuffer()) };
}

// ---------- Panel ----------
async function subirPdf(base64) {
  const b64 = String(base64 || "").replace(/^data:[^;]+;base64,/, "");
  const buf = Buffer.from(b64, "base64");
  if (buf.length < 100 || buf.subarray(0, 5).toString("latin1") !== "%PDF-") return { error: "El archivo no es un PDF" };
  if (buf.length > MAX_BYTES) return { error: "El PDF pesa más de 3 MB" };
  const archivo = crypto.randomBytes(16).toString("hex") + ".pdf";
  const r = await backend("", { method: "POST", body: JSON.stringify({ nombre_archivo: archivo, base64: buf.toString("base64") }) });
  if (!r.ok) throw new Error("No se pudo guardar el PDF (" + r.status + ")");
  return { archivo };
}
async function registrar(gh, items, clientes, quien) {
  const base = new Set(clientes.map((c) => sinCero(c.numero_cliente)).filter(Boolean));
  const previas = await leerTodas(gh);
  const anio = anioAR();
  let nuevas = [], rechazadas = [];
  await util.modificar(gh, ruta(anio), [], (lista) => {
    nuevas = []; rechazadas = [];
    for (const x of (Array.isArray(items) ? items : []).slice(0, 200)) {
      const f = {
        id: "f" + crypto.randomBytes(8).toString("hex"), cliente: sinCero(String(x.cliente || "").replace(/\D/g, "")).slice(0, 7),
        letra: /^[ABCEM]$/.test(x.letra) ? x.letra : "", punto: sinCero(String(x.punto || "").replace(/\D/g, "")).slice(0, 5), numero: sinCero(String(x.numero || "").replace(/\D/g, "")).slice(0, 8),
        fecha: esFecha(x.fecha), vence: esFecha(x.vence), total: Number.isFinite(x.total) && x.total >= 0 ? Math.round(x.total * 100) / 100 : null,
        archivo: String(x.archivo || ""), subida_en: new Date().toISOString(), subida_por: quien,
      };
      const error = !/^[a-f0-9]{32}\.pdf$/.test(f.archivo) ? "Falta el PDF" : !f.numero ? "Falta el número de factura"
        : !base.has(f.cliente) ? "Ese número de cliente no está en la base"
        : [...previas, ...lista, ...nuevas].some((y) => mismaFactura(y, f)) ? "Ya estaba cargada" : "";
      if (error) rechazadas.push({ archivo: f.archivo, error }); else nuevas.push(f);
    }
    return nuevas.length ? [...lista, ...nuevas] : null;
  }, `Mi SAT: ${quien} cargó facturas`);
  // Los PDF que no quedaron en el índice no sirven: se borran.
  await Promise.all(rechazadas.filter((r) => /^[a-f0-9]{32}\.pdf$/.test(r.archivo) && ![...previas, ...nuevas].some((f) => f.archivo === r.archivo)).map((r) => backend(`/${r.archivo}/borrar`, { method: "POST" }).catch(() => {})));
  return { nuevas, rechazadas };
}
async function borrar(gh, id, quien) {
  const a = anioAR();
  for (const anio of [a, a - 1]) {
    let f = null;
    await util.modificar(gh, ruta(anio), [], (lista) => { f = lista.find((x) => x.id === id) || null; return f ? lista.filter((x) => x.id !== id) : null; }, `Mi SAT: ${quien} borró una factura`);
    if (f) { await backend(`/${f.archivo}/borrar`, { method: "POST" }).catch((e) => console.error("Mi SAT factura:", e.message)); return true; }
  }
  return false;
}
async function pdfAdmin(gh, id) {
  const f = (await leerTodas(gh)).find((x) => x.id === id);
  return f ? pdfDeCliente(gh, f.cliente, id) : null;
}
const paraAdmin = async (gh) => (await leerTodas(gh)).sort((a, b) => String(b.subida_en).localeCompare(String(a.subida_en))).map(({ archivo, ...f }) => ({ ...f, comprobante: comprobante(f.punto, f.numero) }));

module.exports = { deCliente, pdfDeCliente, subirPdf, registrar, borrar, pdfAdmin, paraAdmin };
