// Vencimientos de la oficina (matafuegos, seguros, habilitaciones,
// calibraciones, licencias...): lo que no es ni de un vehículo ni una
// credencial, que ya tienen su propio lugar. Acá se limpian los datos y se
// calcula en qué estado está cada uno; lo usan el servidor y el cron diario.
const texto = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const esFecha = (f) => /^\d{4}-\d{2}-\d{2}$/.test(String(f || "")) && !Number.isNaN(new Date(f + "T12:00:00").getTime());
// Se repite cada tantos meses (0 = no se repite, hasta 10 años) o cada tantos días (semanal, quincenal...).
const ABONOS = { mensual: 1, semestral: 6, anual: 12 };
const sinTildes = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Débitos automáticos: no tienen una fecha sino períodos de carga, uno por mes,
// con las fechas reales de cada mes (no todos los meses son los mismos días).
// Cada período: { desde: "aaaa-mm-dd", hasta: "aaaa-mm-dd" }.
const esDebito = (categoria) => /debito/.test(sinTildes(categoria));
const iso = (f) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
function limpiarPeriodos(lista) {
  const vistos = new Set();
  return (Array.isArray(lista) ? lista : [])
    .map((p) => (p && esFecha(p.desde) && esFecha(p.hasta) ? (p.hasta < p.desde ? { desde: p.hasta, hasta: p.desde } : { desde: p.desde, hasta: p.hasta }) : null))
    .filter((p) => p && !vistos.has(p.desde) && vistos.add(p.desde))
    .sort((x, y) => x.desde.localeCompare(y.desde))
    .slice(-36);
}
// Estado de un débito: «abierto» (se pueden cargar), «ultimo» (hoy es el último
// día), «antes» (empieza dentro del aviso), «lejos», o «falta» (no hay ningún
// período cargado para adelante: hay que cargar el del mes que viene).
function estadoDebito(item, hoy = new Date()) {
  const ps = limpiarPeriodos(item && item.debito && item.debito.periodos);
  if (!ps.length) return { nivel: "pronto", fase: "falta", dias: null, inicio: "", fin: "" };
  const h = iso(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()));
  const dias = (x, y) => Math.round((new Date(y + "T12:00:00") - new Date(x + "T12:00:00")) / 864e5);
  const actual = ps.find((q) => q.desde <= h && h <= q.hasta);
  if (actual) { const r = dias(h, actual.hasta); return { nivel: "pronto", fase: r === 0 ? "ultimo" : "abierto", dias: r, inicio: actual.desde, fin: actual.hasta }; }
  const prox = ps.find((q) => q.desde > h);
  if (!prox) { const ult = ps[ps.length - 1]; return { nivel: "pronto", fase: "falta", dias: null, inicio: "", fin: ult.hasta }; }
  const falta = dias(h, prox.desde), cerca = falta <= (Number(item.aviso_dias) || 0);
  return { nivel: cerca ? "pronto" : "ok", fase: cerca ? "antes" : "lejos", dias: falta, inicio: prox.desde, fin: prox.hasta };
}
function limpiarVencimiento(x, previo) {
  const v = x && typeof x === "object" ? x : {};
  const id = /^[a-z0-9]{6,20}$/.test(String(v.id || "")) ? String(v.id) : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const entero = (n, max) => { const x = Math.round(Number(n)); return Number.isFinite(x) && x > 0 && x <= max ? x : 0; };
  // Vencimiento de monitoreo: un cliente con abono mensual, semestral o anual (se repite solo).
  const abono = ABONOS[String(v.abono || "").toLowerCase()] ? String(v.abono).toLowerCase() : "";
  const cli = v.cliente && typeof v.cliente === "object" ? v.cliente : null;
  const cliente = cli && (texto(cli.numero, 30) || texto(cli.nombre, 120)) ? { numero: texto(cli.numero, 30), nombre: texto(cli.nombre, 120) } : null;
  let repetir = entero(v.repetir, 120);
  let repetirDias = entero(v.repetir_dias, 365);
  if (abono) { repetir = ABONOS[abono]; repetirDias = 0; } else if (repetirDias) repetir = 0;
  const categoria = texto(v.categoria, 40) || "Otro";
  const periodos = esDebito(categoria) && v.debito ? limpiarPeriodos(v.debito.periodos) : [];
  const debito = periodos.length ? { periodos } : null;
  if (debito) { repetir = 0; repetirDias = 0; }
  // Al débito se le guarda como fecha el inicio del período actual o del próximo (o el fin del último).
  let fecha = esFecha(v.fecha) ? v.fecha : "";
  if (debito) { const e = estadoDebito({ debito, aviso_dias: 0 }); fecha = e.inicio || e.fin || fecha; }
  return {
    id,
    nombre: texto(v.nombre, 100),
    categoria,
    fecha,
    aviso_dias: Math.min(365, Math.max(0, Math.round(Number(v.aviso_dias == null || v.aviso_dias === "" ? 30 : v.aviso_dias) || 0))),
    repetir,
    ...(repetirDias ? { repetir_dias: repetirDias } : {}),
    ...(cliente ? { cliente } : {}),
    ...(abono ? { abono } : {}),
    ...(debito ? { debito } : {}),
    // Varios responsables (a todos les llega el aviso). «responsable» queda con el primero, por compatibilidad.
    ...(() => {
      const lista = [...new Set((Array.isArray(v.responsables) ? v.responsables : [v.responsable]).map((n) => texto(n, 60)).filter(Boolean))].slice(0, 12);
      return { responsable: lista[0] || "", responsables: lista };
    })(),
    nota: texto(v.nota, 300),
    historial: Array.isArray(previo && previo.historial) ? previo.historial.slice(0, 20) : [],
  };
}
// Días que faltan (negativo: venció hace tantos días) y nivel:
// "vencido", "pronto" (dentro del aviso), "ok" o "sin" (sin fecha).
function estadoVencimiento(fecha, avisoDias, hoy = new Date()) {
  if (!esFecha(fecha)) return { nivel: "sin", dias: null };
  const h = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const [y, m, d] = fecha.split("-").map(Number);
  const dias = Math.round((new Date(y, m - 1, d) - h) / 864e5);
  return { dias, nivel: dias < 0 ? "vencido" : dias <= (Number(avisoDias) || 0) ? "pronto" : "ok" };
}
// Fecha + meses, sin pasarse de mes (31/01 + 1 mes = 28 o 29/02).
function sumarMeses(fecha, meses) {
  const [y, m, d] = fecha.split("-").map(Number);
  const base = new Date(y, m - 1 + meses, 1);
  const ultimo = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  base.setDate(Math.min(d, ultimo));
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
}
function sumarDias(fecha, dias) {
  const [y, m, d] = fecha.split("-").map(Number);
  const f = new Date(y, m - 1, d + dias);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
}
// Renovado: la fecha nueva es la que se indica o, si se repite, la misma
// fecha corrida los meses que corresponda. Queda anotado en el historial.
function renovarVencimiento(item, fechaNueva, por, hoy = new Date()) {
  let nueva = esFecha(fechaNueva) ? fechaNueva : "";
  const correr = item.repetir_dias ? (f) => sumarDias(f, item.repetir_dias) : item.repetir ? (f) => sumarMeses(f, item.repetir) : null;
  if (!nueva && correr && esFecha(item.fecha)) {
    nueva = correr(item.fecha);
    // Si estaba muy atrasado, se sigue corriendo hasta que quede en el futuro.
    const hoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
    for (let i = 0; i < 2000 && nueva < hoyISO; i++) nueva = correr(nueva);
  }
  if (!nueva) return null;
  return { ...item, fecha: nueva, historial: [{ antes: item.fecha, nueva, por: texto(por, 60), el: new Date().toISOString() }, ...(item.historial || [])].slice(0, 20) };
}

