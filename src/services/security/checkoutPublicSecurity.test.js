import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  countRecentAttempts,
  createActivationToken,
  enforceCheckoutRateLimit,
  normalizeActivationToken,
  PublicCheckoutSecurityError,
  requireAllowedOrigin,
  safeEqual,
  sha256,
} from "../../../base44/shared/checkout-public-security.ts";

const publicOrigin = "https://next.example.com";

function request(origin = publicOrigin) {
  return new Request("https://functions.example.com/checkout", {
    method: "POST",
    headers: origin ? { origin } : {},
  });
}

describe("proteção do checkout público do Next OS", () => {
  it("aceita somente a origem pública configurada", () => {
    expect(requireAllowedOrigin(request(), publicOrigin)).toBe(publicOrigin);
    expect(() => requireAllowedOrigin(request("https://evil.example"), publicOrigin)).toThrowError(PublicCheckoutSecurityError);
    expect(() => requireAllowedOrigin(request(""), publicOrigin)).toThrowError(PublicCheckoutSecurityError);
  });

  it("gera credencial aleatória e armazena apenas seu hash", async () => {
    const first = createActivationToken();
    const second = createActivationToken();

    expect(first).toMatch(/^[a-f0-9]{64}$/);
    expect(second).toMatch(/^[a-f0-9]{64}$/);
    expect(first).not.toBe(second);
    expect(normalizeActivationToken(first.toUpperCase())).toBe(first);

    const digest = await sha256(first);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).not.toBe(first);
    expect(safeEqual(digest, await sha256(first))).toBe(true);
    expect(safeEqual(digest, await sha256(second))).toBe(false);
  });

  it("bloqueia rajadas por dispositivo e por e-mail", () => {
    const now = Date.parse("2026-09-02T12:00:00.000Z");
    const recent = (count) => Array.from({ length: count }, (_, index) => ({
      criado_em: new Date(now - index * 30_000).toISOString(),
    }));
    const old = [{ criado_em: new Date(now - 11 * 60_000).toISOString() }];

    expect(countRecentAttempts([...recent(2), ...old], now, 10 * 60_000)).toBe(2);
    expect(() => enforceCheckoutRateLimit({
      fingerprintAttempts: recent(5),
      emailAttempts: [],
      nowMs: now,
    })).toThrowError(PublicCheckoutSecurityError);
    expect(() => enforceCheckoutRateLimit({
      fingerprintAttempts: [],
      emailAttempts: recent(3),
      nowMs: now,
    })).toThrowError(PublicCheckoutSecurityError);
    expect(() => enforceCheckoutRateLimit({
      fingerprintAttempts: recent(4),
      emailAttempts: recent(2),
      nowMs: now,
    })).not.toThrow();
  });

  it("mantém a credencial fora do retorno público e exige-a na consulta", () => {
    const root = resolve(import.meta.dirname, "../../..");
    const createSource = readFileSync(resolve(root, "base44/functions/createNextOSCheckout/handler.ts"), "utf8");
    const statusSource = readFileSync(resolve(root, "base44/functions/getNextOSCheckoutStatus/handler.ts"), "utf8");

    expect(createSource).toContain("activation_token_hash: activationTokenHash");
    expect(createSource).toContain("activation_token=");
    expect(createSource).not.toMatch(/return Response\.json\(\{[\s\S]{0,300}activationToken/);
    expect(statusSource).toContain("normalizeActivationToken(body?.activationToken)");
    expect(statusSource).toContain("safeEqual(tokenHash");
    expect(statusSource).toContain("requireAllowedOrigin(req, safeOrigin())");
  });

  it("cobra somente mensalidade e não inclui taxa de implantação", () => {
    const root = resolve(import.meta.dirname, "../../..");
    const createSource = readFileSync(resolve(root, "base44/functions/createNextOSCheckout/handler.ts"), "utf8");

    expect(createSource).toContain("valor_implantacao_centavos: 0");
    expect(createSource).not.toContain("stripeSetupLookupKey");
    expect(createSource).not.toMatch(/implantacao:\s*[1-9]/);
    expect(createSource).toContain("stripeMonthlyLookupKey");
    expect(createSource).toContain('subscription_data[trial_period_days]", "7');
  });
});
