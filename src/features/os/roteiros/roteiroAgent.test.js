import { describe, expect, it } from "vitest";
import {
  prepareRoteiroMessages,
  ROTEIRO_API_MAX_MESSAGES,
  ROTEIRO_API_MESSAGE_CHARS,
} from "./roteiroAgent";

describe("prepareRoteiroMessages", () => {
  it("divide uma resposta longa antes de continuar o roteiro", () => {
    const longRoteiro = [
      "**Vídeo 1**\n" + "A".repeat(11_000),
      "**Vídeo 2**\n" + "B".repeat(11_000),
      "**Vídeo 3**\n" + "C".repeat(11_000),
      "**Vídeo 4**\n" + "D".repeat(11_000),
    ].join("\n");

    const result = prepareRoteiroMessages([
      { role: "assistant", content: longRoteiro },
      { role: "user", content: "gera atualizado o video 2, 3 e 4 pra mim" },
    ]);

    expect(result.length).toBeGreaterThan(2);
    expect(result.at(-1)).toEqual({ role: "user", content: "gera atualizado o video 2, 3 e 4 pra mim" });
    expect(result.every((message) => message.content.length <= ROTEIRO_API_MESSAGE_CHARS)).toBe(true);
    expect(result.map((message) => message.content).join("")).toContain("**Vídeo 4**");
  });

  it("mantém o histórico recente dentro do limite de mensagens do backend", () => {
    const history = Array.from({ length: 80 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: `mensagem-${index}`,
    }));

    const result = prepareRoteiroMessages(history);

    expect(result.length).toBeLessThanOrEqual(ROTEIRO_API_MAX_MESSAGES);
    expect(result.at(-1)?.content).toBe("mensagem-79");
    expect(result[0]?.content).toBe(`mensagem-${80 - result.length}`);
  });

  it("remove roles inválidos e conteúdos vazios antes da chamada", () => {
    expect(prepareRoteiroMessages([
      { role: "system", content: "não deve sair do frontend" },
      { role: "assistant", content: "" },
      { role: "user", content: "pedido válido" },
    ])).toEqual([{ role: "user", content: "pedido válido" }]);
  });
});
