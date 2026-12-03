/* =====================================================================
   TAREAS POR VOZ — entiende una tarea dictada.
   «Llamar a Gómez por el presupuesto para Marcos mañana, urgente, cliente 1234»
     → { titulo: "Llamar a Gómez por el presupuesto", asignados: ["Marcos Pellegrini"],
         vence: "2026-12-03", prioridad: "alta", clienteNumero: "1234" }
   Lo usa tareas.js (botón 🎤 de la tarea nueva). Funciona también en Node (tests).
   ===================================================================== */
(function (raiz) {
  "use strict";
  const sinTildes = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const iso = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const sumar = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const DIAS = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };
  const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
  const NUM = { uno: 1, un: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, quince: 15, veinte: 20, treinta: 30 };

  // Trabaja sobre el texto sin tildes y en minúscula (mismo largo que el original, así se
  // pueden recortar del original los pedazos reconocidos).
  function interpretar(texto, op) {
    op = op || {};
    const hoy = op.hoy ? new Date(op.hoy) : new Date();
    const personas = (op.personas || []).filter(Boolean);
    let orig = String(texto || "").replace(/\s+/g, " ").trim();
    const r = { titulo: "", asignados: [], vence: "", prioridad: "", clienteNumero: "", entendido: [] };
    const quitar = (re, fn) => {
      const n = sinTildes(orig); const m = re.exec(n);
      if (!m) return false;
      if (fn(m) === false) return false;
      orig = (orig.slice(0, m.index) + " " + orig.slice(m.index + m[0].length)).replace(/\s+/g, " ").trim();
      return true;
    };

    // Prioridad
    quitar(/(?:^|[\s,.])(?:es |con )?(?:urgente|prioridad alta|alta prioridad|muy importante)(?=$|[\s,.])/, () => { r.prioridad = "alta"; r.entendido.push("prioridad alta"); });
    if (!r.prioridad) quitar(/(?:^|[\s,.])(?:prioridad baja|baja prioridad|sin apuro|cuando se pueda)(?=$|[\s,.])/, () => { r.prioridad = "baja"; r.entendido.push("prioridad baja"); });

    // Cliente por número
    quitar(/(?:^|[\s,.])(?:del |al |el |para el )?cliente (?:numero |nro\.? |n° |nº )?(\d{1,6})(?=$|[\s,.])/, (m) => { r.clienteNumero = m[1]; r.entendido.push("cliente " + m[1]); });

    // Fecha
    const ponerFecha = (d, txt) => { r.vence = iso(d); r.entendido.push("vence " + txt); };
    const fechas = [
      [/(?:^|[\s,.])(?:para |vence |hasta )?pasado manana(?=$|[\s,.])/, () => ponerFecha(sumar(hoy, 2), "pasado mañana")],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:el )?(?:dia de )?manana(?=$|[\s,.])/, (m, n) => {
        // «por la mañana» / «a la mañana» es un horario, no una fecha
        if (/(?:por|a|de) la $/.test(n.slice(0, m.index + 1))) return false;
        ponerFecha(sumar(hoy, 1), "mañana");
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?hoy(?: mismo)?(?=$|[\s,.])/, () => ponerFecha(hoy, "hoy")],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:en|dentro de) (\d{1,2}|\w+) dias?(?=$|[\s,.])/, (m) => {
        const k = /^\d+$/.test(m[1]) ? +m[1] : NUM[m[1]]; if (!k) return false; ponerFecha(sumar(hoy, k), "en " + k + (k === 1 ? " día" : " días"));
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:la )?(?:semana que viene|proxima semana)(?=$|[\s,.])/, () => {
        const k = ((8 - hoy.getDay()) % 7) || 7; ponerFecha(sumar(hoy, k), "la semana que viene (lunes)");
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:el )?fin de mes(?=$|[\s,.])/, () => ponerFecha(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0), "a fin de mes")],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:el )?(?:proximo |este )?(domingo|lunes|martes|miercoles|jueves|viernes|sabado)(?: que viene| proximo)?(?=$|[\s,.])/, (m) => {
        const k = ((DIAS[m[1]] - hoy.getDay() + 7) % 7) || 7; ponerFecha(sumar(hoy, k), "el " + m[1]);
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:el )?(?:dia )?(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?=$|[\s,.])/, (m) => {
        let d = new Date(hoy.getFullYear(), MESES[m[2]] - 1, +m[1]); if (d.getMonth() !== MESES[m[2]] - 1) return false;
        if (iso(d) < iso(hoy)) d = new Date(hoy.getFullYear() + 1, MESES[m[2]] - 1, +m[1]);
        ponerFecha(d, "el " + m[1] + " de " + m[2]);
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?(?:el )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=$|[\s,.])/, (m) => {
        const a = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : hoy.getFullYear();
        let d = new Date(a, +m[2] - 1, +m[1]); if (d.getMonth() !== +m[2] - 1) return false;
        if (!m[3] && iso(d) < iso(hoy)) d = new Date(a + 1, +m[2] - 1, +m[1]);
        ponerFecha(d, "el " + m[1] + "/" + m[2]);
      }],
      [/(?:^|[\s,.])(?:para |vence |hasta )?el (?:dia )?(\d{1,2})(?=$|[\s,.])/, (m) => {
        const n = +m[1]; if (n < 1 || n > 31) return false;
        let d = new Date(hoy.getFullYear(), hoy.getMonth(), n);
        if (d.getDate() !== n || iso(d) < iso(hoy)) d = new Date(hoy.getFullYear(), hoy.getMonth() + 1, n);
        if (d.getDate() !== n) return false;
        ponerFecha(d, "el " + n);
      }],
    ];
    for (const [re, fn] of fechas) { if (quitar(re, (m) => fn(m, sinTildes(orig)))) break; }

    // Personas: «para Marcos», «asignale a Brenda y Paula», «a cargo de Norma», «para mí»
    const yo = op.yo || "";
    const nombres = personas.map((p) => {
      const n = sinTildes(p); const pal = n.split(" ");
      return { p, claves: [n, pal[0], ...(pal.length > 1 ? [pal[pal.length - 1]] : [])] };
    });
    const buscar = (palabras) => {
      // Devuelve [persona, cuántas palabras usó] con el nombre más largo que coincida
      for (const largo of [3, 2, 1]) {
        const k = palabras.slice(0, largo).join(" "); if (!k || palabras.length < largo) continue;
        const hits = nombres.filter((x) => x.claves.includes(k));
        if (hits.length === 1) return [hits[0].p, largo];
      }
      return null;
    };
    let siguio = true;
    while (siguio) {
      siguio = false;
      const n = sinTildes(orig);
      const re = /(?:^|[\s,.])(para|asignale a|asignasela a|asignar a|asignado a|asignada a|a cargo de|que lo haga|que la haga) /g;
      let m;
      while ((m = re.exec(n))) {
        const ini = m.index + m[0].length;
        const resto = n.slice(ini).replace(/[,.]/g, " ").split(" ").filter(Boolean);
        if (/^(mi|mi mismo|mi misma)$/.test(resto[0] || "") && yo) {
          const fin = n.indexOf(resto[0], ini) + resto[0].length;
          if (!r.asignados.includes(yo)) r.asignados.push(yo);
          orig = (orig.slice(0, m.index) + " " + orig.slice(fin)).replace(/\s+/g, " ").trim(); siguio = true; break;
        }
        const quien = [];
        let i = 0;
        for (;;) {
          const h = buscar(resto.slice(i)); if (!h) break;
          quien.push(h[0]); i += h[1];
          if (resto[i] === "y" || resto[i] === "e") { const h2 = buscar(resto.slice(i + 1)); if (h2) { i += 1; continue; } }
          break;
        }
        if (!quien.length) continue;
        // Fin del pedazo reconocido: contamos palabras desde `ini` en el texto normalizado
        let fin = ini, usadas = 0;
        const reP = /[^\s,.]+/g; reP.lastIndex = ini; let w;
        while (usadas < i && (w = reP.exec(n))) { fin = w.index + w[0].length; usadas++; }
        quien.forEach((q) => { if (!r.asignados.includes(q)) r.asignados.push(q); });
        orig = (orig.slice(0, m.index) + " " + orig.slice(fin)).replace(/\s+/g, " ").trim(); siguio = true; break;
      }
    }
    if (r.asignados.length) r.entendido.push("para " + r.asignados.map((x) => (x === yo ? "vos" : x)).join(" y "));

    // Título prolijo
    let t = orig.replace(/\s+([,.;:])/g, "$1").replace(/([,.;:]\s*){2,}/g, ", ").replace(/^[\s,.;:y]+|[\s,.;:]+$/g, "").replace(/\s+(y|e)$/i, "").trim();
    t = t.charAt(0).toLocaleUpperCase("es") + t.slice(1);
    let desc = "";
    if (t.length > 140) { const corte = t.lastIndexOf(" ", 137); desc = t; t = t.slice(0, corte > 60 ? corte : 137) + "…"; }
    r.titulo = t; r.desc = desc;
    return r;
  }

  const api = { interpretar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.TareasVoz = api;
})(typeof window !== "undefined" ? window : this);
