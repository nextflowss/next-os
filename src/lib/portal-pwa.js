// O Portal do Cliente é um aplicativo instalável separado da operação administrativa.
// O PWA agora é único por app; links antigos continuam válidos como deep links.
const LEGACY_PORTAL_PATH = /^\/acompanhar\/([a-f0-9]{64})\/?$/i;
const GLOBAL_PORTAL_PATH = /^\/portal(?:\/|$)/i;
const SITE_MANIFEST = "/manifest.json?v=5";
const PORTAL_MANIFEST = "/portal-client.webmanifest?v=2";

export function portalTokenFromPath(pathname = "") {
  return LEGACY_PORTAL_PATH.exec(String(pathname || ""))?.[1] || "";
}

export function isClientPortalPath(pathname = "") {
  const value = String(pathname || "");
  return GLOBAL_PORTAL_PATH.test(value) || LEGACY_PORTAL_PATH.test(value);
}

export function portalManifestHref() {
  return PORTAL_MANIFEST;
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
  const portal = isClientPortalPath(pathname);
  const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (!portal) {
    setManifest(SITE_MANIFEST);
    if (appleTitle) appleTitle.setAttribute("content", "Next OS");
    return;
  }

  setManifest(PORTAL_MANIFEST);
  if (appleTitle) appleTitle.setAttribute("content", "Portal do Cliente");
  document.title = "Portal do Cliente | Next";
}
