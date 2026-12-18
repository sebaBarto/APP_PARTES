// Cartel en pantalla de los DÉBITOS AUTOMÁTICOS (Vencimientos → categoría «Débitos automáticos»).
// Lo usan la APP (index.html) y el panel (admin.html), al entrar y cada vez que la ventana vuelve a
// estar adelante. Muestra solo los débitos que le avisan a la persona que entró:
//   - «Empieza pronto» (dentro de los días de aviso), «Hoy empieza / Período abierto»,
//     «Último día» y «Falta cargar el próximo período».
// «Entendido» lo oculta hasta mañana (vuelve el último día aunque se haya tocado antes);
// «Ya cargué los débitos» lo oculta hasta el próximo período. Se guarda en este navegador.
(function () {
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const iso = (f) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}-${String(f.getDate()).padStart(2, "0")}`;
  const dm = (x) => (x ? x.split("-").reverse().slice(0, 2).join("/") : "");
  const leer = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const poner = (k) => { try { localStorage.setItem(k, "1"); } catch (e) { /* sin almacenamiento: vuelve a salir */ } };
  const claveVisto = (d) => `deb_cartel|${d.id}|${d.inicio || d.fin}|${d.fase}|${iso(new Date())}`;
  const claveCargado = (d) => `deb_cargado|${d.id}|${d.inicio}`;
  let opciones = { token: () => "" };
  let ultimoPedido = 0;

  const TIPOS = {
    ultimo: { c: "rojo", et: "ÚLTIMO DÍA", tit: () => "Hoy termina el período de carga", txt: (d) => `Hoy ${dm(d.fin)} es el último día para cargar los débitos.` },
    abierto: {
      c: "verde", et: "PERÍODO ABIERTO",
      tit: (d) => (d.inicio === iso(new Date()) ? "Hoy empieza el período de carga" : "Período de carga abierto"),
      txt: (d) => `Del ${dm(d.inicio)} al ${dm(d.fin)} · ${d.dias === 1 ? "queda 1 día" : `quedan ${d.dias} días`}.`,
    },
    antes: { c: "ambar", et: "EMPIEZA PRONTO", tit: (d) => (d.dias === 1 ? "Mañana empieza el período de carga" : `En ${d.dias} días empieza el período de carga`), txt: (d) => `Del ${dm(d.inicio)} al ${dm(d.fin)}.` },
    falta: { c: "gris", et: "FALTA CARGAR", tit: () => "No hay próximo período cargado", txt: (d) => `${d.fin ? `El último terminó el ${dm(d.fin)}. ` : ""}Cargá las fechas del mes que viene en Vencimientos.` },
  };
  const ORDEN = { ultimo: 0, abierto: 1, antes: 2, falta: 3 };

  function css() {
    if (document.getElementById("debCartelCss")) return;
    const st = document.createElement("style");
    st.id = "debCartelCss";
    st.textContent = `
.deb-capa{position:fixed;inset:0;z-index:9500;background:rgba(10,16,24,.62);display:flex;align-items:center;justify-content:center;padding:16px;animation:deb-fade .2s ease;font-family:inherit}
.deb-cartel{width:100%;max-width:440px;max-height:88vh;overflow:auto;background:#fff;color:#101820;border-radius:20px;box-shadow:0 24px 60px rgba(0,0,0,.4);animation:deb-up .28s cubic-bezier(.2,.9,.3,1.2)}
.deb-top{background:#101820;color:#fff;padding:20px 20px 16px;text-align:center;border-radius:20px 20px 0 0}
.deb-top .ic{font-size:40px;line-height:1;display:inline-block;animation:deb-pulso 1.6s ease-in-out infinite}
.deb-top h2{margin:8px 0 2px;font-size:21px;font-weight:800;color:#F5A623;letter-spacing:.2px}
.deb-top p{margin:0;font-size:13.5px;opacity:.8}
.deb-lista{padding:14px 14px 4px;display:flex;flex-direction:column;gap:10px}
.deb-it{border-radius:14px;border:2px solid;padding:12px 14px;text-align:left}
.deb-it .et{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.8px;padding:3px 9px;border-radius:999px;color:#fff;margin-bottom:6px}
.deb-it .nom{font-size:17px;font-weight:800;margin:0 0 2px}
.deb-it .tt{font-size:15px;font-weight:700;margin:0}
.deb-it .tx{font-size:14px;margin:3px 0 0;opacity:.85}
.deb-it .nota{font-size:12.5px;margin:4px 0 0;opacity:.7;font-style:italic}
.deb-it.rojo{border-color:#D93025;background:#FDECEA}.deb-it.rojo .et{background:#D93025}.deb-it.rojo .tt{color:#B3261E}
.deb-it.verde{border-color:#1E8E3E;background:#E8F5EC}.deb-it.verde .et{background:#1E8E3E}.deb-it.verde .tt{color:#146C2E}
.deb-it.ambar{border-color:#F5A623;background:#FFF6E5}.deb-it.ambar .et{background:#D98A00}.deb-it.ambar .tt{color:#8A5A00}
.deb-it.gris{border-color:#7A8794;background:#F1F3F5}.deb-it.gris .et{background:#5F6B77}
.deb-it.rojo{animation:deb-latido 1.4s ease-in-out infinite}
.deb-it .ya{margin-top:10px;width:100%;padding:9px 12px;border-radius:999px;border:1.5px solid currentColor;background:#fff;font-weight:700;font-size:14px;cursor:pointer;color:inherit}
.deb-pie{padding:12px 14px 16px;display:flex;gap:10px}
.deb-pie button{flex:1;padding:13px;border-radius:999px;border:0;font-weight:800;font-size:15px;cursor:pointer}
.deb-ok{background:#F5A623;color:#101820}
.deb-ir{background:#EEF1F4;color:#101820}
@keyframes deb-fade{from{opacity:0}to{opacity:1}}
@keyframes deb-up{from{opacity:0;transform:translateY(24px) scale(.96)}to{opacity:1;transform:none}}
@keyframes deb-pulso{0%,100%{transform:scale(1)}50%{transform:scale(1.15)}}
@keyframes deb-latido{0%,100%{box-shadow:0 0 0 0 rgba(217,48,37,.35)}50%{box-shadow:0 0 0 7px rgba(217,48,37,0)}}
@media (prefers-reduced-motion:reduce){.deb-capa,.deb-cartel,.deb-top .ic,.deb-it.rojo{animation:none}}`;
    document.head.appendChild(st);
  }

  function pendientes(lista) {
    return (Array.isArray(lista) ? lista : [])
      .filter((d) => d && TIPOS[d.fase])
      .filter((d) => !((d.fase === "abierto" || d.fase === "ultimo") && leer(claveCargado(d))))
      .filter((d) => !leer(claveVisto(d)))
      .sort((a, b) => ORDEN[a.fase] - ORDEN[b.fase]);
  }

  function mostrarCartel(items) {
    css();
    document.querySelectorAll(".deb-capa").forEach((x) => x.remove());
    const capa = document.createElement("div");
    capa.className = "deb-capa";
    const urgente = items.some((d) => d.fase === "ultimo");
    capa.innerHTML = `<div class="deb-cartel" role="alertdialog" aria-modal="true" aria-labelledby="debCartelT">
      <div class="deb-top"><div class="ic">💳</div><h2 id="debCartelT">${urgente ? "¡Último día de débitos!" : "Débitos automáticos"}</h2><p>${items.length === 1 ? "Hay un período de carga que requiere atención" : `Hay ${items.length} períodos de carga que requieren atención`}</p></div>
      <div class="deb-lista">${items.map((d, i) => {
        const t = TIPOS[d.fase];
        const puedeYa = d.fase === "abierto" || d.fase === "ultimo";
        return `<div class="deb-it ${t.c}"><span class="et">${t.et}</span><p class="nom">${esc(d.nombre)}</p><p class="tt">${esc(t.tit(d))}</p><p class="tx">${esc(t.txt(d))}</p>${d.nota ? `<p class="nota">${esc(d.nota)}</p>` : ""}${puedeYa ? `<button type="button" class="ya" data-ya="${i}">✓ Ya cargué estos débitos</button>` : ""}</div>`;
      }).join("")}</div>
      <div class="deb-pie">${opciones.alIrAVencimientos ? `<button type="button" class="deb-ir" id="debCartelIr">Ver Vencimientos</button>` : ""}<button type="button" class="deb-ok" id="debCartelOk">Entendido</button></div></div>`;
    document.body.appendChild(capa);
    const restantes = new Set(items.map((_, i) => i));
    const cerrar = () => { items.forEach((d, i) => { if (restantes.has(i)) poner(claveVisto(d)); }); capa.remove(); };
    capa.addEventListener("click", (e) => {
      const ya = e.target.closest("[data-ya]");
      if (ya) {
        const i = Number(ya.dataset.ya);
        poner(claveCargado(items[i])); restantes.delete(i);
        const caja = ya.closest(".deb-it"); caja.style.transition = "opacity .25s, transform .25s"; caja.style.opacity = "0"; caja.style.transform = "scale(.95)";
        setTimeout(() => { caja.remove(); if (!restantes.size) capa.remove(); }, 260);
        return;
      }
      if (e.target.closest("#debCartelOk")) return cerrar();
      if (e.target.closest("#debCartelIr")) { cerrar(); opciones.alIrAVencimientos(); }
    });
    setTimeout(() => { const b = capa.querySelector("#debCartelOk"); if (b) b.focus(); }, 50);
  }

  async function revisar() {
    const token = opciones.token && opciones.token();
    if (!token || document.querySelector(".deb-capa")) return;
    if (Date.now() - ultimoPedido < 5 * 60e3) return; // no más de una consulta cada 5 minutos
    ultimoPedido = Date.now();
    try {
      const r = await fetch("/api/datos?coleccion=vencimientos&cartel=1", { headers: { Authorization: "Bearer " + token }, cache: "no-store" });
      if (!r.ok) return;
      const items = pendientes(await r.json());
      if (items.length) mostrarCartel(items);
    } catch (e) { /* sin señal: se vuelve a probar al rato */ }
  }

  function iniciar(op) {
    opciones = Object.assign({ token: () => "" }, op || {});
    ultimoPedido = 0;
    revisar();
    if (!iniciar.escuchando) {
      iniciar.escuchando = true;
      // Si la APP o el panel quedan abiertos de un día para el otro, el cartel aparece al volver a la ventana.
      document.addEventListener("visibilitychange", () => { if (!document.hidden) revisar(); });
      setInterval(() => { if (!document.hidden) revisar(); }, 30 * 60e3);
    }
  }

  window.DebitosCartel = { iniciar, revisar, _pendientes: pendientes, _mostrar: mostrarCartel };
})();
