// ============================================================
// PEDIDOS DE BAJA DEL SERVICIO
//
// El cliente abonado abre pedido.sat365.com.ar/baja, ve cuál sería su última factura si
// pide la baja en ese momento (lib/baja-plazos.js) y completa el formulario. Sin usuario ni
// clave. En el acto recibe un número de trámite y la constancia por mail, y le llega el aviso
// a administración. La oficina lo sigue en el panel (Administración → Bajas).
//
// - La última factura la decide SIEMPRE el servidor con la hora en que entra el pedido. Si no
//   es la que el cliente vio (dejó la página abierta y pasó el corte), no se guarda: se le
//   muestra la nueva y tiene que volver a confirmar.
// - El monitoreo sigue hasta el último día del último mes facturado, salvo que el cliente pida
//   cortarlo antes («monitoreo_hasta»). Cortarlo antes no cambia lo que se factura.
// - Hay clientes con servicio en varias direcciones (cada una es una cuenta): el pedido lleva la
//   lista «cuentas» con las que se dan de baja. Las que no están en la lista siguen activas.
// - No se da de baja nada solo: es un pedido que tramita la oficina.
//
// Datos (repo privado): bajas.json
// ============================================================
const crypto = require("crypto");
const RL = require("./registro-llaves");
const Plazos = require("./baja-plazos");
const Cruce = require("./buscar-numero");
const Texto = require("../baja-texto.js");
const { txt, txtPublico, soloTelefono, MAIL_VALIDO, modificar, pasaTope, ipDe, cuerpo } = RL.util;

const ARCHIVO = "bajas.json";
const VACIO = { ultimo: 0, bajas: [] };
const AVISO_SAT = () => process.env.BAJAS_AVISO_EMAIL || "administracion@sat365.com.ar";
const MOTIVOS = ["Me mudo", "Cierro el local o la empresa", "El precio", "Cambio de empresa", "No estoy conforme con el servicio", "Ya no lo necesito", "Otro"];
const ESTADOS = ["nueva", "en_gestion", "finalizada", "anulada"];
// Lo que la oficina va tildando, por cada dirección. «hecho» o «no» (no corresponde); sin marcar, falta.
const PASOS = { sistema: "Baja en sistema", s24: "Baja en S24", chip: "Baja del chip (SIM)", nube: "Baja de la app o la nube", retiro: "Retiro de equipos" };
// Con estos motivos conviene llamar al cliente (sin frenar la baja).
const LLAMAR = ["El precio", "No estoy conforme con el servicio"];
const pasosDe = (c) => c.pasos || {};
const pendientes = (x) => (x.cuentas || []).flatMap((c) => Object.keys(PASOS).filter((k) => !pasosDe(c)[k]).map((k) => PASOS[k] + (x.cuentas.length > 1 ? ` (${c.domicilio})` : "")));
const padron = { leer: () => require("./mi-sat").leerClientes() }; // se reemplaza en los tests
const reloj = { ahora: () => new Date() }; // se reemplaza en los tests

const MAX_CUENTAS = 20;

const error = (status, mensaje, extra) => Object.assign(new Error(mensaje), { status, extra });
const fechaHora = (iso) => { const a = new Date(Date.parse(iso) - 3 * 3600e3).toISOString(); return `${a.slice(8, 10)}/${a.slice(5, 7)}/${a.slice(0, 4)} ${a.slice(11, 16)}`; };
const captcha = () => (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY ? process.env.TURNSTILE_SITE_KEY : "");
const constancia = (e) => ({ numero: e.numero, fecha: fechaHora(e.fecha), nombre: e.nombre, cuentas: e.cuentas.map((c) => ({ domicilio: c.domicilio, numero_cliente: c.numero_cliente })), varias: e.varias, alcance: e.alcance === "parte" ? `Solo una parte: ${e.parte}` : "Todo el servicio", ultima_txt: e.ultima_txt, no_se_emite_txt: e.no_se_emite_txt, monitoreo_txt: e.monitoreo_txt, monitoreo_pedido: e.monitoreo_pedido, email: e.email, aceptado: e.aceptado || [],
  // Si da de baja solo una parte, el resto del abono se sigue facturando.
  cierre: e.alcance === "parte"
    ? `El abono se cobra por adelantado: la parte que das de baja se factura hasta ${e.ultima_txt} inclusive y esa factura se tiene que abonar. El resto del servicio sigue igual.`
    : e.varias
    ? `El abono se cobra por adelantado: en ${e.cuentas.length === 1 ? "la dirección que das" : "las direcciones que das"} de baja, la factura de ${e.ultima_txt} se tiene que abonar y la de ${e.no_se_emite_txt} no se emite. Las direcciones que no figuran en este pedido siguen con servicio.`
    : `El abono se cobra por adelantado: la factura de ${e.ultima_txt} se tiene que abonar. La de ${e.no_se_emite_txt} no se emite.` });

