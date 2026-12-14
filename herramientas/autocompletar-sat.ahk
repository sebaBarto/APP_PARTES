; =====================================================================
;  AUTOCOMPLETAR SISTEMA SAT  ·  desde los partes de la APP SAT
;  Requiere AutoHotkey v2 (gratis: https://www.autohotkey.com)
;
;  Uso: abrí el servicio en el sistema SAT (ventana «SERVICIO TECNICO de ...»),
;  quedate en la solapa «Datos Servicio» y apretá  Ctrl + Shift + V.
;  Completa: Fecha Solución, Horas Empleadas, Técnicos, Con/Sin cargo,
;  Tarea Realizada y Observaciones para Informe. NO toca «Ingresar Solución»:
;  eso lo revisás y lo apretás vos.
;
;  Ctrl + Shift + D (con la ficha abierta) guarda un diagnóstico en el Escritorio
;  por si algún casillero no se llena: mandáselo a Claudio.
;
;  Además, cada 30 segundos pregunta a la APP si alguien tocó «📤 Guardar en la APP» en el
;  panel de admin. Si hay un pedido: F7 en el sistema SAT (exportar pendientes a la APP),
;  responde «Sí» a «¿Actualiza?» (o a «¿Exportar igualmente?»), «No» a «¿Ver el archivo
;  creado?», abre el calendario (F4), toca «Guardar Automático» y avisa al panel cómo le fue.
; =====================================================================
#Requires AutoHotkey v2.0
#SingleInstance Force
SetTitleMatchMode 2

global VERSION := "1.6"
global CARPETA := A_AppData "\SAT Autocompletar"
global INI := CARPETA "\config.ini"
global VENTANA := "SERVICIO TECNICO de"
global SAT_EXE := "ahk_exe SistemaSatTecnico.exe"
DirCreate CARPETA

; Medidas de la ficha tal como se ve en la captura de referencia (ventana de 1040 x 597).
; Cada punto cae ADENTRO del casillero; el programa busca el control que está ahí.
global REF_W := 1040, REF_H := 597
global PUNTOS := Map(
  "nro",      [590, 69],
  "fecha",    [760, 187],
  "horas",    [935, 187],
  "tec1",     [862, 290],
  "tec2",     [862, 314],
  "tec3",     [862, 338],
  "tec4",     [862, 362],
  "con",      [621, 394],
  "sin",      [711, 394],
  "tarea",    [150, 488],
  "obs",      [440, 488]
)

A_IconTip := "Autocompletar sistema SAT (Ctrl+Shift+V)"
A_TrayMenu.Delete()
A_TrayMenu.Add("Autocompletar la ficha abierta (Ctrl+Shift+V)", (*) => Autocompletar())
A_TrayMenu.Add("Formato de las horas…", (*) => ElegirFormatoHoras())
A_TrayMenu.Add("Cambiar la llave de la APP…", (*) => PedirLlave(true))
A_TrayMenu.Add("Diagnóstico de la ficha (Ctrl+Shift+D)", (*) => Diagnostico())
A_TrayMenu.Add("Guardar servicios en la APP ahora", (*) => GuardarAhoraAMano())
A_TrayMenu.Add()
A_TrayMenu.Add("Recargar (después de actualizar)", (*) => Reload())
A_TrayMenu.Add("Salir", (*) => ExitApp())
A_TrayMenu.Default := "Autocompletar la ficha abierta (Ctrl+Shift+V)"

; Si el sistema SAT corre «como administrador», Windows no deja que un programa común le mande
; teclas: hace falta que este también corra como administrador (se recuerda la elección).
if (!A_IsAdmin && IniRead(INI, "general", "como_admin", "0") = "1") {
  try Run '*RunAs "' A_AhkPath '" /restart "' A_ScriptFullPath '"'
  ExitApp
}
if (Llave() = "")
  PedirLlave(false)
UnaSolaCopia()
SetTimer VigilarElevado, 1500
SetTimer RevisarPedidos, 30000
SetTimer RevisarPedidos, -5000   ; la primera, enseguida
TrayTip "Listo. Abrí un servicio en el sistema SAT y apretá Ctrl+Shift+V.", "Autocompletar SAT", "Mute"

#HotIf EnFicha()
^+v::Autocompletar()
^+d::Diagnostico()
#HotIf

; ---------------------------------------------------------------------
; La ficha puede ser una ventana suelta o una ventana ADENTRO del sistema SAT (MDI).
BuscarFicha() {
  ; 1) ventana suelta
  if (h := WinExist(VENTANA))
    return h
  ; 2) ventana hija dentro de la ventana activa (o de cualquier ventana)
  lista := []
  try lista.Push(WinExist("A"))
  for w in WinGetList()
    lista.Push(w)
  for w in lista {
    try {
      for c in WinGetControlsHwnd(w)
        if InStr(WinGetTitle(c), VENTANA)
          return c
    }
  }
  return 0
}
EnFicha() {
  try {
    a := WinExist("A")
    if InStr(WinGetTitle(a), VENTANA)
      return true
    for c in WinGetControlsHwnd(a)
      if InStr(WinGetTitle(c), VENTANA)
        return true
  }
  return false
}
; ¿El programa de la ventana activa corre como administrador?
ProcesoElevado(pid) {
  hP := DllCall("OpenProcess", "UInt", 0x1000, "Int", 0, "UInt", pid, "Ptr")
  if !hP
    return false
  elev := 0, hT := 0
  if DllCall("advapi32\OpenProcessToken", "Ptr", hP, "UInt", 0x8, "Ptr*", &hT) {
    buf := Buffer(4, 0), largo := 0
    if DllCall("advapi32\GetTokenInformation", "Ptr", hT, "Int", 20, "Ptr", buf, "UInt", 4, "UInt*", &largo)
      elev := NumGet(buf, 0, "UInt")
    DllCall("CloseHandle", "Ptr", hT)
  }
  DllCall("CloseHandle", "Ptr", hP)
  return elev != 0
}
VigilarElevado() {
  static avisado := false
  if (A_IsAdmin || avisado)
    return
  try {
    a := WinExist("A")
    t := WinGetTitle(a)
    esSat := InStr(t, VENTANA) || InStr(t, "SAT")
    if !esSat
      return
    if !ProcesoElevado(WinGetPID(a))
      return
  } catch
    return
  avisado := true
  if (MsgBox("El sistema SAT está abierto «como administrador», y así Windows no me deja completarlo.`n`n¿Me reinicio como administrador? (Windows te va a pedir permiso; lo recuerdo para la próxima.)", "Autocompletar SAT", "YesNo Icon?") = "Yes") {
    IniWrite "1", INI, "general", "como_admin"
    try Run '*RunAs "' A_AhkPath '" /restart "' A_ScriptFullPath '"'
    ExitApp
  }
}

