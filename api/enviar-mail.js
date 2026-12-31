// Función serverless de Vercel — manda los mails de los partes (copia
// a oficina y copia al cliente) por SMTP directo, usando la casilla
// propia de la empresa (serviciotecnico@sat365.com.ar, alojada en
// DonWeb) en vez de EmailJS — para no depender de ningún límite
// mensual de envíos de un tercero.
//
// Variables de entorno necesarias:
//   SERVICIOS_API_TOKEN (ya existente)
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, OFICINA_EMAIL

const nodemailer = require("nodemailer");

// ---------- Motor de plantillas chico ----------
// Mismo formato que ya usaban las plantillas de EmailJS:
//   {{variable}}      -> texto (se escapa, por las dudas)
//   {{{variable}}}    -> HTML sin escapar (para la firma, que ya viene
//                        como un <img> armado)
//   {{#variable}}...{{/variable}}  -> bloque que solo se muestra si
//                        esa variable vino con algo cargado
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Valida que el mail del cliente tenga forma de mail de verdad, sin
// espacios ni saltos de línea — esto evita que alguien pueda inyectar
// destinatarios extra o cabeceras falsas escribiendo algo raro en el
// campo de mail del cliente (ej: "x@x.com\nBcc: otro@mail.com").
function esEmailValido(email) {
  return typeof email === "string" && /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email.trim());
}

function renderTemplate(html, datos) {
  // Se repite para resolver bloques adentro de otros bloques (ej.: el descuento adentro de los costos).
  for (let i = 0, antes = null; i < 5 && antes !== html; i++) {
    antes = html;
    html = html.replace(/\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, clave, contenido) =>
      datos[clave] ? contenido : ""
    );
  }
  html = html.replace(/\{\{\{(\w+)\}\}\}/g, (_, clave) => (datos[clave] != null ? String(datos[clave]) : ""));
  html = html.replace(/\{\{(\w+)\}\}/g, (_, clave) => (datos[clave] != null ? escapeHtml(datos[clave]) : ""));
  return html;
}

// ---------- Piezas comunes de las plantillas ----------
// Hechas con tablas y estilos en línea (lo único que respetan Gmail, Outlook y
// los clientes de mail del celular). La de oficina además se puede volver a
// leer pegando su texto en el panel («Recuperar un parte desde el mail»): por
// eso cada dato va en su propia fila «Etiqueta | valor» y los títulos de las
// secciones no cambian de nombre.
const LOGO_URL = "https://raw.githubusercontent.com/sebaBarto/APP_PARTES/main/icons/logo.png";
const FUENTE = "Arial, Helvetica, sans-serif";
const C = { tinta: "#101820", gris: "#6B7680", linea: "#E3E6DF", fondo: "#F4F5F0", acento: "#F5A623", acentoOsc: "#B5772A", blanco: "#FFFFFF" };

const titulo = (emoji, texto, color) =>
  `<div style="font-family:${FUENTE}; color:${color || C.acentoOsc}; font-size:11px; font-weight:bold; letter-spacing:1.2px; text-transform:uppercase; margin:0 0 8px;">${emoji} ${texto}</div>`;
const fila = (etiqueta, valor, ultima) =>
  `<tr><td style="padding:9px 14px; color:${C.gris}; font-size:13px; width:150px; vertical-align:top;${ultima ? "" : ` border-bottom:1px solid ${C.linea};`}">${etiqueta}</td><td style="padding:9px 14px; color:${C.tinta}; font-size:14px; vertical-align:top;${ultima ? "" : ` border-bottom:1px solid ${C.linea};`}">${valor}</td></tr>`;
const tarjeta = (filas) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.linea}; border-radius:10px; border-collapse:separate; overflow:hidden;">${filas}</table>`;
const caja = (contenido, extra) =>
  `<div style="font-family:${FUENTE}; color:${C.tinta}; font-size:14px; line-height:1.6; background:${C.fondo}; border-radius:10px; padding:14px 16px; white-space:pre-line;${extra || ""}">${contenido}</div>`;
const seccion = (contenido, pad) => `<tr><td style="padding:${pad || "18px 28px 0"};">${contenido}</td></tr>`;
const cabecera = (tituloMail) => `
        <tr>
          <td style="background:${C.tinta}; padding:22px 28px 20px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:middle;"><img src="${LOGO_URL}" alt="SAT" height="30" style="display:block; height:30px; border:0;"></td>
                <td align="right" style="vertical-align:middle; font-family:'Courier New', monospace; color:#9AA3A9; font-size:13px;">N° {{id_parte}}</td>
              </tr>
            </table>
            <div style="font-family:${FUENTE}; color:${C.blanco}; font-size:22px; font-weight:bold; margin:18px 0 8px;">${tituloMail}</div>
            <span style="display:inline-block; background:${C.acento}; color:${C.tinta}; font-family:${FUENTE}; font-size:11px; font-weight:bold; letter-spacing:0.6px; text-transform:uppercase; border-radius:20px; padding:4px 12px;">{{tipo_servicio}}</span>
          </td>
        </tr>
        <tr><td style="background:${C.acento}; height:4px; line-height:4px; font-size:0;">&nbsp;</td></tr>`;
const firma = (texto) => `
          ${titulo("✍️", texto)}
          <div style="border:1px solid ${C.linea}; border-radius:10px; padding:16px; text-align:center;">
            <div style="display:inline-block;">{{{firma_img}}}</div>
            <div style="border-top:1px solid #C7CCC3; width:220px; margin:6px auto 8px;"></div>
            <div style="color:${C.tinta}; font-size:13px; font-weight:bold; font-family:${FUENTE};">{{firma_aclaracion}}</div>
            {{#firma_cargo}}<div style="color:${C.gris}; font-size:12px; font-family:${FUENTE}; margin-top:2px;">{{firma_cargo}}</div>{{/firma_cargo}}
          </div>`;
const marco = (preheader, filas) => `
<div style="display:none; max-height:0; overflow:hidden; mso-hide:all; font-size:1px; color:${C.fondo};">${preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.fondo}; padding:24px 10px; font-family:${FUENTE};">
  <tr>
    <td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:${C.blanco}; border-radius:14px; overflow:hidden; border:1px solid #D8DCD4; max-width:600px; width:100%;">
${filas}
      </table>
    </td>
  </tr>
</table>`;
const filasCostos = (etiquetaTotal) => `
              {{#importe}}${fila("Importe del servicio", `<span style="font-family:'Courier New', monospace;">{{importe}}</span>`)}{{/importe}}
              {{#tiene_descuento}}${fila("Descuento aplicado", "{{descuento}}")}{{/tiene_descuento}}
              {{#forma_pago}}${fila("Forma de pago", "{{{forma_pago_chip}}}")}{{/forma_pago}}
              {{#costo_final}}<tr><td style="padding:12px 14px; background:${C.tinta}; color:#C9CFD3; font-size:13px; font-weight:bold; width:150px;">${etiquetaTotal}</td><td style="padding:12px 14px; background:${C.tinta}; color:${C.acento}; font-size:18px; font-weight:bold; font-family:'Courier New', monospace;">{{costo_final}}</td></tr>{{/costo_final}}`;

