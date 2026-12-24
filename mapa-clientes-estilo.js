// Dibujo del mapa de clientes: los datos son de OpenStreetMap (mosaicos vectoriales de
// OpenFreeMap, sin clave ni costo) y los colores son nuestros. Para cambiar el aspecto,
// se tocan las PALETAS; las capas son las mismas en todos los estilos.
window.MapaClientesEstilo = (function () {
  const PALETAS = {
    claro: { nombre: "SAT claro", fondo: "#F1F1EC", agua: "#BFD3DE", verde: "#DCE5D0", zona: "#E9E9E2", calle: "#FFFFFF", borde: "#D5D6CD", avenida: "#FFE3A3", bordeAvenida: "#E3B95A", autopista: "#F5B52E", bordeAutopista: "#B98212", tren: "#B9BBB2", casa: "#DEDED6", bajo: "#E6E3DA", medio: "#CFCBBE", alto: "#A9A493", texto: "#2B333A", halo: "#FFFFFF", textoAgua: "#4C7389", punto: "#3D6E8F", aro: "#FFFFFF", luz: .35 },
    noche: { nombre: "SAT noche", fondo: "#14171A", agua: "#0B2530", verde: "#1A231C", zona: "#191C1F", calle: "#2E3338", borde: "#14171A", avenida: "#5A4A22", bordeAvenida: "#14171A", autopista: "#A87A16", bordeAutopista: "#14171A", tren: "#3B4045", casa: "#22262A", bajo: "#2B3036", medio: "#3C434B", alto: "#59626C", texto: "#D9DCD8", halo: "#14171A", textoAgua: "#6FA3BA", punto: "#6DB1DC", aro: "#14171A", luz: .25 },
    color: { nombre: "Colores", fondo: "#F6F1E7", agua: "#8CC8E8", verde: "#B9DDA2", zona: "#EFE8DB", calle: "#FFFFFF", borde: "#D9CFBF", avenida: "#FFD866", bordeAvenida: "#DBA62A", autopista: "#F7913D", bordeAutopista: "#C2641A", tren: "#A8A29A", casa: "#E3D5C2", bajo: "#EAD9C3", medio: "#DDB892", alto: "#B98560", texto: "#33302B", halo: "#FFFFFF", textoAgua: "#1F6E9C", punto: "#2B5DA8", aro: "#FFFFFF", luz: .4 },
  };
  const NOMBRE = ["coalesce", ["get", "name:es"], ["get", "name"]];
  const ancho = (a, b, c) => ["interpolate", ["exponential", 1.5], ["zoom"], 11, a, 15, b, 19, c];
  const clase = (...k) => ["match", ["get", "class"], k, true, false];

  function estilo(clave) {
    const p = PALETAS[clave] || PALETAS.claro;
    const capa = (id, type, sl, extra) => ({ id, type, source: "osm", "source-layer": sl, ...extra });
    const via = (id, clases, min, color, w, corte) => capa(id, "line", "transportation", { minzoom: min, filter: ["all", clase(...clases), ["!=", ["get", "brunnel"], "tunnel"]], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": color, "line-width": w, ...(corte || {}) } });
    const texto = (id, sl, tam, extra, color, fuente) => capa(id, "symbol", sl, { ...extra, layout: { "text-field": NOMBRE, "text-font": [fuente || "Noto Sans Regular"], "text-size": tam, ...(extra.layout || {}) }, paint: { "text-color": color || p.texto, "text-halo-color": p.halo, "text-halo-width": 1.4 } });
    const calles = ["minor", "service", "tertiary"], avenidas = ["primary", "secondary"], rutas = ["motorway", "trunk"];
    const altura = ["max", 3, ["coalesce", ["get", "render_height"], 5]];
    return {
      version: 8,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {
        osm: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
        clientes: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
      },
      light: { anchor: "viewport", intensity: p.luz, position: [1.3, 210, 35] },
      layers: [
        { id: "fondo", type: "background", paint: { "background-color": p.fondo } },
        capa("zonas", "fill", "landuse", { filter: clase("industrial", "commercial", "retail", "hospital", "school", "university", "stadium", "cemetery", "railway"), paint: { "fill-color": p.zona } }),
        capa("verde", "fill", "landcover", { filter: clase("grass", "wood", "wetland"), paint: { "fill-color": p.verde } }),
        capa("parques", "fill", "park", { paint: { "fill-color": p.verde } }),
        capa("agua", "fill", "water", { filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "fill-color": p.agua } }),
        capa("arroyos", "line", "waterway", { filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "line-color": p.agua, "line-width": 1.5 } }),
        via("tren", ["rail"], 12, p.tren, ancho(.6, 1.4, 4)),
        via("peatonal", ["path", "pedestrian"], 15, p.borde, ancho(.5, 1, 5)),
        via("calles-borde", calles, 12, p.borde, ancho(.5, 6, 27)),
        via("avenidas-borde", avenidas, 10, p.bordeAvenida, ancho(1.6, 10, 36)),
        via("rutas-borde", rutas, 8, p.bordeAutopista, ancho(2.6, 13, 42)),
        via("calles", calles, 12, p.calle, ancho(.3, 4.6, 24)),
        via("avenidas", avenidas, 10, p.avenida, ancho(1, 8, 32)),
        via("rutas", rutas, 8, p.autopista, ancho(1.8, 10.5, 38)),
        capa("edificios", "fill", "building", { minzoom: 14, paint: { "fill-color": p.casa } }),
        texto("alturas", "housenumber", 11, { minzoom: 17.5, layout: { "text-field": ["get", "housenumber"] } }),
        texto("nombres-calles", "transportation_name", ["interpolate", ["linear"], ["zoom"], 13, 10.5, 18, 15], { minzoom: 13, filter: ["!", clase("path", "service", "rail")], layout: { "symbol-placement": "line", "symbol-spacing": 280 } }),
        capa("edificios-3d", "fill-extrusion", "building", {
          minzoom: 14.5, filter: ["!=", ["get", "hide_3d"], true],
          paint: {
            "fill-extrusion-color": ["interpolate", ["linear"], altura, 3, p.bajo, 20, p.medio, 60, p.alto],
            "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.5, altura],
            "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 14.5, 0, 15.5, ["coalesce", ["get", "render_min_height"], 0]],
            "fill-extrusion-opacity": .88,
          },
        }),
        texto("lugares", "poi", 11, { minzoom: 16, filter: ["all", ["<=", ["coalesce", ["get", "rank"], 99], 12], clase("hospital", "school", "college", "park", "town_hall", "police", "fire_station", "stadium", "railway", "bus")], layout: { "text-max-width": 8 } }),
        texto("nombre-agua", "water_name", 13, { }, p.textoAgua),
        texto("barrios", "place", 12, { minzoom: 12, maxzoom: 16, filter: clase("suburb", "neighbourhood", "quarter"), layout: { "text-transform": "uppercase", "text-letter-spacing": .08, "text-max-width": 8 } }),
        texto("localidades", "place", ["interpolate", ["linear"], ["zoom"], 7, 11, 13, 18], { maxzoom: 14, filter: clase("city", "town", "village") }, p.texto, "Noto Sans Bold"),
        { id: "clientes", type: "circle", source: "clientes", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 13, 5.5, 17, 9], "circle-color": p.punto, "circle-stroke-color": p.aro, "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 14, 2] } },
      ],
    };
  }
  // Cambia los colores sin volver a cargar el mapa: las capas son siempre las mismas.
  function aplicar(mapa, clave) {
    const e = estilo(clave);
    e.layers.forEach((c) => Object.entries(c.paint || {}).forEach(([k, v]) => mapa.setPaintProperty(c.id, k, v)));
    mapa.setLight(e.light);
  }
  return { PALETAS, estilo, aplicar };
})();
