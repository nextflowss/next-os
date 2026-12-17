import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGACY_BASE44_HOST, publicUrl, redirectLegacyHostToCanonical } from "./public-origin";

afterEach(() => vi.unstubAllGlobals());

function simulate(pathname, hostname = LEGACY_BASE44_HOST) {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { hostname, pathname, search: "?tab=1", hash: "#section", replace } });
  return replace;
}

describe("Base44 contingency for staff access", () => {
  it.each(["/entrar", "/entrar/", "/os", "/os/", "/os/clientes", "/os/config/empresas", "/portal", "/portal/", "/acompanhar/a", "/acompanhar/Ab_9-/"])(
    "keeps %s on the existing authenticated origin", (path) => {
      const replace = simulate(path);
      expect(redirectLegacyHostToCanonical()).toBe(false);
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it.each(["/", "/next-os", "/oscar", "/entrar-outro", "/portal-outro", "/acompanhar/a/extra"])(
    "preserves the canonical redirect outside the staff routes: %s", (path) => {
      const replace = simulate(path);
      expect(redirectLegacyHostToCanonical()).toBe(true);
      expect(replace).toHaveBeenCalledWith(`https://nextflowss.com${path}?tab=1#section`);
    },
  );

  it("never redirects other hosts or changes public link generation", () => {
    const replace = simulate("/next-os", "nextflowss.com");
    expect(redirectLegacyHostToCanonical()).toBe(false);
    expect(replace).not.toHaveBeenCalled();
    expect(publicUrl("oauth/google/callback")).toBe("https://nextflowss.com/oauth/google/callback");
  });
});