// Todas las personas a las que les llega el aviso de un vencimiento.
const responsablesDe = (v) => [...new Set((v && Array.isArray(v.responsables) && v.responsables.length ? v.responsables : [v && v.responsable]).filter(Boolean))];

// Fecha de hoy en Argentina (el servidor corre en UTC: de 21 a 24 h ya sería mañana).
const hoyArgentina = (ahora = new Date()) => { const f = new Date(ahora.getTime() - 3 * 3600e3); return new Date(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate()); };
// Débitos que necesitan atención para el cartel en pantalla: los que están por
// empezar (dentro del aviso), abiertos, en el último día o sin próximo período.
// Si se pasa un nombre, solo los que le avisan a esa persona (o los que no tienen responsable).
function debitosParaCartel(lista, nombre, hoy = new Date()) {
  const n = sinTildes(nombre).trim();
  return (Array.isArray(lista) ? lista : [])
    .filter((v) => v && v.debito)
    .filter((v) => { if (!n) return true; const r = responsablesDe(v); return !r.length || r.some((x) => sinTildes(x).trim() === n); })
    .map((v) => ({ id: v.id, nombre: v.nombre, nota: v.nota || "", ...estadoDebito(v, hoy) }))
    .filter((e) => e.fase === "antes" || e.fase === "abierto" || e.fase === "ultimo" || e.fase === "falta")
    .map(({ nivel, ...e }) => e);
}

module.exports = { responsablesDe, debitosParaCartel, hoyArgentina, limpiarVencimiento, estadoVencimiento, estadoDebito, limpiarPeriodos, esDebito, renovarVencimiento, sumarMeses, sumarDias, esFecha, ABONOS };
