// Función serverless de Vercel — guarda y lee el historial de partes
// completados. Ya corta al backend nuevo (Cloudflare + D1) en vez de
// leer/escribir un archivo en GitHub — la lógica de reintentos por
// conflicto de escritura que tenía antes ya no hace falta, D1 no
// tiene ese problema (cada guardado es independiente).
//
// La app sigue mandando y esperando los nombres de campo de siempre
// (id_parte, tecnico2, descuento como un solo valor) — acá se
// traducen hacia/desde los nombres reales de la tabla nueva, que son
// distintos en varios casos (encontrado revisando la estructura real
// de la base, no de memoria).
//
// Variables de entorno reutilizadas:
//   SERVICIOS_API_TOKEN, BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN
//   Para el mail de cierre de instalación (reutiliza las mismas ya
//   configuradas para los demás mails):
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS

const nodemailer = require("nodemailer");

let transporterCache = null;
function getTransporter() {
  if (transporterCache) return transporterCache;
  const puerto = Number(process.env.SMTP_PORT || 465);
  transporterCache = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: puerto,
    secure: puerto === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 8000,
  });
  return transporterCache;
}

function escapeHtmlMail(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Convierte un número con formato argentino ("$ 12.345,67", "35000")
// a un número limpio — o null si no se puede interpretar.
function numeroLimpio(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  if (typeof valor === "number") return valor;
  const limpio = String(valor).replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const n = parseFloat(limpio);
  return isNaN(n) ? null : n;
}

// App -> backend nuevo (al guardar un parte)
function mapearHaciaBackendNuevo(v) {
  return {
    id: v.id_parte || v.id || undefined, // si no viene, el backend nuevo genera uno
    numero_servicio: v.numero_servicio || "",
    tipo_servicio: v.tipo_servicio || "",
    cliente: v.cliente || "",
    numero_cliente: v.numero_cliente || "",
    direccion: v.direccion || "",
    localidad: v.localidad || "",
    cliente_email: v.cliente_email || "",
    tarea: v.tarea || "",
    materiales: v.materiales || "",
    materiales_otros: v.materiales_retirados || v.materiales_otros || "",
    sim_instalada_texto: v.sim_instalada_texto || "",
    tecnico: v.tecnico || "",
    tecnico_segundo: v.tecnico2 || "",
    fecha: v.fecha || "",
    hora_entrada: v.hora_entrada || "",
    hora_salida: v.hora_salida || "",
    es_instalacion: !!v.es_instalacion,
    observaciones: v.observaciones || "",
    imprevisto: v.imprevisto || "",
    importe: numeroLimpio(v.importe),
    descuento_tipo: v.descuento || "",
    // Antes esto intentaba sacar el % de descuento del TEXTO de
    // v.descuento (la etiqueta, ej. "50%" o "Por presupuesto N°
    // 123") -- con "Por presupuesto N° 123" terminaba guardando 123
    // como si fuera un 123% de descuento. Ahora la app manda el
    // número limpio directamente (v.descuento_pct), sin tener que
    // adivinarlo de un texto.
    descuento_pct: numeroLimpio(v.descuento_pct),
    numero_presupuesto: v.numero_presupuesto || "",
    costo_final: numeroLimpio(v.costo_final),
    forma_pago: v.forma_pago || "",
    firma_aclaracion: v.firma_aclaracion || "",
    firma_cargo: v.firma_cargo || "",
    foto_ref: v.foto_ref || "",
    firma_img_ref: v.firma_img_ref || "",
    claves: JSON.stringify(Array.isArray(v.claves) ? v.claves : []),
  };
}

// Backend nuevo -> app (al leer el historial completo)
function mapearDesdeBackendNuevo(p, rebotados = {}) {
  let claves = [];
  try { claves = JSON.parse(p.claves || "[]"); } catch (err) { claves = []; }
  return {
    id_parte: p.id,
    numero_servicio: p.numero_servicio || "",
    cliente: p.cliente || "",
    numero_cliente: p.numero_cliente || "",
    direccion: p.direccion || "",
    localidad: p.localidad || "",
    // Para sugerirlo en el próximo parte del mismo cliente y no volver a pedírselo.
    // El que rebotó no se sugiere más (o se cambia por el corregido).
    cliente_email: require("../lib/rebotes").mailVigente(p.cliente_email, rebotados),
    // Para ofrecer los datos de quien ya firmó otras veces.
    firma_aclaracion: p.firma_aclaracion || "",
    firma_cargo: p.firma_cargo || "",
    tarea: p.tarea || "",
    observaciones: p.observaciones || "",
    // Para saber de cuándo es la batería y qué sistema tiene (equipo-utils.js).
    materiales: [p.materiales, p.materiales_otros].filter(Boolean).join(", ").slice(0, 600),
    tecnico: p.tecnico || "",
    tecnico2: p.tecnico_segundo || "",
    fecha: p.fecha || "",
    hora_entrada: p.hora_entrada || "",
    hora_salida: p.hora_salida || "",
    es_instalacion: !!p.es_instalacion,
    importe: p.importe,
    descuento: p.descuento_tipo || "",
    numero_presupuesto: p.numero_presupuesto || "",
    costo_final: p.costo_final,
    forma_pago: p.forma_pago || "",
    imprevisto: p.imprevisto || "",
    registrado_en: p.creado_en || p.actualizado_en || "",
    pasado_sistema_offline: !!p.pasado_sistema_offline,
    pasado_sistema_por: p.pasado_sistema_por || "",
    pasado_sistema_en: p.pasado_sistema_en || "",
    claves,
  };
}

// PDFs del plano de la instalación (los arma la APP al cerrar y los sube
// a documentos/<id>.pdf del repo de datos).
async function leerPlanosPdf(planos) {
  const { GITHUB_DATA_TOKEN, GITHUB_DATA_REPO } = process.env;
  const out = [];
  if (!GITHUB_DATA_TOKEN || !GITHUB_DATA_REPO || !Array.isArray(planos)) return out;
  for (const p of planos.slice(0, 6)) {
    const id = String((p && p.id) || "");
    if (!/^[a-f0-9]{16}$/.test(id)) continue;
    try {
      const r = await fetch(`https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/documentos/${id}.pdf`, { headers: { Authorization: `Bearer ${GITHUB_DATA_TOKEN}`, Accept: "application/vnd.github.raw" } });
      if (!r.ok) continue;
      const nombre = String((p && p.nombre) || "Plano").replace(/[^\wÁÉÍÓÚÑáéíóúñ .-]+/g, "_").slice(0, 60) || "Plano";
      out.push({ filename: `${nombre}.pdf`, content: Buffer.from(await r.arrayBuffer()), contentType: "application/pdf" });
    } catch (e) {
      console.error("No se pudo adjuntar el plano " + id, e);
    }
  }
  return out;
}
// ¿La oficina quiere que el cliente también reciba el plano? (config.json)
async function planoAlClienteActivo() {
  const { GITHUB_DATA_TOKEN, GITHUB_DATA_REPO } = process.env;
  if (!GITHUB_DATA_TOKEN || !GITHUB_DATA_REPO) return false;
  try {
    const r = await fetch(`https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/config.json`, { headers: { Authorization: `Bearer ${GITHUB_DATA_TOKEN}`, Accept: "application/vnd.github.raw" } });
    if (!r.ok) return false;
    return !!(await r.json()).plano_mail_cliente;
  } catch (e) { return false; }
}

async function mandarMailResumenInstalacion(instalacionId, backendUrl, headersBackendNuevo, planos) {
  const r = await fetch(`${backendUrl}/api/instalaciones/${encodeURIComponent(instalacionId)}`, { headers: headersBackendNuevo });
  if (!r.ok) throw new Error("No se pudo leer el detalle de la instalación para el mail");
  const inst = await r.json();

  const formatearFecha = (f) => {
    if (!f) return "";
    const [y, m, d] = f.split("-");
    return `${d}/${m}/${y}`;
  };

  const diasHtml = (inst.dias || []).map((d, idx) => {
    const linkEntrada = (d.lat_llegada && d.lng_llegada) ? ` (<a href="https://www.google.com/maps?q=${d.lat_llegada},${d.lng_llegada}">ver ubicación</a>)` : "";
    const linkSalida = (d.lat_salida && d.lng_salida) ? ` (<a href="https://www.google.com/maps?q=${d.lat_salida},${d.lng_salida}">ver ubicación</a>)` : "";
    return `<li>Día ${idx + 1} (${formatearFecha(d.fecha_llegada)}) — <b>${escapeHtmlMail(d.tecnico)}</b>: entrada ${escapeHtmlMail(d.hora_llegada)}${linkEntrada}${d.hora_salida ? `, salida ${escapeHtmlMail(d.hora_salida)}${linkSalida}` : ""}</li>`;
  }).join("") || "<li>Sin días registrados.</li>";

  const zonasHtml = (inst.zonas || []).map((z) => `<li>Zona ${escapeHtmlMail(z.numero)} — ${escapeHtmlMail(z.descripcion)}</li>`).join("") || "<li>Sin zonas cargadas.</li>";
  const canalesHtml = (inst.canales || []).map((c) => `<li>Canal ${escapeHtmlMail(c.numero)} — ${escapeHtmlMail(c.descripcion)}</li>`).join("") || "<li>Sin canales cargados.</li>";

  // Las fotos se adjuntan directo al mail (no solo un link) — así
  // queda todo accesible sin tener que entrar al sistema.
  const adjuntos = [];
  for (const nombre of inst.fotos || []) {
    try {
      const rFoto = await fetch(`${backendUrl}/api/instalaciones/${encodeURIComponent(instalacionId)}/fotos/${encodeURIComponent(nombre)}`, { headers: headersBackendNuevo });
      if (rFoto.ok) {
        const buffer = Buffer.from(await rFoto.arrayBuffer());
        adjuntos.push({ filename: nombre, content: buffer });
      }
    } catch (errFoto) {
      console.error(`No se pudo adjuntar la foto ${nombre}:`, errFoto);
    }
  }
  const adjuntosPlano = await leerPlanosPdf(planos);
  adjuntos.unshift(...adjuntosPlano);

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; color:#101820;">
      <h2 style="margin-bottom:4px;">Instalación cerrada: ${escapeHtmlMail(inst.cliente)}</h2>
      <p style="color:#6B7680; margin-top:0;">
        ${escapeHtmlMail(inst.direccion || "")}<br>
        Técnico: ${escapeHtmlMail(inst.tecnico)} — Abierta el ${formatearFecha(inst.fecha)}
      </p>
      <h3>Días trabajados</h3>
      <ul>${diasHtml}</ul>
      <h3>Zonas de alarma</h3>
      <ul>${zonasHtml}</ul>
      <h3>Canales de cámaras</h3>
      <ul>${canalesHtml}</ul>
      ${inst.observaciones ? `<h3>Observaciones</h3><p style="background:#F4F5F0; border-radius:8px; padding:12px 14px;">${escapeHtmlMail(inst.observaciones)}</p>` : ""}
      <h3>Plano de la instalación</h3>
      <p>${adjuntosPlano.length ? `${adjuntosPlano.length === 1 ? "Va adjunto" : adjuntosPlano.length + " planos adjuntos"} en PDF (${adjuntosPlano.map((a) => escapeHtmlMail(a.filename)).join(", ")}).` : "Sin plano cargado."}</p>
      <h3>Fotos</h3>
      <p>${(inst.fotos || []).length > 0 ? `${inst.fotos.length} foto(s) adjunta(s) a este mail.` : "Sin fotos cargadas."}</p>
    </div>
  `;

  const transporter = getTransporter();
  await transporter.sendMail({
    from: process.env.SMTP_USER,
    to: "instalacion@sat365.com.ar",
    subject: `Instalación cerrada — ${inst.cliente}`,
    html,
    attachments: adjuntos,
  });

  // Copia al cliente, si dejó su mail al abrir la instalación — una
  // versión más simple (sin GPS ni el detalle técnico interno), como
  // confirmación de que el trabajo quedó terminado. Best-effort: si
  // esto falla, no revierte nada — el mail a oficina ya salió bien,
  // que es lo que importa de verdad.
  const emailValido = typeof inst.cliente_email === "string" && /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(inst.cliente_email.trim());
  if (emailValido) {
    const planoCliente = adjuntosPlano.length > 0 && (await planoAlClienteActivo());
    try {
      const htmlCliente = `
        <div style="font-family: Arial, Helvetica, sans-serif; color:#101820;">
          <h2 style="margin-bottom:4px;">✔ Instalación finalizada</h2>
          <p style="color:#6B7680; margin-top:0;">
            ${escapeHtmlMail(inst.direccion || "")}<br>
            Técnico: ${escapeHtmlMail(inst.tecnico)}
          </p>
          <p>Te confirmamos que tu instalación quedó completa. Resumen de lo instalado:</p>
          <h3>Zonas de alarma</h3>
          <ul>${zonasHtml}</ul>
          <h3>Canales de cámaras</h3>
          <ul>${canalesHtml}</ul>
          ${planoCliente ? "<p>Te adjuntamos el plano de la instalación en PDF.</p>" : ""}
          <p style="color:#6B7680; margin-top:20px;">Cualquier consulta, contactanos a través de www.sat365.com.ar.</p>
        </div>
      `;
      await transporter.sendMail({
        from: `"Servicio Técnico SAT" <${process.env.SMTP_USER}>`,
        to: inst.cliente_email.trim(),
        subject: `Tu instalación quedó completa — ${inst.cliente}`,
        html: htmlCliente,
        attachments: planoCliente ? adjuntosPlano : [],
      });
    } catch (errCliente) {
      console.error("No se pudo mandar la copia al cliente del resumen de instalación:", errCliente);
    }
  }
}

async function atenderLlavePc(req, res, token) {
  const SP = require("../lib/sistema-pc");
  const llave = SP.leerLlavePc(token);
  const gh = require("../lib/tareas").ghDatos();
  let vigente = false;
  try { if (llave && gh) vigente = SP.llaveVigente((await gh.leer(SP.RUTA_LLAVES, [])).data, llave); } catch (e) { res.status(502).json({ error: "No se pudo verificar la llave" }); return; }
  if (vigente && !SP.puedeAutocompletar(llave.nombre)) vigente = false;
  if (!vigente) { res.status(401).json({ error: "Llave no válida o anulada. Generá una nueva en el panel de admin." }); return; }
  const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
  const hb = { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}` };
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET" && req.query && req.query.tipo === "para_sistema") {
      const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, { headers: hb });
      if (!r.ok) { res.status(502).json({ error: "No se pudo leer el historial" }); return; }
      const out = SP.buscarParaSistema(await r.json(), { numero_servicio: req.query.numero_servicio, numero_cliente: req.query.numero_cliente });
      if (req.query.formato === "txt") { res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.status(200).send(SP.comoTexto(out)); return; }
      res.status(200).json(out);
      return;
    }
    // Pedidos del panel para la PC (botón «Guardar servicios en la APP»): la PC pregunta cada 30 s.
    if (req.method === "GET" && req.query && req.query.tipo === "pc_pedido") {
      const PP = require("../lib/pedido-pc");
      const r = await PP.conArchivo(gh, (db) => { const t = PP.tomar(db, Date.now()); return t.cambio ? t : { ...t, sinEscribir: true }; }, "PC tomó un pedido");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.status(200).send(r.pedido ? `pedido=1\nid=${r.pedido.id}\naccion=${r.pedido.accion}\npor=${String(r.pedido.por).replace(/\r?\n/g, " ")}\n` : "pedido=0\n");
      return;
    }
    const body = req.method === "POST" ? (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}) : {};
    if (req.method === "POST" && body.accion === "pc_pedido_resultado" && body.id) {
      const PP = require("../lib/pedido-pc");
      const r = await PP.conArchivo(gh, (db) => { const t = PP.terminar(db, { id: String(body.id), ok: body.ok === true || body.ok === "1", mensaje: body.mensaje }, Date.now()); return t.aceptado ? t : { ...t, sinEscribir: true }; }, "PC terminó un pedido");
      res.status(r.aceptado ? 200 : 409).json({ ok: r.aceptado });
      return;
    }
    if (req.method === "POST" && body.accion === "marcar_pasado_sistema" && body.id_parte) {
      const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes/${encodeURIComponent(body.id_parte)}/marcar-pasado-sistema`, {
        method: "POST", headers: { ...hb, "Content-Type": "application/json" },
        body: JSON.stringify({ pasado: body.pasado !== false && body.pasado !== "0", tecnico: llave.nombre }),
      });
      res.status(r.status).json(await r.json().catch(() => ({})));
      return;
    }
    res.status(403).json({ error: "Esa llave solo sirve para autocompletar el sistema" });
  } catch (e) {
    res.status(500).json({ error: "Error: " + e.message });
  }
}

module.exports = require("../lib/auditoria").conAuditoria("historial", async (req, res) => {
  // Encuesta de satisfacción — se llama desde un link dentro del
  // mail que recibe el cliente, así que NO puede pedir el token de
  // acceso (el cliente no lo tiene, ni debería). Por eso se maneja
  // ANTES del control de autorización de acá abajo, como única
  // excepción de todo este archivo.
  if (req.method === "GET" && req.query && req.query.tipo === "encuesta") {
    const { parte, puntaje } = req.query;
    const escHtml = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const paginaHtml = (titulo, mensaje) => `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titulo}</title>
