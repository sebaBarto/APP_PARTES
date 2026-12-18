const test = require("node:test");
const assert = require("node:assert");
const V = require("../lib/vencimientos");
const A = require("../lib/tareas-auto");
const T = require("../lib/tareas");

const f = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const PER = [{ desde: "2027-01-07", hasta: "2027-01-14" }, { desde: "2026-12-05", hasta: "2026-12-15" }];

test("Débitos automáticos: se guardan los períodos de cada mes (ordenados, sin repetir) y la fecha es el próximo inicio", () => {
  const it = V.limpiarVencimiento({ nombre: "Débitos Banco", categoria: "Débitos automáticos", debito: { periodos: [...PER, { desde: "2026-12-05", hasta: "2026-12-16" }, { desde: "mal", hasta: "2027-02-01" }] }, aviso_dias: 3, repetir: 6 });
  assert.deepStrictEqual(it.debito.periodos, [{ desde: "2026-12-05", hasta: "2026-12-15" }, { desde: "2027-01-07", hasta: "2027-01-14" }]);
  assert.strictEqual(it.repetir, 0, "no usa «se repite»");
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(it.fecha));
  // Desde/hasta al revés se acomoda
  assert.deepStrictEqual(V.limpiarVencimiento({ nombre: "x", categoria: "Débitos automáticos", debito: { periodos: [{ desde: "2027-03-20", hasta: "2027-03-10" }] } }).debito.periodos[0], { desde: "2027-03-10", hasta: "2027-03-20" });
  // En otra categoría no se guarda
  assert.ok(!V.limpiarVencimiento({ nombre: "x", categoria: "Seguros", debito: { periodos: PER }, fecha: "2027-01-01" }).debito);
});

test("Débitos automáticos: aviso X días antes, período abierto, último día y «falta cargar» el mes que viene", () => {
  const it = { debito: { periodos: PER }, aviso_dias: 3 };
  assert.strictEqual(V.estadoDebito(it, f("2026-12-01")).fase, "lejos");
  assert.deepStrictEqual([V.estadoDebito(it, f("2026-12-02")).fase, V.estadoDebito(it, f("2026-12-02")).dias], ["antes", 3]);
  assert.strictEqual(V.estadoDebito(it, f("2026-12-09")).fase, "abierto");
  assert.deepStrictEqual([V.estadoDebito(it, f("2026-12-15")).fase, V.estadoDebito(it, f("2026-12-15")).fin], ["ultimo", "2026-12-15"]);
  // Cada mes con sus fechas: en enero es del 7 al 14
  assert.deepStrictEqual([V.estadoDebito(it, f("2027-01-04")).fase, V.estadoDebito(it, f("2027-01-04")).inicio], ["antes", "2027-01-07"]);
  assert.strictEqual(V.estadoDebito(it, f("2027-01-14")).fase, "ultimo");
  assert.deepStrictEqual([V.estadoDebito(it, f("2027-01-15")).fase, V.estadoDebito(it, f("2027-01-15")).fin], ["falta", "2027-01-14"]);
});

