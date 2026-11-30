// ============================================================
// TABLERO DE SIMs (panel de la oficina)
//
// Lo que el tablero agrega a las SIMs del backend: notas por línea, el
// stock mínimo por técnico, el registro de quién movió qué desde el
// tablero y los avisos al celular del técnico (le pasaron SIMs, tiene
// transferencias sin aceptar, se le piden de vuelta).
//
// Se guarda en el repo privado de datos: sims-tablero.json. Lo llama
// api/datos.js (tope de funciones de Vercel). Solo para el admin.
// ============================================================
const RUTA = "sims-tablero.json";
const MAX_LOG = 3000;
const txt = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const numero = (v) => String(v == null ? "" : v).replace(/\D/g, "").slice(-13);
const VACIO = { notas: {}, minimo: 2, minimo_empresa: {}, log: [] };
const EMPRESAS = ["Claro", "Personal", "Movistar"];

function normalizar(d) {
  const x = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  return {
    notas: x.notas && typeof x.notas === "object" ? x.notas : {},
    minimo: Number.isInteger(x.minimo) && x.minimo >= 0 && x.minimo <= 50 ? x.minimo : 2,
    minimo_empresa: x.minimo_empresa && typeof x.minimo_empresa === "object" ? x.minimo_empresa : {},
    log: Array.isArray(x.log) ? x.log : [],
  };
}

// Texto del aviso al técnico según el motivo.
function textoAviso(tipo, cantidad, quien) {
  const n = Math.max(1, Number(cantidad) || 1);
  const sims = n === 1 ? "1 SIM" : `${n} SIMs`;
  if (tipo === "transferidas") return { titulo: "📶 Te pasaron SIMs", cuerpo: `${quien} te pasó ${sims}. Aceptalas en la APP (SIMs) para poder usarlas.` };
  if (tipo === "recordar") return { titulo: "📶 SIMs sin aceptar", cuerpo: `Tenés ${sims} esperando que las aceptes en la APP (SIMs).` };
  if (tipo === "devolver") return { titulo: "📶 Devolvé las SIMs", cuerpo: `La oficina te pide que devuelvas ${n === 1 ? "la SIM" : `tus ${sims}`} a la oficina.` };
  return null;
}

