import { describe, expect, it } from "vitest";
import { getDeliverableProgress, safeExternalHref } from "./deliverableProgress";

describe("progresso de entregáveis em lote", () => {
  it("gera resumo natural e percentual para Reels", () => {
    expect(getDeliverableProgress({ tipo_de_peca: "reels", controle_entregavel: "lote", quantidade_total: 4, quantidade_concluida: 2 })).toEqual(expect.objectContaining({
      total: 4,
      done: 2,
      remaining: 2,
      percent: 50,
      isBatch: true,
      summary: "4 Reels · 2 concluídos",
    }));
  });

  it("usa concordância feminina para fotos", () => {
    expect(getDeliverableProgress({ tipo_de_peca: "foto", controle_entregavel: "lote", quantidade_total: 15, quantidade_concluida: 1 }).summary).toBe("15 fotos · 1 concluída");
  });

  it("limita progresso inválido ao total", () => {
    expect(getDeliverableProgress({ tipo_de_peca: "reels", quantidade_total: 4, quantidade_concluida: 8 })).toEqual(expect.objectContaining({ done: 4, percent: 100 }));
  });
});

describe("links externos do entregável", () => {
  it("aceita somente HTTP e HTTPS", () => {
    expect(safeExternalHref("https://drive.google.com/folder/123")).toBe("https://drive.google.com/folder/123");
    expect(safeExternalHref("http://example.com/file")).toBe("http://example.com/file");
    expect(safeExternalHref("javascript:alert(1)")).toBe("");
    expect(safeExternalHref("arquivo-local")).toBe("");
  });
});
