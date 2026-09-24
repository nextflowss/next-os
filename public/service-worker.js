const CACHE = "next-os-shell-v5";
const SHELL = ["/next-os/entrar", "/manifest.json?v=4", "/next-os-n-v4-32.png", "/next-os-n-v4-180.png"];
let portalMediaAuthToken = "";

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

self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "portal-media-ping") {
    event.ports?.[0]?.postMessage({ ready: true, version: 5 });
    return;
  }
  if (data.type === "portal-media-auth") {
    portalMediaAuthToken = typeof data.token === "string" ? data.token : "";
  }
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname === "/portal-media-stream") {
    event.respondWith((async () => {
      const appId = String(url.searchParams.get("appId") || "");
      const token = String(url.searchParams.get("token") || "");
      const fileId = String(url.searchParams.get("fileId") || "");
      const functionsVersion = String(url.searchParams.get("functionsVersion") || "");

      if (!appId || !token || !fileId) {
        return new Response("Mídia inválida.", { status: 400 });
      }

      const headers = new Headers({
        "Content-Type": "application/json",
        "X-App-Id": appId,
        "X-Origin-URL": self.location.origin + "/",
        "X-Base44-Anonymous-Id": "portal-media",
      });
      if (portalMediaAuthToken) headers.set("Authorization", `Bearer ${portalMediaAuthToken}`);
      if (functionsVersion) headers.set("Base44-Functions-Version", functionsVersion);

      const range = event.request.headers.get("Range");
      if (range) headers.set("Range", range);

      return fetch(`/api/apps/${encodeURIComponent(appId)}/functions/cycleShare`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          operation: "public_media_stream",
          token,
          fileId,
        }),
        credentials: "same-origin",
      });
    })());
    return;
  }

  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