function leerPedido(b) {
  const p = {
    nombre: txtPublico(b.nombre, 100), doc: String(b.doc || "").replace(/\D/g, "").slice(0, 11), varias: b.varias === true,
    cuentas: (Array.isArray(b.cuentas) ? b.cuentas : []).slice(0, b.varias === true ? MAX_CUENTAS : 1).map((c) => ({ domicilio: txtPublico(c && c.domicilio, 150), numero_cliente: txtPublico(c && c.numero_cliente, 12) })),
    telefono: soloTelefono(b.telefono), email: txt(b.email, 100).toLowerCase(),
    alcance: b.alcance === "parte" ? "parte" : "todo", parte: b.alcance === "parte" ? txtPublico(b.parte, 300) : "",
    motivo: MOTIVOS.includes(b.motivo) ? b.motivo : "", comentario: txtPublico(b.comentario, 600),
  };
  const falta = (campo, m) => { throw error(400, m, { campo }); };
  if (p.nombre.length < 3) falta("nombre", "Escribí el nombre del titular o la razón social.");
  if (![7, 8, 11].includes(p.doc.length)) falta("doc", "Revisá el DNI (7 u 8 números) o el CUIT (11 números).");
  if (Array.isArray(b.cuentas) && b.cuentas.length > MAX_CUENTAS) falta("", `Se pueden cargar hasta ${MAX_CUENTAS} direcciones por pedido. Mandá otro con las que faltan.`);
  const mala = p.cuentas.length ? p.cuentas.findIndex((c) => c.domicilio.length < 4) : 0;
  if (mala >= 0) falta("domicilio_" + mala, p.varias ? "Completá la dirección o quitala de la lista." : "Escribí el domicilio donde está instalado el servicio.");
  const claves = p.cuentas.map((c) => c.domicilio.toLowerCase().replace(/[^a-z0-9ñáéíóú]/g, "") + "|" + c.numero_cliente);
  const doble = claves.findIndex((c, i) => claves.indexOf(c) !== i);
  if (doble >= 0) falta("domicilio_" + doble, "Esta dirección está repetida.");
  if (p.telefono.replace(/\D/g, "").length < 6) falta("telefono", "Escribí un teléfono para poder contactarte.");
  if (!MAIL_VALIDO.test(p.email)) falta("email", "Escribí un mail válido: ahí te mandamos la constancia.");
  if (p.alcance === "parte" && p.parte.length < 3) falta("parte", "Contanos qué parte del servicio querés dar de baja.");
  if (b.acepta !== true) falta("acepta", "Marcá la casilla para confirmar que leíste las condiciones.");
  return p;
}

