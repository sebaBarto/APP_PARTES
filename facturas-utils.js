// Lectura de las facturas en PDF que exporta el sistema de la oficina (panel → Mi SAT → Facturas).
// El N° de cliente y el de factura salen del nombre del archivo: «cliente 7117-factura 0003-00036623.pdf».
// Del texto del PDF salen la letra, la fecha, el vencimiento y el total, y se controla que el
// nombre del cliente figure en la factura. Se usa en el navegador y en las pruebas (Node).
(function (raiz) {
  const norm = (t) => String(t == null ? "" : t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // → { cliente, letra, punto, numero, comprobante } o null si el nombre no sirve.
  function leerNombre(archivo) {
    const base = norm(String(archivo || "").split(/[\\/]/).pop()).replace(/\.pdf$/, "").replace(/\s*\(\d+\)$|\s*-\s*copia$/, "").replace(/[–—]/g, "-").trim();
    // Sin la palabra «cliente» o «factura» no se acepta: «0003-00036623» se leería como el cliente 3.
    if (!/cliente|factura/.test(base)) return null;
    const m = base.match(/^(?:cliente)?[\s_.:]*(?:n[°ºo]?[\s_.:]*)?(\d{1,7})[\s_]*-?[\s_]*(?:factura)?[\s_.:]*(?:n[°ºo]?[\s_.:]*)?(?:([abcem])[\s_-]+|([abcem])(?=\d))?(?:(\d{1,5})[\s_]*-[\s_]*)?(\d{1,8})$/);
    if (!m || !/-|factura/.test(base.slice(base.indexOf(m[1]) + m[1].length))) return null;
    const cliente = m[1].replace(/^0+/, ""), numero = m[5].replace(/^0+/, "");
    if (!cliente || !numero) return null;
    const punto = m[4] ? m[4].replace(/^0+/, "") : "";
    return { cliente, letra: (m[2] || m[3] || "").toUpperCase(), punto, numero, comprobante: comprobante(punto, numero) };
  }
  const comprobante = (punto, numero) => (punto ? punto.padStart(4, "0") + "-" : "") + String(numero).padStart(8, "0");

  const FECHA = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/;
  function fechaIso(t) {
    const m = String(t || "").match(FECHA); if (!m) return "";
    const a = m[3].length === 2 ? "20" + m[3] : m[3], iso = `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    const d = new Date(iso + "T12:00:00Z");
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso && +a >= 2015 && +a <= 2100 ? iso : "";
  }
  const importes = (t) => (String(t).match(/\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}(?!\d)/g) || [])
    .map((x) => (x.lastIndexOf(",") > x.lastIndexOf(".") ? Number(x.replace(/\./g, "").replace(",", ".")) : Number(x.replace(/,/g, ""))));

  // texto: los renglones del PDF separados por \n.
  function leerTexto(texto, nombre) {
    const lineas = String(texto || "").split(/\n+/).map((l) => norm(l).replace(/\s+/g, " ").trim()).filter(Boolean);
    const todo = lineas.join(" \n ");
    // Número: tiene que figurar en el PDF el mismo que dice el nombre del archivo.
    const pares = [...todo.matchAll(/(?<!\d)(\d{4,5})\s*-\s*(\d{8})(?!\d)/g)].map((m) => ({ punto: m[1].replace(/^0+/, ""), numero: m[2].replace(/^0+/, "") }));
    const par = nombre && pares.find((p) => p.numero === nombre.numero && (!nombre.punto || p.punto === nombre.punto));
    const suelto = nombre && new RegExp("(?<!\\d)0*" + nombre.numero + "(?!\\d)").test(todo);
    const punto = (nombre && nombre.punto) || (par && par.punto) || "";
    // Letra: por el código de comprobante de ARCA (01 A, 06 B, 11 C, 51 M) o «Factura A».
    const cod = todo.match(/\bcod(?:igo)?\.?\s*(?:n[°ºo]\.?\s*)?:?\s*0*(1|6|11|51)\b/);
    const fac = todo.match(/\bfactura\s*["'«(]?\s*([abcm])\b(?!\s*[a-z]{2})/) || todo.match(/(?:^|\n)\s*([abcm])\s*(?:\n|$)/);
    const letra = (nombre && nombre.letra) || (cod ? { 1: "A", 6: "B", 11: "C", 51: "M" }[cod[1]] : fac ? fac[1].toUpperCase() : "");
    // Fechas: la de emisión y el vencimiento de pago (nunca el del CAE ni el inicio de actividades).
    let fecha = "", vence = "";
    lineas.forEach((l, i) => {
      for (const m of l.matchAll(/(fecha(?: de)?(?: emision| factura)?|emision|(?:fecha de )?(?:vencimiento|vto\.?|vence)(?: (?:de|del|para el) ?(?:pago|cae|c\.a\.e\.?|cai))?)\s*:?/g)) {
        const antes = l.slice(Math.max(0, m.index - 14), m.index), resto = l.slice(m.index + m[0].length);
        if (/cae|c\.a\.e|cai|inicio/.test(antes + m[0]) || /^\s*(?:de |del )?(?:cae|c\.a\.e|cai|inicio)/.test(resto)) continue;
        const f = fechaIso(resto.slice(0, 26)) || (!resto.trim() && !/cae|c\.a\.e|cai|inicio/.test(lineas[i + 1] || "") ? fechaIso((lineas[i + 1] || "").slice(0, 14)) : "");
        if (!f) continue;
        if (/venc|vto|vence/.test(m[0])) vence = vence || f; else fecha = fecha || f;
      }
    });
    if (vence && fecha && vence < fecha) vence = "";
    // Total: el importe del último renglón que dice «total» (no «subtotal»).
    let total = null;
    lineas.forEach((l, i) => {
      const m = l.match(/(?<!sub)(?<!sub )(?<!sub-)\btotal\b(?! (?:iva|i\.v\.a|neto|tributos|otros))/); if (!m) return;
      const v = importes(l.slice(m.index)); const w = v.length ? v : /total\s*:?\s*\$?\s*$/.test(l) ? importes(lineas[i + 1] || "") : [];
      if (w.length) total = w[w.length - 1];
    });
    return { letra, punto, fecha, vence, total, numeroOk: !!(par || suelto), conTexto: todo.length > 40 };
  }

  // ¿El nombre del cliente de la base figura en la factura? Tienen que estar al menos dos
  // palabras del nombre (o la única, si tiene una sola): alcanza para apellido y nombre aunque
  // en la base falte el segundo nombre, y no alcanza con un apellido repetido.
  const RUIDO = new Set(["srl", "sa", "sas", "sociedad", "anonima", "limitada", "responsabilidad", "del", "los", "las", "dto", "depto", "casa", "consorcio", "edificio", "administracion", "rosario", "calle", "sat", "alarmas"]);
  function nombreCoincide(nombreBase, texto) {
    const p = [...new Set(norm(nombreBase).replace(/[^a-z0-9ñ]+/g, " ").split(" "))].filter((x) => x.length > 2 && !RUIDO.has(x) && !/^\d+$/.test(x));
    if (!p.length) return false;
    const t = " " + norm(texto).replace(/[^a-z0-9ñ]+/g, " ") + " ";
    return p.filter((x) => t.includes(" " + x + " ")).length >= Math.min(2, p.length);
  }

  // Dos facturas son la misma si coinciden letra, punto de venta y número (lo que falte no se compara).
  const mismaFactura = (a, b) => a.numero === b.numero && (!a.punto || !b.punto || a.punto === b.punto) && (!a.letra || !b.letra || a.letra === b.letra);

  const api = { leerNombre, leerTexto, nombreCoincide, mismaFactura, comprobante };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else raiz.facturasUtils = api;
})(typeof window !== "undefined" ? window : globalThis);
