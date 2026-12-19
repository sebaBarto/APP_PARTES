// ============================================================
// FACTURAS EN MI SAT: las últimas 3 facturas de cada cliente, en PDF.
//
// De dónde salen:
//  1) Automático, una vez por día (cron de la mañana): se leen los ENVIADOS de
//     administracion@sat365.com.ar por IMAP en modo SOLO LECTURA (no borra, no mueve,
//     no marca nada) y se toman los PDF de las facturas.
//  2) Manual, desde el panel (Mi SAT → Facturas): se elige el cliente y se sube el PDF.
//
// A qué cliente va cada una:
//  - Por el mail del destinatario: mails que la oficina ya asignó antes (se aprenden)
//    y los mails de los clientes que quedaron en los partes de la APP.
//  - Por lo que dice adentro del PDF (número de cliente): pendiente de ver una factura real.
//  - Si no se sabe (o el mail es de varios clientes), queda en «Sin asignar» y la oficina
//    elige el cliente con un toque; el mail se recuerda para las próximas.
//
// Dónde se guardan: los PDF en Cloudflare R2 (bucket sat-archivos, carpeta facturas/),
// porque en el repo de datos lo borrado queda para siempre en el historial. El índice
// (qué factura es de quién) va en el repo de datos: mi-sat/facturas.json.
// Al entrar la 4ª factura de un cliente se borra la más vieja (también del R2).
//
// Variables de entorno:
//   MAIL_ADMIN_CLAVE (y opcional MAIL_ADMIN_USUARIO, MAIL_ADMIN_HOST)
//   R2_ACCOUNT_ID, R2_ACCESS_KEY, R2_SECRET_KEY (y opcional R2_BUCKET, por defecto sat-archivos)
// ============================================================
const crypto = require("crypto");

const RUTA = "mi-sat/facturas.json";
const POR_CLIENTE = 3;
const MAX_SIN_ASIGNAR = 300;
const MAX_PDF = 6 * 1024 * 1024;
const DIAS_PRIMERA_VEZ = 45;
const MAX_POR_VEZ = 60;

const baseVacia = () => ({ clientes: {}, sin_asignar: [], mails: {}, imap: null, ultima_revision: null });
const limpio = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);
const soloNum = (n) => String(n == null ? "" : n).replace(/\D/g, "").replace(/^0+/, "");
const mail = (m) => { const x = String(m || "").trim().toLowerCase(); return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x) ? x : ""; };
const nuevoId = () => "f" + Date.now().toString(36) + crypto.randomBytes(4).toString("hex");
const hashDe = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);
const esPdf = (buf) => Buffer.isBuffer(buf) && buf.length > 100 && buf.slice(0, 5).toString("latin1") === "%PDF-";
function normalizar(db) {
  const d = db && typeof db === "object" ? db : {};
  return {
    clientes: d.clientes && typeof d.clientes === "object" ? d.clientes : {},
    sin_asignar: Array.isArray(d.sin_asignar) ? d.sin_asignar : [],
    mails: d.mails && typeof d.mails === "object" ? d.mails : {},
    imap: d.imap || null,
    ultima_revision: d.ultima_revision || null,
  };
}

// ¿Es una factura? Por el asunto o el nombre del archivo. Los enviados también tienen
// presupuestos, órdenes y otros PDF: esos no se toman. (Se ajusta al ver una factura real.)
const NO_FACTURA = /presupuesto|orden|comodato|remito|recibo de sueldo|manual|catalogo|catálogo/i;
function pareceFactura(asunto, archivo) {
  const a = String(asunto || ""), f = String(archivo || "");
  if (NO_FACTURA.test(a) || NO_FACTURA.test(f)) return false;
  if (/factura|comprobante|fact\b|fc\s?[ab]?\b/i.test(a + " " + f)) return true;
  // Nombre con formato fiscal: punto de venta + correlativo (ej. 0003-00012345.pdf, FA_0003_00012345.pdf)
  return /(^|\D)\d{4,5}[-_ ]\d{6,8}(\D|$)/.test(f);
}

