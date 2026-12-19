import { describe, expect, it } from "vitest";
import { projectNativeHistory, readNativeHistoryFilters } from "./nativeRoteiroHistory";

describe("histórico nativo de roteiros", () => {
  it("preserva o recorte de ciclo, peça, cliente e conversa sem seguir links", () => {
    const selection = readNativeHistoryFilters(new URLSearchParams("ciclo=c1&peca=p1&cliente=cl1&conversa=t1"));
    const original = { id: "r1", ...selection, titulos: ["  Um roteiro  "], drive_cliente_pdf_url: "https://private.example/file",
      aprovacao_cliente_comentario: "private commentary", aprovacao_cliente_status: "aprovado",
      quantidade_roteiros: 1, numero_geracao: 4 };
    expect(projectNativeHistory([original, { ...original, id: "r2", ciclo_mensal_id: "c2" },
      { ...original, id: "r3", arquivado: true }], selection, "tenant-1")).toEqual([
      { id: "r1", sequence: 4, count: 1, titles: ["Um roteiro"], approval: "Aprovado pelo cliente" },
    ]);
  });

  it("recusa escopo inválido, duplicado ou resposta explicitamente de outra empresa", () => {
    for (const query of ["ciclo=", "ciclo=x&ciclo=y", "peca=foo%2Fbar", "cliente=abc%20def"]) {
      expect(readNativeHistoryFilters(new URLSearchParams(query))).toBeNull();
    }
    expect(() => projectNativeHistory([{ id: "r1", empresa_id: "t2" }], {}, "t1")).toThrow();
    expect(() => projectNativeHistory([{ id: "r1" }, { id: "r1" }], {}, "t1")).toThrow();
    expect(() => projectNativeHistory(undefined, {}, "t1")).toThrow();
  });
});

