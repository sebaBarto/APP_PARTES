// Versión del caché: subir este número cada vez que se publican cambios
// importantes fuerza a los celulares a descartar la copia vieja.
const CACHE_NAME = "parte-tecnico-v343";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/logo.png",
  "./assets/fondos/ciudad-noche.webp",
  "./sims-utils.js",
  "./stock-utils.js",
  "./tablero-stock.js",
  "./croquis-utils.js",
  "./equipo-utils.js",
  "./mail-utils.js",
  "./linea-tiempo-ui.js",
  "./croquis-3d.js",
  "./entregas-llaves.js",
  "./orden-doc.js",
  "./ordenes-ui.js",
  "./tareas.js",
  "./debitos-cartel.js",
  "./tareas-voz.js",
  "./tareas-avatares.js",
  "./cargando.js",
  "./tareas.css",
];

// Librerías de terceros guardadas dentro de la app (carpeta /vendor):
// gráficos, mapa, Excel, QR, huella y tipografías. Antes se bajaban de
// internet cada vez y sin señal fallaban. Van en un caché APARTE que no
// se borra al publicar versiones nuevas (así no se vuelven a descargar
// 1,5 MB en cada actualización). Si se cambia alguna librería, subir
// VENDOR_CACHE (vendor-v2, ...).
const VENDOR_CACHE = "vendor-v1";
// Fotos de los datos del equipo (aparte: no se borra al publicar versiones).
const FOTOS_EQUIPO_CACHE = "fotos-equipo-v1";
const VENDOR_FILES = [
  "./vendor/fonts.css",
  "./vendor/fonts/space-grotesk-latin-500-normal.woff2",
  "./vendor/fonts/space-grotesk-latin-600-normal.woff2",
  "./vendor/fonts/space-grotesk-latin-700-normal.woff2",
  "./vendor/fonts/ibm-plex-mono-latin-400-normal.woff2",
  "./vendor/fonts/ibm-plex-mono-latin-500-normal.woff2",
  "./vendor/fonts/ibm-plex-mono-latin-600-normal.woff2",
  "./vendor/fonts/inter-latin-400-normal.woff2",
  "./vendor/fonts/inter-latin-500-normal.woff2",
  "./vendor/fonts/inter-latin-600-normal.woff2",
  "./vendor/fonts/barlow-latin-400-normal.woff2",
  "./vendor/fonts/barlow-latin-500-normal.woff2",
  "./vendor/fonts/barlow-latin-600-normal.woff2",
  "./vendor/fonts/barlow-semi-condensed-latin-600-normal.woff2",
  "./vendor/fonts/barlow-semi-condensed-latin-700-normal.woff2",
  "./vendor/fonts/barlow-semi-condensed-latin-700-italic.woff2",
  "./vendor/fonts/barlow-semi-condensed-latin-800-italic.woff2",
  "./vendor/leaflet/leaflet.css",
  "./vendor/leaflet/leaflet.js",
  "./vendor/leaflet/images/marker-icon.png",
  "./vendor/leaflet/images/marker-icon-2x.png",
  "./vendor/leaflet/images/marker-shadow.png",
  "./vendor/leaflet/images/layers.png",
  "./vendor/leaflet/images/layers-2x.png",
  "./vendor/xlsx.full.min.js",
  "./vendor/qrcode.js",
  "./vendor/simplewebauthn-browser.umd.min.js",
  "./vendor/chart.umd.min.js",
  "./vendor/chartjs-plugin-datalabels.min.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([
    // "reload": siempre del servidor, nunca de la caché del navegador
    // (si no, podía quedar guardado un index.html viejo con un app.js nuevo).
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: "reload" })))),
    // Cada archivo por separado: si alguno falla, no se cae toda la instalación
    caches.open(VENDOR_CACHE).then(async (cache) => {
      for (const f of VENDOR_FILES) {
        try { if (!(await cache.match(f))) await cache.add(f); } catch (err) { /* se reintenta al usarlo */ }
      }
    }),
  ]));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      // Solo se borran las copias viejas de la app. Los manuales guardados
      // para usar sin señal y las fotos del equipo se conservan (antes se
      // borraban en cada actualización).
      Promise.all(keys.filter((k) => k.startsWith("parte-tecnico-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Fotos de los datos del equipo (?eq=1): se guardan para verlas sin señal.
  if (url.pathname === "/api/foto" && url.searchParams.get("eq") === "1" && event.request.method === "GET") {
    event.respondWith(
      caches.open(FOTOS_EQUIPO_CACHE).then((cache) =>
        fetch(event.request).then((resp) => {
          if (resp && resp.ok) {
            cache.put(event.request, resp.clone()).then(() => cache.keys()).then((ks) => { if (ks.length > 300) ks.slice(0, ks.length - 300).forEach((k) => cache.delete(k)); }).catch(() => {});
          }
          return resp;
        }).catch(() => cache.match(event.request).then((hit) => hit || Response.error()))
      )
    );
    return;
  }
  // Los pedidos a nuestras funciones (/api/*) y a servicios externos
  // (EmailJS, etc.) nunca se cachean — siempre van directo a la red.
  if (url.pathname.startsWith("/api/") || url.origin !== self.location.origin) {
    event.respondWith(fetch(event.request));
    return;
  }

  // Librerías de /vendor: primero el caché (no cambian entre versiones),
  // y si no está todavía, se baja y se guarda.
  if (url.pathname.includes("/vendor/")) {
    event.respondWith(
      caches.open(VENDOR_CACHE).then((cache) =>
        cache.match(event.request).then((hit) => hit || fetch(event.request).then((resp) => {
          if (resp && resp.ok) cache.put(event.request, resp.clone());
          return resp;
        }))
      )
    );
    return;
  }

  // Para los archivos propios de la app: red primero (así siempre se ve
  // la última versión publicada), y si no hay conexión, se usa la copia
  // guardada como respaldo. cache:"no-store" es clave acá -- sin esto,
  // el fetch de la red igual puede resolverse con la copia que el
  // navegador (no el service worker, la caché HTTP del navegador en
  // sí) tenga guardada, dejando a alguien viendo una versión vieja
  // aunque tenga conexión.
  event.respondWith(
    fetch(event.request, { cache: "no-store" })
      .then(async (response) => {
        // Una respuesta con error no se guarda ni reemplaza a la copia buena
        // (así se rompía el logo si la conexión fallaba un instante).
        if (!response.ok && response.type === "basic") return (await caches.match(event.request)) || response;
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
        return response;
      })
      .catch(async () => (await caches.match(event.request)) || Response.error())
  );
});

// ---------- Notificaciones push ----------
self.addEventListener("push", (event) => {
  let datos = { titulo: "Servicio Técnico SAT", cuerpo: "Tenés una notificación nueva." };
  try {
    if (event.data) datos = event.data.json();
  } catch (err) {
    // si no viene en JSON, se usa el mensaje genérico de arriba
  }
  event.waitUntil(
    self.registration.showNotification(datos.titulo || "Servicio Técnico SAT", {
      body: datos.cuerpo || "",
      icon: "./icons/icon-192.png",
      badge: "./icons/icon-192.png",
      data: { url: datos.url || "./", posponer: datos.posponer || "" },
      // Avisos de vencimientos: botón para que vuelva a avisar en una hora.
      ...(datos.posponer ? { actions: [{ action: "posponer", title: "⏰ Recordar en 1 hora" }] } : {}),
      // "silent: false" asegura que suene con el sonido del sistema
      // (nunca se manda en silencio) — para el recordatorio a
      // técnicos "en la calle", además queda fija en pantalla hasta
      // que la toquen, y vibra más fuerte, para que no pase
      // desapercibida.
      silent: false,
      requireInteraction: !!datos.importante,
      vibrate: datos.importante ? [300, 100, 300, 100, 300] : [200, 100, 200],
    })
  );
});

// En las PC de la oficina (donde se activaron los avisos desde el panel)
// las notificaciones abren el panel de administración en vez de la APP.
async function modoAdmin() {
  try { const c = await caches.open("sat-prefs"); const r = await c.match("/__modo"); return !!r && (await r.text()) === "admin"; } catch (e) { return false; }
}
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action === "posponer") {
    const token = event.notification.data && event.notification.data.posponer;
    event.waitUntil((async () => {
      let ok = false;
      try {
        const sus = await self.registration.pushManager.getSubscription();
        const r = await fetch("/api/cron-diario?solo=posponer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, sub: sus && sus.toJSON(), minutos: 60 }) });
        ok = r.ok;
      } catch (e) { ok = false; }
      const hora = new Date(Date.now() + 3600e3).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
      await self.registration.showNotification(ok ? "⏰ Te lo recuerdo en una hora" : "No se pudo posponer el aviso", {
        body: ok ? `Vuelve a aparecer cerca de las ${hora}.` : "Revisá la conexión y tocá de nuevo «Recordar en 1 hora».",
        icon: "./icons/icon-192.png", badge: "./icons/icon-192.png", tag: "sat-posponer", silent: true, data: { url: "./" },
      });
      // El cartelito de confirmación se va solo a los pocos segundos (el de error queda).
      if (!ok) return;
      await new Promise((r) => setTimeout(r, 4000));
      (await self.registration.getNotifications({ tag: "sat-posponer" })).forEach((n) => n.close());
    })());
    return;
  }
  let url = (event.notification.data && event.notification.data.url) || "./";
  event.waitUntil(
    modoAdmin().then((admin) => {
      if (admin && !/admin\.html/.test(url)) { const u = new URL(url, self.location.origin); url = "/admin.html" + u.search; }
      return self.clients.matchAll({ type: "window", includeUncontrolled: true });
    }).then((todos) => {
      // Si hay una ventana del panel abierta, se prefiere esa.
      const clientsList = [...todos].sort((a, b) => (/admin\.html/.test(b.url) ? 1 : 0) - (/admin\.html/.test(a.url) ? 1 : 0));
      for (const client of clientsList) {
        if ("focus" in client) {
          // La app ya está abierta: le avisa a dónde ir (ej.: devolver el vehículo).
          try { client.postMessage({ tipo: "abrir-url", url }); } catch (e) { /* nada */ }
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
