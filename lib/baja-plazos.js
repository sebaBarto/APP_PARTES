// ============================================================
// PLAZOS DE LA BAJA: hasta qué factura corresponde pagar
//
// El abono se cobra por adelantado: la factura de cada mes se emite en los primeros
// días de ese mes. Para que no salga la del mes siguiente, el pedido tiene que entrar
// hasta el último día hábil del mes, ANTES de las 16 hs (hora argentina).
//
//   pedido antes del corte del mes   → última factura: la de ese mes
//   pedido desde el corte en adelante → última factura: la del mes siguiente
//
// Los feriados se calculan acá (no dependen de internet). Alcanza con los que pueden caer
// a fin de mes: los inamovibles, Carnaval y Viernes Santo. Los trasladables (17/6, 17/8,
// 12/10, 20/11) no llegan nunca al último día hábil de un mes.
// ============================================================
const HORA_CORTE = 16;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const FIJOS = ["01-01", "03-24", "04-02", "05-01", "05-25", "06-20", "07-09", "12-08", "12-25"];

const iso = (d) => d.toISOString().slice(0, 10);
const dia = (a, m, d) => new Date(Date.UTC(a, m, d)); // m: 0 a 11

function pascua(a) {
  const b = a % 19, c = Math.floor(a / 100), d = a % 100, e = Math.floor(c / 4), f = c % 4, g = Math.floor((c + 8) / 25);
  const h = Math.floor((c - g + 1) / 3), i = (19 * b + c - e - h + 15) % 30, k = Math.floor(d / 4), l = d % 4;
  const m = (32 + 2 * f + 2 * k - i - l) % 7, n = Math.floor((b + 11 * i + 22 * m) / 451), p = i + m - 7 * n + 114;
  return dia(a, Math.floor(p / 31) - 1, (p % 31) + 1);
}
function esHabil(d) {
  if (d.getUTCDay() === 0 || d.getUTCDay() === 6 || FIJOS.includes(iso(d).slice(5))) return false;
  const aPascua = Math.round((d - pascua(d.getUTCFullYear())) / 864e5);
  return ![-48, -47, -2].includes(aPascua); // lunes y martes de Carnaval, Viernes Santo
}
function ultimoHabil(a, m) {
  let d = dia(a, m + 1, 0);
  while (!esHabil(d)) d = new Date(d.getTime() - 864e5);
  return d;
}
const mesDe = (a, m) => { const d = dia(a, m, 1); return { clave: iso(d).slice(0, 7), txt: `${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`, mes: MESES[d.getUTCMonth()] }; };
const corteTxt = (d) => `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;

const fechaTxt = (d) => `${d.getUTCDate()} de ${MESES[d.getUTCMonth()]} de ${d.getUTCFullYear()}`;

// Qué pasa si la baja se pide en este momento.
function calcular(ahora = new Date()) {
  const ar = new Date(ahora.getTime() - 3 * 3600e3); // hora argentina, leída con getUTC*
  const a = ar.getUTCFullYear(), m = ar.getUTCMonth();
  const corte = ultimoHabil(a, m);
  const aTiempo = ar.getTime() < corte.getTime() + HORA_CORTE * 3600e3;
  const ultima = aTiempo ? mesDe(a, m) : mesDe(a, m + 1), siguiente = aTiempo ? mesDe(a, m + 1) : mesDe(a, m + 2);
  const fin = dia(a, aTiempo ? m + 1 : m + 2, 0); // último día del último mes facturado
  return {
    a_tiempo: aTiempo,                    // todavía se evita la factura del mes que viene
    corte: iso(corte), corte_txt: corteTxt(corte), hora: HORA_CORTE,
    ultima_factura: ultima.clave, ultima_txt: ultima.txt, ultima_mes: ultima.mes,
    hoy: iso(ar), fin: iso(fin), fin_txt: fechaTxt(fin), // hasta acá sigue el monitoreo, salvo que el cliente pida otra fecha
    no_se_emite_txt: siguiente.txt, no_se_emite_mes: siguiente.mes,
  };
}
module.exports = { calcular, fechaTxt, ultimoHabil, esHabil };
