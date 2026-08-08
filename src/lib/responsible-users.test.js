import { describe, expect, it } from "vitest";

import {
  isSelectableResponsible,
  recommendedCategoryForTaskType,
  responsibleIdentity,
} from "./responsible-users";

const active = {
  id: "access-1", user_id: "user-1", nome: "Julio", status: "ativo", papel: "producao",
  categorias_responsabilidade: ["gravacao", "edicao"], eligibleResources: ["Tarefa", "PecaConteudo"], arquivado: false,
};

describe("responsáveis autorizados", () => {
  it("mapeia somente tipos com correspondência operacional real", () => {
    expect(recommendedCategoryForTaskType("gravacao")).toBe("gravacao");
    expect(recommendedCategoryForTaskType("edicao")).toBe("edicao");
    expect(recommendedCategoryForTaskType("investidor")).toBe("");
    expect(recommendedCategoryForTaskType("outro")).toBe("");
  });

  it("seleciona apenas ativo, vinculado e elegível para a área", () => {
    expect(isSelectableResponsible(active, "Tarefa")).toBe(true);
    expect(isSelectableResponsible({ ...active, status: "suspenso" }, "Tarefa")).toBe(false);
    expect(isSelectableResponsible({ ...active, status: "revogado" }, "Tarefa")).toBe(false);
    expect(isSelectableResponsible({ ...active, status: "convidado", user_id: "" }, "Tarefa")).toBe(false);
    expect(isSelectableResponsible({ ...active, papel: "comercial", eligibleResources: ["Cliente"] }, "Tarefa")).toBe(false);
    expect(isSelectableResponsible({ ...active, eligibleResources: ["Contrato"] }, "Contrato")).toBe(true);
  });

  it("preserva snapshot quando o responsável perdeu acesso", () => {
    const identity = responsibleIdentity({ responsavel_id: active.id, responsavel_nome_snapshot: "Julio" }, [{ ...active, status: "revogado" }]);
    expect(identity.name).toBe("Julio");
    expect(identity.inactive).toBe(true);
  });

  it("mantém registro legado sem responsável como categoria explícita", () => {
    expect(responsibleIdentity({}, []).unassigned).toBe(true);
    expect(responsibleIdentity({ responsavel: "Nome legado" }, []).legacy).toBe(true);
  });
});