// ---------- Cliente (baja.html) ----------
async function manejarPublico(req, res, gh) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const plazo = Plazos.calcular(reloj.ahora());
    if (req.method === "GET") { res.status(200).json({ plazo, motivos: MOTIVOS, captcha: captcha() }); return; }
    if (req.method !== "POST") throw error(405, "Método no permitido");
    const b = cuerpo(req), ip = ipDe(req);
    if (txt(b.sitio_web, 10)) throw error(400, "No se pudo enviar. Escribinos a administracion@sat365.com.ar.");
    const pedido = leerPedido(b);
    // Lo que el cliente aceptó tiene que ser lo que corresponde AHORA.
    if (b.ultima_factura !== plazo.ultima_factura) throw error(409, `Cambió el plazo: si pedís la baja ahora, tu última factura es la de ${plazo.ultima_txt}. Revisalo y volvé a confirmar.`, { plazo });
    if (!pasaTope("bj|" + ip, { n: 6, ms: 30 * 60e3 }) || !pasaTope("bj|total", { n: 60, ms: 3600e3 })) throw error(429, "Se mandaron muchos pedidos seguidos. Esperá unos minutos o escribinos a administracion@sat365.com.ar.");
    if (!(await RL.verificarCaptcha(b.captcha, ip))) throw error(400, "No pudimos verificar que no seas un robot. Esperá unos segundos y probá de nuevo.", { captcha: true });

    // Hasta cuándo queda monitoreado: el último día del mes facturado, o antes si lo pidió.
    const otra = b.monitoreo === "otra", hasta = otra ? String(b.monitoreo_hasta || "") : plazo.fin;
    const dHasta = /^\d{4}-\d{2}-\d{2}$/.test(hasta) ? new Date(hasta + "T00:00:00Z") : null;
    if (!dHasta || isNaN(dHasta) || dHasta.toISOString().slice(0, 10) !== hasta || hasta < plazo.hoy || hasta > plazo.fin) throw error(400, `Elegí una fecha desde hoy hasta el ${plazo.fin_txt}.`, { campo: "monitoreo_hasta" });
    // «clave»: si el pedido se repite por mala señal o doble toque, no se carga dos veces.
    const clave = /^[\w-]{8,40}$/.test(String(b.clave || "")) ? b.clave : "";
    const fecha = reloj.ahora().toISOString();
    let e = null, repetido = false;
    await modificar(gh, ARCHIVO, VACIO, (d) => {
      const lista = Array.isArray(d.bajas) ? d.bajas : [];
      const ya = clave && lista.find((x) => x.clave === clave);
      if (ya) { e = ya; repetido = true; return null; }
      const ultimo = (Number(d.ultimo) || 0) + 1;
      e = {
        id: "b" + crypto.randomBytes(8).toString("hex"), numero: "BAJA-" + String(ultimo).padStart(4, "0"), clave, fecha, ...pedido,
        ultima_factura: plazo.ultima_factura, ultima_txt: plazo.ultima_txt, no_se_emite_txt: plazo.no_se_emite_txt,
        monitoreo_hasta: hasta, monitoreo_txt: Plazos.fechaTxt(dHasta), monitoreo_pedido: otra && hasta !== plazo.fin,
        aceptado: Texto.lineas({ ...pedido, ultima_txt: plazo.ultima_txt }), // tal cual lo leyó y aceptó
        estado: "nueva", nota: "", historial: [{ fecha, texto: "El cliente pidió la baja desde la web", por: "" }],
      };
      return { ultimo, bajas: [e, ...lista] };
    }, "Pedido de baja del servicio");
    if (!e) throw new Error("No se guardó el pedido");

    let copia = !!(e.mails && e.mails.cliente);
    if (!repetido) {
      const datos = { ...constancia(e), doc: e.doc, telefono: e.telefono, motivo: e.motivo, comentario: e.comentario, llamar: LLAMAR.includes(e.motivo) };
      const [sat, cliente] = await Promise.all([RL.mandarMail("baja_sat", { ...datos, para: AVISO_SAT() }), RL.mandarMail("baja_cliente", { ...datos, para: e.email })]);
      copia = cliente;
      await modificar(gh, ARCHIVO, VACIO, (d) => {
        const x = (d.bajas || []).find((y) => y.id === e.id);
        if (!x) return null;
        x.mails = { sat, cliente };
        x.historial.push({ fecha: new Date().toISOString(), texto: `${cliente ? "Constancia enviada a " + e.email : "No salió la constancia a " + e.email}. ${sat ? "Aviso enviado a administración" : "No salió el aviso a administración"}`, por: "" });
        return d;
      }, `${e.numero}: mails`).catch((err) => console.error("Baja: no se anotaron los mails:", err.message));
    }
    res.status(200).json({ ok: true, constancia: constancia(e), copia_enviada: copia });
  } catch (err) {
    if (!err.status) console.error("Pedido de baja:", err);
    res.status(err.status || 502).json({ error: err.status ? err.message : "No se pudo registrar el pedido. Probá de nuevo o escribinos a administracion@sat365.com.ar.", ...(err.extra || {}) });
  }
}

