// Panel → Portal de clientes (Mi SAT) → 🧾 Facturas: se elige la carpeta donde el sistema exporta
// los PDF, se controla cada uno y se suben las nuevas (servidor: lib/facturas.js).
// Usa las funciones misat* y rllHeaders de admin.html, así que se carga después de ese script.
let mfCargadas = [], mfFilas = [], mfOcupado = false, mfCliPorNum = new Map();
const mfScript = (src) => new Promise((ok, mal) => { const sc = document.createElement("script"); sc.src = src; sc.onload = ok; sc.onerror = () => mal(new Error("no se pudo cargar " + src)); document.head.appendChild(sc); });
const mfPlata = (n) => n == null ? "—" : "$ " + Number(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mfDia = (f) => f ? f.split("-").reverse().join("/") : "—";
const mfEl = (id) => document.getElementById(id);

async function mfPreparar() {
  if (!window.pdfjsLib) await mfScript("vendor/pdfjs/pdf.min.js");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdfjs/pdf.worker.min.js";
  const [cli, cargadas] = await Promise.all([misatClientesBase.length ? misatClientesBase : misatLeerJson("/api/datos?coleccion=clientes"), misatLeerJson("/api/datos?coleccion=mi_sat&facturas=1")]);
  misatClientesBase = Array.isArray(cli) ? cli : [];
  mfCargadas = Array.isArray(cargadas) ? cargadas : [];
  mfCliPorNum = new Map(misatClientesBase.filter((c) => c && c.numero_cliente).map((c) => [misatSinCero(c.numero_cliente), c]));
}
async function misatCargarFacturas() {
  const t = mfEl("mfCargadas");
  t.innerHTML = `<tr><td class="subtitle">Cargando…</td></tr>`;
  try { await mfPreparar(); mfPintarCargadas(); } catch (e) { t.innerHTML = `<tr><td class="misat-mal">No se pudo cargar: ${misatEsc(e.message)}</td></tr>`; }
}
function mfPintarCargadas() {
  const q = misatNorm(mfEl("mfBuscar").value), MAX = 200, nombre = (f) => (mfCliPorNum.get(f.cliente) || {}).nombre || "";
  const lista = mfCargadas.filter((f) => !q || q.split(/\s+/).every((p) => misatNorm([f.cliente, nombre(f), f.comprobante].join(" ")).includes(p)));
  const bt = 'type="button" class="btn-secondary-admin" style="width:auto;padding:4px 10px';
  mfEl("mfCargadas").innerHTML = !lista.length ? `<tr><td class="subtitle">${mfCargadas.length ? "Ninguna coincide con la búsqueda." : "Todavía no hay facturas cargadas."}</td></tr>`
    : `<tr><th>Cliente</th><th>Factura</th><th>Fecha</th><th>Total</th><th>Subida</th><th></th></tr>` + lista.slice(0, MAX).map((f) => `<tr><td><b>${misatEsc(f.cliente)}</b> ${misatEsc(nombre(f))}</td><td>${misatEsc(f.letra)} ${misatEsc(f.comprobante)}</td><td>${mfDia(f.fecha)}</td><td>${mfPlata(f.total)}</td><td>${misatFecha(f.subida_en)}<br><small style="color:#6B7680">${misatEsc(f.subida_por)}</small></td><td style="white-space:nowrap"><button ${bt}" data-mf-ver="${misatEsc(f.id)}">Descargar</button> <button ${bt};color:#B3261E" data-mf-borrar="${misatEsc(f.id)}">Borrar</button></td></tr>`).join("")
    + (lista.length > MAX ? `<tr><td colspan="6" class="subtitle">Mostrando ${MAX} de ${lista.length}: usá el buscador.</td></tr>` : "");
}
mfEl("mfBuscar").addEventListener("input", mfPintarCargadas);

// Texto del PDF: lo que está a la misma altura es un renglón, de izquierda a derecha.
async function mfTextoPdf(datos) {
  const tarea = window.pdfjsLib.getDocument({ data: datos });
  try {
    const doc = await tarea.promise, renglones = [];
    for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
      const tc = await (await doc.getPage(p)).getTextContent(), filas = [];
      tc.items.filter((i) => i.str.trim()).forEach((i) => {
        const y = i.transform[5]; let f = filas.find((x) => Math.abs(x.y - y) < 3);
        if (!f) filas.push(f = { y, t: [] });
        f.t.push([i.transform[4], i.str]);
      });
      filas.sort((a, b) => b.y - a.y).forEach((f) => renglones.push(f.t.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" ")));
    }
    return renglones.join("\n");
  } finally { tarea.destroy(); }
}
async function mfRevisar(file) {
  const u = window.facturasUtils, x = { file, archivo: file.name, estado: "mal", motivo: "" };
  const n = u.leerNombre(file.name);
  if (!n) { x.motivo = "El nombre del archivo no tiene el formato «cliente N°-factura N°»"; return x; }
  Object.assign(x, n);
  const cli = mfCliPorNum.get(n.cliente);
  if (!cli) { x.motivo = `El cliente ${n.cliente} no está en la base`; return x; }
  x.nombre = cli.nombre || "";
  if (file.size > 3 * 1024 * 1024) { x.motivo = "El PDF pesa más de 3 MB"; return x; }
  let texto = "";
  try { texto = await mfTextoPdf(new Uint8Array(await file.arrayBuffer())); } catch (e) { x.motivo = "No se pudo abrir el PDF"; return x; }
  const d = u.leerTexto(texto, n);
  Object.assign(x, { letra: d.letra, punto: d.punto, fecha: d.fecha, vence: d.vence, total: d.total, comprobante: u.comprobante(d.punto, n.numero) });
  const ya = mfCargadas.find((f) => u.mismaFactura(f, x));
  if (ya) {
    const mismo = ya.cliente === x.cliente;
    x.estado = mismo ? "ya" : "mal"; x.motivo = mismo ? "" : `Ya está cargada al cliente ${ya.cliente}`;
    return x;
  }
  const dudas = [];
  if (!d.conTexto) dudas.push("No se pudo leer el texto del PDF");
  else {
    if (!u.nombreCoincide(x.nombre, texto)) dudas.push("El nombre del cliente no figura en la factura");
    if (!d.numeroOk) dudas.push("El N° de factura no coincide con el del PDF");
  }
  x.estado = dudas.length ? "revisar" : "ok"; x.motivo = dudas.join(". ");
  return x;
}
async function mfElegidos(ev) {
  const archivos = [...ev.target.files].filter((f) => /\.pdf$/i.test(f.name)); ev.target.value = "";
  if (mfOcupado) return;
  const res = mfEl("mfResumen");
  mfFilas = []; mfPintar();
  if (!archivos.length) { res.textContent = "No hay ningún PDF en lo que elegiste."; return; }
  mfOcupado = true;
  let error = "";
  try {
    res.textContent = "Preparando…"; await mfPreparar();
    for (const [i, f] of archivos.entries()) {
      res.textContent = `Revisando ${i + 1} de ${archivos.length}…`;
      const x = await mfRevisar(f);
      const rep = ["ok", "revisar"].includes(x.estado) && mfFilas.find((y) => ["ok", "revisar"].includes(y.estado) && window.facturasUtils.mismaFactura(y, x));
      if (rep) { x.estado = "mal"; x.motivo = "Repetida en la carpeta: " + rep.archivo; }
      mfFilas.push(x);
    }
  } catch (e) { mfFilas = []; error = e.message; }
  mfOcupado = false; mfPintar();
  if (error) res.textContent = "No se pudo revisar la carpeta: " + error;
}
const mfParaSubir = () => mfFilas.filter((x) => x.estado === "ok" || (x.estado === "revisar" && x.confirmada));
function mfPintar() {
  const c = (e) => mfFilas.filter((x) => x.estado === e).length, b = mfEl("mfSubir"), n = mfParaSubir().length;
  b.classList.toggle("hidden", !n); b.disabled = mfOcupado; b.textContent = `Subir ${n} ${n === 1 ? "factura" : "facturas"} a Mi SAT`;
  mfEl("mfResumen").textContent = !mfFilas.length ? "" : [`${mfFilas.length} PDF`, c("subida") && `${c("subida")} subidas`, c("ok") && `${c("ok")} listas para subir`, c("revisar") && `${c("revisar")} para revisar`, c("ya") && `${c("ya")} ya estaban cargadas`, c("mal") && `${c("mal")} con problemas`].filter(Boolean).join(" · ");
  const est = { ok: '<span class="misat-ok">✓ Lista</span>', subida: '<span class="misat-ok">✓ Subida</span>', mal: '<span class="misat-mal">✗ No se sube</span>', revisar: '<span style="color:#8A5A00;font-weight:700">⚠ Revisar</span>' };
  const orden = { revisar: 0, mal: 1, ok: 2, subida: 3 }, MAX = 400;
  const filas = mfFilas.map((x, i) => ({ x, i })).filter((f) => f.x.estado !== "ya").sort((a, z) => orden[a.x.estado] - orden[z.x.estado]);
  mfEl("mfTabla").innerHTML = !filas.length ? "" : `<tr><th>Estado</th><th>Cliente</th><th>Factura</th><th>Fecha</th><th>Vence</th><th>Total</th></tr>` + filas.slice(0, MAX).map(({ x, i }) => `<tr><td>${est[x.estado]}${x.motivo ? `<br><small>${misatEsc(x.motivo)}</small>` : ""}${x.estado === "revisar" ? `<label class="misat-chk" style="margin:4px 0 0"><input type="checkbox" data-mf-ok="${i}"${x.confirmada ? " checked" : ""}> Es de este cliente, subir igual</label>` : ""}</td><td>${x.cliente ? `<b>${misatEsc(x.cliente)}</b> ${misatEsc(x.nombre || "")}<br>` : ""}<small style="color:#6B7680">${misatEsc(x.archivo)}</small></td><td>${misatEsc(x.letra || "")} ${misatEsc(x.comprobante || "—")}</td><td>${mfDia(x.fecha)}</td><td>${mfDia(x.vence)}</td><td>${mfPlata(x.total)}</td></tr>`).join("")
    + (filas.length > MAX ? `<tr><td colspan="6" class="subtitle">Mostrando ${MAX} de ${filas.length}.</td></tr>` : "");
}
mfEl("mfCarpetaBtn").addEventListener("click", () => { if (!mfOcupado) mfEl("mfCarpeta").click(); });
mfEl("mfArchivosBtn").addEventListener("click", () => { if (!mfOcupado) mfEl("mfArchivos").click(); });
mfEl("mfCarpeta").addEventListener("change", mfElegidos);
mfEl("mfArchivos").addEventListener("change", mfElegidos);
mfEl("mfTabla").addEventListener("change", (ev) => { const c = ev.target.closest("[data-mf-ok]"); if (!c) return; if (mfOcupado) { c.checked = !c.checked; return; } mfFilas[+c.dataset.mfOk].confirmada = c.checked; mfPintar(); });

