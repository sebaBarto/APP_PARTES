// Tablero para mover el stock arrastrando: una columna por lugar (Depósito, Depósito de comodatos,
// camionetas, cada técnico/instalador y Garantía). Lo usan el admin (Stock → Tablero) y la APP
// (Depósito → Tablero, solo el responsable de stock).
//
// No cambia cómo se guarda el stock: cada movimiento es el mismo «mover» del servidor que usan
// Baja y Alta (con N° de serie, depósito/comodatos, «Recibí» del técnico, avisos e historial).
// Deshacer: un envío en camino se cancela (vuelve al origen); un pase directo se pasa de vuelta.
//
// TableroMover.montar(contenedor, host) — host:
//   api(metodo, query, cuerpo) → Promise<json>   (GET/POST a /api/datos?coleccion=stock)
//   quien                                        (nombre de quien usa el tablero)
//   avisar(texto, tipo)                          (opcional)
//   servicios() → Promise<[{ numero, cliente, tecnico, tarea, hora }]>   (opcional: los de hoy)
//   clientes() → Promise<[{ nombre, numero }]>   (opcional: para «Vuelve de un cliente»)
//   escanear(resolver)                           (opcional: abre la cámara; resolver(codigo) → { ok, texto })
//   alCambiar()                                  (opcional: después de cada movimiento)
(function (raiz) {
  const SU = raiz; // funciones de stock-utils.js (globales en el navegador)
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  const red = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  const fmt = (n) => (Number(n) || 0).toLocaleString("es-AR", { maximumFractionDigits: 3 });
  const COLOR_TEC = ["#2E86DE", "#E4402C", "#2E9E4F", "#8B5E3C", "#6C63C4", "#C9932E", "#17A2A0", "#7B4B94", "#34495E"];
  const ICON = {
    caja: '<svg viewBox="0 0 24 24"><path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    ciclo: '<svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/></svg>',
    auto: '<svg viewBox="0 0 24 24"><path d="M3 16V9l3-4h9l4 4h2v7"/><circle cx="7.5" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
    llave: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-2.4z"/></svg>',
    lupa: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    scan: '<svg viewBox="0 0 24 24"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M7 9v6M10 9v6M13 9v6M16 9v6"/></svg>',
  };
  let cssPuesto = false;
  function ponerCss() {
    if (cssPuesto) return; cssPuesto = true;
    const st = document.createElement("style");
    st.textContent = `
.tm{--tm-ink:#101820;--tm-line:#DADDD5;--tm-soft:#6B7680;--tm-amber:#F5A623;--tm-asoft:#FFF4DE;--tm-red:#B3261E;color:var(--tm-ink);font-size:14.5px}
.tm *{box-sizing:border-box}
.tm button{font:inherit;cursor:pointer}
.tm.tm-full{position:fixed;inset:0;z-index:9000;background:#F4F5F0;padding:14px 18px;overflow:auto}
.tm.tm-full .tm-col{max-height:calc(100vh - 190px)}
.tm-barra{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px}
.tm-buscar{position:relative;display:block;flex:1;min-width:220px;max-width:440px;margin:0}
.tm-buscar input{width:100%;height:44px;border:1.5px solid var(--tm-line);border-radius:12px;padding:0 12px 0 38px;font-size:16px;background:#fff;margin:0;color:var(--tm-ink)}
.tm-buscar svg{position:absolute;left:12px;top:13px;width:18px;height:18px;fill:none;stroke:var(--tm-soft);stroke-width:2}
.tm-chip{border:1.5px solid var(--tm-line);background:#fff;border-radius:999px;padding:6px 12px;font-weight:600;font-size:13.5px;min-height:38px;width:auto;margin:0;color:var(--tm-ink);box-shadow:none}
.tm-chip.on{background:var(--tm-amber);border-color:var(--tm-amber);color:#101820}
.tm-fila{flex-wrap:nowrap;overflow-x:auto;padding-bottom:2px}
.tm-fila>*{flex:none}
.tm-fila .tm-chip,.tm-fila .tm-btn{min-height:36px;padding:5px 11px;font-size:13px}
.tm-btn{border:1.5px solid var(--tm-line);background:#fff;border-radius:10px;padding:7px 12px;font-weight:600;min-height:40px;width:auto;margin:0;color:var(--tm-ink);box-shadow:none;display:inline-flex;gap:6px;align-items:center}
.tm-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2}
.tm-btn.pri{background:var(--tm-amber);border-color:var(--tm-amber)}
.tm-btn.peligro{background:#fff;border-color:var(--tm-red);color:var(--tm-red)}
.tm-ayuda{font-size:13px;color:var(--tm-soft);min-height:2.9em;margin:0 0 8px;line-height:1.45}
.tm-mini{border:0;background:none;color:#3A5A78;font-weight:600;padding:2px 0;font-size:12.5px;text-decoration:underline;width:auto;margin:0;box-shadow:none}
.tm-serv{background:#fff;border:1.5px solid var(--tm-line);border-radius:14px;margin-bottom:10px}
.tm-serv-cab{display:flex;gap:10px;align-items:baseline;padding:8px 12px 2px;flex-wrap:wrap}
.tm-serv-cab small{color:var(--tm-soft)}
.tm-serv-fila{display:flex;gap:8px;overflow-x:auto;padding:4px 12px 12px}
.tm-svc{flex:0 0 220px;border:1.5px dashed #BCD3EA;background:#F5F9FD;border-radius:12px;padding:7px 10px;font-size:13px;transition:transform .12s,background .12s}
.tm-svc b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px}
.tm-svc .t{color:#3A444C;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tm-svc .q{color:var(--tm-soft);font-size:12px;margin-top:3px}
.tm-svc.sobre{background:#E3F0FF;border:1.5px solid #3A7BD5;transform:translateY(-2px)}
.tm-tablero{display:flex;gap:12px;overflow-x:auto;padding-bottom:12px;align-items:flex-start}
.tm-col{flex:0 0 270px;background:#EBEDE6;border-radius:16px;border:2px solid transparent;display:flex;flex-direction:column;max-height:calc(100vh - 140px);transition:border-color .12s,background .12s}
.tm-col.sobre,.tm-pane.sobre{border-color:var(--tm-amber);background:var(--tm-asoft)}
.tm-col.aterrizo,.tm-pane.aterrizo{animation:tmAterriza .6s ease-out}
@keyframes tmAterriza{from{box-shadow:0 0 0 0 rgba(245,166,35,.8)}to{box-shadow:0 0 0 14px rgba(245,166,35,0)}}
.tm-cab{display:flex;gap:10px;align-items:center;padding:10px 12px 8px}
.tm-ava{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700;font-size:14px;flex:0 0 36px}
.tm-ava svg{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.tm-cab-txt{flex:1;min-width:0}.tm-cab-txt b{display:block;font-size:15px;line-height:1.2}
.tm-cab-txt small{color:var(--tm-soft);font-size:12.5px}
.tm-cuenta{font-weight:700;background:#fff;border-radius:999px;padding:2px 9px;font-size:13px}
.tm-esconder{border:0;background:none;color:var(--tm-soft);font-size:18px;line-height:1;padding:4px;width:auto;margin:0;box-shadow:none}
.tm-lista{padding:4px 10px 12px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;min-height:60px}
.tm-art{background:#fff;border:1.5px solid var(--tm-line);border-radius:12px;padding:8px 10px;display:flex;gap:10px;align-items:center;cursor:grab;user-select:none;-webkit-user-select:none;touch-action:pan-y;transition:box-shadow .12s,opacity .12s,border-color .12s}
.tm-art:hover{box-shadow:0 3px 10px rgba(16,24,32,.08)}
.tm-art.elegida{border-color:var(--tm-amber);background:#FFF8EC;box-shadow:0 0 0 2px rgba(245,166,35,.35)}
.tm-art.atenuada{opacity:.28}
.tm-art.coincide{border-color:var(--tm-amber)}
.tm-art.camino{border-style:dashed;background:#FBFBF8;cursor:default}
.tm-art.trabajando{animation:tmLatido 1s ease-in-out infinite}
.tm-art.levantada{opacity:.35}
@keyframes tmLatido{50%{opacity:.45}}
.tm-tipo{width:7px;align-self:stretch;border-radius:4px;flex:0 0 7px}
.tm-art-txt{flex:1;min-width:0}.tm-art-txt b{display:block;font-size:14px;font-weight:600;line-height:1.25}
.tm-art-txt small{color:var(--tm-soft);font-size:12px;display:block}
.tm-cant{font-weight:700;font-size:17px;white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}
.tm-cant small{font-size:11px;color:var(--tm-soft);font-weight:500;display:block}
.tm-series{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
.tm-series i{font-style:normal;font-family:ui-monospace,Menlo,monospace;font-size:10.5px;background:#EEF1F4;border-radius:5px;padding:1px 5px}
.tm-series i.hit{background:var(--tm-amber)}
.tm-vacia{color:var(--tm-soft);font-size:13px;text-align:center;padding:14px 4px;border:1.5px dashed var(--tm-line);border-radius:12px}
.tm-capa{position:fixed;inset:0;background:rgba(13,12,13,.45);display:flex;align-items:center;justify-content:center;padding:16px;z-index:9600}
.tm-dlg{background:#fff;color:var(--tm-ink);border-radius:18px;width:min(540px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:18px 20px;box-shadow:0 24px 60px rgba(0,0,0,.3)}
.tm-dlg h3{margin:0 0 2px;font-size:19px}.tm-dlg>p{margin:0 0 12px;color:var(--tm-soft);font-size:13.5px;white-space:pre-line}
.tm-it{border-top:1px solid #EEE;padding:10px 0}
.tm-it-top{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.tm-it-top>b{flex:1;font-weight:600;min-width:160px}
.tm-it-top>b small{display:block;color:var(--tm-soft);font-weight:500}
.tm-step{display:flex;align-items:center;border:1.5px solid var(--tm-line);border-radius:10px;overflow:hidden}
.tm-step button{border:0;background:#F1F3EE;width:40px;height:40px;font-size:18px;font-weight:700;margin:0;padding:0;color:var(--tm-ink);box-shadow:none}
.tm-step input{width:64px;height:40px;border:0;text-align:center;font-weight:700;font-size:16px;margin:0;padding:0;color:var(--tm-ink)}
.tm-sers{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.tm-sers label{display:flex;gap:5px;align-items:center;border:1.5px solid var(--tm-line);border-radius:8px;padding:5px 8px;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;cursor:pointer;margin:0}
.tm-sers label:has(input:checked){border-color:var(--tm-amber);background:var(--tm-asoft)}
.tm-sers input{width:auto;margin:0}
.tm-op{display:flex;gap:9px;align-items:flex-start;border:1.5px solid var(--tm-line);border-radius:12px;padding:10px 12px;margin-top:8px;cursor:pointer}
.tm-op:has(input:checked){border-color:var(--tm-amber);background:var(--tm-asoft)}
.tm-op input{width:auto;margin:3px 0 0}
.tm-op small{display:block;color:var(--tm-soft)}
.tm-dlg label.tm-l{display:block;font-weight:600;font-size:13px;margin:14px 0 4px}
.tm-dlg select,.tm-dlg .tm-inp{width:100%;height:44px;border:1.5px solid var(--tm-line);border-radius:10px;padding:0 10px;font-size:16px;background:#fff;margin:0;color:var(--tm-ink)}
.tm-err{color:var(--tm-red);font-size:13px;min-height:1.2em;margin:8px 0 0}
.tm-bot{display:flex;gap:8px;justify-content:flex-end;margin-top:14px;flex-wrap:wrap}
.tm-vuelo{position:fixed;left:0;top:0;z-index:9700;pointer-events:none;background:#fff;border:1.5px solid var(--tm-amber,#F5A623);border-radius:10px;padding:5px 9px;font-weight:600;font-size:13px;box-shadow:0 8px 20px rgba(0,0,0,.25);white-space:nowrap;color:#101820}
.tm-espera,.tm-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:9700;background:#101820;color:#fff;border-radius:14px;padding:10px 14px;font-weight:600;display:flex;gap:12px;align-items:center;box-shadow:0 10px 26px rgba(0,0,0,.3);max-width:calc(100vw - 24px);font-size:14px}
.tm-espera i{width:14px;height:14px;border-radius:50%;border:2.5px solid rgba(245,166,35,.35);border-top-color:#F5A623;animation:tmGira .7s linear infinite;flex:none}
@keyframes tmGira{to{transform:rotate(360deg)}}
.tm-toast span{flex:1}.tm-toast button{flex:none;background:#F5A623;border:0;border-radius:8px;padding:7px 12px;font-weight:700;color:#101820;width:auto;margin:0}
.tm-cajon{position:fixed;top:0;right:0;bottom:0;width:min(440px,100vw);background:#fff;color:#101820;z-index:9650;box-shadow:-12px 0 30px rgba(0,0,0,.18);padding:16px;overflow:auto;transform:translateX(105%);transition:transform .2s}
.tm-cajon.ver{transform:none}
.tm-cajon h3{margin:0 0 10px;display:flex;justify-content:space-between;align-items:center;gap:8px}
.tm-cajon h4{margin:14px 0 6px;font-size:13px;color:#6B7680}
.tm-mov{border:1px solid #E4E6E0;border-radius:10px;padding:8px 10px;margin-bottom:7px;font-size:13.5px;display:flex;gap:10px;align-items:flex-start}
.tm-mov>div{flex:1;min-width:0}.tm-mov small{color:#6B7680;display:block}
.tm-mov.deshecho{opacity:.5}
.tm-dual{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;padding-top:14px;position:relative}
.tm-pane{display:flex;flex-direction:column;background:#EBEDE6;border-radius:14px;border:2px solid transparent;min-height:0;height:calc(100vh - 230px);min-height:380px}
.tm-pane-cab{display:flex;gap:7px;align-items:center;border:0;background:none;padding:8px;text-align:left;width:100%;min-height:48px;margin:0;color:var(--tm-ink);box-shadow:none}
.tm-pane-cab .tm-ava{width:30px;height:30px;flex-basis:30px;font-size:11px}.tm-pane-cab .tm-ava svg{width:16px;height:16px}
.tm-pane-cab>span:not(.tm-ava){flex:1;min-width:0}.tm-pane-cab b{display:block;font-size:13.5px;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tm-pane-cab small{color:var(--tm-soft);font-size:11.5px}
.tm-pane-cab i{font-style:normal;color:var(--tm-soft)}
.tm-pane .tm-lista{flex:1;padding:2px 6px 16px;gap:6px;min-height:0}
.tm-pane .tm-art{padding:7px 7px 7px 6px;gap:6px;border-radius:10px}
.tm-pane .tm-tipo{width:5px;flex-basis:5px}
.tm-pane .tm-art-txt b{font-size:12.5px;line-height:1.2}
.tm-pane .tm-art-txt small{font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tm-pane .tm-cant{font-size:15px}.tm-pane .tm-cant small{display:none}
.tm-pane .tm-series{display:none}
.tm-cambiar{position:absolute;left:50%;top:-6px;transform:translateX(-50%);width:32px;height:32px;border-radius:50%;border:1.5px solid var(--tm-line);background:#fff;font-size:14px;z-index:2;padding:0;margin:0;color:var(--tm-ink);box-shadow:0 2px 6px rgba(0,0,0,.08)}
.tm-hoja{position:fixed;left:0;right:0;bottom:0;background:#fff;color:#101820;border-radius:22px 22px 0 0;padding:16px 16px 22px;box-shadow:0 -12px 30px rgba(0,0,0,.25);z-index:9650;max-height:80vh;overflow:auto}
.tm-hoja h3{margin:0 0 10px;font-size:17px}
.tm-destinos{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.tm-dest{border:1.5px solid var(--tm-line,#DADDD5);background:#fff;border-radius:14px;padding:10px 6px;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12.5px;font-weight:600;text-align:center;min-height:84px;width:auto;margin:0;color:#101820;box-shadow:none}
.tm-dest.sobre{border-color:#F5A623;background:#FFF4DE}
.tm-dock{position:fixed;left:0;right:0;bottom:0;background:rgba(16,24,32,.94);padding:8px 10px 14px;z-index:9650;border-radius:18px 18px 0 0}
.tm-dock p{color:#fff;margin:0 0 8px;font-size:13px;text-align:center}
.tm-dock .tm-destinos{display:flex;gap:8px;overflow-x:auto}
.tm-dock .tm-dest{flex:0 0 84px;min-height:70px;padding:8px 4px;background:#1C2A35;border-color:#2E3F4C;color:#fff;font-size:11.5px;line-height:1.2}
.tm-dock .tm-dest .tm-ava{width:28px;height:28px;flex-basis:28px;font-size:11px}.tm-dock .tm-dest .tm-ava svg{width:15px;height:15px}
.tm-dock .tm-dest.sobre{background:#F5A623;color:#101820;border-color:#F5A623}
.tm-fantasma{position:fixed;z-index:9700;pointer-events:none;background:#fff;color:#101820;border:2px solid #F5A623;border-radius:12px;padding:6px 10px;font-weight:600;font-size:13px;box-shadow:0 12px 26px rgba(0,0,0,.3);transform:translate(-50%,-120%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.tm-col.aterrizo,.tm-pane.aterrizo,.tm-art.trabajando,.tm-espera i{animation:none}.tm-vuelo{display:none}}
`;
    document.head.appendChild(st);
  }

  function montar(cont, host) {
    ponerCss();
    const H = host || {};
    const avisar = (t, tipo) => (H.avisar ? H.avisar(t, tipo) : toast(t));
    let datos = null, servicios = [], clientes = [];
    let elegidas = new Set(), filtro = "", tipoF = "", modo = "pc", celA = "dep", celB = "", hover = null;
    let sesion = [], ocultas = [], servAbierto = true, cargando = null, destruido = false;
    try { ocultas = JSON.parse(localStorage.getItem("tmOcultas") || "[]") || []; } catch (e) { ocultas = []; }
    try { const p = JSON.parse(localStorage.getItem("tmCel") || "{}"); if (p.a) celA = p.a; if (p.b) celB = p.b; } catch (e) { /* nada */ }
    cont.classList.add("tm");

    // ---------- Datos ----------
    const arts = () => ((datos && datos.catalogo && datos.catalogo.articulos) || {});
    const sal = () => ((datos && datos.saldos) || {});
    const controlable = (c) => { const a = arts()[c]; return !!a && !/^(sim|herramienta|no)$/.test(a.tipo); };
    const esMetros = (c) => /metro/.test((arts()[c] || {}).medida || "");
    const nombreCorto = (k) => (k === "dep" ? "Depósito" : k === "dcm" ? "Depósito de comodatos" : k === "gar" ? "Garantía" : String(k).replace(/^(tec|veh|cli|com):/, ""));
    const seriesDe = (u, c) => Object.entries(sal().unidades || {}).filter(([, x]) => x && x.u === u && x.c === c).map(([t]) => t).sort();
    function lugares() {
      const s = sal(), ks = new Set(Object.keys(s.ubic || {}).filter((k) => Object.values(s.ubic[k] || {}).some((n) => n > 0)));
      (s.vehiculos || []).forEach((v) => ks.add("veh:" + v));
      Object.keys(s.stockInicialTec || {}).forEach((k) => ks.add(/^tec:/.test(k) ? k : "tec:" + k));
      (s.envios || []).forEach((e) => { if (/^tec:/.test(e.a)) ks.add(e.a); if (/^tec:/.test(e.de)) ks.add(e.de); });
      const veh = [...ks].filter((k) => /^veh:/.test(k)).sort(), tec = [...ks].filter((k) => /^tec:/.test(k)).sort((a, b) => a.localeCompare(b, "es"));
      const lista = [{ k: "dep", n: "Depósito", sub: "Nuevos", ic: "caja", col: "#101820" }, { k: "dcm", n: "Depósito de comodatos", sub: "Usados o reparados", ic: "ciclo", col: "#17A2A0" }]
        .concat(veh.map((k, i) => ({ k, n: k.slice(4), sub: "Camioneta", ic: "auto", col: i % 2 ? "#8A9BA8" : "#5C7A8A" })))
        .concat(tec.map((k, i) => ({ k, n: k.slice(4), sub: "", col: COLOR_TEC[i % COLOR_TEC.length] })))
        .concat([{ k: "gar", n: "Garantía", sub: "Fallados", ic: "llave", col: "#C0392B" }]);
      return lista;
    }
    const lug = (k) => lugares().find((l) => l.k === k) || { k, n: nombreCorto(k), col: "#5C7A8A" };
    const ava = (l) => `<span class="tm-ava" style="background:${l.col}">${l.ic ? ICON[l.ic] : esc(l.n.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase())}</span>`;
    function articulosDe(k) {
      const caja = (sal().ubic || {})[k] || {};
      return Object.entries(caja).filter(([c, n]) => n > 0 && controlable(c) && (!tipoF || (tipoF === "unidad" ? arts()[c].tipo === "unidad" : arts()[c].tipo !== "unidad")))
        .sort((a, b) => String(arts()[a[0]].d).localeCompare(String(arts()[b[0]].d), "es"));
    }
    const envios = () => (Array.isArray(sal().envios) ? sal().envios : []);
    function coincide(u, c) {
      const f = norm(filtro); if (!f) return true;
      const a = arts()[c] || {};
      return norm(a.d).includes(f) || norm(c).includes(f) || (a.alias || []).some((x) => norm(x).includes(f)) || seriesDe(u, c).some((t) => norm(t).includes(f));
    }

    async function cargar() {
      cargando = (async () => {
        const d = await H.api("GET", "");
        if (!d || !d.saldos) throw new Error("No llegó el stock");
        datos = { catalogo: d.catalogo || { articulos: {} }, saldos: d.saldos || {} };
      })();
      try { await cargando; } finally { cargando = null; }
    }
    async function iniciar() {
      cont.innerHTML = '<p class="tm-ayuda">Cargando el stock…</p>';
      try { await cargar(); } catch (e) { cont.innerHTML = `<p class="tm-ayuda" style="color:#B3261E">No se pudo cargar el stock: ${esc(e.message)}</p>`; return; }
      if (!celB || !lugares().some((l) => l.k === celB)) celB = (lugares().find((l) => /^tec:/.test(l.k)) || { k: "dcm" }).k;
      render();
      if (H.servicios) H.servicios().then((s) => { servicios = Array.isArray(s) ? s : []; if (!destruido) render(); }).catch(() => {});
      if (H.clientes) H.clientes().then((c) => { clientes = Array.isArray(c) ? c : []; }).catch(() => {});
    }

    // ---------- Pintar ----------
    const anchoCel = () => (cont.clientWidth || window.innerWidth) < 760;
    function tarjeta(u, c, n) {
      const a = arts()[c], ser = a.tipo === "unidad" ? seriesDe(u, c) : [], f = norm(filtro);
      const hits = f ? ser.filter((t) => norm(t).includes(f)) : [];
      const vis = [...new Set([...hits, ...ser])].slice(0, 4);
      const cls = ["tm-art", elegidas.has(u + "|" + c) ? "elegida" : "", f && coincide(u, c) ? "coincide" : "", f && !coincide(u, c) ? "atenuada" : ""].join(" ");
      const sub = hits.length && modo === "cel" ? hits[0] : `${c}${ser.length ? ` · ${ser.length} con N° de serie` : ""}`;
      return `<div class="${cls}" draggable="${modo === "pc"}" data-u="${esc(u)}" data-c="${esc(c)}" tabindex="0"><span class="tm-tipo" style="background:${a.tipo === "unidad" ? "#3A5A78" : "#C9932E"}"></span><div class="tm-art-txt"><b>${esc(a.d)}</b><small>${esc(sub)}</small>${vis.length ? `<div class="tm-series">${vis.map((t) => `<i class="${hits.includes(t) ? "hit" : ""}">${esc(t)}</i>`).join("")}${ser.length > vis.length ? `<i>+${ser.length - vis.length}</i>` : ""}</div>` : ""}</div><div class="tm-cant">${esc(fmt(n))}${esMetros(c) ? " m" : ""}<small>${esMetros(c) ? "metros" : n === 1 ? "unidad" : "unidades"}</small></div></div>`;
    }
    function tarjetasCamino(k) {
      return envios().filter((e) => e.a === k || (k === "dep" && e.a === "dep")).map((e) => {
        const dev = e.a === "dep";
        return e.items.map((x) => `<div class="tm-art camino"><span class="tm-tipo" style="background:#AAB3BA"></span><div class="tm-art-txt"><b>${esc((arts()[x.c] || {}).d || x.c)}</b><small>${dev ? `Devuelve ${esc(nombreCorto(e.de))}: falta recibirlo` : `En camino desde ${esc(nombreCorto(e.de))}: falta que confirme «Recibí»`}</small><button type="button" class="tm-mini" data-envio="${esc(e.id)}" data-dev="${dev ? 1 : ""}">${dev ? "Recibir" : "Cancelar el envío"}</button></div><div class="tm-cant">${esc(fmt(x.cant))}</div></div>`).join("");
      }).join("");
    }
    function columna(l) {
      const lista = articulosDe(l.k), uni = lista.filter(([c]) => !esMetros(c)).reduce((t, [, n]) => t + n, 0);
      return `<section class="tm-col" data-k="${esc(l.k)}"><div class="tm-cab">${ava(l)}<div class="tm-cab-txt"><b>${esc(l.n)}</b><small>${esc([l.sub, `${lista.length} artículo${lista.length === 1 ? "" : "s"} · ${fmt(uni)} u.`].filter(Boolean).join(" · "))}</small></div><button type="button" class="tm-esconder" data-esconder="${esc(l.k)}" title="Esconder esta columna" aria-label="Esconder ${esc(l.n)}">×</button></div>
        <div class="tm-lista">${tarjetasCamino(l.k)}${lista.length ? lista.map(([c, n]) => tarjeta(l.k, c, n)).join("") : '<div class="tm-vacia">Sin material.<br>Arrastrá algo acá.</div>'}</div></section>`;
    }
    const AYUDA = "Arrastrá un artículo a otra columna para pasarlo. Ctrl + clic para elegir varios. Lo que va a un técnico queda «en camino» hasta que confirma «Recibí» (o se lo das en mano con su clave). Buscá o escaneá un N° de serie para encontrarlo.";
    function ayudaTxt() { return elegidas.size ? `<b>${elegidas.size}</b> elegido${elegidas.size > 1 ? "s" : ""}: arrastrá cualquiera para moverlos juntos · <button type="button" class="tm-mini" data-soltar>soltar</button>` : AYUDA; }
    function barra() {
      const esc2 = ocultas.filter((k) => lugares().some((l) => l.k === k));
      const cel = modo === "cel";
      return `<div class="tm-barra"><label class="tm-buscar">${ICON.lupa}<input type="search" data-buscar placeholder="${cel ? "Buscar o N° de serie" : "Buscar artículo, código o N° de serie"}" value="${esc(filtro)}" aria-label="Buscar" enterkeyhint="search"></label>
        ${H.escanear ? `<button type="button" class="tm-btn" data-escanear aria-label="Escanear">${ICON.scan}${cel ? "" : "Escanear"}</button>` : ""}${cel ? '</div><div class="tm-barra tm-fila">' : ""}
        ${[["", "Todo"], ["unidad", "Equipos"], ["cantidad", "Varios"]].map(([k, t]) => `<button type="button" class="tm-chip ${tipoF === k ? "on" : ""}" data-tipo="${k}">${t}</button>`).join("")}
        <button type="button" class="tm-btn" data-vuelve>Vuelve de un cliente</button>
        <button type="button" class="tm-btn" data-hoy>Movimientos de hoy</button>
        ${cel ? "" : `<button type="button" class="tm-btn" data-full>${cont.classList.contains("tm-full") ? "Salir de pantalla completa" : "Pantalla completa"}</button>`}
        ${modo === "pc" && esc2.length ? `<button type="button" class="tm-btn" data-mostrar>Mostrar ${esc2.length} columna${esc2.length > 1 ? "s" : ""} escondida${esc2.length > 1 ? "s" : ""}</button>` : ""}</div>`;
    }
    function franjaServicios() {
      if (!servicios.length) return "";
      return `<div class="tm-serv"><div class="tm-serv-cab"><b>Servicios de hoy</b><small>Soltá material sobre un servicio: va al técnico que lo tiene agendado y queda anotado a ese servicio.</small><button type="button" class="tm-mini" data-serv>${servAbierto ? "Esconder" : "Mostrar"}</button></div>${servAbierto ? `<div class="tm-serv-fila">${servicios.map((s, i) => `<div class="tm-svc" data-sv="${i}"><b>${esc(s.cliente)}</b>${s.tarea ? `<div class="t">${esc(s.tarea)}</div>` : ""}<div class="q">${esc([s.numero ? "N° " + s.numero : "", s.hora, s.tecnico ? "va " + s.tecnico : "sin técnico"].filter(Boolean).join(" · "))}</div></div>`).join("")}</div>` : ""}</div>`;
    }
    function render() {
      if (destruido || !datos) return;
      modo = anchoCel() ? "cel" : "pc";
      const foco = document.activeElement && document.activeElement.matches && document.activeElement.matches("[data-buscar]");
      if (modo === "pc") {
        const pos = {}; cont.querySelectorAll(".tm-col").forEach((c) => (pos[c.dataset.k] = c.querySelector(".tm-lista").scrollTop));
        const tb = cont.querySelector(".tm-tablero"), sx = tb ? tb.scrollLeft : 0;
        const cols = lugares().filter((l) => !ocultas.includes(l.k));
        cont.innerHTML = barra() + `<p class="tm-ayuda">${ayudaTxt()}</p>` + franjaServicios() + `<div class="tm-tablero">${cols.map(columna).join("")}</div>`;
        cont.querySelectorAll(".tm-col").forEach((c) => { if (pos[c.dataset.k]) c.querySelector(".tm-lista").scrollTop = pos[c.dataset.k]; });
        const tb2 = cont.querySelector(".tm-tablero"); if (tb2) tb2.scrollLeft = sx;
        engancharPC();
      } else {
        const ks = lugares().map((l) => l.k);
        if (!ks.includes(celA)) celA = "dep";
        if (!ks.includes(celB) || celB === celA) celB = ks.find((k) => k !== celA && /^tec:/.test(k)) || ks.find((k) => k !== celA);
        const pos = {}; cont.querySelectorAll(".tm-pane").forEach((c) => (pos[c.dataset.k] = c.querySelector(".tm-lista").scrollTop));
        cont.innerHTML = barra() + `<p class="tm-ayuda" style="min-height:0">${elegidas.size ? ayudaTxt() : "Arrastrá de costado de una columna a la otra. Tocá el título para cambiar de lugar."}</p><div class="tm-dual">${pane(celA, "A")}<button type="button" class="tm-cambiar" data-cambiar aria-label="Dar vuelta las columnas" title="Dar vuelta">⇄</button>${pane(celB, "B")}</div>`;
        cont.querySelectorAll(".tm-pane").forEach((c) => { if (pos[c.dataset.k]) c.querySelector(".tm-lista").scrollTop = pos[c.dataset.k]; });
        engancharCel();
      }
      engancharComun();
      if (foco) { const b = cont.querySelector("[data-buscar]"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }
    }
    function pane(k, lado) {
      const l = lug(k), lista = articulosDe(k);
      return `<section class="tm-pane" data-k="${esc(k)}"><button type="button" class="tm-pane-cab" data-lado="${lado}" aria-label="Cambiar de lugar">${ava(l)}<span><b>${esc(l.n.replace("Depósito de comodatos", "Comodatos"))}</b><small>${lista.length} artículos</small></span><i aria-hidden="true">▾</i></button>
        <div class="tm-lista">${tarjetasCamino(k)}${lista.length ? lista.map(([c, n]) => tarjeta(k, c, n)).join("") : '<div class="tm-vacia">Vacío.<br>Arrastrá algo acá.</div>'}</div></section>`;
    }
    function engancharComun() {
      const b = cont.querySelector("[data-buscar]");
      if (b) {
        b.addEventListener("input", () => { filtro = b.value; render(); const p = cont.querySelector(".tm-art.coincide"); if (p) p.scrollIntoView({ block: "nearest", inline: "nearest" }); });
        b.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); const r = buscarCodigo(b.value); if (!r.ok) avisar(r.texto, "err"); } });
      }
      cont.querySelectorAll("[data-tipo]").forEach((x) => x.addEventListener("click", () => { tipoF = x.dataset.tipo; render(); }));
      const q = (s) => cont.querySelector(s);
      if (q("[data-hoy]")) q("[data-hoy]").addEventListener("click", abrirHoy);
      if (q("[data-full]")) q("[data-full]").addEventListener("click", () => { cont.classList.toggle("tm-full"); render(); });
      if (q("[data-vuelve]")) q("[data-vuelve]").addEventListener("click", () => vuelveDeCliente());
      if (q("[data-soltar]")) q("[data-soltar]").addEventListener("click", () => { elegidas.clear(); render(); });
      if (q("[data-serv]")) q("[data-serv]").addEventListener("click", () => { servAbierto = !servAbierto; render(); });
      if (q("[data-escanear]")) q("[data-escanear]").addEventListener("click", () => H.escanear((cod) => buscarCodigo(cod)));
      if (q("[data-mostrar]")) q("[data-mostrar]").addEventListener("click", () => { ocultas = []; guardarOcultas(); render(); });
      cont.querySelectorAll("[data-esconder]").forEach((x) => x.addEventListener("click", () => { ocultas.push(x.dataset.esconder); guardarOcultas(); render(); }));
      cont.querySelectorAll("[data-envio]").forEach((x) => x.addEventListener("click", () => (x.dataset.dev ? recibirDevolucion(x.dataset.envio) : cancelarEnvio(x.dataset.envio))));
    }
    const guardarOcultas = () => { try { localStorage.setItem("tmOcultas", JSON.stringify(ocultas)); } catch (e) { /* nada */ } };
    // Un código escrito o escaneado: N° de serie → su tarjeta (elegida); etiqueta o código de artículo → filtra.
    function buscarCodigo(texto) {
      const t = String(texto || "").trim();
      if (!t || !datos) return { ok: false, texto: "Escribí o escaneá un código" };
      const r = SU.interpretarCodigo ? SU.interpretarCodigo(t, datos.catalogo, datos.saldos, "") : { tipo: "desconocido" };
      if (r.tipo === "unidad" && !r.nuevo && r.ubic) {
        if (!controlable(r.c)) return { ok: false, texto: `${(arts()[r.c] || {}).d || r.c} no se maneja en este tablero` };
        if (!lugares().some((l) => l.k === r.ubic)) return { ok: false, texto: `${r.tracking}: está en ${SU.nombreUbicacion ? SU.nombreUbicacion(r.ubic) : r.ubic}` };
        filtro = r.tracking; ocultas = ocultas.filter((k) => k !== r.ubic);
        elegidas = new Set([r.ubic + "|" + r.c]);
        if (modo === "cel" && celA !== r.ubic && celB !== r.ubic) celA = r.ubic;
        render();
        const el = cont.querySelector(`.tm-art[data-u="${CSS.escape(r.ubic)}"][data-c="${CSS.escape(r.c)}"]`); if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
        return { ok: true, texto: `${(arts()[r.c] || {}).d}: está en ${nombreCorto(r.ubic)}`, cerrar: true };
      }
      if (r.tipo === "articulo" && r.c) { filtro = (arts()[r.c] || {}).d || r.c; render(); return { ok: true, texto: `${filtro}`, cerrar: true }; }
      filtro = t; render();
      return cont.querySelector(".tm-art.coincide") ? { ok: true, texto: t, cerrar: true } : { ok: false, texto: `No encontré «${t}» en el stock` };
    }

    // ---------- PC: arrastrar y soltar ----------
    let arrastre = null;
    function marcarElegidas() {
      cont.querySelectorAll(".tm-art[data-u]").forEach((x) => x.classList.toggle("elegida", elegidas.has(x.dataset.u + "|" + x.dataset.c)));
      const a = cont.querySelector(".tm-ayuda"); if (a) { a.innerHTML = modo === "pc" || elegidas.size ? ayudaTxt() : a.innerHTML; const s = a.querySelector("[data-soltar]"); if (s) s.addEventListener("click", () => { elegidas.clear(); render(); }); }
    }
    function engancharPC() {
      cont.querySelectorAll('.tm-art[draggable="true"]').forEach((el) => {
        const id = el.dataset.u + "|" + el.dataset.c;
        el.addEventListener("click", (ev) => {
          if (ev.ctrlKey || ev.metaKey || elegidas.size) { if (elegidas.has(id)) elegidas.delete(id); else elegidas.add(id); }
          else { if (elegidas.has(id)) elegidas.delete(id); else { elegidas.clear(); elegidas.add(id); } }
          marcarElegidas();
        });
        el.addEventListener("dragstart", (ev) => {
          const grupo = elegidas.has(id) ? [...elegidas] : [id];
          arrastre = grupo.map((g) => { const i = g.indexOf("|"); return { u: g.slice(0, i), c: g.slice(i + 1) }; });
          ev.dataTransfer.setData("text/plain", grupo.join(",")); ev.dataTransfer.effectAllowed = "move";
        });
        el.addEventListener("dragend", () => { arrastre = null; cont.querySelectorAll(".sobre").forEach((x) => x.classList.remove("sobre")); });
      });
      cont.querySelectorAll(".tm-col").forEach((col) => {
        col.addEventListener("mouseenter", () => (hover = col.dataset.k));
        col.addEventListener("dragover", (ev) => { if (!arrastre || arrastre.every((x) => x.u === col.dataset.k)) return; ev.preventDefault(); col.classList.add("sobre"); });
        col.addEventListener("dragleave", (ev) => { if (!col.contains(ev.relatedTarget)) col.classList.remove("sobre"); });
        col.addEventListener("drop", (ev) => { ev.preventDefault(); col.classList.remove("sobre"); if (arrastre) dialogo(arrastre.filter((x) => x.u !== col.dataset.k), col.dataset.k, { el: col.querySelector(".tm-cab") }); });
      });
      cont.querySelectorAll(".tm-svc").forEach((sv) => {
        sv.addEventListener("dragover", (ev) => { if (!arrastre) return; ev.preventDefault(); sv.classList.add("sobre"); });
        sv.addEventListener("dragleave", () => sv.classList.remove("sobre"));
        sv.addEventListener("drop", (ev) => { ev.preventDefault(); sv.classList.remove("sobre"); if (arrastre) alServicio(arrastre, servicios[Number(sv.dataset.sv)], sv); });
      });
    }
    function tecnicoDelServicio(s) {
      const n = norm(s && s.tecnico);
      if (!n) return "";
      const tecs = lugares().filter((l) => /^tec:/.test(l.k));
      const exacto = tecs.find((l) => norm(l.n) === n) || tecs.find((l) => norm(l.n).startsWith(n) || n.startsWith(norm(l.n))) || tecs.find((l) => norm(l.n).split(" ")[0] === n.split(" ")[0]);
      return exacto ? exacto.k : "tec:" + s.tecnico;
    }
    function alServicio(items, s, el) {
      const k = tecnicoDelServicio(s);
      if (!k) return avisar("Ese servicio no tiene técnico agendado: arrastralo a la columna del técnico.", "err");
      dialogo(items.filter((x) => x.u !== k), k, { el, servicio: s });
    }

    // ---------- Celular: dos columnas enfrentadas ----------
    function engancharCel() {
      cont.querySelectorAll(".tm-pane-cab").forEach((b) => b.addEventListener("click", () => elegirLugar(b.dataset.lado)));
      const cb = cont.querySelector("[data-cambiar]"); if (cb) cb.addEventListener("click", () => { [celA, celB] = [celB, celA]; guardarCel(); render(); });
      cont.querySelectorAll(".tm-pane .tm-art[data-u]").forEach(engancharToque);
    }
    const guardarCel = () => { try { localStorage.setItem("tmCel", JSON.stringify({ a: celA, b: celB })); } catch (e) { /* nada */ } };
    function elegirLugar(lado) {
      const actual = lado === "A" ? celA : celB, otro = lado === "A" ? celB : celA;
      const h = document.createElement("div"); h.className = "tm-hoja tm";
      h.innerHTML = `<h3>¿Qué lugar ves a la ${lado === "A" ? "izquierda" : "derecha"}?</h3><div class="tm-destinos">${lugares().map((x) => `<button type="button" class="tm-dest ${x.k === actual ? "sobre" : ""}" data-k="${esc(x.k)}">${ava(x)}${esc(x.n.replace("Depósito de comodatos", "Comodatos"))}${x.k === otro ? '<small style="color:#6B7680;font-weight:500">en la otra</small>' : ""}</button>`).join("")}</div>`;
      document.body.appendChild(h);
      const cerrar = () => { h.remove(); document.removeEventListener("pointerdown", fuera, true); };
      const fuera = (ev) => { if (!h.contains(ev.target)) cerrar(); };
      setTimeout(() => document.addEventListener("pointerdown", fuera, true), 0);
      h.querySelectorAll(".tm-dest").forEach((b) => b.addEventListener("click", () => {
        const k = b.dataset.k;
        if (k === otro) [celA, celB] = [celB, celA]; else if (lado === "A") celA = k; else celB = k;
        elegidas.clear(); guardarCel(); cerrar(); render();
      }));
    }
    // Tocar = elegir. Arrastrar de costado (o mantener apretado) = mover; para arriba o abajo = desplazar la lista.
    function engancharToque(el) {
      const id = el.dataset.u + "|" + el.dataset.c;
      let timer = null, x0 = 0, y0 = 0;
      const fin = () => { clearTimeout(timer); timer = null; };
      el.addEventListener("pointerdown", (ev) => {
        if (ev.button > 0) return;
        x0 = ev.clientX; y0 = ev.clientY;
        timer = setTimeout(() => { timer = null; levantar(el, id, x0, y0); }, 320);
      });
      el.addEventListener("pointermove", (ev) => {
        if (!timer) return;
        const dx = ev.clientX - x0, dy = ev.clientY - y0;
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { fin(); levantar(el, id, ev.clientX, ev.clientY); } else if (Math.abs(dy) > 8) fin();
      });
      el.addEventListener("pointerup", () => { if (timer) { fin(); if (elegidas.has(id)) elegidas.delete(id); else elegidas.add(id); marcarElegidas(); } });
      el.addEventListener("pointercancel", fin);
      el.addEventListener("contextmenu", (ev) => ev.preventDefault());
    }
    function levantar(el, id, cx, cy) {
      if (!elegidas.has(id)) { elegidas.clear(); elegidas.add(id); }
      marcarElegidas();
      document.querySelectorAll(".tm-toast").forEach((t) => t.remove());
      const grupo = [...elegidas].map((g) => { const i = g.indexOf("|"); return { u: g.slice(0, i), c: g.slice(i + 1) }; }), desde = el.dataset.u;
      if (navigator.vibrate) try { navigator.vibrate(20); } catch (e) { /* nada */ }
      el.classList.add("levantada");
      const g = document.createElement("div"); g.className = "tm-fantasma";
      g.textContent = grupo.length === 1 ? (arts()[grupo[0].c] || {}).d || grupo[0].c : `${grupo.length} artículos`;
      document.body.appendChild(g);
      const otros = lugares().filter((x) => x.k !== celA && x.k !== celB);
      const dock = document.createElement("div"); dock.className = "tm-dock tm";
      dock.innerHTML = `<p>…o soltalo en otro lugar</p><div class="tm-destinos">${otros.map((x) => `<button type="button" class="tm-dest" data-k="${esc(x.k)}">${ava(x)}${esc(x.n.replace("Depósito de comodatos", "Comodatos"))}</button>`).join("")}</div>`;
      document.body.appendChild(dock);
      let sobre = null;
      const mov = (ev) => {
        if (ev.cancelable) ev.preventDefault();
        g.style.left = ev.clientX + "px"; g.style.top = ev.clientY + "px";
        const t = document.elementFromPoint(ev.clientX, ev.clientY), d = t && (t.closest(".tm-dock .tm-dest") || t.closest(".tm-pane"));
        const valido = d && d.dataset.k !== desde ? d : null;
        if (sobre && sobre !== valido) sobre.classList.remove("sobre");
        sobre = valido; if (sobre) sobre.classList.add("sobre");
      };
      const soltar = () => {
        document.removeEventListener("pointermove", mov); document.removeEventListener("pointerup", soltar); document.removeEventListener("pointercancel", soltar);
        g.remove(); dock.remove(); el.classList.remove("levantada");
        if (sobre) { const k = sobre.dataset.k, elD = sobre.matches(".tm-pane") ? sobre.querySelector(".tm-pane-cab") : null; sobre.classList.remove("sobre"); dialogo(grupo.filter((x) => x.u !== k), k, { el: elD }); }
      };
      document.addEventListener("pointermove", mov, { passive: false }); document.addEventListener("pointerup", soltar); document.addEventListener("pointercancel", soltar);
      mov({ clientX: cx, clientY: cy });
    }

    // ---------- Diálogo: cuánto, qué N° de serie y cómo se entrega ----------
    function capaDialogo(html) {
      const capa = document.createElement("div"); capa.className = "tm-capa tm";
      capa.innerHTML = `<div class="tm-dlg" role="dialog" aria-modal="true">${html}</div>`;
      document.body.appendChild(capa);
      const cerrar = () => capa.remove();
      capa.addEventListener("click", (ev) => { if (ev.target === capa) cerrar(); });
      capa.addEventListener("keydown", (ev) => { if (ev.key === "Escape") cerrar(); });
      return { capa, cerrar, q: (s) => capa.querySelector(s) };
    }
    function dialogo(items, destino, op = {}) {
      items = items.filter((x) => ((sal().ubic || {})[x.u] || {})[x.c] > 0);
      if (!items.length || !destino) return;
      const tec = /^tec:/.test(destino) && destino !== `tec:${H.quien}`, d = lug(destino);
      const servs = servicios.filter((s) => tecnicoDelServicio(s) === destino);
      const filas = items.map((x, i) => {
        const a = arts()[x.c], hay = (sal().ubic[x.u] || {})[x.c] || 0, ser = a.tipo === "unidad" ? seriesDe(x.u, x.c) : [], sinN = red(hay - ser.length);
        const paso = (cuanto, max) => `<div class="tm-step"><button type="button" data-d="-1" aria-label="Menos">−</button><input type="number" inputmode="decimal" min="0" max="${max}" step="any" value="${cuanto}" aria-label="Cantidad"><button type="button" data-d="1" aria-label="Más">+</button></div><button type="button" class="tm-mini" data-todo="${max}">Todo</button>`;
        return `<div class="tm-it" data-i="${i}"><div class="tm-it-top"><b>${esc(a.d)}<small>De ${esc(nombreCorto(x.u))} · hay ${esc(fmt(hay))}${esMetros(x.c) ? " m" : ""}</small></b>${!ser.length ? paso(Math.min(hay, esMetros(x.c) ? hay : 1), hay) : ""}</div>
          ${ser.length ? `<div class="tm-sers">${ser.map((t) => `<label><input type="checkbox" value="${esc(t)}" ${t === x.serie || (!x.serie && t === ser[0]) ? "checked" : ""}>${esc(t)}</label>`).join("")}</div>${sinN > 0 ? `<div class="tm-it-top" style="margin-top:8px"><b><small>Además, sin N° de serie (hay ${esc(fmt(sinN))})</small></b>${paso(0, sinN)}</div>` : ""}` : ""}</div>`;
      }).join("");
      const { capa, cerrar, q } = capaDialogo(`<h3>${esc(op.titulo || "Pasar a " + d.n)}</h3><p>${op.servicio ? `Para el servicio ${esc([op.servicio.numero ? "N° " + op.servicio.numero : "", op.servicio.cliente].filter(Boolean).join(" · "))}` : items.length === 1 ? "Elegí cuánto pasás." : `${items.length} artículos: elegí cuánto de cada uno.`}</p>${filas}
        ${tec ? `<label class="tm-op"><input type="radio" name="tmComo" value="app" checked><span><b>Que confirme «Recibí» en su APP</b><small>Queda en camino hasta que lo confirma. Le llega un aviso.</small></span></label><label class="tm-op"><input type="radio" name="tmComo" value="mano"><span><b>Se lo doy en mano</b><small>Pone su clave y queda recibido en el momento.</small></span></label><input type="password" class="tm-inp" data-clave placeholder="Clave de ${esc(d.n)}" autocomplete="off" style="display:none;margin-top:8px">` : ""}
        ${/^(tec|veh):/.test(destino) && !op.servicio && servs.length ? `<label class="tm-l">Para un servicio (opcional)</label><select data-servicio><option value="">Sin servicio</option>${servs.map((s, i) => `<option value="${i}">${esc([s.numero ? "N° " + s.numero : "", s.cliente].filter(Boolean).join(" · "))}</option>`).join("")}</select>` : ""}
        <label class="tm-l">Motivo (opcional)</label><input type="text" class="tm-inp" data-motivo maxlength="200" placeholder="Ej.: reposición">
        <p class="tm-err" data-err></p>
        <div class="tm-bot"><button type="button" class="tm-btn" data-no>Cancelar</button><button type="button" class="tm-btn pri" data-si>Pasar a ${esc(d.n.split(" ")[0])}</button></div>`);
      capa.querySelectorAll(".tm-step").forEach((stp) => {
        const inp = stp.querySelector("input");
        stp.querySelectorAll("[data-d]").forEach((b) => b.addEventListener("click", () => { inp.value = Math.max(0, Math.min(Number(inp.max), red((Number(inp.value) || 0) + Number(b.dataset.d)))); }));
        const todo = stp.nextElementSibling; if (todo && todo.dataset.todo) todo.addEventListener("click", () => { inp.value = todo.dataset.todo; });
      });
      if (tec) capa.querySelectorAll("input[name=tmComo]").forEach((r) => r.addEventListener("change", () => { const c = q("[data-clave]"); c.style.display = q("input[name=tmComo]:checked").value === "mano" ? "" : "none"; if (c.style.display === "") c.focus(); }));
      q("[data-no]").addEventListener("click", cerrar);
      q("[data-si]").addEventListener("click", async () => {
        const err = q("[data-err]"); err.textContent = "";
        const pedido = [];
        for (const [i, x] of items.entries()) {
          const it = capa.querySelector(`.tm-it[data-i="${i}"]`), unidades = [...it.querySelectorAll(".tm-sers input:checked")].map((y) => y.value);
          const inp = it.querySelector(".tm-step input"), extra = inp ? red(Number(inp.value) || 0) : 0;
          if (inp && (extra < 0 || extra > Number(inp.max))) { err.textContent = `${arts()[x.c].d}: como mucho ${fmt(inp.max)}.`; return; }
          const cant = red(unidades.length + extra);
          if (cant > 0) pedido.push({ u: x.u, c: x.c, cant, unidades });
        }
        if (!pedido.length) { err.textContent = "Elegí al menos uno."; return; }
        const mano = tec && q("input[name=tmComo]:checked").value === "mano", clave = mano ? q("[data-clave]").value : "";
        if (mano && !clave) { err.textContent = `Falta la clave de ${d.n}.`; q("[data-clave]").focus(); return; }
        const selSv = q("[data-servicio]"), servicio = op.servicio || (selSv && selSv.value !== "" ? servs[Number(selSv.value)] : null);
        const motivo = q("[data-motivo]").value.trim();
        cerrar();
        await mover(pedido, destino, { clave, servicio, motivo, el: op.el });
      });
      setTimeout(() => q("[data-si]").focus(), 20);
    }

    // ---------- Mover (con la SIM… el material volando mientras se guarda) ----------
    function vuelo(pedido, destino, elDestino, texto) {
      const t0 = Date.now(), pill = document.createElement("div"); pill.className = "tm-espera";
      pill.innerHTML = `<i></i><span>${esc(texto)}</span>`;
      document.querySelectorAll(".tm-toast").forEach((t) => t.remove());
      document.body.appendChild(pill);
      const destEl = elDestino && elDestino.isConnected ? elDestino : cont.querySelector(`.tm-col[data-k="${CSS.escape(destino)}"] .tm-cab, .tm-pane[data-k="${CSS.escape(destino)}"] .tm-pane-cab`);
      const fin = destEl ? destEl.getBoundingClientRect() : null, anims = [];
      pedido.slice(0, 5).forEach((x, k) => {
        const src = cont.querySelector(`.tm-art[data-u="${CSS.escape(x.u)}"][data-c="${CSS.escape(x.c)}"]`);
        if (src) src.classList.add("trabajando");
        if (!src || !fin || !Element.prototype.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const a = src.getBoundingClientRect(), el = document.createElement("div"); el.className = "tm-vuelo";
        el.textContent = `${String((arts()[x.c] || {}).d || x.c).split(" ").slice(0, 3).join(" ")} ×${fmt(x.cant)}`;
        document.body.appendChild(el);
        const x0 = a.left + 10, y0 = a.top + 6, x1 = fin.left + fin.width / 2 - 50, y1 = fin.top + 6, xm = (x0 + x1) / 2, ym = Math.min(y0, y1) - 80;
        anims.push({ el, an: el.animate([{ transform: `translate(${x0}px,${y0}px) scale(1)` }, { transform: `translate(${xm}px,${ym}px) scale(1.12) rotate(${x1 > x0 ? 6 : -6}deg)`, offset: 0.5 }, { transform: `translate(${x1}px,${y1}px) scale(.6)`, opacity: 0.85 }], { duration: 800, delay: k * 110, iterations: Infinity, easing: "cubic-bezier(.45,.05,.4,1)" }) });
      });
      return async () => {
        const falta = 750 - (Date.now() - t0); if (falta > 0) await new Promise((r) => setTimeout(r, falta));
        anims.forEach((v) => { v.an.cancel(); v.el.remove(); }); pill.remove();
        cont.querySelectorAll(".tm-art.trabajando").forEach((x) => x.classList.remove("trabajando"));
      };
    }
    const opId = () => `tm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    async function mover(pedido, destino, { clave, servicio, motivo, el } = {}) {
      const porOrigen = {};
      pedido.forEach((x) => (porOrigen[x.u] = porOrigen[x.u] || []).push(x));
      const texto = `Pasando ${pedido.length === 1 ? (arts()[pedido[0].c] || {}).d : pedido.length + " artículos"} a ${nombreCorto(destino)}…`;
      const parar = vuelo(pedido, destino, el, texto);
      const hechos = [], errores = [];
      try {
        for (const [de, lista] of Object.entries(porOrigen)) {
          const cuerpo = { accion: "mover", de, a: destino, items: lista.map((x) => ({ c: x.c, cant: x.cant, unidades: x.unidades, ...(de === "dep" ? { de: "dep" } : {}) })), op_id: opId() };
          if (motivo) cuerpo.motivo = motivo;
          if (servicio && (servicio.numero || servicio.cliente)) cuerpo.servicio = { numero: servicio.numero || "", cliente: servicio.cliente || "" };
          if (clave) cuerpo.en_mano = { clave };
          try { const r = await H.api("POST", "", cuerpo); hechos.push({ de, lista, envio: r && r.envio ? r.envio.id : "", enMano: !!clave }); }
          catch (e) { errores.push(e.message); }
        }
        await cargar().catch(() => {});
      } finally { await parar(); }
      elegidas.clear(); render();
      const col = cont.querySelector(`.tm-col[data-k="${CSS.escape(destino)}"], .tm-pane[data-k="${CSS.escape(destino)}"]`);
      if (col && hechos.length) { col.classList.add("aterrizo"); setTimeout(() => col.classList.remove("aterrizo"), 700); }
      if (H.alCambiar) try { H.alCambiar(); } catch (e) { /* nada */ }
      if (errores.length) { avisar("No se pudo: " + errores.join(" · "), "err"); if (!hechos.length) return; }
      const n = hechos.reduce((t, h) => t + h.lista.length, 0);
      const desc = hechos.length === 1 && hechos[0].lista.length === 1 ? `${(arts()[hechos[0].lista[0].c] || {}).d} ×${fmt(hechos[0].lista[0].cant)}` : `${n} artículos`;
      const enCamino = hechos.some((h) => h.envio);
      const reg = { id: opId(), hora: new Date(), hechos, destino, servicio, texto: `${desc} → ${nombreCorto(destino)}${enCamino ? " (en camino)" : clave ? " (en mano)" : ""}` };
      // Deshacer: un envío en camino se cancela; un pase directo se pasa de vuelta (si el que vuelve
      // a recibirlo es un técnico, tendría que confirmarlo él: eso no se ofrece).
      reg.deshacible = hechos.every((h) => h.envio || !/^tec:/.test(h.de) || h.de === `tec:${H.quien}`);
      sesion.unshift(reg);
      toast(`${reg.texto}${servicio ? ` · servicio ${servicio.numero || servicio.cliente}` : ""}.`, reg.deshacible ? () => deshacer(reg.id) : null);
    }
    async function deshacer(id) {
      const reg = sesion.find((x) => x.id === id);
      if (!reg || reg.deshecho) return;
      const parar = vuelo(reg.hechos.flatMap((h) => h.lista.map((x) => ({ ...x, u: reg.destino }))), reg.hechos[0].de, null, "Deshaciendo…");
      const errores = [];
      try {
        for (const h of reg.hechos) {
          try {
            if (h.envio) await H.api("POST", "", { accion: "confirmar_envio", id: h.envio, accion_envio: "rechazar", op_id: opId() });
            else await H.api("POST", "", { accion: "mover", de: reg.destino, a: h.de, items: h.lista.map((x) => ({ c: x.c, cant: x.cant, unidades: x.unidades, ...(reg.destino === "dep" ? { de: "dep" } : {}) })), motivo: "Deshacer (tablero)", op_id: opId() });
          } catch (e) { errores.push(e.message); }
        }
        await cargar().catch(() => {});
      } finally { await parar(); }
      reg.deshecho = !errores.length;
      render();
      if (H.alCambiar) try { H.alCambiar(); } catch (e) { /* nada */ }
      if (errores.length) avisar("No se pudo deshacer: " + errores.join(" · "), "err"); else toast("Deshecho.");
      if (document.querySelector(".tm-cajon.ver")) abrirHoy();
    }
    async function cancelarEnvio(id) {
      const e = envios().find((x) => x.id === id); if (!e) return;
      if (!(await confirmar(`¿Cancelar el envío a ${nombreCorto(e.a)}? El material vuelve a ${nombreCorto(e.de)} y le avisamos.`, "Cancelar el envío"))) return;
      const parar = vuelo([], e.de, null, "Cancelando el envío…");
      try { await H.api("POST", "", { accion: "confirmar_envio", id, accion_envio: "rechazar", op_id: opId() }); await cargar(); }
      catch (err) { avisar("No se pudo: " + err.message, "err"); }
      finally { await parar(); }
      render(); if (H.alCambiar) H.alCambiar();
    }
    async function recibirDevolucion(id) {
      const e = envios().find((x) => x.id === id); if (!e) return;
      const { capa, cerrar, q } = capaDialogo(`<h3>Recibir lo que devuelve ${esc(nombreCorto(e.de))}</h3><p>${esc(e.items.map((x) => `${(arts()[x.c] || {}).d || x.c} ×${fmt(x.cant)}`).join("\n"))}${e.motivo ? "\nMotivo: " + esc(e.motivo) : ""}</p>
        <label class="tm-op"><input type="radio" name="tmDest" value="dep" ${e.fallado ? "" : "checked"}><span><b>Depósito</b><small>Nuevo, sin usar</small></span></label>
        <label class="tm-op"><input type="radio" name="tmDest" value="dcm"><span><b>Depósito de comodatos</b><small>Usado o reparado</small></span></label>
        <label class="tm-op"><input type="radio" name="tmDest" value="gar" ${e.fallado ? "checked" : ""}><span><b>Garantía</b><small>Está fallado</small></span></label>
        <div class="tm-bot"><button type="button" class="tm-btn" data-no>Cerrar</button><button type="button" class="tm-btn peligro" data-rech>No lo recibí</button><button type="button" class="tm-btn pri" data-si>Recibí</button></div>`);
      q("[data-no]").addEventListener("click", cerrar);
      const enviar = async (cuerpo, texto) => {
        cerrar();
        const parar = vuelo([], cuerpo.destino || e.de, null, texto);
        try { await H.api("POST", "", { accion: "confirmar_envio", id, op_id: opId(), ...cuerpo }); await cargar(); }
        catch (err) { avisar("No se pudo: " + err.message, "err"); }
        finally { await parar(); }
        render(); if (H.alCambiar) H.alCambiar();
      };
      q("[data-si]").addEventListener("click", () => { const dest = capa.querySelector("input[name=tmDest]:checked").value; enviar({ destino: dest }, `Recibiendo en ${nombreCorto(dest)}…`); });
      q("[data-rech]").addEventListener("click", () => enviar({ accion_envio: "rechazar" }, "Avisando que no llegó…"));
    }
    function confirmar(texto, si) {
      return new Promise((resolver) => {
        const { cerrar, q } = capaDialogo(`<p style="color:#101820;font-size:15px">${esc(texto)}</p><div class="tm-bot"><button type="button" class="tm-btn" data-no>Volver</button><button type="button" class="tm-btn pri" data-si>${esc(si || "Sí")}</button></div>`);
        q("[data-no]").addEventListener("click", () => { cerrar(); resolver(false); });
        q("[data-si]").addEventListener("click", () => { cerrar(); resolver(true); });
        setTimeout(() => q("[data-si]").focus(), 20);
      });
    }
    let tToast;
    function toast(texto, alDeshacer) {
      document.querySelectorAll(".tm-toast").forEach((t) => t.remove()); clearTimeout(tToast);
      const t = document.createElement("div"); t.className = "tm-toast"; t.setAttribute("role", "status");
      t.innerHTML = `<span>${esc(texto)}</span>${alDeshacer ? '<button type="button">Deshacer</button>' : ""}`;
      document.body.appendChild(t);
      if (alDeshacer) t.querySelector("button").addEventListener("click", () => { t.remove(); alDeshacer(); });
      tToast = setTimeout(() => t.remove(), 8000);
    }

    // ---------- Vuelve de un cliente ----------
    function vuelveDeCliente() {
      if (!datos) return;
      const lista = Object.values(arts()).filter((a) => a && a.c && controlable(a.c) && !a.baja).sort((a, b) => String(a.d).localeCompare(String(b.d), "es"));
      const { capa, cerrar, q } = capaDialogo(`<h3>Vuelve de un cliente</h3><p>Material que entra al stock desde un cliente: un retiro, un presupuesto que no se hizo o un equipo fallado. Queda en el historial con el cliente.</p>
        <label class="tm-l" for="tmVCli">Cliente</label><input id="tmVCli" class="tm-inp" list="tmVCliL" placeholder="Nombre del cliente" autocomplete="off"><datalist id="tmVCliL">${clientes.slice(0, 3000).map((c) => `<option value="${esc(c.nombre)}">${esc(c.numero ? "N° " + c.numero : "")}</option>`).join("")}</datalist>
        <label class="tm-op" style="margin-top:8px"><input type="checkbox" id="tmVCom"><span><b>Era un comodato</b><small>Se descuenta de lo que el cliente tenía en comodato</small></span></label>
        <label class="tm-l" for="tmVArt">Artículo</label><input id="tmVArt" class="tm-inp" list="tmVArtL" placeholder="Escribí el artículo o su código" autocomplete="off"><datalist id="tmVArtL">${lista.map((a) => `<option value="${esc(a.d)} · ${esc(a.c)}">`).join("")}</datalist>
        <div data-cajacant><label class="tm-l" for="tmVCant">Cantidad</label><input id="tmVCant" class="tm-inp" type="number" inputmode="decimal" min="0" step="any" value="1"></div>
        <div data-cajaser hidden><label class="tm-l" for="tmVSer">N° de serie</label><input id="tmVSer" class="tm-inp" placeholder="Escribilo o escanealo" autocomplete="off"></div>
        <label class="tm-l">¿Cómo vuelve?</label>
        <label class="tm-op"><input type="radio" name="tmVComo" value="dep" checked><span><b>Nuevo, no se usó</b><small>Salió para un presupuesto que el cliente no hizo → Depósito</small></span></label>
        <label class="tm-op"><input type="radio" name="tmVComo" value="dcm"><span><b>Usado, anda bien</b><small>Se retiró del cliente → Depósito de comodatos</small></span></label>
        <label class="tm-op"><input type="radio" name="tmVComo" value="gar"><span><b>Fallado</b><small>Va a Garantía para mandarlo al proveedor</small></span></label>
        <input type="text" class="tm-inp" data-falla placeholder="¿Qué falla tiene?" maxlength="200" style="display:none;margin-top:8px">
        <p class="tm-err" data-err></p>
        <div class="tm-bot"><button type="button" class="tm-btn" data-no>Cancelar</button><button type="button" class="tm-btn pri" data-si>Entrar al stock</button></div>`);
      const artDe = () => { const v = q("#tmVArt").value.trim(), m = v.match(/·\s*([^·]+)$/); const c = m ? m[1].trim() : v; return arts()[c] ? c : (lista.find((a) => norm(a.d) === norm(v)) || {}).c || ""; };
      const tipo = () => { const c = artDe(), unidad = c && arts()[c].tipo === "unidad"; q("[data-cajaser]").hidden = !unidad; q("[data-cajacant]").hidden = !!unidad; };
      q("#tmVArt").addEventListener("input", tipo);
      capa.querySelectorAll("input[name=tmVComo]").forEach((r) => r.addEventListener("change", () => { q("[data-falla]").style.display = capa.querySelector("input[name=tmVComo]:checked").value === "gar" ? "" : "none"; }));
      q("[data-no]").addEventListener("click", cerrar);
      q("[data-si]").addEventListener("click", async () => {
        const err = q("[data-err]"), cli = q("#tmVCli").value.trim(), c = artDe(), a = capa.querySelector("input[name=tmVComo]:checked").value;
        const ser = (SU.limpiarCodigo ? SU.limpiarCodigo(q("#tmVSer").value) : q("#tmVSer").value.trim().toUpperCase());
        const unidad = c && arts()[c].tipo === "unidad", cant = unidad ? 1 : red(Number(q("#tmVCant").value) || 0), falla = q("[data-falla]").value.trim();
        err.textContent = "";
        if (!cli) { err.textContent = "Escribí el cliente."; return; }
        if (!c) { err.textContent = "Elegí el artículo de la lista."; return; }
        if (unidad && !ser) { err.textContent = "Escribí o escaneá el N° de serie del equipo."; return; }
        if (!(cant > 0)) { err.textContent = "Poné la cantidad."; return; }
        if (a === "gar" && !falla) { err.textContent = "Escribí qué falla tiene."; return; }
        const u = ser && (sal().unidades || {})[ser];
        if (u && /^(dep|dcm|gar|tec:|veh:)/.test(u.u)) { err.textContent = `Ese N° de serie ya figura en ${nombreCorto(u.u)}.`; return; }
        cerrar();
        const de = (q("#tmVCom").checked ? "com:" : "cli:") + cli;
        const cuerpo = { accion: "mover", de, a, items: [{ c, cant, unidades: ser ? [ser] : [] }], op_id: opId(), ...(a === "dep" ? { no_usado: true } : {}), ...(a === "gar" ? { falla } : {}) };
        const parar = vuelo([], a, null, `Entrando a ${nombreCorto(a)}…`);
        let ok = false;
        try { await H.api("POST", "", cuerpo); ok = true; await cargar(); }
        catch (e2) { avisar("No se pudo: " + e2.message, "err"); }
        finally { await parar(); }
        render();
        if (!ok) return;
        if (H.alCambiar) H.alCambiar();
        sesion.unshift({ id: opId(), hora: new Date(), hechos: [], destino: a, texto: `${arts()[c].d}${ser ? " " + ser : " ×" + fmt(cant)} volvió de ${cli} → ${nombreCorto(a)}`, deshacible: false });
        const col = cont.querySelector(`.tm-col[data-k="${a}"], .tm-pane[data-k="${a}"]`); if (col) { col.classList.add("aterrizo"); setTimeout(() => col.classList.remove("aterrizo"), 700); }
        toast(`${sesion[0].texto}.`);
      });
      setTimeout(() => q("#tmVCli").focus(), 20);
    }

    // ---------- Movimientos de hoy ----------
    async function abrirHoy() {
      let c = document.querySelector(".tm-cajon");
      if (!c) { c = document.createElement("aside"); c.className = "tm-cajon tm"; document.body.appendChild(c); }
      const hora = (d) => { const x = new Date(d); return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`; };
      const pintar = (srv) => {
        c.innerHTML = `<h3>Movimientos de hoy <button type="button" class="tm-btn" data-cerrar>Cerrar</button></h3>
          <h4>Los tuyos en el tablero</h4>${sesion.length ? sesion.map((m) => `<div class="tm-mov ${m.deshecho ? "deshecho" : ""}"><div><b>${esc(m.texto)}</b><small>${hora(m.hora)}${m.servicio ? ` · servicio ${esc(m.servicio.numero || m.servicio.cliente)}` : ""}${m.deshecho ? " · deshecho" : ""}</small></div>${m.deshacible && !m.deshecho ? `<button type="button" class="tm-btn" data-desh="${m.id}">Deshacer</button>` : ""}</div>`).join("") : '<p style="color:#6B7680;font-size:13.5px">Todavía no moviste nada desde el tablero.</p>'}
          <h4>Todo lo de hoy en el stock</h4>${srv == null ? '<p style="color:#6B7680">Cargando…</p>' : srv.length ? srv.map((m) => `<div class="tm-mov"><div><b>${esc((arts()[m.c] || {}).d || m.c)} ×${esc(fmt(m.cant))}</b><small>${hora(m.fecha)} · ${esc(m.por || "")} · ${esc(SU.nombreUbicacion ? SU.nombreUbicacion(m.de || "") : m.de || "")} → ${esc(SU.nombreUbicacion ? SU.nombreUbicacion(m.a || "") : m.a || "")}${m.motivo ? " · " + esc(m.motivo) : ""}</small></div></div>`).join("") : '<p style="color:#6B7680">Hoy no hubo movimientos.</p>'}`;
        c.querySelector("[data-cerrar]").addEventListener("click", () => c.classList.remove("ver"));
        c.querySelectorAll("[data-desh]").forEach((b) => b.addEventListener("click", () => { b.disabled = true; deshacer(b.dataset.desh); }));
      };
      pintar(null); c.classList.add("ver");
      try {
        const hoy = new Date(), mes = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
        const lista = await H.api("GET", "movimientos=" + mes);
        const dia = hoy.toDateString();
        pintar((Array.isArray(lista) ? lista : []).filter((m) => m && m.fecha && new Date(m.fecha).toDateString() === dia).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))));
      } catch (e) { pintar([]); }
    }

    const alTeclado = (ev) => { if (ev.key === "Escape" && cont.classList.contains("tm-full") && !document.querySelector(".tm-capa")) { cont.classList.remove("tm-full"); render(); } };
    document.addEventListener("keydown", alTeclado);
    let ro = null;
    if (window.ResizeObserver) { let ancho = cont.clientWidth; ro = new ResizeObserver(() => { const w = cont.clientWidth; if ((w < 760) !== (ancho < 760)) { ancho = w; render(); } else ancho = w; }); ro.observe(cont); }
    iniciar();
    return {
      recargar: async () => { try { await cargar(); render(); } catch (e) { /* nada */ } },
      buscarCodigo,
      destruir: () => { destruido = true; document.removeEventListener("keydown", alTeclado); if (ro) ro.disconnect(); document.querySelectorAll(".tm-cajon,.tm-toast,.tm-espera,.tm-hoja,.tm-dock").forEach((x) => x.remove()); cont.innerHTML = ""; },
    };
  }
  raiz.TableroMover = { montar };
})(typeof window !== "undefined" ? window : globalThis);
