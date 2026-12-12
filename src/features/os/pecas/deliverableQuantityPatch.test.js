import { describe, expect, it } from "vitest";
import { newDeliverableQuantityPatch } from "./deliverableQuantityPatch";

describe("quantidades do entregável", () => {
  it("preserva o lote e a contagem confirmada ao editar ou reabrir", () => {
    const existing = { controle_entregavel: "lote", quantidade_total: 15, quantidade_concluida: 7 };
    for (const status of ["producao", "aprovado", "publicado"]) {
      const patch = newDeliverableQuantityPatch({ isEditing: true, status });
      expect(patch).toEqual({});
      expect({ ...existing, ...patch }).toEqual(existing);
    }
  });
  it("preserva os valores iniciais para novos entregáveis", () => {
    expect(newDeliverableQuantityPatch({ isEditing: false, status: "producao" })).toEqual({
      controle_entregavel: "individual", quantidade_total: 1, quantidade_concluida: 0,
    });
    expect(newDeliverableQuantityPatch({ isEditing: false, status: "aprovado" }).quantidade_concluida).toBe(1);
  });
});
