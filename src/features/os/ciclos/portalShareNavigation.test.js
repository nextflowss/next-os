import { describe, expect, it } from "vitest";
import { buildPortalWhatsAppUrl, portalShareErrorMessage } from "./portalShareNavigation";

describe("navegação de compartilhamento do Portal", () => {
  it("cria link direto para WhatsApp no iPhone, sem aba intermediária", () => {
    const url = buildPortalWhatsAppUrl("55 (98) 99999-0000", "Olá! Link: https://nextflowss.com/acompanhar/abc", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_5)");
    expect(url.startsWith("https://wa.me/5598999990000?text=")).toBe(true);
    expect(decodeURIComponent(url)).toContain("Link: https://nextflowss.com/acompanhar/abc");
    expect(url).not.toContain("about:blank");
  });

  it("cria link adequado para WhatsApp Web no desktop", () => {
    const url = buildPortalWhatsAppUrl("5598988887777", "Mensagem do portal", "Mozilla/5.0 Windows NT 10.0");
    expect(url).toContain("https://web.whatsapp.com/send?phone=5598988887777");
    expect(decodeURIComponent(url)).toContain("Mensagem do portal");
  });

  it("não gera link para telefone inválido", () => {
    expect(buildPortalWhatsAppUrl("123", "Mensagem", "iPhone")).toBe("");
  });

  it("traduz falha de autenticação em orientação útil sem mudar PIN", () => {
    const err = {
      response: {
        status: 401,
        data: { error: "Authentication required", code: "NOT_AUTHENTICATED" },
      },
    };
    const message = portalShareErrorMessage(err);
    expect(message).toContain("sessão administrativa expirou");
    expect(message).toContain("não foi alterado");
  });

  it("não expõe HTTP 401 bruto ao usuário ao informar PIN incorreto", () => {
    const err = {
      response: { status: 401, data: { error: "PIN incorreto.", code: "PORTAL_PIN_INCORRECT" } },
    };
    expect(portalShareErrorMessage(err)).toContain("não corresponde");
    expect(portalShareErrorMessage(err)).not.toContain("status code");
  });
});