async function manejar(req, res, autorizacion, gh, body, deps = {}) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  if (autorizacion.rol !== "admin") { res.status(403).json({ error: "Solo desde el panel de administración" }); return; }
  const quien = txt(autorizacion.nombre, 60) || "Oficina";
  try {
    if (req.method === "GET") {
      const { data } = await gh.leer(RUTA, VACIO);
      res.status(200).json(normalizar(data));
      return;
    }
    if (req.method !== "POST") { res.status(405).json({ error: "Método no permitido" }); return; }
    const b = body && typeof body === "object" ? body : {};

    // Aviso al celular del técnico (no se guarda nada más que el registro).
    let aviso = null;
    if (b.accion === "avisar") {
      const tecnico = txt(b.tecnico, 60);
      aviso = textoAviso(b.tipo, b.cantidad, quien);
      if (!tecnico || tecnico === "Oficina" || !aviso) { res.status(400).json({ error: "Aviso inválido" }); return; }
      const enviar = deps.enviarASeleccionados || require("./push-sender").enviarASeleccionados;
      try { await enviar([tecnico], { ...aviso, url: "/", importante: b.tipo === "devolver" }); } catch (e) { /* sin push: igual queda registrado */ }
    } else if (!["nota", "minimo", "minimo_empresa", "registrar"].includes(b.accion)) { res.status(400).json({ error: "Acción desconocida" }); return; }

    let registrado = null;
    for (let intento = 0; intento < 4; intento++) {
      const { data, sha } = await gh.leer(RUTA, VACIO);
      const d = normalizar(data);
      const ahora = new Date().toISOString();
      let mensaje = "";
      if (b.accion === "nota") {
        const n = numero(b.numero);
        if (n.length < 6) { res.status(400).json({ error: "Falta el número de la SIM" }); return; }
        const texto = txt(b.texto, 300);
        if (texto) d.notas[n] = { texto, por: quien, fecha: ahora }; else delete d.notas[n];
        d.log.unshift({ fecha: ahora, por: quien, accion: texto ? "nota" : "nota_borrada", numeros: [n], detalle: texto });
        mensaje = `SIM ${n}: nota (${quien})`;
      } else if (b.accion === "minimo") {
        const v = Math.round(Number(b.valor));
        if (!(v >= 0 && v <= 50)) { res.status(400).json({ error: "El mínimo va de 0 a 50" }); return; }
        d.minimo = v;
        mensaje = `Tablero de SIMs: mínimo ${v} (${quien})`;
      } else if (b.accion === "minimo_empresa") {
        const v = b.valores && typeof b.valores === "object" ? b.valores : {};
        const nuevo = {};
        for (const e of EMPRESAS) {
          const n = Math.round(Number(v[e] || 0));
          if (!(n >= 0 && n <= 50)) { res.status(400).json({ error: "El mínimo va de 0 a 50" }); return; }
          if (n) nuevo[e] = n;
        }
        d.minimo_empresa = nuevo;
        mensaje = `Tablero de SIMs: mínimo por empresa (${quien})`;
      } else if (b.accion === "registrar") {
        // Lo que se hizo desde el tablero (las acciones en sí las hace el backend de SIMs).
        const nums = (Array.isArray(b.numeros) ? b.numeros : []).map(numero).filter((x) => x.length >= 6).slice(0, 300);
        const accion = txt(b.que, 40);
        if (!nums.length || !accion) { res.status(400).json({ error: "Registro incompleto" }); return; }
        // «antes»: cómo estaba cada SIM, para poder deshacerlo desde «Movimientos de hoy».
        const antes = (Array.isArray(b.antes) ? b.antes : []).slice(0, 300).map((a) => {
          const o = {};
          ["numero", "quien", "estado", "cliente", "direccion", "numero_abonado", "numero_cliente"].forEach((k) => { if (a && a[k] != null && a[k] !== "") o[k] = txt(a[k], k === "direccion" || k === "cliente" ? 160 : 60); });
          return o;
        });
        const id = require("crypto").randomBytes(5).toString("hex");
        d.log.unshift({ id, fecha: ahora, por: quien, accion, numeros: nums, destino: txt(b.destino, 60), detalle: txt(b.detalle, 200), ...(antes.length ? { antes } : {}), ...(b.ref ? { ref: txt(b.ref, 20) } : {}) });
        registrado = id;
        mensaje = `Tablero de SIMs: ${accion} ${nums.length} (${quien})`;
      } else {
        d.log.unshift({ fecha: ahora, por: quien, accion: "aviso_" + b.tipo, numeros: (Array.isArray(b.numeros) ? b.numeros : []).map(numero).filter(Boolean).slice(0, 300), destino: txt(b.tecnico, 60) });
        mensaje = `Tablero de SIMs: aviso ${b.tipo} a ${txt(b.tecnico, 60)} (${quien})`;
      }
      d.log = d.log.slice(0, MAX_LOG);
      const r = await gh.escribir(RUTA, d, sha, mensaje);
      if (r.ok) { res.status(200).json({ ok: true, ...d, ...(aviso ? { aviso } : {}), ...(registrado ? { registrado } : {}) }); return; }
      if (r.status !== 409 && r.status !== 422) { res.status(502).json({ error: "No se pudo guardar" }); return; }
    }
    res.status(409).json({ error: "Se estaba guardando otra cosa al mismo tiempo: probá de nuevo" });
  } catch (err) {
    res.status(500).json({ error: "Error interno del tablero de SIMs" });
  }
}

module.exports = { manejar, textoAviso, normalizar };
