import { describe, expect, it } from "vitest";
import { buildClientPortalMessage } from "./portalShareMessage";

describe("mensagem resumida do Portal do Cliente", () => {
  const url = "https://nextflowss.com/acompanhar/" + "a".repeat(64);
  it("inclui objetivo do portal, todos os módulos, link permanente, PIN e instalação", () => {
    const message = buildClientPortalMessage({ nome: "Gilielton Sousa" }, url, "5723");
    for (const label of ["serviços", "tarefas", "histórico", "agenda", "gravações",
      "publicações", "reuniões", "roteiros", "vídeos", "aprovar", "ajustes", "arquivos", "pagamentos", "vencimentos",
      "cobranças", "contrato", "Adicionar à Tela de Início", "PIN:"]) {
      expect(message.toLowerCase()).toContain(label.toLowerCase());
    }
    expect(message).toContain("5723");
    expect(message).toContain(url);
    expect(message.length).toBeLessThan(850);
  });

  it("não inventa nem expõe PIN antigo quando só existe hash", () => {
    const message = buildClientPortalMessage({ nome: "Gilielton Sousa" }, url);
    expect(message).toContain("código de 4 números já enviado");
    expect(message).toContain(url);
  });
});
