import { describe, expect, it, vi } from "vitest";
import { confirmTaskWrite, matchesSavedTaskPatch, mayHaveCommittedTaskWrite } from "./task-write-confirmation";

describe("confirmacao de gravacoes interrompidas no Safari", () => {
  it("distingue resposta perdida de alteracao realmente nao persistida", async () => {
    const getRecord = vi.fn(async () => ({
      id: "t1", responsavel_id: "novo", responsaveis_ids: ["novo"], status: "em_andamento",
    }));
    const result = await confirmTaskWrite("t1", { responsavel_id: "novo", responsaveis_ids: ["novo"] }, getRecord);
    expect(result.status).toBe("confirmed");
    expect(getRecord).toHaveBeenCalledWith("t1");
    expect((await confirmTaskWrite("t1", { responsavel_id: "antigo" }, getRecord)).status)
      .toBe("not_confirmed");
  });

  it("compara arrays sem confundir mudanca de ordem com falha", () => {
    expect(matchesSavedTaskPatch({ id: "t", responsaveis_ids: ["dois", "um"], responsavel_id: "um" },
      { responsaveis_ids: ["um", "dois"], responsavel_id: "um" })).toBe(true);
    expect(matchesSavedTaskPatch({ id: "t", responsaveis_ids: ["um"] },
      { responsaveis_ids: ["um", "dois"] })).toBe(false);
  });

  it("nao confunde o nome legado com um perfil de responsavel validado", () => {
    expect(matchesSavedTaskPatch({ id: "t", responsavel_id: "p-1", responsavel: "Nome validado no servidor" },
      { responsavel_id: "p-1", responsavel: "Nome em cache" })).toBe(true);
  });

  it("falha de consulta nao informa sucesso nem que a gravacao foi rejeitada", async () => {
    const result = await confirmTaskWrite("t", { status: "concluida" }, async () => {
      throw new Error("Network Error");
    });
    expect(result.status).toBe("unavailable");
  });

  it("identifica erros ambiguos e rejeicoes definitivas", () => {
    expect(mayHaveCommittedTaskWrite(new Error("Network Error"))).toBe(true);
    expect(mayHaveCommittedTaskWrite({ status: 504, message: "Gateway Timeout" })).toBe(true);
    expect(mayHaveCommittedTaskWrite({ status: 403, message: "Acesso negado" })).toBe(false);
    expect(mayHaveCommittedTaskWrite({ status: 409, message: "Dependência bloqueada" })).toBe(false);
  });
});
