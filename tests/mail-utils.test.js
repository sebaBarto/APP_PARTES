const test = require("node:test");
const assert = require("node:assert");
const { revisar } = require("../mail-utils.js");

test("Mail: corrige los errores de escritura comunes", () => {
  const casos = {
    "ana@hotnail.com": "ana@hotmail.com", "ana@hitmail.com": "ana@hotmail.com", "ana@hotmial.com": "ana@hotmail.com", "ana@hormail.com.ar": "ana@hotmail.com.ar",
    "ana@gmial.com": "ana@gmail.com", "ana@gamil.com": "ana@gmail.com", "ana@gmil.com": "ana@gmail.com", "ana@gmail.con": "ana@gmail.com", "ana@gmail.com.ar": "ana@gmail.com",
    "ana@gmail": "ana@gmail.com", "ana@gmailcom": "ana@gmail.com", "ana@gmail,com": "ana@gmail.com", "ana@gmail com": "ana@gmail.com", "ana@g mail.com": "ana@gmail.com", "ana@gmail.co": "ana@gmail.com",
    "ana@hotmail": "ana@hotmail.com", "ana@hotmail.comar": "ana@hotmail.com.ar", "ana@hotmailcomar": "ana@hotmail.com.ar", "ana@yaho.com.ar": "ana@yahoo.com.ar", "ana@outlok.com": "ana@outlook.com",
    "jardin gmail.com": "jardin@gmail.com", "anagmail.com": "ana@gmail.com", "ana.gmail.com": "ana@gmail.com", "ana arroba gmail.com": "ana@gmail.com", "info femos.com.ar": "info@femos.com.ar",
    "info@femos.com ar": "info@femos.com.ar", "info@grupostem. com.ar": "info@grupostem.com.ar", "x@tmcrosario.gib.ar": "x@tmcrosario.gob.ar", "x@empresa.con.ar": "x@empresa.com.ar", "x@empresa.con": "x@empresa.com",
    "ana@@gmail.com": "ana@gmail.com", "juan perez@gmail.com": "juanperez@gmail.com", "ana@gmail.com.": "ana@gmail.com", "josé@gmail.com": "jose@gmail.com",
  };
  for (const [mal, bien] of Object.entries(casos)) {
    const r = revisar(mal);
    assert.strictEqual(r.ok, false, mal); assert.deepStrictEqual(r.sugerencias, [bien], mal);
  }
  assert.deepStrictEqual(revisar("info@femos").sugerencias, ["info@femos.com.ar", "info@femos.com"]);
  for (const x of ["juan", "a@b@c.com", "@gmail.com", "ana@"]) { const r = revisar(x); assert.strictEqual(r.valido, false, x); assert.ok(r.motivo, x); }
  assert.strictEqual(revisar("ana@hotnail.com").valido, true, "se podría mandar: se pregunta, no se prohíbe");
  assert.strictEqual(revisar("anagmail.com").valido, false);
});

test("Mail: no molesta con los que están bien", () => {
  const bien = ["", "Ana.Perez+sat@GMAIL.com", "a_b-c@hotmail.com.ar", "a@hotmail.es", "a@yahoo.es", "a@outlook.com.ar", "a@live.com.ar", "a@mail.com", "a@ymail.com", "a@icloud.com", "a@me.com", "a@espadas.ar",
    ..."femos.com.ar pinomar.com.ar mapapack.com maderasamiano.com.ar hbambi.com tmcrosario.gob.ar soylola.com rosariopacksrl.com.ar infobit.com.ar consultorapi.com.ar colegiosoldefunes.com asven.com.ar vamec.com.ar jymcomunicaciones.com hotelzurich.com.ar holistor.com.ar frozensupplier.com estudio-ovejero.com.ar emarcop.com.ar delos.com.ar fibertel.com.ar unr.edu.ar mail.empresa.com.ar empresa.net.ar empresa.org empresa.co".split(" ").map((d) => "info@" + d)];
  for (const x of bien) assert.strictEqual(revisar(x).ok, true, x + " → " + JSON.stringify(revisar(x)));
});
