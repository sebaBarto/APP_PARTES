const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

// El dictado por voz usa el micrófono: si el encabezado Permissions-Policy lo bloquea
// (microphone=()), Chrome responde «not-allowed» sin pedir permiso y el dictado no anda.
test("Permissions-Policy deja usar el micrófono a la propia APP (dictado por voz)", () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8"));
  const valores = [];
  for (const h of cfg.headers || []) for (const x of h.headers || []) if (/permissions-policy/i.test(x.key)) valores.push(x.value);
  assert.ok(valores.length, "hay Permissions-Policy");
  for (const v of valores) {
    assert.ok(/microphone=\(self\)/.test(v), "micrófono permitido para la APP: " + v);
    assert.ok(/camera=\(self\)/.test(v), "cámara permitida para la APP: " + v);
  }
});