test("Débitos automáticos: la tarea automática se crea una vez por período y se cierra al terminar", async () => {
  const archivos = {
    "tareas.json": { data: { reglas: { venc: { on: true, tablero: "oficina" }, presupuesto: { on: false }, stock: { on: false }, sims: { on: false }, emerg: { on: false } } }, sha: "1" },
    "vencimientos.json": { data: [{ id: "deb1", nombre: "Débitos Banco", categoria: "Débitos automáticos", debito: { periodos: PER }, aviso_dias: 3, responsable: "Norma", fecha: "2026-12-05" }], sha: "1" },
  };
  const gh = { leer: async (r, d) => (archivos[r] ? JSON.parse(JSON.stringify(archivos[r])) : { data: d, sha: null }), escribir: async (r, data, sha) => { archivos[r] = { data, sha: String(Number(sha || 0) + 1) }; return { ok: true }; } };
  const tecs = [{ nombre: "Norma", permisos: { tareas: true } }];
  const corre = () => A.revisarAutomaticas({ gh, backend: null, forzar: true, leerTecnicos: async () => tecs, leerServicios: async () => [] });
  const deb = () => T.normalizar(archivos["tareas.json"].data).tareas.filter((t) => t.auto && t.auto.vid === "deb1");
  const real = Date.now;
  try {
    Date.now = () => f("2026-12-03").getTime() + 15 * 3600e3;
    await corre();
    assert.strictEqual(deb().length, 1);
    assert.match(deb()[0].titulo, /Cargar débitos/);
    assert.strictEqual(deb()[0].vence, "2026-12-15");
    Date.now = () => f("2026-12-10").getTime() + 15 * 3600e3;
    await corre();
    assert.strictEqual(deb().length, 1, "no se repite en el mismo período");
    Date.now = () => f("2026-12-17").getTime() + 15 * 3600e3;
    await corre();
    assert.strictEqual(deb()[0].estado, "terminada", "se cierra al terminar el período");
    Date.now = () => f("2027-01-05").getTime() + 15 * 3600e3;
    await corre();
    const ene = deb().find((t) => t.vence === "2027-01-14");
    assert.ok(ene, "en enero se crea la del período de enero");
  } finally { Date.now = real; }
});

test("Vencimientos: el aviso puede ir a varias personas (y lo viejo con un solo responsable sigue andando)", () => {
  const it = V.limpiarVencimiento({ nombre: "Seguro", fecha: "2027-01-01", responsables: ["Norma", "Paula", "Norma", ""] });
  assert.deepStrictEqual(it.responsables, ["Norma", "Paula"]);
  assert.strictEqual(it.responsable, "Norma");
  assert.deepStrictEqual(V.responsablesDe({ responsable: "Brenda" }), ["Brenda"]);
  assert.deepStrictEqual(V.responsablesDe({ responsable: "Norma", responsables: ["Norma", "Melina"] }), ["Norma", "Melina"]);
  assert.deepStrictEqual(V.responsablesDe({}), []);
});

test("Débitos automáticos: el cartel en pantalla muestra a cada responsable lo que necesita atención", () => {
  const lista = [
    { id: "aaaaaa", nombre: "Débitos Macro", debito: { periodos: PER }, aviso_dias: 3, responsables: ["Brenda Thiesing", "Norma"] },
    { id: "bbbbbb", nombre: "Débitos Galicia", debito: { periodos: PER }, aviso_dias: 0, responsables: ["Paula"] },
    { id: "cccccc", nombre: "Seguro", fecha: "2026-12-06", aviso_dias: 30, responsables: ["Brenda Thiesing"] },
  ];
  // El día que empieza el período aparece como «abierto», aunque el aviso sea de 0 días
  const d = V.debitosParaCartel(lista, "Paula", f("2026-12-05"));
  assert.deepStrictEqual(d.map((x) => [x.id, x.fase, x.inicio, x.fin]), [["bbbbbb", "abierto", "2026-12-05", "2026-12-15"]]);
  // Solo los de la persona (sin importar tildes ni mayúsculas); los vencimientos comunes no
  assert.deepStrictEqual(V.debitosParaCartel(lista, "brenda thiesing", f("2026-12-05")).map((x) => x.id), ["aaaaaa"]);
  // Lejos del período no sale nada
  assert.strictEqual(V.debitosParaCartel(lista, "Brenda Thiesing", f("2026-12-20")).length, 0);
  // 3 días antes, «antes»; el último día, «ultimo»
  assert.strictEqual(V.debitosParaCartel(lista, "Norma", f("2027-01-04"))[0].fase, "antes");
  assert.strictEqual(V.debitosParaCartel(lista, "Norma", f("2027-01-14"))[0].fase, "ultimo");
  // Hoy en Argentina: a las 23 h (02 h UTC del día siguiente) sigue siendo el mismo día
  assert.strictEqual(V.hoyArgentina(new Date("2026-12-19T02:00:00Z")).getDate(), 18);
});
