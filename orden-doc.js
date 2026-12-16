// Órdenes de trabajo a firmar: el contenido del documento.
//
// Lo usan las tres puntas y por eso vive en un solo archivo: la vista previa en la
// APP y en el panel (ordenes-ui.js), la página donde firma el cliente y el PDF
// (lib/ordenes.js y lib/pdf-orden.js). Así lo que se ve antes de mandar es
// exactamente lo que el cliente firma.
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.OrdenDoc = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  const MAIL_SAT = "administracion@sat365.com.ar";
  const DOMICILIO_SAT = "Bv. Avellaneda 404, Rosario, Santa Fe";
  const TIPOS = ["Instalación nueva", "Ampliación", "Adicional de obra", "Service con presupuesto"];
  const IVAS = { final: "Final, IVA incluido", mas: "Más IVA", mas_mo: "IVA incluido en materiales; mano de obra más IVA" };
  const CONFIRMACION = "Confirmo que solicité los trabajos detallados, revisé las cantidades y ubicaciones, y acepto el precio y las condiciones.";

  // Punto de partida de una orden nueva (se cambia en cada cliente).
  const nueva = () => ({
    nombre: "", numero_cliente: "", firmante: "", doc: "", direccion: "", telefono: "", mail: "",
    tipo: "Ampliación", desc: "", items: [{ cant: 1, d: "", u: "" }],
    no_incluye: "Albañilería, pintura, instalación eléctrica de 220 V, internet y trabajos en altura.",
    materiales: "", mano_obra: "", ajuste: 0, iva: "final", abono: "", abono_iva: false,
    solo_global: false, precio_global: "",
    anticipo: 50, forma_pago: "", garantia: 12, validez: 3, plazo: "A coordinar una vez acreditado el anticipo",
    presupuesto: "", adicional_de: "",
  });

  // "1.450" son mil cuatrocientos cincuenta; "1.450,50" también lleva centavos.
  function numero(v) {
    if (typeof v === "number") return isFinite(v) ? v : 0;
    let t = String(v == null ? "" : v).replace(/[^\d.,-]/g, "");
    if (!t) return 0;
    if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
    else if (t.includes(",")) t = t.replace(",", ".");
    else if ((t.match(/\./g) || []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(t)) t = t.replace(/\./g, "");
    const n = Number(t);
    return isFinite(n) ? n : 0;
  }
  const pesos = (n) => "$ " + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fechaAR = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const mailValido = (m) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(String(m || ""));

  // Deja la orden con los campos y los largos que corresponden.
  function limpiar(o) {
    o = o && typeof o === "object" ? o : {};
    const t = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    const entre = (v, a, b) => Math.max(a, Math.min(b, Math.round(numero(v))));
    const plata = (v) => Math.max(0, Math.min(1e12, Math.round(numero(v))));
    return {
      nombre: t(o.nombre, 150), numero_cliente: t(o.numero_cliente, 30), firmante: t(o.firmante, 100), doc: t(o.doc, 20),
      direccion: t(o.direccion, 200), telefono: t(o.telefono, 40), mail: t(o.mail, 150),
      tipo: TIPOS.includes(o.tipo) ? o.tipo : TIPOS[0], desc: t(o.desc, 1500),
      items: (Array.isArray(o.items) ? o.items : []).slice(0, 120).map((i) => ({ cant: entre(i && i.cant, 1, 9999), d: t(i && i.d, 300), u: t(i && i.u, 200) })).filter((i) => i.d),
      no_incluye: t(o.no_incluye, 800),
      materiales: plata(o.materiales), mano_obra: plata(o.mano_obra), ajuste: Math.round(numero(o.ajuste)), iva: IVAS[o.iva] ? o.iva : "final",
      // Precio global: el cliente ve un solo importe. Materiales y mano de obra quedan guardados para la oficina.
      ...(o.solo_global === true ? { solo_global: true, precio_global: plata(o.precio_global) } : {}),
      abono: plata(o.abono), abono_iva: o.abono_iva === true,
      anticipo: entre(o.anticipo, 0, 100), forma_pago: t(o.forma_pago, 120), garantia: entre(o.garantia, 1, 120), validez: entre(o.validez, 1, 90),
      plazo: t(o.plazo, 200), presupuesto: t(o.presupuesto, 30), adicional_de: t(o.adicional_de, 20),
    };
  }
  // Qué falta para poder mandarla ("" = está completa). via: "mail" | "whatsapp"
  function falta(o, via) {
    if (!o.nombre) return "Falta el nombre del cliente.";
    if (!o.firmante) return "Falta quién firma.";
    if (!o.direccion) return "Falta el domicilio de la obra.";
    if (o.mail && !mailValido(o.mail)) return "El mail no parece válido.";
    if (via === "mail" && !o.mail) return "Para mandarla por mail falta el mail del cliente.";
    if (!o.desc) return "Contá qué pidió el cliente.";
    if (!o.items.length) return "Cargá al menos un equipo o trabajo.";
    if (totales(o).total <= 0) return "Falta el precio.";
    if (o.solo_global && o.iva === "mas_mo") return "Con precio global, elegí si el IVA ya está incluido o se suma.";
    return "";
  }
  function totales(o) {
    const total = o.solo_global ? numero(o.precio_global) : numero(o.materiales) + numero(o.mano_obra) + numero(o.ajuste);
    const anticipo = Math.round((total * Math.max(0, Math.min(100, numero(o.anticipo)))) / 100);
    return { total, anticipo, saldo: total - anticipo };
  }

  // El documento: [{ titulo, datos: [[k, v]] } | { titulo, texto } | { titulo, equipos: [[cant, d, u]] } | { titulo, lista: [..] }]
  // vence: "YYYY-MM-DD"
  function secciones(o, vence) {
    const t = totales(o), hayAnticipo = t.anticipo > 0;
    const s = [
      { titulo: "Cliente", datos: [["Nombre", o.nombre], ["Quién firma", o.firmante], ["DNI o CUIT", o.doc], ["Domicilio de obra", o.direccion], ["Teléfono", o.telefono], ["Mail", o.mail]] },
      { titulo: "Trabajo solicitado", texto: `${o.tipo}${o.adicional_de ? ` de la orden ${o.adicional_de}` : ""}. ${o.desc}` },
      { titulo: "Equipos y ubicación", equipos: o.items.map((i) => [String(i.cant), i.d, i.u || "A definir con el cliente"]) },
      { titulo: "Precio y pago", datos: [
        ...(o.solo_global ? [["Precio global", pesos(t.total)]] : [
          ["Materiales", pesos(o.materiales)], ["Mano de obra", pesos(o.mano_obra)],
          ...(o.ajuste ? [["Ajuste por redondeo", (o.ajuste < 0 ? "- " : "") + pesos(Math.abs(o.ajuste))]] : []),
          ["Total", pesos(t.total)],
        ]),
        ["IVA", IVAS[o.iva]],
        ...(hayAnticipo ? [[`Anticipo ${o.anticipo}%`, pesos(t.anticipo)], ["Saldo al finalizar", pesos(t.saldo)]] : [["Anticipo", "Sin anticipo"]]),
        ...(o.forma_pago ? [["Forma de pago", o.forma_pago]] : []),
        ...(o.abono ? [["Abono mensual", pesos(o.abono) + (o.abono_iva ? " + IVA" : "")]] : []),
        ...(o.presupuesto ? [["Presupuesto", o.presupuesto]] : []),
      ] },
      ...(o.no_incluye ? [{ titulo: "No incluye", texto: o.no_incluye }] : []),
      { titulo: "Condiciones", lista: [
        `Esta orden se puede firmar hasta el ${fechaAR(vence)}. El trabajo se agenda con la orden firmada${hayAnticipo ? " y el anticipo acreditado" : ""}.`,
        ...(o.plazo ? [`Plazo del trabajo: ${o.plazo.charAt(0).toLowerCase() + o.plazo.slice(1).replace(/\.$/, "")}.`] : []),
        "Todo cambio o agregado se presupuesta aparte y se hace solo con la aceptación previa del cliente.",
        "El cliente facilita el acceso y confirma que está autorizado a pedir el trabajo en ese domicilio.",
        `Garantía: ${o.garantia} ${o.garantia === 1 ? "mes" : "meses"} sobre los equipos y la instalación desde la entrega, a cargo de SAT. No cubre golpes, humedad, descargas eléctricas ni intervención de terceros.`,
        "El sistema de seguridad ayuda a detectar y disuadir. No asegura que no ocurra un hecho ni reemplaza un seguro.",
        `Derecho de arrepentimiento: si sos consumidor final y contratás a distancia o fuera del local de SAT, podés revocar esta aceptación dentro de los 10 días corridos desde la firma o la entrega, lo último que ocurra, sin costo, escribiendo a ${MAIL_SAT}.`,
      ] },
    ];
    return s;
  }

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
  // HTML del documento (vista previa y página del cliente). Las clases las pinta cada página.
  function html(secs) {
    return secs.map((s) => `<h3>${esc(s.titulo)}</h3>` + (
      s.datos ? `<dl>${s.datos.map(([k, v]) => `<dt>${esc(k)}</dt><dd${k === "Total" || k === "Precio global" ? ' class="od-total"' : ""}>${esc(v) || "Sin dato"}</dd>`).join("")}</dl>`
        : s.equipos ? `<table><thead><tr><th>Cant.</th><th>Equipo</th><th>Ubicación</th></tr></thead><tbody>${s.equipos.map((f) => `<tr>${f.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
          : s.lista ? `<ol>${s.lista.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`
            : `<p>${esc(s.texto)}</p>`)).join("");
  }

  return { MAIL_SAT, DOMICILIO_SAT, TIPOS, IVAS, CONFIRMACION, nueva, numero, pesos, fechaAR, mailValido, limpiar, falta, totales, secciones, html, esc };
});
