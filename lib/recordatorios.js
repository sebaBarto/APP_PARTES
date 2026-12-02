// «⏰ Recordar en 1 hora» en los avisos (por ahora, los de Vencimientos).
//
// Cuando el servidor manda un aviso «posponible», le agrega una firma con el
// contenido del aviso. Si la persona toca «Recordar en 1 hora», el service worker
// del celular o de la PC manda esa firma y su suscripción; acá se verifica que la
// firma sea nuestra (así nadie puede usar esto para mandar avisos inventados) y se
// guarda el recordatorio en recordatorios.json. Cada 10 minutos una tarea de
// GitHub (.github/workflows/recordatorios.yml) llama a /api/cron-diario?solo=recordatorios
// y se mandan los que ya cumplieron la hora.
const crypto = require("crypto");

const RUTA = "recordatorios.json";
const MAX = 500;
const VIGENCIA_FIRMA_MS = 7 * 864e5; // una firma vieja (más de 7 días) ya no sirve

const clave = () => process.env.RECORDATORIOS_SECRET || process.env.VAPID_PRIVATE_KEY || process.env.CRON_SECRET || "";
const b64 = (s) => Buffer.from(s).toString("base64url");
const hmac = (txt) => crypto.createHmac("sha256", clave()).update(txt).digest("base64url");

function firmar({ titulo, cuerpo, url, importante }, ahora = Date.now()) {
  if (!clave()) return "";
  const datos = b64(JSON.stringify({ titulo: String(titulo || "").slice(0, 120), cuerpo: String(cuerpo || "").slice(0, 300), url: String(url || "/").slice(0, 200), importante: !!importante, ts: ahora }));
  return `${datos}.${hmac(datos)}`;
}

function verificar(token, ahora = Date.now()) {
  if (!clave() || typeof token !== "string" || token.length > 2000) return null;
  const [datos, firma] = token.split(".");
  if (!datos || !firma) return null;
  const esperada = hmac(datos);
  const a = Buffer.from(firma), b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const d = JSON.parse(Buffer.from(datos, "base64url").toString("utf8"));
    if (!d || !d.ts || ahora - d.ts > VIGENCIA_FIRMA_MS) return null;
    return d;
  } catch (e) { return null; }
}

// Una suscripción push válida: endpoint https y sus dos claves.
function limpiarSuscripcion(s) {
  if (!s || typeof s !== "object") return null;
  const endpoint = String(s.endpoint || "");
  const keys = s.keys || {};
  if (!/^https:\/\/[^\s]{10,800}$/.test(endpoint) || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") return null;
  if (keys.p256dh.length > 200 || keys.auth.length > 100) return null;
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

// Guarda «recordar en X minutos». gh: { leer, escribir } del repo de datos.
async function posponer({ gh, token, sub, minutos = 60, ahora = Date.now() }) {
  const aviso = verificar(token, ahora);
  if (!aviso) return { error: "Aviso inválido o vencido", status: 400 };
  const s = limpiarSuscripcion(sub);
  if (!s) return { error: "Suscripción inválida", status: 400 };
  const min = Math.min(24 * 60, Math.max(5, Math.round(Number(minutos) || 60)));
  for (let i = 0; i < 4; i++) {
    const { data, sha } = await gh.leer(RUTA, []);
    const lista = (Array.isArray(data) ? data : []).filter((r) => !(r.sub && r.sub.endpoint === s.endpoint && r.aviso && r.aviso.titulo === aviso.titulo && r.aviso.cuerpo === aviso.cuerpo));
    lista.push({ cuando: ahora + min * 60e3, sub: s, aviso: { titulo: aviso.titulo, cuerpo: aviso.cuerpo, url: aviso.url, importante: aviso.importante } });
    const w = await gh.escribir(RUTA, lista.slice(-MAX), sha, "Recordatorios: «recordar más tarde»");
    if (w.ok) return { ok: true, cuando: ahora + min * 60e3 };
    if (w.status !== 409 && w.status !== 422) break;
  }
  return { error: "No se pudo guardar el recordatorio", status: 502 };
}

// Manda los recordatorios que ya cumplieron la hora (y los saca de la lista).
// enviar(sub, payload) → promesa; si tira 404/410 la suscripción ya no existe.
async function enviarVencidos({ gh, enviar, ahora = Date.now() }) {
  const { data } = await gh.leer(RUTA, []);
  const lista = Array.isArray(data) ? data : [];
  const toca = lista.filter((r) => r && r.cuando <= ahora && r.sub && r.aviso);
  if (!toca.length) return { enviados: 0, pendientes: lista.length };
  let enviados = 0;
  for (const r of toca) {
    const posponer = firmar(r.aviso, ahora); // se puede volver a posponer
    const payload = JSON.stringify({ ...r.aviso, titulo: `⏰ ${String(r.aviso.titulo || "").replace(/^⏰ /, "")}`, posponer });
    try { await enviar(r.sub, payload); enviados++; } catch (e) { /* 404/410 u otro: no se reintenta */ }
  }
  // Se sacan los mandados releyendo (por si alguien pospuso otro mientras tanto).
  for (let i = 0; i < 4; i++) {
    const { data: d2, sha } = await gh.leer(RUTA, []);
    const resto = (Array.isArray(d2) ? d2 : []).filter((r) => !toca.some((x) => x.cuando === r.cuando && x.sub && r.sub && x.sub.endpoint === r.sub.endpoint && x.aviso.titulo === r.aviso.titulo));
    const w = await gh.escribir(RUTA, resto, sha, `Recordatorios: ${enviados} enviado(s)`);
    if (w.ok || (w.status !== 409 && w.status !== 422)) break;
  }
  return { enviados, pendientes: lista.length - toca.length };
}

module.exports = { firmar, verificar, posponer, enviarVencidos, limpiarSuscripcion, RUTA };