// ---------- Deuda, según los dos Excel de estado de cuenta que la oficina carga para Mi SAT ----------
// Se cruza por el N° de cliente confirmado por la oficina o, si no, el que propone la búsqueda. Sin número o sin archivo NO se dice que
// está al día: se dice que falta el dato. Es solo un aviso para cobrar: no frena la baja.
// El N° de cada dirección lo busca lib/buscar-numero.js por nombre y dirección, y también controla
// el que escribió el cliente. Es una propuesta: vale recién cuando alguien de la oficina lo confirma.
async function completar(gh) {
  const [deuda, clientes] = await Promise.all([lectorDeuda(gh), padron.leer().catch((e) => { console.error("Bajas: no se pudo leer el listado de clientes:", e.message); return null; })]);
  return (x) => {
    const abierta = ["nueva", "en_gestion"].includes(x.estado);
    const cruce = (x.cuentas || []).map((c) => (c.confirmado || !abierta ? null : clientes && clientes.length ? Cruce.buscar({ nombre: x.nombre, ...c }, clientes) : { estado: "sin_listado", candidatos: [] }));
    const numeros = (x.cuentas || []).map((c, i) => (c.confirmado ? c.confirmado.numero_cliente : cruce[i] && cruce[i].estado === "coincide" ? cruce[i].cliente.numero_cliente : ""));
    const { clave, ...publica } = x;
    return { ...publica, llamar: LLAMAR.includes(x.motivo), cruce, deuda: deuda(numeros) };
  };
}
async function lectorDeuda(gh) {
  const { mismoNumero, RUTAS_CUENTA } = require("./mi-sat");
  const [abono, servicios] = await Promise.all([RUTAS_CUENTA.abono, RUTAS_CUENTA.servicios].map(async (r) => { try { const { data } = await gh.leer(r, null); return data && data.clientes ? data : null; } catch (e) { return null; } }));
  const uno = (archivo, numero, faltaEsAlDia) => {
    if (!archivo) return { estado: "sin_dato" };
    const k = Object.keys(archivo.clientes).find((x) => mismoNumero(x, numero)), e = k ? archivo.clientes[k] : null;
    const base = { actualizado: String(archivo.actualizado_en || "").slice(0, 10) };
    if (!e) return { ...base, estado: faltaEsAlDia ? "al_dia" : "sin_dato" };
    return e.estado === "al_dia" ? { ...base, estado: "al_dia" } : { ...base, estado: "debe", saldo: e.saldo > 0 ? e.saldo : null };
  };
  return (numeros) => numeros.map((n) => (n ? { abono: uno(abono, n, false), servicios: uno(servicios, n, true) } : null));
}

