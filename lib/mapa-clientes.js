// ============================================================
// MAPA DE CLIENTES (panel → Clientes → Mapa de clientes)
//
// Las coordenadas de cada cliente quedan en clientes-ubicaciones.json (repo de datos):
//   { "<N° de cliente>": { d: dirección buscada, lat, lon, f: "georef"|"osm"|"mano", a: 1 si es aproximada, por } }
// Sin lat/lon: ya se buscó y no apareció (f dice hasta qué buscador se llegó), así no se repite.
//
// 1° Georef (datos.gob.ar): gratis y por lotes. 2° Nominatim (OpenStreetMap), solo lo que
// faltó, de a una por segundo. 3° a mano, desde el mapa. A los buscadores va solo la dirección.
// ============================================================
const U = require("../mapa-clientes-utils.js");
const { ghDatos } = require("./tareas");
const { registrar, entradaBase } = require("./auditoria");

const RUTA = "clientes-ubicaciones.json";
const GEOREF = "https://apis.datos.gob.ar/georef/api/v2.0/direcciones";
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const USER_AGENT = "SAT-partes-tecnicos-app/1.0 (uso interno, contacto: ventas@sat365.com.ar)";
const LOTE_GEOREF = 100, LOTE_OSM = 6;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function guardar(gh, cambios, mensaje) {
  for (let intento = 0; intento < 4; intento++) {
    const { data, sha } = await gh.leer(RUTA, {});
    const nuevo = data && typeof data === "object" && !Array.isArray(data) ? data : {};
    for (const [n, u] of Object.entries(cambios)) {
      // Una búsqueda automática nunca pisa lo que alguien marcó a mano para esa misma dirección.
      if (u.f !== "mano" && nuevo[n] && nuevo[n].f === "mano" && nuevo[n].d === u.d) { cambios[n] = nuevo[n]; continue; }
      nuevo[n] = u;
    }
    const r = await gh.escribir(RUTA, nuevo, sha, mensaje);
    if (r.ok) return;
    if (r.status !== 409 && r.status !== 422) break;
  }
  throw new Error("No se pudieron guardar las ubicaciones");
}

async function buscarGeoref(items) {
  const cambios = {}, consultas = [];
  items.forEach((x) => {
    const d = U.separarDireccion(x.direccion, x.localidad);
    cambios[x.n] = { d: x.d, f: "georef" };
    if (d) consultas.push({ x, d });
  });
  if (!consultas.length) return cambios;
  const r = await fetch(GEOREF, {
    method: "POST", headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(25000),
    body: JSON.stringify({ direcciones: consultas.map(({ d }) => ({ direccion: `${d.calle}${d.bis ? " bis" : ""} ${d.altura}`, provincia: d.provincia, localidad_censal: d.localidad, max: 10 })) }),
  });
  if (!r.ok) throw new Error(`El buscador de direcciones respondió ${r.status}`);
  const resultados = (await r.json()).resultados;
  if (!Array.isArray(resultados) || resultados.length !== consultas.length) throw new Error("El buscador de direcciones respondió algo inesperado");
  consultas.forEach(({ x, d }, i) => {
    const u = U.elegirGeoref(resultados[i] && resultados[i].direcciones, d);
    if (u) cambios[x.n] = { d: x.d, lat: u.lat, lon: u.lon, f: "georef" };
  });
  return cambios;
}