// ---------- Plantilla: copia a la oficina ----------
const PLANTILLA_OFICINA = marco("{{cliente}} · {{fecha_larga}} · {{tecnico}}", `
${cabecera("Parte técnico")}
${seccion(`${titulo("👤", "Datos del cliente")}${tarjeta(
  fila("Cliente", "<b>{{cliente}}</b>") +
  fila("Dirección", `<a href="{{direccion_maps_link}}" style="color:${C.tinta}; text-decoration:underline;">{{direccion}}</a> 📍`) +
  fila("Localidad", "{{localidad}}") +
  fila("Copia al cliente", "{{cliente_email_status}}", true))}`, "24px 28px 0")}
${seccion(`${titulo("🔧", "Datos del servicio")}${tarjeta(
  fila("Técnico", "{{tecnico}}") +
  "{{#tecnico2}}" + fila("2° Técnico", "{{tecnico2}}") + "{{/tecnico2}}" +
  fila("Fecha", "{{fecha_larga}}") +
  fila("Horario", "{{hora_entrada}} a {{hora_salida}}{{#tiempo_transcurrido}} · {{tiempo_transcurrido}}{{/tiempo_transcurrido}}", true))}`)}
${seccion(`${titulo("📝", "Tarea realizada")}${caja("{{tarea}}", ` border-left:4px solid ${C.acento};`)}`)}
{{#mostrar_tarea_pedida}}${seccion(`${titulo("📋", "Lo que se pidió", C.gris)}${caja("{{tarea_pedida}}", ` color:${C.gris}; font-size:13px; background:${C.blanco}; border:1px dashed #C7CCC3;`)}`)}{{/mostrar_tarea_pedida}}
{{#materiales}}${seccion(`${titulo("📦", "Materiales utilizados")}${caja("{{materiales}}")}`)}{{/materiales}}
{{#materiales_retirados}}${seccion(`${titulo("📤", "Materiales retirados")}${caja("{{materiales_retirados}}")}`)}{{/materiales_retirados}}
{{#sim_instalada_texto}}${seccion(`${titulo("📶", "SIM instalada")}${caja("{{sim_instalada_texto}}")}`)}{{/sim_instalada_texto}}
{{#tiene_claves}}${seccion(`${titulo("🔑", "Claves y códigos (uso interno — no se le envía al cliente)", "#C0392B")}${caja("{{{claves_html}}}", " background:#FCEEEC; border:1px solid #E4B8B2; white-space:normal;")}`)}{{/tiene_claves}}
{{#tiene_costos}}${seccion(`${titulo("💰", "Costos")}${tarjeta(filasCostos("Costo final al cliente"))}`)}{{/tiene_costos}}
{{#observaciones}}${seccion(`${titulo("🗒️", "Observaciones")}${caja("{{observaciones}}")}`)}{{/observaciones}}
{{#imprevisto}}${seccion(`${titulo("⚠️", "Imprevisto")}${caja("⚠ {{imprevisto}}", " background:#FDF3E1; border:1px solid #F2D29B;")}`)}{{/imprevisto}}
{{#foto_link}}${seccion(`${titulo("📷", "Foto")}<a href="{{foto_link}}" style="display:block;"><img src="{{foto_link}}" alt="Foto del servicio" width="220" style="display:block; width:220px; max-width:100%; height:auto; border-radius:10px; border:1px solid #D8DCD4;" /></a>`)}{{/foto_link}}
${seccion(firma("Firma del cliente"), "18px 28px 26px")}
        <tr><td style="background:${C.tinta}; padding:14px 28px; color:#9AA3A9; font-size:11px; font-family:'Courier New', monospace; text-align:center;">
          Generado automáticamente por la app de partes técnicos
        </td></tr>`);