async function mfPost(cuerpo) {
  const r = await fetch("/api/datos?coleccion=mi_sat", { method: "POST", headers: rllHeaders(true), body: JSON.stringify(cuerpo) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Error " + r.status);
  return d;
}
const mfBase64 = (file) => new Promise((ok, mal) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(",")[1]); l.onerror = () => mal(new Error("no se pudo leer el archivo")); l.readAsDataURL(file); });
mfEl("mfSubir").addEventListener("click", async () => {
  const lista = mfParaSubir(), res = mfEl("mfResumen");
  if (mfOcupado || !lista.length) return;
  mfOcupado = true; mfEl("mfSubir").disabled = true;
  let hechas = 0, corte = "";
  // De a 20: primero los PDF y después el índice. Si se corta, lo anterior ya quedó publicado.
  for (let i = 0; i < lista.length && !corte; i += 20) {
    const tanda = lista.slice(i, i + 20), cola = [...tanda], subidas = [];
    let falla = "";
    await Promise.all([1, 2, 3, 4].map(async () => {
      for (let x; (x = cola.shift());) {
        try { x.guardado = (await mfPost({ accion: "subir_factura", base64: await mfBase64(x.file) })).archivo; subidas.push(x); }
        catch (e) { falla = e.message; }
        res.textContent = `Subiendo ${++hechas} de ${lista.length}…`;
      }
    }));
    if (falla) corte = falla;
    if (!subidas.length) break;
    try {
      const d = await mfPost({ accion: "registrar_facturas", total: subidas.length, facturas: subidas.map((x) => ({ cliente: x.cliente, letra: x.letra, punto: x.punto, numero: x.numero, fecha: x.fecha, vence: x.vence, total: x.total, archivo: x.guardado })) });
      subidas.forEach((x) => { const mal = d.rechazadas.find((r) => r.archivo === x.guardado); x.estado = mal ? "mal" : "subida"; x.motivo = mal ? mal.error : ""; });
    } catch (e) { corte = e.message; }
  }
  mfOcupado = false; mfPintar();
  if (corte) res.textContent += ` · Se cortó la carga (${corte}). Tocá «Subir» para seguir con las que faltan.`;
  misatCargarFacturas();
});
mfEl("mfCargadas").addEventListener("click", async (ev) => {
  const v = ev.target.closest("[data-mf-ver]"), b = ev.target.closest("[data-mf-borrar]"), btn = v || b;
  if (!btn) return;
  const f = mfCargadas.find((x) => x.id === (v ? v.dataset.mfVer : b.dataset.mfBorrar));
  if (!f || (b && !confirm(`¿Borrar la factura ${f.letra} ${f.comprobante} del cliente ${f.cliente}? El cliente deja de verla en Mi SAT.`))) return;
  btn.disabled = true;
  try {
    if (b) { await mfPost({ accion: "borrar_factura", id: f.id }); mfCargadas = mfCargadas.filter((x) => x !== f); mfPintarCargadas(); return; }
    const r = await fetch("/api/datos?coleccion=mi_sat&factura=" + encodeURIComponent(f.id), { headers: rllHeaders() });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Error " + r.status);
    const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
    a.href = url; a.download = `cliente ${f.cliente}-factura ${f.comprobante}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { alert("No se pudo: " + e.message); } finally { btn.disabled = false; }
});