async function buscarOsm(items) {
  const cambios = {};
  for (const x of items) {
    const d = U.separarDireccion(x.direccion, x.localidad);
    cambios[x.n] = { d: x.d, f: "osm" };
    if (!d) continue;
    const q = new URLSearchParams({ format: "json", limit: "1", addressdetails: "1", countrycodes: "ar", street: `${d.altura}${d.bis ? " bis" : ""} ${d.calle}`, city: d.localidad, state: d.provincia });
    const r = await fetch(`${NOMINATIM}?${q}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`OpenStreetMap respondió ${r.status}`);
    const y = (await r.json())[0];
    // Sin número de puerta es solo la calle: sirve de orientación, pero se avisa.
    if (y && y.lat && y.address && y.address.road) cambios[x.n] = { d: x.d, lat: Number(y.lat), lon: Number(y.lon), f: "osm", ...(y.address.house_number ? {} : { a: 1 }) };
    await esperar(1100); // máximo 1 pedido por segundo
  }
  return cambios;
}

// «Ir a una dirección»: una sola búsqueda, no se guarda nada. -> { lat, lon, nombre, aprox } o null.
async function buscarDireccion(direccion, localidad) {
  const d = U.separarDireccion(direccion, localidad), esquina = d ? null : U.separarEsquina(direccion), loc = U.ubicarLocalidad(localidad);
  let caido = false;
  if (d || esquina) {
    try {
      const q = new URLSearchParams({ direccion: d ? `${d.calle}${d.bis ? " bis" : ""} ${d.altura}` : esquina.join(" y "), provincia: loc.provincia, localidad_censal: loc.nombre, max: "10" });
      const r = await fetch(`${GEOREF}?${q}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(String(r.status));
      const lista = (await r.json()).direcciones, u = d ? U.elegirGeoref(lista, d) : U.elegirEsquina(lista, esquina);
      if (u) return { lat: u.lat, lon: u.lon, nombre: u.nombre, aprox: false };
    } catch (e) { caido = true; console.warn("[mapa] georef:", e.message); }
  }
  const q = new URLSearchParams({ format: "json", limit: "1", addressdetails: "1", countrycodes: "ar", q: [d ? `${d.calle}${d.bis ? " bis" : ""} ${d.altura}` : direccion, loc.nombre, loc.provincia].filter(Boolean).join(", ") });
  const r = await fetch(`${NOMINATIM}?${q}`, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`OpenStreetMap respondió ${r.status}`);
  const y = (await r.json())[0];
  if (y && y.lat) return { lat: Number(y.lat), lon: Number(y.lon), nombre: String(y.display_name || direccion).split(", ").slice(0, 4).join(", "), aprox: !!esquina || (!!d && !(y.address && y.address.house_number)) };
  if (caido) throw new Error("El buscador de direcciones no responde. Probá de nuevo en un rato.");
  return null;
}

