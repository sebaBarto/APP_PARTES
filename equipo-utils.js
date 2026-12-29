// ============================================================
// EQUIPO DEL CLIENTE: qué sistema de alarma tiene y de cuándo es la batería
//
// Se deduce de los partes (materiales, lo que se pidió y lo que se hizo) y
// la oficina lo puede corregir a mano desde el panel. Lo usan la ficha del
// cliente (APP y panel) y el aviso al técnico cuando abre un service.
// Funciones puras: se cargan en el navegador y en Node (pruebas).
// ============================================================
(function (raiz) {
  const EQUIPO_BATERIA_ATENCION = 18; // meses: «prestá atención»
  const EQUIPO_BATERIA_CAMBIAR = 24; // meses: «cambiala»
  const EQUIPO_MARCAS = ["Paradox", "Ajax", "DSC", "Caddx", "Hikvision", "X-28"];
  // Marca y modelos típicos de cada una (centrales, teclados, comunicadores).
  const PATRONES_MARCA = {
    Paradox: [/parad[oi]x/, /\bsp[- ]?(4000|5500|6000|7000|65)\b/, /\bmg[- ]?(5000|5050|5075)\b/, /\bevo[- ]?(48|96|192|hd)?\b|\bdigiplex\b|\bzx[- ]?8\b|\bacm[- ]?12\b/, /\bip ?180\b/, /\brx1 receptor\b|\brtx3\b|\bdctxp2\b|\bnv[- ]?(37|780)\w*\b/, /\bk[- ]?(10|32|35|64|636|641|656)(lcd|h|plus|\+)?\b/, /\btm-?(50|70)\b/, /\bipw?[- ]?150\b/, /\bpcs-?2[56]\d\b/],
    Ajax: [/\bajax\b/, /(?<!\b(?:usb|hdmi|red|ax ?-?pro|hikvision) )\bhub(?! ?-?(?:usb|hdmi|de red|ax|hik))(?: ?(?:2|plus|hybrid))?\b/, /\brex ?2?\b/],
    DSC: [/\bdsc\b/, /\bpc-?(1616|1832|1864|585|1555|1565|5010)\w*\b/, /\bpk-?55\d\d\b/,
      // 585 y 1832 solos también son alturas de calle, teléfonos o precios: tienen que venir pegados a un equipo o ser un material.
      /\b(central|placa|panel|sistema|alarma|teclado|modelo|pc)\s+((dsc|pc|modelo|de|la|el|una?|por|es)\s+)*(585|1832)\b|\b(585|1832)\s+(dsc|x ?\d)\b/, /\bpowerseries\b/],
    Caddx: [/\bcadd?i?xx?\b/, /\bnx[- ]?(4|6|8|8e|148e?|1192)\b/, /\bnetworx\b/],
    Hikvision: [/\bax ?-?pro\b/],
    "X-28": [/\bx-? ?28\b/],
  };
  // Comunicadores: cómo los nombran los partes -> cómo se muestran.
  const COMUNICADORES = {
    CityMesh: /\bcit[yi] ?mesh\b/, "NT-Link": /\bnt[- ]?link\b/, "Nanocomm 5800": /\bnano ?comm?\b(?! ?ip)|\bgprs ?5800\b|\b5800 ?wgr?\b|\b(al|el|del) 5800\b/,
    "Paradox IP150": /\bipw?[- ]?150\b/, "Paradox IP180": /\bip ?180\b/, "Paradox PCS265": /\bpcs ?-?2[56]\d\w*\b/, "Lantrix TH200": /\blantrix\b|\bth[- ]?200\b/,
  };
  // Un presupuesto o un «a futuro» no es algo que el cliente tenga.
  const NO_HECHO = /presupuest|cotiz|opcional|a futuro/;
  const sinPropuestas = (t) => String(t || "").split(/(?<=[.;\n~])\s*/).filter((f) => { const x = sinAcentos(f); return !NO_HECHO.test(x) || /aprobad/.test(x); }).join(" ");
  const EQUIPOS = /\b(central|panel|teclado|hub|sistema|comunicador|placa|alarma)\b/;
  const CAMBIO = /\b(cambio|cambi[oó]|reemplaz\w*|recambio|migraci[oó]n|migr[oó]|actualiz\w*|nueva central|central nueva|se instal\w*|instalaci[oó]n)\b[^.;\n]{0,40}\b(sistema|central|panel|alarma|equipo|hub)\b|\b(sistema|central|panel|alarma|hub)\b[^.;\n]{0,15}\b(nuev[oa]|cambiad[oa]|reemplazad[oa])\b/;

  const sinAcentos = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const normalizarNombre = (t) => sinAcentos(t).replace(/[^a-z0-9]+/g, " ").trim();
  const normalizarNumero = (n) => String(n == null ? "" : n).replace(/\D/g, "").replace(/^0+/, "");
  // Clave del cliente: el N° de cliente si hay, si no el nombre.
  function claveCliente(numero, nombre) {
    const n = normalizarNumero(numero);
    if (n) return "n:" + n;
    const c = normalizarNombre(nombre);
    return c ? "c:" + c : "";
  }

  // ---------- Batería ----------
  const BAT = "bater[ií]as?";
  // En materiales el catálogo la abrevia: «Bat. vapex 12V7Ah x1». Solo con 12V: así no entran
  // las pilas de los sensores inalámbricos.
  const BAT_CATALOGO = /\bbat\b\.?[^,;\n]*\b12\s*v/;
  const BAT_SI = [
    new RegExp(`\\b(cambi\\w*|reemplaz\\w*|recambio|coloc\\w*|instal\\w*|puse|pusimos|se puso|se pone|nueva|repuse|repuso)\\b[^.;\\n]{0,25}\\b${BAT}\\b`),
    new RegExp(`\\b${BAT}\\b[^.;\\n]{0,15}\\b(nueva|nuevas|cambiada|cambiadas|reemplazada|reemplazadas|colocada)\\b`),
    new RegExp(`\\b${BAT}\\b[^.;\\n]{0,30}\\b(se cambi\\w*|se reemplaz\\w*|la cambi\\w*|la reemplac\\w*)`),
  ];
  // «Hay que cambiar la batería», «no se cambió la batería», «presupuesto de batería»…: no es un cambio hecho.
  const BAT_NO = new RegExp(`\\b(no se|no|sin|falta|faltaria|hay que|habria que|hace falta|necesita|requiere|recomend\\w*|sugier\\w*|cotiz\\w*|presupuest\\w*|pendiente|proxima|probar|revisar|controlar|medir)\\b[^.;\\n]{0,25}\\b${BAT}\\b`);
  const BAT_FLOJA = new RegExp(`\\b${BAT}\\b[^.;\\n]{0,10}\\b(baja|agotada|descargada|vieja|hinchada)\\b(?![^.;\\n]{0,25}\\b(cambi|reemplaz))`);
  // «Se cambia batería agotada» sí es un cambio hecho, aunque diga agotada.
  const BAT_HECHO = new RegExp(`\\b(se (cambi|reemplaz)(o|a|aron|an)|cambie|cambiamos|reemplace)\\b[^.;\\n]{0,15}\\b${BAT}\\b`);
  function cambioDeBateriaEn(texto) {
    const t = sinAcentos(texto);
    if (!new RegExp(BAT).test(t)) return false;
    // Se revisa cada frase por separado.
    return t.split(/[.;\n]+/).some((f) => BAT_SI.some((r) => r.test(f)) && !BAT_NO.test(f) && (BAT_HECHO.test(f) || !BAT_FLOJA.test(f)));
  }
  // De un parte: { fecha, fuente: "materiales" | "hecho" | "pedido" | "instalacion" } o null.
  function bateriaDeParte(p) {
    if (!p || !p.fecha) return null;
    const mats = sinAcentos(p.materiales || "");
    if (new RegExp(`\\b${BAT}\\b`).test(mats) || BAT_CATALOGO.test(mats)) return { fecha: p.fecha, fuente: "materiales" };
    if (cambioDeBateriaEn(p.observaciones)) return { fecha: p.fecha, fuente: "hecho" };
    if (p.es_instalacion) return { fecha: p.fecha, fuente: "instalacion" };
    const dicha = equipoDeclarado(p).bateria;
    if (dicha) return { fecha: dicha.fecha > p.fecha ? p.fecha : dicha.fecha, fuente: dicha.aproximada ? "tecnico_aprox" : "tecnico" };
    if (cambioDeBateriaEn(p.tarea) || /^\s*(cambio|reemplazo|recambio)\s+(de\s+)?bater/.test(sinAcentos(p.tarea))) return { fecha: p.fecha, fuente: "pedido" };
    return null;
  }

  // ---------- Sistema ----------
  // Marcas que nombra un texto, con dónde aparecen.
  function marcasEn(texto) {
    const t = sinAcentos(texto), r = [];
    Object.entries(PATRONES_MARCA).forEach(([marca, pats]) => {
      let pos = -1, modelo = false;
      pats.forEach((p, k) => { const m = new RegExp(p.source, "g"); let x; while ((x = m.exec(t))) { pos = Math.max(pos, x.index); if (k > 0) modelo = true; } });
      if (pos >= 0) r.push({ marca, pos, modelo }); // modelo: nombró un equipo (SP5500, PC1616…), no solo la marca
    });
    // La AX Pro también tiene «hub»: sin la palabra Ajax, es de la Hikvision.
    return r.some((x) => x.marca === "Hikvision") && !/\bajax\b/.test(t) ? r.filter((x) => x.marca !== "Ajax") : r;
  }
  // Lo que contesta el técnico en el cartel del parte queda como un renglón en Observaciones:
  // «Equipo del cliente: sistema Paradox, comunicador CityMesh, batería de 03/2025.» Es un dato firme.
  // bateria: "03/2025", "2025" (sin mes) o "anterior a 2024".
  function textoEquipo({ sistema, comunicador, bateria }) {
    const partes = [sistema && `sistema ${sistema}`, comunicador && `comunicador ${comunicador}`, bateria && `batería ${/^\d/.test(bateria) ? "de " : ""}${bateria}`].filter(Boolean);
    return partes.length ? `Equipo del cliente: ${partes.join(", ")}.` : "";
  }
  function equipoDeclarado(p) {
    const m = sinAcentos(p && p.observaciones).match(/equipo del cliente: (?:sistema ([^,.\n]+))?(?:, )?(?:comunicador ([^,.\n]+))?(?:, )?(?:bateria (?:de (?:(\d{2})\/)?(\d{4})|anterior a (\d{4})))?\./);
    if (!m) return {};
    const de = (lista, v) => v && lista.find((x) => sinAcentos(x) === v.trim());
    return { sistema: m[1] ? de(EQUIPO_MARCAS, m[1]) || "Otro" : "", comunicador: de(Object.keys(COMUNICADORES), m[2]) || "",
      // Sin el mes se toma la mitad del año; «anterior a 2024», la mitad de 2023.
      bateria: m[4] ? { fecha: `${m[4]}-${m[3] || "07"}-01`, aproximada: !m[3] } : m[5] ? { fecha: `${m[5] - 1}-07-01`, aproximada: true } : null };
  }
  // ¿El parte es de una alarma? (cámaras, porteros y cocheras solos no lo son)
  const ES_ALARMA = /\b(alarmas?|central(es)?|teclados?|zonas?|sirenas?|magneticos?|mg|sensor(es)?|infrarrojos?|pir|barreras?|monitoreo|abonado|comunicador|gprs|chip|city ?mesh|nt ?link|nanocomm?|reporta(ndo)?|(falso )?disparos?|hub|panico|particion(es)?|z\d{1,2})\b/;
  const NO_ALARMA = /\b(camaras?|dvr|nvr|ups|porteros?|videoporteros?|cerraduras?|porton(es)?)\b/;
  const esDeAlarma = (...textos) => { const t = sinAcentos(textos.filter(Boolean).join(" ")); return ES_ALARMA.test(t) || (/\bbaterias?\b/.test(t) && !NO_ALARMA.test(t)); };
  // De un parte: { marca, fuerza (1 mención, 2 junto a un equipo, 3 instalado/cambio), cambio } o null.
  function sistemaDeParte(p) {
    if (!p) return null;
    const declarado = equipoDeclarado(p).sistema;
    if (declarado) return { marca: declarado, fuerza: 3, cambio: false };
    const enMat = marcasEn(p.materiales);
    const texto = [p.tarea, p.observaciones].filter(Boolean).map(sinPropuestas).join(". ");
    const enTexto = marcasEn(texto);
    if (!enMat.length && !enTexto.length) return null;
    const t = sinAcentos(texto);
    // «Cambio de batería» no es un cambio de sistema.
    const sinBateria = t.replace(/\b(cambi\w*|reemplaz\w*|recambio)\s+(de\s+)?(la\s+|las\s+)?bater[ií]as?\b/g, (m) => " ".repeat(m.length)); // mismo largo: las posiciones no cambian
    const cambio = CAMBIO.test(sinBateria) || !!p.es_instalacion;
    // «de DSC a Ajax», «reemplazo la central DSC por una Ajax»: la que va después de «a» / «por».
    const elegir = (lista, txt) => {
      if (lista.length === 1) return lista[0].marca;
      const despues = lista.filter((x) => /\b(a|por|->|→|hacia)\s+(una?\s+|la\s+|el\s+|central\s+|sistema\s+)*$/.test(txt.slice(Math.max(0, x.pos - 25), x.pos)));
      if (despues.length) return despues[despues.length - 1].marca;
      return lista.slice().sort((a, b) => b.pos - a.pos)[0].marca;
    };
    if (enMat.length) {
      // Un equipo instalado de esa marca: dato firme.
      return { marca: elegir(enMat, sinAcentos(p.materiales)), fuerza: 3, cambio };
    }
    const marca = elegir(enTexto, t);
    const pos = enTexto.find((x) => x.marca === marca).pos;
    const cerca = enTexto.find((x) => x.marca === marca).modelo || EQUIPOS.test(t.slice(Math.max(0, pos - 30), pos + 40));
    // «Migración a Ajax», «se pasó a Paradox», «cambio a DSC»: cambio de sistema aunque no diga «central».
    const aMarca = /\b(migraci[oó]n|migr\w*|cambi\w*|pas[oóa]\w*|reemplaz\w*|instal\w*)\b[^.;\n]{0,25}$/.test(sinBateria.slice(Math.max(0, pos - 40), pos));
    if (aMarca) return { marca, fuerza: 3, cambio: true };
    return { marca, fuerza: cambio && cerca ? 3 : cerca ? 2 : 1, cambio: cambio && cerca };
  }

  // ---------- Comunicador ----------
  // De un parte: { equipo, firme }, { retirado: [equipos] } si solo se lo sacaron, o null. El campo «tarea» trae junto lo pedido y lo hecho
  // («Instalar CityMesh… Se instala…»): el verbo los distingue. Lo pedido o lo retirado no
  // cuenta, y en «se cambia X por Y» vale Y.
  const PUESTO = /\b(instal|coloc|program|reconect|reemplaz|cambi|pus|agreg)(a|o|an|aron|ado|e|imos)?\b[^.;\n]{0,45}$/;
  const PEDIDO = /\b(instalar|colocar|agregar|sumar\w*|poner|cambiar|llevar|retirar|sacar|entregar|programar)\b[^.;\n]{0,45}$/;
  const SACADO = /\b(se retir\w*|retir(a|o|an|aron)|sac(a|o|an|aron)|desinstal\w*|quit(a|o|an|aron))\b[^.;\n]*$/;
  function comunicadorDeParte(p) {
    if (!p) return null;
    const declarado = equipoDeclarado(p).comunicador;
    if (declarado) return { equipo: declarado, firme: true };
    const retirado = [];
    const buscar = (texto) => {
      const t = sinAcentos(texto), vistos = [];
      Object.entries(COMUNICADORES).forEach(([equipo, re]) => {
        const g = new RegExp(re.source, "g"); let m;
        while ((m = g.exec(t))) {
          const antes = t.slice(Math.max(0, m.index - 200), m.index).split(/[.;\n]/).pop(), despues = t.slice(m.index + m[0].length).split(/[.;\n]/)[0];
          const reemplazante = /\b(por|x|a)\s+(un\w*\s+|el\s+|la\s+|gprs\s+|comunicador\s+|nuevo\s+)*$/.test(antes);
          // «se cambia el IP150 por…»: el que se va. («se cambió chip al NT-Link…» no.)
          const seVa = !reemplazante && /\b(cambi\w*|reemplaz\w*)\s+(el\s+|un\s+|gprs\s+|comunicador\s+)*(\S+\s+y\s+)?$/.test(antes) && /\b(por|x)\b/.test(despues);
          if (seVa || (!reemplazante && SACADO.test(antes))) { retirado.push(equipo); continue; }
          if (PEDIDO.test(antes)) continue;
          vistos.push({ equipo, pos: m.index, firme: reemplazante || PUESTO.test(antes) });
        }
      });
      return vistos.sort((a, b) => a.pos - b.pos);
    };
    const mat = buscar(p.materiales);
    if (mat.length) return { equipo: mat[mat.length - 1].equipo, firme: true };
    // «Otros materiales» trae lo que el técnico se llevó. Si desarmaron la alarma, no queda ninguno.
    const llevado = buscar(p.materiales_otros).map((x) => x.equipo), todo = sinAcentos([p.tarea, p.observaciones].join(". "));
    if (/\b(desinstal|desmont|desconect)\w*\s+(todo\s+)?(el\s+)?sistema\b/.test(todo)) return { retirado: Object.keys(COMUNICADORES) };
    const texto = buscar([p.tarea, p.observaciones].filter(Boolean).map(sinPropuestas).join(". ")).filter((x) => x.firme || !llevado.includes(x.equipo)), puestos = texto.filter((x) => x.firme);
    const x = (puestos.length ? puestos : texto).pop();
    if (x) return { equipo: x.equipo, firme: x.firme };
    return retirado.length || llevado.length ? { retirado: [...retirado, ...llevado] } : null;
  }

  const chipsDe = (sims) => [...new Set((Array.isArray(sims) ? sims : []).filter((s) => s && s.empresa && s.estado_linea !== "Inactivo").map((s) => s.empresa))];

  // ---------- Junta todo ----------
  function mesesEntre(desde, hasta) {
    const [y1, m1, d1] = String(desde).slice(0, 10).split("-").map(Number);
    const [y2, m2, d2] = String(hasta).slice(0, 10).split("-").map(Number);
    if (!y1 || !y2) return null;
    let m = (y2 - y1) * 12 + (m2 - m1);
    if (d2 < d1) m -= 1;
    return Math.max(0, m);
  }
  function textoAntiguedad(meses) {
    if (meses == null) return "";
    if (meses < 1) return "menos de 1 mes";
    const a = Math.floor(meses / 12), m = meses % 12;
    const ta = a ? `${a} año${a === 1 ? "" : "s"}` : "", tm = m ? `${m} mes${m === 1 ? "" : "es"}` : "";
    return [ta, tm].filter(Boolean).join(" y ");
  }
  function nivelBateria(meses) {
    if (meses == null) return "sin_datos";
    if (meses >= EQUIPO_BATERIA_CAMBIAR) return "cambiar";
    if (meses >= EQUIPO_BATERIA_ATENCION) return "atencion";
    return "ok";
  }
  const FUENTE_BATERIA = { materiales: "materiales del parte", hecho: "lo que se hizo en el parte", pedido: "lo que se pidió en el parte", instalacion: "instalación", oficina: "cargado por la oficina", tecnico: "fecha que vio el técnico", tecnico_aprox: "fecha aproximada que dio el técnico" };

  // partes: los del cliente (cualquier orden). manual: lo que cargó la oficina { sistema, sistema_fecha, sistema_por, bateria_fecha, bateria_por, nota }.
  function equipoDeCliente(partes, manual, hoy) {
    const lista = (partes || []).filter((p) => p && p.fecha).slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    // Batería: el último cambio.
    let bat = null;
    lista.forEach((p) => { const b = bateriaDeParte(p); if (b && (!bat || b.fecha >= bat.fecha)) bat = { ...b, parte: p.numero_servicio || p.id_parte || "" }; });
    if (manual && manual.bateria_fecha && (!bat || manual.bateria_fecha >= bat.fecha)) bat = { fecha: manual.bateria_fecha, fuente: "oficina", por: manual.bateria_por || "" };
    const fechaHoy = hoy || new Date().toISOString().slice(0, 10);
    const meses = bat ? mesesEntre(bat.fecha, fechaHoy) : null;
    const bateria = bat
      ? { fecha: bat.fecha, fuente: bat.fuente, fuenteTexto: FUENTE_BATERIA[bat.fuente] || "", parte: bat.parte || "", meses, antiguedad: textoAntiguedad(meses), nivel: nivelBateria(meses), segura: bat.fuente !== "pedido" }
      : { fecha: "", meses: null, antiguedad: "", nivel: "sin_datos", segura: false };
    // Sistema: el último firme; los cambios de sistema reemplazan al anterior.
    let actual = null;
    const anteriores = [];
    lista.forEach((p) => {
      const s = sistemaDeParte(p);
      if (!s) return;
      if (!actual) { actual = { marca: s.marca, fuerza: s.fuerza, desde: p.fecha, fecha: p.fecha }; return; }
      if (s.marca === actual.marca) { actual.fecha = p.fecha; actual.fuerza = Math.max(actual.fuerza, s.fuerza); return; }
      // Otra marca: cambia si es un cambio/instalación firme, o si la que había era solo una mención.
      if (s.fuerza >= 3 || (actual.fuerza <= 1 && s.fuerza >= 2)) {
        anteriores.push({ marca: actual.marca, hasta: p.fecha });
        actual = { marca: s.marca, fuerza: s.fuerza, desde: p.fecha, fecha: p.fecha };
      }
    });
    let sistema = actual ? { marca: actual.marca, estado: actual.fuerza >= 3 ? "confirmado" : "probable", fecha: actual.fecha, desde: actual.desde, fuente: "partes", anteriores } : { marca: "", estado: "sin_datos", anteriores };
    // Lo que cargó la oficina manda, salvo que después haya un cambio firme en un parte.
    if (manual && manual.sistema) {
      const despues = actual && actual.fuerza >= 3 && actual.desde > (manual.sistema_fecha || "") && actual.marca !== manual.sistema;
      if (!despues) sistema = { marca: manual.sistema, estado: "confirmado", fecha: manual.sistema_fecha || "", fuente: "oficina", por: manual.sistema_por || "", anteriores: actual && actual.marca !== manual.sistema ? [...anteriores, { marca: actual.marca, hasta: manual.sistema_fecha || "" }] : anteriores };
    }
    // Comunicador: el último que nombran los partes.
    let comunicador = { equipo: "", firme: false, fecha: "" };
    lista.forEach((p) => { const c = comunicadorDeParte(p); if (!c) return; if (c.equipo) comunicador = { ...c, fecha: p.fecha }; else if (c.retirado.includes(comunicador.equipo)) comunicador = { equipo: "", firme: false, fecha: "" }; });
    // La oficina lo corrige; un cambio posterior anotado en un parte manda.
    if (manual && manual.comunicador && !(comunicador.firme && comunicador.fecha > (manual.comunicador_fecha || ""))) comunicador = { equipo: manual.comunicador, firme: true, fecha: manual.comunicador_fecha || "", fuente: "oficina" };
    return { sistema, bateria, comunicador, nota: (manual && manual.nota) || "" };
  }

  const api = { EQUIPO_BATERIA_ATENCION, EQUIPO_BATERIA_CAMBIAR, EQUIPO_MARCAS, claveCliente, cambioDeBateriaEn, bateriaDeParte, comunicadorDeParte, textoEquipo, esDeAlarma, chipsDe, EQUIPO_COMUNICADORES: Object.keys(COMUNICADORES), marcasEn, sistemaDeParte, equipoDeCliente, mesesEntre, textoAntiguedad, nivelBateria };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.EquipoCliente = api;
})(typeof window !== "undefined" ? window : globalThis);