// ---------- Oficina (panel → Bajas) ----------
// deps: { tienePermisoAdmin(nombre) }
async function manejarAdmin(req, res, quien, gh, body, deps) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const puede = quien && (quien.rol === "admin" || (quien.nombre && await deps.tienePermisoAdmin(quien.nombre)));
    if (!puede) throw error(403, "Las bajas son solo para quienes tienen acceso al panel");
    if (req.method === "GET") {
      const [{ data }, armar] = await Promise.all([gh.leer(ARCHIVO, VACIO), completar(gh)]);
      res.status(200).json(((data && data.bajas) || []).map(armar));
      return;
    }
    if (req.method !== "POST") throw error(405, "Método no permitido");
    const b = body && typeof body === "object" ? body : {};
    if (b.accion === "confirmar_numero_baja") {
      // Con número: la oficina confirma de qué cliente es esa dirección. Vacío: deshace la confirmación.
      const pedido = Cruce.numero(b.numero_cliente), i = Number(b.cuenta);
      const c = pedido ? (await padron.leer()).find((x) => Cruce.numero(x.numero_cliente) === pedido) : null;
      if (pedido && !c) throw error(404, "Ese N° de cliente no está en el listado de clientes");
      let e = null;
      await modificar(gh, ARCHIVO, VACIO, (d) => {
        const x = (d.bajas || []).find((y) => y.id === b.id), cta = x && Number.isInteger(i) ? x.cuentas[i] : null;
        if (!cta) throw error(404, "No existe esa dirección en el pedido");
        const por = txt(quien.nombre, 60) || "Oficina", fecha = new Date().toISOString();
        if (c) { const r = Cruce.resumen(c, ""); cta.confirmado = { numero_cliente: r.numero_cliente, nombre: r.nombre, direccion: r.direccion, por, fecha }; }
        else delete cta.confirmado;
        x.historial = (x.historial || []).concat({ fecha, por, texto: c ? `Confirmó que ${cta.domicilio} es el cliente N° ${c.numero_cliente} (${txt(c.nombre, 80)})` : `Deshizo la confirmación del N° de cliente de ${cta.domicilio}` }).slice(-60);
        e = x;
        return d;
      }, "Baja: N° de cliente confirmado desde el panel");
      res.status(200).json({ ok: true, baja: (await completar(gh))(e) });
      return;
    }
    const por = txt(quien.nombre, 60) || "Oficina";
    const anotar = (x, texto) => { x.historial = (x.historial || []).concat({ fecha: new Date().toISOString(), texto, por }).slice(-400); };
    const deLista = (d) => { const x = (d.bajas || []).find((y) => y.id === b.id); if (!x) throw error(404, "No existe ese pedido de baja"); return x; };
    let e = null;

    if (b.accion === "paso_baja") {
      const valor = b.valor === "hecho" || b.valor === "no" ? b.valor : "", i = Number(b.cuenta);
      if (!Object.prototype.hasOwnProperty.call(PASOS, b.paso)) throw error(400, "Paso inválido");
      await modificar(gh, ARCHIVO, VACIO, (d) => {
        const x = deLista(d), c = Number.isInteger(i) ? x.cuentas[i] : null;
        if (!c) throw error(404, "No existe esa dirección en el pedido");
        if (x.estado === "finalizada" || x.estado === "anulada") throw error(409, "Este pedido ya está cerrado. Para cambiar un paso, pasalo a «En gestión».");
        e = x;
        if ((pasosDe(c)[b.paso] || {}).valor === (valor || undefined)) return null;
        c.pasos = { ...pasosDe(c) };
        if (valor) c.pasos[b.paso] = { valor, por, fecha: new Date().toISOString() }; else delete c.pasos[b.paso];
        if (x.estado === "nueva") x.estado = "en_gestion";
        anotar(x, `${PASOS[b.paso]}${x.cuentas.length > 1 ? `, ${c.domicilio}` : ""}: ${valor === "hecho" ? "hecho" : valor === "no" ? "no corresponde" : "vuelve a pendiente"}`);
        return d;
      }, "Baja: paso actualizado desde el panel");
      res.status(200).json({ ok: true, baja: (await completar(gh))(e) });
      return;
    }

    // Mail final: una sola vez por pedido. Si no salió, se puede reintentar.
    const mailFinal = async () => {
      const salio = await RL.mandarMail("baja_final", { ...constancia(e), para: e.email });
      await modificar(gh, ARCHIVO, VACIO, (d) => {
        const x = deLista(d);
        x.mails = { ...(x.mails || {}), final: salio };
        anotar(x, salio ? `Mail final enviado a ${x.email}` : `No salió el mail final a ${x.email}`);
        e = x;
        return d;
      }, "Baja: mail final");
      return salio;
    };
    if (b.accion === "mail_final_baja") {
      e = deLista((await gh.leer(ARCHIVO, VACIO)).data || {});
      if (e.estado !== "finalizada") throw error(409, "El mail final sale cuando la baja está finalizada");
      if (e.mails && e.mails.final) throw error(409, "El mail final ya se mandó");
      const salio = await mailFinal();
      res.status(200).json({ ok: true, baja: (await completar(gh))(e), mail: salio });
      return;
    }
    if (b.accion !== "actualizar_baja") throw error(400, "Acción desconocida");
    if (!ESTADOS.includes(b.estado)) throw error(400, "Estado inválido");
    const NOMBRE = { nueva: "Nueva", en_gestion: "En gestión", finalizada: "Finalizada", anulada: "Anulada" };
    let mandar = false;
    await modificar(gh, ARCHIVO, VACIO, (d) => {
      const x = deLista(d), nota = txt(b.nota, 600), cambios = [];
      mandar = false;
      if (b.estado === "finalizada" && x.estado !== "finalizada") {
        const faltan = pendientes(x);
        if (faltan.length) throw error(409, `Para finalizar falta tildar o marcar como «no corresponde»: ${faltan.join(", ")}.`);
        mandar = !(x.mails && x.mails.final);
      }
      if (x.estado !== b.estado) cambios.push(`Estado: ${NOMBRE[b.estado]}`);
      if ((x.nota || "") !== nota) cambios.push(nota ? `Nota: ${nota}` : "Borró la nota");
      Object.assign(x, { estado: b.estado, nota });
      e = x;
      if (!cambios.length) return null;
      anotar(x, cambios.join(". "));
      return d;
    }, "Baja actualizada desde el panel");
    const salio = mandar ? await mailFinal() : undefined;
    res.status(200).json({ ok: true, baja: (await completar(gh))(e), mail: salio });
  } catch (err) {
    if (!err.status) console.error("Bajas:", err);
    res.status(err.status || 500).json({ error: err.status ? err.message : "Error interno con las bajas" });
  }
}
module.exports = { manejarPublico, manejarAdmin, _reloj: reloj, _padron: padron };
