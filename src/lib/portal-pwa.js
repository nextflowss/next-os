// O Portal do Cliente é um aplicativo instalável separado da operação administrativa.
// O link permanente é o start_url; o PIN continua obrigatório dentro do Portal.
const PORTAL_PATH = /^\/acompanhar\/([a-f0-9]{64})\/?$/i;
const SITE_MANIFEST = "/manifest.json?v=5";

export function portalTokenFromPath(pathname = "") {
  return PORTAL_PATH.exec(String(pathname || ""))?.[1] || "";
}

export function portalManifestHref(token) {
  if (!/^[a-f0-9]{64}$/i.test(String(token || ""))) return "";
  return `/portal-client.webmanifest?token=${encodeURIComponent(token)}`;
}

function setManifest(href) {
  const links = Array.from(document.querySelectorAll('link[rel="manifest"]'));
  links.forEach((link) => link.remove());
  if (!href) return;
  const link = document.createElement("link");
  link.rel = "manifest";
  link.type = "application/manifest+json";
  link.href = href;
  link.setAttribute("data-nextos-manifest", "true");
  document.head.appendChild(link);
}

export function configureAppInstallManifest(pathname = window.location.pathname) {
  if (typeof document === "undefined") return;
  const token = portalTokenFromPath(pathname);
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (!token) {
    setManifest(SITE_MANIFEST);
    if (appleTitle) appleTitle.setAttribute("content", "Next OS");
    return;
  }

  // Nunca oferecer o manifesto administrativo enquanto o cliente instala o Portal.
  setManifest("");
  if (appleTitle) appleTitle.setAttribute("content", "Portal do Cliente");
  document.title = "Portal do Cliente | Next";

  if (!("serviceWorker" in navigator)) return; // iOS/Web Clip: guarda URL atual.
  const installManifest = () => {
    if (navigator.serviceWorker.controller && portalTokenFromPath(window.location.pathname) === token) {
      setManifest(portalManifestHref(token));
    }
  };
  installManifest();
  navigator.serviceWorker.ready.then(installManifest).catch(() => undefined);
  navigator.serviceWorker.addEventListener("controllerchange", installManifest, { once: true });
}
