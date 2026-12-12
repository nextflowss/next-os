import { describe, expect, it } from "vitest";
import { getDeliverableGroupProgress, getDeliverableProgress, safeExternalHref } from "./deliverableProgress";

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

  it("mantém 100% quando o álbum possui 21 imagens para 15 contratadas", () => {
    expect(getDeliverableProgress({ tipo_de_peca: "foto", controle_entregavel: "lote", quantidade_total: 15, quantidade_concluida: 21 })).toEqual(expect.objectContaining({ done: 15, remaining: 0, percent: 100, summary: "15 fotos · 15 concluídas" }));
  });

  it("limita progresso inválido ao total", () => {
    expect(getDeliverableProgress({ tipo_de_peca: "reels", quantidade_total: 4, quantidade_concluida: 8 })).toEqual(expect.objectContaining({ done: 4, percent: 100 }));
  });
});

describe("progresso agregado do grupo", () => {
  it("pondera o percentual pela quantidade total dos entregáveis", () => {
    expect(getDeliverableGroupProgress([
      { controle_entregavel: "lote", quantidade_total: 4, quantidade_concluida: 3 },
      { controle_entregavel: "lote", quantidade_total: 8, quantidade_concluida: 5 },
    ])).toEqual({
      total: 12,
      done: 8,
      remaining: 4,
      percent: 67,
    });
  });

  it("considera entregável individual finalizado e ignora cancelados", () => {
    expect(getDeliverableGroupProgress([
      { controle_entregavel: "individual", quantidade_total: 1, status_da_peca: "publicado" },
      { controle_entregavel: "lote", quantidade_total: 4, quantidade_concluida: 2 },
      { controle_entregavel: "lote", quantidade_total: 10, quantidade_concluida: 0, status_da_peca: "cancelado" },
    ])).toEqual({
      total: 5,
      done: 3,
      remaining: 2,
      percent: 60,
    });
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
