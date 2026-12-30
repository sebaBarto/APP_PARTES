// Mapa de clientes: reglas compartidas por el panel (mapa-clientes.js), el servidor
// (lib/mapa-clientes.js) y las pruebas. No toca la red ni la pantalla.
(function (raiz, fabrica) {
  if (typeof module === "object" && module.exports) module.exports = fabrica();
  else raiz.MapaClientesUtils = fabrica();
})(typeof self !== "undefined" ? self : this, function () {
  const norm = (t) => String(t == null ? "" : t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const num = (n) => String(n == null ? "" : n).replace(/\D/g, "").replace(/^0+/, "");
  // Con qué dirección se buscó: si cambia en la base de clientes, se vuelve a buscar.
  const claveDir = (direccion, localidad) => norm(direccion) + "|" + norm(localidad);

  // Cómo figura la localidad en la base -> cómo se llama en los buscadores.
  const SF = "Santa Fe", LOCALIDADES = {
    fisherton: ["Rosario", SF], "": ["Rosario", SF], "andino la rivera": ["Andino", SF], "la rivera": ["Andino", SF],
    alvear: ["Alvear", SF], "pto gral san martin": ["Puerto General San Martín", SF], "gral lagos": ["General Lagos", SF],
    "san nicolas": ["San Nicolás de los Arroyos", "Buenos Aires"], "villa carlos paz": ["Villa Carlos Paz", "Córdoba"],
    "buenos aires": ["Ciudad Autónoma de Buenos Aires", "Ciudad Autónoma de Buenos Aires"],
    "buenos aires lomas de zamora": ["Lomas de Zamora", "Buenos Aires"],
  };
  const ABREVIATURAS = [[/^c\.\s*(?=\d)/i, "Calle "], [/\bov\.?\s*(?=lagos)/gi, "Ovidio "], [/\balv\.\s*(?=thomas)/gi, "Alvarez "], [/\bpte\.?\s+/gi, "Presidente "], [/\bgral\.?\s+/gi, "General "],
    [/\bbv\.?\s+/gi, "Bv "], [/\bpje\.?\s+/gi, "Pasaje "], [/\bing\.?\s+/gi, "Ingeniero "], [/\bcnel\.?\s+/gi, "Coronel "], [/\bsta\.?\s+/gi, "Santa "], [/\bsgto\.?\s+/gi, "Sargento "]];

  // "Pte. Peron 5444 (ex Godoy)" -> { calle: "Presidente Peron", altura: "5444", bis: false, ... }.
  // En Rosario «bis» es otra cuadra (del otro lado del cero): no se puede perder.
  function separarDireccion(direccion, localidad) {
    const [loc, provincia] = LOCALIDADES[norm(localidad)] || [String(localidad).trim(), SF];
    let t = String(direccion || "").replace(/\([^)]*\)/g, " ").replace(/\b(av|pje|bv|pte|gral|ing|cnel|[a-z])\.(?=[a-z0-9])/gi, "$1. ").replace(/\s+/g, " ").trim();
    ABREVIATURAS.forEach(([de, a]) => { t = t.replace(de, a); });
    const numerada = t.match(/^(calle \d{1,4})\s+(?:n[º°ro.]*\s*)?(\d{1,5})(?!\d)\s*(bis\b)?/i); // «Calle 520 6999»
    if (numerada) return { calle: numerada[1], altura: numerada[2], bis: !!numerada[3], localidad: loc, provincia };
    // La altura es el primer número que viene después de una palabra que no sea «de» («25 de Mayo 384»).
    const m = t.match(/^(.*?[a-zñáéíóúü]{2,}.*?)[\s,]+(?:n[º°ro.]*\s*)?(\d{1,5})(?!\d|\s*[°º]?\s*de\s)\s*(bis\b)?/i);
    if (!m || /\b(km|ruta|lote)$/i.test(m[1])) return null; // un kilómetro o un lote no es una altura
    const calle = m[1].replace(/\bbis\b/i, "").replace(/[.,-]+$/, "").replace(/\s+/g, " ").trim();
    if (!calle || Number(m[2]) === 0) return null;
    return { calle, altura: m[2], bis: !!m[3] || /\bbis\b/i.test(m[1]), localidad: loc, provincia };
  }

  const ubicarLocalidad = (localidad) => { const [nombre, provincia] = LOCALIDADES[norm(localidad)] || [String(localidad).trim(), SF]; return { nombre, provincia }; };
  // Lo que se escribe en «Ir a una dirección»: "Mitre 800, Funes", "Mitre 800 Funes", "Funes".
  // Sin localidad vale la que está elegida en el filtro o Rosario.
  function leerDireccion(texto, porDefecto, conocidas) {
    const t = String(texto || "").replace(/\s+/g, " ").replace(/[\s,]+$/, "").trim();
    const loc = (x) => (conocidas || []).find((c) => c && norm(c) === norm(x)) || (norm(x) === "rosario" ? "Rosario" : "");
    if (loc(t)) return { direccion: "", localidad: loc(t) };
    const coma = t.match(/^(.+?),\s*([^,\d]+?)(?:,\s*(?:santa fe|argentina))*$/i);
    if (coma && !/\b(piso|depto|dto|local|casa|santa fe|argentina)\b/i.test(coma[2])) return { direccion: coma[1].trim(), localidad: loc(coma[2]) || coma[2].trim() };
    const suelta = t.match(/^(.*\d\s*(?:bis)?)\s+([^\d,]+)$/i);
    if (suelta && loc(suelta[2])) return { direccion: suelta[1].trim(), localidad: loc(suelta[2]) };
    return { direccion: t, localidad: porDefecto || "Rosario" };
  }
  // "Cordoba y Oroño", "Mitre esq. San Lorenzo" -> las dos calles.
  function separarEsquina(direccion) {
    const m = String(direccion || "").match(/^(.+?)\s+(?:y|e|esq\.?|esquina)\s+(.+)$/i);
    return m && !/\d{3,}/.test(direccion) ? [m[1].trim(), m[2].trim()] : null;
  }
  function elegirEsquina(direcciones, calles) {
    const pedidas = calles.map(palabras);
    if (pedidas.some((p) => !p.length)) return null;
    const x = (Array.isArray(direcciones) ? direcciones : []).find((d) => { const u = d && d.ubicacion, tiene = palabras(d && d.nomenclatura); return u && u.lat != null && u.lon != null && pedidas.every((p) => tiene.includes(p[p.length - 1])); });
    return x ? { lat: Number(x.ubicacion.lat), lon: Number(x.ubicacion.lon), nombre: x.nomenclatura } : null;
  }

  const RELLENO = new Set(["av", "avda", "avenida", "bv", "bulevar", "boulevard", "pje", "pasaje", "calle", "de", "del", "la", "las", "los", "el", "y", "bis", "dr", "doctor", "general", "gral", "presidente", "pte", "ingeniero", "ing", "coronel", "cnel", "sargento"]);
  const palabras = (t) => norm(t).split(" ").filter((p) => (p.length > 1 || /\d/.test(p)) && !RELLENO.has(p));
  // Georef devuelve varias calles parecidas («MORENO», «MORENO BIS», «FERNANDEZ MORENO»…) y solo da
  // coordenadas en la que tiene esa altura. Se queda con la que coincide de verdad, o con ninguna.
  function elegirGeoref(direcciones, d) {
    const pedidas = palabras(d.calle);
    if (!pedidas.length) return null;
    const ultima = pedidas[pedidas.length - 1];
    let mejor = null;
    (Array.isArray(direcciones) ? direcciones : []).forEach((x) => {
      const u = x && x.ubicacion, nombre = (x && x.calle && x.calle.nombre) || String((x && x.nomenclatura) || "").split(",")[0].replace(/\s\d+$/, "");
      if (!u || u.lat == null || u.lon == null) return;
      if (/\bbis\b/i.test(nombre) !== d.bis) return;
      const tiene = palabras(nombre);
      if (!tiene.includes(ultima) || pedidas.some((p) => /^\d+$/.test(p) && !tiene.includes(p))) return; // 3 de Febrero no es 27 de Febrero
      const puntaje = tiene.filter((p) => !pedidas.includes(p)).length + pedidas.filter((p) => !tiene.includes(p)).length * 2;
      if (!mejor || puntaje < mejor.puntaje) mejor = { puntaje, lat: Number(u.lat), lon: Number(u.lon), nombre: x.nomenclatura || "" };
    });
    return mejor && Number.isFinite(mejor.lat) && Number.isFinite(mejor.lon) ? { lat: mejor.lat, lon: mejor.lon, nombre: mejor.nombre } : null;
  }

  const DIAS_EXPRESS = 60;
  // Presupuestos en curso, con lo mínimo para el mapa. `cerrado`: terminado o no aprobado.
  function resumirPresupuestos({ tareas, express, ahora }) {
    const salida = [], txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
    (Array.isArray(tareas) ? tareas : []).forEach((t) => {
      if (!t || !(t.tablero === "presupuesto" || t.presupuesto) || !t.cliente) return;
      const r = t.presupuesto || {}, enviado = (t.checklist || []).some((c) => c && c.ok && /envi/i.test(c.t || ""));
      salida.push({
        numero_cliente: txt(t.cliente.numero, 30), cliente: txt(t.cliente.nombre, 150), titulo: txt(t.titulo, 120),
        fecha: Number(t.creada) || 0, monto: Number(r.monto) || 0, resuelto_ts: r.resultado ? Number(r.ts) || 0 : 0,
        estado: r.resultado === "aprobado" ? "Aprobado" : r.resultado === "rechazado" ? "No aprobado" : enviado ? "Enviado, sin respuesta" : "Para hacer",
        cerrado: r.resultado === "rechazado" || t.estado === "terminada",
      });
    });
    const vistos = new Set();
    (Array.isArray(express) ? express : []).slice().sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).forEach((p) => {
      const base = String(p.numero || "").replace(/-R\d+$/, "");
      if (vistos.has(base)) return; // solo la última revisión
      vistos.add(base);
      const ts = Date.parse(p.fecha) || 0;
      if (ahora - ts > DIAS_EXPRESS * 864e5) return;
      const n = num(p.numero_cliente);
      const respondido = salida.some((t) => t.resuelto_ts >= ts && t.resuelto_ts > 0 && n && num(t.numero_cliente) === n);
      if (!respondido) salida.push({ numero_cliente: txt(p.numero_cliente, 30), cliente: txt(p.cliente, 150), titulo: `${txt(p.numero, 20)} · ${txt(p.titulo, 100)}`, fecha: ts, monto: Number(p.total) || 0, resuelto_ts: 0, estado: "Enviado", cerrado: false });
    });
    return salida;
  }

  // Qué alarma tiene cada cliente: lo que cargó la oficina en la ficha o dicen los partes
  // (equipo-utils.js) y, si no hay nada, la marca cargada en Mi SAT. { "<N°>": { marca, probable, fuente } }
  const MARCA_MISAT = { paradox: "Paradox", dsc: "DSC", ajax: "Ajax", caddx: "Caddx", hikvision: "Hikvision", x28: "X-28", otra: "Otra" };
  // -> { num: { marca, probable, fuente } }; en `comunica` deja { num: { equipo, fuente, chips } }.
  function sistemasDeClientes({ clientes, partes, equipos, fichas, sims, hoy, comunica = {} }, EC) {
    const arr = (x) => (Array.isArray(x) ? x : []), porNum = new Map(), porNombre = new Map(), veces = new Map(), salida = {};
    const sumar = (m, k, p) => { if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(p); } };
    arr(partes).forEach((p) => { if (p && num(p.numero_cliente)) sumar(porNum, num(p.numero_cliente), p); else if (p) sumar(porNombre, norm(p.cliente), p); });
    const simNum = new Map(), simNombre = new Map();
    arr(sims).forEach((s) => { if (s && num(s.numero_cliente)) sumar(simNum, num(s.numero_cliente), s); else if (s) sumar(simNombre, norm(s.cliente), s); });
    arr(clientes).forEach((c) => { const k = norm(c.nombre); veces.set(k, (veces.get(k) || 0) + 1); });
    const fichaDe = new Map(Object.entries(fichas && typeof fichas === "object" ? fichas : {}).map(([k, f]) => [num(k), f]));
    arr(clientes).forEach((c) => {
      const n = num(c.numero_cliente), k = norm(c.nombre); if (!n) return;
      const unico = veces.get(k) === 1; // con homónimos, por nombre no se sabe de quién es
      const manual = (equipos || {})[EC.claveCliente(n, "")] || (unico && (equipos || {})[EC.claveCliente("", c.nombre)]) || null;
      const eq = EC.equipoDeCliente([...(porNum.get(n) || []), ...((unico && porNombre.get(k)) || [])], manual, hoy), s = eq.sistema, f = fichaDe.get(n);
      const chips = EC.chipsDe([...(simNum.get(n) || []), ...((unico && simNombre.get(k)) || [])]), co = eq.comunicador;
      if (co.equipo || chips.length) comunica[n] = { equipo: co.equipo, fuente: !co.equipo ? "" : co.fuente === "oficina" ? "cargado por la oficina" : "según los partes", chips };
      if (s.marca) salida[n] = { marca: s.marca === "Otro" ? "Otra" : s.marca, probable: s.estado === "probable", fuente: s.fuente === "oficina" ? "cargado por la oficina" : "según los partes" };
      else if (f && MARCA_MISAT[f.alarma_marca]) salida[n] = { marca: MARCA_MISAT[f.alarma_marca], probable: false, fuente: "cargado en Mi SAT" };
    });
    return salida;
  }

  // Une clientes con ubicación, services y presupuestos.
  function armarClientes({ filas, clientes, servicios, partes, presupuestos, ubicaciones }) {
    const arr = (x) => (Array.isArray(x) ? x : []);
    const base = new Map(arr(clientes).map((c) => [num(c.numero_cliente), c]));
    const porNum = new Map(), porAbonado = new Map(), porNombre = new Map();
    const lista = arr(filas).filter((f) => !f.ignorado && num(f.numero)).map((f) => {
      const c = base.get(num(f.numero)) || {}, u = (ubicaciones || {})[num(f.numero)];
      const vigente = u && u.d === claveDir(f.direccion, f.localidad) ? u : null;
      const x = {
        num: num(f.numero), numero: f.numero, nombre: f.nombre, direccion: f.direccion, localidad: f.localidad, telefono: f.telefono, numero_abonado: c.numero_abonado || "",
        ultima: f.ultima, abonado: f.abonado, base: c, services: [], hechos: [], presupuestos: [], presCerrados: 0,
        lat: vigente && vigente.lat != null ? vigente.lat : null, lon: vigente && vigente.lon != null ? vigente.lon : null,
        fuente: vigente ? vigente.f : "", aprox: !!(vigente && vigente.a), buscado: vigente ? vigente.f : "",
      };
      porNum.set(x.num, x);
      if (num(x.numero_abonado)) porAbonado.set(num(x.numero_abonado), x);
      const k = norm(x.nombre); if (k) porNombre.set(k, (porNombre.get(k) || []).concat(x));
      return x;
    });
    const ignorados = new Set(arr(filas).filter((f) => f.ignorado).map((f) => num(f.numero)));
    const buscar = (r) => {
      const n = num(r.numero_cliente);
      if (n) return porNum.get(n) || (ignorados.has(n) ? "ignorado" : null);
      const a = num(r.numero_abonado); if (a && porAbonado.has(a)) return porAbonado.get(a);
      const iguales = porNombre.get(norm(r.cliente)) || [];
      if (iguales.length === 1) return iguales[0];
      return iguales.find((x) => r.direccion && norm(x.direccion) === norm(r.direccion)) || null; // homónimos: solo si coincide la dirección
    };
    const parteDe = new Map();
    arr(partes).forEach((p) => { if (p && p.numero_servicio && p.tipo_servicio !== "carga_manual") parteDe.set(String(p.numero_servicio).trim(), p); });
    const sinCliente = [];
    arr(presupuestos).forEach((p) => { const c = buscar(p); if (!c || c === "ignorado") return; if (p.cerrado) c.presCerrados++; else c.presupuestos.push(p); });
    arr(servicios).forEach((s) => {
      const c = buscar(s);
      if (c === "ignorado") return;
      if (!c) { sinCliente.push(s); return; }
      // «Servicio técnico de oficina» es un pedido de presupuesto, no una visita técnica
      // (mismo criterio que lib/tareas.js).
      if (/oficina/.test(norm(s.tipo))) {
        if (!c.presupuestos.length && !c.presCerrados) c.presupuestos.push({ titulo: s.tarea || "Presupuestar", estado: "Para hacer", fecha: 0, monto: 0 });
        return;
      }
      const parte = parteDe.get(String(s.numero_servicio || "").trim());
      if (parte) c.hechos.push({ ...s, parte_fecha: parte.fecha }); else c.services.push(s);
    });
    return { lista, sinCliente };
  }

  // ---------- Agenda del día ----------
  // Tarea del cronograma: "Servicio: Nombre\nDirección - Localidad\ndetalle…" (misma lectura que app.js).
  function separarTarea(texto) {
    const l = String(texto || "").replace(/_x000D_|\r/g, " ").split("\n").map((x) => x.trim()).filter(Boolean);
    const partes = (l[1] || "").split(/\s+-\s+/).map((x) => x.trim()).filter(Boolean), sola = partes.length < 2;
    return { cliente: (l[0] || "").replace(/^Servicio:\s*/i, "").trim(), direccion: sola ? l[1] || "" : partes.slice(0, -1).join(" - "), localidad: sola ? "" : partes[partes.length - 1], detalle: l.slice(2).join(" ") };
  }
  const sinCeros = (p) => p.replace(/^0+(?=\d)/, "");
  function mismaDireccion(a, b) {
    const x = separarDireccion(a.direccion, a.localidad || "Rosario"), y = separarDireccion(b.direccion, b.localidad || "Rosario");
    if (!x || !y) return null; // no se puede saber
    const px = palabras(x.calle), py = palabras(y.calle);
    return x.altura === y.altura && x.bis === y.bis && norm(x.localidad) === norm(y.localidad) && !!px.length && !!py.length && (px.includes(py[py.length - 1]) || py.includes(px[px.length - 1]));
  }
  // Qué cliente es: por nombre y dirección. Ante la duda, ninguno: la tarea igual se ubica por su dirección.
  function clienteDeTarea(t, lista) {
    const nombre = norm(t.cliente), fichas = new Set(nombre.split(" ").map(sinCeros));
    const corto = nombre.split(" ").filter((p) => p.length > 2 || /\d/.test(p)).map(sinCeros);
    let mejor = null, empate = false;
    lista.forEach((c) => {
      const pal = norm(c.nombre).split(" ").filter((p) => p.length > 2 || /\d/.test(p)).map(sinCeros);
      if (!pal.length) return;
      const comunes = pal.filter((p) => fichas.has(p)).length, igual = norm(c.nombre) === nombre, todas = comunes === pal.length, dir = mismaDireccion(t, c);
      let puntos = igual ? 4 : todas && pal.length > 1 ? 3 : 0;
      if (!puntos && corto.length > 1 && corto.every((p) => pal.includes(p))) puntos = 2.5; // «Hogar Español» -> «Centro Hogar Español»
      if (dir) puntos = comunes ? Math.max(puntos, 3) + 2 : 0; // misma puerta y otro nombre: puede ser un vecino
      else if (dir === false) puntos -= 2;                      // mismo nombre en otra dirección: otra sucursal
      if (puntos < 2) return;
      puntos += comunes / 100;
      if (!mejor || puntos > mejor.puntos) { mejor = { c, puntos }; empate = false; } else if (puntos === mejor.puntos) empate = true;
    });
    return mejor && !empate ? mejor.c : null;
  }
  const horaMin = (h) => { const m = String(h || "").match(/(\d{1,2}):(\d{2})/); return m ? m[1] * 60 + +m[2] : 9999; };
  // -> paradas { fecha, inicio, fin, tecnico, cliente, direccion, localidad, detalle, c, n } en orden, con n por técnico y día.
  function armarParadas(tareas, lista) {
    const paradas = (Array.isArray(tareas) ? tareas : []).filter((t) => t && t.fecha && String(t.tarea || "").trim()).map((t) => {
      const x = { fecha: t.fecha, inicio: t.hora_inicio || "", fin: t.hora_fin || "", tecnico: t.tecnico || "Sin técnico", ...separarTarea(t.tarea) };
      x.c = clienteDeTarea(x, lista); return x;
    }).sort((a, b) => a.fecha.localeCompare(b.fecha) || horaMin(a.inicio) - horaMin(b.inicio) || a.tecnico.localeCompare(b.tecnico));
    const cuenta = {};
    paradas.forEach((x) => { const k = x.fecha + "|" + x.tecnico; x.n = cuenta[k] = (cuenta[k] || 0) + 1; });
    return paradas;
  }
  // Dónde queda: la dirección escrita en la agenda manda; si es la del cliente o no hay, el punto del cliente.
  // -> { lat, lon } o { buscar: clave } (hay que buscar esa dirección) o null.
  function lugarDeParada(x, lugares) {
    const c = x.c, clave = claveDir(x.direccion, x.localidad);
    if (c && c.lat != null && (!x.direccion || mismaDireccion(x, c) !== false)) return { lat: c.lat, lon: c.lon };
    if (!x.direccion) return null;
    if (!(clave in lugares)) return { buscar: clave };
    return lugares[clave];
  }
  function metros(a, b) {
    const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
    return 12742000 * Math.asin(Math.sqrt(h));
  }
  // Pendientes más cercanos a cualquiera de los puntos, en línea recta.
  function pendientesCerca(puntos, lista, menos) {
    const fuera = new Set(menos || []);
    return lista.filter((c) => c.services.length && c.lat != null && !fuera.has(c.num))
      .map((c) => ({ c, m: Math.min(...puntos.map((p) => metros(p, c))) })).filter((x) => isFinite(x.m)).sort((a, b) => a.m - b.m);
  }
  // Días desde que se cargó el service ("20/12/2026" o "2026-12-20").
  function diasEspera(fecha, hoy) {
    const t = String(fecha || ""), a = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/), b = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const d = a ? Date.UTC(a[3], a[2] - 1, a[1]) : b ? Date.UTC(b[1], b[2] - 1, b[3]) : NaN, h = String(hoy).split("-");
    const n = Math.round((Date.UTC(h[0], h[1] - 1, h[2]) - d) / 864e5);
    return n >= 0 ? n : null;
  }

  return { separarTarea, clienteDeTarea, armarParadas, lugarDeParada, pendientesCerca, metros, diasEspera, norm, num, claveDir, separarDireccion, ubicarLocalidad, leerDireccion, separarEsquina, elegirEsquina, elegirGeoref, resumirPresupuestos, sistemasDeClientes, armarClientes, DIAS_EXPRESS };
});