<style>body{font-family:system-ui,sans-serif;background:#101820;color:#fff;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;text-align:center;padding:24px;}
.caja{max-width:360px;} .emoji{font-size:56px;margin-bottom:16px;} h1{font-size:20px;margin:0 0 8px;} p{color:#B5BDC4;font-size:15px;}</style>
</head><body><div class="caja"><div class="emoji">${titulo.includes("Gracias") ? "✅" : "⚠️"}</div><h1>${titulo}</h1><p>${mensaje}</p></div></body></html>`;

    try {
      const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
      // El link lo arma el mail al cliente: N° de parte SAT-AAAAMMDD-HHMMSS-NNN y puntaje 1 a 5.
      // Cualquier otra cosa se rechaza (si no, se podía meter HTML en el aviso a la oficina).
      if (!/^SAT-\d{8}-\d{6}-\d{3}$/.test(String(parte || "")) || !/^[1-5]$/.test(String(puntaje || "")) || !BACKEND_NUEVO_URL || !BACKEND_NUEVO_TOKEN) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.status(400).send(paginaHtml("No se pudo registrar", "El link no es válido."));
        return;
      }
      const RL = require("../lib/registro-llaves");
      if (!RL.util.pasaTope("enc|" + RL.util.ipDe(req), { n: 10, ms: 10 * 60 * 1000 })) {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.status(429).send(paginaHtml("Demasiados intentos", "Probá de nuevo en unos minutos."));
        return;
      }
      // Se busca el parte para sacarle cliente/técnico/fecha (para
      // el reporte de admin.html) — si no se encuentra, igual se
      // registra la calificación solo con el puntaje.
      let cliente = "", tecnico = "", fechaParte = "";
      try {
        const rParte = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, { headers: { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}` } });
        const partes = await rParte.json();
        const encontrado = (Array.isArray(partes) ? partes : []).find((p) => p.id === parte);
        if (encontrado) { cliente = encontrado.cliente || ""; tecnico = encontrado.tecnico || ""; fechaParte = encontrado.fecha || ""; }
      } catch (err) { /* no es grave si esto falla, se guarda igual */ }

      const rEncuesta = await fetch(`${BACKEND_NUEVO_URL}/api/encuestas`, {
        method: "POST",
        headers: { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ parte_id: parte, puntaje, cliente, tecnico, fecha_parte: fechaParte }),
      });
      const dataEncuesta = await rEncuesta.json();

      // Alerta a la oficina si la calificación es baja (1 o 2) — no
      // crítico, si el mail falla no debe afectar la respuesta al
      // cliente, que ya calificó bien igual.
      if (!dataEncuesta.ya_calificado && Number(puntaje) <= 2 && process.env.OFICINA_EMAIL) {
        try {
          const transporter = getTransporter();
          await transporter.sendMail({
            from: `"Servicio Técnico SAT" <${process.env.SMTP_USER}>`,
            to: process.env.OFICINA_EMAIL,
            subject: `⚠️ Calificación baja (${puntaje}/5) — ${cliente || "cliente sin identificar"}`,
            html: `
              <div style="font-family: Arial, Helvetica, sans-serif; color:#101820;">
                <h2 style="margin-bottom:4px;">⚠️ Un cliente calificó mal un servicio</h2>
                <p><b>Puntaje:</b> ${puntaje}/5</p>
                <p><b>Cliente:</b> ${escHtml(cliente) || "sin identificar"}</p>
                <p><b>Técnico:</b> ${escHtml(tecnico) || "sin identificar"}</p>
                <p><b>Fecha del parte:</b> ${escHtml(fechaParte) || "sin identificar"}</p>
                <p><b>N° de parte:</b> ${parte}</p>
              </div>
            `,
          });
        } catch (errMail) {
          console.error("No se pudo mandar la alerta de encuesta baja (no crítico):", errMail);
        }
      }

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (dataEncuesta.ya_calificado) {
        res.status(200).send(paginaHtml("Ya habías calificado este servicio", "Gracias igual por tu tiempo."));
      } else {
        res.status(200).send(paginaHtml("¡Gracias por tu calificación!", "Nos ayuda mucho a seguir mejorando el servicio."));
      }
    } catch (err) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.status(500).send(paginaHtml("No se pudo registrar", "Intentá de nuevo más tarde."));
    }
    return;
  }

  const authHeader = req.headers["authorization"] || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  // Llave de la PC (programita que autocompleta el sistema SAT): solo puede leer partes
  // «para el sistema» y marcarlos como pasados. Nada más.
  if (token.startsWith("p1.")) { await atenderLlavePc(req, res, token); return; }
  const quienAuth = require("../lib/sesion").autorizar(req);
  if (!quienAuth) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
  if (!BACKEND_NUEVO_URL || !BACKEND_NUEVO_TOKEN) {
    res.status(500).json({ error: "Faltan variables de entorno del backend nuevo por configurar en Vercel" });
    return;
  }
  const headersBackendNuevo = { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}` };

  if (req.method === "GET") {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      // Estado del último pedido a la PC de la oficina (para el botón del panel).
      if (req.query && req.query.tipo === "pc_pedido_estado") {
        if (quienAuth.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
        const PP = require("../lib/pedido-pc");
        const gh = require("../lib/tareas").ghDatos();
        if (!gh) { res.status(500).json({ error: "Falta configurar el repo de datos" }); return; }
        res.status(200).json(PP.estado((await gh.leer(PP.RUTA, null)).data, Date.now()));
        return;
      }
      // Foto individual de una instalación — devuelve la imagen en
      // sí (binario), no JSON, igual que hace planos.js con los PDF.
      if (req.query && req.query.tipo === "foto-instalacion" && req.query.id && req.query.nombre) {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(req.query.id)}/fotos/${encodeURIComponent(req.query.nombre)}`, { headers: headersBackendNuevo });
        if (r.status === 404) {
          res.status(404).json({ error: "No se encontró esa foto" });
          return;
        }
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo descargar la foto" });
          return;
        }
        const buffer = Buffer.from(await r.arrayBuffer());
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("Cache-Control", "private, max-age=3600");
        res.status(200).send(buffer);
        return;
      }
      // ?tipo=parte&id=X trae UN parte completo, con TODAS las
      // columnas sin recortar (a diferencia del listado normal, que
      // pasa por mapearDesdeBackendNuevo y deja afuera cosas como
      // materiales, importe detallado, firma, foto, etc. — para no
      // sobrecargar la lista). Reutiliza el mismo /api/partes que ya
      // se pide para el listado, no hace falta nada nuevo del backend.
      if (req.query && req.query.tipo === "parte" && req.query.id) {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, { headers: headersBackendNuevo });
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo leer el parte" });
          return;
        }
        const partes = await r.json();
        const encontrado = (Array.isArray(partes) ? partes : []).find((p) => p.id === req.query.id);
        if (!encontrado) {
          res.status(404).json({ error: "No se encontró ese parte" });
          return;
        }
        let claves = [];
        try { claves = JSON.parse(encontrado.claves || "[]"); } catch (err) { claves = []; }
        res.status(200).json({ ...encontrado, claves });
        return;
      }
      // ?tipo=stock trae el historial de stock en vez del de partes
      // (mismo archivo, para no gastar otro de los 12 slots de Vercel).
      // ?tipo=linea_tiempo&numero_cliente=X&cliente=Nombre&direccion=Y — todo lo que pasó
      // con un cliente (servicios, batería, presupuestos, pedidos, SIMs...) para la ficha.
      if (req.query && req.query.tipo === "linea_tiempo") {
        const LT = require("../lib/linea-tiempo");
        const cliente = { numero_cliente: String(req.query.numero_cliente || "").slice(0, 20), nombre: String(req.query.cliente || "").slice(0, 120), direccion: String(req.query.direccion || "").slice(0, 150) };
        if (!cliente.numero_cliente && !cliente.nombre) { res.status(400).json({ error: "Falta el cliente" }); return; }
        const fuentes = await LT.leerFuentes({ backendUrl: BACKEND_NUEVO_URL, headers: headersBackendNuevo, forzar: req.query.forzar === "1" });
        res.status(200).json({ eventos: LT.armarEventos(cliente, fuentes), incompletas: fuentes.incompletas });
        return;
      }
      if (req.query && req.query.tipo === "stock") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/stock`, { headers: headersBackendNuevo });
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo leer el historial de stock" });
          return;
        }
        res.status(200).json(await r.json());
        return;
      }
      // ?tipo=instalaciones (lista) o ?tipo=instalacion&id=X (detalle completo)
      if (req.query && req.query.tipo === "instalaciones") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones`, { headers: headersBackendNuevo });
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo leer el listado de instalaciones" });
          return;
        }
        res.status(200).json(await r.json());
        return;
      }
      if (req.query && req.query.tipo === "instalacion" && req.query.id) {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(req.query.id)}`, { headers: headersBackendNuevo });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (req.query && req.query.tipo === "instalacion_abierta") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/abierta?tecnico=${encodeURIComponent(req.query.tecnico || "")}`, { headers: headersBackendNuevo });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (req.query && req.query.tipo === "instalaciones_abiertas") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/abiertas`, { headers: headersBackendNuevo });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (req.query && req.query.tipo === "encuestas") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/encuestas`, { headers: headersBackendNuevo });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      // Comodatos: la tabla real ya tiene una columna por dato
      // (comodatario, direccion, articulos, firma_*, etc.) — no hay
      // ningún "detalle" JSON que desarmar, así que esto es un
      // passthrough directo.
      if (req.query && req.query.tipo === "comodatos") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/comodatos`, { headers: headersBackendNuevo });
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo leer el listado de comodatos" });
          return;
        }
        const data = await r.json();
        res.status(200).json(Array.isArray(data) ? data : []);
        return;
      }
      if (req.query && req.query.tipo === "guardia_historial") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/guardia-historial`, { headers: headersBackendNuevo });
        if (!r.ok) {
          res.status(502).json({ error: "No se pudo leer el historial de guardias" });
          return;
        }
        const data = await r.json();
        res.status(200).json(Array.isArray(data) ? data : []);
        return;
      }
      if (req.query && req.query.tipo === "claves_cliente") {
        const qs = req.query.numero_cliente ? `?numero_cliente=${encodeURIComponent(req.query.numero_cliente)}` : "";
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes/claves-cliente${qs}`, { headers: headersBackendNuevo });
        const data = await r.json().catch(() => null);
        // Se suman las que cargó la oficina desde el panel (si no se pueden leer, quedan las de los partes).
        const CA = require("../lib/claves-admin");
        let admin = { clientes: {} };
        try { admin = await CA.leerClavesAdmin(); } catch (e) { admin = { clientes: {} }; }
        if (!r.ok && !Object.keys(admin.clientes).length) { res.status(r.status).json(data || { error: "No se pudieron leer las claves" }); return; }
        res.status(200).json(CA.unirClaves(r.ok ? data : (req.query.numero_cliente ? {} : []), admin.clientes, req.query.numero_cliente));
        return;
      }
      const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, { headers: headersBackendNuevo });
      if (!r.ok) {
        res.status(502).json({ error: "No se pudo leer el historial" });
        return;
      }
      const [partes, rebotados] = await Promise.all([r.json(), require("../lib/rebotes").correcciones()]);
      res.status(200).json((Array.isArray(partes) ? partes : []).map((p) => mapearDesdeBackendNuevo(p, rebotados)));
    } catch (err) {
      res.status(500).json({ error: "Error interno al leer el historial" });
    }
    return;
  }

  if (req.method === "POST") {
    try {
      let body = req.body;
      if (typeof body === "string") body = JSON.parse(body);
      if (!body || typeof body !== "object") {
        res.status(400).json({ error: "Falta el registro a guardar" });
        return;
      }

      // Claves de un cliente cargadas por la oficina (solo desde el panel de administración).
      if (body.accion === "claves_admin") {
        if (quienAuth.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
        if (!["agregar", "editar", "borrar"].includes(body.operacion)) { res.status(400).json({ error: "Operación inválida" }); return; }
        try {
          await require("../lib/claves-admin").guardarClaveAdmin({ ...body, accion: body.operacion }, quienAuth.nombre || "Oficina");
          res.status(200).json({ ok: true });
        } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
        return;
      }

      // Marcar/desmarcar "pasado a mi sistema" — un pedido chico y
      // aparte, no un parte nuevo (se distingue por este campo, para
      // no gastar otro de los 12 slots de funciones de Vercel).
      // Botón del panel: dejarle un pedido a la PC de la oficina (lo toma el programita de la PC).
      if (body.accion === "pc_pedido") {
        if (quienAuth.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
        const PP = require("../lib/pedido-pc");
        const gh = require("../lib/tareas").ghDatos();
        if (!gh) { res.status(500).json({ error: "Falta configurar el repo de datos" }); return; }
        try {
          const r = await PP.conArchivo(gh, (db) => { const p = PP.pedir(db, String(body.pc_accion || ""), quienAuth.nombre || "Oficina", Date.now()); return p.nuevo ? p : { ...p, sinEscribir: true }; }, "Pedido para la PC de la oficina");
          res.status(200).json({ ok: true, nuevo: r.nuevo, pedido: r.pedido });
        } catch (err) { res.status(err.status || 500).json({ error: err.message }); }
        return;
      }

      // Genera (o reemplaza) la llave de esta persona para el programita de la PC.
      if (body.accion === "llave_pc" || body.accion === "llave_pc_anular") {
        const SP = require("../lib/sistema-pc");
        if (quienAuth.tipo !== "sesion" || quienAuth.rol !== "admin" || !SP.puedeAutocompletar(quienAuth.nombre)) { res.status(403).json({ error: "El autocompletado del sistema SAT no está habilitado para tu usuario" }); return; }
        const gh = require("../lib/tareas").ghDatos();
        if (!gh) { res.status(500).json({ error: "Falta configurar el repo de datos" }); return; }
        for (let intento = 0; intento < 3; intento++) {
          const { data, sha } = await gh.leer(SP.RUTA_LLAVES, []);
          const lista = (Array.isArray(data) ? data : []).filter((x) => x && x.nombre !== quienAuth.nombre);
          let nueva = null;
          if (body.accion === "llave_pc") { nueva = SP.crearLlavePc(quienAuth.nombre); if (!nueva) { res.status(500).json({ error: "Falta la clave del servidor" }); return; } lista.push({ id: nueva.id, nombre: quienAuth.nombre, creada: new Date().toISOString() }); }
          const w = await gh.escribir(SP.RUTA_LLAVES, lista, sha, `Llave PC de ${quienAuth.nombre}: ${nueva ? "nueva" : "anulada"}`);
          if (w.ok) { res.status(200).json(nueva ? { ok: true, llave: nueva.llave } : { ok: true }); return; }
          if (w.status !== 409 && w.status !== 422) break;
        }
        res.status(502).json({ error: "No se pudo guardar la llave. Probá de nuevo." });
        return;
      }

      if (body.accion === "marcar_pasado_sistema") {
        if (!body.id_parte) {
          res.status(400).json({ error: "Falta el id del parte" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes/${encodeURIComponent(body.id_parte)}/marcar-pasado-sistema`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ pasado: !!body.pasado, tecnico: body.tecnico || "" }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }

      // Igual, pero para el historial de stock.
      if (body.accion === "marcar_pasado_sistema_stock") {
        if (!body.id) {
          res.status(400).json({ error: "Falta el id del movimiento" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/stock/${encodeURIComponent(body.id)}/marcar-pasado-sistema`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ pasado: !!body.pasado, tecnico: body.tecnico || "" }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }

      // Guarda los movimientos de stock de un parte (uno por
      // material que tuvo movimiento) — se manda junto con el parte,
      // desde la misma pantalla de completar servicio.
      if (body.accion === "guardar_stock") {
        if (!body.parte_id || !Array.isArray(body.movimientos)) {
          res.status(400).json({ error: "Falta parte_id o la lista de movimientos" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/stock`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ parte_id: body.parte_id, movimientos: body.movimientos }),
        });
        const textoRespuestaStock = await r.text();
        let dataStock;
        try {
          dataStock = JSON.parse(textoRespuestaStock);
        } catch (errParse) {
          console.error("[historial] El backend nuevo devolvió algo que no es JSON al guardar stock:", r.status, textoRespuestaStock.slice(0, 500));
          res.status(502).json({ error: "El backend nuevo devolvió una respuesta inválida al guardar stock", status: r.status, cuerpo: textoRespuestaStock.slice(0, 300) });
          return;
        }
        res.status(r.status).json(dataStock);
        return;
      }

      // ---------- Instalación (zonas/canales/fotos) ----------
      if (body.accion === "crear_instalacion") {
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (body.accion === "cerrar_instalacion") {
        if (!body.instalacion_id) {
          res.status(400).json({ error: "Falta instalacion_id" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(body.instalacion_id)}/cerrar`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ observaciones: body.observaciones || "" }),
        });
        const data = await r.json();
        if (!r.ok || !data.ok) {
          res.status(r.status).json(data);
          return;
        }

        // Se manda el mail de resumen ANTES de responder — para
        // asegurarse de que termina de mandarse (las funciones de
        // Vercel pueden cortarse apenas se manda la respuesta). Si el
        // mail falla, no se le muestra error al técnico — el cierre
        // en sí ya fue exitoso, eso es lo importante para él.
        try {
          await mandarMailResumenInstalacion(body.instalacion_id, BACKEND_NUEVO_URL, headersBackendNuevo, body.planos_pdf);
        } catch (errMail) {
          console.error("No se pudo mandar el mail de resumen de instalación:", errMail);
        }

        res.status(200).json(data);
        return;
      }
      if (body.accion === "borrar_instalacion") {
        if (!body.instalacion_id) {
          res.status(400).json({ error: "Falta instalacion_id" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(body.instalacion_id)}/borrar`, {
          method: "POST",
          headers: headersBackendNuevo,
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (body.accion === "guardar_items_instalacion") {
        if (!body.instalacion_id || !body.tipo) {
          res.status(400).json({ error: "Falta instalacion_id o tipo" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(body.instalacion_id)}/items`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ tipo: body.tipo, items: body.items }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (body.accion === "subir_foto_instalacion") {
        if (!body.instalacion_id || !body.base64) {
          res.status(400).json({ error: "Falta instalacion_id o la foto" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(body.instalacion_id)}/fotos`, {
          method: "POST",
          headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
          body: JSON.stringify({ nombre_archivo: body.nombre_archivo, base64: body.base64 }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }
      if (body.accion === "borrar_foto_instalacion") {
        if (!body.instalacion_id || !body.nombre) {
          res.status(400).json({ error: "Falta instalacion_id o nombre" });
          return;
        }
        const r = await fetch(`${BACKEND_NUEVO_URL}/api/instalaciones/${encodeURIComponent(body.instalacion_id)}/fotos/${encodeURIComponent(body.nombre)}/borrar`, {
          method: "POST",
          headers: headersBackendNuevo,
        });
        const data = await r.json();
        res.status(r.status).json(data);
        return;
      }

      const registro = mapearHaciaBackendNuevo(body);
      const r = await fetch(`${BACKEND_NUEVO_URL}/api/partes`, {
        method: "POST",
        headers: { ...headersBackendNuevo, "Content-Type": "application/json" },
        body: JSON.stringify(registro),
      });
      const textoRespuesta = await r.text();
      let data;
      try {
        data = JSON.parse(textoRespuesta);
      } catch (errParse) {
        // El backend nuevo devolvió algo que no es JSON (por ejemplo,
        // una página de error de Cloudflare) — antes esto tiraba una
        // excepción que caía en el catch genérico, sin dejar ver el
        // motivo real. Ahora se registra el texto crudo tal cual vino.
        console.error("[historial] El backend nuevo devolvió algo que no es JSON:", r.status, textoRespuesta.slice(0, 500));
        res.status(502).json({ error: "El backend nuevo devolvió una respuesta inválida", status: r.status, cuerpo: textoRespuesta.slice(0, 300) });
        return;
      }
      if (!r.ok) {
        console.error("[historial] El backend nuevo rechazó el parte:", r.status, JSON.stringify(data));
        res.status(502).json({ error: "No se pudo guardar en el historial", detail: data });
        return;
      }
      res.status(200).json({ ok: true, id_parte: data.id });
    } catch (err) {
      console.error("[historial] Error interno al guardar el historial:", err.message || err);
      res.status(500).json({ error: "Error interno al guardar el historial", detail: String(err.message || err) });
    }
    return;
  }

  res.setHeader("Allow", "GET, POST");
  res.status(405).json({ error: "Método no permitido" });
});
