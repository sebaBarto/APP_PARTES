// AUTOCOMPLETAR EL SISTEMA SAT (programa de la oficina) desde los partes de la APP.
//
// Un programita en la PC (herramientas/autocompletar-sat.ahk) lee qué servicio está abierto
// en el sistema SAT, le pide a la APP los datos del parte y llena la ficha. Para eso usa una
// LLAVE propia de esa PC, que se genera en el panel de admin:
//   - Sirve SOLO para leer partes «para el sistema» y marcarlos como pasados (nada más de la API).
//   - No vence, pero se puede anular: al generar una nueva para la misma persona, la anterior deja
//     de servir (se guarda cuál es la vigente en el repo de datos, llaves-pc.json).
const crypto = require("crypto");

const RUTA_LLAVES = "llaves-pc.json";
// Quién puede usarlo (por ahora, solo Seba). Se puede cambiar con la variable AUTOCOMPLETAR_USUARIOS
// (nombres separados por coma, tal cual el usuario de la APP).
const USUARIOS_DEF = "Sebastian Bartolozzi";
const puedeAutocompletar = (nombre) => (process.env.AUTOCOMPLETAR_USUARIOS || USUARIOS_DEF).split(",").map((x) => x.trim().toLowerCase()).filter(Boolean).includes(String(nombre || "").trim().toLowerCase());

function secreto() { return process.env.SESION_SECRET || process.env.SERVICIOS_API_TOKEN || ""; }
function firmar(t) { return crypto.createHmac("sha256", "sat-llave-pc-v1:" + secreto()).update(t).digest("base64url"); }
function igualSeguro(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

function crearLlavePc(nombre, ahora) {
  if (!secreto() || !nombre) return null;
  const id = crypto.randomBytes(9).toString("base64url");
  const datos = Buffer.from(JSON.stringify({ n: nombre, id, c: ahora || Date.now() })).toString("base64url");
  return { id, llave: `p1.${datos}.${firmar(datos)}` };
}
function leerLlavePc(token) {
  const t = String(token || "").trim();
  if (!secreto() || !t.startsWith("p1.")) return null;
  const p = t.split(".");
  if (p.length !== 3 || !igualSeguro(p[2], firmar(p[1]))) return null;
  try { const d = JSON.parse(Buffer.from(p[1], "base64url").toString("utf-8")); return d && d.n && d.id ? { nombre: d.n, id: d.id } : null; } catch (e) { return null; }
}
// ¿Es la llave vigente de esa persona? (lista = contenido de llaves-pc.json)
const llaveVigente = (lista, l) => !!l && Array.isArray(lista) && lista.some((x) => x && x.id === l.id && x.nombre === l.nombre);

// ---------- datos del parte, listos para el sistema ----------
const soloDigitos = (s) => String(s == null ? "" : s).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
const num = (v) => { if (v == null || v === "") return null; const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : null; };
function fechaSistema(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(f || ""));
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const m2 = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(String(f || ""));
  return m2 ? `${m2[1].padStart(2, "0")}-${m2[2].padStart(2, "0")}-${m2[3]}` : "";
}
function minutosEntre(a, b) {
  const x = /^(\d{1,2}):(\d{2})/.exec(String(a || "")), y = /^(\d{1,2}):(\d{2})/.exec(String(b || ""));
  if (!x || !y) return null;
  let m = (+y[1] * 60 + +y[2]) - (+x[1] * 60 + +x[2]);
  if (m < 0) m += 24 * 60; // pasó la medianoche
  return m;
}
// ¿Se cobra? Si hay costo final, manda eso; si no, importe con descuento menor al 100%.
function conCargo(p) {
  const cf = num(p.costo_final), imp = num(p.importe), desc = num(p.descuento_pct);
  if (cf != null) return cf > 0;
  if (imp != null && imp > 0) return !(desc != null && desc >= 100);
  return false;
}
// Monto a cobrar: costo final (o importe menos descuento). Sin separador de miles: «45000» o «45000,50».
function montoSistema(p) {
  if (!conCargo(p)) return "";
  let m = num(p.costo_final);
  if (m == null) { const imp = num(p.importe), d = num(p.descuento_pct); if (imp != null) m = imp * (1 - (d && d > 0 ? Math.min(d, 100) / 100 : 0)); }
  if (m == null || !(m > 0)) return "";
  m = Math.round(m * 100) / 100;
  return Number.isInteger(m) ? String(m) : m.toFixed(2).replace(".", ",");
}
function paraSistema(p) {
  const min = minutosEntre(p.hora_entrada, p.hora_salida);
  return {
    id: p.id || p.id_parte || "",
    numero_servicio: String(p.numero_servicio || ""),
    numero_cliente: String(p.numero_cliente || ""),
    cliente: p.cliente || "",
    fecha: fechaSistema(p.fecha),
    hora_entrada: p.hora_entrada || "",
    hora_salida: p.hora_salida || "",
    horas: min == null ? "" : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`,
    horas_decimal: min == null ? "" : String(Math.round((min / 60) * 100) / 100).replace(".", ","),
    tecnicos: [p.tecnico, p.tecnico_segundo || p.tecnico2].map((x) => String(x || "").trim()).filter(Boolean),
    tarea: String(p.tarea || "").trim(),
    observaciones: String(p.observaciones || "").trim(),
    con_cargo: conCargo(p),
    monto: montoSistema(p),
    forma_pago: String(p.forma_pago || "").trim(),
    pasado: !!p.pasado_sistema_offline,
    _orden: `${p.fecha || ""} ${p.hora_entrada || ""}`,
  };
}
// Busca por número de servicio (exacto, sin ceros adelante) y, si no, por cliente.
function buscarParaSistema(partes, { numero_servicio, numero_cliente } = {}) {
  const ns = soloDigitos(numero_servicio), nc = soloDigitos(numero_cliente);
  const todos = (Array.isArray(partes) ? partes : []).map(paraSistema);
  let res = [];
  let por = "";
  if (ns) { res = todos.filter((p) => soloDigitos(p.numero_servicio) === ns); por = "servicio"; }
  if (!res.length && nc) { res = todos.filter((p) => soloDigitos(p.numero_cliente) === nc); por = "cliente"; }
  res.sort((a, b) => (a.pasado - b.pasado) || b._orden.localeCompare(a._orden));
  return { por: res.length ? por : "", partes: res.slice(0, 15).map(({ _orden, ...x }) => x) };
}
// Formato texto simple (clave=valor), fácil de leer desde el programita de la PC.
function comoTexto(r) {
  const lim = (v) => String(v == null ? "" : v).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n");
  const out = [`encontrados=${r.partes.length}`, `por=${r.por}`];
  r.partes.forEach((p) => {
    out.push("---");
    for (const [k, v] of Object.entries(p)) out.push(`${k}=${lim(Array.isArray(v) ? v.join("|") : typeof v === "boolean" ? (v ? "1" : "0") : v)}`);
  });
  return out.join("\n") + "\n";
}

module.exports = { montoSistema, RUTA_LLAVES, USUARIOS_DEF, puedeAutocompletar, crearLlavePc, leerLlavePc, llaveVigente, paraSistema, buscarParaSistema, comoTexto, fechaSistema, minutosEntre, conCargo };
