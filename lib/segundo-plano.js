// Deja que una promesa termine aunque la respuesta ya se haya enviado.
// En Vercel usa waitUntil (sin esto, la función se congela al responder y
// lo que quedaba a medias —ej. guardar un post-it automático— se pierde).
function enSegundoPlano(promesa) {
  try {
    const ctx = globalThis[Symbol.for("@vercel/request-context")];
    const w = ctx && typeof ctx.get === "function" ? ctx.get() : null;
    if (w && typeof w.waitUntil === "function") { w.waitUntil(Promise.resolve(promesa).catch(() => {})); return true; }
  } catch (e) { /* fuera de Vercel no hace falta */ }
  return false;
}
module.exports = { enSegundoPlano };
