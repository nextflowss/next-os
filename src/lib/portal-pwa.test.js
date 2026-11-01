import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureAppInstallManifest, isClientPortalPath, portalManifestHref, portalTokenFromPath } from "./portal-pwa";

const tokenA = "a".repeat(64);
const tokenB = "b".repeat(64);

beforeEach(() => {
  document.head.innerHTML = '<meta name="apple-mobile-web-app-title" content="Next OS"/><link rel="manifest" href="/manifest.json?v=4"/>';
  window.history.replaceState({}, "", "/");
});
afterEach(() => vi.restoreAllMocks());

describe("instalação do Portal do Cliente", () => {
  it("mantém manifesto administrativo apenas fora das rotas do portal", () => {
    configureAppInstallManifest("/os/ciclos");
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest.json?v=5");
    expect(document.querySelector('meta[name="apple-mobile-web-app-title"]').content).toBe("Next OS");
  });

  it("usa um único manifesto do Portal e mantém links antigos reconhecidos", () => {
    expect(portalTokenFromPath("/acompanhar/" + tokenA)).toBe(tokenA);
    expect(portalTokenFromPath("/entrar")).toBe("");
    expect(portalTokenFromPath("/acompanhar/../../os")).toBe("");
    expect(isClientPortalPath("/portal")).toBe(true);
    expect(isClientPortalPath("/acompanhar/" + tokenB)).toBe(true);
    expect(isClientPortalPath("/os/ciclos")).toBe(false);
    expect(portalManifestHref(tokenA)).toBe("/portal-client.webmanifest?v=2");
    expect(portalManifestHref(tokenA)).toBe(portalManifestHref(tokenB));
  });

  it("oferece o manifesto global imediatamente no portal e nos links antigos", () => {
    window.history.replaceState({}, "", "/portal");
    configureAppInstallManifest(window.location.pathname);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/portal-client.webmanifest?v=2");
    expect(document.querySelector('meta[name="apple-mobile-web-app-title"]').content).toBe("Portal do Cliente");

    window.history.replaceState({}, "", "/acompanhar/" + tokenA);
    configureAppInstallManifest(window.location.pathname);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/portal-client.webmanifest?v=2");
  });
});