; ---------------------------------------------------------------------
Llave() => IniRead(INI, "general", "llave", "")
Servidor() => IniRead(INI, "general", "servidor", "https://app-partes-sat15.vercel.app")

PedirLlave(cambiar) {
  r := InputBox("Pegá la llave que generaste en el panel de admin de la APP`n(Panel de admin → botón «🧩 Autocompletar SAT» de arriba).", "Autocompletar SAT · llave", "w460 h150")
  if (r.Result = "OK" && Trim(r.Value) != "") {
    IniWrite Trim(r.Value), INI, "general", "llave"
    MsgBox "Llave guardada.", "Autocompletar SAT", "Iconi T3"
  } else if (!cambiar) {
    MsgBox "Sin la llave no puedo leer los partes. Podés cargarla después desde el ícono de la bandeja.", "Autocompletar SAT", "Icon!"
  }
}

ElegirFormatoHoras() {
  actual := IniRead(INI, "general", "formato_horas", "h.mm")
  r := InputBox("¿Cómo carga las horas el sistema?`n  h.mm   → 1.20  (1 hora 20 minutos)`n  h:mm   → 1:20`n  hh:mm  → 01:20`n  decimal → 1,33", "Formato de las horas", "w380 h210", actual)
  if (r.Result = "OK" && RegExMatch(r.Value, "^(h\.mm|h:mm|hh:mm|decimal)$"))
    IniWrite r.Value, INI, "general", "formato_horas"
}

; ---------- pedir el parte a la APP ----------
Pedir(metodo, ruta, cuerpo := "") {
  req := ComObject("WinHttp.WinHttpRequest.5.1")
  req.SetTimeouts(5000, 5000, 15000, 20000)
  req.Open(metodo, Servidor() ruta, false)
  req.SetRequestHeader("Authorization", "Bearer " Llave())
  if (cuerpo != "")
    req.SetRequestHeader("Content-Type", "application/json")
  req.Send(cuerpo)
  return { status: req.Status, texto: req.ResponseText }
}

