// ============================================================
// ¿QUÉ N° DE CLIENTE ES? Por nombre y dirección (pedidos de baja, ver lib/bajas.js)
//
// La gente escribe distinto a como está cargada. En la base los nombres llevan aclaraciones
// («Autotecnica/Lopez Marcelo», «Zehnder Maria Laura (ex Moine)») y las direcciones pisos,
// esquinas y barrios. Acá se comparan palabras, sin acentos y tolerando una letra cambiada.
//
// El resultado es siempre una PROPUESTA para la oficina: nunca se le muestra al cliente (la
// página es pública: sería averiguar quién es cliente de SAT y con qué número) ni da nada de baja.
// ============================================================
const limpio = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// «141bis» → «141 bis»
const palabras = (s) => limpio(s).replace(/(\d{2,})([a-z])/g, "$1 $2").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);

// Iguales, o con una sola letra de diferencia en palabras de 5 o más (Zubiria / Zuviria).
function igual(a, b) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}
// El listado no cambia entre un pedido y otro: se guarda lo ya separado en palabras.
const recordar = (f) => { const m = new Map(); return (s) => { const k = String(s || ""); if (!m.has(k)) { if (m.size > 6000) m.clear(); m.set(k, f(k)); } return m.get(k); }; };
const comunes = (a, b) => a.filter((x) => b.some((y) => igual(x, y)));
const incluida = (a, b) => (a.length <= b.length ? comunes(a, b).length === a.length : comunes(b, a).length === b.length);

// ---------- Nombres ----------
const RELLENO_NOMBRE = new Set("de del la las los el y e sa srl sas sh sociedad anonima limitada responsabilidad simplificada cia hnos sr sra dr dra ing".split(" "));
const significativas = (s) => palabras(s).filter((p) => p.length > 1 && !RELLENO_NOMBRE.has(p));
// Cada persona o comercio que figura en el nombre. Los «ex Fulano» son dueños anteriores: no cuentan.
const partesNombre = recordar((n) => {
  const s = String(n || ""), dentro = [...s.matchAll(/\(([^)]*)\)?/g)].map((m) => m[1]);
  return [s.replace(/\([^)]*\)?/g, " "), ...dentro].flatMap((x) => [x, ...x.split(/\/|\s-\s|;/)]).filter((x) => !/^\s*ex[\s.]/i.test(x)).map(significativas).filter((x) => x.length);
});
// 2: coincide todo el nombre más corto (dos palabras o más, o nombre idéntico). 1: comparten el apellido o una palabra. 0: nada.
function parecidoNombre(escrito, deLaBase) {
  let mejor = 0;
  for (const a of partesNombre(escrito)) for (const b of partesNombre(deLaBase)) {
    const c = comunes(a, b);
    if (incluida(a, b) && (c.length >= 2 || a.length === b.length)) return 2;
    if (c.some((p) => p.length >= 4)) mejor = 1;
  }
  return mejor;
}

// ---------- Direcciones ----------
const RELLENO_CALLE = new Set("av avda avenida bv bvar blvd boulevard bulevar calle pje pasaje pasage cno camino de del la las los el y pte presidente gral general dr doctor ing ingeniero cnel coronel alte almirante tte teniente cap capitan nro numero esq esquina".split(" "));
const partesCalle = recordar((d) => {
  const t = palabras(d);
  while (t.length > 1 && RELLENO_CALLE.has(t[0])) t.shift();
  // La altura es el primer número que no abre la dirección («27 de Febrero 1500», «San Luis 484 3º piso»).
  let i = t.findIndex((p, k) => k > 0 && /^\d{2,5}$/.test(p));
  if (i < 0) i = t.findIndex((p, k) => k > 0 && /^\d+$/.test(p));
  if (i < 0) return null;
  const calle = t.slice(0, i).filter((p) => !RELLENO_CALLE.has(p) && (p.length > 1 || /\d/.test(p)));
  return calle.length ? { calle, altura: String(Number(t[i])) } : null;
});
function mismaDireccion(a, b) {
  const x = partesCalle(a), y = partesCalle(b);
  return !!x && !!y && x.altura === y.altura && incluida(x.calle, y.calle);
}

const numero = (n) => limpio(n).replace(/[^a-z0-9]/g, "").replace(/^0+/, "");
const resumen = (c, porque) => ({ numero_cliente: String(c.numero_cliente), nombre: String(c.nombre || ""), direccion: [c.direccion, c.localidad].filter(Boolean).join(", "), porque });

// Devuelve { estado, cliente?, candidatos? }
//   coincide        un solo cliente con ese nombre y esa dirección
//   dudoso          varios, o coincide solo el nombre o solo la dirección
//   no_corresponde  escribió un N° que existe, pero es de otro nombre y otra dirección
//   no_existe       escribió un N° que no está en el listado
//   no_encontrado   no hay nadie parecido
function buscar({ nombre, domicilio, numero_cliente }, clientes) {
  const vistos = [];
  for (const c of clientes) {
    const n = parecidoNombre(nombre, c.nombre), d = mismaDireccion(domicilio, c.direccion);
    if (d && n) vistos.push({ c, p: 4 + n, porque: "nombre y dirección" });
    else if (d) vistos.push({ c, p: 3, porque: "solo la dirección" });
    else if (n === 2) vistos.push({ c, p: 2, porque: "solo el nombre" });
  }
  vistos.sort((a, b) => b.p - a.p);
  const ambos = vistos.filter((v) => v.p > 4), exactos = ambos.filter((v) => v.p === 6);
  const candidatos = vistos.slice(0, 6).map((v) => resumen(v.c, v.porque));
  if (numero(numero_cliente)) {
    const c = clientes.find((x) => numero(x.numero_cliente) === numero(numero_cliente));
    if (!c) return { estado: "no_existe", candidatos };
    const v = vistos.find((x) => x.c === c);
    if (v && v.p > 4) return { estado: "coincide", cliente: resumen(c, v.porque) };
    const otros = candidatos.filter((x) => x.numero_cliente !== String(c.numero_cliente));
    return { estado: v ? "dudoso" : "no_corresponde", candidatos: [resumen(c, v ? v.porque + ", y es el N° que escribió" : "es el N° que escribió, pero no coinciden ni el nombre ni la dirección"), ...otros].slice(0, 6) };
  }
  const unico = ambos.length === 1 ? ambos[0] : exactos.length === 1 ? exactos[0] : null;
  if (unico) return { estado: "coincide", cliente: resumen(unico.c, unico.porque) };
  return candidatos.length ? { estado: "dudoso", candidatos } : { estado: "no_encontrado", candidatos: [] };
}
module.exports = { buscar, numero, resumen, _prueba: { parecidoNombre, mismaDireccion, partesCalle } };
