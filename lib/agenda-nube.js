// Copia del cronograma semanal en Cloudflare (tabla agenda_semana de D1), para que
// el widget de la agenda lo lea del mismo lugar donde ya están los partes.
//
// Es una sola fila que se pisa entera cada vez: no queda una semana mezclada con otra.
// Se guarda lo mínimo (día, horario, técnico, cliente y dirección): el detalle de la
// tarea, que puede traer teléfonos o notas, no se copia.
//
// Si Cloudflare no responde no pasa nada: el cronograma de la APP sigue igual.
//
// Variables de entorno (ya existentes): BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN
const { limpiarTexto } = require("./cronograma-parser");

const DIAS_ATRAS = 8;
const DIAS_ADELANTE = 21;
const ESPERA_MAX_MS = 8000;
const REPETIR_CADA_MS = 5 * 60 * 1000;

// Misma lectura que parsearTareaCronograma de app.js.
function separarTarea(texto) {
  const lineas = limpiarTexto(texto).split("\n").map((l) => l.trim()).filter(Boolean);
  const cliente = (lineas[0] || "").replace(/^Servicio:\s*/i, "").trim();
  const partes = (lineas[1] || "").split(/\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (partes.length < 2) return { cliente, direccion: lineas[1] || "", localidad: "" };
  return { cliente, direccion: partes.slice(0, -1).join(" - "), localidad: partes[partes.length - 1] };
}

// Fecha de Argentina (UTC-3) corrida `dias` días, como AAAA-MM-DD.
function fechaArgentina(ahora, dias) {
  return new Date(ahora - 3 * 3600e3 + dias * 864e5).toISOString().slice(0, 10);
}

function armarAgenda(datos, ahora) {
  const desde = fechaArgentina(ahora, -DIAS_ATRAS), hasta = fechaArgentina(ahora, DIAS_ADELANTE);
  const tareas = (Array.isArray(datos && datos.tareas) ? datos.tareas : [])
    .filter((t) => t && t.fecha && t.fecha >= desde && t.fecha <= hasta)
    .map((t) => {
      const { cliente, direccion, localidad } = separarTarea(t.tarea);
      return {
        fecha: t.fecha, inicio: t.hora_inicio || "", fin: t.hora_fin || "", tecnico: t.tecnico || "",
        cliente: cliente.slice(0, 120), direccion: direccion.slice(0, 160), localidad: localidad.slice(0, 60),
      };
    })
    .sort((a, b) => (a.fecha + a.inicio.padStart(5, "0") + a.tecnico).localeCompare(b.fecha + b.inicio.padStart(5, "0") + b.tecnico));
  const tecnicos = (Array.isArray(datos && datos.tecnicos) ? datos.tecnicos : []).filter(Boolean);
  return { tareas, tecnicos };
}

let ultima = { texto: "", en: 0 };

async function guardarAgendaNube(datos, ahora = Date.now()) {
  const { BACKEND_NUEVO_URL, BACKEND_NUEVO_TOKEN } = process.env;
  if (!BACKEND_NUEVO_URL || !BACKEND_NUEVO_TOKEN) return false;
  const agenda = armarAgenda(datos, ahora);
  const texto = JSON.stringify(agenda);
  // Varios técnicos abren la APP a la vez: si no cambió nada, no se vuelve a escribir enseguida.
  if (texto === ultima.texto && ahora - ultima.en < REPETIR_CADA_MS) return false;
  try {
    const r = await fetch(`${BACKEND_NUEVO_URL}/api/agenda-semana`, {
      method: "POST",
      headers: { Authorization: `Bearer ${BACKEND_NUEVO_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ tareas: agenda.tareas, tecnicos: agenda.tecnicos, actualizado_en: new Date(ahora).toISOString() }),
      signal: AbortSignal.timeout(ESPERA_MAX_MS),
    });
    if (!r.ok) { console.error("agenda-nube: Cloudflare respondió", r.status); return false; }
    ultima = { texto, en: ahora };
    return true;
  } catch (e) {
    console.error("agenda-nube: no se pudo copiar la agenda:", String(e.message || e));
    return false;
  }
}

module.exports = { armarAgenda, guardarAgendaNube, separarTarea };