// ---------- Plantilla: copia al cliente ----------
const CARAS = [["😞", "Malo"], ["🙁", "Regular"], ["😐", "Bien"], ["🙂", "Muy bien"], ["😄", "Excelente"]];
const PLANTILLA_CLIENTE = marco("Resumen del servicio técnico del {{fecha_larga}}", `
${cabecera("Servicio realizado")}
${seccion(`<div style="font-family:${FUENTE}; color:${C.tinta}; font-size:17px; font-weight:bold; margin-bottom:6px;">Hola {{cliente}}:</div>
          <div style="font-family:${FUENTE}; color:#3A444C; font-size:14px; line-height:1.6;">Te enviamos el resumen del servicio que realizamos{{#fecha_larga}} el <b>{{fecha_larga}}</b>{{/fecha_larga}}. Guardalo como comprobante.</div>`, "26px 28px 4px")}
${seccion(`${titulo("🔧", "Datos del servicio")}${tarjeta(
  fila("Dirección", `<a href="{{direccion_maps_link}}" style="color:${C.tinta}; text-decoration:underline;">{{direccion}}</a>{{#localidad}}, {{localidad}}{{/localidad}}`) +
  fila("Técnico", "{{tecnico}}{{#tecnico2}} y {{tecnico2}}{{/tecnico2}}") +
  fila("Fecha", "{{fecha_larga}}") +
  fila("Horario", "{{hora_entrada}} a {{hora_salida}}", true))}`)}
${seccion(`${titulo("📝", "Qué hicimos")}${caja("{{tarea}}", ` border-left:4px solid ${C.acento};`)}`)}
{{#materiales}}${seccion(`${titulo("📦", "Materiales utilizados")}${caja("{{materiales}}")}`)}{{/materiales}}
{{#tiene_costos}}${seccion(`${titulo("💰", "Costos")}${tarjeta(filasCostos("Total"))}`)}{{/tiene_costos}}
{{#observaciones}}${seccion(`${titulo("🗒️", "Observaciones")}${caja("{{observaciones}}")}`)}{{/observaciones}}
${seccion(firma("Tu firma de conformidad"))}
${seccion(`<div style="background:${C.fondo}; border-radius:12px; padding:18px 12px; text-align:center;">
            <div style="font-family:${FUENTE}; color:${C.tinta}; font-size:15px; font-weight:bold;">¿Cómo te resultó nuestro servicio?</div>
            <div style="font-family:${FUENTE}; color:${C.gris}; font-size:12px; margin:4px 0 12px;">Tocá una carita: nos ayuda a mejorar.</div>
            <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
              ${CARAS.map(([cara, txt], i) => `<td align="center" style="padding:0 4px;"><a href="{{encuesta_link_${i + 1}}}" style="display:block; text-decoration:none; background:${C.blanco}; border:1px solid ${C.linea}; border-radius:10px; padding:8px 6px; width:56px;"><span style="font-size:26px; line-height:30px;">${cara}</span><br><span style="font-family:${FUENTE}; font-size:10px; color:${C.gris};">${txt}</span></a></td>`).join("")}
            </tr></table>
          </div>`, "22px 28px 26px")}
        <tr><td style="background:${C.tinta}; padding:20px 28px; text-align:center; font-family:${FUENTE};">
          <div style="color:${C.blanco}; font-size:14px; font-weight:bold;">Gracias por confiar en nosotros</div>
          <div style="color:#9AA3A9; font-size:12px; margin-top:6px; line-height:1.6;">Servicio Técnico SAT · Si tenés alguna consulta, respondé este mail.</div>
          <a href="https://www.sat365.com.ar" style="display:inline-block; margin-top:8px; color:${C.acento}; font-size:12px; font-weight:bold; text-decoration:none;">www.sat365.com.ar</a>
        </td></tr>`);

// ---------- Ayudas para enriquecer los datos antes de renderizar ----------

// Colores de la "etiqueta" de forma de pago — para reconocerla de un
// vistazo, sin tener que leer el texto.
const COLORES_FORMA_PAGO = {
  PAGADO: { bg: "#E8F5E9", fg: "#2E7D32" },
  TRANSFIERE: { bg: "#E3F2FD", fg: "#1565C0" },
  "PAGA CON ABONO": { bg: "#FFF3E0", fg: "#B5772A" },
  DEBITO: { bg: "#E3F2FD", fg: "#1565C0" },
  "PAGA EN OF": { bg: "#FFF3E0", fg: "#B5772A" },
};

function armarEtiquetaFormaPago(formaPago) {
  if (!formaPago) return "";
  const colores = COLORES_FORMA_PAGO[formaPago] || { bg: "#F4F5F0", fg: "#6B7680" };
  return `<span style="display:inline-block; background:${colores.bg}; color:${colores.fg}; font-size:12px; font-weight:bold; font-family:Arial, Helvetica, sans-serif; border-radius:20px; padding:4px 12px;">${escapeHtml(formaPago)}</span>`;
}

function armarLinkMapa(direccion, localidad) {
  const consulta = [direccion, localidad].filter(Boolean).join(", ");
  if (!consulta) return "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(consulta)}`;
}

// Completa el objeto de datos con los campos "derivados" (etiqueta de
// pago con color, link de mapa) que van a usar las plantillas — así
// no hay que repetir esta lógica en cada plantilla.
// Arma el HTML de la lista de claves/códigos cargados (puede haber
// varios, cada uno con su propio título) — se inserta ya armado en
// la plantilla de oficina, porque el mini-motor de plantillas no
// sabe recorrer listas.
function armarHtmlClaves(claves) {
  if (!Array.isArray(claves) || claves.length === 0) return "";
  return claves.map((c) => {
    const detalle = [
      c.usuario && `<div>&nbsp;&nbsp;<b>Usuario:</b> ${escapeHtml(c.usuario)}</div>`,
      c.clave && `<div>&nbsp;&nbsp;<b>Clave:</b> ${escapeHtml(c.clave)}</div>`,
      c.codigo && `<div>&nbsp;&nbsp;<b>Código de verificación:</b> ${escapeHtml(c.codigo)}</div>`,
    ].filter(Boolean).join("");
    return `<div style="margin-bottom:8px; padding-bottom:8px; border-bottom:1px dashed #E4B8B2;">
      <div style="font-weight:bold;">${escapeHtml(c.titulo || "Sin título")}</div>
      ${detalle}
    </div>`;
  }).join("");
}

// "2026-11-20" -> "Jueves 20/11/2026" (sin pasar por la zona horaria del servidor).
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
function fechaLarga(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso || "");
  const dia = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return `${DIAS[dia]} ${m[3]}/${m[2]}/${m[1]}`;
}
const normalizarTexto = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function enriquecerDatos(datos) {
  const linkEncuesta = (puntaje) =>
    `https://app-partes-sat15.vercel.app/api/historial?tipo=encuesta&parte=${encodeURIComponent(datos.id_parte || "")}&puntaje=${puntaje}`;
  return {
    ...datos,
    forma_pago_chip: armarEtiquetaFormaPago(datos.forma_pago),
    direccion_maps_link: armarLinkMapa(datos.direccion, datos.localidad),
    cliente_email_status: datos.cliente_email_usado
      ? `Sí, a ${datos.cliente_email_usado}`
      : "No se cargó mail del cliente — no se le mandó copia",
    fecha_larga: fechaLarga(datos.fecha),
    tiene_descuento: !!datos.descuento && !/^sin descuento$/i.test(String(datos.descuento).trim()),
    tiene_costos: !!(datos.importe || datos.costo_final || datos.forma_pago),
    // La tarea que había asignado la oficina, solo si es distinta de lo que se hizo.
    mostrar_tarea_pedida: !!datos.tarea_pedida && normalizarTexto(datos.tarea_pedida) !== normalizarTexto(datos.tarea),
    tiene_claves: Array.isArray(datos.claves) && datos.claves.length > 0,
    claves_html: armarHtmlClaves(datos.claves),
    encuesta_link_1: linkEncuesta(1),
    encuesta_link_2: linkEncuesta(2),
    encuesta_link_3: linkEncuesta(3),
    encuesta_link_4: linkEncuesta(4),
    encuesta_link_5: linkEncuesta(5),
  };
}

// Envuelve el HTML de la plantilla en un documento completo con meta
// viewport — ayuda a que los clientes de mail en el celular lo
// escalen bien, en vez de forzar el ancho fijo de 600px.
function envolverDocumento(cuerpo) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Servicio Técnico SAT</title>
</head>
<body style="margin:0; padding:0;">
${cuerpo}
</body>
</html>`;
}

let transporterCache = null;
function getTransporter() {
  if (transporterCache) return transporterCache;
  const puerto = Number(process.env.SMTP_PORT || 465);
  transporterCache = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: puerto,
    secure: puerto === 465, // 465 = SSL directo; 587 usaría STARTTLS (secure:false)
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 8000,
  });
  return transporterCache;
}

module.exports = async (req, res) => {
  const authHeader = req.headers["authorization"] || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  const quien = require("../lib/sesion").autorizar(req);
  if (!quien) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  // ?estado=<id> — ¿la copia al cliente llegó o rebotó? (lib/rebotes.js)
  if (req.method === "GET" && req.query && req.query.estado) {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json(await require("../lib/rebotes").estadoParaApp(String(req.query.estado)));
    return;
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    res.status(405).json({ error: "Método no permitido" });
    return;
  }
  // Con la sesión de una persona (APP o panel) solo se mandan los mails del parte
  // (a la oficina y al cliente); el diagnóstico, solo la oficina. Los demás (avisos de
  // llaves, constancias, claves nuevas, estación de monitoreo) los manda el servidor
  // con su propia clave: así una sesión robada no sirve para mandar mails a nombre de SAT.
  if (quien.tipo === "sesion") {
    let b0 = req.body;
    if (typeof b0 === "string") { try { b0 = JSON.parse(b0); } catch (e) { b0 = {}; } }
    const t0 = (b0 || {}).tipo;
    const permitido = t0 === "oficina" || t0 === "cliente" || (t0 === "diagnostico-smtp" && quien.rol === "admin");
    if (!permitido) { res.status(403).json({ error: "Este mail lo manda solo el servidor" }); return; }
  }

  // Diagnóstico SMTP — verifica la conexión sin mandar ningún mail real,
  // y devuelve el error exacto si algo falla.
  let body = req.body;
  if (typeof body === "string") try { body = JSON.parse(body); } catch (e) { body = {}; }
  if ((body || {}).tipo === "diagnostico-smtp") {
    try {
      const transporter = getTransporter();
      await transporter.verify();
      res.status(200).json({
        ok: true,
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT,
        user: process.env.SMTP_USER,
        mensaje: "Conexión SMTP verificada correctamente — el servidor acepta credenciales.",
      });
    } catch (err) {
      res.status(200).json({
        ok: false,
        host: process.env.SMTP_HOST,
        port: process.env.SMTP_PORT,
        user: process.env.SMTP_USER,
        error: err.message || String(err),
        code: err.code || null,
        responseCode: err.responseCode || null,
      });
    }
    return;
  }

  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
    res.status(500).json({ error: "Faltan variables de entorno de SMTP por configurar en Vercel" });
    return;
  }

  try {
    let body = req.body;
    if (typeof body === "string") body = JSON.parse(body);
    const { tipo, datos } = body || {};
    if (!tipo || !datos) {
      res.status(400).json({ error: "Faltan datos (tipo o datos)" });
      return;
    }

    let destinatario, asunto, html;
    const datosEnriquecidos = enriquecerDatos(datos);
    if (tipo === "oficina") {
      destinatario = process.env.OFICINA_EMAIL;
      if (!destinatario) {
        res.status(500).json({ error: "Falta configurar OFICINA_EMAIL en Vercel" });
        return;
      }
      asunto = `Parte técnico ${datos.id_parte || ""} - ${datos.cliente || ""}`;
      html = renderTemplate(PLANTILLA_OFICINA, datosEnriquecidos);
    } else if (tipo === "solicitud_publica") {
      // Aviso del formulario público de "pedir servicio" (clientes
      // fuera de horario) — va fijo a estas dos casillas, sin
      // depender de ninguna variable de entorno nueva.
      destinatario = "ventas@sat365.com.ar,tecnica@sat365.com.ar";
      asunto = `📞 Nuevo pedido de servicio — ${datos.cliente || "sin nombre"}`;
      html = envolverDocumento(`
        <h2 style="margin-top:0;">Nuevo pedido desde el formulario web</h2>
        <p><b>Cliente:</b> ${escapeHtml(datos.cliente || "")}</p>
        <p><b>Teléfono:</b> ${escapeHtml(datos.telefono || "")}</p>
        ${datos.direccion ? `<p><b>Dirección:</b> ${escapeHtml(datos.direccion)}</p>` : ""}
        ${datos.tarea ? `<p><b>Qué necesita:</b> ${escapeHtml(datos.tarea)}</p>` : ""}
        <p style="color:#6B7680; font-size:13px;">Ya quedó registrado en Agenda de emergencia — este mail es solo un aviso, no hace falta cargarlo de nuevo.</p>
      `);
    } else if (tipo === "interes_mi_sat") {
      // "Quiero sumar…" desde Mi SAT: un cliente pide que ventas lo contacte.
      destinatario = "ventas@sat365.com.ar";
      asunto = `🛒 Mi SAT: ${datos.producto || "consulta"} — ${datos.cliente || ""}`;
      html = envolverDocumento(`
        <h2 style="margin-top:0;">Un cliente quiere que lo contacten</h2>
        <p><b>Le interesa:</b> ${escapeHtml(datos.producto || "")}</p>
        <p><b>Cliente:</b> ${escapeHtml(datos.cliente || "")}</p>
        ${datos.telefono ? `<p><b>Teléfono:</b> ${escapeHtml(datos.telefono)}</p>` : ""}
        ${datos.direccion ? `<p><b>Dirección:</b> ${escapeHtml(datos.direccion)}</p>` : ""}
        ${datos.horario ? `<p><b>Cuándo llamarlo:</b> ${escapeHtml(datos.horario)}</p>` : ""}
        ${datos.comentario ? `<p><b>Comentario:</b> ${escapeHtml(datos.comentario)}</p>` : ""}
        <p style="color:#6B7680; font-size:13px;">También figura en admin → Portal de clientes → Interesados.</p>
      `);
    } else if (tipo === "gestion_llaves") {
      // Aviso de una gestión nueva del portal de administradores de consorcio
      // (lib/consorcio.js). Va fijo a administración y edificios (mismo criterio
      // que el formulario de pedir servicio); la variable LLAVES_AVISO_EMAIL,
      // si algún día se configura en Vercel, lo reemplaza.
      destinatario = process.env.LLAVES_AVISO_EMAIL || "administracion@sat365.com.ar,edificios@sat365.com.ar";
      const fila = (k, v) => (v ? `<tr><td style="padding:4px 12px 4px 0;color:#6B7680;vertical-align:top;">${escapeHtml(k)}</td><td style="padding:4px 0;"><b>${escapeHtml(v)}</b></td></tr>` : "");
      asunto = `${datos.cancelado ? "❌ CANCELADO — " : "🔑 "}Pedido N° ${datos.numero || "?"} — ${datos.tipo_txt || "Gestión de llaves"} — ${datos.edificio || ""}`;
      html = envolverDocumento(`
        <h2 style="margin-top:0;">${escapeHtml(datos.tipo_txt || "Nueva gestión de llaves")}${datos.motivo_txt === "Robo" ? " — ⚠ ROBO" : ""}</h2>
        <p style="margin:0 0 12px;color:#6B7680;">${escapeHtml(datos.origen_txt || "")}</p>
        <table style="border-collapse:collapse;font-size:14px;">
          ${fila("Pedido N°", String(datos.numero || ""))}
          ${fila("Edificio", datos.edificio)}
          ${fila("Administrador", datos.administrador)}
          ${fila("Unidad", datos.unidad)}
          ${fila(datos.tipo === "titularidad" ? "Titular actual" : "Titular", datos.titular)}
          ${fila("Teléfono", datos.telefono)}
          ${fila("Mail", datos.email)}
          ${fila("Dispositivo", datos.dispositivo)}
          ${fila("Cantidad", datos.cantidad)}
          ${fila("N° de llave", datos.tag)}
          ${fila("N° de usuario", datos.usuario)}
          ${fila("Motivo", datos.motivo_txt)}
          ${fila("Nuevo titular", datos.nuevo_titular)}
          ${fila("Tel. nuevo titular", datos.nuevo_telefono)}
          ${fila("Llaves", datos.llaves_titularidad)}
          ${fila("Fotos", datos.fotos ? `${datos.fotos} (se ven en el panel)` : "")}
          ${fila("Observaciones", datos.observaciones)}
        </table>
        <p style="color:#6B7680; font-size:13px;margin-top:16px;">Ya quedó cargado en el panel de administración → Llaves de edificios. Este mail es solo un aviso.</p>
      `);
    } else if (tipo === "constancia_registro" || tipo === "constancia_pedido" || tipo === "restablecer_clave") {
      // Mails a vecinos y administradores de consorcio (externos: van por Resend).
      destinatario = datos.para;
      if (!destinatario || !esEmailValido(destinatario)) { res.status(400).json({ error: "Falta un mail válido" }); return; }
      const lista = (xs) => (Array.isArray(xs) && xs.length ? `<ul style="margin:6px 0 12px;padding-left:18px;">${xs.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : "");
      const pie = `<p style="color:#6B7680;font-size:13px;margin-top:18px;">SAT · Seguridad electrónica · www.sat365.com.ar — Mail automático, no hace falta responderlo.</p>`;
      if (tipo === "constancia_registro") {
        asunto = `Tu registro de llaves en ${datos.edificio || ""} — N° ${datos.numero || ""}`;
        html = `<h2 style="margin-top:0;">¡Listo, ${escapeHtml(datos.nombre || "")}!</h2>
          <p>${datos.actualizado ? "Actualizamos tu registro" : "Quedó guardado tu registro"} de llaves de acceso de <b>${escapeHtml(datos.edificio || "")}</b>.</p>
          <p><b>N° de registro:</b> ${escapeHtml(String(datos.numero || ""))}<br><b>Unidad:</b> ${escapeHtml(datos.unidad || "")}</p>
          <b>Tus llaves y controles:</b>${lista(datos.llaves)}
          ${(datos.perdidas || []).length ? `<b>Reportaste para dar de baja:</b>${lista(datos.perdidas)}` : ""}
          <p>Si algo está mal, volvé a escanear el QR del hall y cargalo de nuevo: se actualiza solo.</p>
          ${datos.emergencia ? `<div style="margin-top:16px;padding:14px;border-radius:12px;background:#FDECEA;border:1px solid #F3C4BE;"><b>¿Te roban o perdés la llave?</b><br>Denunciala a cualquier hora desde tu link personal (guardá este mail):<br><a href="${escapeHtml(datos.emergencia)}" style="display:inline-block;margin-top:8px;background:#B3261E;color:#fff;font-weight:700;padding:10px 16px;border-radius:10px;text-decoration:none;">Denunciar llave robada o perdida</a></div>` : ""}${pie}`;
      } else if (tipo === "constancia_pedido") {
        asunto = `Tu pedido de llaves N° ${datos.numero || ""} — ${datos.edificio || ""}`;
        html = `<h2 style="margin-top:0;">Recibimos tu pedido, ${escapeHtml(datos.nombre || "")}</h2>
          <p><b>Pedido N° ${escapeHtml(String(datos.numero || ""))}</b> — ${escapeHtml(datos.tipo_txt || "")}<br><b>Edificio:</b> ${escapeHtml(datos.edificio || "")}<br><b>Unidad:</b> ${escapeHtml(datos.unidad || "")}</p>
          ${lista(datos.detalle)}
          <p>Lo gestiona SAT. Tu administración (${escapeHtml(datos.administrador || "")}) también lo puede seguir. Si tenés dudas, mencioná el N° de pedido.</p>${pie}`;
      } else {
        asunto = "Crear una clave nueva — Portal de administradores SAT";
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p>Pediste crear una clave nueva para el portal de administradores de SAT. Entrá desde este botón (vale por 1 hora y sirve una sola vez):</p>
          <p><a href="${escapeHtml(datos.link || "")}" style="display:inline-block;background:#F6B828;color:#101820;font-weight:700;padding:12px 20px;border-radius:10px;text-decoration:none;">Crear clave nueva</a></p>
          <p style="color:#6B7680;font-size:13px;">Si no lo pediste vos, ignorá este mail: tu clave actual sigue funcionando.</p>${pie}`;
      }
    } else if (tipo === "campana_admin") {
      // Campaña de registro de llaves (lib/campana-llaves.js): avisos al administrador de consorcio.
      destinatario = datos.para;
      if (!destinatario || !esEmailValido(destinatario)) { res.status(400).json({ error: "Falta un mail válido" }); return; }
      const ed = escapeHtml(datos.edificio || "");
      const boton = (href, txt) => `<p style="margin:18px 0;"><a href="${escapeHtml(href || "")}" style="display:inline-block;background:#F6B828;color:#101820;font-weight:700;padding:12px 20px;border-radius:10px;text-decoration:none;">${txt}</a></p>`;
      const avance = datos.progreso_txt ? `<p style="background:#F4F5F0;border-radius:8px;padding:10px 12px;"><b>Cómo va:</b> ${escapeHtml(datos.progreso_txt)}</p>` : "";
      const compartir = `<p>Podés reenviarles a los vecinos el link del registro (es el mismo del QR del hall):<br><a href="${escapeHtml(datos.link_registro || "")}" style="color:#B9850A;font-weight:700;">${escapeHtml(datos.link_registro || "")}</a></p>`;
      const pie = `<p style="color:#6B7680;font-size:13px;margin-top:18px;">SAT · Seguridad electrónica · www.sat365.com.ar — Mail automático, no hace falta responderlo.</p>`;
      const e = datos.etapa;
      if (e === "inicio" || e === "nueva_fecha") {
        asunto = `${e === "inicio" ? "Empezó el registro de llaves" : "Nueva fecha límite del registro de llaves"} — ${datos.edificio || ""}`;
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p>${e === "inicio" ? `Empezamos el registro de llaves de acceso de <b>${ed}</b>. Cada vecino escanea el QR del hall (o abre el link) y carga sus llaves en 2 minutos.` : `Cambiamos la fecha límite del registro de llaves de <b>${ed}</b>.`}</p>
          <p style="font-size:18px;"><b>Fecha límite: ${escapeHtml(datos.limite_txt || "")}</b></p>
          <p>Después de esa fecha te vamos a mandar la lista de llaves que nadie registró para que nos confirmes cuáles se dan de baja. Así nadie que ya no vive en el edificio puede seguir entrando.</p>
          ${avance}${compartir}${boton(datos.portal, "Ver el avance en el portal")}${pie}`;
      } else if (e === "recordatorio") {
        asunto = `Faltan ${datos.dias} días para el cierre del registro de llaves — ${datos.edificio || ""}`;
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p>El registro de llaves de <b>${ed}</b> cierra el <b>${escapeHtml(datos.limite_txt || "")}</b> (faltan ${escapeHtml(String(datos.dias || ""))} días).</p>
          ${avance}<p>Si podés, recordáselo a los vecinos: las llaves que nadie registre se van a proponer para dar de baja.</p>${compartir}${boton(datos.portal, "Ver quién falta en el portal")}${pie}`;
      } else if (e === "revision" || e === "recordatorio_revision") {
        asunto = `${e === "revision" ? "Revisá" : "Recordatorio: revisá"} las llaves sin dueño — ${datos.edificio || ""}`;
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p>Terminó el registro de llaves de <b>${ed}</b>. Hay <b>${escapeHtml(String(datos.cantidad || 0))} ${datos.cantidad === 1 ? "llave que nadie registró" : "llaves que nadie registró"}</b>.</p>
          <p>Entrá al portal, revisá la lista y confirmá cuáles damos de baja. Si alguna es del encargado, de un proveedor o de alguien que sigue en el edificio, marcala para conservar.</p>
          ${avance}${boton(datos.portal, "Revisar y aprobar las bajas")}${pie}`;
      } else { res.status(400).json({ error: "Etapa desconocida" }); return; }
    } else if (tipo === "campana_sat") {
      // Avisos internos de la campaña de registro (van a administración/edificios, como las gestiones).
      destinatario = process.env.LLAVES_AVISO_EMAIL || "administracion@sat365.com.ar,edificios@sat365.com.ar";
      if (datos.etapa === "aprobada") {
        asunto = `🔑 Bajas aprobadas por el administrador — ${datos.edificio || ""}`;
        html = envolverDocumento(`<h2 style="margin-top:0;">${escapeHtml(datos.administrador || "")} aprobó ${escapeHtml(String(datos.bajas || 0))} ${datos.bajas === 1 ? "baja" : "bajas"}</h2>
          <p>Campaña de registro de <b>${escapeHtml(datos.edificio || "")}</b>. Ya quedaron marcadas como <b>«Dar de baja»</b> en la conciliación (panel → Llaves de edificios): hay que hacerlas en la estación y marcarlas «Ya lo hice».</p>
          ${(datos.conservar || []).length ? `<p><b>Pidió conservar:</b></p><ul>${datos.conservar.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : ""}
          <p style="color:#6B7680;font-size:13px;">Cuando estén hechas, cerrá la campaña desde el panel.</p>`);
      } else if (datos.etapa === "vencida_sin_estacion") {
        asunto = `⚠ Venció el registro de llaves y falta el Excel de la estación — ${datos.edificio || ""}`;
        html = envolverDocumento(`<h2 style="margin-top:0;">Venció el registro de llaves de ${escapeHtml(datos.edificio || "")}</h2>
          <p>La fecha límite era el ${escapeHtml(datos.limite_txt || "")}, pero no hay un Excel de la estación cargado en la conciliación, así que no se puede armar la lista de llaves sin dueño.</p>
          <p>Subilo en el panel → Llaves de edificios → Conciliación y después tocá <b>«Armar propuesta de bajas»</b> en la campaña.</p>`);
      } else { res.status(400).json({ error: "Etapa desconocida" }); return; }
    } else if (tipo === "robo_llave_estacion" || tipo === "robo_llave_cierre" || tipo === "robo_llave_admin" || tipo === "robo_llave_titular") {
      // Denuncia de llave robada/perdida del vecino (lib/robo-llaves.js). A la estación de
      // monitoreo (atiende las 24 h) van el aviso y, cuando SAT la da de baja, el cierre.
      destinatario = datos.para;
      const lista = String(destinatario || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!lista.length || !lista.every(esEmailValido)) { res.status(400).json({ error: "Falta un mail válido" }); return; }
      const fila = (k, v, fuerte) => (v ? `<tr><td style="padding:6px 14px 6px 0;color:#6B7680;vertical-align:top;white-space:nowrap;">${escapeHtml(k)}</td><td style="padding:6px 0;${fuerte ? "font-size:17px;" : ""}"><b>${escapeHtml(v)}</b></td></tr>` : "");
      const disp = datos.dispositivo === "control" ? "CONTROL" : "TAG";
      const adj = datos.motivo === "robo" ? "ROBADO" : "PERDIDO";
      const prueba = datos.prueba ? "[PRUEBA — no le llegó a Security24: falta configurar LLAVES_ROBO_EMAIL] " : "";
      const pie = `<p style="color:#6B7680;font-size:13px;margin-top:18px;">SAT · Seguridad electrónica · www.sat365.com.ar · WhatsApp +54 9 341 378-2085</p>`;
      if (tipo === "robo_llave_estacion") {
        asunto = `${prueba}🚨 ${disp} ${adj} — ${datos.edificio || ""}${datos.abonado ? " (" + datos.abonado + ")" : ""} — Usuario ${datos.usuario || "s/d"} — ${datos.tag || "sin número"}`;
        const sinVerif = datos.verificacion === "sin_verificar";
        html = `${datos.prueba ? `<p style="background:#FFF1D6;border:1px solid #F1D99A;border-radius:10px;padding:10px 12px;color:#8A5A00;"><b>Modo prueba:</b> este aviso iría a la estación de monitoreo. Cuando esté configurada la variable LLAVES_ROBO_EMAIL en Vercel, le llega directo a Security24.</p>` : ""}
          <h2 style="margin-top:0;">Denuncia de ${disp.toLowerCase()} ${adj.toLowerCase()} — ${escapeHtml(datos.edificio || "")}</h2>
          <div style="background:#FDECEA;border:1px solid #F3C4BE;border-radius:10px;padding:12px 14px;font-size:15px;">
            <b>Pedido:</b> si se registra un acceso con esta tarjeta${datos.usuario ? ` (<b>usuario ${escapeHtml(datos.usuario)}</b>)` : ""}, despachen un móvil al edificio y llamen al titular.
            ${sinVerif ? "<br><b>Ojo: la denuncia no está verificada.</b> Antes de despachar, llamen al titular registrado para confirmarla." : ""}
          </div>
          <table style="border-collapse:collapse;margin-top:12px;font-size:14.5px;">
            ${fila("N° de usuario en la central", datos.usuario || "No lo tenemos: identificar por el N° de tarjeta", true)}
            ${fila("N° de tarjeta", datos.tag || "No lo sabe", true)}
            ${fila("Dispositivo", datos.dispositivo === "control" ? "Control remoto de cochera" : "Tag / llavero de acceso")}
            ${fila("Edificio", datos.edificio)}${fila("Abonado", datos.abonado)}${fila("Dirección", datos.direccion)}
            ${fila("Titular", datos.titular)}${fila("Unidad", datos.unidad)}${fila("Teléfono del titular", datos.telefono_titular)}
            ${datos.mismo ? "" : fila("Hizo la denuncia", [datos.declarante, datos.telefono_declarante].filter(Boolean).join(" · "))}
            ${fila("Motivo", datos.motivo_txt)}${fila("Cuándo", datos.cuando)}${fila("Dónde", datos.donde)}${fila("Observaciones", datos.observaciones)}
            ${fila("Verificación", datos.verificacion_txt)}
            ${fila("Pedido SAT", datos.numero ? "N° " + datos.numero : "")}
          </table>
          ${(datos.adjuntos || []).length ? `<p>📎 Adjunta: foto del DNI que mandó quien hizo la denuncia.</p>` : ""}
          <p>SAT va a dar de baja la tarjeta en la central en el próximo horario hábil y les va a mandar otro mail para que <b>quiten la alerta</b>.</p>${pie}`;
      } else if (tipo === "robo_llave_cierre") {
        const hecha = datos.estado === "hecha";
        asunto = `${prueba}${hecha ? "✓ Quitar alerta" : "Anular alerta"} — ${disp} ${datos.tag || "sin número"} — ${datos.edificio || ""}${datos.abonado ? " (" + datos.abonado + ")" : ""} — Usuario ${datos.usuario || "s/d"}`;
        html = `<h2 style="margin-top:0;">${hecha ? "Ya se dio de baja: pueden quitar la alerta" : "Denuncia anulada: quiten la alerta"}</h2>
          <p>${hecha ? `${datos.dispositivo === "control" ? "El control" : "La tarjeta"} <b>${escapeHtml(datos.tag || "sin número")}</b>${datos.usuario ? ` (usuario ${escapeHtml(datos.usuario)})` : ""} de <b>${escapeHtml(datos.edificio || "")}</b> ya fue dada de baja en la central. Ya no abre.` : `SAT anuló la denuncia de la tarjeta <b>${escapeHtml(datos.tag || "sin número")}</b>${datos.usuario ? ` (usuario ${escapeHtml(datos.usuario)})` : ""} de <b>${escapeHtml(datos.edificio || "")}</b>.`}</p>
          <p>Pueden quitar la alerta de la denuncia <b>N° ${escapeHtml(String(datos.numero || ""))}</b>.</p>
          ${(datos.llaves_nuevas || []).length ? `<p>Se le entregó al titular: ${datos.llaves_nuevas.map(escapeHtml).join(", ")}.</p>` : ""}
          ${datos.nota ? `<p style="color:#6B7680;">Nota de SAT: ${escapeHtml(datos.nota)}</p>` : ""}${pie}`;
      } else if (tipo === "robo_llave_admin") {
        asunto = `🚨 Denuncia de llave ${datos.motivo_txt === "Robo" ? "robada" : "perdida"} — ${datos.edificio || ""} — Pedido N° ${datos.numero || ""}`;
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p>Un vecino de <b>${escapeHtml(datos.edificio || "")}</b> denunció una llave ${datos.motivo_txt === "Robo" ? "robada" : "perdida"} desde el acceso de emergencia.</p>
          <table style="border-collapse:collapse;font-size:14.5px;">${fila("Pedido", "N° " + (datos.numero || ""))}${fila("Unidad", datos.unidad)}${fila("Titular", datos.titular)}${fila("Motivo", datos.motivo_txt)}${fila("Verificación", datos.verificacion_txt)}</table>
          <p>Ya se avisó a la central de monitoreo (si alguien usa esa llave, despachan un móvil) y SAT la va a dar de baja. <b>No hace falta que hagas nada.</b> Lo podés seguir en <a href="${escapeHtml(datos.portal || "")}">Pedidos</a> del portal.</p>${pie}`;
      } else {
        asunto = `Se denunció como ${datos.motivo_txt || "perdida"} tu llave de ${datos.edificio || ""}`;
        html = `<h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
          <p><b>${escapeHtml(datos.declarante || "Alguien")}</b> denunció como <b>${escapeHtml(datos.motivo_txt || "")}</b> tu llave ${escapeHtml(datos.fin || "")} de <b>${escapeHtml(datos.edificio || "")}</b> (pedido N° ${escapeHtml(String(datos.numero || ""))}). Se avisó a la central de monitoreo y SAT la va a dar de baja.</p>
          <p><b>Si no sabías nada, comunicate con SAT ahora</b> por WhatsApp al +54 9 341 378-2085.</p>${pie}`;
      }
    } else if (tipo === "aviso_gestion") {
      // Aviso al administrador de consorcio (o al vecino del link) de que SAT cambió
      // el estado de su pedido de llaves. Es un mail externo: va por Resend como el del cliente.
      destinatario = datos.para;
      if (!destinatario || !esEmailValido(destinatario)) { res.status(400).json({ error: "Falta un mail válido" }); return; }
      const colores = { en_curso: "#2C4E9A", hecha: "#1F6B34", rechazada: "#B3261E" };
      asunto = `Pedido N° ${datos.numero || ""} — ${datos.estado_txt || ""} — ${datos.edificio || ""}`;
      html = `
        <h2 style="margin-top:0;">Hola ${escapeHtml(datos.nombre || "")}</h2>
        <p>Tu pedido de llaves <b>N° ${escapeHtml(String(datos.numero || ""))}</b> (${escapeHtml(datos.tipo_txt || "")}) de <b>${escapeHtml(datos.edificio || "")}</b>${datos.unidad ? `, unidad ${escapeHtml(datos.unidad)}` : ""}${datos.titular ? `, a nombre de ${escapeHtml(datos.titular)}` : ""} ahora está:</p>
        <p style="font-size:20px;font-weight:700;color:${colores[datos.estado] || "#101820"};margin:6px 0 14px;">${escapeHtml(datos.estado_txt || "")}</p>
        ${datos.nota ? `<p style="background:#F4F5F0;border-radius:8px;padding:10px 12px;"><b>Nota de SAT:</b> ${escapeHtml(datos.nota)}</p>` : ""}
        ${datos.portal ? `<p><a href="${escapeHtml(datos.portal)}" style="color:#B9850A;font-weight:700;">Ver tus pedidos en el portal</a></p>` : ""}
        <p style="color:#6B7680;font-size:13px;">SAT · Seguridad electrónica · www.sat365.com.ar — Este es un aviso automático, no hace falta responderlo.</p>`;
    } else if (tipo === "orden_enviar" || tipo === "orden_firmada_cliente" || tipo === "orden_firmada_sat" || tipo === "orden_cambio") {
      // Órdenes de trabajo a firmar por el cliente (lib/ordenes.js).
      const alCliente = tipo === "orden_enviar" || tipo === "orden_firmada_cliente";
      destinatario = alCliente ? datos.email : process.env.ORDENES_AVISO_EMAIL || "administracion@sat365.com.ar";
      if (alCliente && !esEmailValido(destinatario)) { res.status(400).json({ error: "El mail del cliente no tiene un formato válido" }); return; }
      const h = (v) => escapeHtml(v == null ? "" : v);
      const fila = (k, v) => (v ? `<tr><td style="padding:4px 12px 4px 0;color:#6B7680;vertical-align:top;">${h(k)}</td><td style="padding:4px 0;"><b>${h(v)}</b></td></tr>` : "");
      const resumen = `<table style="border-collapse:collapse;font-size:14px;margin:14px 0;">${alCliente ? "" : fila("Cliente", datos.cliente)}${fila("Trabajo", datos.tipo_trabajo)}${fila("Domicilio", datos.direccion)}${alCliente ? "" : fila("Teléfono", datos.telefono)}${fila("Total", datos.total)}${fila("Anticipo", datos.anticipo)}</table>`;
      const saludo = `<p>Hola ${h(String(datos.firmo || datos.firmante || "").split(" ")[0])},</p>`;
      if (tipo === "orden_enviar") {
        asunto = `Orden de trabajo ${datos.numero} para firmar - SAT`;
        html = `
          ${saludo}
          <p>Te pasamos la orden con el trabajo que nos pediste. Revisala y, si está todo bien, firmala desde el celular o la computadora. No hace falta instalar nada.</p>
          ${resumen}
          <p style="margin:22px 0;"><a href="${h(datos.link)}" style="background:#FFC033;color:#191816;padding:14px 22px;border-radius:6px;text-decoration:none;font-weight:bold;display:inline-block;">Ver y firmar la orden</a></p>
          <p>Se puede firmar hasta el <b>${h(datos.vence)}</b>. Si hay algo para corregir, en la misma página podés pedir el cambio.</p>
          <p style="color:#6B7680;font-size:13px;">Si no pediste este trabajo, no firmes y escribinos a administracion@sat365.com.ar.</p>
        `;
      } else if (tipo === "orden_firmada_cliente") {
        asunto = `Tu orden de trabajo ${datos.numero} firmada - SAT`;
        html = `
          ${saludo}
          <p>Gracias por confirmar el trabajo. Te dejamos adjunta tu copia firmada.</p>
          ${resumen}
          <p>${datos.anticipo ? `Para agendarlo falta el anticipo de <b>${h(datos.anticipo)}</b>. Apenas se acredite, te contactamos para coordinar el día.` : "Te vamos a contactar para coordinar el día."}</p>
          <p>Si necesitás cambiar algo, escribinos a administracion@sat365.com.ar.</p>
        `;
      } else if (tipo === "orden_firmada_sat") {
        asunto = `Orden firmada: ${datos.cliente}, ${datos.numero}`;
        html = `
          <h2 style="margin-top:0;">${h(datos.cliente)} firmó la orden ${h(datos.numero)}</h2>
          <p>Firmó ${h(datos.firmo)}, DNI ${h(datos.dni)}, el ${h(datos.fecha)}. La orden la cargó ${h(datos.por)}.</p>
          ${resumen}
          <p><b>Falta:</b> ${datos.anticipo ? "acreditar el anticipo y agendar" : "agendar"} el trabajo.</p>
          <p style="color:#6B7680;font-size:13px;">Va adjunto el PDF firmado. También queda en el panel, en Órdenes a firmar.</p>
        `;
      } else {
        asunto = `Pide un cambio: ${datos.cliente}, orden ${datos.numero}`;
        html = `
          <h2 style="margin-top:0;">${h(datos.cliente)} pidió un cambio en la orden ${h(datos.numero)}</h2>
          <p style="background:#FFF3D1;padding:12px 14px;">${h(datos.texto)}</p>
          ${resumen}
          <p>Para corregirla y mandársela de nuevo: panel, Órdenes a firmar. La orden la cargó ${h(datos.por)}.</p>
        `;
      }
      html = `<div style="font-family:${FUENTE};font-size:15px;line-height:1.5;color:${C.tinta};max-width:600px;">${html}</div>`;
      asunto = asunto.replace(/[\r\n]+/g, " ").slice(0, 200);
    } else if (tipo === "baja_sat" || tipo === "baja_cliente" || tipo === "baja_final") {
      // Pedido de baja del servicio (lib/bajas.js): aviso a administración, constancia al cliente y mail final cuando la oficina la termina.
      const alCliente = tipo !== "baja_sat", final = tipo === "baja_final";
      destinatario = datos.para;
      if (alCliente && !esEmailValido(destinatario)) { res.status(400).json({ error: "El mail del cliente no tiene un formato válido" }); return; }
      const h = (v) => escapeHtml(v == null ? "" : v);
      const fila = (k, v) => (v ? `<tr><td style="padding:4px 12px 4px 0;color:#6B7680;vertical-align:top;">${h(k)}</td><td style="padding:4px 0;"><b>${h(v)}</b></td></tr>` : "");
      const comun = `${fila("Trámite", datos.numero)}${fila("Recibido", datos.fecha)}${fila("Titular", datos.nombre)}${(datos.cuentas || []).map((c, i, l) => fila(l.length > 1 ? `Dirección ${i + 1}` : "Dirección", c.domicilio + (c.numero_cliente ? ` (cliente N° ${c.numero_cliente})` : ""))).join("")}${fila("Baja de", datos.alcance)}${alCliente ? "" : fila("Otras direcciones", datos.varias ? "Dijo que tiene servicio en más de una. Dar de baja solo las de este pedido" : "")}`;
      const nDir = (datos.cuentas || []).length;
      asunto = final ? `Tu baja está confirmada: ${datos.numero} - SAT` : alCliente ? `Recibimos tu pedido de baja: ${datos.numero} - SAT` : `Pedido de baja: ${datos.nombre}${nDir > 1 ? ` (${nDir} direcciones)` : ""}, ${datos.numero}${datos.llamar ? ` - LLAMAR (${datos.motivo})` : ""}`;
      html = final ? `
        <p>Hola,</p>
        <p>Ya completamos los trámites de tu baja. Guardá este mail como comprobante.</p>
        <table style="border-collapse:collapse;font-size:14px;margin:14px 0;">${comun}${fila("Último mes facturado", datos.ultima_txt)}${fila("Último día de monitoreo", datos.monitoreo_txt)}</table>
        <p>Desde el día siguiente a esa fecha, la central deja de recibir y atender los avisos de ${datos.varias ? "esas direcciones" : "lo que diste de baja"}.</p>
        <p>La baja no cancela las facturas pendientes.</p>
        <p>Si ves algo mal o te llega una factura que no corresponde, escribinos a administracion@sat365.com.ar con el número de trámite. Gracias por habernos elegido.</p>
      ` : alCliente ? `
        <p>Hola,</p>
        <p>Recibimos tu pedido de baja. Guardá este mail: es tu constancia.</p>
        <table style="border-collapse:collapse;font-size:14px;margin:14px 0;">${comun}${fila("Se factura hasta", datos.ultima_txt)}${fila("Monitoreo hasta el", datos.monitoreo_txt)}</table>
        <p>${h(datos.cierre)}</p>
        ${(datos.aceptado || []).length ? `<p style="margin-bottom:4px;"><b>Lo que aceptaste al pedir la baja</b></p><ul style="margin-top:0;padding-left:20px;">${datos.aceptado.map((l) => `<li>${h(l)}</li>`).join("")}</ul>` : ""}
        <p>Si tenés equipos o una SIM (chip) para retirar, el equipo técnico de SAT puede contactarte para coordinar.</p>
        <p>Si no pediste esta baja o hay un dato mal, escribinos a administracion@sat365.com.ar con el número de trámite.</p>
      ` : `
        <h2 style="margin-top:0;">${h(datos.nombre)} pidió la baja</h2>
        ${datos.llamar ? `<p><b>Conviene llamarlo:</b> el motivo es «${h(datos.motivo)}». La baja sigue su curso aunque no atienda.</p>` : ""}
        <table style="border-collapse:collapse;font-size:14px;margin:14px 0;">${comun}${fila("Se factura hasta", datos.ultima_txt)}${fila("No facturar desde", datos.no_se_emite_txt)}${fila("Monitoreo hasta el", (datos.monitoreo_txt || "") + (datos.monitoreo_pedido ? " (lo pidió el cliente)" : ""))}${fila("DNI o CUIT", datos.doc)}${fila("Teléfono", datos.telefono)}${fila("Mail", datos.email)}${fila("Motivo", datos.motivo)}${fila("Comentario", datos.comentario)}</table>
        <p><b>Falta:</b> verificar que sea el titular, frenar la facturación, avisar a la estación hasta qué día se monitorea y ver si hay equipos o SIM para retirar.</p>
        <p style="color:#6B7680;font-size:13px;">Queda en el panel, en Administración → Bajas.</p>
      `;
      html = `<div style="font-family:${FUENTE};font-size:15px;line-height:1.5;color:${C.tinta};max-width:600px;">${html}</div>`;
      asunto = asunto.replace(/[\r\n]+/g, " ").slice(0, 200);
    } else if (tipo === "cliente") {
      destinatario = datos.cliente_email;
      if (!destinatario) {
        res.status(400).json({ error: "Falta el mail del cliente" });
        return;
      }
      if (!esEmailValido(destinatario)) {
        res.status(400).json({ error: "El mail del cliente no tiene un formato válido" });
        return;
      }
      asunto = `Parte de servicio ${datos.id_parte || ""} - ${datos.cliente || ""}`;
      html = renderTemplate(PLANTILLA_CLIENTE, datosEnriquecidos);
    } else {
      res.status(400).json({ error: "Tipo desconocido (usar 'oficina', 'cliente' o 'solicitud_publica')" });
      return;
    }

    const transporter = getTransporter();

    // El mail al cliente va por Resend — el servidor SMTP de Ferozo
    // bloquea los envíos a destinos externos calificándolos como spam
    // cuando el origen es una IP externa (Vercel/AWS). Resend tiene
    // buena reputación con Gmail y otros proveedores. El de oficina
    // sigue por SMTP porque es entrega interna (no sale de Ferozo).
    // Adjuntos (por ahora, la foto del DNI de una denuncia de llave robada).
    const adjuntos = (Array.isArray(datos.adjuntos) ? datos.adjuntos : []).filter((a) => a && a.nombre && a.base64).slice(0, 2);
    const externo = ["cliente", "aviso_gestion", "constancia_registro", "constancia_pedido", "restablecer_clave", "campana_admin", "robo_llave_admin", "robo_llave_titular", "orden_enviar", "orden_firmada_cliente", "baja_cliente", "baja_final"].includes(tipo)
      || ((tipo === "robo_llave_estacion" || tipo === "robo_llave_cierre") && !datos.prueba);
    if (externo && process.env.RESEND_API_KEY) {
      const resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM || `Servicio Técnico SAT <no-responder@sat365.com.ar>`,
          to: String(destinatario).split(",").map((x) => x.trim()).filter(Boolean),
          subject: asunto,
          html: envolverDocumento(html),
          ...(adjuntos.length ? { attachments: adjuntos.map((a) => ({ filename: a.nombre, content: a.base64 })) } : {}),
        }),
      });
      if (!resendRes.ok) {
        const errData = await resendRes.json().catch(() => ({}));
        throw new Error(errData.message || `Resend HTTP ${resendRes.status}`);
      }
      let idMail = "";
      if (tipo === "cliente") {
        idMail = ((await resendRes.json().catch(() => ({}))) || {}).id || "";
        // Queda en seguimiento por si rebota. Nunca frena ni hace fallar el envío.
        const anotar = require("../lib/rebotes").anotarEnvio({ id: idMail, mail: destinatario, cliente: datos.cliente, tecnico: datos.tecnico, parte: datos.id_parte, corrige: datos.corrige_a })
          .catch((e) => console.error("[rebotes] No se pudo anotar el envío:", e.message));
        if (!require("../lib/segundo-plano").enSegundoPlano(anotar)) await anotar;
      }
      res.status(200).json({ ok: true, ...(idMail ? { id: idMail } : {}) });
      return;
    }

    await transporter.sendMail({
      from: `"Servicio Técnico SAT" <${process.env.SMTP_USER}>`,
      to: destinatario,
      subject: asunto,
      html: envolverDocumento(html),
      ...(adjuntos.length ? { attachments: adjuntos.map((a) => ({ filename: a.nombre, content: Buffer.from(a.base64, "base64"), contentType: a.tipo || "image/jpeg" })) } : {}),
    });

    res.status(200).json({ ok: true });
  } catch (err) {
    const detalle = err.code ? `[${err.code}] ${err.message || err}` : String(err.message || err);
    res.status(500).json({ error: "No se pudo enviar el mail", detail: detalle });
  }
};
