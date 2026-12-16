// ============================================================
// AVISOS DE BATERÍA BAJA que la estación de monitoreo manda por mail
//
// Lee la casilla (ventas@) por IMAP en modo SOLO LECTURA: no borra, no mueve y no
// marca como leído. De cada mail saca los avisos de batería baja; las tarjetas del
// tablero las arma la regla «bateria» de lib/tareas-auto.js.
//
// Formatos que manda Security 24 (directo, o reenviados por Alfredo con una nota arriba):
//   1) «SERVICE GENERADO PARA THI - 16/12/2026 02:04»: tabla FECHA | CSID | NOMBRE |
//      DIRECCION | TELEFONO | TIPO SERVICE, con tipo BATERIA BAJA.
//   2) «NOTIFICACION DE SECURITY 24 POR FALLA»: «DE LA CUENTA: 2068 - NOMBRE. DE DOMICILIO.
//      NOTIFICAMOS AVISO AUTOMATICO: BATERIA BAJA DEL DIA 15/12/2026.»
//
// El mismo aviso llega varias veces (directo + reenvíos): por eso cada uno se identifica por
// abonado y hora ORIGINAL de la estación. Un reenvío no es un aviso nuevo. La palabra
// «batería» sola tampoco alcanza: aparece en las notas de otros avisos.
//
// Vercel: MAIL_ESTACION_CLAVE (obligatoria) · MAIL_ESTACION_USUARIO (ventas@sat365.com.ar)
//         MAIL_ESTACION_HOST (si no está, el mismo servidor de SMTP_HOST)
// ============================================================
const RUTA = "mail-estacion.json"; // { validez, uid }: hasta qué mail se leyó
const DIAS_PRIMERA_VEZ = 7;
const MAX_POR_VEZ = 40;
const CONFIABLES = /@(?:[\w-]+\.)*(?:security24\.com\.ar|sat365\.com\.ar)$/i;

const limpio = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();
const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// Hora argentina -> milisegundos
const tsAR = (a, m, d, h = 0, mi = 0) => Date.UTC(a, m - 1, d, h + 3, mi);
const minuto = (ts) => Math.floor(ts / 60e3) * 60e3;