// ---------- índice (funciones puras, se prueban sin red) ----------
// Agrega una factura al cliente. Devuelve los ids que hay que borrar del R2
// (la más vieja si pasan de 3) o null si ya estaba (mismo PDF).
function agregarAlCliente(db, numero, fac) {
  const n = soloNum(numero);
  if (!n) throw new Error("Falta el número de cliente");
  const lista = Array.isArray(db.clientes[n]) ? db.clientes[n] : [];
  if (fac.hash && lista.some((x) => x.hash === fac.hash)) return null;
  const todas = [...lista, fac].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.subido_en).localeCompare(String(a.subido_en)));
  db.clientes[n] = todas.slice(0, POR_CLIENTE);
  return todas.slice(POR_CLIENTE).map((x) => x.id);
}
function quitarDelCliente(db, numero, id) {
  const n = soloNum(numero), lista = db.clientes[n] || [];
  const antes = lista.length;
  db.clientes[n] = lista.filter((x) => x.id !== id);
  if (!db.clientes[n].length) delete db.clientes[n];
  return antes !== (db.clientes[n] || []).length;
}
// Mapa mail → clientes: lo aprendido (asignaciones de la oficina) pisa a lo de los partes.
function mapaDeMails(db, partes) {
  const m = {};
  (Array.isArray(partes) ? partes : []).forEach((p) => {
    const e = mail(p && (p.cliente_email_usado || p.cliente_email)), n = soloNum(p && p.numero_cliente);
    if (e && n) (m[e] = m[e] || new Set()).add(n);
  });
  Object.entries(db.mails || {}).forEach(([e, n]) => { if (mail(e) && soloNum(n)) m[mail(e)] = new Set([soloNum(n)]); });
  return m;
}
// Cliente de una factura según los destinatarios: uno solo, o null (no se sabe o hay varios).
function clientePorMails(mapa, para) {
  const posibles = new Set();
  (para || []).map(mail).filter(Boolean).forEach((e) => (mapa[e] || []).forEach((n) => posibles.add(n)));
  return { numero: posibles.size === 1 ? [...posibles][0] : "", posibles: [...posibles].slice(0, 10) };
}
// Lo que se muestra de una factura (al cliente y en el panel).
const publica = (x) => ({ id: x.id, fecha: x.fecha, archivo: x.archivo, origen: x.origen, subido_en: x.subido_en, tam: x.tam || 0 });

// ---------- R2 ----------
let clienteR2 = null;
function r2Configurado() { return !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY && process.env.R2_SECRET_KEY); }
function almacen() {
  if (!r2Configurado()) return null;
  if (!clienteR2) {
    const { S3Client } = require("@aws-sdk/client-s3");
    clienteR2 = new S3Client({ region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: process.env.R2_ACCESS_KEY, secretAccessKey: process.env.R2_SECRET_KEY } });
  }
  const S3 = require("@aws-sdk/client-s3"), Bucket = process.env.R2_BUCKET || "sat-archivos", Key = (id) => `facturas/${id}.pdf`;
  return {
    guardar: (id, buf) => clienteR2.send(new S3.PutObjectCommand({ Bucket, Key: Key(id), Body: buf, ContentType: "application/pdf" })),
    leer: async (id) => { const r = await clienteR2.send(new S3.GetObjectCommand({ Bucket, Key: Key(id) })); return Buffer.from(await r.Body.transformToByteArray()); },
    borrar: (id) => clienteR2.send(new S3.DeleteObjectCommand({ Bucket, Key: Key(id) })).catch((e) => console.error("[facturas] no se pudo borrar", id, e.message)),
  };
}