// Camino por calle entre las paradas de un técnico, en el orden de la agenda. Servidor de rutas de
// OpenStreetMap Alemania (OSRM): gratis para poco uso, máximo 1 pedido por segundo (el panel los
// espacia) y sin garantía. RUTAS_URL permite pasar a otro servidor OSRM sin tocar el código.
const RUTAS = "https://routing.openstreetmap.de/routed-car/route/v1/driving/", caminosVistos = new Map();
async function buscarCamino(puntos) {
  const clave = puntos.map(([lat, lon]) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(";");
  if (caminosVistos.has(clave)) return caminosVistos.get(clave);
  const r = await fetch(`${process.env.RUTAS_URL || RUTAS}${clave}?overview=full&geometries=geojson&steps=false`, { headers: { "User-Agent": USER_AGENT, Referer: "https://pedido.sat365.com.ar/" }, signal: AbortSignal.timeout(9000) });
  const d = await r.json().catch(() => ({})), x = d.routes && d.routes[0];
  if (d.code === "NoRoute" || d.code === "NoSegment") return null;
  if (!r.ok || !x || !x.geometry || !Array.isArray(x.geometry.coordinates)) throw new Error(`El servicio de rutas respondió ${r.status}`);
  const camino = { linea: x.geometry.coordinates, metros: Math.round(x.distance), segundos: Math.round(x.duration) };
  if (caminosVistos.size > 200) caminosVistos.clear();
  caminosVistos.set(clave, camino);
  return camino;
}
const enArgentina = (lat, lon) => lat > -56 && lat < -21 && lon > -74 && lon < -53;

async function manejar(req, res, quien, body, gh = ghDatos()) {
  res.setHeader("Cache-Control", "no-store");
  if (!quien || quien.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
  if (!gh) { res.status(500).json({ error: "Faltan variables de entorno por configurar en Vercel" }); return; }
  try {
    if (req.method === "GET") {
      const incompletas = [];
      const leer = (ruta, def, nombre) => gh.leer(ruta, def).then((x) => x.data).catch(() => { incompletas.push(nombre); return def; });
      // Las ubicaciones no pueden fallar en silencio: el panel volvería a buscar todo.
      const [ubic, tareas, express] = await Promise.all([gh.leer(RUTA, {}).then((x) => x.data), leer("tareas.json", {}, "tablero de presupuestos"), leer("presupuestos-express.json", {}, "presupuestos express")]);
      res.status(200).json({ ubicaciones: ubic || {}, presupuestos: U.resumirPresupuestos({ tareas: tareas && tareas.tareas, express: express && express.presupuestos, ahora: Date.now() }), incompletas,
        // Clave de la Maps Embed API: es pública por diseño (va en la dirección del recuadro); la protege la restricción por dominio en Google.
        clave_frente: String(process.env.GOOGLE_MAPS_EMBED_KEY || "").trim() });
      return;
    }
    if (body.accion === "mapa_direccion") {
      const direccion = String(body.direccion || "").trim().slice(0, 200), localidad = String(body.localidad || "").trim().slice(0, 80);
      if (!direccion && !localidad) { res.status(400).json({ error: "Escribí una dirección" }); return; }
      res.status(200).json({ ok: true, lugar: await buscarDireccion(direccion, localidad) });
      return;
    }
    if (body.accion === "mapa_ruta") {
      const puntos = (Array.isArray(body.puntos) ? body.puntos : []).map((p) => (Array.isArray(p) ? p.map(Number) : []));
      if (puntos.length < 2 || puntos.length > 25 || !puntos.every(([lat, lon]) => enArgentina(lat, lon))) { res.status(400).json({ error: "Puntos inválidos" }); return; }
      res.status(200).json({ ok: true, camino: await buscarCamino(puntos) });
      return;
    }
    if (body.accion === "mapa_mano") {
      const n = U.num(body.numero_cliente), lat = Number(body.lat), lon = Number(body.lon);
      if (!n || body.lat == null || body.lon == null || !enArgentina(lat, lon)) { res.status(400).json({ error: "Falta el cliente o el punto está fuera de Argentina" }); return; }
      const cambios = { [n]: { d: U.claveDir(body.direccion, body.localidad), lat, lon, f: "mano", por: String(quien.nombre || "Oficina").slice(0, 60) } };
      await guardar(gh, cambios, `Mapa: ubicación a mano del cliente ${n}`);
      if (quien.tipo === "sesion") await Promise.race([registrar({ ...entradaBase(req, quien.nombre), seccion: "Mapa de clientes", accion: "Corrigió una ubicación", detalle: `N° de cliente: ${n}` }), esperar(3000)]).catch(() => {});
      res.status(200).json({ ok: true, ubicaciones: cambios });
      return;
    }
    if (body.accion !== "mapa_buscar" || !["georef", "osm"].includes(body.paso)) { res.status(400).json({ error: "Acción inválida" }); return; }
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, body.paso === "georef" ? LOTE_GEOREF : LOTE_OSM)
      .map((x) => ({ n: U.num(x && x.numero_cliente), direccion: String((x && x.direccion) || "").slice(0, 200), localidad: String((x && x.localidad) || "").slice(0, 80) }))
      .filter((x) => x.n).map((x) => ({ ...x, d: U.claveDir(x.direccion, x.localidad) }));
    if (!items.length) { res.status(400).json({ error: "No hay clientes para ubicar" }); return; }
    const cambios = body.paso === "georef" ? await buscarGeoref(items) : await buscarOsm(items);
    await guardar(gh, cambios, `Mapa: busca ${items.length} direcciones de clientes (${body.paso})`);
    res.status(200).json({ ok: true, ubicaciones: cambios });
  } catch (e) {
    console.error("[mapa]", e.message);
    res.status(502).json({ error: e.message });
  }
}

module.exports = { manejar, RUTA };
