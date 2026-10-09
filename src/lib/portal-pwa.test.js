import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configureAppInstallManifest, portalManifestHref, portalTokenFromPath } from "./portal-pwa";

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

  it("isola cada cliente por link permanente e descarta rotas inválidas", () => {
    expect(portalTokenFromPath("/acompanhar/" + tokenA)).toBe(tokenA);
    expect(portalTokenFromPath("/entrar")).toBe("");
    expect(portalTokenFromPath("/acompanhar/../../os")).toBe("");
    expect(portalManifestHref(tokenA)).not.toBe(portalManifestHref(tokenB));
    expect(portalManifestHref("../../login")).toBe("");
  });

  it("não oferece manifest de login ao cliente e instala manifesto único após SW assumir o controle", async () => {
    const handlers = {};
    const serviceWorker = { controller: null, ready: Promise.resolve(), addEventListener: vi.fn((event, cb) => { handlers[event] = cb; }) };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: serviceWorker });
    window.history.replaceState({}, "", "/acompanhar/" + tokenA);
    configureAppInstallManifest(window.location.pathname);

    expect(document.querySelector('link[rel="manifest"]')).toBeNull();
    expect(document.querySelector('meta[name="apple-mobile-web-app-title"]').content).toBe("Portal do Cliente");
    serviceWorker.controller = {};
    handlers.controllerchange();
    await Promise.resolve();
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe(portalManifestHref(tokenA));
  });
});