Desescapar(v) {
  v := StrReplace(v, "\\", Chr(1))
  v := StrReplace(v, "\n", "`r`n")
  return StrReplace(v, Chr(1), "\")
}

LeerPartes(texto) {
  partes := [], actual := 0
  for linea in StrSplit(texto, "`n", "`r") {
    if (linea = "---") {
      actual := Map(), partes.Push(actual)
      continue
    }
    if (!IsObject(actual) || !InStr(linea, "="))
      continue
    p := InStr(linea, "=")
    actual[SubStr(linea, 1, p - 1)] := Desescapar(SubStr(linea, p + 1))
  }
  return partes
}

; ---------- encontrar los casilleros de la ficha ----------
; Qué tipo de control se espera en cada punto: si lo que hay ahí no es de ese tipo, se descarta
; (así no «completa» un marco o un fondo y avisa que lo hizo).
TipoEsperado(clave) {
  if InStr(clave, "tec")
    return "combo"
  if (clave = "con" || clave = "sin")
    return "opcion"
  if (clave = "nro")
    return ""
  return "texto"
}
EsDelTipo(h, tipo) {
  if (tipo = "")
    return true
  try cls := WinGetClass(h)
  catch
    return false
  switch tipo {
    case "combo":
      if InStr(cls, "COMBO")
        return true
      try return InStr(WinGetClass(DllCall("GetParent", "Ptr", h, "Ptr")), "COMBO")
      return false
    case "opcion":
      return InStr(cls, "OPTION") || InStr(cls, "BUTTON") || InStr(cls, "RADIO") || InStr(cls, "CHECK")
    case "texto":
      return (InStr(cls, "EDIT") || InStr(cls, "TEXT") || InStr(cls, "MASK") || InStr(cls, "DATE") || InStr(cls, "PICK"))
        && !InStr(cls, "STATIC") && !InStr(cls, "LABEL")
  }
  return true
}
; El control más chico que contiene el punto (coordenadas de pantalla) y es del tipo esperado.
ControlEnPunto(hwndVentana, px, py, tipo, ww, wh) {
  mejor := 0, area := 0x7FFFFFFF
  for h in WinGetControlsHwnd(hwndVentana) {
    try {
      if !ControlGetVisible(h)
        continue
      WinGetPos &x, &y, &w, &hh, h
    } catch
      continue
    if (px >= x && px <= x + w && py >= y && py <= y + hh && w * hh < area && w * hh < ww * wh / 4 && EsDelTipo(h, tipo))
      mejor := h, area := w * hh
  }
  return mejor
}
ControlEn(hwndVentana, clave, tipo := "auto") {
  ; Los casilleros del sistema NO se mueven ni se agrandan cuando la ficha se maximiza:
  ; quedan fijos respecto de la esquina de adentro de la ventana. Por eso se mide desde ahí
  ; (la captura de referencia tenía 8 px de borde y 31 de barra de título), probando unos
  ; pocos píxeles alrededor por si el borde de Windows es distinto.
  WinGetPos &wx, &wy, &ww, &wh, hwndVentana
  cx := wx + 8, cy := wy + 31
  try WinGetClientPos &cx, &cy, , , hwndVentana
  pt := PUNTOS[clave]
  if (tipo = "auto")
    tipo := TipoEsperado(clave)
  for d in [[0,0], [0,4], [0,-4], [7,0], [-7,0], [0,8], [0,-8], [7,8], [-7,-8]]
    if (h := ControlEnPunto(hwndVentana, cx + pt[1] - 8 + d[1], cy + pt[2] - 31 + d[2], tipo, ww, wh))
      return h
  ; último intento: la medida vieja, proporcional al tamaño de la ventana
  return ControlEnPunto(hwndVentana, wx + Round(pt[1] * ww / REF_W), wy + Round(pt[2] * wh / REF_H), tipo, ww, wh)
}

; El casillero de texto que está a la derecha de un rótulo («Monto:», «Forma Pago:»).
CampoAlLadoDe(hwndVentana, rotulo) {
  lbl := 0
  for h in WinGetControlsHwnd(hwndVentana) {
    try {
      if (ControlGetVisible(h) && InStr(WinGetClass(h), "STATIC") && RegExReplace(Trim(ControlGetText(h)), ":$") = rotulo) {
        lbl := h
        break
      }
    }
  }
  if !lbl
    return 0
  WinGetPos &lx, &ly, &lw, &lh, lbl
  mejor := 0, dist := 0x7FFFFFFF
  for h in WinGetControlsHwnd(hwndVentana) {
    try {
      cls := WinGetClass(h)
      if (!ControlGetVisible(h) || !(InStr(cls, "EDIT") || InStr(cls, "TEXT") || InStr(cls, "COMBO")))
        continue
      padre := ""
      try padre := WinGetClass(DllCall("GetParent", "Ptr", h, "Ptr"))
      if InStr(padre, "COMBO")
        continue   ; la cajita interna de un desplegable: se usa el desplegable
      WinGetPos &x, &y, &w, &hh, h
    } catch
      continue
    medio := y + hh / 2
    if (x >= lx + lw - 4 && medio >= ly - 4 && medio <= ly + lh + 4 && x - lx < dist)
      mejor := h, dist := x - lx
  }
  return mejor
}

; Si el punto cayó en la cajita de texto de un desplegable, devolver el desplegable.
ComboDe(h) {
  if !h
    return 0
  try {
    if InStr(WinGetClass(h), "COMBOBOX")
      return h
    p := DllCall("GetParent", "Ptr", h, "Ptr")
    if (p && InStr(WinGetClass(p), "COMBOBOX"))
      return p
  }
  return h
}

Normalizar(s) {
  s := StrLower(Trim(s))
  for a, b in Map("á","a","é","e","í","i","ó","o","ú","u","ü","u","ñ","n")
    s := StrReplace(s, a, b)
  return RegExReplace(s, "\s+", " ")
}

; Busca en el desplegable de técnicos el que corresponde al nombre de la APP.
; Se puede forzar en config.ini, sección [tecnicos]:  Cristian=Cristian Procopio
; Nombres de la APP que en el sistema son ambiguos (hay más de uno parecido).
global ALIAS_TECNICOS := Map(
  "cristian", "Cristian Alberto Rossetti"    ; es el 109 (no confundir con 17 - Cristian Procopio)
)
BuscarTecnico(items, nombreApp) {
  forzado := IniRead(INI, "tecnicos", nombreApp, "")
  if (forzado = "" && ALIAS_TECNICOS.Has(Normalizar(nombreApp)))
    forzado := ALIAS_TECNICOS[Normalizar(nombreApp)]
  buscado := Normalizar(forzado != "" ? forzado : nombreApp)
  palabras := StrSplit(buscado, " ")
  candidatos := []
  for i, it in items {
    limpio := Normalizar(RegExReplace(it, "^\s*\d+\s*-\s*"))
    if (limpio = buscado)
      return i
    todas := true
    for w in palabras
      if !InStr(" " limpio " ", " " w " ")
        todas := false
    if todas
      candidatos.Push(i)
  }
  if (candidatos.Length = 1)
    return candidatos[1]
  if (candidatos.Length = 0 && palabras.Length > 2) {   ; probar con nombre + apellido
    for i, it in items {
      limpio := " " Normalizar(RegExReplace(it, "^\s*\d+\s*-\s*")) " "
      if (InStr(limpio, " " palabras[1] " ") && InStr(limpio, " " palabras[palabras.Length] " "))
        candidatos.Push(i)
    }
    if (candidatos.Length = 1)
      return candidatos[1]
  }
  return 0
}

PonerTexto(h, texto) {
  try {
    ControlSetText texto, h
    if (ControlGetText(h) = texto)
      return true
  }
  try {
    ControlFocus h
    Send "^{Home}^+{End}{Del}"
    SendText texto
    return true
  }
  return false
}

; Texto o desplegable: en un desplegable elige la opción que coincide (sin importar mayúsculas ni tildes).
PonerValor(h, valor) {
  cls := ""
  try cls := WinGetClass(h)
  if !InStr(cls, "COMBO")
    return PonerTexto(h, valor)
  items := []
  try items := ControlGetItems(h)
  buscado := Normalizar(valor)
  for i, it in items
    if (Normalizar(it) = buscado || InStr(Normalizar(it), buscado) = 1) {
      try {
        ControlChooseIndex i, h
        return true
      }
    }
  return PonerTexto(h, valor)
}

PonerFecha(h, fecha) {
  if PonerTexto(h, fecha)
    return true
  try {   ; casillero con máscara: solo los números
    ControlFocus h
    Send "{Home}"
    SendText RegExReplace(fecha, "\D")
    return true
  }
  return false
}

; ---------- lo principal ----------
Autocompletar() {
  if !(hwnd := BuscarFicha()) {
    MsgBox "Abrí primero el servicio en el sistema SAT (la ventana «SERVICIO TECNICO de ...»).", "Autocompletar SAT", "Icon!"
    return
  }
  if (Llave() = "") {
    PedirLlave(false)
    if (Llave() = "")
      return
  }
  titulo := WinGetTitle(hwnd)
  nroCliente := RegExMatch(titulo, "de\s*'\s*(\d+)", &m) ? m[1] : ""
  nroServ := ""
  if (h := ControlEn(hwnd, "nro"))
    try nroServ := RegExReplace(ControlGetText(h), "\D")
  if (nroServ = "") {   ; plan B: buscar un número de 5-7 cifras en la ficha
    for c in WinGetControlsHwnd(hwnd) {
      t := ""
      try t := ControlGetText(c)
      if RegExMatch(t, "^\s*(0\d{4,6})\s*$", &mm) {
        nroServ := mm[1]
        break
      }
    }
  }
  ToolTip "Buscando el parte en la APP…"
  try r := Pedir("GET", "/api/historial?tipo=para_sistema&formato=txt&numero_servicio=" nroServ "&numero_cliente=" nroCliente)
  catch as e {
    ToolTip
    MsgBox "No me pude conectar con la APP. ¿Hay internet?`n`n" e.Message, "Autocompletar SAT", "Iconx"
    return
  }
  ToolTip
  if (r.status = 401) {
    MsgBox "La APP no aceptó la llave (puede estar anulada). Generá una nueva en el panel de admin (botón «🧩 Autocompletar SAT») y cargala desde el ícono de la bandeja.", "Autocompletar SAT", "Iconx"
    return
  }
  if (r.status != 200) {
    MsgBox "La APP respondió con un error (" r.status "):`n" SubStr(r.texto, 1, 300), "Autocompletar SAT", "Iconx"
    return
  }
  partes := LeerPartes(r.texto)
  if (partes.Length = 0) {
    MsgBox "No encontré en la APP un parte del servicio Nº " (nroServ != "" ? nroServ : "?") (nroCliente != "" ? " ni del cliente " nroCliente : "") ".", "Autocompletar SAT", "Icon!"
    return
  }
  porServicio := InStr(r.texto, "por=servicio")
  parte := (partes.Length = 1 && porServicio) ? partes[1] : Elegir(partes, porServicio, nroServ, nroCliente)
  if !parte
    return
  if (parte["pasado"] = "1" && MsgBox("Este parte ya figura como PASADO AL SISTEMA en la APP.`n¿Lo completo igual?", "Autocompletar SAT", "YesNo Icon?") != "Yes")
    return
  try WinActivate DllCall("GetAncestor", "Ptr", hwnd, "UInt", 2, "Ptr")
  Llenar(hwnd, parte)
}

Elegir(partes, porServicio, nroServ, nroCliente) {
  g := Gui("+AlwaysOnTop", "Elegí el parte")
  g.SetFont("s10", "Segoe UI")
  g.Add("Text", "w640", porServicio ? "Hay varios partes del servicio Nº " nroServ ". Elegí cuál pasar:"
    : "No encontré el servicio Nº " (nroServ != "" ? nroServ : "?") ". Estos son los partes del cliente " nroCliente " (primero los que faltan pasar):")
  filas := []
  for p in partes
    filas.Push((p["pasado"] = "1" ? "✓ " : "• ") p["fecha"] "  ·  Serv. " p["numero_servicio"] "  ·  " StrReplace(p["tecnicos"], "|", " y ") "  ·  " SubStr(StrReplace(p["tarea"], "`r`n", " "), 1, 60))
  lb := g.Add("ListBox", "w640 r" Min(partes.Length, 10) " Choose1", filas)
  sel := {v: 0}
  ok := g.Add("Button", "Default w120", "Completar")
  ok.OnEvent("Click", (*) => (sel.v := lb.Value, g.Destroy()))
  lb.OnEvent("DoubleClick", (*) => (sel.v := lb.Value, g.Destroy()))
  g.Add("Button", "x+10 w120", "Cancelar").OnEvent("Click", (*) => g.Destroy())
  g.OnEvent("Close", (*) => g.Destroy())
  g.Show()
  WinWaitClose "ahk_id " g.Hwnd
  return sel.v ? partes[sel.v] : 0
}

Llenar(hwnd, parte) {
  hechos := [], faltan := []
  ; Fecha y horas
  if (parte["fecha"] != "") {
    h := ControlEn(hwnd, "fecha")
    if (h && PonerFecha(h, parte["fecha"]))
      hechos.Push("Fecha " parte["fecha"])
    else
      faltan.Push("Fecha Solución")
  }
  fmt := IniRead(INI, "general", "formato_horas", "h.mm")
  horas := fmt = "decimal" ? parte["horas_decimal"] : parte["horas"]
  if (fmt = "hh:mm" && RegExMatch(horas, "^\d:"))
    horas := "0" horas
  if (fmt = "h.mm")
    horas := StrReplace(horas, ":", ".")   ; 1:20 → 1.20
  if (horas != "") {
    h := ControlEn(hwnd, "horas")
    if (h && PonerTexto(h, horas))
      hechos.Push("Horas " horas)
    else
      faltan.Push("Horas Empleadas")
  }
  ; Técnicos. A veces el primero viene fijo («Técnico Asignado», gris): ese no se toca, y si es
  ; uno de los del parte, no se vuelve a cargar.
  tecs := parte["tecnicos"] = "" ? [] : StrSplit(parte["tecnicos"], "|")
  slots := [], fijo := ""
  loop 4 {
    h := ComboDe(ControlEn(hwnd, "tec" A_Index))
    if !h   ; puede ser el «Técnico Asignado» fijo (no es desplegable)
      h := ControlEn(hwnd, "tec" A_Index, "")
    if !h
      continue
    cls := ""
    try cls := WinGetClass(h)
    if InStr(cls, "COMBOBOX")
      slots.Push(h)
    else
      try fijo .= " " ControlGetText(h)
  }
  pendientes := []
  for nombre in tecs
    if !(fijo != "" && BuscarTecnico([fijo], nombre))
      pendientes.Push(nombre)
    else
      hechos.Push("Técnico asignado: ya estaba (" Trim(fijo) ")")
  for i, nombre in pendientes {
    if (i > slots.Length) {
      faltan.Push("Técnico " nombre " (no hay más lugares)")
      continue
    }
    h := slots[i]
    idx := 0, items := []
    try items := ControlGetItems(h), idx := BuscarTecnico(items, nombre)
    if idx {
      try {
        ControlChooseIndex idx, h
        if (ControlGetIndex(h) = idx) {
          hechos.Push("Técnico: " items[idx])
          continue
        }
      }
      try {   ; plan B: escribirlo en el desplegable como si fuera a mano
        ControlFocus h
        Send "{Home}+{End}"
        SendText items[idx]
        Send "{Tab}"
        hechos.Push("Técnico: " items[idx])
        continue
      }
    }
    faltan.Push("Técnico " nombre (idx ? "" : ": no lo encontré en la lista (o hay más de uno con ese nombre)"))
  }
  ; Con / sin cargo
  h := ControlEn(hwnd, parte["con_cargo"] = "1" ? "con" : "sin")
  if h {
    marcado := false
    try {
      ControlClick h
      Sleep 150
      marcado := ControlGetChecked(h)
    }
    if !marcado {
      try {
        ControlSetChecked 1, h
        Sleep 150
        marcado := ControlGetChecked(h)
      }
    }
    if marcado
      hechos.Push(parte["con_cargo"] = "1" ? "Con cargo" : "Sin cargo")
    else
      faltan.Push("Con/Sin cargo")
  } else
    faltan.Push("Con/Sin cargo")
  ; Con cargo: el sistema muestra «Monto» y «Forma Pago» recién después de marcarlo.
  if (parte["con_cargo"] = "1") {
    Sleep 400
    if (parte["monto"] != "") {
      h := CampoAlLadoDe(hwnd, "Monto")
      if (h && PonerValor(h, parte["monto"]))
        hechos.Push("Monto $ " parte["monto"])
      else
        faltan.Push("Monto ($ " parte["monto"] ")")
    } else
      faltan.Push("Monto (el parte no tiene importe)")
    if (parte["forma_pago"] != "") {
      h := CampoAlLadoDe(hwnd, "Forma Pago")
      if (h && PonerValor(h, parte["forma_pago"]))
        hechos.Push("Forma de pago: " parte["forma_pago"])
      else
        faltan.Push("Forma Pago (" parte["forma_pago"] ")")
    }
  }
  ; Textos
  if (parte["tarea"] != "") {
    h := ControlEn(hwnd, "tarea")
    if (h && PonerTexto(h, parte["tarea"]))
      hechos.Push("Tarea realizada")
    else
      faltan.Push("Tarea Realizada")
  }
  if (parte["observaciones"] != "") {
    h := ControlEn(hwnd, "obs")
    if (h && PonerTexto(h, parte["observaciones"]))
      hechos.Push("Observaciones")
    else
      faltan.Push("Observaciones para Informe")
  }

  msg := "Completé:`n  • " Unir(hechos, "`n  • ")
  if faltan.Length
    msg .= "`n`nNo pude completar (cargalo a mano):`n  • " Unir(faltan, "`n  • ") "`n(Si se repite, apretá Ctrl+Shift+D y mandale el diagnóstico a Claudio.)"
  msg .= "`n`nRevisá la ficha y tocá «Ingresar Solución».`n`n¿Marco el parte como PASADO AL SISTEMA en la APP?"
  if (MsgBox(msg, "Autocompletar SAT · Serv. " parte["numero_servicio"], "YesNo Iconi") = "Yes") {
    try {
      r := Pedir("POST", "/api/historial", '{"accion":"marcar_pasado_sistema","id_parte":"' parte["id"] '","pasado":true}')
      if (r.status = 200)
        TrayTip "Parte marcado como pasado al sistema.", "Autocompletar SAT", "Mute"
      else
        MsgBox "No se pudo marcar en la APP (" r.status "). Marcalo desde el historial.", "Autocompletar SAT", "Icon!"
    } catch
      MsgBox "No se pudo marcar en la APP (sin conexión). Marcalo desde el historial.", "Autocompletar SAT", "Icon!"
  }
}

Unir(arr, sep) {
  out := ""
  for i, x in arr
    out .= (i > 1 ? sep : "") x
  return out = "" ? "(nada)" : out
}

; ---------- diagnóstico: lista los controles de la ficha ----------
Diagnostico() {
  if !(hwnd := BuscarFicha()) {
    MsgBox "Abrí primero una ficha de servicio en el sistema SAT.", "Autocompletar SAT", "Icon!"
    return
  }
  WinGetPos &wx, &wy, &ww, &wh, hwnd
  cx := wx, cy := wy, cw := ww, ch := wh
  try WinGetClientPos &cx, &cy, &cw, &ch, hwnd
  out := "Autocompletar SAT " VERSION "  ·  " FormatTime(, "yyyy-MM-dd HH:mm") "`n"
  out .= "Corre como admin: " (A_IsAdmin ? "sí" : "no") "  ·  sistema SAT como admin: " (ProcesoElevado(WinGetPID(hwnd)) ? "sí" : "no") "  ·  ventana suelta: " (WinExist(VENTANA) ? "sí" : "no (adentro del sistema)") "`n"
  out .= "Ventana: " WinGetTitle(hwnd) "`nTamaño ventana: " ww "x" wh "  ·  área interna: " cw "x" ch " (corrimiento " cx - wx "," cy - wy ")  ·  DPI: " A_ScreenDPI "`n`n"
  for clave, pt in PUNTOS {
    h := ControlEn(hwnd, clave), t := ""
    if InStr(clave, "tec")
      h := ComboDe(h)
    if h
      try t := WinGetClass(h) "  texto=«" SubStr(StrReplace(ControlGetText(h), "`r`n", " "), 1, 40) "»"
    if (h && InStr(clave, "tec"))
      try t .= "  opciones=" ControlGetItems(h).Length
    out .= Format("{:-8}", clave) " → " (h ? t : "NO ENCONTRADO") "`n"
  }
  out .= "`nTodos los controles visibles:`n"
  for h in WinGetControlsHwnd(hwnd) {
    try {
      if !ControlGetVisible(h)
        continue
      WinGetPos &x, &y, &w, &hh, h
      x -= wx, y -= wy
      out .= Format("{:-28}", WinGetClass(h)) " x=" x " y=" y " w=" w " h=" hh "  «" SubStr(StrReplace(ControlGetText(h), "`r`n", " "), 1, 40) "»`n"
    }
  }
  archivo := A_Desktop "\diagnostico-autocompletar-sat.txt"
  try FileDelete archivo
  FileAppend out, archivo, "UTF-8"
  Run "notepad.exe " archivo
}

; =====================================================================
;  PEDIDOS DEL PANEL: «📤 Guardar en la APP»
; =====================================================================

; Que corra una sola copia (aunque haya otra guardada en otra carpeta) y que arranque con Windows.
UnaSolaCopia() {
  DetectHiddenWindows true
  for w in WinGetList("ahk_class AutoHotkey") {
    t := ""
    try t := WinGetTitle(w)
    if (InStr(t, "autocompletar-sat") && !InStr(t, A_ScriptFullPath))
      try WinClose w
  }
  DetectHiddenWindows false
  loop files A_Startup "\*.lnk" {
    destino := DestinoAcceso(A_LoopFileFullPath)
    if (InStr(destino, "autocompletar-sat") && destino != A_ScriptFullPath)
      try FileDelete A_LoopFileFullPath
  }
  acceso := A_Startup "\Autocompletar SAT.lnk"
  if (DestinoAcceso(acceso) != A_ScriptFullPath)
    try FileCreateShortcut A_ScriptFullPath, acceso, A_ScriptDir, , "Autocompletar SAT y pedidos del panel"
}

; A dónde apunta un acceso directo ("" si no existe o no se puede leer).
DestinoAcceso(lnk) {
  if !FileExist(lnk)
    return ""
  d := ""
  try {
    FileGetShortcut lnk, &d
  } catch {
    return ""
  }
  return IsSet(d) ? d : ""
}

RevisarPedidos() {
  static ocupado := false
  if (ocupado || Llave() = "")
    return
  ocupado := true
  try {
    r := Pedir("GET", "/api/historial?tipo=pc_pedido")
    if (r.status = 200 && RegExMatch(r.texto, "m)^pedido=1") && RegExMatch(r.texto, "m)^id=(\w+)", &mId)) {
      accion := RegExMatch(r.texto, "m)^accion=(\w+)", &mA) ? mA[1] : ""
      res := (accion = "guardar_app") ? GuardarEnApp() : { ok: false, mensaje: "La PC no conoce la acción «" accion "». Actualizá el programita." }
      Pedir("POST", "/api/historial", '{"accion":"pc_pedido_resultado","id":"' mId[1] '","ok":' (res.ok ? "true" : "false") ',"mensaje":' JsonTexto(res.mensaje) '}')
    }
  }
  ocupado := false
}

GuardarAhoraAMano() {
  res := GuardarEnApp()
  MsgBox res.mensaje, "Guardar servicios en la APP", res.ok ? "Iconi T8" : "Icon!"
}

JsonTexto(t) {
  t := StrReplace(t, "\", "\\"), t := StrReplace(t, '"', '\"')
  t := StrReplace(t, "`r", ""), t := StrReplace(t, "`n", "\n"), t := StrReplace(t, "`t", " ")
  return '"' t '"'
}

; Ventana principal del sistema: «SAT  -  Versión: ...»
VentanaSat() {
  for w in WinGetList(SAT_EXE) {
    t := ""
    try t := WinGetTitle(w)
    if RegExMatch(t, "^SAT\s+-\s+Versi")
      return w
  }
  return 0
}

; Un cartel (MessageBox) del sistema SAT. Devuelve su hwnd o 0.
EsperarCartel(seg) {
  return WinWait("ahk_class #32770 " SAT_EXE, , seg)
}
TextoCartel(h) {
  t := ""
  try t := WinGetText(h)
  return Trim(RegExReplace(RegExReplace(t, "&", ""), "\s+", " "))
}
; Toca el botón del cartel cuyo texto coincide (por ejemplo "^S[ií]$" o "^No$").
TocarBoton(h, patron) {
  for c in WinGetControlsHwnd(h) {
    t := ""
    try t := StrReplace(ControlGetText(c), "&", "")
    if RegExMatch(t, "i)" patron) {
      ControlClick c
      return true
    }
  }
  return false
}
; Cierra un cartel sin aceptar nada: «No» si lo tiene, si no «Aceptar/OK», si no lo cierra.
CerrarCartel(h) {
  if TocarBoton(h, "^No$")
    return
  if TocarBoton(h, "^(Aceptar|OK)$")
    return
  try WinClose h
}
HayCambiosPendientes(main) {
  for c in WinGetControlsHwnd(main) {
    t := ""
    try {
      if !ControlGetVisible(c)
        continue
      t := ControlGetText(c)
    }
    if InStr(t, "cambios pendientes")
      return true
  }
  return false
}
BotonGuardarAutomatico(main) {
  for c in WinGetControlsHwnd(main) {
    t := ""
    try t := ControlGetText(c)
    if RegExMatch(t, "i)^Guardar\s+Autom")
      return c
  }
  return 0
}

GuardarEnApp() {
  if ProcessExist("LogonUI.exe")
    return { ok: false, mensaje: "La PC de la oficina está bloqueada: no se puede manejar el sistema SAT." }
  if !(main := VentanaSat())
    return { ok: false, mensaje: "El sistema SAT no está abierto en la PC de la oficina." }
  if (!A_IsAdmin && ProcesoElevado(WinGetPID(main)))
    return { ok: false, mensaje: "El sistema SAT corre como administrador y el programita no: reinicialo como administrador." }
  if WinExist("ahk_class #32770 " SAT_EXE)
    return { ok: false, mensaje: "Hay un cartel abierto en el sistema SAT («" SubStr(TextoCartel(WinExist("ahk_class #32770 " SAT_EXE)), 1, 80) "»). Cerralo y volvé a pedirlo." }
  if (WinGetStyle(main) & 0x08000000)
    return { ok: false, mensaje: "El sistema SAT tiene una ventana abierta esperando (por ejemplo un formulario a medio cargar). Cerrala y volvé a pedirlo." }

  anterior := WinExist("A")
  try {
    ; ---- 1) F7: exportar los servicios pendientes a la APP ----
    WinActivate main
    if !WinWaitActive(main, , 5)
      return { ok: false, mensaje: "No pude traer al frente el sistema SAT." }
    Sleep 300
    Send "{F7}"
    if !(c := EsperarCartel(20))
      return { ok: false, mensaje: "Apreté F7 pero el sistema no mostró el cartel de «¿Actualiza?»." }
    texto := TextoCartel(c)
    ; «HAY SERVICIOS NUEVOS … ¿ACTUALIZA?» o «NO HAY SERVICIOS NUEVOS … ¿exportar el archivo igualmente?»: Sí
    if (InStr(texto, "ACTUALIZA") || InStr(texto, "igualmente")) {
      if !TocarBoton(c, "^S[ií]$")
        return { ok: false, mensaje: "No encontré el botón «Sí» del cartel de F7." }
      WinWaitClose c, , 10
      f7 := (InStr(texto, "NO HAY") ? "Sin servicios nuevos; archivo de la APP exportado igual" : "Servicios actualizados en la APP") " (F7 " FormatTime(, "HH:mm") ")"
    } else {
      CerrarCartel(c)
      return { ok: false, mensaje: "F7 mostró un cartel que no conozco: «" SubStr(texto, 1, 120) "». No hice nada más." }
    }
    ; Al terminar la exportación: «Listo. ¿Desea ver el archivo creado?» → No (puede tardar)
    if (c2 := EsperarCartel(30)) {
      t2 := TextoCartel(c2)
      CerrarCartel(c2)
      if !InStr(t2, "Listo")
        f7 .= " · aviso: «" SubStr(t2, 1, 100) "»"
    }

    ; ---- 2) Calendario: «Guardar Automático» ----
    if !(b := BotonGuardarAutomatico(main)) {
      WinActivate main
      Sleep 200
      Send "{F4}"
      loop 25 {
        Sleep 200
        if (b := BotonGuardarAutomatico(main))
          break
      }
    }
    if !b
      return { ok: false, mensaje: f7 ". No pude abrir el calendario (F4) para guardar." }
    ControlClick b
    ; Si había cambios, puede aparecer «Listo. ¿Desea ver el archivo creado?» → No. Si no había, no aparece nada.
    if (c := EsperarCartel(15)) {
      texto := TextoCartel(c)
      CerrarCartel(c)
      if !InStr(texto, "Listo")
        return { ok: false, mensaje: f7 ". El calendario respondió: «" SubStr(texto, 1, 120) "»." }
    }
    Sleep 500
    if HayCambiosPendientes(main)
      return { ok: false, mensaje: f7 ". Toqué «Guardar Automático» pero el calendario sigue diciendo «Hay cambios pendientes para exportar»." }
    return { ok: true, mensaje: f7 " y calendario guardado (" FormatTime(, "HH:mm") ")." }
  } catch as e {
    return { ok: false, mensaje: "Error en la PC: " e.Message }
  } finally {
    try {
      if (anterior && anterior != main && WinExist(anterior))
        WinActivate anterior
    }
  }
}
