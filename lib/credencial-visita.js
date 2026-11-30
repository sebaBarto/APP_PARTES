// Credencial del técnico para el cliente, antes de la visita.
//
// La oficina arma desde el admin un link (pedido.sat365.com.ar/credencial?t=…)
// y se lo manda al cliente por WhatsApp: ahí ve la foto, el nombre y el cargo del
// técnico que lo va a visitar, para saber de antemano quién toca el timbre.
//
// - El link lleva un token al azar (no se puede adivinar) y vence solo: el día
//   después de la visita. La oficina también lo puede anular.
// - La credencial se lee en el momento (si cambian la foto, se ve la nueva).
// - Del DNI solo se muestran los últimos 3 números: alcanza para compararlo con
//   el documento en la puerta, sin dejar el DNI completo en un link reenviable.
// - Se anota cuándo lo abrió el cliente por primera vez («Visto»).
const crypto = require("crypto");

const ARCHIVO = "credenciales-enviadas.json";
const MAX = 1500;
const TOKEN_VALIDO = /^[A-Za-z0-9_-]{20,40}$/;

const txt = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const fechaValida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(new Date(f + "T12:00:00Z"));
function hoyAR() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
function sumarDias(f, n) { const d = new Date(f + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

function dniParcial(dni) {
  const d = String(dni || "").replace(/\D/g, "");
  if (d.length < 6) return "";
  return "••.•••." + d.slice(-3);
}
function vencido(e, hoy = hoyAR()) { return e.anulado || (e.vence && hoy > e.vence); }

async function leer(gh) {
  const r = await gh.leer(ARCHIVO, { envios: [] });
  const d = r && r.data && typeof r.data === "object" ? r.data : {};
  return { envios: Array.isArray(d.envios) ? d.envios : [], sha: r ? r.sha : undefined };
}
// Lee, cambia y guarda (con el sha del archivo). Si otro guardó al mismo tiempo, vuelve a intentar.
async function guardar(gh, cambiar, mensaje) {
  for (let intento = 0; intento < 4; intento++) {
    const d = await leer(gh);
    const resultado = cambiar(d);
    if (resultado === undefined) return { noEsta: true };
    const r = await gh.escribir(ARCHIVO, { envios: d.envios.slice(0, MAX) }, d.sha, typeof mensaje === "function" ? mensaje(resultado) : mensaje);
    if (r && r.ok) return { ok: true, resultado };
    if (!r || (r.status !== 409 && r.status !== 422)) throw new Error("No se pudo guardar");
  }
  throw new Error("Se estaba guardando otra cosa al mismo tiempo: probá de nuevo");
}
function sinToken(e) { const { token, ...resto } = e; return resto; }

async function buscarCredencial(deps, nombre) {
  const lista = await deps.leerCredenciales();
  const n = norm(nombre);
  const todas = (Array.isArray(lista) ? lista : []).filter((c) => norm(c.nombre) === n);
  // Si quedó repetida, la más nueva (completando con lo que tenga otra copia).
  todas.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  if (!todas.length) return null;
  const r = { ...todas[0] };
  ["dni", "cargo", "telefono_contacto", "vigencia", "foto_base64"].forEach((k) => { if (!r[k]) { const o = todas.find((x) => x[k]); if (o) r[k] = o[k]; } });
  return r;
}

// ---------- Oficina (admin) ----------
async function manejarAdmin(req, res, quien, gh, body, deps) {
  if (!quien || quien.rol !== "admin") { res.status(403).json({ error: "Solo la oficina" }); return; }
  if (req.method === "GET") {
    const d = await leer(gh), hoy = hoyAR();
    res.status(200).json(d.envios.slice(0, 300).map((e) => ({ ...e, vencido: !!vencido(e, hoy) })));
    return;
  }
  if (req.method !== "POST") { res.status(405).json({ error: "Método no permitido" }); return; }
  const b = body || {};
  if (b.accion === "crear") {
    const tecnico = txt(b.tecnico, 80), cliente = txt(b.cliente, 120);
    if (!tecnico || !cliente) { res.status(400).json({ error: "Falta el técnico o el cliente" }); return; }
    const fecha = txt(b.fecha, 10);
    if (fecha && (!fechaValida(fecha) || fecha < hoyAR())) { res.status(400).json({ error: "La fecha de la visita no puede ser anterior a hoy" }); return; }
    if (fecha && fecha > sumarDias(hoyAR(), 60)) { res.status(400).json({ error: "La visita tiene que ser dentro de los próximos 60 días" }); return; }
    const cred = await buscarCredencial(deps, tecnico);
    if (!cred) { res.status(400).json({ error: `${tecnico} no tiene credencial cargada (Credenciales)` }); return; }
    if (!cred.foto_base64) { res.status(400).json({ error: `La credencial de ${tecnico} no tiene foto: cargala antes de mandarla` }); return; }
    const e = {
      id: "cv" + crypto.randomBytes(5).toString("hex"),
      token: crypto.randomBytes(18).toString("base64url"),
      tecnico: cred.nombre,
      cliente,
      numero_cliente: txt(b.numero_cliente, 20),
      telefono: txt(b.telefono, 30).replace(/[^\d+ ()-]/g, ""),
      fecha_visita: fecha,
      horario: txt(b.horario, 60),
      // Sin fecha: vale una semana. Con fecha: hasta el día siguiente a la visita.
      vence: fecha ? sumarDias(fecha, 1) : sumarDias(hoyAR(), 7),
      creado: new Date().toISOString(),
      por: quien.nombre || "",
    };
    await guardar(gh, (d) => { d.envios.unshift(e); return e; }, `Credencial de ${e.tecnico} para ${cliente} (${e.por})`);
    res.status(200).json({ ok: true, envio: e });
    return;
  }
  if (b.accion === "anular") {
    const g = await guardar(gh, (d) => {
      const e = d.envios.find((x) => x.id === b.id);
      if (!e) return undefined;
      e.anulado = new Date().toISOString();
      e.anulado_por = quien.nombre || "";
      return e;
    }, (e) => `Credencial anulada: ${e.tecnico} → ${e.cliente}`);
    if (g.noEsta) { res.status(404).json({ error: "No está" }); return; }
    res.status(200).json({ ok: true, envio: sinToken(g.resultado) });
    return;
  }
  res.status(400).json({ error: "Acción desconocida" });
}

// ---------- Cliente (página pública credencial.html) ----------
async function manejarPublico(req, res, gh, deps) {
  if (req.method !== "GET") { res.status(405).json({ error: "Método no permitido" }); return; }
  const token = String((req.query && req.query.t) || "");
  if (!TOKEN_VALIDO.test(token)) { res.status(404).json({ error: "El link no es válido" }); return; }
  const d = await leer(gh);
  const e = d.envios.find((x) => x.token && x.token.length === token.length && crypto.timingSafeEqual(Buffer.from(x.token), Buffer.from(token)));
  if (!e) { res.status(404).json({ error: "El link no es válido" }); return; }
  if (vencido(e)) { res.status(410).json({ error: e.anulado ? "Este link fue anulado por SAT." : "Este link ya venció.", vencido: true }); return; }
  const cred = await buscarCredencial(deps, e.tecnico);
  if (!cred) { res.status(410).json({ error: "La credencial ya no está disponible.", vencido: true }); return; }
  const hoy = hoyAR();
  // La primera vez que lo abre, queda anotado («Visto»). Si falla, la credencial se muestra igual.
  if (!e.visto) {
    const ahora = new Date().toISOString();
    await guardar(gh, (d2) => { const x = d2.envios.find((y) => y.id === e.id); if (!x || x.visto) return undefined; x.visto = ahora; return x; }, `Credencial vista: ${e.tecnico} → ${e.cliente}`).catch(() => {});
  }
  if (res.setHeader) res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    nombre: cred.nombre,
    cargo: cred.cargo || "Técnico",
    foto: cred.foto_base64 || "",
    dni: dniParcial(cred.dni),
    contacto: cred.telefono_contacto || "",
    vigencia: cred.vigencia || "",
    vigente: !cred.vigencia || cred.vigencia >= hoy,
    cliente: e.cliente,
    fecha_visita: e.fecha_visita || "",
    horario: e.horario || "",
    hoy,
  });
}

module.exports = { manejarAdmin, manejarPublico, dniParcial, _hoyAR: hoyAR };
