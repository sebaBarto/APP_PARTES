// Lo que el cliente acepta al pedir la baja. Un solo texto para la página (baja.html) y el
// servidor (lib/bajas.js), que guarda en cada pedido exactamente lo que se aceptó.
(function (raiz, crear) { if (typeof module === "object" && module.exports) module.exports = crear(); else raiz.BajaTexto = crear(); })(this, function () {
  // x: { alcance, varias, ultima_txt }
  function lineas(x) {
    const factura = x.alcance === "parte" ? "la parte que doy de baja se factura hasta" : x.varias ? "la última factura de cada dirección que cargué es la de" : "mi última factura es la de";
    return [
      `Entiendo que ${factura} ${x.ultima_txt}${x.varias ? ", que las direcciones que no cargué siguen con servicio" : ""} y que SAT puede contactarme para retirar equipos o la SIM.`,
      "Soy el titular del servicio o estoy autorizado por el titular.",
      "Desde el día siguiente a la fecha de fin del monitoreo, la central deja de recibir y atender los avisos de mi alarma.",
      "La app para activar, desactivar o ver mi sistema a distancia puede dejar de funcionar, según el equipo instalado: la mayoría usa un servicio pago en la nube o una línea celular de SAT, que se deshabilitan con la baja.",
      "Los equipos o la SIM que SAT me haya entregado en comodato siguen siendo de SAT y tengo que devolverlos.",
      "La baja no cancela las facturas pendientes. Si tengo deuda con SAT, la sigo debiendo y SAT puede reclamármela.",
    ];
  }
  return { lineas, DATOS: "SAT usa estos datos solo para gestionar la baja." };
});