function entidades(s) {
  const n = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", ordm: "º", ordf: "ª", deg: "°" };
  return String(s).replace(/&#(x?)([0-9a-f]+);/gi, (_, x, c) => { const v = parseInt(c, x ? 16 : 10); return v > 0 && v < 0x10ffff ? String.fromCodePoint(v) : ""; }).replace(/&(\w+);/g, (t, k) => (k in n ? n[k] : t));
}
function htmlATexto(html) {
  return entidades(String(html || "").replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/[\r\n]+/g, " ").replace(/<br\s*\/?>|<\/(?:p|div|tr|li|h\d|td|th)>|<hr[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/ /g, " ");
}
// «miércoles, 16 de diciembre de 2026 2:04», «16/12/2026 02:04», con o sin a. m. / p. m.
function leerFechaHora(s) {
  const t = sinTildes(limpio(s)).toLowerCase();
  let a, m, d;
  let x = /(\d{1,2}) de ([a-z]+) (?:de |del )?(\d{4})/.exec(t);
  if (x) { d = +x[1]; m = MESES.indexOf(x[2] === "setiembre" ? "septiembre" : x[2]) + 1; a = +x[3]; } else { x = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t); if (!x) return null; d = +x[1]; m = +x[2]; a = +x[3]; }
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const h = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(a|p)?\.?\s?m?/.exec(t.slice(x.index + x[0].length));
  let hh = h ? +h[1] : 0; const mm = h ? +h[2] : 0;
  if (h && h[3] === "p" && hh < 12) hh += 12; if (h && h[3] === "a" && hh === 12) hh = 0;
  return { ts: tsAR(a, m, d, hh, mm), hora: !!h };
}
// Encabezados citados («De: … Enviado el: …») en el orden en que aparecen.
function encabezados(texto) {
  const r = [], re = /(?:^|\n)[\s>*]*(?:De|From):\s*\**\s*([^\n]+)\n[\s>*]*(?:Enviado(?: el)?|Sent|Fecha|Date):\s*\**\s*([^\n]+)/gi;
  for (let m; (m = re.exec(texto));) { const f = leerFechaHora(m[2]); r.push({ i: m.index, de: m[1], ts: f && f.hora ? f.ts : null }); }
  return r;
}

// mail: { de, asunto, fecha (Date), html, texto } -> [{ tipo, abonado, nombre, direccion, telefono, ts, exacta, nota }]
function leerAvisos(mail) {
  const de = limpio(mail.de).toLowerCase();
  if (!CONFIABLES.test(de)) return [];
  const texto = mail.html ? htmlATexto(mail.html) : String(mail.texto || "").replace(/\r/g, "");
  if (!/bateria\s+baja/i.test(sinTildes(texto))) return [];
  const directo = /security24\.com\.ar$/i.test(de);
  const cab = encabezados(texto), recibido = minuto(new Date(mail.fecha).getTime());
  // Lo que se escribió arriba al reenviar (ej. «BATERIA 07/2024»). Solo si dice algo más que «batería».
  let nota = "";
  if (!directo && cab.length) { nota = limpio(texto.slice(0, cab[0].i).replace(/_{5,}|-{5,}.*/g, "")).slice(0, 200); if (/^bateria\.?$/i.test(sinTildes(nota))) nota = ""; }
  const avisos = [];
  const sumar = (a) => {
    a.abonado = limpio(a.abonado).toUpperCase(); a.nombre = limpio(a.nombre).replace(/[.,]+$/, ""); a.direccion = limpio(a.direccion).replace(/\.+$/, ""); a.telefono = limpio(a.telefono);
    if (a.abonado && !avisos.some((b) => b.tipo === a.tipo && b.abonado === a.abonado && b.ts === a.ts)) avisos.push({ ...a, nota });
  };

  // 1) Tabla de «Service generado»
  const sello = /SERVICE GENERADO[^\n]*?(\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2})/i;
  const fs = sello.exec(mail.asunto || "") || sello.exec(texto);
  const horaService = fs ? leerFechaHora(fs[1]).ts : null;
  const fila = (c) => {
    if (c.length < 6 || !/bateria\s+baja/i.test(sinTildes(c[5]))) return;
    const f = /(\d{4})-(\d{2})-(\d{2})/.exec(c[0]);
    const ts = horaService || (f ? tsAR(+f[1], +f[2], +f[3]) : recibido);
    sumar({ tipo: "service", abonado: c[1], nombre: c[2], direccion: c[3], telefono: c[4], ts, exacta: !!horaService });
  };
  if (mail.html) {
    let enTabla = false;
    for (const m of String(mail.html).matchAll(/<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi)) {
      const celdas = [...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((x) => limpio(htmlATexto(x[1])));
      if (celdas.includes("CSID")) { enTabla = true; continue; }
      if (enTabla) fila(celdas);
    }
  } else {
    const l = texto.split(/[\n\t]+/).map((x) => limpio(x.replace(/^[>\s]+/, ""))).filter(Boolean), i = l.findIndex((x) => /^TIPO SERVICE$/i.test(x));
    if (i >= 0) for (let j = i + 1; j + 5 < l.length && /^\d{4}-\d{2}-\d{2}/.test(l[j]); j += 6) fila(l.slice(j, j + 6));
  }

  // 2) «De la cuenta: …» (los saltos de línea pueden caer en cualquier lado)
  const plano = sinTildes(texto).length === texto.length ? sinTildes(texto) : texto;
  for (const m of plano.matchAll(/DE\s+LA\s+CUENTA:\s*([\w-]+)\s*-\s*([\s\S]{2,160}?)\.\s*DE\s+([\s\S]{2,200}?)\.\s*NOTIFICAMOS\s+AVISO\s+AUTOM[AÁ]TICO:\s*BATER[IÍ]A\s+BAJA(?:\s+DEL\s+D[IÍ]A\s+(\d{1,2}\/\d{1,2}\/\d{4}))?/gi)) {
    const c = cab.filter((x) => x.i < m.index && /security24/i.test(x.de) && x.ts).pop();
    const ts = c ? c.ts : directo && !cab.length ? recibido : m[4] ? leerFechaHora(m[4]).ts : recibido;
    sumar({ tipo: "notificacion", abonado: m[1], nombre: m[2], direccion: m[3], telefono: "", ts, exacta: !!c || (directo && !cab.length) });
  }

  // 3) Dice «batería baja», viene de la estación, pero con otro formato: no se pierde, se carga para revisar.
  if (!avisos.length) {
    const c = cab.filter((x) => /security24/i.test(x.de)).pop(), cuerpo = c ? texto.slice(c.i) : texto;
    if ((directo || c) && /bateria\s+baja/i.test(sinTildes(cuerpo))) avisos.push({ tipo: "otro", abonado: "", nombre: "", direccion: "", telefono: "", ts: (c && c.ts) || recibido, exacta: true, nota, asunto: limpio(mail.asunto).replace(/^((rv|re|fw|fwd):\s*)+/i, "").slice(0, 120), extracto: limpio(cuerpo.replace(/^[\s\S]*?(?:Asunto|Subject):[^\n]*\n/i, "")).slice(0, 600) });
  }
  return avisos;
}

// ---------- casilla ----------
let claveMala = 0; // si el servidor rechazó la clave, no se insiste por una hora (para que no bloquee la cuenta)
async function leerCasilla(estado) {
  const clave = process.env.MAIL_ESTACION_CLAVE, host = process.env.MAIL_ESTACION_HOST || process.env.SMTP_HOST;
  if (!clave || !host) return { sinConfigurar: true, avisos: [] };
  if (Date.now() - claveMala < 3600e3) return { error: "El servidor de mail rechazó la clave. Revisá MAIL_ESTACION_CLAVE en Vercel.", avisos: [] };
  const { ImapFlow } = require("imapflow"), { simpleParser } = require("mailparser");
  const c = new ImapFlow({ host, port: 993, secure: true, auth: { user: process.env.MAIL_ESTACION_USUARIO || "ventas@sat365.com.ar", pass: clave }, logger: false, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 25000 });
  c.on("error", () => { /* el error llega por la promesa */ });
  try {
    await c.connect();
    const caja = await c.mailboxOpen("INBOX", { readOnly: true });
    const validez = String(caja.uidValidity), sigue = estado && estado.validez === validez && estado.uid > 0;
    const que = { or: [{ body: "BATERIA" }, { subject: "SERVICE GENERADO" }, { subject: "NOTIFICACION DE SECURITY" }] };
    const uids = ((await c.search(sigue ? { uid: `${estado.uid + 1}:*`, ...que } : { since: new Date(Date.now() - DIAS_PRIMERA_VEZ * 864e5), ...que }, { uid: true })) || []).filter((u) => !sigue || u > estado.uid).sort((a, b) => a - b);
    const tanda = uids.slice(0, MAX_POR_VEZ), avisos = [];
    if (tanda.length) {
      for await (const m of c.fetch(tanda, { envelope: true, source: { maxLength: 3e6 } }, { uid: true })) {
        const de = ((m.envelope.from || [])[0] || {}).address || "";
        if (!CONFIABLES.test(de)) continue;
        try { const p = await simpleParser(m.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true }); avisos.push(...leerAvisos({ de, asunto: p.subject, fecha: p.date || m.envelope.date || new Date(), html: p.html || "", texto: p.text || "" })); } catch (e) { console.error("[mail-estacion] no se pudo leer un mail:", e.message); }
      }
    }
    const hasta = uids.length > tanda.length ? tanda[tanda.length - 1] : Math.max(Number(caja.uidNext || 1) - 1, (estado && sigue && estado.uid) || 0);
    return { avisos, leidos: tanda.length, faltan: uids.length - tanda.length, estado: { validez, uid: hasta } };
  } catch (e) {
    if (e.authenticationFailed) { claveMala = Date.now(); return { error: "El servidor de mail rechazó la clave. Revisá MAIL_ESTACION_CLAVE en Vercel.", avisos: [] }; }
    return { error: "No se pudo entrar a la casilla: " + String(e.message || e).slice(0, 120), avisos: [] };
  } finally { try { await Promise.race([c.logout(), new Promise((r) => setTimeout(r, 3000))]); } catch (e) { /* ya estaba cerrada */ } try { c.close(); } catch (e) { /* nada */ } }
}

module.exports = { RUTA, leerAvisos, leerCasilla, leerFechaHora };