// ---------- guardar una factura (R2 + índice) ----------
// destino: { numero } para un cliente, o { sin_asignar: { para, asunto, posibles } }.
async function guardarFactura({ gh, store, pdf, archivo, fecha, origen, por, destino }) {
  if (!esPdf(pdf)) throw new Error("El archivo no es un PDF");
  if (pdf.length > MAX_PDF) throw new Error("El PDF pesa más de 6 MB");
  const fac = { id: nuevoId(), fecha: /^\d{4}-\d{2}-\d{2}/.test(String(fecha || "")) ? String(fecha).slice(0, 10) : new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10), archivo: limpio(archivo, 120) || "factura.pdf", origen: origen === "mail" ? "mail" : "manual", subido_en: new Date().toISOString(), por: limpio(por, 60), hash: hashDe(pdf), tam: pdf.length };
  // Primero el índice (si el mismo PDF ya estaba no se sube de nuevo), después el archivo.
  let borrar = [], repetida = false;
  await modificar(gh, (db) => {
    borrar = []; repetida = false;
    if (destino && destino.numero) {
      const r = agregarAlCliente(db, destino.numero, { ...fac });
      if (r === null) { repetida = true; return null; }
      borrar = r;
    } else {
      if (db.sin_asignar.some((x) => x.hash === fac.hash) || Object.values(db.clientes).some((l) => l.some((x) => x.hash === fac.hash))) { repetida = true; return null; }
      const s = destino && destino.sin_asignar || {};
      db.sin_asignar.unshift({ ...fac, para: (s.para || []).map(mail).filter(Boolean).slice(0, 10), asunto: limpio(s.asunto, 160), posibles: (s.posibles || []).slice(0, 10) });
      borrar = db.sin_asignar.slice(MAX_SIN_ASIGNAR).map((x) => x.id);
      db.sin_asignar = db.sin_asignar.slice(0, MAX_SIN_ASIGNAR);
    }
    return db;
  }, `Mi SAT: factura ${destino && destino.numero ? "del cliente " + soloNum(destino.numero) : "sin asignar"}`, { antes: () => store.guardar(fac.id, pdf) });
  if (repetida) return { repetida: true };
  for (const id of borrar) await store.borrar(id);
  return { ok: true, id: fac.id, borradas: borrar.length };
}

// Lee, cambia y guarda el índice, reintentando si alguien lo cambió en el medio.
// «antes» corre una sola vez, antes del primer guardado (sube el PDF al R2).
async function modificar(gh, cambiar, mensaje, { antes } = {}) {
  let hecho = false;
  for (let intento = 0; intento < 6; intento++) {
    const { data, sha } = await gh.leer(RUTA, baseVacia());
    const db = cambiar(normalizar(data));
    if (!db) return null;
    if (antes && !hecho) { await antes(); hecho = true; }
    const r = await gh.escribir(RUTA, db, sha, mensaje);
    if (r.ok) return db;
    if (r.status !== 409 && r.status !== 422) throw new Error("No se pudo guardar el índice de facturas (" + r.status + ")");
    await new Promise((ok) => setTimeout(ok, 200 + Math.random() * 400 * (intento + 1)));
  }
  throw new Error("El servidor está ocupado, probá de nuevo");
}

