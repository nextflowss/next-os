const CACHE = "next-os-shell-v9";
const isOurShell = (key) => /^next-os-shell-v[0-9]+$/.test(key);
const SHELL = ["/next-os/entrar", "/portal", "/manifest.json?v=5", "/portal-client.webmanifest?v=2", "/next-os-n-v4-32.png", "/next-os-n-v4-180.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE && isOurShell(key)).map((key) => caches.delete(key))))
  );
  self.clients.claim();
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
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});

// Never expose personal data on the lock screen or follow provider URLs.
self.addEventListener("push", (event) => {
  let path = "/os";
  try { if (event.data?.json()?.audience === "portal") path = "/portal"; } catch { /* generic notification */ }
  event.waitUntil(self.registration.showNotification("Next OS", {
    body: "Você tem uma nova atualização. Abra o aplicativo para consultar.",
    tag: path === "/portal" ? "nextos-portal-update" : "nextos-staff-update",
    icon: "/next-os-icon-192.png",
    data: { path },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path === "/portal" ? "/portal" : "/os";
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      const url = new URL(client.url);
      if (url.origin === self.location.origin && (url.pathname === path || url.pathname.startsWith(path + "/")) && typeof client.focus === "function") return client.focus();
    }
    return self.clients.openWindow(path);
  })());
});
