import { describe, expect, it } from "vitest";
import { buildClientPortalMessage } from "./portalShareMessage";

describe("mensagem curta do Portal do Cliente", () => {
  const url = "https://nextflowss.com/acompanhar/" + "a".repeat(64);

  it("mantém saudação, serviços principais, acesso, PIN e instrução curta", () => {
    const message = buildClientPortalMessage({ nome: "Dagilla Lopes" }, url, "5723");
    expect(message).toContain("Olá, Dagilla!");
    for (const label of ["roteiros", "vídeos", "aprovações", "agenda", "pagamentos", "Acesse:", "PIN:"]) {
      expect(message.toLowerCase()).toContain(label.toLowerCase());
    }
    expect(message).toContain("*PIN:* 5723");
    expect(message).toContain("salvar o portal na tela inicial");
    expect(message).toContain(url);
    expect(message.split(url)).toHaveLength(2); // um único link, sem repetição
    expect(message.length).toBeLessThan(420);
    expect(message).not.toContain("Você encontra:");
    expect(message).not.toContain("Safari");
    expect(message).not.toContain("Chrome");
  });

  it("não inventa nem revela PIN antigo quando só existe o hash", () => {
    const message = buildClientPortalMessage({ nome: "Dagilla Lopes" }, url);
    expect(message).toContain("*PIN:* use o código já enviado pela Next");
    expect(message).not.toMatch(/\*PIN:\* \d{4}/);
    expect(message).toContain(url);
  });

  it("não aceita PIN inválido ou valores acidentais", () => {
    expect(buildClientPortalMessage({}, url, "12345")).toContain("use o código já enviado");
    expect(buildClientPortalMessage({}, url, "0000")).toContain("*PIN:* 0000");
  });
});
