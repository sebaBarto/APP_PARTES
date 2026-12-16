// ============================================================
// ÓRDENES DE TRABAJO A FIRMAR POR EL CLIENTE
//
// La oficina carga el pedido del cliente (instalación, ampliación, adicional…)
// desde la APP o desde el panel y se lo manda por WhatsApp o por mail. El cliente
// abre pedido.sat365.com.ar/firmar?t=… , lo lee y lo firma en pantalla (o pide un
// cambio). Al firmar se arma el PDF, queda guardado y sale por mail a
// administración y al cliente.
//
// - Solo quien tiene acceso al panel (rol admin, o técnico con permiso «admin»).
// - El link lleva un token al azar y deja de servir para firmar cuando vence. Si la
//   orden se corrige, se cambia el token: el link anterior ya no abre nada.
// - Lo que firma el cliente es lo que vio: la página manda la huella (SHA-256) del
//   documento y si en el medio cambió, no se firma.
// - Una orden firmada no se modifica más: los cambios van como adicional.
// - Es una firma electrónica (Ley 25.506, art. 5). Por eso se guarda la evidencia:
//   fecha, DNI, conexión, dispositivo y las huellas.
//
// Datos (repo privado): ordenes-firma.json (lista) y ordenes/<id>-<azar>.pdf
// ============================================================
const crypto = require("crypto");
const D = require("../orden-doc.js");

const ARCHIVO = "ordenes-firma.json";
const URL_FIRMA = "https://pedido.sat365.com.ar/firmar?t=";
const TOKEN_VALIDO = /^[A-Za-z0-9_-]{32}$/;
const MAX_FIRMA = 400 * 1024;

