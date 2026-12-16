// Función serverless de Vercel — sincroniza el cronograma semanal en
// vivo desde un archivo de Google Drive (de solo lectura), y lo
// respalda en el repo privado de GitHub por si Drive falla o no hay
// conexión con Google en ese momento. También acepta una carga manual
// (POST) desde admin.html como alternativa.
//
// Variables de entorno:
//   SERVICIOS_API_TOKEN                -> ya existente
//   GITHUB_DATA_TOKEN, GITHUB_DATA_REPO -> ya existentes (respaldo)
//   GOOGLE_SERVICE_ACCOUNT_EMAIL        -> ya existente (de la foto)
//   GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY  -> ya existente (de la foto)
//   CRONOGRAMA_DRIVE_FILE_ID            -> nueva: ID del archivo en Drive

const XLSX = require("xlsx");
const { getAccessToken } = require("../lib/google-auth");
const { parsearLibroCronograma } = require("../lib/cronograma-parser");
const { guardarAgendaNube } = require("../lib/agenda-nube");
const { enSegundoPlano } = require("../lib/segundo-plano");

const CRONOGRAMA_PATH = "cronograma.json";

async function leerDesdeDrive() {
  const accessToken = await getAccessToken("https://www.googleapis.com/auth/drive.readonly");
  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  // El archivo cambia de ID cada vez que se actualiza (se sube uno
  // nuevo en vez de editarse el mismo) — por eso buscamos SIEMPRE el
  // archivo más reciente dentro de la carpeta, en vez de guardar un ID
  // fijo.
  const folderId = process.env.CRONOGRAMA_DRIVE_FOLDER_ID;
  const fileIdFijo = process.env.CRONOGRAMA_DRIVE_FILE_ID;

  let fileId, mimeType, nombreArchivo;

  if (folderId) {
    const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      `'${folderId}' in parents and trashed = false`
    )}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,mimeType,name,modifiedTime)`;
    const listRes = await fetch(listUrl, { headers: authHeaders });
    if (!listRes.ok) throw new Error("No se pudo listar la carpeta de Drive");
    const listData = await listRes.json();
    const archivo = (listData.files || [])[0];
    if (!archivo) throw new Error("No se encontró ningún archivo en la carpeta de Drive");
    fileId = archivo.id;
    mimeType = archivo.mimeType;
    nombreArchivo = archivo.name;
  } else if (fileIdFijo) {
    fileId = fileIdFijo;
    const metaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=mimeType,name`,
      { headers: authHeaders }
    );
    if (!metaRes.ok) throw new Error("No se pudo leer metadata del archivo en Drive");
    const meta = await metaRes.json();
    mimeType = meta.mimeType;
    nombreArchivo = meta.name;
  } else {
    throw new Error("Falta configurar CRONOGRAMA_DRIVE_FOLDER_ID (o CRONOGRAMA_DRIVE_FILE_ID)");
  }

  let fileRes;
  const cacheBust = `_cb=${Date.now()}`;
  if (mimeType === "application/vnd.google-apps.spreadsheet") {
    fileRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet&${cacheBust}`,
      { headers: authHeaders }
    );
  } else {
    fileRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&${cacheBust}`,
      { headers: authHeaders }
    );
  }
  if (!fileRes.ok) throw new Error(`No se pudo descargar el archivo desde Drive (${nombreArchivo || fileId})`);

  const arrayBuffer = await fileRes.arrayBuffer();
  const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: "buffer" });
  return parsearLibroCronograma(XLSX, workbook);
}

async function leerRespaldoGitHub(ghHeaders, apiUrl) {
  const r = await fetch(apiUrl, { headers: ghHeaders });
  if (r.status === 404) return { tareas: [], tecnicos: [] };
  if (!r.ok) throw new Error("No se pudo leer el respaldo del cronograma");
  const data = await r.json();
  const content = Buffer.from(data.content, "base64").toString("utf-8");
  const parsed = JSON.parse(content);
  // Compatibilidad con el formato viejo (un array plano de tareas, sin
  // lista de técnicos separada).
  return Array.isArray(parsed) ? { tareas: parsed, tecnicos: [] } : parsed;
}

async function guardarRespaldoGitHub(ghHeaders, apiUrl, datos) {
  let sha;
  const existing = await fetch(apiUrl, { headers: ghHeaders });
  if (existing.ok) {
    const existingData = await existing.json();
    sha = existingData.sha;
  }
  const contentB64 = Buffer.from(JSON.stringify(datos, null, 2)).toString("base64");
  await fetch(apiUrl, {
    method: "PUT",
    headers: { ...ghHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: `Sincroniza cronograma desde Drive (${new Date().toISOString()})`,
      content: contentB64,
      sha,
    }),
  });
}

module.exports = require("../lib/auditoria").conAuditoria("cronograma", async (req, res) => {
  const authHeader = req.headers["authorization"] || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!require("../lib/sesion").autorizar(req)) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  const { GITHUB_DATA_TOKEN, GITHUB_DATA_REPO } = process.env;
  if (!GITHUB_DATA_TOKEN || !GITHUB_DATA_REPO) {
    res.status(500).json({ error: "Faltan variables de entorno por configurar en Vercel" });
    return;
  }
  const apiUrl = `https://api.github.com/repos/${GITHUB_DATA_REPO}/contents/${CRONOGRAMA_PATH}`;
  const ghHeaders = {
    Authorization: `Bearer ${GITHUB_DATA_TOKEN}`,
    Accept: "application/vnd.github+json",
  };

  if (req.method === "GET") {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    try {
      const datos = await leerDesdeDrive();
      guardarRespaldoGitHub(ghHeaders, apiUrl, datos).catch(() => {});
      enSegundoPlano(guardarAgendaNube(datos)); // copia para el widget de la agenda
      res.status(200).json({ tareas: datos.tareas, tecnicos: datos.tecnicos, fuente: "drive" });
    } catch (err) {
      try {
        const respaldo = await leerRespaldoGitHub(ghHeaders, apiUrl);
        res.status(200).json({
          tareas: respaldo.tareas,
          tecnicos: respaldo.tecnicos,
          fuente: "respaldo",
          error_drive: String(err.message || err),
        });
      } catch (err2) {
        res.status(502).json({ error: "No se pudo leer el cronograma", detail: String(err.message || err) });
      }
    }
    return;
  }

  if (req.method === "POST") {
    try {
      let body = req.body;
      if (typeof body === "string") body = JSON.parse(body);
      // Acepta tanto el formato nuevo {tareas, tecnicos} como un array
      // plano de tareas (compatibilidad con cargas anteriores).
      const datos = Array.isArray(body) ? { tareas: body, tecnicos: [] } : body;
      if (!datos || !Array.isArray(datos.tareas)) {
        res.status(400).json({ error: "El cuerpo debe incluir un array de tareas" });
        return;
      }
      if (!Array.isArray(datos.tecnicos)) datos.tecnicos = [];
      await guardarRespaldoGitHub(ghHeaders, apiUrl, datos);
      await guardarAgendaNube(datos);
      res.status(200).json({ ok: true, count: datos.tareas.length });
    } catch (err) {
      res.status(500).json({ error: "Error interno al guardar el cronograma" });
    }
    return;
  }

  res.setHeader("Allow", "GET, POST");
  res.status(405).json({ error: "Método no permitido" });
});
