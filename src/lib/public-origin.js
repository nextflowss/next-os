export const NEXTFLOWS_PUBLIC_ORIGIN = "https://nextflowss.com";
export const LEGACY_BASE44_HOST = "nextflowss.base44.app";

export function publicUrl(path = "/") {
  const normalizedPath = String(path || "/").startsWith("/") ? String(path || "/") : `/${path}`;
  return `${NEXTFLOWS_PUBLIC_ORIGIN}${normalizedPath}`;
}

export function redirectLegacyHostToCanonical() {
  if (typeof window === "undefined") return false;
  if (window.location.hostname !== LEGACY_BASE44_HOST) return false;

  // Keep the sign-in and staff routes usable on Base44 during the VPS cutover.
  // AuthProvider and PrivateRoute still enforce the usual access rules.
  const { pathname } = window.location;
  if (pathname === "/entrar" || pathname === "/entrar/" ||
      pathname === "/os" || pathname.startsWith("/os/")) return false;

  const target = `${NEXTFLOWS_PUBLIC_ORIGIN}${window.location.pathname}${window.location.search}${window.location.hash}`;
  window.location.replace(target);
  return true;
}
