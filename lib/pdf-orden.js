// PDF de una orden de trabajo firmada por el cliente (ver lib/ordenes.js).
const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");
const fs = require("fs");
const path = require("path");
const D = require("../orden-doc.js");

const RUTA_LOGO = path.join(__dirname, "..", "icons", "logo.png");
const ANCHO = 595.28, ALTO = 841.89, X = 50, W = ANCHO - 2 * X, PIE = 56;
const NEGRO = rgb(0.1, 0.09, 0.085), AMARILLO = rgb(1, 0.75, 0.2), GRIS = rgb(0.36, 0.34, 0.31);

// Las letras estándar del PDF no tienen algunos símbolos (emojis, comillas raras).
const plano = (s) => String(s == null ? "" : s).replace(/[‘’]/g, "'").replace(/[“”„]/g, '"').replace(/[–—−]/g, "-").replace(/…/g, "...").replace(/\s+/g, " ").replace(/[^\x20-\x7E\xA0-\xFF]/g, "").trim();

function partir(texto, fuente, tam, ancho) {
  const lineas = [];
  let l = "";
  for (let p of plano(texto).split(" ")) {
    while (fuente.widthOfTextAtSize(p, tam) > ancho) { // palabra más larga que el renglón
      let n = p.length;
      while (n > 1 && fuente.widthOfTextAtSize(p.slice(0, n), tam) > ancho) n--;
      if (l) { lineas.push(l); l = ""; }
      lineas.push(p.slice(0, n)); p = p.slice(n);
    }
    const c = l ? l + " " + p : p;
    if (fuente.widthOfTextAtSize(c, tam) > ancho) { lineas.push(l); l = p; } else l = c;
  }
  if (l) lineas.push(l);
  return lineas.length ? lineas : [""];
}

// doc: { numero, fecha, secciones } · f: { nombre, dni, fecha_txt, ip, via, huella, constancia } · firma: Buffer PNG
async function generarOrdenPDF(doc, f, firma) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Orden de trabajo ${doc.numero}`);
  pdf.setAuthor("SAT");
  const N = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
  let p, y;
  const pagina = () => { p = pdf.addPage([ANCHO, ALTO]); y = ALTO - 52; };
  const lugar = (h) => { if (y - h < PIE) pagina(); };
  const texto = (s, o = {}) => {
    const { x = X, w = W, fuente = N, tam = 10.5, color = NEGRO } = o;
    partir(s, fuente, tam, w).forEach((l) => { lugar(14); p.drawText(l, { x, y, size: tam, font: fuente, color }); y -= tam * 1.35; });
  };
  const fila = (celdas, xs, ws, fuentes) => {
    const ls = celdas.map((c, i) => partir(c, fuentes[i], 10.5, ws[i])), n = Math.max(...ls.map((l) => l.length));
    for (let j = 0; j < n; j++) { // renglón por renglón: una celda muy larga puede seguir en otra hoja
      lugar(14);
      ls.forEach((l, i) => { if (l[j]) p.drawText(l[j], { x: xs[i], y, size: 10.5, font: fuentes[i], color: NEGRO }); });
      y -= 14;
    }
    y -= 2;
  };

  pagina();
  p.drawRectangle({ x: 0, y: ALTO - 72, width: ANCHO, height: 72, color: NEGRO });
  const logo = await pdf.embedPng(fs.readFileSync(RUTA_LOGO));
  p.drawImage(logo, { x: X, y: ALTO - 56, width: 119, height: 119 * logo.height / logo.width });
  p.drawText(plano(`Orden de trabajo ${doc.numero}`), { x: 300, y: ALTO - 34, size: 17, font: B, color: rgb(1, 1, 1) });
  p.drawText(plano(`Emitida el ${doc.fecha}`), { x: 300, y: ALTO - 52, size: 10, font: N, color: AMARILLO });
  y = ALTO - 92;
  texto(`SAT, de Alfredo Thiesing. ${D.DOMICILIO_SAT}. ${D.MAIL_SAT}`, { tam: 9.5, color: GRIS });

  const C3 = [[X, X + 45, X + 290], [40, 237, W - 290]];
  for (const s of doc.secciones) {
    lugar(50);
    y -= 8;
    p.drawText(plano(s.titulo), { x: X, y, size: 13, font: B, color: NEGRO });
    y -= 6;
    p.drawLine({ start: { x: X, y }, end: { x: X + W, y }, thickness: 1.5, color: AMARILLO });
    y -= 16;
    if (s.datos) s.datos.forEach(([k, v]) => fila([k, v || "Sin dato"], [X, X + 130], [125, W - 130], [N, k === "Total" || k === "Precio global" ? B : N]));
    else if (s.equipos) { fila(["Cant.", "Equipo", "Ubicación"], ...C3, [B, B, B]); s.equipos.forEach((f3) => fila(f3, ...C3, [N, N, N])); }
    else if (s.lista) s.lista.forEach((l, i) => { lugar(partir(l, N, 10.5, W - 18).length * 14.2); p.drawText(`${i + 1}.`, { x: X, y, size: 10.5, font: N, color: NEGRO }); texto(l, { x: X + 18, w: W - 18 }); y -= 3; });
    else texto(s.texto);
  }

  lugar(230);
  y -= 12;
  texto(D.CONFIRMACION, { fuente: B });
  const img = await pdf.embedPng(firma);
  const k = Math.min(200 / img.width, 75 / img.height);
  y -= img.height * k + 4;
  p.drawImage(img, { x: X, y, width: img.width * k, height: img.height * k });
  p.drawLine({ start: { x: X, y: y - 3 }, end: { x: X + 220, y: y - 3 }, thickness: 1, color: NEGRO });
  y -= 18;
  texto(f.nombre, { fuente: B });
  texto(`DNI ${f.dni}`);
  y -= 8;
  texto("Constancia de firma electrónica", { fuente: B, tam: 10 });
  const ch = { tam: 9, color: GRIS };
  texto(`Firmada el ${f.fecha_txt} (hora argentina) desde el enlace personal enviado por ${f.via}.${f.ip ? ` Conexión: ${f.ip}.` : ""}`, ch);
  texto(`Huella del documento (SHA-256): ${f.huella}`, ch);
  texto(`Constancia de la firma (SHA-256): ${f.constancia}`, ch);

  const hojas = pdf.getPages();
  hojas.forEach((h, i) => h.drawText(plano(`${doc.numero} - Página ${i + 1} de ${hojas.length}`), { x: X, y: 30, size: 9, font: N, color: GRIS }));
  return Buffer.from(await pdf.save());
}
module.exports = { generarOrdenPDF };
