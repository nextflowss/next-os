import { describe, expect, it } from "vitest";
import { hasExistingRoteiro } from "./roteiroState";

describe("existência de roteiro no backend", () => {
  it.each([
    [{ roteiro_conversa_id: "conversation" }, null],
    [{ roteiro_id: "legacy" }, null],
    [{ roteiros_ia: "{}" }, null],
    [{}, { possui_roteiros: true }],
  ])("abre roteiro existente em vez de gerar outro", (piece, conversation) => {
    expect(hasExistingRoteiro(piece, conversation)).toBe(true);
  });

  it("não considera cache local como fonte de existência", () => {
    localStorage.setItem("nextos_roteiros_peca_peca-1", "{}");
    expect(hasExistingRoteiro({ id: "peca-1" }, null)).toBe(false);
  });
});