const txt = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
const ahoraAR = (d = new Date()) => new Date(d.getTime() - 3 * 3600e3).toISOString();
const hoyAR = () => ahoraAR().slice(0, 10);
const sumarDias = (f, n) => { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fechaHoraAR = (iso) => { const a = ahoraAR(new Date(iso)); return `${D.fechaAR(a)} ${a.slice(11, 16)}`; };
const nuevoToken = () => crypto.randomBytes(24).toString("base64url");
const error = (status, mensaje) => Object.assign(new Error(mensaje), { status });

const estadoDe = (e) => (e.estado === "pendiente" && hoyAR() > e.vence ? "vencida" : e.estado);
const seccionesDe = (e) => D.secciones(e.orden, e.vence);
const huellaDe = (e) => sha256(JSON.stringify([e.numero, e.version, D.fechaAR(ahoraAR(new Date(e.creado))), seccionesDe(e), D.CONFIRMACION]));
const paraOficina = (e) => ({ ...e, estado: estadoDe(e), link: URL_FIRMA + e.token });
const anotar = (e, texto, por) => { e.historial = (e.historial || []).concat({ fecha: new Date().toISOString(), texto, por: por || "" }).slice(-60); };

async function leer(gh) {
  const r = await gh.leer(ARCHIVO, { ultimo: 0, ordenes: [] });
  if (r.corrupto) throw error(500, "No se pudo leer el archivo de órdenes");
  const d = r.data && typeof r.data === "object" ? r.data : {};
  return { ultimo: Number(d.ultimo) || 0, ordenes: Array.isArray(d.ordenes) ? d.ordenes : [], sha: r.sha };
}
// Lee, cambia y guarda. Si otro guardó al mismo tiempo vuelve a leer y repite, así que
// «cambiar» tiene que revisar el estado cada vez (es lo que evita firmar dos veces).
async function modificar(gh, cambiar, mensaje) {
  for (let i = 0; i < 5; i++) {
    const d = await leer(gh);
    const e = cambiar(d);
    const r = await gh.escribir(ARCHIVO, { ultimo: d.ultimo, ordenes: d.ordenes }, d.sha, typeof mensaje === "function" ? mensaje(e) : mensaje);
    if (r && r.ok) return e;
    if (!r || (r.status !== 409 && r.status !== 422)) throw error(502, "No se pudo guardar la orden");
  }
  throw error(409, "Se estaba guardando otra cosa al mismo tiempo: probá de nuevo");
}

// ---------- Archivos PDF (repo privado; se sirven solo con el link o con sesión) ----------
const urlArchivo = (ruta) => `https://api.github.com/repos/${process.env.GITHUB_DATA_REPO}/contents/${ruta}`;
const cabeceras = (x) => ({ Authorization: `Bearer ${process.env.GITHUB_DATA_TOKEN}`, Accept: "application/vnd.github+json", ...x });
const archivos = {
  async guardar(ruta, buffer, mensaje) {
    const r = await fetch(urlArchivo(ruta), { method: "PUT", headers: cabeceras({ "Content-Type": "application/json" }), body: JSON.stringify({ message: mensaje, content: buffer.toString("base64") }) });
    if (!r.ok) throw error(502, "No se pudo guardar el PDF");
  },
  async leer(ruta) {
    const r = await fetch(urlArchivo(ruta), { headers: cabeceras({ Accept: "application/vnd.github.raw" }) });
    if (!r.ok) throw error(404, "No se encontró el PDF");
    return Buffer.from(await r.arrayBuffer());
  },
};
async function enviarPdf(res, e) {
  if (e.estado !== "firmada" || !e.pdf) throw error(404, "Esta orden todavía no está firmada");
  const b = await archivos.leer(e.pdf);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="Orden ${e.numero} firmada.pdf"`);
  res.setHeader("Cache-Control", "private, no-store");
  res.status(200).send(b);
}

// ---------- Mails (por api/enviar-mail.js, con la clave del servidor) ----------
async function mandarMail(tipo, datos) {
  try {
    let estado = 200, cuerpo = {};
    const res = { status(c) { estado = c; return this; }, json(d) { cuerpo = d || {}; return this; }, setHeader() { return this; } };
    let reloj;
    await Promise.race([
      require("../api/enviar-mail")({ method: "POST", headers: { authorization: `Bearer ${process.env.SERVICIOS_API_TOKEN}` }, body: { tipo, datos } }, res),
      new Promise((_, no) => { reloj = setTimeout(() => no(new Error("El servidor de mail tardó demasiado")), 12000); }),
    ]).finally(() => clearTimeout(reloj));
    if (estado >= 400 || !cuerpo.ok) throw new Error(cuerpo.detail || cuerpo.error || "No salió");
    return { ok: true };
  } catch (e) {
    console.error(`Orden: no salió el mail ${tipo}:`, e.message);
    return { ok: false, error: txt(e.message, 200) };
  }
}
const datosMail = (e) => {
  const t = D.totales(e.orden);
  return {
    numero: e.numero, cliente: e.orden.nombre, firmante: e.orden.firmante, tipo_trabajo: e.orden.tipo, direccion: e.orden.direccion, telefono: e.orden.telefono,
    total: D.pesos(t.total) + (e.orden.iva === "final" ? "" : ` (${D.IVAS[e.orden.iva].toLowerCase()})`), anticipo: t.anticipo ? D.pesos(t.anticipo) : "",
    vence: D.fechaAR(e.vence), link: URL_FIRMA + e.token, por: e.por,
  };
};
async function mandarCopias(e, pdf) {
  const base = { ...datosMail(e), firmo: e.firma.nombre, dni: e.firma.dni, fecha: fechaHoraAR(e.firma.fecha), adjuntos: [{ nombre: `Orden ${e.numero} firmada.pdf`, base64: pdf.toString("base64"), tipo: "application/pdf" }] };
  const [sat, cliente] = await Promise.all([mandarMail("orden_firmada_sat", base), mandarMail("orden_firmada_cliente", { ...base, email: e.firma.mail })]);
  return { sat, cliente };
}
function anotarCopias(e, r) {
  e.copias = { sat: r.sat.ok, cliente: r.cliente.ok, fecha: new Date().toISOString() };
  anotar(e, r.sat.ok ? `Copia firmada enviada a ${D.MAIL_SAT}` : `No salió el mail a ${D.MAIL_SAT}: ${r.sat.error}`);
  anotar(e, r.cliente.ok ? `Copia firmada enviada a ${e.firma.mail}` : `No salió el mail al cliente (${e.firma.mail}): ${r.cliente.error}`);
}

// ---------- Oficina: APP y panel ----------
// deps: { tienePermisoAdmin(nombre) }
async function manejarAdmin(req, res, quien, gh, body, deps) {
  res.setHeader("Cache-Control", "no-store");
  try {
    const puede = quien && (quien.rol === "admin" || (quien.nombre && await deps.tienePermisoAdmin(quien.nombre)));
    if (!puede) throw error(403, "Las órdenes a firmar son solo para quienes tienen acceso al panel");
    const por = txt(quien.nombre, 60) || "Oficina";

    if (req.method === "GET") {
      const d = await leer(gh);
      if (req.query && req.query.pdf) {
        const e = d.ordenes.find((x) => x.id === req.query.pdf);
        if (!e) throw error(404, "No existe esa orden");
        await enviarPdf(res, e);
        return;
      }
      res.status(200).json(d.ordenes.map(paraOficina));
      return;
    }
    if (req.method !== "POST") throw error(405, "Método no permitido");
    const b = body && typeof body === "object" ? body : {};
    const via = b.via === "mail" ? "mail" : "whatsapp";
    const viaTxt = via === "mail" ? "mail" : "WhatsApp";
    const buscar = (d) => { const e = d.ordenes.find((x) => x.id === b.id); if (!e) throw error(404, "No existe esa orden"); return e; };
    const preparar = () => {
      const orden = D.limpiar(b.orden), f = D.falta(orden, via);
      if (f) throw error(400, f);
      return orden;
    };
    // Si sale por mail, se manda y queda anotado cómo salió.
    const responderEnvio = async (e) => {
      let mail = null;
      if (via === "mail") {
        mail = await mandarMail("orden_enviar", { ...datosMail(e), email: e.orden.mail });
        e = await modificar(gh, (d) => { const x = d.ordenes.find((y) => y.id === e.id); anotar(x, mail.ok ? `Mail enviado a ${e.orden.mail}` : `No salió el mail a ${e.orden.mail}: ${mail.error}`); return x; }, `Orden ${e.numero}: mail`).catch(() => e);
      }
      res.status(200).json({ ok: true, orden: paraOficina(e), ...(mail ? { mail_ok: mail.ok } : {}) });
    };

    if (b.accion === "crear_orden") {
      const orden = preparar();
      // «clave»: la manda la pantalla; si el pedido se repite por mala señal, no se duplica la orden.
      const clave = /^[\w-]{8,40}$/.test(String(b.clave || "")) ? b.clave : "";
      let repetida = false;
      const e = await modificar(gh, (d) => {
        const ya = clave && d.ordenes.find((x) => x.clave === clave);
        repetida = !!ya;
        if (ya) return ya;
        d.ultimo += 1;
        const n = { id: "o" + crypto.randomBytes(8).toString("hex"), numero: "OT-" + String(d.ultimo).padStart(4, "0"), version: 1, token: nuevoToken(), clave, estado: "pendiente", orden, via, vence: sumarDias(hoyAR(), orden.validez), creado: new Date().toISOString(), por, historial: [] };
        anotar(n, `Creada para enviar por ${viaTxt}`, por);
        d.ordenes.unshift(n);
        return n;
      }, (x) => `Orden ${x.numero} creada (${por})`);
      if (repetida) { res.status(200).json({ ok: true, orden: paraOficina(e) }); return; }
      await responderEnvio(e);
      return;
    }
    if (b.accion === "corregir_orden") {
      const orden = preparar();
      const e = await modificar(gh, (d) => {
        const x = buscar(d);
        if (x.estado === "firmada") throw error(409, "El cliente ya la firmó: los cambios van como adicional");
        Object.assign(x, { orden, via, version: x.version + 1, token: nuevoToken(), estado: "pendiente", vence: sumarDias(hoyAR(), orden.validez), creado: new Date().toISOString() });
        delete x.visto; delete x.cambio;
        anotar(x, `Corregida (versión ${x.version}) para enviar por ${viaTxt}. El enlace anterior dejó de servir`, por);
        return x;
      }, (x) => `Orden ${x.numero} corregida (${por})`);
      await responderEnvio(e);
      return;
    }
    if (b.accion === "reenviar_orden") {
      const e = await modificar(gh, (d) => {
        const x = buscar(d), est = estadoDe(x);
        if (est !== "pendiente" && est !== "vencida") throw error(409, "Esta orden no se puede reenviar");
        if (via === "mail" && !D.mailValido(x.orden.mail)) throw error(400, "La orden no tiene el mail del cliente: corregila para agregarlo");
        x.via = via;
        if (est === "vencida") x.vence = sumarDias(hoyAR(), x.orden.validez);
        anotar(x, `Reenviada por ${viaTxt}${est === "vencida" ? `, con vencimiento nuevo: ${D.fechaAR(x.vence)}` : ""}`, por);
        return x;
      }, (x) => `Orden ${x.numero} reenviada (${por})`);
      await responderEnvio(e);
      return;
    }
    if (b.accion === "anular_orden") {
      const e = await modificar(gh, (d) => {
        const x = buscar(d);
        if (x.estado === "firmada") throw error(409, "El cliente ya la firmó: no se puede anular desde acá");
        x.estado = "anulada";
        anotar(x, "Anulada", por);
        return x;
      }, (x) => `Orden ${x.numero} anulada (${por})`);
      res.status(200).json({ ok: true, orden: paraOficina(e) });
      return;
    }
    if (b.accion === "reenviar_copias_orden") {
      const e = buscar(await leer(gh));
      if (e.estado !== "firmada") throw error(409, "Esta orden todavía no está firmada");
      const r = await mandarCopias(e, await archivos.leer(e.pdf));
      const f = await modificar(gh, (d) => { const x = buscar(d); anotarCopias(x, r); return x; }, `Orden ${e.numero}: copias reenviadas (${por})`);
      res.status(200).json({ ok: true, orden: paraOficina(f) });
      return;
    }
    throw error(400, "Acción desconocida");
  } catch (e) {
    if (!e.status) console.error("Órdenes:", e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "Error interno con las órdenes" });
  }
}

// ---------- Cliente (firmar-orden.html) ----------
function leerFirma(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m || m[1].length > MAX_FIRMA * 1.4) return null;
  const b = Buffer.from(m[1], "base64");
  if (b.length < 100 || b.length > MAX_FIRMA || b.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  const an = b.readUInt32BE(16), al = b.readUInt32BE(20);
  return an >= 50 && al >= 20 && an <= 2400 && al <= 1200 ? b : null;
}
const paraCliente = (e) => ({
  numero: e.numero, fecha: D.fechaAR(ahoraAR(new Date(e.creado))), estado: estadoDe(e), vence: D.fechaAR(e.vence), secciones: seccionesDe(e), confirmacion: D.CONFIRMACION,
  firmante: e.orden.firmante, mail: e.orden.mail, huella: huellaDe(e),
  ...(e.firma ? { firma: { nombre: e.firma.nombre, fecha: fechaHoraAR(e.firma.fecha), mail: e.firma.mail } } : {}),
});
// deps: { push(nombres, aviso) }
async function manejarPublico(req, res, gh, deps) {
  res.setHeader("Cache-Control", "no-store");
  try {
    let b = req.body;
    if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = {}; } }
    b = b && typeof b === "object" ? b : {};
    const token = String((req.query && req.query.t) || "");
    const noSirve = () => error(404, "Este enlace no es válido o fue reemplazado por uno nuevo. Pedile a SAT que te lo mande de nuevo.");
    if (!TOKEN_VALIDO.test(token)) throw noSirve();
    const buscar = (d) => {
      const e = d.ordenes.find((x) => x.token && x.token.length === token.length && crypto.timingSafeEqual(Buffer.from(x.token), Buffer.from(token)));
      if (!e || e.estado === "anulada") throw noSirve();
      return e;
    };
    const avisar = async (e, titulo, cuerpo) => { try { if (deps && deps.push) await Promise.race([deps.push([e.por], { titulo, cuerpo, url: "/" }), new Promise((r) => setTimeout(r, 3000))]); } catch (x) { /* el aviso es un extra */ } };

    if (req.method === "GET") {
      const e = buscar(await leer(gh));
      if (req.query.pdf) { await enviarPdf(res, e); return; }
      if (!e.visto && estadoDe(e) === "pendiente") {
        // Primera vez que la abre: queda anotado. Si falla, la ve igual.
        await modificar(gh, (d) => { const x = buscar(d); if (!x.visto) { x.visto = new Date().toISOString(); anotar(x, "El cliente abrió el enlace"); } return x; }, `Orden ${e.numero}: abierta por el cliente`).catch(() => {});
      }
      res.status(200).json(paraCliente(e));
      return;
    }
    if (req.method !== "POST") throw error(405, "Método no permitido");
    const firmable = (d) => {
      const e = buscar(d), est = estadoDe(e);
      if (est === "firmada") throw error(409, "Esta orden ya está firmada.");
      if (est === "vencida") throw error(410, "Esta orden venció. Pedile a SAT que te la mande de nuevo.");
      if (est !== "pendiente") throw error(409, "Ya pediste un cambio en esta orden. SAT te va a mandar una nueva.");
      return e;
    };

    if (b.accion === "cambio") {
      const texto = txt(b.texto, 1000);
      if (texto.length < 3) throw error(400, "Contanos qué hay que cambiar.");
      const e = await modificar(gh, (d) => { const x = firmable(d); x.estado = "cambio"; x.cambio = { texto, fecha: new Date().toISOString() }; anotar(x, `El cliente pidió un cambio: ${texto}`); return x; }, (x) => `Orden ${x.numero}: el cliente pidió un cambio`);
      await Promise.all([mandarMail("orden_cambio", { ...datosMail(e), texto }), avisar(e, `${e.orden.nombre} pidió un cambio`, `Orden ${e.numero}: ${texto.slice(0, 120)}`)]);
      res.status(200).json({ ok: true, orden: paraCliente(e) });
      return;
    }
    if (b.accion !== "firmar") throw error(400, "Acción desconocida");

    const nombre = txt(b.nombre, 100), dni = String(b.dni || "").replace(/\D/g, ""), mail = txt(b.mail, 150);
    if (b.acepta !== true) throw error(400, "Marcá la casilla para confirmar que estás de acuerdo.");
    if (nombre.split(" ").length < 2) throw error(400, "Escribí tu nombre y apellido.");
    if (dni.length < 7 || dni.length > 8) throw error(400, "Revisá el DNI: tiene que tener 7 u 8 números.");
    if (!D.mailValido(mail)) throw error(400, "Escribí un mail válido: ahí te mandamos tu copia.");
    const png = leerFirma(b.firma);
    if (!png) throw error(400, "Falta la firma (o no se pudo leer). Borrala y firmá de nuevo.");

    const previa = firmable(await leer(gh)), huella = huellaDe(previa);
    const cambio = () => error(409, "La orden cambió mientras la leías. Volvé a abrir el enlace para ver la versión nueva.");
    if (b.huella !== huella) throw cambio();
    const firma = {
      nombre, dni, mail, fecha: new Date().toISOString(), huella,
      ip: txt(((req.headers && (req.headers["x-forwarded-for"] || req.headers["x-real-ip"])) || "").toString().split(",")[0], 60),
      dispositivo: txt(req.headers && req.headers["user-agent"], 250),
    };
    firma.constancia = sha256([huella, nombre, dni, mail, firma.fecha, firma.ip, sha256(png)].join("|"));
    // 1) el PDF, 2) se marca firmada (solo si nadie la firmó ni la cambió en el medio), 3) los mails.
    let pdf;
    try {
      pdf = await require("./pdf-orden").generarOrdenPDF({ numero: previa.numero, fecha: D.fechaAR(ahoraAR(new Date(previa.creado))), secciones: seccionesDe(previa) },
        { ...firma, fecha_txt: fechaHoraAR(firma.fecha), via: previa.via === "mail" ? "mail" : "WhatsApp" }, png);
    } catch (err) { console.error("PDF de la orden:", err); throw error(500, "No se pudo armar el documento firmado. Probá de nuevo en un rato."); }
    const ruta = `ordenes/${previa.id}-${crypto.randomBytes(6).toString("hex")}.pdf`;
    await archivos.guardar(ruta, pdf, `Orden ${previa.numero} firmada`);
    let e = await modificar(gh, (d) => {
      const x = firmable(d);
      if (huellaDe(x) !== huella) throw cambio();
      x.estado = "firmada"; x.firma = firma; x.pdf = ruta;
      anotar(x, `Leída, aceptada y firmada por ${nombre}`);
      return x;
    }, (x) => `Orden ${x.numero} firmada por el cliente`);
    const [copias] = await Promise.all([mandarCopias(e, pdf), avisar(e, `${e.orden.nombre} firmó la orden`, `${e.numero} · ${D.pesos(D.totales(e.orden).total)}`)]);
    e = await modificar(gh, (d) => { const x = buscar(d); anotarCopias(x, copias); return x; }, `Orden ${e.numero}: copias enviadas`).catch(() => e);
    res.status(200).json({ ok: true, orden: paraCliente(e), copia_enviada: copias.cliente.ok });
  } catch (e) {
    if (!e.status) console.error("Firma de orden:", e);
    res.status(e.status || 500).json({ error: e.status ? e.message : "No se pudo completar. Probá de nuevo en un rato." });
  }
}

module.exports = { manejarAdmin, manejarPublico, _prueba: { archivos, huellaDe, hoyAR, sumarDias } };