// ---------- casilla de administración (enviados) ----------
let claveMala = 0;
function mailConfigurado() { return !!(process.env.MAIL_ADMIN_CLAVE && (process.env.MAIL_ADMIN_HOST || process.env.MAIL_ESTACION_HOST || process.env.SMTP_HOST)); }
async function leerEnviados(estado) {
  if (!mailConfigurado()) return { sinConfigurar: true, mails: [] };
  if (Date.now() - claveMala < 3600e3) return { error: "El servidor de mail rechazó la clave. Revisá MAIL_ADMIN_CLAVE en Vercel.", mails: [] };
  const host = process.env.MAIL_ADMIN_HOST || process.env.MAIL_ESTACION_HOST || process.env.SMTP_HOST;
  const { ImapFlow } = require("imapflow"), { simpleParser } = require("mailparser");
  const c = new ImapFlow({ host, port: 993, secure: true, auth: { user: process.env.MAIL_ADMIN_USUARIO || "administracion@sat365.com.ar", pass: process.env.MAIL_ADMIN_CLAVE }, logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 25000 });
  c.on("error", () => { /* el error llega por la promesa */ });
  try {
    await c.connect();
    const cajas = await c.list();
    const enviados = cajas.find((x) => x.specialUse === "\\Sent") || cajas.find((x) => /^(inbox[./])?(sent|enviados|sent items|elementos enviados)$/i.test(x.path));
    if (!enviados) return { error: "No se encontró la carpeta de Enviados en la casilla", mails: [] };
    const caja = await c.mailboxOpen(enviados.path, { readOnly: true });
    const validez = String(caja.uidValidity), sigue = estado && estado.validez === validez && estado.uid > 0;
    const uids = ((await c.search(sigue ? { uid: `${estado.uid + 1}:*` } : { since: new Date(Date.now() - DIAS_PRIMERA_VEZ * 864e5) }, { uid: true })) || []).filter((u) => !sigue || u > estado.uid).sort((a, b) => a - b);
    const tanda = uids.slice(0, MAX_POR_VEZ);
    // Primero solo la estructura: se bajan completos únicamente los mails que traen un PDF.
    const conPdf = [];
    if (tanda.length) {
      for await (const m of c.fetch(tanda, { bodyStructure: true }, { uid: true })) {
        const partes = []; const recorrer = (n) => { if (!n) return; partes.push(n); (n.childNodes || []).forEach(recorrer); };
        recorrer(m.bodyStructure);
        if (partes.some((p) => /pdf/i.test(p.type || "") || /\.pdf$/i.test((p.dispositionParameters && p.dispositionParameters.filename) || (p.parameters && p.parameters.name) || ""))) conPdf.push(m.uid);
      }
    }
    const mails = [];
    if (conPdf.length) {
      for await (const m of c.fetch(conPdf, { envelope: true, source: { maxLength: 15e6 } }, { uid: true })) {
        try {
          const p = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
          const para = [...(p.to ? [].concat(p.to).flatMap((x) => x.value || []) : []), ...(p.cc ? [].concat(p.cc).flatMap((x) => x.value || []) : [])].map((x) => x.address).filter(Boolean);
          const pdfs = (p.attachments || []).filter((a) => /pdf/i.test(a.contentType || "") || /\.pdf$/i.test(a.filename || "")).map((a) => ({ archivo: a.filename || "factura.pdf", pdf: a.content }));
          const fecha = p.date || m.envelope.date || new Date();
          mails.push({ uid: m.uid, fecha: new Date(new Date(fecha).getTime() - 3 * 3600e3).toISOString().slice(0, 10), para, asunto: p.subject || "", pdfs });
        } catch (e) { console.error("[facturas] no se pudo leer un mail:", e.message); }
      }
    }
    const hasta = uids.length > tanda.length ? tanda[tanda.length - 1] : Math.max(Number(caja.uidNext || 1) - 1, (sigue && estado.uid) || 0);
    return { mails, leidos: tanda.length, faltan: uids.length - tanda.length, estado: { validez, uid: hasta } };
  } catch (e) {
    if (e.authenticationFailed) { claveMala = Date.now(); return { error: "El servidor de mail rechazó la clave. Revisá MAIL_ADMIN_CLAVE en Vercel.", mails: [] }; }
    return { error: "No se pudo entrar a la casilla: " + String(e.message || e).slice(0, 120), mails: [] };
  } finally { try { await Promise.race([c.logout(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* ya estaba cerrada */ } try { c.close(); } catch (e) { /* nada */ } }
}

// Revisa los enviados y reparte las facturas. deps: { gh, store, leerPartes, leer (para pruebas) }.
async function revisarEnviados(deps) {
  const { gh } = deps, store = deps.store || almacen(), leerPartes = deps.leerPartes || leerPartesBackend;
  if (!store) return { sinConfigurar: "r2" };
  const { data } = await gh.leer(RUTA, baseVacia());
  const db = normalizar(data);
  const r = await (deps.leer || leerEnviados)(db.imap);
  if (r.sinConfigurar) return { sinConfigurar: "mail" };
  const resumen = { asignadas: 0, sin_asignar: 0, repetidas: 0, otros_pdf: 0, error: r.error || null, faltan: r.faltan || 0 };
  if (!r.error && (r.mails || []).length) {
    let partes = [];
    try { partes = await leerPartes(); } catch (e) { partes = []; }
    const mapa = mapaDeMails(db, partes);
    for (const m of r.mails) {
      for (const a of m.pdfs) {
        if (!pareceFactura(m.asunto, a.archivo)) { resumen.otros_pdf++; continue; }
        const quien = clientePorMails(mapa, m.para);
        try {
          const g = await guardarFactura({ gh, store, pdf: a.pdf, archivo: a.archivo, fecha: m.fecha, origen: "mail", por: "mail", destino: quien.numero ? { numero: quien.numero } : { sin_asignar: { para: m.para, asunto: m.asunto, posibles: quien.posibles } } });
          if (g.repetida) resumen.repetidas++; else if (quien.numero) resumen.asignadas++; else resumen.sin_asignar++;
        } catch (e) { console.error("[facturas] no se pudo guardar:", e.message); resumen.error = resumen.error || e.message; }
      }
    }
  }
  // Se anota hasta dónde se leyó (aunque no haya habido facturas).
  if (!r.error) await modificar(gh, (d) => { d.imap = r.estado; d.ultima_revision = { en: new Date().toISOString(), ...resumen }; return d; }, "Mi SAT: revisión de facturas enviadas");
  else await modificar(gh, (d) => { d.ultima_revision = { en: new Date().toISOString(), ...resumen }; return d; }, "Mi SAT: revisión de facturas enviadas").catch(() => {});
  return resumen;
}

// Partes de la APP (para el mail de cada cliente).
async function leerPartesBackend() {
  const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
  if (!BACKEND_NUEVO_URL) return [];
  const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, { headers: { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN || ""}` }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) return [];
  const d = await r.json();
  return Array.isArray(d) ? d : [];
}

// ---------- panel de administración ----------
async function manejarAdmin(req, res, autorizacion, gh, b, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  if (autorizacion.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
  const store = deps.store || almacen();
  try {
    if (req.method === "GET") {
      const { data } = await gh.leer(RUTA, baseVacia());
      const db = normalizar(data);
      if (req.query.ver) {
        if (!store) { res.status(500).json({ error: "Falta configurar el almacenamiento (R2)" }); return; }
        const id = String(req.query.ver);
        const existe = db.sin_asignar.some((x) => x.id === id) || Object.values(db.clientes).some((l) => l.some((x) => x.id === id));
        if (!existe) { res.status(404).json({ error: "No existe esa factura" }); return; }
        res.status(200).json({ base64: (await store.leer(id)).toString("base64") });
        return;
      }
      if (req.query.numero) { res.status(200).json({ facturas: (db.clientes[soloNum(req.query.numero)] || []).map(publica) }); return; }
      res.status(200).json({
        configurado: { mail: mailConfigurado(), r2: !!store },
        sin_asignar: db.sin_asignar.map((x) => ({ ...publica(x), para: x.para, asunto: x.asunto, posibles: x.posibles })),
        clientes_con_facturas: Object.keys(db.clientes).length,
        facturas: Object.values(db.clientes).reduce((t, l) => t + l.length, 0),
        mails_aprendidos: Object.keys(db.mails).length,
        ultima_revision: db.ultima_revision,
      });
      return;
    }
    if (!store) { res.status(500).json({ error: "Falta configurar el almacenamiento de facturas (R2) en Vercel" }); return; }
    const por = autorizacion.nombre || "Oficina";
    if (b.accion === "subir") {
      const numero = soloNum(b.numero_cliente);
      if (!numero) { res.status(400).json({ error: "Elegí el cliente" }); return; }
      const pdf = Buffer.from(String(b.base64 || "").replace(/^data:[^,]*,/, ""), "base64");
      const g = await guardarFactura({ gh, store, pdf, archivo: b.archivo, fecha: b.fecha, origen: "manual", por, destino: { numero } });
      res.status(200).json(g.repetida ? { ok: true, repetida: true } : g);
      return;
    }
    if (b.accion === "asignar") {
      const numero = soloNum(b.numero_cliente);
      if (!numero) { res.status(400).json({ error: "Elegí el cliente" }); return; }
      let borrar = [], noEsta = false;
      await modificar(gh, (db) => {
        const x = db.sin_asignar.find((f) => f.id === b.id);
        if (!x) { noEsta = true; return null; }
        db.sin_asignar = db.sin_asignar.filter((f) => f.id !== b.id);
        const { para, asunto, posibles, ...fac } = x;
        borrar = agregarAlCliente(db, numero, { ...fac, asignada_por: por }) || [x.id];
        // Recordar el mail del destinatario para las próximas facturas (si es uno solo).
        if (b.recordar !== false && para && para.length === 1) db.mails[para[0]] = numero;
        return db;
      }, `Mi SAT: factura asignada al cliente ${numero} (por ${por})`);
      if (noEsta) { res.status(404).json({ error: "Esa factura ya no está en la lista" }); return; }
      for (const id of borrar) await store.borrar(id);
      res.status(200).json({ ok: true });
      return;
    }
    if (b.accion === "descartar" || b.accion === "borrar") {
      let quitado = false;
      await modificar(gh, (db) => {
        if (b.accion === "descartar") { const n = db.sin_asignar.length; db.sin_asignar = db.sin_asignar.filter((f) => f.id !== b.id); quitado = n !== db.sin_asignar.length; }
        else quitado = quitarDelCliente(db, b.numero_cliente, b.id);
        return quitado ? db : null;
      }, `Mi SAT: factura ${b.accion === "descartar" ? "descartada" : "borrada"} (por ${por})`);
      if (!quitado) { res.status(404).json({ error: "Esa factura ya no está" }); return; }
      await store.borrar(String(b.id));
      res.status(200).json({ ok: true });
      return;
    }
    if (b.accion === "olvidar_mail") {
      await modificar(gh, (db) => { if (!db.mails[mail(b.mail)]) return null; delete db.mails[mail(b.mail)]; return db; }, "Mi SAT: mail de facturas olvidado");
      res.status(200).json({ ok: true });
      return;
    }
    if (b.accion === "revisar") {
      res.status(200).json(await revisarEnviados({ gh, store, leerPartes: deps.leerPartes, leer: deps.leer }));
      return;
    }
    res.status(400).json({ error: "Acción desconocida" });
  } catch (e) { res.status(500).json({ error: String(e.message || e).slice(0, 200) }); }
}

// ---------- portal (el cliente con su sesión de Mi SAT) ----------
async function facturasDelCliente(gh, numero) {
  try { const { data } = await gh.leer(RUTA, baseVacia()); return (normalizar(data).clientes[soloNum(numero)] || []).map((x) => ({ id: x.id, fecha: x.fecha, archivo: x.archivo })); } catch (e) { return []; }
}
async function pdfDelCliente(gh, numero, id, store = almacen()) {
  const { data } = await gh.leer(RUTA, baseVacia());
  const fac = (normalizar(data).clientes[soloNum(numero)] || []).find((x) => x.id === id);
  if (!fac || !store) return null;
  return { archivo: fac.archivo, base64: (await store.leer(fac.id)).toString("base64") };
}

module.exports = { RUTA, POR_CLIENTE, manejarAdmin, revisarEnviados, facturasDelCliente, pdfDelCliente, guardarFactura, _prueba: { agregarAlCliente, quitarDelCliente, mapaDeMails, clientePorMails, pareceFactura, normalizar, esPdf } };
