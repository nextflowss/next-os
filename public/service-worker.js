const CACHE = "next-os-shell-v9";
const SHELL = ["/next-os/entrar", "/portal", "/manifest.json?v=5", "/portal-client.webmanifest?v=2", "/next-os-n-v4-32.png", "/next-os-n-v4-180.png"];

self.addEventListener("install", (event) => {
  // A failed precache must reject installation and leave the prior worker active.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL.map((path) => new Request(new URL(path, self.location.origin), { credentials: "omit" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => /^next-os-shell-v\d+$/.test(key) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function buildPortalManifest() {
  return {
    id: "/portal",
    name: "Portal do Cliente · Next",
    short_name: "Meu Portal",
    description: "Acompanhe serviços, aprovações, entregas, agenda, cobranças e contrato.",
    start_url: "/portal",
    scope: "/portal",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#050505",
    theme_color: "#050505",
    icons: [
      { src: "/next-os-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/next-os-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname === "/portal-client.webmanifest") {
    // O manifesto é global e não contém PIN, sessão nem dados de cliente.
    event.respondWith(new Response(JSON.stringify(buildPortalManifest()), {
      headers: {
        "content-type": "application/manifest+json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    }));
    return;
  }
  // Somente o shell publico pode usar o cache offline deste aplicativo.
  // APIs, dados de clientes, links com token e recursos externos seguem a rede.
  if (url.origin !== self.location.origin || !SHELL.includes(url.pathname + url.search)) return;
  event.respondWith(fetch(event.request).catch(async () => {
    try {
      return await caches.match(event.request, { cacheName: CACHE }) || Response.error();
    } catch {
      return Response.error();
    }
  }));
});
