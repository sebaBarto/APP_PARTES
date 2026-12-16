/* =====================================================================
   TAREAS — tablero tipo Trello de la oficina (notas post-it)
   Lo usan admin.html (pestaña Tareas) y la APP (pantalla Tareas, solo
   para usuarios de oficina). Los datos viven en el servidor
   (/api/datos?coleccion=tareas, ver lib/tareas.js).

   Uso desde la página:
     Tareas.iniciar({ raiz, token, alAbrirTablero, alCambiarAvisos })
     Tareas.mostrar()     -> carga y dibuja el tablero en `raiz`
     Tareas.alEntrar()    -> al iniciar sesión: cartel de novedades + contador
     Tareas.ocultar()     -> deja de actualizar cada tanto
   ===================================================================== */
(function () {
  "use strict";
  const API = "/api/datos?coleccion=tareas";
  const BOT = "APP SAT";
  // Colores para las columnas (el fondo y el post-it salen de tareas.css, por data-color).
  const COLORES_COL = { amarillo: "#C99A06", azul: "#2E86DE", naranja: "#E8741E", lima: "#6B9E10", verde: "#2E7D32", rosa: "#D6336C", violeta: "#7B4B94", celeste: "#17A2A0", gris: "#8F8A7E" };
  const COLS_DEF = [
    { id: "pendiente", t: "Pendiente", color: "amarillo", hint: "" },
    { id: "proceso", t: "En proceso", color: "azul", hint: "" },
    { id: "espera", t: "En espera", color: "naranja", hint: "de un tercero" },
    { id: "realizada", t: "Realizada", color: "lima", hint: "a controlar" },
    { id: "terminada", t: "Terminada", color: "verde", hint: "" },
  ];
  const MAX_COLS = 8;
  // Columnas del tablero (cada tablero puede tener las suyas).
  const colsVisibles = (B) => { const cs = colsDe(B).filter((c) => !c.oculta); return cs.length ? cs : colsDe(B); };
  const colsDe = (B) => ((B && Array.isArray(B.columnas) && B.columnas.length >= 2) ? B.columnas : COLS_DEF)
    .map((c) => ({ ...c, c: COLORES_COL[c.color] || COLORES_COL.gris }));
  const PALETA = [["#EDE7F3", "#7B4B94"], ["#FFF3D1", "#7A5600"], ["#FBE4E1", "#A8322A"], ["#E2EFFA", "#1F6DB5"], ["#DDF3F2", "#127F7D"], ["#E6ECEF", "#47606C"], ["#E7F3DC", "#4C7A12"], ["#FCE6EF", "#B0285A"], ["#FDEBDC", "#B4561A"]];
  const COLORES_PERSONA = ["#7B4B94", "#2E86DE", "#17A2A0", "#D6336C", "#E8741E", "#5C7A8A", "#2E7D32", "#C48409", "#6C63C4", "#B5586F", "#191816"];

  let opciones = {};
  let D = null; // lo último que mandó el servidor
  let tableroActual = "", filtro = "todas", persona = "", texto = "";
  let raiz = null, board = null, visible = false, timerRefresco = null, cargando = null;
  let capas = null;

  // ---------- preferencias de este dispositivo ----------
  const pref = {
    get(k, d) { try { const v = localStorage.getItem("tk_" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("tk_" + k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } },
  };
  // Sonido de post-it al pegarlo en otra columna (hecho con la placa de audio, sin archivos).
  let audio = null;
  function sonar(tipo) {
    if (!pref.get("sonido", true)) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      const t0 = audio.currentTime;
      // "plaf" del papel: ruido corto filtrado
      const n = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.09), audio.sampleRate); const d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const src = audio.createBufferSource(); src.buffer = n;
      const bp = audio.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = tipo === "ok" ? 2400 : 1500; bp.Q.value = 0.9;
      const g = audio.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
      src.connect(bp).connect(g).connect(audio.destination); src.start(t0);
      // "toc" de la chinche
      const o = audio.createOscillator(); const og = audio.createGain(); o.type = "triangle";
      o.frequency.setValueAtTime(tipo === "ok" ? 880 : 520, t0 + 0.05); o.frequency.exponentialRampToValueAtTime(tipo === "ok" ? 1320 : 260, t0 + 0.12);
      og.gain.setValueAtTime(0.0001, t0 + 0.05); og.gain.exponentialRampToValueAtTime(0.12, t0 + 0.06); og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
      o.connect(og).connect(audio.destination); o.start(t0 + 0.05); o.stop(t0 + 0.18);
    } catch (e) { /* sin audio */ }
  }

  // ---------- utilidades ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  const hash = (s) => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
  const color = (n) => COLORES_PERSONA[hash(n) % COLORES_PERSONA.length];
  const ini = (n) => { const p = String(n || "?").trim().split(/\s+/); return (p.length > 1 ? p[0][0] + p[1][0] : p[0].slice(0, 2)).toUpperCase(); };
  const rotDe = (id) => ((hash(id) % 9) - 4) * 0.38;
  const hoyIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function fmtFecha(f) { if (!f) return ""; const [, m, d] = f.split("-"); const dias = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"]; return dias[new Date(f + "T12:00").getDay()] + " " + d + "/" + m; }
  function cuando(ts) {
    if (!ts) return "—";
    const d = new Date(ts), h = new Date(); const p = (n) => String(n).padStart(2, "0"); const hm = p(d.getHours()) + ":" + p(d.getMinutes());
    const dif = Math.round((new Date(h.getFullYear(), h.getMonth(), h.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    return dif <= 0 ? "hoy " + hm : dif === 1 ? "ayer " + hm : p(d.getDate()) + "/" + p(d.getMonth() + 1) + " " + hm;
  }
  const yo = () => (D && D.yo) || "";
  const tab = (id) => D.tableros.find((b) => b.id === id);
  const ordenBase = (a, b) => (a.tipo === "privado") - (b.tipo === "privado") || (a.id === "oficina" ? -1 : b.id === "oficina" ? 1 : 0);
  // Primero el orden que eligió cada uno; los tableros nuevos van al final.
  const misTableros = () => {
    const orden = (D.prefs && D.prefs.orden) || [];
    const pos = (b) => { const i = orden.indexOf(b.id); return i < 0 ? 1e6 : i; };
    return D.tableros.slice().sort((a, b) => pos(a) - pos(b) || ordenBase(a, b));
  };
  // Lo último que pasó en una tarea (creación, historial o comentario).
  const ultimoCambio = (t) => Math.max(Number(t.creada) || 0, ...(t.historial || []).map((h) => Number(h.ts) || 0), ...(t.comentarios || []).map((c) => Number(c.ts) || 0));
  // El tablero «vibra» si tiene novedades para mí posteriores a la última vez que lo abrí.
  const vibra = (b) => {
    if (b.id === tableroActual && visible) return false;
    const visto = Number(D.prefs && D.prefs.vistos && D.prefs.vistos[b.id]) || 0;
    return D.tareas.some((t) => t.tablero === b.id && (noLeida(t) || paraRevisar(t)) && ultimoCambio(t) > visto);
  };
  // Al abrir un tablero queda «visto» (se guarda en el servidor: vale en el admin y en la APP).
  let vistoPend = null;
  function marcarVisto(id) {
    if (!D || !id) return;
    const ant = Number(D.prefs && D.prefs.vistos && D.prefs.vistos[id]) || 0;
    if (!D.tareas.some((t) => t.tablero === id && ultimoCambio(t) > ant)) return;
    D.prefs = D.prefs || {}; D.prefs.vistos = { ...(D.prefs.vistos || {}), [id]: Date.now() };
    clearTimeout(vistoPend);
    vistoPend = setTimeout(() => pedir({ accion: "prefs", visto: id }).catch(() => {}), 800);
  }
  const actual = () => tab(tableroActual);
  const tarea = (id) => D.tareas.find((t) => t.id === id);
  const esMia = (t) => t.asignados.includes(yo());
  const noLeida = (t) => esMia(t) && !(t.leidaPor || []).includes(yo()) && t.estado !== "terminada";
  const paraRevisar = (t) => t.creador === yo() && t.estado === "realizada" && !t.asignados.includes(yo());
  // Cuánto hace que la tarea está en su columna (para marcar las que quedaron trabadas).
  const DIAS_TRABADA = 5;
  function desdeCuando(t) {
    if (t.estado_ts) return t.estado_ts;
    const h = (t.historial || []).filter((x) => /la pasó a|la marcó como|la dio por|creó la tarea|volvió a|devolv|recuper/.test(x.t)).pop();
    return (h && h.ts) || t.creada || 0;
  }
  function diasTrabada(t) {
    if (t.estado === "terminada" || !desdeCuando(t)) return 0;
    if (t.vence && t.vence > hoyIso()) return 0; // tiene fecha más adelante: está esperando a propósito
    const d = Math.floor((Date.now() - desdeCuando(t)) / 864e5);
    return d >= DIAS_TRABADA ? d : 0;
  }
  function estadoVence(t) { if (!t.vence || t.estado === "terminada" || t.estado === "realizada") return ""; const h = hoyIso(); return t.vence < h ? "vencida" : t.vence === h ? "hoy" : ""; }
  const etiq = (n) => PALETA[(D.areas || {})[n]] || ["#EEECE6", "#5E5A52"];
  const cliTexto = (c) => (!c ? "" : c.numero ? `${c.nombre || ""} (cl. ${c.numero})` : c.nombre || "");
  const FILTROS = [
    { id: "todas", t: "Todas", f: () => true },
    { id: "mias", t: "Mis tareas", f: (t) => esMia(t) && t.estado !== "terminada" },
    { id: "cargue", t: "Las que pedí", f: (t) => t.creador === yo() },
    { id: "revisar", t: "Para controlar", f: paraRevisar, alert: true },
    { id: "vencidas", t: "Vencidas", f: (t) => estadoVence(t) === "vencida", alert: true },
  ];

  function av(n, cls = "") {
    if (n === BOT) return `<span class="av ${cls} bot" title="Cargada automáticamente por la APP SAT">APP</span>`;
    const a = (D && D.avatares && D.avatares[n]) || null;
    if (a && a.foto) return `<span class="av ${cls}" title="${esc(n)}"><img src="${a.foto}" alt=""></span>`;
    if (a && a.dib && window.TareasAvatares && window.TareasAvatares.DIBUJOS[a.dib]) return `<span class="av ${cls} dib" title="${esc(n)}">${window.TareasAvatares.DIBUJOS[a.dib].svg}</span>`;
    if (a && a.emoji) return `<span class="av ${cls} emo" style="background:${a.bg || color(n)}" title="${esc(n)}">${esc(a.emoji)}</span>`;
    return `<span class="av ${cls}" style="background:${(a && a.bg) || color(n)}" title="${esc(n)}">${esc(ini(n))}</span>`;
  }
  function conMenciones(txt, miembros) {
    let h = esc(txt);
    (miembros || D.participantes || []).slice().sort((a, b) => b.length - a.length).forEach((p) => {
      h = h.replace(new RegExp("@" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\wáéíóúñÁÉÍÓÚÑ])", "gi"), `<b class="men">@${esc(p)}</b>`);
    });
    return h;
  }

  // ---------- servidor ----------
  // ---------- "Guardando…": aviso animado cuando algo tarda ----------
  // Aparece solo si la espera pasa de ~⅓ de segundo (para que no parpadee en lo rápido)
  // y queda al menos medio segundo, así se alcanza a ver.
  const TEXTO_ACC = {
    guardar_tarea: "Guardando la tarea", mover: "Moviendo la tarea", comentar: "Enviando el comentario", archivar: "Archivando",
    restaurar: "Recuperando la tarea", guardar_tablero: "Guardando el tablero", borrar_tablero: "Borrando el tablero", salir_tablero: "Saliendo del tablero",
    columnas: "Guardando las columnas", areas: "Guardando las áreas", fondo: "Guardando el fondo", avatar: "Guardando tu avatar",
    reglas: "Guardando las automáticas", revisar_auto: "Revisando", archivo: "Buscando en el archivo", devolver: "Devolviendo la tarea",
  };
  const SILENCIOSAS = ["leida", "visita"];
  let ocupados = [], ocEl = null, ocTimer = null, ocDesde = 0, ocSale = null;
  // El botón de una ventana que se acaba de tocar (Guardar, Crear…) queda con ruedita mientras tanto.
  let ultBoton = null, ultBotonTs = 0;
  document.addEventListener("pointerdown", (e) => { const b = e.target.closest && e.target.closest(".tk .modal button"); if (b) { ultBoton = b; ultBotonTs = Date.now(); } }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = document.activeElement && document.activeElement.closest && document.activeElement.closest(".tk .modal button"); if (b) { ultBoton = b; ultBotonTs = Date.now(); } } }, true);
  function ocupado(promesa, texto) {
    const it = { texto }; ocupados.push(it); pintarOcupado();
    const b = ultBoton && Date.now() - ultBotonTs < 1500 && ultBoton.isConnected && !ultBoton.classList.contains("x") && !ultBoton.disabled ? ultBoton : null;
    ultBoton = null;
    if (b) botonOcupado(b, true);
    const fin = () => { ocupados = ocupados.filter((x) => x !== it); pintarOcupado(); if (b && b.isConnected) botonOcupado(b, false); };
    promesa.then(fin, fin);
    return promesa;
  }
  function pintarOcupado() {
    if (ocupados.length) {
      clearTimeout(ocSale); ocSale = null;
      const txt = ocupados[ocupados.length - 1].texto;
      if (ocEl) { ocEl.classList.remove("sale"); ocEl.querySelector(".oc-t").textContent = txt; return; }
      if (!ocTimer) ocTimer = setTimeout(() => {
        ocTimer = null; if (!ocupados.length || ocEl) return;
        ocEl = document.createElement("div"); ocEl.className = "ocupado"; ocEl.setAttribute("role", "status"); ocEl.setAttribute("aria-live", "polite");
        ocEl.innerHTML = `<span class="oc-nota"><span class="oc-pin"></span></span><span class="oc-t"></span><span class="oc-pts"><i></i><i></i><i></i></span>`;
        ocEl.querySelector(".oc-t").textContent = ocupados[ocupados.length - 1].texto;
        capas.appendChild(ocEl); ocDesde = Date.now();
      }, 350);
      return;
    }
    clearTimeout(ocTimer); ocTimer = null;
    if (!ocEl || ocSale) return;
    ocSale = setTimeout(() => {
      ocSale = null; if (ocupados.length || !ocEl) return;
      const el = ocEl; ocEl = null; el.classList.add("sale"); setTimeout(() => el.remove(), 260);
    }, Math.max(0, 550 - (Date.now() - ocDesde)));
  }
  // Botón que queda "apretado" con ruedita mientras guarda.
  function botonOcupado(btn, on) { if (!btn) return; btn.disabled = on; btn.classList.toggle("cargando", on); btn.setAttribute("aria-busy", on ? "true" : "false"); }

  async function pedir(cuerpo) {
    if (cuerpo ? !SILENCIOSAS.includes(cuerpo.accion) : !D) {
      return ocupado(pedirYa(cuerpo), cuerpo ? (TEXTO_ACC[cuerpo.accion] || "Guardando") : "Cargando el tablero");
    }
    return pedirYa(cuerpo);
  }
  async function pedirYa(cuerpo) {
    const tk = typeof opciones.token === "function" ? opciones.token() : "";
    const r = await fetch(API, cuerpo ? { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify(cuerpo), sinIndicador: true } : { headers: { Authorization: "Bearer " + tk }, cache: "no-store", sinIndicador: true });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(d.error || "Error " + r.status); e.status = r.status; e.sinAcceso = !!d.sin_acceso; throw e; }
    return d;
  }
  function recibir(d) {
    D = d;
    // Al entrar abre el tablero que cada uno eligió como predeterminado.
    if (!tab(tableroActual)) tableroActual = (D.prefs && D.prefs.inicio && tab(D.prefs.inicio) ? D.prefs.inicio : (misTableros()[0] || {}).id) || "";
    avisarContador();
  }
  async function cargar() {
    if (cargando) return cargando;
    cargando = pedir().then((d) => { recibir(d); return d; }).finally(() => { cargando = null; });
    return cargando;
  }
  async function accion(cuerpo, { anim, desde, silencioso } = {}) {
    try {
      const d = await pedir(cuerpo);
      recibir(d);
      if (visible) { if (anim) renderAnim(anim === true ? d.id : anim, desde); else render(); }
      return d;
    } catch (e) {
      if (!silencioso) toast("⚠ " + esc(e.message));
      if (e.status === 409) { await cargar().catch(() => {}); if (visible) render(); }
      throw e;
    }
  }
  function contarAvisos() { return D ? D.tareas.filter((t) => noLeida(t) || paraRevisar(t)).length : 0; }
  function avisarContador() { if (typeof opciones.alCambiarAvisos === "function") opciones.alCambiarAvisos(contarAvisos()); }

  // ---------- dibujo ----------
  function estructura() {
    raiz.classList.add("tk");
    raiz.innerHTML = `<div class="tableros" data-r="tableros"></div><div class="tinfo" data-r="tinfo"></div>
      <div class="toolbar"><div class="chips" data-r="filtros"></div><input type="search" class="search" data-r="buscar" placeholder="Buscar tarea, cliente…">
        <button type="button" class="btn-new" data-nueva="1" title="Nueva tarea (también podés pegar una captura con Ctrl+V)"><span style="font-size:18px;line-height:1">+</span> Nueva tarea</button>${vozDisponible() ? `<button type="button" class="btn-voz" data-dictar="1" title="Dictar una tarea nueva" aria-label="Dictar una tarea nueva"><svg class="ic-mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" opacity=".18"/><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M12 17.5v3M9 20.5h6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>` : ""}${puedeApaisar() ? `<button type="button" class="btn-apaisado" data-apaisado="1" title="Ver el tablero entero con el teléfono acostado"><svg class="ic-rot" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7.5" y="3" width="9" height="15" rx="2" transform="rotate(-38 12 10.5)"/><path d="M3.2 14.5a9 9 0 0 0 6.3 6.3"/><path d="M7.2 21.3l2.3-.5-.6-2.3"/><path d="M20.8 9.5a9 9 0 0 0-6.3-6.3"/><path d="M16.8 2.7l-2.3.5.6 2.3"/></svg><span>Rotar pantalla</span></button>` : ""}</div>
      <button type="button" class="apaisado-salir" data-apaisado-salir="1" aria-label="Volver a la vista normal">✕ Vista normal</button>
      <div class="people" data-r="people"></div><div class="colnav" data-r="colnav"></div><div class="board" data-r="board"></div>`;
    board = raiz.querySelector('[data-r="board"]');
    raiz.querySelector('[data-r="buscar"]').addEventListener("input", (e) => { texto = e.target.value; render(); });
    board.addEventListener("pointerdown", alApretar);
    raiz.addEventListener("click", alClick);
  }
  const $r = (k) => raiz.querySelector(`[data-r="${k}"]`);
  function visibles() {
    const fx = FILTROS.find((x) => x.id === filtro).f, qq = texto.trim().toLowerCase();
    return D.tareas.filter((t) => t.tablero === tableroActual && fx(t) && (!persona || t.asignados.includes(persona)) &&
      (!qq || (t.titulo + " " + cliTexto(t.cliente) + " " + (t.desc || "") + " " + t.etiqueta).toLowerCase().includes(qq)));
  }
  function render() { renderBase(); marcarSel(false); }
  function renderBase() {
    if (!raiz || !D) return;
    if (!raiz.querySelector('[data-r="board"]')) estructura();
    raiz.dataset.fondo = D.fondo || "corcho";
    raiz.classList.toggle("compacta", !!pref.get("compacta", false));
    const B = actual();
    if (!B) { $r("board").innerHTML = `<p class="empty">No estás en ningún tablero todavía.</p>`; return; }
    if (visible) marcarVisto(B.id);
    $r("tableros").innerHTML = misTableros().map((b) => {
      const n = D.tareas.filter((t) => t.tablero === b.id && (noLeida(t) || paraRevisar(t))).length;
      const vib = n && vibra(b), ini = D.prefs && D.prefs.inicio === b.id;
      return `<button type="button" class="tbtn ${b.id === tableroActual ? "on" : ""} ${vib ? "vibra" : ""}" data-tab="${esc(b.id)}" ${vib ? `title="Hay novedades: abrilo para verlas"` : ""}><span class="em">${esc(b.emoji)}</span>${esc(b.nombre)}${ini ? `<span class="ini" title="Abre al entrar en Tareas">⭐</span>` : ""}
        ${b.tipo === "privado" ? `<span class="lock" title="Privado">🔒</span>` : `<span class="mini">${b.miembros.slice(0, 4).map((m) => av(m)).join("")}${b.miembros.length > 4 ? `<span class="av" style="background:#A9A397">+${b.miembros.length - 4}</span>` : ""}</span>`}
        ${n ? `<span class="tab-badge">${n}</span>` : ""}</button>`;
    }).join("") + `<button type="button" class="tbtn nuevo" data-nuevotab="1">+ Nuevo tablero</button><button type="button" class="tbtn nuevo" data-ordentab="1" title="Elegir el orden de los tableros y cuál abre al entrar">↕ Ordenar</button><span style="align-self:center;margin-left:2px">${q("tableros")}</span>`;
    $r("tinfo").innerHTML = (B.tipo === "privado"
      ? `🔒 <span><b>Privado</b> — solo lo ves vos.</span>`
      : `👥 <span>${B.todos ? "Lo ve <b>toda la oficina</b>" : `Compartido con <b>${esc(B.miembros.filter((m) => m !== yo()).join(", ") || "nadie más")}</b>`}${B.creador ? ` · creado por ${B.creador === yo() ? "vos" : esc(B.creador)}` : ""}</span>`)
      + `<button type="button" class="btn-areas" data-conftab="1">⚙ ${B.configura ? "Configurar tablero" : "Ver tablero"}</button>`
      + (B.configura ? `<button type="button" class="btn-areas" data-columnas="1">▦ Columnas</button>` : "")
      + `<button type="button" class="btn-areas" data-archivo="1">🗄 Archivo</button>` + tirillaPresu(B)
      + (() => { const oc = colsDe(B).filter((c) => c.oculta); return oc.length ? `<button type="button" class="btn-areas btn-ocultas" data-vercols="1" title="Columnas ocultas: ${esc(oc.map((c) => c.t).join(", "))}">🙈 ${oc.length === 1 ? esc(oc[0].t) + " oculta" : oc.length + " columnas ocultas"}</button>` : ""; })();
    $r("filtros").innerHTML = FILTROS.map((f) => {
      const n = D.tareas.filter((t) => t.tablero === tableroActual && f.f(t)).length;
      return `<button type="button" class="chip ${filtro === f.id ? "on" : ""} ${f.alert && n ? "alert" : ""}" data-f="${f.id}">${f.t}${f.id === "todas" ? "" : ` <span class="n">${n}</span>`}</button>`;
    }).join("") + `<span style="align-self:center">${q("filtros")}</span>`;
    $r("people").innerHTML = (B.tipo === "privado" ? "" : `<span class="lbl">Asignadas a:</span>` + B.miembros.map((p) =>
      `<button type="button" class="pfilter ${persona === p ? "on" : ""}" data-p="${esc(p)}" title="${esc(p)}">${av(p)}</button>`).join(""))
      + `<span class="sp-auto"></span>${D.reglas ? `<button type="button" class="btn-areas" data-reglas="1" style="margin-right:6px">⚡ Automáticas</button>` : ""}<button type="button" class="btn-areas yo-btn" data-avatar="1">${av(yo(), "sm")} Mi avatar</button><button type="button" class="btn-areas" data-areas="1" style="margin-left:6px">⚙ Áreas</button><button type="button" class="btn-areas" data-fondo-btn="1" style="margin-left:6px">🎨 Fondo</button>`
      + (matchMedia("(hover: hover) and (pointer: fine)").matches ? `<button type="button" class="btn-areas btn-atajos" data-atajos="1" title="Atajos de teclado (tecla ?)">⌨ Atajos</button>` : "")
      + `<span class="vista-sw" role="group" aria-label="Vista"><button type="button" data-vista="notas" class="${pref.get("compacta", false) ? "" : "on"}" title="Post-it grandes">▦ Notas</button><button type="button" data-vista="compacta" class="${pref.get("compacta", false) ? "on" : ""}" title="Una línea por tarea">☰ Compacta</button></span>`
      + `<button type="button" class="btn-areas son-btn" data-sonido="1" title="${pref.get("sonido", true) ? "Sonido prendido" : "Sonido apagado"}" aria-label="Sonido">${pref.get("sonido", true) ? "🔊" : "🔇"}</button>`;
    const vis = visibles();
    const COLS = colsVisibles(B);
    board.style.setProperty("--ncol", COLS.length);
    const pleg = new Set((pref.get("plegadas", {})[B.id] || []).filter((id) => COLS.some((c) => c.id === id)));
    board.style.gridTemplateColumns = COLS.map((c) => (pleg.has(c.id) ? "52px" : "minmax(210px,1fr)")).join(" ");
    $r("colnav").innerHTML = COLS.map((c) => `<button type="button" data-go="${esc(c.id)}"><span class="dot" style="background:${c.c}"></span>${esc(c.t)} <span style="color:var(--steel)">${vis.filter((t) => t.estado === c.id).length}</span></button>`).join("");
    board.innerHTML = COLS.map((c) => {
      const ts = vis.filter((t) => t.estado === c.id).sort((a, b) => a.orden - b.orden || (a.creada || 0) - (b.creada || 0));
      return `<section class="col ${c.id === "terminada" ? "col-term" : ""} ${pleg.has(c.id) ? "plegada" : ""}" data-col="${esc(c.id)}" data-color="${esc(c.color)}">
        <div class="col-head" ${pleg.has(c.id) ? `data-plegar="${esc(c.id)}" title="Desplegar ${esc(c.t)}"` : ""}><button type="button" class="pleg-b" data-plegar="${esc(c.id)}" title="${pleg.has(c.id) ? "Desplegar" : "Plegar"} la columna" aria-label="${pleg.has(c.id) ? "Desplegar" : "Plegar"} la columna">${pleg.has(c.id) ? "›" : "‹"}</button><span class="dot" style="background:${c.c}"></span><span class="t">${esc(c.t)}</span><span class="c">${ts.length}</span>
          ${c.id === "pendiente" ? `${q("mover")}<button type="button" class="add" data-nueva="1" title="Nueva tarea">+</button>` : c.hint ? `<span class="hint">${esc(c.hint)}</span>` : ""}${c.id === "realizada" ? q("control") : ""}</div>
        <div class="list">${ts.map(card).join("") || `<div class="empty">${c.id === "realizada" ? "Nada para controlar" : "Soltá una tarea acá"}</div>`}</div>
        ${c.id === "terminada" ? `<div class="col-foot">Se archivan solas a los 7 días</div>` : ""}
      </section>`;
    }).join("");
  }
  function card(t) {
    const et = etiq(t.etiqueta), v = estadoVence(t);
    const tot = (t.checklist || []).length, ok = (t.checklist || []).filter((x) => x.ok).length;
    const nAdj = (t.adjuntos || []).length;
    return `<article class="task pr-${t.prioridad} ${t.nota ? "con-nota" : ""} ${nAdj ? "con-adj" : ""}" data-id="${esc(t.id)}" style="--rot:${rotDe(t.id)}deg">
      ${t.nota ? `<div class="nota-pegada${t.nota.por === "APP SAT" ? " de-app" : ""}" title="Nota de ${esc(t.nota.por)}: ${esc(t.nota.texto)}"><span class="chinche np-pin" aria-hidden="true"></span><span class="np-t">${esc(t.nota.texto)}</span><small class="np-por">— ${t.nota.por === yo() ? "vos" : esc(t.nota.por)}</small></div>` : ""}
      ${nAdj ? `<span class="clip-adj" title="${nAdj} archivo${nAdj === 1 ? "" : "s"} adjunto${nAdj === 1 ? "" : "s"}" aria-label="${nAdj} archivo${nAdj === 1 ? "" : "s"} adjunto${nAdj === 1 ? "" : "s"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 6.5v9.2a4.5 4.5 0 0 1-9 0V5.8a3 3 0 0 1 6 0v9.4a1.5 1.5 0 0 1-3 0V7" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>${nAdj > 1 ? `<b>${nAdj}</b>` : ""}</span>` : ""}
      <span class="pin chinche ${t.prioridad}" title="Prioridad ${t.prioridad}"></span>${esMia(t) ? `<i class="mk ${noLeida(t) ? "unread" : ""}"></i>` : ""}
      <span class="tag" style="--tg:${et[0]};--tc:${et[1]}">${esc(t.etiqueta)}</span>${t.auto ? `<span class="auto-tag" title="Cargada automáticamente por la APP SAT">⚡ ${esc(t.auto.regla === "presupuesto" ? "Presupuesto" : String(t.auto.origen || "APP").split(" ")[0])}</span>` : ""}
      <p class="ttl">${esc(t.titulo)}</p>
      ${t.cliente ? `<div class="cli">🏢 ${esc(cliTexto(t.cliente))}</div>` : ""}
      <div class="meta">
        ${t.vence ? `<span class="pill ${v}">${v === "vencida" ? "⚠ Venció " : v === "hoy" ? "Hoy " : "📅 "}${v === "hoy" ? "" : fmtFecha(t.vence)}</span>` : ""}
        ${tot ? `<span class="pill ${ok === tot ? "ok" : ""}">☑ ${ok}/${tot}</span>` : ""}
        ${(t.comentarios || []).length ? `<span>💬 ${t.comentarios.length}</span>` : ""}
        ${t.repetir ? `<span class="rep" title="Se repite ${t.repetir === "semanal" ? "cada semana" : "cada mes"}">🔁</span>` : ""}
        ${t.presupuesto ? `<span class="pill presu ${t.presupuesto.resultado === "aprobado" ? "ok" : "no"}">${t.presupuesto.resultado === "aprobado" ? "✅ Aprobado" : "❌ No aprobado"}${t.presupuesto.monto ? " " + pesos(t.presupuesto.monto) : ""}</span>` : ""}
        ${diasTrabada(t) ? `<span class="pill trabada" title="Hace ${diasTrabada(t)} días que no se mueve de esta columna">⏳ ${diasTrabada(t)} días</span>` : ""}
        <span class="sp"></span><span class="avs">${t.asignados.map((a) => av(a, "sm")).join("")}</span>
      </div>
      <div class="from">${t.auto ? `Cargada por la APP SAT${t.auto.editadoPor ? " · editada por " + esc(t.auto.editadoPor === yo() ? "vos" : t.auto.editadoPor) : ""}` : `Pedida por ${t.creador === yo() ? "vos" : esc(t.creador)}`}</div>
      ${paraRevisar(t) ? `<div class="review"><button type="button" class="okb" data-ok="${esc(t.id)}">✓ Terminar</button><button type="button" class="nob" data-no="${esc(t.id)}">Devolver</button></div>` : ""}
    </article>`;
  }

  // ---------- animación de movimiento (post-it) ----------
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SOMBRA_BAJA = "drop-shadow(0 1px 1px rgba(40,30,0,.10)) drop-shadow(0 6px 6px rgba(40,30,0,.13))";
  const SOMBRA_ALTA = "drop-shadow(0 6px 6px rgba(40,30,0,.14)) drop-shadow(0 34px 26px rgba(40,30,0,.26))";
  const selTask = (id) => board.querySelector(`.task[data-id="${CSS.escape(String(id))}"]`);
  function renderAnim(movedId, desde, antesRects) {
    if (reduceMotion || !board) { render(); return; }
    const antes = antesRects || {}; if (!antesRects) board.querySelectorAll(".task").forEach((el) => (antes[el.dataset.id] = el.getBoundingClientRect()));
    const habia = movedId != null && antes[movedId];
    if (desde) antes[movedId] = desde;
    const colAntes = {}; board.querySelectorAll(".col").forEach((c) => (colAntes[c.dataset.col] = c.querySelector(".col-head .c").textContent));
    const elV = movedId != null ? selTask(movedId) : null; const colViejo = elV ? elV.closest(".col") : null;
    const notaVieja = colViejo ? getComputedStyle(colViejo).getPropertyValue("--note") : null;
    render();
    const movida = movedId != null ? selTask(movedId) : null;
    if (movida && board.scrollWidth > board.clientWidth) {
      const col = movida.closest(".col"); const br = board.getBoundingClientRect(), cr = col.getBoundingClientRect();
      if (cr.left < br.left || cr.right > br.right) board.scrollLeft += cr.left - br.left - 10;
    }
    board.querySelectorAll(".task").forEach((el) => {
      const id = el.dataset.id, a = antes[id], b = el.getBoundingClientRect(), r = rotDe(id);
      if (!a) {
        if (antesRects === undefined && Object.keys(antes).length === 0) return;
        el.animate([
          { transform: `translateY(-46px) rotate(${r - 9}deg) scale(1.12)`, opacity: 0, filter: SOMBRA_ALTA },
          { transform: `translateY(4px) rotate(${r + 2}deg) scale(.97)`, opacity: 1, filter: SOMBRA_BAJA, offset: 0.7 },
          { transform: `rotate(${r}deg) scale(1)`, filter: SOMBRA_BAJA }], { duration: 560, easing: "cubic-bezier(.3,.7,.3,1)" }).onfinish = () => { pinPop(el); if (id === String(movedId)) papelitos(el); };
        return;
      }
      const dx = a.left - b.left, dy = a.top - b.top; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      if (id === String(movedId)) {
        const lejos = Math.abs(dx) > 40 || !!desde;
        el.style.zIndex = 60;
        const dir = dx < 0 ? 1 : -1;
        const frames = lejos ? [
          { transform: `translate(${dx}px,${dy}px) rotate(${desde ? 5 : r}deg) scale(${desde ? 1.07 : 1})`, filter: desde ? SOMBRA_ALTA : SOMBRA_BAJA, offset: 0 },
          ...(desde ? [] : [{ transform: `translate(${dx}px,${dy - 8}px) rotate(${r - 7 * dir}deg) scale(1.05)`, filter: SOMBRA_ALTA, offset: 0.14 }]),
          { transform: `translate(${dx * 0.5}px,${dy * 0.5 - Math.min(90, 30 + Math.abs(dx) * 0.12)}px) rotate(${-9 * dir}deg) scale(1.13)`, filter: SOMBRA_ALTA, offset: 0.5 },
          { transform: `translate(0,3px) rotate(${r + 3 * dir}deg) scale(.95,.97)`, filter: SOMBRA_BAJA, offset: 0.8 },
          { transform: `translate(0,-1px) rotate(${r - 1.2 * dir}deg) scale(1.015)`, offset: 0.9 },
          { transform: `rotate(${r}deg) scale(1)`, filter: SOMBRA_BAJA, offset: 1 },
        ] : [{ transform: `translate(${dx}px,${dy}px) rotate(${r + 4}deg) scale(1.05)`, filter: SOMBRA_ALTA }, { transform: `rotate(${r}deg) scale(1)`, filter: SOMBRA_BAJA }];
        const an = el.animate(frames, { duration: lejos ? (desde ? 640 : 900) : 320, easing: "cubic-bezier(.45,.05,.35,1)" });
        if (notaVieja && habia) {
          const ov = document.createElement("span");
          ov.style.cssText = `position:absolute;inset:0;background:linear-gradient(-45deg,transparent 13px,${notaVieja} 13.5px);pointer-events:none;border-radius:2px`;
          el.appendChild(ov); ov.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], { duration: lejos ? 900 : 320, easing: "ease-in-out" }).onfinish = () => ov.remove();
        }
        an.onfinish = () => { el.style.zIndex = ""; if (lejos) { pinPop(el); papelitos(el); } };
      } else {
        el.animate([{ transform: `translate(${dx}px,${dy}px) rotate(${r}deg)` }, { transform: `rotate(${r}deg)` }], { duration: 420, easing: "cubic-bezier(.16,1,.3,1)" });
      }
    });
    board.querySelectorAll(".col").forEach((c) => {
      const n = c.querySelector(".col-head .c");
      if (colAntes[c.dataset.col] !== undefined && colAntes[c.dataset.col] !== n.textContent) n.animate([{ transform: "scale(1)" }, { transform: "scale(1.4)", background: "#FFC033" }, { transform: "scale(1)" }], { duration: 460, delay: 500, easing: "ease-out" });
    });
  }
  function pinPop(el) { const p = el.querySelector(".pin"); if (p) p.animate([{ transform: "translateY(-14px) scale(1.5)", opacity: 0 }, { transform: "translateY(1px) scale(.9)", opacity: 1, offset: 0.7 }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.3,1.4,.5,1)" }); }
  function papelitos(el) {
    const r = el.getBoundingClientRect(), col = el.closest(".col"); const cs = col ? getComputedStyle(col) : null;
    const colores = [cs ? cs.getPropertyValue("--fold") : "#F2DC6B", cs ? cs.getPropertyValue("--note") : "#FFF1A6", "#FFC033"];
    for (let i = 0; i < 10; i++) {
      const d = document.createElement("i"); d.className = "papel"; const izq = i % 2 === 0;
      d.style.left = (izq ? r.left + 6 : r.right - 6) + "px"; d.style.top = r.bottom - 6 + "px"; d.style.background = colores[i % 3]; capas.appendChild(d);
      const vx = (izq ? -1 : 1) * (14 + Math.random() * 34), vy = -(10 + Math.random() * 30), rot = (Math.random() * 360) | 0;
      d.animate([{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${vx}px,${vy}px) rotate(${rot}deg)`, opacity: 1, offset: 0.5 }, { transform: `translate(${vx * 1.4}px,${vy + 26}px) rotate(${rot * 2}deg)`, opacity: 0 }],
        { duration: 650 + Math.random() * 250, easing: "cubic-bezier(.2,.7,.4,1)" }).onfinish = () => d.remove();
    }
  }

  // ---------- arrastrar (mouse y dedo) ----------
  let drag = null, ph, ghost, scrollTimer;
  function alApretar(e) {
    const el = e.target.closest(".task"); if (!el || e.button > 0 || e.target.closest("button")) return;
    const r = el.getBoundingClientRect();
    drag = { el, id: el.dataset.id, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, w: r.width, h: r.height, activo: false, touch: e.pointerType !== "mouse", timer: null };
    if (drag.touch) drag.timer = setTimeout(() => { if (drag && !drag.activo) { empezar(e.clientX, e.clientY); if (navigator.vibrate) navigator.vibrate(15); } }, 260);
  }
  window.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.activo) {
      if (drag.touch) { if (dist > 10) { clearTimeout(drag.timer); drag = null; } return; }
      if (dist > 6) empezar(e.clientX, e.clientY); else return;
    }
    e.preventDefault(); moverGhost(e.clientX, e.clientY);
  }, { passive: false });
  window.addEventListener("touchmove", (e) => { if (drag && drag.activo) e.preventDefault(); }, { passive: false });
  window.addEventListener("pointerup", () => {
    if (!drag) return; clearTimeout(drag.timer);
    if (!drag.activo) { const id = drag.id; drag = null; abrir(tarea(id)); return; }
    soltar();
  });
  window.addEventListener("pointercancel", () => { if (drag) { clearTimeout(drag.timer); if (drag.activo) soltar(); drag = null; } });
  function empezar(x, y) {
    drag.activo = true; document.body.classList.add("tk-arrastrando");
    ghost = document.createElement("div"); ghost.className = "tk-fantasma";
    const copia = drag.el.cloneNode(true); ghost.appendChild(copia);
    copia.animate([{ transform: `rotate(${rotDe(drag.id)}deg) scale(1)` }, { transform: "rotate(5deg) scale(1.07)" }], { duration: 180, easing: "cubic-bezier(.2,.9,.3,1.2)" });
    ghost.style.width = drag.w + "px"; pintarGhost(drag.el.closest(".col")); capas.appendChild(ghost);
    ph = document.createElement("div"); ph.className = "placeholder"; ph.style.height = drag.h + "px";
    drag.el.replaceWith(ph); moverGhost(x, y);
  }
  function moverGhost(x, y) {
    ghost.style.left = x - drag.dx + "px"; ghost.style.top = y - drag.dy + "px";
    const bajo = document.elementFromPoint(x, y); const col = bajo && bajo.closest(".col");
    board.querySelectorAll(".col.over").forEach((c) => c !== col && c.classList.remove("over"));
    if (col && board.contains(col)) {
      col.classList.add("over"); pintarGhost(col); const list = col.querySelector(".list"); const emp = list.querySelector(".empty"); if (emp) emp.remove();
      const cards = [...list.querySelectorAll(".task")]; const antes = cards.find((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
      if (antes) list.insertBefore(ph, antes); else list.appendChild(ph);
    }
    clearInterval(scrollTimer); const br = board.getBoundingClientRect();
    if (board.scrollWidth > board.clientWidth) { let v = 0; if (x < br.left + 40) v = -14; else if (x > br.right - 40) v = 14; if (v) scrollTimer = setInterval(() => { board.scrollLeft += v; }, 16); }
  }
  function pintarGhost(col) { if (!ghost || !col) return; const cs = getComputedStyle(col); ["--note", "--fold", "--col"].forEach((v) => ghost.style.setProperty(v, cs.getPropertyValue(v))); }
  function soltar() {
    clearInterval(scrollTimer); document.body.classList.remove("tk-arrastrando");
    const col = ph.closest(".col"); const t = tarea(drag.id); const mid = drag.id;
    const desde = ghost.firstChild.getBoundingClientRect(); ghost.remove(); ghost = null; drag = null;
    if (!col || !t) { render(); return; }
    const estado = col.dataset.col;
    const ids = [...col.querySelector(".list").children].map((c) => (c === ph ? mid : c.dataset.id)).filter(Boolean);
    const antes = {}; board.querySelectorAll(".task").forEach((el) => (antes[el.dataset.id] = el.getBoundingClientRect()));
    // Se mueve en pantalla al toque; el servidor confirma atrás.
    const estadoViejo = t.estado;
    const ordenViejo = D.tareas.filter((x) => x.tablero === t.tablero && x.estado === estadoViejo).sort((a, b) => a.orden - b.orden).map((x) => x.id);
    t.estado = estado; ids.forEach((id, i) => { const x = tarea(id); if (x) x.orden = i; });
    renderAnim(mid, desde, antes);
    if (estadoViejo !== estado) sonar(estado === "terminada" ? "ok" : "");
    if (estado === "realizada" && estadoViejo !== "realizada" && t.creador && t.creador !== yo() && t.creador !== BOT) toast(`Le avisamos a <b>${esc(t.creador)}</b> para que la controle`);
    if (estadoViejo === estado && ids.length < 2) return;
    const previas = new Set(D.tareas.map((x) => x.id));
    accion({ accion: "mover", id: mid, estado, orden: ids }, { anim: mid }).then((d) => {
      const nueva = d.tareas.find((x) => !previas.has(x.id) && x.repetir);
      if (nueva) toast(`🔁 La APP SAT creó la próxima · vence <b>${fmtFecha(nueva.vence)}</b>`);
      else if (estadoViejo !== estado) ofrecerDeshacer(mid, estadoViejo, ordenViejo, `Pasó a <b>${esc(nombreCol(estado))}</b>`);
    }).catch(() => {});
  }

  // ---------- clicks ----------
  // ---------- 📱↻ vista apaisada (APP en el teléfono): el tablero entero de un vistazo ----------
  const puedeApaisar = () => raiz && raiz.id === "tareasRaizApp" && window.matchMedia && matchMedia("(pointer: coarse)").matches;
  let apaisadoReal = false;
  async function entrarApaisado() {
    document.body.classList.add("tk-apaisado"); raiz.classList.add("apaisado");
    apaisadoReal = false;
    // En Android: pantalla completa y se gira sola. Si el teléfono no lo permite, se pide girarlo a mano.
    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      if (screen.orientation && screen.orientation.lock) { await screen.orientation.lock("landscape"); apaisadoReal = true; }
    } catch (e) { /* no se pudo girar solo */ }
    if (!apaisadoReal) toast("📱↻ Girá el teléfono para verlo apaisado", 4500);
    render();
  }
  async function salirApaisado() {
    document.body.classList.remove("tk-apaisado"); raiz.classList.remove("apaisado");
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { /* nada */ }
    try { if (document.fullscreenElement && document.exitFullscreen) await document.exitFullscreen(); } catch (e) { /* nada */ }
    apaisadoReal = false;
    render();
  }
  // Si sale de pantalla completa con el gesto de «atrás», vuelve a la vista normal.
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && raiz && raiz.classList.contains("apaisado") && apaisadoReal) salirApaisado(); });

  function alClick(e) {
    if (e.target.closest("[data-apaisado]")) { entrarApaisado(); return; }
    if (e.target.closest("[data-presures]")) { verResumenPresu(); return; }
    if (e.target.closest("[data-atajos]")) { verAtajos(); return; }
    if (e.target.closest("[data-vercols]")) { editarColumnas(actual()); return; }
    if (e.target.closest("[data-apaisado-salir]")) { salirApaisado(); return; }
    const f = e.target.closest("[data-f]"); if (f) { filtro = f.dataset.f; render(); return; }
    const p = e.target.closest("[data-p]"); if (p) { persona = persona === p.dataset.p ? "" : p.dataset.p; render(); return; }
    const g = e.target.closest("[data-go]"); if (g) { const c = board.querySelector(`[data-col="${g.dataset.go}"]`); board.scrollTo({ left: c.offsetLeft - 10, behavior: "smooth" }); return; }
    if (e.target.closest("[data-areas]")) { editarAreas(); return; }
    if (e.target.closest("[data-columnas]")) { editarColumnas(actual()); return; }
    if (e.target.closest("[data-fondo-btn]")) { elegirFondo(); return; }
    if (e.target.closest("[data-ordentab]")) { ordenarTableros(); return; }
    if (e.target.closest("[data-archivo]")) { verArchivo(); return; }
    const vs = e.target.closest("[data-vista]"); if (vs) { pref.set("compacta", vs.dataset.vista === "compacta"); render(); return; }
    if (e.target.closest("[data-sonido]")) { const on = !pref.get("sonido", true); pref.set("sonido", on); render(); if (on) sonar(); toast(on ? "🔊 Sonido prendido" : "🔇 Sonido apagado"); return; }
    const pl = e.target.closest("[data-plegar]");
    if (pl) {
      const todas = pref.get("plegadas", {}); const set = new Set(todas[tableroActual] || []); const id = pl.dataset.plegar;
      if (set.has(id)) set.delete(id); else set.add(id);
      todas[tableroActual] = [...set]; pref.set("plegadas", todas); render(); return;
    }
    if (e.target.closest("[data-reglas]")) { editarReglas(); return; }
    if (e.target.closest("[data-avatar]")) { editarAvatar(); return; }
    const tb = e.target.closest("[data-tab]");
    if (tb) {
      if (tableroActual !== tb.dataset.tab) {
        tableroActual = tb.dataset.tab; filtro = "todas"; persona = ""; render();
        board.querySelectorAll(".task").forEach((el, i) => el.animate([{ opacity: 0, transform: `translateY(8px) rotate(${rotDe(el.dataset.id)}deg)` }, { opacity: 1, transform: `rotate(${rotDe(el.dataset.id)}deg)` }], { duration: 300, delay: i * 25, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" }));
      }
      return;
    }
    if (e.target.closest("[data-nuevotab]")) { editarTablero(null); return; }
    if (e.target.closest("[data-conftab]")) { editarTablero(actual()); return; }
    if (e.target.closest("[data-nueva]")) { abrir(null); return; }
    if (e.target.closest("[data-dictar]")) { abrir(null, { dictar: true }); return; }
    const ok = e.target.closest("[data-ok]");
    if (ok) {
      const t = tarea(ok.dataset.ok); if (!t) return;
      const antes = {}; board.querySelectorAll(".task").forEach((el) => (antes[el.dataset.id] = el.getBoundingClientRect()));
      const estadoViejo = t.estado, ordenViejo = D.tareas.filter((x) => x.tablero === t.tablero && x.estado === estadoViejo).sort((a, b) => a.orden - b.orden).map((x) => x.id);
      t.estado = "terminada"; renderAnim(t.id, null, antes); toast("Tarea terminada ✓"); sonar("ok");
      const orden = D.tareas.filter((x) => x.tablero === t.tablero && x.estado === "terminada").sort((a, b) => a.orden - b.orden).map((x) => x.id);
      const previas = new Set(D.tareas.map((x) => x.id));
      accion({ accion: "mover", id: t.id, estado: "terminada", orden }, { anim: t.id }).then((d) => {
        const nueva = d.tareas.find((x) => !previas.has(x.id) && x.repetir);
        if (nueva) toast(`🔁 La APP SAT creó la próxima · vence <b>${fmtFecha(nueva.vence)}</b>`);
        else ofrecerDeshacer(t.id, estadoViejo, ordenViejo, "Tarea terminada ✓");
      }).catch(() => {});
      return;
    }
    const no = e.target.closest("[data-no]");
    if (no) {
      const t = tarea(no.dataset.no); if (!t) return;
      const m = prompt("¿Qué le falta? (se agrega como comentario)"); if (m === null) return;
      accion({ accion: "devolver", id: t.id, motivo: m }, { anim: t.id }).then(() => toast(`Devuelta a <b>${esc(t.asignados.join(", "))}</b>`)).catch(() => {});
    }
  }

  // ---------- adjuntos ----------
  function leerAdjunto(f) {
    return new Promise((res) => {
      if (f.type === "application/pdf") {
        if (f.size > 8e6) { toast("El PDF es muy pesado (máx. 8 MB)"); return res(null); }
        const r = new FileReader(); r.onload = () => res({ tipo: "pdf", base64: r.result, nombre: f.name }); r.readAsDataURL(f); return;
      }
      if (!f.type.startsWith("image/")) { toast("Solo fotos o PDF"); return res(null); }
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        res({ tipo: "img", base64: cv.toDataURL("image/jpeg", 0.82), nombre: f.name });
      };
      img.onerror = () => { toast("No se pudo leer la imagen"); res(null); }; img.src = url;
    });
  }
  async function subirAdjunto(a) { return ocupado(subirAdjuntoYa(a), a.tipo === "pdf" ? "Subiendo el PDF" : "Subiendo la foto"); }
  async function subirAdjuntoYa(a) {
    const tk = typeof opciones.token === "function" ? opciones.token() : "";
    const r = await fetch("/api/foto", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tk }, body: JSON.stringify({ base64: a.base64, tipo: a.tipo === "pdf" ? "pdf" : "imagen" }), sinIndicador: true });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.id) throw new Error(d.error || "No se pudo subir el archivo");
    return { id: d.id, tipo: a.tipo, nombre: a.nombre, por: yo(), ts: Date.now() };
  }
  const urlAdjunto = (a) => `/api/foto?id=${encodeURIComponent(a.id)}${a.tipo === "pdf" ? "&tipo=pdf" : ""}`;
  function verAdjunto(a) {
    if (a.tipo === "pdf") { window.open(urlAdjunto(a), "_blank", "noopener"); return; }
    const capa = document.createElement("div"); capa.className = "visor";
    capa.innerHTML = `<img src="${urlAdjunto(a)}" alt=""><div>${esc(a.nombre)} · subido por ${esc(a.por || "")}</div>`;
    capa.addEventListener("click", () => capa.remove()); capas.appendChild(capa);
  }

  // ---------- clientes (para vincular a una tarea) ----------
  let clientes = null;
  async function cargarClientes() {
    if (clientes) return clientes;
    try {
      const tk = typeof opciones.token === "function" ? opciones.token() : "";
      const r = await fetch("/api/datos?coleccion=clientes", { headers: { Authorization: "Bearer " + tk }, cache: "no-store", sinIndicador: true });
      const d = await r.json(); clientes = Array.isArray(d) ? d : [];
    } catch (e) { clientes = []; }
    return clientes;
  }
  const numCli = (c) => String(c.numero_cliente || c.numero || "");

  // ---------- detalle / nueva tarea ----------
  function abrir(t, opAbrir) {
    if (t === undefined) return;
    opAbrir = opAbrir || {};
    const nueva = !t;
    const B0 = actual();
    const d = t ? JSON.parse(JSON.stringify(t)) : { titulo: "", desc: "", estado: "pendiente", creador: yo(), tablero: tableroActual, asignados: B0 && B0.tipo === "privado" ? [yo()] : [], prioridad: "normal", vence: "", etiqueta: Object.keys(D.areas)[0] || "Administración", cliente: null, checklist: [], comentarios: [], historial: [], adjuntos: [], repetir: "" };
    if (t && noLeida(t)) { t.leidaPor = [...(t.leidaPor || []), yo()]; avisarContador(); render(); pedir({ accion: "leida", id: t.id }).catch(() => {}); }
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" role="dialog" aria-modal="true">
      <div class="m-head"><input id="mT" placeholder="¿Qué hay que hacer?" value="${esc(d.titulo)}" maxlength="140">${nueva && vozDisponible() ? `<button type="button" class="tk-mic" id="mMic" title="Dictar la tarea" aria-label="Dictar la tarea"><svg class="ic-mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" opacity=".18"/><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M12 17.5v3M9 20.5h6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg></button>` : ""}<button type="button" class="x" id="mX" aria-label="Cerrar">×</button></div>
      ${nueva && vozDisponible() ? `<div class="voz-ayuda" id="mVoz">🎤 Podés dictarla entera: <i>«Llamar a Gómez por el presupuesto, para Marcos, mañana, urgente, cliente 1234»</i></div>` : ""}
      ${d.auto ? `<div class="auto-banner">${av(BOT, "sm")}<div style="flex:1"><b>La APP SAT cargó esta tarea automáticamente</b> ${d.auto.regla === "presupuesto" ? "porque entró un <b>servicio que pide presupuestar o cotizar</b> en los servicios pendientes" : "desde " + esc(d.auto.origen || "la APP")}.
        Podés editar todo: la APP no pisa lo que cambies a mano.${d.auto.editadoPor ? ` <br><i>Última edición manual: ${esc(d.auto.editadoPor)}.</i>` : ""}</div></div>` : ""}
      ${!nueva ? `<div class="m-nota" id="mNota"></div>` : ""}
      <div class="m-body">
        <div>
          <div class="m-sec"><span class="m-lbl">Estado</span><div class="estados" id="mE"></div></div>
          <div class="m-sec"><label class="m-lbl" for="mD">Detalle</label><textarea id="mD" placeholder="Lo que haga falta saber para hacerla…" maxlength="2000">${esc(d.desc)}</textarea></div>
          ${!nueva && esPresu(d) ? `<div class="m-sec presu-sec" id="mPr"></div>` : ""}
          <div class="m-sec"><span class="m-lbl">Checklist</span><div id="mC"></div>
            <div class="addrow"><input type="text" id="mCi" placeholder="Agregar paso…" maxlength="200"><button type="button" id="mCa">Agregar</button></div></div>
          <div class="m-sec"><span class="m-lbl">Adjuntos ${q("adjuntos")}</span><div class="adj" id="mAdj"></div>
            <input type="file" id="mAdjF" accept="image/*,application/pdf" multiple hidden><div class="adj-bt"><button type="button" class="btn2" id="mAdjB">📎 Adjuntar foto o PDF</button>${navigator.clipboard && navigator.clipboard.read ? `<button type="button" class="btn2" id="mAdjP">📋 Pegar captura</button>` : ""}</div><small class="adj-tip">También podés pegar una captura de pantalla con <kbd>Ctrl</kbd>+<kbd>V</kbd></small></div>
          ${nueva ? "" : `<div class="m-sec"><span class="m-lbl">Comentarios ${q("menciones")}</span><div id="mCo"></div>
            <div class="addrow men-wrap"><input type="text" id="mCoi" placeholder="Escribí un comentario… (usá @ para avisarle a alguien)" autocomplete="off" maxlength="1000"><button type="button" id="mCoa">Enviar</button><div class="sug" id="mCoSug"></div></div></div>
          <div class="m-sec"><span class="m-lbl">Movimientos</span><div class="hist" id="mH"></div></div>`}
        </div>
        <div class="side">
          <div class="m-sec"><label class="m-lbl" for="mTb">Tablero</label><select id="mTb">${misTableros().map((b) => `<option value="${esc(b.id)}" ${b.id === d.tablero ? "selected" : ""}>${esc(b.emoji)} ${esc(b.nombre)}${b.tipo === "privado" ? " (privado)" : ""}</option>`).join("")}</select></div>
          <div class="m-sec" id="mAsec"><span class="m-lbl">Asignada a</span><div class="asig" id="mA"></div>
            <div class="small-note">Solo aparecen los integrantes del tablero. Le llega aviso a cada uno.</div></div>
          <div class="m-sec"><label class="m-lbl" for="mV">Vence</label><input type="date" id="mV" value="${esc(d.vence)}"></div>
          <div class="m-sec"><label class="m-lbl" for="mP">Prioridad</label><select id="mP">
            <option value="alta" ${d.prioridad === "alta" ? "selected" : ""}>🔴 Alta</option><option value="normal" ${d.prioridad === "normal" ? "selected" : ""}>🟡 Normal</option><option value="baja" ${d.prioridad === "baja" ? "selected" : ""}>⚪ Baja</option></select></div>
          <div class="m-sec"><label class="m-lbl" for="mRep">Repetir ${q("repetir")}</label><select id="mRep">
            <option value="" ${!d.repetir ? "selected" : ""}>No se repite</option><option value="semanal" ${d.repetir === "semanal" ? "selected" : ""}>🔁 Cada semana</option><option value="mensual" ${d.repetir === "mensual" ? "selected" : ""}>🔁 Cada mes</option></select>
            <div class="small-note">Al terminarla, se crea sola la próxima.</div></div>
          <div class="m-sec"><label class="m-lbl" for="mEt">Área</label><select id="mEt">${[...new Set([...Object.keys(D.areas), d.etiqueta])].map((k) => `<option ${k === d.etiqueta ? "selected" : ""}>${esc(k)}</option>`).join("")}</select></div>
          <div class="m-sec cl-sec"><label class="m-lbl" for="mCl">Cliente (opcional) ${q("cliente")}</label>
            <div id="mClBox"></div>
            <div class="cl-busca"><input type="text" id="mCl" placeholder="Buscar por nombre o nº…" autocomplete="off"><div class="sug" id="mClSug"></div></div></div>
          <div class="small-note">Pedida por <b>${esc(d.creador)}</b></div>
        </div>
      </div>
      <div class="m-foot">${nueva ? "" : `<button type="button" class="btn-del" id="mDel">Archivar</button>`}<span class="sp"></span>
        <button type="button" class="btn2" id="mCancel">Cancelar</button><button type="button" class="btn-ok" id="mOk">${nueva ? "Crear tarea" : "Guardar"}</button></div>
    </div>`;
    capas.appendChild(capa); document.body.style.overflow = "hidden";
    const $ = (s) => capa.querySelector(s);
    const miembrosDe = () => (tab(d.tablero) || { miembros: [yo()] }).miembros;

    const pintaE = () => {
      const cs = colsDe(tab(d.tablero)); if (!cs.some((c) => c.id === d.estado)) d.estado = cs[0].id;
      $("#mE").innerHTML = cs.map((c) => `<button type="button" class="${d.estado === c.id ? "on" : ""}" data-e="${esc(c.id)}"><span class="dot" style="background:${c.c}"></span>${esc(c.t)}</button>`).join("");
    };
    const pintaA = () => {
      const B = tab(d.tablero); const priv = B && B.tipo === "privado";
      $("#mAsec").style.display = priv ? "none" : ""; if (priv) d.asignados = [yo()];
      d.asignados = d.asignados.filter((n) => miembrosDe().includes(n));
      $("#mA").innerHTML = miembrosDe().map((p) => `<button type="button" class="${d.asignados.includes(p) ? "on" : ""}" data-a="${esc(p)}">${av(p, "sm")}${p === yo() ? "Yo" : esc(p)}</button>`).join("");
    };
    const pintaC = () => {
      const tot = d.checklist.length, ok = d.checklist.filter((x) => x.ok).length;
      $("#mC").innerHTML = (tot ? `<div class="prog"><i style="width:${(ok / tot) * 100}%"></i></div>` : "") + d.checklist.map((x, i) => `<label class="chk ${x.ok ? "done" : ""}"><input type="checkbox" data-c="${i}" ${x.ok ? "checked" : ""}><span>${esc(x.t)}</span><button type="button" class="del" data-ce="${i}" title="Corregir" aria-label="Corregir">✎</button><button type="button" class="del" data-cd="${i}" aria-label="Quitar">×</button></label>`).join("");
    };
    const pintaCo = () => {
      if (!$("#mCo")) return;
      const tt = tarea(d.id) || d;
      $("#mCo").innerHTML = (tt.comentarios || []).map((c) => `<div class="com">${av(c.a, "sm")}<div class="bub"><b>${esc(c.a)}</b><small>${cuando(c.ts)}</small><br>${conMenciones(c.t, miembrosDe())}</div></div>`).join("") || `<div class="small-note" style="margin-bottom:6px">Todavía no hay comentarios.</div>`;
      $("#mH").innerHTML = (tt.historial || []).slice().reverse().map((h) => `<div><b>${esc(h.a)}</b> ${esc(h.t)} · ${cuando(h.ts)}</div>`).join("");
    };
    const pintaCl = () => {
      const c = d.cliente;
      $("#mClBox").innerHTML = c ? `<div class="cl-chip"><span>🏢 <b>${esc(c.nombre || "")}</b>${c.numero ? ` <small>cl. ${esc(c.numero)}</small>` : ""}</span>
        ${c.numero ? `<button type="button" class="btn2" data-ficha="1">Ver ficha</button>` : ""}<button type="button" class="del" data-clx="1" aria-label="Quitar cliente">×</button></div>
        <div class="ficha" id="mFicha" hidden></div>` : "";
      $(".cl-busca").style.display = c ? "none" : "";
    };
    const pintaAdj = () => {
      $("#mAdj").innerHTML = d.adjuntos.map((a, i) => `<div class="adj-it" data-ver="${i}" title="${esc(a.nombre)}">
        ${a.subiendo ? `<span class="pdf">…</span>` : a.tipo === "pdf" ? `<span class="pdf">PDF</span>` : `<img src="${urlAdjunto(a)}" alt="" loading="lazy">`}<small>${esc(a.nombre)}</small><button type="button" class="adj-x" data-adjx="${i}" aria-label="Quitar">×</button></div>`).join("");
    };
    // Resultado del presupuesto (se guarda al toque, aparte del resto de la tarea)
    let prSel = d.presupuesto ? d.presupuesto.resultado : "";
    const pintaPr = () => {
      const el = $("#mPr"); if (!el) return;
      const p = (tarea(d.id) || d).presupuesto;
      el.innerHTML = `<span class="m-lbl">Resultado del presupuesto</span>
        <div class="presu-btns">
          <button type="button" class="${prSel === "aprobado" ? "on ok" : ""}" data-pr="aprobado">✅ Aprobado</button>
          <button type="button" class="${prSel === "rechazado" ? "on no" : ""}" data-pr="rechazado">❌ No aprobado</button>
          <button type="button" class="${!prSel ? "on" : ""}" data-pr="">⏳ Esperando respuesta</button></div>
        ${prSel ? `<div class="presu-campos"><label>Monto <input type="text" inputmode="decimal" id="mPrM" placeholder="$ 0" value="${p && p.monto && p.resultado === prSel ? esc(String(p.monto).replace(".", ",")) : ""}"></label>
          <label>${prSel === "rechazado" ? "Motivo" : "Nota"} <input type="text" id="mPrN" maxlength="200" placeholder="${prSel === "rechazado" ? "Ej: le pareció caro, eligió otra empresa…" : "Opcional"}" value="${p && p.resultado === prSel ? esc(p.motivo || "") : ""}"></label></div>` : ""}
        ${(prSel || "") !== ((p && p.resultado) || "") || prSel ? `<button type="button" class="btn-ok presu-ok" id="mPrOk">Guardar resultado</button>` : ""}
        ${p ? `<div class="small-note">Marcado por ${p.por === yo() ? "vos" : esc(p.por)} · ${new Date(p.ts).toLocaleDateString("es-AR")}</div>` : ""}`;
    };
    // Nota pegada (se guarda al toque)
    let notaEditando = false;
    const pintaNota = () => {
      const el = $("#mNota"); if (!el) return;
      const n = (tarea(d.id) || d).nota;
      if (notaEditando) {
        el.innerHTML = `<div class="nota-form"><label for="mNotaT">📌 Nota para quien hace la tarea</label>
          <textarea id="mNotaT" maxlength="300" rows="2" placeholder="Ej: Ojo, el cliente pidió que vayan a la tarde · Priorizar esto hoy · Falta el OK de Alfredo">${n ? esc(n.texto) : ""}</textarea>
          <div class="nota-acc"><button type="button" class="btn2" id="mNotaNo">Cancelar</button><button type="button" class="btn-ok" id="mNotaOk">📌 Pegar nota</button></div>
          <small>Le llega un aviso a ${d.asignados.length ? esc(d.asignados.filter((x) => x !== yo()).join(", ") || "nadie más") : "quien la pidió"}. Queda pegada arriba del post-it hasta que alguien la saque.</small></div>`;
        setTimeout(() => { const t = $("#mNotaT"); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 30);
      } else if (n) {
        el.innerHTML = `<div class="nota-grande"><span class="chinche ng-pin" aria-hidden="true"></span><div class="ng-txt">${esc(n.texto)}</div>
          <div class="ng-pie"><small>Nota de ${n.por === yo() ? "vos" : esc(n.por)} · ${new Date(n.ts).toLocaleString("es-AR", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
          <span class="ng-acc"><button type="button" class="btn2" id="mNotaEd">Cambiar</button><button type="button" class="btn-ok" id="mNotaQuitar">${n.por === yo() ? "Sacar nota" : "✓ Entendido, sacar nota"}</button></span></div></div>`;
      } else el.innerHTML = `<button type="button" class="btn-nota" id="mNotaEd">📌 Pegar una nota arriba</button>`;
    };
    async function guardarNota(texto, btn) {
      botonOcupado(btn, true);
      try {
        await accion({ accion: "nota", id: d.id, texto });
        d.v = tarea(d.id).v; notaEditando = false; pintaNota(); pintaCo();
        toast(texto ? "📌 Nota pegada" : "Nota sacada");
      } catch (err) { botonOcupado(btn, false); }
    }
    pintaE(); pintaA(); pintaC(); pintaCo(); pintaCl(); pintaAdj(); pintaPr(); pintaNota();

    const sugCl = $("#mClSug");
    $("#mCl").addEventListener("input", async (e) => {
      const v = e.target.value.trim().toLowerCase(); if (!v) { sugCl.innerHTML = ""; return; }
      const lista = await cargarClientes();
      const r = lista.filter((c) => (String(c.nombre || "") + " " + numCli(c) + " " + String(c.direccion || "")).toLowerCase().includes(v)).slice(0, 7);
      sugCl.innerHTML = r.map((c) => `<button type="button" data-cl="${esc(numCli(c))}"><b>${esc(c.nombre || "")}</b> <small>cl. ${esc(numCli(c))} · ${esc(c.direccion || "")}</small></button>`).join("") + `<button type="button" data-cltxt="1"><small>Usar “${esc(e.target.value.trim())}” como texto</small></button>`;
    });
    async function agregarArchivos(files) {
      for (const f of files) {
        const a = await leerAdjunto(f); if (!a) continue;
        const lugar = { ...a, subiendo: true }; d.adjuntos.push(lugar); pintaAdj();
        try { const s = await subirAdjunto(a); d.adjuntos[d.adjuntos.indexOf(lugar)] = s; }
        catch (err) { d.adjuntos.splice(d.adjuntos.indexOf(lugar), 1); toast("⚠ " + esc(err.message)); }
        pintaAdj();
      }
    }
    $("#mAdjF").addEventListener("change", async (e) => { const fs = [...e.target.files]; e.target.value = ""; await agregarArchivos(fs); });
    // Pegar captura de pantalla (Ctrl+V / Cmd+V en cualquier lugar de la tarea, o el botón «Pegar captura»)
    const nombreCaptura = (f, i) => {
      const n = (f.name || "").trim();
      if (n && !/^image\.(png|jpe?g|gif|webp|bmp)$/i.test(n)) return n;
      const h = new Date(), p2 = (x) => String(x).padStart(2, "0");
      return `Captura ${p2(h.getDate())}-${p2(h.getMonth() + 1)} ${p2(h.getHours())}.${p2(h.getMinutes())}${i ? " (" + (i + 1) + ")" : ""}.jpg`;
    };
    const pegarArchivos = (fs) => {
      if (!fs.length) return false;
      const listos = fs.map((f, i) => f.type.startsWith("image/") ? new File([f], nombreCaptura(f, i), { type: f.type }) : f);
      const sec = $("#mAdj").closest(".m-sec");
      if (sec) { sec.scrollIntoView({ block: "nearest", behavior: "smooth" }); sec.classList.remove("adj-pego"); void sec.offsetWidth; sec.classList.add("adj-pego"); }
      agregarArchivos(listos);
      return true;
    };
    const onPaste = (e) => {
      if (!capa.isConnected || !e.clipboardData) return;
      const fs = [...e.clipboardData.items].filter((it) => it.kind === "file" && (it.type.startsWith("image/") || it.type === "application/pdf")).map((it) => it.getAsFile()).filter(Boolean);
      if (!fs.length) return; // texto común: se pega normal en el campo
      e.preventDefault();
      pegarArchivos(fs);
    };
    document.addEventListener("paste", onPaste);
    if (opAbrir.pegar) pegarArchivos(opAbrir.pegar);
    if ($("#mAdjP")) $("#mAdjP").addEventListener("click", async () => {
      try {
        const items = await navigator.clipboard.read(), fs = [];
        for (const it of items) {
          const t = it.types.find((x) => x.startsWith("image/")); if (!t) continue;
          const b = await it.getType(t); fs.push(new File([b], "image." + (t.split("/")[1] || "png"), { type: t }));
        }
        if (!pegarArchivos(fs)) toast("No hay ninguna imagen copiada. Sacá la captura (Impr Pant o Win+Shift+S) y volvé a tocar «Pegar captura».");
      } catch (err) { toast("No se pudo leer el portapapeles. Probá con <b>Ctrl+V</b> dentro de la tarea."); }
    });
    const sugCo = $("#mCoSug");
    if ($("#mCoi")) $("#mCoi").addEventListener("input", (e) => {
      const m = /@([\wáéíóúñ ]*)$/i.exec(e.target.value.slice(0, e.target.selectionStart));
      if (!m) { sugCo.innerHTML = ""; return; } const v = m[1].toLowerCase();
      const r = miembrosDe().filter((n) => n !== yo() && n.toLowerCase().startsWith(v));
      sugCo.innerHTML = r.map((n) => `<button type="button" data-men="${esc(n)}">${av(n, "sm")} ${esc(n)}</button>`).join("");
    });
    $("#mTb").addEventListener("change", (e) => { d.tablero = e.target.value; pintaA(); pintaE(); });

    const agregarPaso = () => { const v = $("#mCi").value.trim(); if (!v) return; d.checklist.push({ t: v, ok: false }); $("#mCi").value = ""; pintaC(); $("#mCi").focus(); };
    const agregarCom = async () => {
      const v = $("#mCoi").value.trim(); if (!v) return;
      $("#mCoa").disabled = true;
      try {
        await accion({ accion: "comentar", id: d.id, texto: v });
        const ult = (tarea(d.id).comentarios || []).slice(-1)[0];
        $("#mCoi").value = ""; sugCo.innerHTML = ""; pintaCo();
        d.v = tarea(d.id).v;
        if (ult && ult.men && ult.men.length) toast(`Le avisamos a <b>${esc(ult.men.join(", "))}</b>`);
      } catch (e) { /* ya avisó */ }
      $("#mCoa").disabled = false;
    };
    capa.addEventListener("click", async (e) => {
      if (e.target === capa || e.target.closest("#mX") || e.target.closest("#mCancel")) return cerrar();
      const es = e.target.closest("[data-e]"); if (es) { d.estado = es.dataset.e; pintaE(); return; }
      const a = e.target.closest("[data-a]"); if (a) { const n = a.dataset.a; d.asignados = d.asignados.includes(n) ? d.asignados.filter((x) => x !== n) : [...d.asignados, n]; pintaA(); return; }
      const ce = e.target.closest("[data-ce]"); if (ce) { e.preventDefault(); const it = d.checklist[+ce.dataset.ce]; const v = prompt("Corregir paso:", it.t); if (v && v.trim()) { it.t = v.trim(); pintaC(); } return; }
      const cd = e.target.closest("[data-cd]"); if (cd) { e.preventDefault(); d.checklist.splice(+cd.dataset.cd, 1); pintaC(); return; }
      const clb = e.target.closest("[data-cl]");
      if (clb) { const c = (clientes || []).find((x) => numCli(x) === clb.dataset.cl); d.cliente = { numero: clb.dataset.cl, nombre: c ? c.nombre || "" : "" }; $("#mCl").value = ""; sugCl.innerHTML = ""; pintaCl(); return; }
      if (e.target.closest("[data-cltxt]")) { d.cliente = { nombre: $("#mCl").value.trim() }; $("#mCl").value = ""; sugCl.innerHTML = ""; pintaCl(); return; }
      if (e.target.closest("[data-clx]")) { d.cliente = null; pintaCl(); return; }
      if (e.target.closest("[data-ficha]")) {
        const f = $("#mFicha"); if (!f.hidden) { f.hidden = true; return; }
        const c = (await cargarClientes()).find((x) => numCli(x) === String(d.cliente.numero));
        f.innerHTML = c ? `<div><b>${esc(c.nombre || "")}</b> · cl. ${esc(numCli(c))}${c.numero_abonado ? ` · ab. ${esc(c.numero_abonado)}` : ""}</div>
          ${c.direccion ? `<div>📍 ${esc(c.direccion)}${c.localidad ? ", " + esc(c.localidad) : ""}</div>` : ""}${c.telefono ? `<div>📞 ${esc(c.telefono)}</div>` : ""}`
          : `<div>No encontré el cliente ${esc(d.cliente.numero)} en la base.</div>`;
        f.hidden = false; f.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "ease-out" }); return;
      }
      if (e.target.closest("#mAdjB")) return $("#mAdjF").click();
      const ax = e.target.closest("[data-adjx]"); if (ax) { e.stopPropagation(); d.adjuntos.splice(+ax.dataset.adjx, 1); pintaAdj(); return; }
      const vr = e.target.closest("[data-ver]"); if (vr) { const a2 = d.adjuntos[+vr.dataset.ver]; if (a2 && !a2.subiendo) verAdjunto(a2); return; }
      const mn = e.target.closest("[data-men]");
      if (mn) { const inp = $("#mCoi"); const pos = inp.selectionStart; const antes = inp.value.slice(0, pos).replace(/@([\wáéíóúñ ]*)$/i, "@" + mn.dataset.men + " "); inp.value = antes + inp.value.slice(pos); sugCo.innerHTML = ""; inp.focus(); inp.setSelectionRange(antes.length, antes.length); return; }
      if (e.target.closest("#mCa")) return agregarPaso();
      if (e.target.closest("#mCoa")) return agregarCom();
      if (e.target.closest("#mDel")) { if (confirm("¿Archivar esta tarea? Deja de verse en el tablero.")) { cerrar(); const estadoViejo = t.estado; accion({ accion: "archivar", id: t.id }).then(() => toast("Tarea archivada", 0, { txt: "↩ Deshacer", fn: () => accion({ accion: "restaurar", id: t.id, estado: estadoViejo, deshacer: true }, { anim: t.id }).then(() => toast("Listo, volvió al tablero")).catch(() => {}) })).catch(() => {}); } return; }
      if (e.target.closest("#mNotaEd")) { notaEditando = true; pintaNota(); return; }
      if (e.target.closest("#mNotaNo")) { notaEditando = false; pintaNota(); return; }
      if (e.target.closest("#mNotaOk")) { const tx = $("#mNotaT").value.trim(); if (!tx) { $("#mNotaT").focus(); return; } await guardarNota(tx, $("#mNotaOk")); return; }
      if (e.target.closest("#mNotaQuitar")) { await guardarNota("", $("#mNotaQuitar")); return; }
      const prb = e.target.closest("[data-pr]"); if (prb) { prSel = prb.dataset.pr; pintaPr(); const m = $("#mPrM"); if (m && !m.value) m.focus(); return; }
      if (e.target.closest("#mPrOk")) {
        const btn = $("#mPrOk"); botonOcupado(btn, true);
        try {
          await accion({ accion: "presupuesto", id: d.id, resultado: prSel, monto: $("#mPrM") ? $("#mPrM").value : "", motivo: $("#mPrN") ? $("#mPrN").value : "" });
          d.v = tarea(d.id).v; pintaPr(); pintaCo();
          toast(prSel === "aprobado" ? "✅ Presupuesto marcado como aprobado" : prSel === "rechazado" ? "❌ Presupuesto marcado como no aprobado" : "Resultado borrado: queda esperando respuesta");
        } catch (err) { botonOcupado(btn, false); }
        return;
      }
      if (e.target.closest("#mOk")) return guardar();
    });
    capa.addEventListener("change", (e) => { const c = e.target.closest("[data-c]"); if (c) { d.checklist[+c.dataset.c].ok = c.checked; pintaC(); } });
    $("#mCi").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); agregarPaso(); } });
    if ($("#mCoi")) $("#mCoi").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); agregarCom(); } });
    const onKey = (e) => {
      if (e.key === "Escape") cerrar();
      else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && $("#mOk")) { e.preventDefault(); $("#mOk").click(); }
    };
    document.addEventListener("keydown", onKey);
    if (nueva && !opAbrir.dictar) setTimeout(() => $("#mT").focus(), 50);

    // ---- Dictar la tarea (🎤) ----
    let voz = null;
    const pararVoz = () => { if (voz) { const v = voz; voz = null; try { v.abort(); } catch (e) { /* nada */ } } const b = $("#mMic"); if (b) b.classList.remove("escuchando"); };
    function dictar() {
      if (voz) { try { voz.stop(); } catch (e) { pararVoz(); } return; }
      if (window.__pararDictado) window.__pararDictado();
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      const rec = new SR(); voz = rec;
      rec.lang = "es-AR"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      const btn = $("#mMic"), ay = $("#mVoz"), antes = $("#mT").value;
      let dicho = "";
      btn.classList.add("escuchando");
      ay.className = "voz-ayuda escuchando"; ay.innerHTML = `<span class="voz-punto"></span> Escuchando… decí la tarea, para quién y para cuándo. Tocá 🎤 para terminar.`;
      rec.onresult = (ev) => {
        let fin = "", par = "";
        for (let i = 0; i < ev.results.length; i++) { const x = ev.results[i]; if (x.isFinal) fin += " " + x[0].transcript; else par += " " + x[0].transcript; }
        dicho = (fin + " " + par).replace(/\s+/g, " ").trim();
        $("#mT").value = dicho;
      };
      rec.onerror = (ev) => {
        const e = ev && ev.error; if (voz !== rec) return;
        const msg = e === "not-allowed" || e === "service-not-allowed" ? "Para dictar hay que permitir el micrófono (en los permisos del navegador)."
          : e === "network" ? "El dictado necesita señal. Podés usar el micrófono del teclado."
          : e === "no-speech" ? "No escuché nada. Tocá 🎤 y probá de nuevo." : e === "aborted" ? "" : "El dictado se cortó. Tocá 🎤 para probar de nuevo.";
        if (msg) { ay.className = "voz-ayuda error"; ay.textContent = "⚠ " + msg; }
      };
      rec.onend = () => {
        const fue = voz === rec; voz = null; btn.classList.remove("escuchando");
        if (!fue) return;
        if (!dicho) { $("#mT").value = antes; if (!/error/.test(ay.className)) { ay.className = "voz-ayuda"; ay.innerHTML = "🎤 No escuché nada. Tocá el micrófono y probá de nuevo."; } return; }
        aplicarVoz(dicho);
      };
      try { rec.start(); } catch (e) { pararVoz(); toast("No se pudo empezar el dictado"); }
    }
    async function aplicarVoz(dicho) {
      const B = tab(d.tablero), priv = B && B.tipo === "privado";
      const todos = [...new Set([...(miembrosDe() || []), ...(D.participantes || [])])];
      const r = window.TareasVoz.interpretar(dicho, { personas: todos, yo: yo() });
      $("#mT").value = r.titulo || dicho;
      const ent = [];
      const fuera = [];
      if (r.asignados.length && !priv) {
        const ok = r.asignados.filter((n) => miembrosDe().includes(n));
        r.asignados.filter((n) => !ok.includes(n)).forEach((n) => fuera.push(n));
        if (ok.length) { d.asignados = ok; pintaA(); ent.push("para <b>" + esc(ok.map((n) => (n === yo() ? "vos" : n)).join(" y ")) + "</b>"); }
      }
      if (r.vence) { $("#mV").value = r.vence; ent.push("vence <b>" + esc(fmtFecha(r.vence)) + "</b>"); }
      if (r.prioridad) { $("#mP").value = r.prioridad; ent.push("prioridad <b>" + (r.prioridad === "alta" ? "alta" : "baja") + "</b>"); }
      if (r.desc && !$("#mD").value.trim()) $("#mD").value = r.desc;
      if (r.clienteNumero) {
        const c = (await cargarClientes()).find((x) => numCli(x) === String(r.clienteNumero));
        d.cliente = { numero: String(r.clienteNumero), nombre: c ? c.nombre || "" : "" }; pintaCl();
        ent.push("cliente <b>" + esc(c ? c.nombre || r.clienteNumero : "nº " + r.clienteNumero) + "</b>");
      }
      const ay = $("#mVoz");
      ay.className = "voz-ayuda listo";
      ay.innerHTML = (ent.length ? "✓ Entendí: " + ent.join(" · ") + "." : "✓ Listo. No escuché para quién ni para cuándo: elegilo abajo.")
        + (fuera.length ? ` <br>⚠ ${esc(fuera.join(" y "))} no ${fuera.length > 1 ? "están" : "está"} en este tablero.` : "")
        + " Revisá y tocá <b>Crear tarea</b>.";
    }
    if ($("#mMic")) {
      $("#mMic").addEventListener("click", (e) => { e.preventDefault(); dictar(); });
      if (opAbrir.dictar) setTimeout(dictar, 120);
    }

    async function guardar() {
      d.titulo = $("#mT").value.trim(); if (!d.titulo) { $("#mT").focus(); $("#mT").style.borderColor = "#C0392B"; return; }
      if (!d.asignados.length) { toast("Asignala al menos a una persona"); return; }
      if (d.adjuntos.some((a) => a.subiendo)) { toast("Esperá a que terminen de subir los adjuntos"); return; }
      if (!d.cliente && $("#mCl").value.trim()) d.cliente = { nombre: $("#mCl").value.trim() };
      Object.assign(d, { desc: $("#mD").value.trim(), vence: $("#mV").value, prioridad: $("#mP").value, etiqueta: $("#mEt").value, repetir: $("#mRep").value });
      const tablViejo = t && t.tablero;
      const btn = $("#mOk"); botonOcupado(btn, true);
      try {
        const r = await accion({ accion: "guardar_tarea", tarea: { ...d, comentarios: undefined, historial: undefined } }, { anim: true });
        cerrar();
        if (nueva) { const otros = d.asignados.filter((n) => n !== yo()); toast(otros.length ? `Tarea creada · le avisamos a <b>${esc(otros.join(", "))}</b>` : "Tarea creada"); if (d.tablero !== tableroActual) { tableroActual = d.tablero; render(); } }
        else if (tablViejo !== d.tablero) { const tb = tab(d.tablero); toast(`Tarea movida a <b>${esc(tb.emoji + " " + tb.nombre)}</b>`); }
        return r;
      } catch (e) { botonOcupado(btn, false); }
    }
    function cerrar() { pararVoz(); capa.remove(); document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); document.removeEventListener("paste", onPaste); }
  }
  function vozDisponible() { return !!((window.SpeechRecognition || window.webkitSpeechRecognition) && window.TareasVoz); }

  // ---------- cartel de novedades al entrar ----------
  function novedades() {
    const u = yo(), desde = D.visita || 0, it = [];
    D.tableros.forEach((b) => (b.altas || []).forEach((a) => { if (a.n === u && a.ts > desde && a.por !== u) it.push({ b, ts: a.ts, a: a.por, tipo: "tab" }); }));
    D.tareas.forEach((t) => {
      (t.comentarios || []).forEach((c) => { if ((c.men || []).includes(u) && c.ts > desde && c.a !== u) it.push({ t, ts: c.ts, a: c.a, tipo: "men", txt: c.t }); });
      if (!(t.asignados.includes(u) || t.creador === u)) return;
      (t.historial || []).forEach((h) => {
        if (h.ts > desde && h.a !== u) {
          const nuevaT = (/^creó/.test(h.t) && t.asignados.includes(u)) || (/^sumó a/.test(h.t) && h.t.includes(u));
          it.push({ t, ts: h.ts, a: h.a, tipo: nuevaT ? "nueva" : "mov", txt: h.t });
        }
      });
      (t.comentarios || []).forEach((c) => { if (c.ts > desde && c.a !== u && !(c.men || []).includes(u)) it.push({ t, ts: c.ts, a: c.a, tipo: "com", txt: c.t }); });
    });
    return it.sort((a, b) => b.ts - a.ts).slice(0, 40);
  }
  function cartel() {
    capas.querySelectorAll(".cartel-capa").forEach((x) => x.remove());
    const it = novedades();
    if (!it.length) { pedir({ accion: "visita" }).catch(() => {}); return false; }
    const g = { men: [], tab: [], nueva: [], mov: [], com: [] }; it.forEach((x) => g[x.tipo].push(x));
    const ctrl = D.tareas.filter(paraRevisar).length;
    let k = 0;
    const corto = (s) => esc(s.length > 70 ? s.slice(0, 70) + "…" : s);
    const fila = (x) => {
      if (x.tipo === "tab") return `<button type="button" class="nov" data-novtab="${esc(x.b.id)}" style="animation-delay:${180 + k++ * 70}ms">${av(x.a, "sm")}
        <span class="tx"><div class="tt">${esc(x.b.emoji)} ${esc(x.b.nombre)}</div><div class="sub"><b>${esc(x.a)}</b> te sumó al tablero · ${cuando(x.ts)}</div></span><span class="go">›</span></button>`;
      const t = x.t; let sub = "", flag = "";
      if (x.tipo === "nueva") sub = `<b>${esc(x.a)}</b> te la asignó`;
      else if (x.tipo === "men") sub = `<b>${esc(x.a)}</b> te mencionó: <i>“${corto(x.txt)}”</i>`;
      else if (x.tipo === "com") sub = `<b>${esc(x.a)}</b> comentó: <i>“${corto(x.txt)}”</i>`;
      else sub = `<b>${esc(x.a)}</b> ${esc(x.txt)}`;
      if (x.tipo === "mov" && /Realizada/.test(x.txt) && t.creador === yo() && t.estado === "realizada") flag = `<span class="flag">Te toca controlarla</span>`;
      if (x.tipo === "nueva" && t.prioridad === "alta") flag = `<span class="flag r">Prioridad alta${t.vence ? " · vence " + fmtFecha(t.vence) : ""}</span>`;
      const tb = tab(t.tablero) || { emoji: "", nombre: "" };
      return `<button type="button" class="nov" data-nov="${esc(t.id)}" style="animation-delay:${180 + k++ * 70}ms">${av(x.a, "sm")}
        <span class="tx"><div class="tt">${esc(t.titulo)}<span class="tb">${esc(tb.emoji)} ${esc(tb.nombre)}</span></div><div class="sub">${sub} · ${cuando(x.ts)}</div>${flag}</span><span class="go">›</span></button>`;
    };
    const pl = (n, s, p) => `${n} ${n > 1 ? p : s}`;
    const resumen = [g.men.length && pl(g.men.length, "mención", "menciones"), g.tab.length && pl(g.tab.length, "tablero nuevo", "tableros nuevos"), g.nueva.length && pl(g.nueva.length, "nueva", "nuevas"),
      g.mov.length && pl(g.mov.length, "movimiento", "movimientos"), g.com.length && pl(g.com.length, "comentario", "comentarios"), ctrl && `${ctrl} para controlar`].filter(Boolean);
    const capa = document.createElement("div"); capa.className = "cartel-capa";
    const grupo = (k2, tit) => (g[k2].length ? `<div class="cartel-grp">${tit}</div>${g[k2].map(fila).join("")}` : "");
    capa.innerHTML = `<div class="cartel" role="dialog" aria-modal="true" aria-labelledby="tkCartelT">
      <div class="cartel-top"><div class="campana">🔔</div><h2 class="cond" id="tkCartelT">Hola ${esc(yo())}, tenés novedades en Tareas</h2>
        <p>${D.visita ? `Desde tu última entrada (${cuando(D.visita)})` : "Lo que te dejaron desde que se armó el tablero"}</p><div class="resumen">${resumen.map((r) => `<span>${r}</span>`).join("")}</div></div>
      <div class="cartel-body">${grupo("men", "🔔 Te mencionaron")}${grupo("tab", "📋 Te sumaron a")}${grupo("nueva", "📥 Te asignaron")}${grupo("mov", "🔁 Movimientos")}${grupo("com", "💬 Comentarios")}</div>
      <div class="cartel-foot"><button type="button" class="btn2" id="tkCartelLuego">Más tarde</button><button type="button" class="btn-ok" id="tkCartelOk">Ir a Tareas</button></div></div>`;
    capas.appendChild(capa);
    const cerrar = (ir) => {
      capa.remove(); pedir({ accion: "visita" }).then((d) => { D.visita = d.visita; }).catch(() => {});
      if (ir && typeof opciones.alAbrirTablero === "function") opciones.alAbrirTablero();
    };
    capa.addEventListener("click", (e) => {
      const n = e.target.closest("[data-nov]");
      if (n) { const t = tarea(n.dataset.nov); cerrar(true); if (t) { tableroActual = t.tablero; filtro = "todas"; persona = ""; setTimeout(() => { render(); abrir(t); }, 60); } return; }
      const nt = e.target.closest("[data-novtab]"); if (nt) { cerrar(true); tableroActual = nt.dataset.novtab; filtro = "todas"; persona = ""; setTimeout(render, 60); return; }
      if (e.target.closest("#tkCartelOk")) return cerrar(true);
      if (e.target === capa || e.target.closest("#tkCartelLuego")) cerrar(false);
    });
    return true;
  }

  // ---------- crear / configurar tablero ----------
  function editarTablero(b) {
    const nuevo = !b, puede = nuevo || b.configura;
    const d = b ? JSON.parse(JSON.stringify(b)) : { nombre: "", emoji: "📋", tipo: "compartido", creador: yo(), miembros: [yo()] };
    const EMO = ["📋", "🏢", "💰", "🚐", "🛠️", "📞", "📦", "🏗️", "🧾", "⭐", "📌", "🔔"];
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:520px"><div class="m-head"><input id="bN" placeholder="Nombre del tablero" value="${esc(d.nombre)}" maxlength="40" ${puede ? "" : "disabled"}><button type="button" class="x" id="bX">×</button></div>
      <div style="padding:4px 18px 14px">
        ${puede ? "" : `<div class="small-note" style="margin-bottom:12px">${d.creador ? `Solo ${esc(d.creador)} (quien lo creó) puede cambiarlo.` : "Solo un administrador puede cambiarlo."}</div>`}
        <div class="m-sec"><span class="m-lbl">Ícono</span><div class="emojis" id="bE"></div></div>
        <div class="m-sec"><span class="m-lbl">Quién lo ve</span><div class="tipo-sel" id="bT"></div></div>
        <div class="m-sec" id="bMsec"><span class="m-lbl">Integrantes</span><div class="asig" id="bM"></div>
          <div class="small-note">Solo los integrantes ven el tablero y se les pueden asignar tareas. A quien sumes le llega un aviso.</div></div>
      </div>
      <div class="m-foot">${!nuevo && puede && b.id !== "oficina" ? `<button type="button" class="btn-del" id="bDel">Eliminar tablero</button>` : ""}${!nuevo && !puede && d.tipo === "compartido" && !d.todos ? `<button type="button" class="btn-del" id="bSal">Salir del tablero</button>` : ""}<span class="sp"></span>
        <button type="button" class="btn2" id="bC">${puede ? "Cancelar" : "Cerrar"}</button>${puede ? `<button type="button" class="btn-ok" id="bOk">${nuevo ? "Crear tablero" : "Guardar"}</button>` : ""}</div></div>`;
    capas.appendChild(capa); const $ = (x) => capa.querySelector(x);
    const pinta = () => {
      $("#bE").innerHTML = EMO.map((e) => `<button type="button" class="${d.emoji === e ? "on" : ""}" data-em="${e}" ${puede ? "" : "disabled"}>${e}</button>`).join("");
      $("#bT").innerHTML = `<button type="button" class="${d.tipo === "compartido" ? "on" : ""}" data-tp="compartido" ${puede && b?.id !== "oficina" ? "" : "disabled"}><b>👥 Compartido</b>Lo ven los integrantes que elijas</button>
        <button type="button" class="${d.tipo === "privado" ? "on" : ""}" data-tp="privado" ${puede && b?.id !== "oficina" ? "" : "disabled"}><b>🔒 Privado</b>Solo lo ves vos</button>`;
      $("#bMsec").style.display = d.tipo === "privado" ? "none" : "";
      $("#bM").innerHTML = D.participantes.map((p) => `<button type="button" class="${d.miembros.includes(p) ? "on" : ""}" data-mb="${esc(p)}" ${!puede || p === d.creador ? "disabled" : ""}>${av(p, "sm")}${p === yo() ? "Yo" : esc(p)}${p === d.creador ? " ★" : ""}</button>`).join("");
    };
    pinta();
    const cerrar = () => capa.remove();
    capa.addEventListener("click", async (e) => {
      if (e.target === capa || e.target.closest("#bX") || e.target.closest("#bC")) return cerrar();
      if (e.target.closest("#bSal")) {
        if (!confirm("¿Salir de este tablero? Dejás de verlo y se te quita de sus tareas.")) return;
        cerrar(); accion({ accion: "salir_tablero", id: b.id }).then(() => toast("Saliste del tablero")).catch(() => {}); return;
      }
      if (!puede) return;
      const em = e.target.closest("[data-em]"); if (em) { d.emoji = em.dataset.em; pinta(); return; }
      const tp = e.target.closest("[data-tp]"); if (tp && !tp.disabled) { d.tipo = tp.dataset.tp; pinta(); return; }
      const mb = e.target.closest("[data-mb]"); if (mb && !mb.disabled) { const n = mb.dataset.mb; d.miembros = d.miembros.includes(n) ? d.miembros.filter((x) => x !== n) : [...d.miembros, n]; d.todos = false; pinta(); return; }
      if (e.target.closest("#bDel")) {
        const n = D.tareas.filter((t) => t.tablero === b.id).length;
        if (!confirm(`¿Eliminar "${b.nombre}"?${n ? ` Sus ${n} tareas se archivan.` : ""}`)) return;
        cerrar(); accion({ accion: "borrar_tablero", id: b.id }).then(() => toast("Tablero eliminado")).catch(() => {}); return;
      }
      if (e.target.closest("#bOk")) {
        d.nombre = $("#bN").value.trim(); if (!d.nombre) { $("#bN").focus(); $("#bN").style.borderColor = "#C0392B"; return; }
        const antes = nuevo ? [yo()] : b.miembros;
        const sumados = d.tipo === "compartido" ? d.miembros.filter((n) => !antes.includes(n)) : [];
        try {
          const r = await accion({ accion: "guardar_tablero", tablero: { id: d.id, nombre: d.nombre, emoji: d.emoji, tipo: d.tipo, miembros: d.miembros } });
          cerrar();
          if (nuevo && r.id) { tableroActual = r.id; render(); }
          toast(nuevo ? (d.tipo === "privado" ? "Tablero privado creado" : `Tablero creado · le avisamos a <b>${esc(sumados.join(", "))}</b>`) : sumados.length ? `Le avisamos a <b>${esc(sumados.join(", "))}</b>` : "Tablero actualizado");
        } catch (err) { /* ya avisó */ }
      }
    });
    if (nuevo) setTimeout(() => $("#bN").focus(), 50);
  }

  // ---------- áreas ----------
  function editarAreas() {
    const w = Object.keys(D.areas).map((n) => ({ orig: n, n, c: D.areas[n] }));
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:480px"><div class="m-head"><input value="Áreas" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="aX">×</button></div>
      <div style="padding:4px 18px 10px"><div class="small-note" style="margin-bottom:12px">Son las mismas para todos. Tocá el color para cambiarlo. Si renombrás un área, se actualiza en todas sus tareas. Solo se pueden borrar las que no se usan.</div>
        <div id="aL"></div><div class="addrow"><input type="text" id="aN" placeholder="Nueva área…" maxlength="40"><button type="button" id="aAdd">Agregar</button></div></div>
      <div class="m-foot"><span class="sp"></span><button type="button" class="btn2" id="aC">Cancelar</button><button type="button" class="btn-ok" id="aOk">Guardar</button></div></div>`;
    capas.appendChild(capa);
    const $ = (x) => capa.querySelector(x);
    const pinta = () => {
      $("#aL").innerHTML = w.map((a, i) => {
        const uso = a.orig ? D.tareas.filter((t) => t.etiqueta === a.orig).length : 0; const col = PALETA[a.c] || PALETA[0];
        return `<div class="areas-row"><button type="button" class="sw" data-sw="${i}" style="background:${col[0]};border-color:${col[1]}" title="Cambiar color"></button>
          <input type="text" data-in="${i}" value="${esc(a.n)}" maxlength="40"><span class="uso">${uso} tarea${uso === 1 ? "" : "s"}</span>
          <button type="button" class="x" data-rm="${i}" ${uso ? "disabled style='opacity:.3;cursor:not-allowed' title='Está en uso'" : ""} aria-label="Borrar">×</button></div>`;
      }).join("");
    };
    pinta();
    const agregar = () => { const v = $("#aN").value.trim(); if (!v) return; w.push({ orig: null, n: v, c: w.length % PALETA.length }); $("#aN").value = ""; pinta(); };
    capa.addEventListener("input", (e) => { const i = e.target.dataset.in; if (i != null) w[+i].n = e.target.value; });
    capa.addEventListener("click", async (e) => {
      const sw = e.target.closest("[data-sw]"); if (sw) { const a = w[+sw.dataset.sw]; a.c = (a.c + 1) % PALETA.length; pinta(); return; }
      const rm = e.target.closest("[data-rm]"); if (rm && !rm.disabled) { w.splice(+rm.dataset.rm, 1); pinta(); return; }
      if (e.target.closest("#aAdd")) return agregar();
      if (e.target === capa || e.target.closest("#aX") || e.target.closest("#aC")) return capa.remove();
      if (e.target.closest("#aOk")) {
        const nombres = w.map((a) => a.n.trim()); if (nombres.some((n) => !n)) return toast("Hay un área sin nombre");
        if (new Set(nombres.map((n) => n.toLowerCase())).size !== nombres.length) return toast("Hay dos áreas con el mismo nombre");
        try { await accion({ accion: "areas", areas: w.map((a) => ({ orig: a.orig, n: a.n.trim(), c: a.c })) }); capa.remove(); toast("Áreas actualizadas"); } catch (err) { /* ya avisó */ }
      }
    });
    $("#aN").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); agregar(); } });
  }

  // ---------- deshacer ----------
  const colOculta = (id) => { const c = colsDe(actual()).find((x) => x.id === id); return !!(c && c.oculta); };
  function nombreCol(id) { const c = colsDe(actual()).find((x) => x.id === id); return c ? c.t : id; }
  let ultimoDeshacer = null; // para Ctrl+Z / Z
  function ofrecerDeshacer(id, estadoViejo, ordenViejo, texto) {
    toast(texto, 0, { txt: "↩ Deshacer", fn: ultimoDeshacer = () => {
      ultimoDeshacer = null;
      const t = tarea(id); if (!t) return;
      const antes = {}; board.querySelectorAll(".task").forEach((el) => (antes[el.dataset.id] = el.getBoundingClientRect()));
      t.estado = estadoViejo; ordenViejo.forEach((x, i) => { const y = tarea(x); if (y) y.orden = i; });
      renderAnim(id, null, antes); sonar();
      accion({ accion: "mover", id, estado: estadoViejo, orden: ordenViejo }, { anim: id }).then(() => toast("Listo, volvió a <b>" + esc(nombreCol(estadoViejo)) + "</b>")).catch(() => {});
    } });
  }

  // ---------- 🗄 archivo ----------
  // ---------- presupuestos: aprobado / no aprobado ----------
  const RE_PRESU = /presupuest|cotiz/i;
  const tableroPresu = (B) => !!B && (B.id === "presupuesto" || RE_PRESU.test(B.nombre || ""));
  const esPresu = (t) => !!t && (!!t.presupuesto || (t.auto && t.auto.regla === "presupuesto") || RE_PRESU.test(t.titulo || "") || tableroPresu(tab(t.tablero)));
  const pesos = (n) => "$ " + Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
  const MESES_N = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const mesDe = (ts) => { const d = new Date(ts); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  // Resumen por mes (según cuándo se marcó el resultado) de un tablero
  function resumenPresu(tablero) {
    const por = {};
    (D.presupuestos || []).filter((p) => p.tablero === tablero).forEach((p) => {
      const k = mesDe(p.ts); const m = por[k] || (por[k] = { mes: k, ap: 0, apM: 0, re: 0, reM: 0, items: [] });
      if (p.resultado === "aprobado") { m.ap++; m.apM += p.monto || 0; } else { m.re++; m.reM += p.monto || 0; }
      m.items.push(p);
    });
    return Object.values(por).sort((a, b) => (a.mes < b.mes ? 1 : -1));
  }
  const esperandoPresu = (tablero) => D.tareas.filter((t) => t.tablero === tablero && esPresu(t) && !t.presupuesto && t.estado !== "terminada");
  function tirillaPresu(B) {
    if (!tableroPresu(B)) return "";
    return `<button type="button" class="btn-areas btn-presures" data-presures="1">📊 Resumen de presupuestos</button>`;
  }
  function verResumenPresu() {
    const B = actual(); const meses = resumenPresu(B.id);
    const esp = esperandoPresu(B.id);
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:680px"><div class="m-head"><input value="Resumen de presupuestos" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="prX">×</button></div>
      <div style="padding:4px 18px 18px">
        ${(() => { const m = meses.find((x) => x.mes === mesDe(Date.now())) || { ap: 0, apM: 0, re: 0, reM: 0 }; const tot = m.ap + m.re; return `<div class="presu-mes"><div class="presu-mes-t">${MESES_N[new Date().getMonth()]} ${new Date().getFullYear()}</div>
          <div class="presu-kpis"><div class="kpi ok"><b>${m.ap}</b><span>Aprobado${m.ap === 1 ? "" : "s"}</span>${m.apM ? `<small>${pesos(m.apM)}</small>` : ""}</div>
          <div class="kpi no"><b>${m.re}</b><span>No aprobado${m.re === 1 ? "" : "s"}</span>${m.reM ? `<small>${pesos(m.reM)}</small>` : ""}</div>
          <div class="kpi esp"><b>${esp.length}</b><span>Esperando respuesta</span></div>
          <div class="kpi tasa"><b>${tot ? Math.round((m.ap / tot) * 100) + "%" : "—"}</b><span>Aprobados</span></div></div></div>`; })()}
        <div class="small-note" style="margin-bottom:10px">Cuenta los presupuestos de <b>${esc(B.emoji + " " + B.nombre)}</b> según el mes en que se marcó el resultado (aunque la tarea ya esté archivada). Para marcarlo, abrí el post-it y elegí <b>Aprobado</b> o <b>No aprobado</b>.</div>
        ${meses.length ? `<table class="presu-tabla"><thead><tr><th>Mes</th><th>✅ Aprobados</th><th>❌ No aprobados</th><th>% aprob.</th></tr></thead><tbody>
          ${meses.slice(0, 12).map((m) => { const [a, mm] = m.mes.split("-"); const tot = m.ap + m.re; return `<tr data-mes="${m.mes}"><td><button type="button" class="lnk" data-vermes="${m.mes}">${MESES_N[+mm - 1]} ${a}</button></td><td>${m.ap}${m.apM ? `<small>${pesos(m.apM)}</small>` : ""}</td><td>${m.re}${m.reM ? `<small>${pesos(m.reM)}</small>` : ""}</td><td>${tot ? Math.round((m.ap / tot) * 100) + "%" : "—"}</td></tr>`; }).join("")}
        </tbody></table>` : `<div class="empty" style="margin:6px 0">Todavía no se marcó ningún presupuesto como aprobado o no aprobado.</div>`}
        <div id="prDet"></div>
        ${esp.length ? `<div class="m-lbl" style="margin-top:14px">⏳ Esperando respuesta (${esp.length})</div><div class="presu-lista">${esp.map((t) => `<button type="button" class="presu-it" data-abrir="${esc(t.id)}"><b>${esc(t.titulo)}</b>${t.cliente ? `<small>🏢 ${esc(cliTexto(t.cliente))}</small>` : ""}</button>`).join("")}</div>` : ""}
      </div></div>`;
    capas.appendChild(capa);
    const cerrar = () => capa.remove();
    capa.addEventListener("click", (e) => {
      if (e.target === capa || e.target.closest("#prX")) return cerrar();
      const ab = e.target.closest("[data-abrir]"); if (ab) { cerrar(); abrir(tarea(ab.dataset.abrir)); return; }
      const vm = e.target.closest("[data-vermes]");
      if (vm) {
        const m = meses.find((x) => x.mes === vm.dataset.vermes);
        capa.querySelector("#prDet").innerHTML = `<div class="presu-lista" style="margin-top:12px">${m.items.slice().sort((a, b) => b.ts - a.ts).map((p) => `<div class="presu-it ${p.resultado === "aprobado" ? "ok" : "no"}"><b>${p.resultado === "aprobado" ? "✅" : "❌"} ${esc(p.titulo)}</b><small>${p.cliente ? "🏢 " + esc(p.cliente) + " · " : ""}${p.monto ? pesos(p.monto) + " · " : ""}${esc(p.por)} · ${new Date(p.ts).toLocaleDateString("es-AR")}${p.motivo ? " · " + esc(p.motivo) : ""}</small></div>`).join("")}</div>`;
      }
    });
  }

  function verArchivo() {
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:640px"><div class="m-head"><input value="Archivo" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="arX">×</button></div>
      <div style="padding:4px 18px 18px"><div class="small-note" style="margin-bottom:10px">Las tareas terminadas salen solas del tablero a los ${7} días y quedan acá, igual que las que se archivaron a mano. Podés buscarlas y recuperarlas.</div>
        <input type="search" class="search" id="arQ" placeholder="Buscar por tarea, cliente, área o persona…" style="width:100%;margin-bottom:12px">
        <div id="arL" class="arch-lista"><div class="small-note">Cargando…</div></div></div></div>`;
    capas.appendChild(capa);
    const $ = (x) => capa.querySelector(x);
    let lista = [], timer = null, pedido = 0;
    const pinta = () => {
      $("#arL").innerHTML = lista.length ? lista.map((t) => {
        const et = etiq(t.etiqueta); const cuandoTxt = t.archivada_ts && (!t.terminada_ts || t.archivada_ts > t.terminada_ts + 6e4) && t.estado !== "terminada" ? "Archivada " + cuando(t.archivada_ts) : "Terminada " + cuando(t.terminada_ts || t.archivada_ts);
        return `<div class="arch-it"><div class="arch-txt"><div class="arch-top"><span class="tag" style="--tg:${et[0]};--tc:${et[1]}">${esc(t.etiqueta || "")}</span><span class="arch-tb">${esc(t.tableroNombre)}</span><span class="arch-f">${cuandoTxt}</span></div>
          <b>${esc(t.titulo)}</b>${t.cliente ? `<div class="cli">🏢 ${esc(cliTexto(t.cliente))}</div>` : ""}${t.desc ? `<div class="arch-desc">${esc(t.desc)}</div>` : ""}
          <div class="arch-pie">${t.asignados.map((a) => av(a, "sm")).join("")}<span>Pedida por ${t.creador === yo() ? "vos" : esc(t.creador)}</span></div></div>
          <button type="button" class="btn2" data-rec="${esc(t.id)}">↩ Recuperar</button></div>`;
      }).join("") : `<div class="empty" style="margin:6px 0">${$("#arQ").value.trim() ? "No encontré nada con eso" : "Todavía no hay nada archivado"}</div>`;
    };
    const buscar = async () => {
      const n = ++pedido;
      try { const d = await pedir({ accion: "archivo", q: $("#arQ").value.trim() }); if (n !== pedido) return; lista = d.archivo || []; pinta(); }
      catch (e) { if (n === pedido) $("#arL").innerHTML = `<div class="small-note">⚠ ${esc(e.message)}</div>`; }
    };
    buscar(); setTimeout(() => $("#arQ").focus(), 60);
    $("#arQ").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(buscar, 300); });
    capa.addEventListener("click", async (e) => {
      const r = e.target.closest("[data-rec]");
      if (r) {
        r.disabled = true; r.textContent = "Recuperando…";
        try {
          const d = await accion({ accion: "restaurar", id: r.dataset.rec });
          lista = lista.filter((x) => x.id !== r.dataset.rec); pinta();
          const t = tarea(d.id); if (t && t.tablero !== tableroActual) { tableroActual = t.tablero; render(); }
          toast(`Volvió a <b>${esc(t ? nombreCol(t.estado) : "el tablero")}</b>`);
        } catch (err) { r.disabled = false; r.textContent = "↩ Recuperar"; }
        return;
      }
      if (e.target === capa || e.target.closest("#arX")) capa.remove();
    });
  }

  // ---------- orden de los tableros y cuál abre al entrar (lo elige cada uno) ----------
  function ordenarTableros() {
    let lista = misTableros().map((b) => b.id), inicio = (D.prefs && D.prefs.inicio) || lista[0];
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:520px"><div class="m-head"><input value="Ordenar tableros" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="oX">×</button></div>
      <div style="padding:4px 18px 10px"><div class="small-note" style="margin-bottom:12px">Ordenalos con las flechas como te quedan más cómodos y marcá con ⭐ el que se abre al entrar en Tareas. Es solo para vos: los demás tienen el suyo.</div>
        <div id="oL" class="ord-lista"></div></div>
      <div class="m-foot"><span class="sp"></span><button type="button" class="btn2" id="oC">Cancelar</button><button type="button" class="btn-ok" id="oOk">Guardar</button></div></div>`;
    capas.appendChild(capa);
    const $ = (x) => capa.querySelector(x);
    const pinta = (mover) => {
      $("#oL").innerHTML = lista.map((id, i) => { const b = tab(id); return `<div class="ord-it ${id === mover ? "movido" : ""}">
        <button type="button" class="ord-ini ${inicio === id ? "on" : ""}" data-ini="${esc(id)}" title="${inicio === id ? "Abre al entrar" : "Que abra este al entrar"}" aria-pressed="${inicio === id}">⭐</button>
        <span class="em">${esc(b.emoji)}</span><b>${esc(b.nombre)}</b>${inicio === id ? `<small>abre al entrar</small>` : ""}<span class="sp"></span>
        <button type="button" class="mini-b" data-sube="${i}" ${i ? "" : "disabled"} aria-label="Subir">▲</button><button type="button" class="mini-b" data-baja="${i}" ${i < lista.length - 1 ? "" : "disabled"} aria-label="Bajar">▼</button></div>`; }).join("");
    };
    pinta();
    capa.addEventListener("click", async (e) => {
      const ini = e.target.closest("[data-ini]"); if (ini) { inicio = ini.dataset.ini; pinta(); return; }
      const s = e.target.closest("[data-sube]"); if (s && !s.disabled) { const i = +s.dataset.sube; [lista[i - 1], lista[i]] = [lista[i], lista[i - 1]]; pinta(lista[i - 1]); return; }
      const bj = e.target.closest("[data-baja]"); if (bj && !bj.disabled) { const i = +bj.dataset.baja; [lista[i + 1], lista[i]] = [lista[i], lista[i + 1]]; pinta(lista[i + 1]); return; }
      if (e.target === capa || e.target.closest("#oX") || e.target.closest("#oC")) return capa.remove();
      if (e.target.closest("#oOk")) {
        try { await accion({ accion: "prefs", orden: lista, inicio }); capa.remove(); toast("Listo: tableros ordenados"); } catch (err) { /* ya avisó */ }
      }
    });
  }

  // ---------- fondo del tablero (lo elige cada uno) ----------
  const FONDOS = [
    { id: "liso", t: "Liso", d: "Sin textura, el de antes" },
    { id: "corcho", t: "Corcho", d: "Pizarra de corcho" },
    { id: "pizarra", t: "Pizarra", d: "Verde, de tiza" },
    { id: "blanca", t: "Pizarra blanca", d: "Con marco de aluminio" },
    { id: "madera", t: "Madera", d: "Tablones de madera" },
  ];
  function elegirFondo() {
    const antes = D.fondo || "corcho";
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:620px"><div class="m-head"><input value="Fondo del tablero" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="fX">×</button></div>
      <div style="padding:4px 18px 18px"><div class="small-note" style="margin-bottom:12px">Lo elegís para vos: los demás siguen viendo el suyo. Se ve igual en el admin y en la APP.</div>
      <div class="fondos">${FONDOS.map((f) => `<button type="button" class="fondo-op ${antes === f.id ? "on" : ""}" data-fon="${f.id}"><span class="mu" data-f="${f.id}"></span>${f.t}<small>${f.d}</small></button>`).join("")}</div></div></div>`;
    capas.appendChild(capa);
    capa.addEventListener("click", async (e) => {
      const op = e.target.closest("[data-fon]");
      if (op) {
        const f = op.dataset.fon; if (f === (D.fondo || "corcho")) return capa.remove();
        capa.querySelectorAll(".fondo-op").forEach((b) => b.classList.toggle("on", b === op));
        D.fondo = f; raiz.dataset.fondo = f; // se ve al instante
        try { await accion({ accion: "fondo", fondo: f }, { silencioso: true }); capa.remove(); toast("Fondo cambiado"); }
        catch (err) { D.fondo = antes; raiz.dataset.fondo = antes; toast("⚠ No se pudo guardar el fondo"); }
        return;
      }
      if (e.target === capa || e.target.closest("#fX")) capa.remove();
    });
  }

  // ---------- columnas del tablero ----------
  function editarColumnas(B) {
    if (!B) return;
    let w = colsDe(B).map((c) => ({ id: c.id, t: c.t, color: c.color, hint: c.hint || "", oculta: !!c.oculta }));
    let restablecer = false;
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:560px"><div class="m-head"><input value="Columnas de ${esc(B.nombre)}" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="cX">×</button></div>
      <div style="padding:4px 18px 10px"><div class="small-note" style="margin-bottom:12px">Renombralas, cambiales el color, ordenalas con las flechas o sumá nuevas (hasta ${MAX_COLS}). La primera es donde entran las tareas nuevas y la última la de terminadas (se archivan a los 7 días). Si sacás una columna, sus tareas vuelven a la primera. Con 👁 ocultás cualquier columna: sigue funcionando (por ejemplo, «Terminar» manda las tareas ahí), pero no se ve en el tablero.</div>
        <div id="cL" class="cols-ed"></div>
        <div class="addrow"><button type="button" id="cAdd">+ Agregar columna</button><span class="sp"></span><button type="button" class="btn2" id="cRes">Volver a las de siempre</button></div></div>
      <div class="m-foot"><span class="sp"></span><button type="button" class="btn2" id="cC">Cancelar</button><button type="button" class="btn-ok" id="cOk">Guardar</button></div></div>`;
    capas.appendChild(capa);
    const $ = (x) => capa.querySelector(x);
    const pinta = () => {
      const n = w.length;
      $("#cL").innerHTML = w.map((c, i) => {
        const fija = c.id === "pendiente" ? "Entran las nuevas" : c.id === "terminada" ? "Terminadas" : c.id === "realizada" ? "Avisa para controlar" : "";
        const uso = D.tareas.filter((t) => t.tablero === B.id && t.estado === c.id).length;
        const medio = i > 0 && i < n - 1;
        const ojo = `<button type="button" class="mini-b ojo ${c.oculta ? "off" : ""}" data-ojo="${i}" title="${c.oculta ? "Oculta: tocá para mostrarla" : "Ocultar esta columna del tablero"}" aria-label="${c.oculta ? "Mostrar" : "Ocultar"} la columna" aria-pressed="${c.oculta ? "true" : "false"}">${c.oculta ? "🙈" : "👁"}</button>`;
        return `<div class="col-ed ${c.oculta ? "oculta" : ""}" data-color="${c.color}">
          <div class="col-ed-top"><span class="dot" style="background:${COLORES_COL[c.color]}"></span>
            <input type="text" data-in="${i}" value="${esc(c.t)}" maxlength="24" aria-label="Nombre de la columna">
            ${c.oculta ? `<span class="fija oc">Oculta</span>` : fija ? `<span class="fija">${fija}</span>` : ""}<span class="uso">${uso}</span>${ojo}
            <button type="button" class="mini-b" data-up="${i}" ${medio && i > 1 ? "" : "disabled"} aria-label="Subir">◀</button>
            <button type="button" class="mini-b" data-dn="${i}" ${medio && i < n - 2 ? "" : "disabled"} aria-label="Bajar">▶</button>
            <button type="button" class="x" data-rm="${i}" ${medio ? "" : "disabled style='opacity:.25;cursor:not-allowed'"} title="${medio ? (uso ? `Sacar (sus ${uso} tarea(s) vuelven a ${esc(w[0].t)})` : "Sacar") : "Esta columna no se puede sacar"}" aria-label="Sacar">×</button></div>
          <div class="col-ed-colores">${Object.keys(COLORES_COL).map((k) => `<button type="button" class="sw ${c.color === k ? "on" : ""}" data-col="${i}" data-k="${k}" style="background:${COLORES_COL[k]}" title="${k}" aria-label="Color ${k}"></button>`).join("")}
            <input type="text" class="hint-in" data-hint="${i}" value="${esc(c.hint)}" maxlength="24" placeholder="aclaración (opcional)"></div></div>`;
      }).join("");
      $("#cAdd").disabled = w.length >= MAX_COLS;
    };
    pinta();
    capa.addEventListener("input", (e) => {
      const i = e.target.dataset.in; if (i != null) { w[+i].t = e.target.value; restablecer = false; }
      const h = e.target.dataset.hint; if (h != null) { w[+h].hint = e.target.value; restablecer = false; }
    });
    capa.addEventListener("click", async (e) => {
      const sw = e.target.closest("[data-k]"); if (sw) { w[+sw.dataset.col].color = sw.dataset.k; restablecer = false; pinta(); return; }
      const up = e.target.closest("[data-up]"); if (up && !up.disabled) { const i = +up.dataset.up; [w[i - 1], w[i]] = [w[i], w[i - 1]]; restablecer = false; pinta(); return; }
      const dn = e.target.closest("[data-dn]"); if (dn && !dn.disabled) { const i = +dn.dataset.dn; [w[i + 1], w[i]] = [w[i], w[i + 1]]; restablecer = false; pinta(); return; }
      const oj = e.target.closest("[data-ojo]");
      if (oj) {
        const i = +oj.dataset.ojo, c = w[i];
        if (!c.oculta && w.filter((x) => !x.oculta).length <= 1) return toast("Tiene que quedar al menos una columna a la vista");
        c.oculta = !c.oculta; restablecer = false; pinta();
        if (c.oculta && c.id === "pendiente") toast("Ojo: las tareas nuevas entran en «" + esc(c.t) + "». Si está oculta, no las vas a ver en el tablero.", 6000);
        return;
      }
      const rm = e.target.closest("[data-rm]"); if (rm && !rm.disabled) { w.splice(+rm.dataset.rm, 1); restablecer = false; pinta(); return; }
      if (e.target.closest("#cAdd")) {
        if (w.length >= MAX_COLS) return;
        const usados = new Set(w.map((c) => c.color)); const libre = Object.keys(COLORES_COL).find((k) => !usados.has(k)) || "gris";
        w.splice(w.length - 1, 0, { id: "c_" + Date.now().toString(36), t: "Nueva columna", color: libre, hint: "" }); restablecer = false; pinta();
        const ins = capa.querySelectorAll("[data-in]"); const el = ins[ins.length - 2]; if (el) { el.focus(); el.select(); }
        return;
      }
      if (e.target.closest("#cRes")) { w = COLS_DEF.map((c) => ({ ...c })); restablecer = true; pinta(); return; }
      if (e.target === capa || e.target.closest("#cX") || e.target.closest("#cC")) return capa.remove();
      if (e.target.closest("#cOk")) {
        if (w.some((c) => !c.t.trim())) return toast("Hay una columna sin nombre");
        const se = w.map((c) => c.id); const pierden = D.tareas.filter((t) => t.tablero === B.id && !se.includes(t.estado)).length;
        if (pierden && !confirm(`${pierden} tarea(s) quedan sin columna y vuelven a «${w[0].t.trim()}». ¿Seguimos?`)) return;
        try {
          await accion(restablecer ? { accion: "columnas", id: B.id, restablecer: true } : { accion: "columnas", id: B.id, columnas: w.map((c) => ({ id: c.id, t: c.t.trim(), color: c.color, hint: c.hint.trim(), ...(c.oculta ? { oculta: true } : {}) })) });
          capa.remove(); toast("Columnas actualizadas");
        } catch (err) { /* ya avisó */ }
      }
    });
  }

  // ---------- ⚡ tareas automáticas (solo administradores) ----------
  const ICONOS_REGLA = { presupuesto: "🧾", stock: "📦", venc: "📅", sims: "📶", emerg: "🚨", bateria: "🔋", resumen: "☀️" };
  const DETALLE_REGLA = {
    presupuesto: "Cuando entra en los servicios pendientes uno de «Serv. Téc. Oficina» o que pide presupuestar o cotizar, crea el post-it con la ficha del cliente.",
    stock: "Artículos del depósito por debajo del mínimo (Stock › Pedidos): una tarea por proveedor. Se tildan solos al marcarlos como pedidos.",
    venc: "Lo que entra en aviso o vence en Vencimientos. Va al responsable si usa el tablero; si no, a quien elijas. Se cierra sola al renovarlo.",
    sims: "Avisos de SIMs que dejan los instaladores y SIMs que figuran en stock y en un cliente a la vez. Se cierra sola al resolverse.",
    emerg: "Emergencias cargadas que nadie marcó como pasadas después de las horas que elijas. Se cierra sola al marcarla.",
    bateria: "Lee los avisos de batería baja que la estación manda a ventas@ y crea la tarjeta con los datos del cliente. Si vuelven a avisar y sigue abierta, le pega la nota REITERADO. Revisa cada 10 minutos mientras haya una APP o un panel abierto; no toca los mails.",
    resumen: "Notificación cada mañana (lun. a sáb., entre las 8 y las 9) a cada uno con sus tareas: abiertas, que vencen hoy, vencidas y para controlar.",
  };
  function editarReglas() {
    const w = JSON.parse(JSON.stringify(D.reglas));
    const compartidos = D.tableros.filter((b) => b.tipo === "compartido");
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:660px"><div class="m-head"><input value="Tareas automáticas" disabled style="border:none;color:var(--ink)">${q("auto")}<button type="button" class="x" id="rX">×</button></div>
      <div style="padding:0 18px 8px"><div class="small-note" style="margin-bottom:12px">La APP SAT carga sola estas tareas a partir de lo que ya pasa en la app. Quedan marcadas con ⚡ y se pueden editar.
        Revisa sola cada vez que alguien abre el tablero (como mucho cada 10 minutos) y tres veces por día.${D.autoUltima ? ` Última vez que cargó algo: ${cuando(D.autoUltima)}.` : ""}</div><div id="rL"></div></div>
      <div class="m-foot"><span class="small-note">Al prender una regla, la primera vez carga todo lo que ya esté pendiente.</span><span class="sp"></span><button type="button" class="btn2" id="rC">Cancelar</button><button type="button" class="btn-ok" id="rOk">Guardar</button></div></div>`;
    capas.appendChild(capa); const $ = (x) => capa.querySelector(x);
    const pinta = () => {
      $("#rL").innerHTML = Object.entries(w).map(([k, r]) => `<div class="regla ${r.on ? "" : "off"}"><div class="regla-h"><span class="ri">${ICONOS_REGLA[k] || "⚡"}</span>
          <div style="flex:1"><b>${esc((D.reglasNombres || {})[k] || k)}</b><div class="small-note" style="margin:0">${DETALLE_REGLA[k] || ""}</div></div>
          <label class="sw2"><input type="checkbox" data-on="${k}" ${r.on ? "checked" : ""}><span></span></label></div>
        <div class="regla-b">
          ${"tablero" in r ? `<label>Tablero<select data-k="${k}" data-f="tablero">${compartidos.map((b) => `<option value="${esc(b.id)}" ${b.id === r.tablero ? "selected" : ""}>${esc(b.emoji)} ${esc(b.nombre)}</option>`).join("")}</select></label>` : ""}
          ${"asignado" in r ? `<label>Asignar a<select data-k="${k}" data-f="asignado"><option value="">— elegí —</option>${D.participantes.map((m) => `<option ${m === r.asignado ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>` : ""}
          ${"horas" in r ? `<label>Horas sin pasar<input type="number" min="1" max="72" data-k="${k}" data-f="horas" value="${r.horas}"></label>` : ""}
          <button type="button" class="btn2 probar" data-probar="${k}">${k === "resumen" ? "▶ Mandarlo ahora" : "▶ Revisar ahora"}</button>
        </div></div>`).join("");
    };
    pinta();
    capa.addEventListener("change", (e) => {
      const on = e.target.dataset.on; if (on) { w[on].on = e.target.checked; pinta(); return; }
      const k = e.target.dataset.k, f = e.target.dataset.f; if (k) w[k][f] = e.target.type === "number" ? +e.target.value : e.target.value;
    });
    const guardarReglas = async () => {
      const falta = Object.entries(w).find(([k, r]) => r.on && "asignado" in r && !r.asignado && k !== "venc");
      if (falta) { toast(`Elegí a quién se le asigna «${esc((D.reglasNombres || {})[falta[0]] || falta[0])}»`); return false; }
      await accion({ accion: "reglas", reglas: w }); return true;
    };
    capa.addEventListener("click", async (e) => {
      if (e.target === capa || e.target.closest("#rX") || e.target.closest("#rC")) return capa.remove();
      const pr = e.target.closest("[data-probar]");
      if (pr) {
        pr.disabled = true; pr.textContent = "Revisando…";
        try {
          if (!(await guardarReglas())) { pr.disabled = false; pr.textContent = "▶ Revisar ahora"; return; }
          const d = await accion({ accion: "revisar_auto", regla: pr.dataset.probar }, { anim: true });
          const r = d.resultado || {};
          capa.remove();
          if (pr.dataset.probar === "presupuesto" && r.diag && !r.nuevas) {
            const g = r.diag;
            const msg = g.error ? `No pude leer los servicios: <b>${esc(g.error)}</b>`
              : `Leí <b>${g.leidos}</b> servicio(s) pendiente(s), <b>${g.deOficina}</b> para presupuestar (de oficina o que dicen presupuestar/cotizar), y ya tienen su post-it.<br><small>Columna de tipo: <b>${esc(g.columnaTipo || "no la encontré")}</b> · Tipos: ${g.tipos.map(([k, n]) => esc(k) + " (" + n + ")").join(" · ") || "ninguno"}<br>Origen: ${esc(g.archivo || "Drive")}${g.columnaTipo || !(g.columnas || []).length ? "" : "<br>Columnas: " + g.columnas.map(esc).join(", ")}</small>`;
            toast(msg, 12000);
            return;
          }
          if (pr.dataset.probar === "bateria" && r.mail && (r.mail.error || r.mail.sinConfigurar)) {
            toast(r.mail.sinConfigurar ? "Falta cargar la clave de la casilla en Vercel (MAIL_ESTACION_CLAVE)" : esc(r.mail.error), 12000);
            return;
          }
          toast(pr.dataset.probar === "resumen" ? (r.resumen ? `☀️ Se mandó el resumen a ${r.resumen} persona(s)` : "Hoy ya se mandó el resumen (o nadie tiene tareas)") : r.nuevas ? `⚡ Se cargaron <b>${r.nuevas}</b> tarea(s) nueva(s)` : r.cambios ? "⚡ Se actualizaron tareas automáticas" : "No hay nada nuevo para cargar");
        } catch (err) { pr.disabled = false; pr.textContent = "▶ Revisar ahora"; }
        return;
      }
      if (e.target.closest("#rOk")) { try { if (await guardarReglas()) { capa.remove(); toast("Tareas automáticas guardadas"); } } catch (err) { /* ya avisó */ } }
    });
  }

  // ---------- mi avatar ----------
  function editarAvatar() {
    const EMO = ["🙂", "😎", "🤓", "🦊", "🐱", "🐶", "🦉", "🐼", "🌻", "⚡", "🔧", "🎧", "☕", "🚀", "🌵", "🧉"];
    const BGS = ["#191816", "#7B4B94", "#2E86DE", "#17A2A0", "#D6336C", "#E8741E", "#5C7A8A", "#2E7D32", "#F0A800"];
    let w = { ...((D.avatares || {})[yo()] || {}) };
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal" style="max-width:420px"><div class="m-head"><input value="Mi avatar" disabled style="border:none;color:var(--ink)">${q("avatar")}<button type="button" class="x" id="vX">×</button></div>
      <div style="padding:0 18px 12px"><div class="av-prev" id="vP"></div>
        <input type="file" id="vF" accept="image/*" hidden><button type="button" class="btn-foto" id="vFb">📷 Subir una foto</button>
        ${window.TareasAvatares ? `<span class="m-lbl">Personajes</span><div class="av-opts av-dibs" id="vD"></div>` : ""}
        <span class="m-lbl">O elegí un dibujito</span><div class="av-opts" id="vE"></div>
        <span class="m-lbl">Color de fondo</span><div class="av-opts av-cols" id="vC"></div>
        <button type="button" class="btn2" id="vQ" style="width:100%;margin-top:4px">Volver a las iniciales</button>
        <div class="small-note" style="margin-top:8px">Se ve en tus tarjetas, comentarios y en los avisos de los demás.</div></div>
      <div class="m-foot"><span class="sp"></span><button type="button" class="btn2" id="vCa">Cancelar</button><button type="button" class="btn-ok" id="vOk">Guardar</button></div></div>`;
    capas.appendChild(capa); const $ = (x) => capa.querySelector(x);
    const pinta = () => {
      const bk = D.avatares[yo()]; D.avatares[yo()] = w; $("#vP").innerHTML = av(yo()); D.avatares[yo()] = bk;
      if ($("#vD")) $("#vD").innerHTML = window.TareasAvatares.ids.map((k) => `<button type="button" class="${w.dib === k ? "on" : ""}" data-vd="${k}" title="${esc(window.TareasAvatares.DIBUJOS[k].t)}" aria-label="${esc(window.TareasAvatares.DIBUJOS[k].t)}">${window.TareasAvatares.DIBUJOS[k].svg}</button>`).join("");
      $("#vE").innerHTML = EMO.map((e) => `<button type="button" class="${w.emoji === e && !w.foto && !w.dib ? "on" : ""}" data-ve="${e}">${e}</button>`).join("");
      $("#vC").innerHTML = BGS.map((c) => `<button type="button" class="${(w.bg || color(yo())) === c ? "on" : ""}" data-vc="${c}" style="background:${c}" aria-label="Color"></button>`).join("");
    };
    pinta();
    $("#vF").addEventListener("change", (e) => {
      const f = e.target.files[0]; if (!f) return; const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => { const lado = Math.min(img.width, img.height), cv = document.createElement("canvas"); cv.width = cv.height = 160;
        cv.getContext("2d").drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 160, 160);
        w = { foto: cv.toDataURL("image/jpeg", 0.82) }; URL.revokeObjectURL(url); pinta(); };
      img.src = url;
    });
    capa.addEventListener("click", async (e) => {
      if (e.target === capa || e.target.closest("#vX") || e.target.closest("#vCa")) return capa.remove();
      if (e.target.closest("#vFb")) return $("#vF").click();
      const vd = e.target.closest("[data-vd]"); if (vd) { w = { dib: vd.dataset.vd }; pinta(); return; }
      const ve = e.target.closest("[data-ve]"); if (ve) { w = { emoji: ve.dataset.ve, ...(w.bg ? { bg: w.bg } : {}) }; pinta(); return; }
      const vc = e.target.closest("[data-vc]"); if (vc) { w = { ...w, bg: vc.dataset.vc }; delete w.foto; delete w.dib; pinta(); return; }
      if (e.target.closest("#vQ")) { w = {}; pinta(); return; }
      if (e.target.closest("#vOk")) { try { await accion({ accion: "avatar", avatar: w }); capa.remove(); toast("Avatar actualizado"); } catch (err) { /* ya avisó */ } }
    });
  }

  // ---------- ayudas "?" con mini animación ----------
  const q = (k) => `<button type="button" class="q" data-help="${k}" aria-label="¿Cómo funciona?">?</button>`;
  const NOTA = () => `<div class="n"><i></i></div>`;
  const AYUDAS = {
    mover: { t: "Mover tareas", d: "Agarrá la nota y soltala en otra columna. En el celular, mantenela apretada un instante y arrastrá. Tocándola se abre el detalle.",
      h: `<div class="hs s-mover"><div class="c c1"></div><div class="c c2"></div><div class="c c3"></div>${NOTA()}<div class="cur"></div></div>` },
    tableros: { t: "Tableros", d: "Ves solo los tableros donde participás. Los compartidos los ven sus integrantes; los privados 🔒, solo vos. Con + Nuevo tablero armás uno.",
      h: `<div class="hs s-tab"><div class="chip t1"></div><div class="chip t2"></div><div class="chip t3"></div><div class="hl"></div><span class="lk">🔒</span>
        <div class="g g1">${NOTA()}<div class="n" style="left:64px;top:6px"><i></i></div></div>
        <div class="g g2"><div class="n" style="left:30px;top:6px;background:#D3E8FF"><i></i></div><div class="n" style="left:100px;top:6px;background:#D3E8FF"><i></i></div><div class="n" style="left:170px;top:6px"><i></i></div></div>
        <div class="g g3"><div class="n" style="left:90px;top:6px;background:#FFDDBD"><i></i></div></div></div>` },
    filtros: { t: "Filtros", d: "Mostrá solo tus tareas, las que pediste, las que tenés que controlar o las vencidas. Tocando las caritas ves las de una persona.",
      h: `<div class="hs s-fil"><div class="chip f1"></div><div class="chip f2"></div><div class="chip f3"></div><div class="n a"><i></i></div><div class="n b"><i></i></div><div class="n c4"><i></i></div><div class="n d"><i></i></div><div class="cur"></div></div>` },
    control: { t: "Realizada → Terminada", d: "Cuando quien la hace la pasa a Realizada, le queda a quien la pidió: la controla y la da por Terminada, o la devuelve con un comentario.",
      h: `<div class="hs s-ctl"><div class="c c1"></div><div class="c c3"></div>${NOTA()}<div class="ok">✓ Terminar</div><div class="chk">✓</div></div>` },
    menciones: { t: "Mencionar con @", d: "En un comentario escribí @ y el nombre: a esa persona le llega el aviso aunque no esté asignada a la tarea.",
      h: `<div class="hs s-men"><div class="in"></div><span class="tx">@Bre</span><span class="tx2">@Brenda fijate esto</span><div class="dd"><span>BR</span><b>Brenda</b></div><span class="bell">🔔</span><span class="who">Brenda</span></div>` },
    repetir: { t: "Tareas que se repiten", d: "Si la tarea se repite cada semana o cada mes, al terminarla la APP crea sola la próxima, con la nueva fecha y el checklist destildado.",
      h: `<div class="hs s-rep"><div class="c c1"></div><div class="c c3"></div><div class="n v"><i></i></div><div class="n nu"><i></i></div><span class="r">🔁</span><span class="fe">vence lun 08/12</span></div>` },
    adjuntos: { t: "Adjuntos", d: "Sumá fotos o PDF a la tarea (presupuestos, facturas, fotos de la obra). También podés pegar una captura de pantalla con Ctrl+V. Tocá la miniatura para verla grande.",
      h: `<div class="hs s-adj"><div class="nb"></div><span class="clip">📎</span><div class="th"></div><span class="cnt">📎 1</span></div>` },
    cliente: { t: "Vincular un cliente", d: "Buscá por nombre o número de cliente. Con Ver ficha tenés dirección y teléfono sin salir de la tarea.",
      h: `<div class="hs s-cli"><div class="nb"><span class="cc">🏢 Rioja 1450</span></div><div class="fi"><b>Rioja 1450</b><span style="top:26px;width:80px"></span><span style="top:38px;width:60px"></span><span style="top:50px;width:86px"></span><span style="top:68px;width:70px"></span><span style="top:80px;width:50px"></span></div><div class="cur"></div></div>` },
    auto: { t: "Tareas automáticas ⚡", d: "La APP SAT carga sola tareas desde los servicios de oficina, Stock, Vencimientos, SIMs y Emergencias. Quedan marcadas y se pueden editar; muchas se cierran solas cuando se resuelve el origen.",
      h: `<div class="hs s-auto"><div class="bot">APP</div><div class="c"></div><div class="nb"><span class="tg">⚡ Stock</span><span class="ln l1"></span><span class="ln l2"></span><span class="ln l3"></span><span class="cb">Cargada por la APP SAT</span></div></div>` },
    avatar: { t: "Tu avatar", d: "Subí una foto o elegí un dibujito con color. Se ve en tus tareas, comentarios y en los avisos de los demás.",
      h: `<div class="hs s-av"><div class="ci a1">SE</div><div class="ci a2">🦊</div><div class="ci a3"></div><span class="lb">Iniciales → dibujito → foto</span></div>` },
  };
  let ayudaEl = null, ayudaBtn = null, ayudaDesde = 0;
  function mostrarAyuda(btn) {
    const a = AYUDAS[btn.dataset.help]; if (!a) return;
    if (ayudaBtn === btn && ayudaEl) return;
    ocultarAyuda(); ayudaBtn = btn; ayudaDesde = Date.now(); btn.classList.add("on");
    ayudaEl = document.createElement("div"); ayudaEl.className = "ayuda"; ayudaEl.setAttribute("role", "tooltip");
    ayudaEl.innerHTML = a.h + `<h4>${a.t}</h4><p>${a.d}</p>`; capas.appendChild(ayudaEl);
    const r = btn.getBoundingClientRect(), w = 272, h = ayudaEl.offsetHeight;
    const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8); let y = r.bottom + 10, arriba = false;
    if (y + h > innerHeight - 8) { y = r.top - h - 10; arriba = true; }
    ayudaEl.style.left = x + "px"; ayudaEl.style.top = Math.max(8, y) + "px";
    ayudaEl.animate([{ opacity: 0, transform: `translateY(${arriba ? 6 : -6}px) scale(.94)` }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.9,.3,1.1)" });
  }
  function ocultarAyuda() { if (ayudaBtn) ayudaBtn.classList.remove("on"); if (ayudaEl) ayudaEl.remove(); ayudaEl = null; ayudaBtn = null; }
  const enTk = (el) => el && el.closest && el.closest(".tk");
  document.addEventListener("mouseover", (e) => { const b = e.target.closest && e.target.closest(".tk .q"); if (b) mostrarAyuda(b); else if (ayudaBtn && !matchMedia("(hover:none)").matches) ocultarAyuda(); });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".tk .q");
    if (b) { e.preventDefault(); e.stopPropagation(); if (ayudaBtn === b) { if (Date.now() - ayudaDesde > 450) ocultarAyuda(); } else mostrarAyuda(b); return; }
    if (ayudaBtn && enTk(e.target)) ocultarAyuda();
  }, true);
  addEventListener("scroll", () => ayudaBtn && ocultarAyuda(), true);

  let tt;
  function toast(html, ms, acc) {
    capas.querySelectorAll(".toast").forEach((x) => x.remove());
    const el = document.createElement("div"); el.className = "toast"; el.innerHTML = html; capas.appendChild(el);
    if (acc) {
      const b = document.createElement("button"); b.type = "button"; b.className = "toast-acc"; b.textContent = acc.txt; el.appendChild(b);
      b.addEventListener("click", () => { el.remove(); clearTimeout(tt); acc.fn(); });
    }
    clearTimeout(tt); tt = setTimeout(() => el.remove(), ms || (acc ? 7000 : 3400));
  }

  // Pegar una captura con el tablero a la vista (sin ninguna tarea abierta): crea una tarea nueva con la imagen adjunta.
  function pegarEnTablero(e) {
    if (!visible || !D || !raiz || !raiz.offsetParent || !e.clipboardData) return;
    if (capas.querySelector(".capa,.cartel-capa,.visor")) return; // hay algo abierto: ese se encarga
    const fs = [...e.clipboardData.items].filter((it) => it.kind === "file" && (it.type.startsWith("image/") || it.type === "application/pdf")).map((it) => it.getAsFile()).filter(Boolean);
    if (!fs.length) return;
    e.preventDefault();
    abrir(null, { pegar: fs });
    toast("Captura pegada en una tarea nueva: escribí qué hay que hacer");
  }
  // ---------- ⌨ atajos de teclado (PC) ----------
  // Con el tablero a la vista y sin estar escribiendo en un casillero:
  //   N nueva · D dictar · / buscar · flechas elegir post-it (o pasar el mouse) · Enter abrir
  //   T terminar · Shift+→/← mover de columna · 1-9 mover a la columna · A archivar
  //   Z (o Ctrl+Z) deshacer · C vista compacta · ? ayuda · Esc soltar
  let selId = null;
  const ATAJOS = [
    ["N", "Nueva tarea"], ["D", "Dictar una tarea nueva 🎤"], ["/", "Buscar"],
    ["← ↑ → ↓", "Elegir un post-it (o pasá el mouse por encima)"], ["Enter", "Abrir el post-it elegido"],
    ["T", "Terminar (si la pidió otro, pasa a «Realizada» para que la controle)"],
    ["Shift + → / ←", "Mover a la columna siguiente / anterior"], ["1 … 9", "Mover a esa columna"],
    ["A", "Archivar"], ["Z  ·  Ctrl + Z", "Deshacer el último movimiento"], ["C", "Vista compacta / notas"],
    ["Ctrl + Enter", "Guardar la tarea (con la tarea abierta)"], ["Esc", "Cerrar / soltar el post-it"], ["?", "Ver esta ayuda"],
  ];
  const enCampo = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  const tableroALaVista = () => visible && raiz && board && document.body.contains(board) && raiz.offsetParent !== null;
  const hayAlgoAbierto = () => !!(capas && capas.querySelector(".capa,.cartel-capa,.visor"));
  function marcarSel(scroll) {
    if (!board) return;
    board.querySelectorAll(".task.tk-sel").forEach((x) => x.classList.remove("tk-sel"));
    if (!selId) return;
    const el = selTask(selId);
    if (!el) { selId = null; return; }
    el.classList.add("tk-sel");
    if (scroll) el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }
  function navegar(dx, dy) {
    const cols = [...board.querySelectorAll(".col:not(.plegada)")].map((c) => [...c.querySelectorAll(".task")]);
    const llenas = cols.map((c, i) => (c.length ? i : -1)).filter((i) => i >= 0);
    if (!llenas.length) return;
    let ci = -1, ri = 0;
    cols.forEach((c, i) => { const k = c.findIndex((el) => el.dataset.id === selId); if (k >= 0) { ci = i; ri = k; } });
    if (ci < 0) { selId = cols[llenas[0]][0].dataset.id; marcarSel(true); return; }
    if (dy) ri = Math.max(0, Math.min(cols[ci].length - 1, ri + dy));
    if (dx) {
      let j = ci + dx;
      while (j >= 0 && j < cols.length && !cols[j].length) j += dx;
      if (j >= 0 && j < cols.length) { ci = j; ri = Math.min(ri, cols[ci].length - 1); }
    }
    selId = cols[ci][ri].dataset.id; marcarSel(true);
  }
  // Mueve un post-it a otra columna (lo mismo que arrastrarlo), con «Deshacer».
  function moverA(t, estado, texto) {
    if (!t || t.estado === estado) return;
    const antes = {}; board.querySelectorAll(".task").forEach((el) => (antes[el.dataset.id] = el.getBoundingClientRect()));
    const estadoViejo = t.estado, ordenViejo = D.tareas.filter((x) => x.tablero === t.tablero && x.estado === estadoViejo).sort((a, b) => a.orden - b.orden).map((x) => x.id);
    const orden = [t.id, ...D.tareas.filter((x) => x.tablero === t.tablero && x.estado === estado && x.id !== t.id).sort((a, b) => a.orden - b.orden).map((x) => x.id)];
    t.estado = estado; orden.forEach((id, i) => { const x = tarea(id); if (x) x.orden = i; });
    renderAnim(t.id, null, antes); marcarSel(false); sonar(estado === "terminada" ? "ok" : "");
    if (estado === "realizada" && t.creador && t.creador !== yo() && t.creador !== BOT) toast(`Le avisamos a <b>${esc(t.creador)}</b> para que la controle`);
    const previas = new Set(D.tareas.map((x) => x.id));
    accion({ accion: "mover", id: t.id, estado, orden }, { anim: t.id }).then((d) => {
      const nueva = d.tareas.find((x) => !previas.has(x.id) && x.repetir);
      if (nueva) toast(`🔁 La APP SAT creó la próxima · vence <b>${fmtFecha(nueva.vence)}</b>`);
      else ofrecerDeshacer(t.id, estadoViejo, ordenViejo, (texto || `Pasó a <b>${esc(nombreCol(estado))}</b>`) + (colOculta(estado) ? ` <small>(columna oculta)</small>` : ""));
    }).catch(() => {});
  }
  function terminarSel(t) {
    const ids = colsDe(actual()).map((c) => c.id);
    // Si la pidió otra persona, primero pasa a «Realizada» para que la controle quien la pidió.
    const paraControl = ids.includes("realizada") && t.estado !== "realizada" && t.creador && t.creador !== yo() && t.creador !== BOT;
    const destino = paraControl ? "realizada" : ids.includes("terminada") ? "terminada" : ids[ids.length - 1];
    if (t.estado === destino) { toast("Ya está en <b>" + esc(nombreCol(destino)) + "</b>"); return; }
    moverA(t, destino, destino === "terminada" ? "Tarea terminada ✓" : `Pasó a <b>${esc(nombreCol(destino))}</b>`);
  }
  function verAtajos() {
    const capa = document.createElement("div"); capa.className = "capa";
    capa.innerHTML = `<div class="modal atajos" style="max-width:520px"><div class="m-head"><input value="⌨ Atajos de teclado" disabled style="border:none;color:var(--ink)"><button type="button" class="x" id="atX">×</button></div>
      <div style="padding:4px 18px 18px"><table class="atajos-t">${ATAJOS.map(([k, d]) => `<tr><td>${k.split("  ·  ").map((x) => x.split(" ").map((y) => (y === "+" || y === "…" ? y : `<kbd>${esc(y)}</kbd>`)).join(" ")).join(" · ")}</td><td>${esc(d)}</td></tr>`).join("")}</table>
      <div class="small-note" style="margin-top:10px">Funcionan con el tablero a la vista y sin estar escribiendo en un casillero.</div></div></div>`;
    capas.appendChild(capa);
    const cerrar = () => { capa.remove(); document.removeEventListener("keydown", k); };
    const k = (e) => { if (e.key === "Escape" || e.key === "?") { e.preventDefault(); e.stopPropagation(); cerrar(); } };
    document.addEventListener("keydown", k, true);
    capa.addEventListener("click", (e) => { if (e.target === capa || e.target.closest("#atX")) cerrar(); });
  }
  function atajo(e) {
    if (!tableroALaVista() || e.defaultPrevented || e.altKey) return;
    if (enCampo(document.activeElement) || hayAlgoAbierto()) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (k === "z" || k === "Z")) { if (ultimoDeshacer) { e.preventDefault(); ultimoDeshacer(); } return; }
    if (ctrl) return;
    const t = selId ? tarea(selId) : null;
    const hecho = () => e.preventDefault();
    if (k === "?") { hecho(); verAtajos(); }
    else if (k === "n" || k === "N") { hecho(); abrir(null); }
    else if ((k === "d" || k === "D") && vozDisponible()) { hecho(); abrir(null, { dictar: true }); }
    else if (k === "/" || k === "f" || k === "F") { const b = raiz.querySelector('[data-r="buscar"]'); if (b) { hecho(); b.focus(); b.select(); } }
    else if (k === "c" || k === "C") { hecho(); pref.set("compacta", !pref.get("compacta", false)); render(); }
    else if ((k === "z" || k === "Z") && ultimoDeshacer) { hecho(); ultimoDeshacer(); }
    else if (k === "Escape" && selId) { selId = null; marcarSel(false); }
    else if (k.startsWith("Arrow") && !(e.shiftKey && t && (k === "ArrowRight" || k === "ArrowLeft"))) {
      hecho(); navegar(k === "ArrowRight" ? 1 : k === "ArrowLeft" ? -1 : 0, k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0);
    } else if (!t) return;
    else if (k === "Enter" || k === "e" || k === "E") { hecho(); abrir(t); }
    else if (k === "t" || k === "T") { hecho(); terminarSel(t); }
    else if (e.shiftKey && (k === "ArrowRight" || k === "ArrowLeft")) {
      hecho();
      const ids = colsVisibles(actual()).map((c) => c.id), i = ids.indexOf(t.estado) + (k === "ArrowRight" ? 1 : -1);
      if (i >= 0 && i < ids.length) moverA(t, ids[i]);
    } else if (/^[1-9]$/.test(k) || /^Digit[1-9]$/.test(e.code || "")) {
      const n = /^[1-9]$/.test(k) ? +k : +e.code.slice(5);
      const cs = colsVisibles(actual());
      if (n <= cs.length) { hecho(); moverA(t, cs[n - 1].id); }
    } else if (k === "a" || k === "A") {
      hecho();
      if (!confirm(`¿Archivar «${t.titulo}»? Deja de verse en el tablero.`)) return;
      const estadoViejo = t.estado;
      accion({ accion: "archivar", id: t.id }).then(() => toast("Tarea archivada", 0, { txt: "↩ Deshacer", fn: ultimoDeshacer = () => { ultimoDeshacer = null; accion({ accion: "restaurar", id: t.id, estado: estadoViejo, deshacer: true }, { anim: t.id }).then(() => toast("Listo, volvió al tablero")).catch(() => {}); } })).catch(() => {});
    }
  }
  document.addEventListener("keydown", atajo);
  // Pasar el mouse por un post-it también lo elige (así T, A, Enter… actúan sobre ese).
  document.addEventListener("mouseover", (e) => {
    if (!board || !matchMedia("(hover: hover)").matches) return;
    const el = e.target.closest && e.target.closest(".task");
    if (el && board.contains(el) && el.dataset.id !== selId) { selId = el.dataset.id; marcarSel(false); }
  });

  // ---------- API pública ----------
  function iniciar(op) {
    opciones = op || {};
    if (!capas) { capas = document.createElement("div"); capas.className = "tk tk-capas"; document.body.appendChild(capas); document.addEventListener("paste", pegarEnTablero); }
    raiz = typeof opciones.raiz === "string" ? document.querySelector(opciones.raiz) : opciones.raiz;
  }
  async function mostrar() {
    if (!raiz) return;
    visible = true;
    if (!D) raiz.innerHTML = `<p class="tk-cargando">Cargando tareas…</p>`;
    try { await cargar(); render(); }
    catch (e) { raiz.innerHTML = `<p class="tk-cargando">${esc(e.sinAcceso ? e.message : "No se pudo cargar el tablero: " + e.message)}</p>`; return; }
    clearInterval(timerRefresco);
    timerRefresco = setInterval(async () => {
      if (!visible || document.hidden || drag || capas.querySelector(".capa,.cartel-capa")) return;
      const antes = JSON.stringify(D && D.tareas);
      try { await cargar(); if (JSON.stringify(D.tareas) !== antes) renderAnim(null); } catch (e) { /* sin señal: se reintenta */ }
    }, 40000);
  }
  function ocultar() { visible = false; clearInterval(timerRefresco); if (raiz && raiz.classList.contains("apaisado")) salirApaisado(); }
  // Al iniciar sesión: { acceso } dice si la persona usa el tablero; { cartel } si se mostraron novedades.
  async function alEntrar() {
    try { await cargar(); } catch (e) { return { acceso: false, cartel: false, error: e.message }; }
    vigilarPedidos();
    return { acceso: true, cartel: cartel() };
  }
  // El programador de GitHub corre solo unas pocas veces por día: mientras alguien de la oficina tenga
  // abierta la APP o el panel (aunque esté en otra ventana), se piden desde acá los mails de la estación
  // y los «Recordar en 1 hora» que ya cumplieron. Una sola vez por navegador, aunque haya varias pestañas.
  let timerPedidos = null;
  const PEDIDOS = [{ solo: "mails", k: "tareas_mails_ultima", cada: 10 * 60e3 }, { solo: "recordatorios", k: "recordatorios_ultima", cada: 2 * 60e3 }];
  function vigilarPedidos() {
    if (timerPedidos) return;
    const pedir = () => {
      if (navigator.onLine === false) return;
      PEDIDOS.forEach((p) => {
        try { const u = Number(localStorage.getItem(p.k)) || 0, ya = Date.now(); if (ya - u < p.cada && u <= ya) return; localStorage.setItem(p.k, String(ya)); } catch (e) { return; }
        fetch("/api/cron-diario?solo=" + p.solo, { cache: "no-store" }).catch(() => { /* en la próxima */ });
      });
    };
    setTimeout(pedir, 5000);
    timerPedidos = setInterval(pedir, 30e3);
  }
  window.Tareas = { iniciar, mostrar, ocultar, alEntrar, contarAvisos, refrescar: async () => { await cargar(); if (visible) render(); } };
})();
