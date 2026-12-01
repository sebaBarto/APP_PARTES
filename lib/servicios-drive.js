// Lee el listado de servicios pendientes más reciente de la carpeta de Drive
// (el que genera solo el sistema de la oficina). Lo usan api/servicios.js y
// las tareas automáticas (lib/tareas-auto.js). Devuelve null si no está configurado.
const XLSX = require("xlsx");
const { getAccessToken } = require("./google-auth");
const { parsearServiciosPendientes } = require("./servicios-pendientes-parser");

async function leerDesdeDrive() {
  const folderId = process.env.SERVICIOS_DRIVE_FOLDER_ID;
  if (!folderId) return null; // no configurado — el llamador cae al respaldo

  const accessToken = await getAccessToken("https://www.googleapis.com/auth/drive.readonly");
  const authHeaders = { Authorization: `Bearer ${accessToken}` };

  // El archivo se regenera cada vez que se carga un servicio nuevo —
  // se busca siempre el más reciente de la carpeta, nunca un ID fijo.
  const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
    `'${folderId}' in parents and trashed = false`
  )}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,mimeType,name,modifiedTime)`;
  const listRes = await fetch(listUrl, { headers: authHeaders });
  if (!listRes.ok) throw new Error("No se pudo listar la carpeta de Drive");
  const listData = await listRes.json();
  const archivo = (listData.files || [])[0];
  if (!archivo) throw new Error("No se encontró ningún archivo en la carpeta de Drive");

  const cacheBust = `_cb=${Date.now()}`;
  let fileRes;
  if (archivo.mimeType === "application/vnd.google-apps.spreadsheet") {
    fileRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${archivo.id}/export?mimeType=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet&${cacheBust}`,
      { headers: authHeaders }
    );
  } else {
    fileRes = await fetch(`https://www.googleapis.com/drive/v3/files/${archivo.id}?alt=media&${cacheBust}`, {
      headers: authHeaders,
    });
  }
  if (!fileRes.ok) throw new Error(`No se pudo descargar "${archivo.name}" desde Drive`);

  const arrayBuffer = await fileRes.arrayBuffer();
  const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: "buffer" });
  const primeraHoja = workbook.Sheets[workbook.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json(primeraHoja, { header: 1, raw: false, defval: "" });

  const { servicios, columnasNoDetectadas, encabezados, columnaTipo } = parsearServiciosPendientes(filas);
  if (columnasNoDetectadas.length > 0) {
    throw new Error(
      `El archivo "${archivo.name}" no tiene estas columnas obligatorias: ${columnasNoDetectadas.join(", ")}`
    );
  }
  // Datos para el diagnóstico de Tareas (no viajan en el JSON de la lista).
  Object.defineProperty(servicios, "_info", { value: { archivo: archivo.name, encabezados: encabezados || [], columnaTipo: columnaTipo || "" }, enumerable: false });
  return servicios;
}

module.exports = { leerDesdeDrive };
