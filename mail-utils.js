// Revisa si un mail está bien escrito y propone la corrección. No puede saber si la
// casilla existe: solo detecta errores de escritura (sin arroba, hotnail, .con, com ar…).
// MailUtils.revisar(texto) -> { ok, valido, motivo, sugerencias: [] }
//   valido = tiene forma de mail (se podría mandar) · ok = además no parece mal escrito
(function (raiz) {
  const FORMATO = /^[^\s@<>,;:"()\[\]\\]+@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i;
  // Los proveedores que usan los clientes y las terminaciones que de verdad existen.
  const PROVEEDORES = {
    gmail: ["com"],
    hotmail: ["com", "com.ar", "es", "it", "fr", "co.uk", "com.br"],
    outlook: ["com", "com.ar", "es", "it", "fr", "com.br", "cl"],
    yahoo: ["com", "com.ar", "es", "it", "fr", "com.br", "com.mx", "co.uk"],
    icloud: ["com"],
    fibertel: ["com.ar"],
  };
  const NOMBRES = Object.keys(PROVEEDORES);
  // Dominios reales que se parecen a los de arriba: no se tocan.
  const NO_TOCAR = new Set(["mail", "email", "ymail", "rocketmail", "cloud", "gmx"]);
  const TERMINACIONES = {
    con: "com", cmo: "com", ocm: "com", vom: "com", xom: "com", cim: "com", cpm: "com", c0m: "com", comm: "com", coom: "com", cm: "com", om: "com", cok: "com",
    comar: "com.ar", "con.ar": "com.ar", "cmo.ar": "com.ar", "ocm.ar": "com.ar", "vom.ar": "com.ar", "xom.ar": "com.ar", "cim.ar": "com.ar", "cpm.ar": "com.ar", "comm.ar": "com.ar", "cm.ar": "com.ar", "om.ar": "com.ar",
    "com.a": "com.ar", "com.r": "com.ar", "com.at": "com.ar", "com.ra": "com.ar", "com.as": "com.ar", "com.arg": "com.ar", "com.arr": "com.ar", "com.ae": "com.ar",
    "gib.ar": "gob.ar", "gov.ar": "gob.ar", "con.a": "com.ar",
  };

  // Letras de diferencia (una letra de más, de menos, cambiada, o dos dadas vuelta).
  function distancia(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  function proveedorParecido(nombre) {
    if (NOMBRES.includes(nombre)) return nombre;
    if (NO_TOCAR.has(nombre)) return "";
    return NOMBRES.find((p) => distancia(nombre, p) <= (p.length >= 7 ? 2 : 1)) || "";
  }
  function corregirTerminacion(t) {
    if (TERMINACIONES[t]) return TERMINACIONES[t];
    return t;
  }
  function corregirDominio(crudo) {
    let d = crudo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[,;:]/g, ".");
    // «g mail.com»: si al juntar queda un proveedor conocido, era eso; si no, el espacio era un punto.
    const junto = d.replace(/\s+/g, "");
    d = NOMBRES.includes(junto.split(".")[0]) ? junto : d.replace(/\s+/g, ".");
    d = d.replace(/\.{2,}/g, ".").replace(/^[.-]+|[.-]+$/g, "");
    if (!d) return "";
    let [nombre, ...resto] = d.split(".");
    let fin = resto.join(".");
    // Sin el punto: «gmailcom», «hotmailcomar»
    const pegado = nombre.match(/^(.{4,}?)(com?ar|com|con)$/);
    if (pegado && proveedorParecido(pegado[1])) { nombre = pegado[1]; fin = [pegado[2] === "com" || pegado[2] === "con" ? "com" : "com.ar", fin].filter(Boolean).join("."); }
    const prov = resto.length <= 2 ? proveedorParecido(nombre) : "";
    if (prov) {
      const validas = PROVEEDORES[prov];
      const t = corregirTerminacion(fin);
      return `${prov}.${validas.includes(t) ? t : validas.includes("com.ar") && /ar?$/.test(t) && t.includes(".") ? "com.ar" : validas[0]}`;
    }
    if (!fin) return nombre;
    // Dominio propio: solo se corrige el final (las últimas dos partes, o la última).
    const partes = d.split(".");
    for (const n of [2, 1]) {
      if (partes.length <= n) continue;
      const cola = partes.slice(-n).join(".");
      if (TERMINACIONES[cola]) return [...partes.slice(0, -n), TERMINACIONES[cola]].join(".");
    }
    return d;
  }
  // Lo de antes de la arroba: sin espacios ni acentos, sin puntos en las puntas.
  const corregirUsuario = (u) => u.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "").replace(/[,;:]/g, ".").replace(/[<>"()\[\]\\]/g, "").replace(/\.{2,}/g, ".").replace(/^\.+|\.+$/g, "");

  // Sin arroba: se busca dónde iba.
  function ponerArroba(t) {
    const palabra = t.match(/^(.+?)\s*[\[(]?\b(?:arroba|at)\b[\])]?\s*(.+)$/i);
    if (palabra) return [palabra[1], palabra[2]];
    const prov = t.match(new RegExp(`^(.*[^\\s])[\\s.]*?((?:${NOMBRES.join("|")}|hotnail|hitmail|gmial|gamil)(?:[\\s.,]*[a-z.\\s,]*)?)$`, "i"));
    if (prov) return [prov[1].replace(/[\s."'#]+$/, ""), prov[2]];
    const espacio = t.match(/^(\S+)\s+([^\s]+[.,][^\s].*)$/);
    return espacio ? [espacio[1], espacio[2]] : null;
  }

  function revisar(texto) {
    const v = String(texto || "").trim();
    const nada = { ok: true, valido: true, motivo: "", sugerencias: [] };
    if (!v) return nada;
    const partes = v.replace(/^mailto:/i, "").replace(/@(\s*@)+/g, "@").split("@");
    const valido = FORMATO.test(v) && !/\.\.|^\.|\.@/.test(v);
    if (partes.length > 2) return { ok: false, valido: false, motivo: "Tiene más de una arroba (@). Poné un solo mail.", sugerencias: [] };
    let motivo = "Parece mal escrito";
    let par = partes;
    if (partes.length === 1) {
      motivo = "Le falta la arroba (@)";
      par = ponerArroba(v);
      if (!par) return { ok: false, valido: false, motivo, sugerencias: [] };
    }
    const usuario = corregirUsuario(par[0]);
    const dominio = corregirDominio(par[1]);
    if (!usuario) return { ok: false, valido: false, motivo: "Falta la parte de antes de la arroba", sugerencias: [] };
    if (!dominio) return { ok: false, valido: false, motivo: "Falta lo que va después de la arroba", sugerencias: [] };
    if (!dominio.includes(".")) return { ok: false, valido: false, motivo: "Le falta la terminación (.com, .com.ar…)", sugerencias: [`${usuario}@${dominio}.com.ar`, `${usuario}@${dominio}.com`].filter((x) => FORMATO.test(x)) };
    const arreglado = `${usuario}@${dominio}`;
    if (valido && arreglado.toLowerCase() === v.toLowerCase()) return nada;
    if (!FORMATO.test(arreglado)) return { ok: false, valido, motivo, sugerencias: [] };
    return { ok: false, valido, motivo, sugerencias: [arreglado] };
  }

  const api = { revisar };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else raiz.MailUtils = api;
})(typeof window !== "undefined" ? window : globalThis);
