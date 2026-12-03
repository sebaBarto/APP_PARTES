const test = require("node:test");
const assert = require("node:assert");
const { interpretar } = require("../tareas-voz.js");

// Miércoles 2 de diciembre de 2026
const HOY = new Date(2026, 11, 2);
const P = { hoy: HOY, yo: "Sebastián", personas: ["Sebastián", "Marcos Pellegrini", "Brenda", "Paula", "Norma", "Melina"] };

test("Tarea dictada completa: título, persona, fecha, prioridad y cliente", () => {
  const r = interpretar("Llamar a Gómez por el presupuesto para Marcos mañana, urgente, cliente 1234", P);
  assert.strictEqual(r.titulo, "Llamar a Gómez por el presupuesto");
  assert.deepStrictEqual(r.asignados, ["Marcos Pellegrini"]);
  assert.strictEqual(r.vence, "2026-12-03");
  assert.strictEqual(r.prioridad, "alta");
  assert.strictEqual(r.clienteNumero, "1234");
});

test("Varias personas, apellido y «para mí»", () => {
  let r = interpretar("Revisar facturas de noviembre para Brenda y Paula el viernes", P);
  assert.deepStrictEqual(r.asignados, ["Brenda", "Paula"]);
  assert.strictEqual(r.vence, "2026-12-04");
  assert.strictEqual(r.titulo, "Revisar facturas de noviembre");
  r = interpretar("Pedir repuestos a Pellegrini", { ...P });
  assert.deepStrictEqual(r.asignados, [], "«a» suelto no asigna");
  r = interpretar("Pedir repuestos, a cargo de Pellegrini", P);
  assert.deepStrictEqual(r.asignados, ["Marcos Pellegrini"]);
  r = interpretar("Mandar el mail a Alarmas Norte para mí", P);
  assert.deepStrictEqual(r.asignados, ["Sebastián"]);
  assert.strictEqual(r.titulo, "Mandar el mail a Alarmas Norte");
});

test("«para» sin una persona del tablero queda en el título", () => {
  const r = interpretar("Comprar batería para el cliente de Palermo", P);
  assert.deepStrictEqual(r.asignados, []);
  assert.strictEqual(r.titulo, "Comprar batería para el cliente de Palermo");
});

test("Fechas habladas", () => {
  const v = (t) => interpretar(t, P).vence;
  assert.strictEqual(v("Llamar al proveedor hoy"), "2026-12-02");
  assert.strictEqual(v("Llamar al proveedor pasado mañana"), "2026-12-04");
  assert.strictEqual(v("Llamar al proveedor en 3 días"), "2026-12-05");
  assert.strictEqual(v("Llamar al proveedor en tres días"), "2026-12-05");
  assert.strictEqual(v("Llamar al proveedor el lunes"), "2026-12-07");
  assert.strictEqual(v("Llamar al proveedor el miércoles"), "2026-12-09", "el mismo día de la semana es la que viene");
  assert.strictEqual(v("Llamar al proveedor la semana que viene"), "2026-12-07");
  assert.strictEqual(v("Llamar al proveedor a fin de mes"), "2026-12-31");
  assert.strictEqual(v("Llamar al proveedor el 15 de enero"), "2027-01-15");
  assert.strictEqual(v("Llamar al proveedor el 20/12"), "2026-12-20");
  assert.strictEqual(v("Llamar al proveedor el 1"), "2027-01-01", "el 1 ya pasó: es el del mes que viene");
  assert.strictEqual(v("Llamar al proveedor el 30"), "2026-12-30");
  assert.strictEqual(v("Llamar al proveedor por la mañana"), "", "«por la mañana» no es una fecha");
  assert.strictEqual(interpretar("Llamar al proveedor por la mañana", P).titulo, "Llamar al proveedor por la mañana");
});

test("Prioridad baja y título largo", () => {
  const r = interpretar("Ordenar el depósito sin apuro", P);
  assert.strictEqual(r.prioridad, "baja");
  assert.strictEqual(r.titulo, "Ordenar el depósito");
  const largo = interpretar("Hay que " + "revisar todos los equipos del edificio y anotar ".repeat(5), P);
  assert.ok(largo.titulo.length <= 141);
  assert.ok(largo.desc.length > 140, "el texto entero queda en el detalle");
});

test("Lo que entendió se puede mostrar", () => {
  const r = interpretar("Cotizar cámaras para Norma el lunes urgente", P);
  assert.deepStrictEqual(r.entendido, ["prioridad alta", "vence el lunes", "para Norma"]);
  assert.strictEqual(r.titulo, "Cotizar cámaras");
});
