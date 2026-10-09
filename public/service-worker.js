const CACHE = "next-os-shell-v7";
const SHELL = ["/next-os/entrar", "/manifest.json?v=5", "/next-os-n-v4-32.png", "/next-os-n-v4-180.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

function buildPortalManifest(token) {
  const start = `/acompanhar/${token}`;
  return {
    id: start,
    name: "Portal do Cliente · Next",
    short_name: "Meu Portal",
    description: "Acompanhe seus serviços, aprovações, entregáveis e agenda pelo Portal do Cliente.",
    start_url: start,
    scope: "/acompanhar/",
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
    const token = url.searchParams.get("token") || "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      event.respondWith(new Response("Manifesto indisponível.", { status: 404, headers: { "cache-control": "no-store" } }));
      return;
    }
    // O manifesto não contém PIN, sessão nem dados de outros clientes.
    event.respondWith(new Response(JSON.stringify(buildPortalManifest(token)), {
      headers: {
        "content-type": "application/manifest+json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    }));
    return;
  }
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
