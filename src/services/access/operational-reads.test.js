import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { readOperationalResource } from "./operational-reads";

const mocks = vi.hoisted(() => ({ listResource: vi.fn(), listScoped: vi.fn() }));
vi.mock("./access.service", () => ({
  authorizedDataService: {
    listResource: (...args) => mocks.listResource(...args),
    listResourceForCycle: (...args) => mocks.listScoped(...args),
  },
}));

let client;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mocks.listResource.mockReset().mockResolvedValue([{ id: "task-1", status: "pendente" }]);
  mocks.listScoped.mockReset().mockResolvedValue([{ id: "task-focused", status: "pendente" }]);
});

describe("cache compartilhado para leituras do Next OS", () => {
  it("consulta apenas uma vez quando Ciclos e Tarefas pedem o mesmo recurso", async () => {
    const [a, b] = await Promise.all([
      readOperationalResource(client, "Tarefa"),
      readOperationalResource(client, "Tarefa"),
    ]);
    expect(a).toEqual(b);
    expect(mocks.listResource).toHaveBeenCalledTimes(1);
    await readOperationalResource(client, "Tarefa");
    expect(mocks.listResource).toHaveBeenCalledTimes(1);
  });

  it("revalida apos invalidacao confirmada e respeita revalidacao manual", async () => {
    await readOperationalResource(client, "Tarefa");
    mocks.listResource.mockResolvedValue([{ id: "task-1", status: "concluida" }]);
    await client.invalidateQueries({ queryKey: nextOsKeys.tarefas(), refetchType: "none" });
    expect((await readOperationalResource(client, "Tarefa"))[0].status).toBe("concluida");
    expect(mocks.listResource).toHaveBeenCalledTimes(2);
    await readOperationalResource(client, "Tarefa", { force: true });
    expect(mocks.listResource).toHaveBeenCalledTimes(3);
  });

  it("erro de rede nao substitui dados confirmados por lista vazia", async () => {
    await readOperationalResource(client, "Tarefa");
    await client.invalidateQueries({ queryKey: nextOsKeys.tarefas(), refetchType: "none" });
    mocks.listResource.mockRejectedValueOnce(Object.assign(new Error("Limite"), { status: 429 }));
    await expect(readOperationalResource(client, "Tarefa")).rejects.toMatchObject({ status: 429 });
    expect(client.getQueryData(nextOsKeys.tarefas())).toEqual([{ id: "task-1", status: "pendente" }]);
  });

  it("consulta um ciclo isoladamente, sem substituir a lista global", async () => {
    const [globalTasks, focusedTasks] = await Promise.all([
      readOperationalResource(client, "Tarefa"),
      readOperationalResource(client, "Tarefa", { cycleId: "cycle-1" }),
    ]);
    expect(globalTasks[0].id).toBe("task-1");
    expect(focusedTasks[0].id).toBe("task-focused");
    expect(mocks.listScoped).toHaveBeenCalledWith("Tarefa", "cycle-1", "ordem");
    expect(client.getQueryData(nextOsKeys.tarefas())[0].id).toBe("task-1");
    expect(client.getQueryData(["next-os", "cycle-scope", "cycle-1", "Tarefa"])[0].id).toBe("task-focused");
  });

  it("preserva historico de ciclos arquivados em cache isolado da lista ativa", async () => {
    mocks.listResource.mockResolvedValue([
      { id: "cycle-1", nome_ciclo: "Outubro", arquivado: false },
      { id: "cycle-2", nome_ciclo: "Agosto", arquivado: true },
    ]);
    const active = await readOperationalResource(client, "CicloMensal");
    const all = await readOperationalResource(client, "CicloMensal", { includeArchived: true });
    expect(active.map((item) => item.id)).toEqual(["cycle-1"]);
    expect(all.map((item) => item.id)).toEqual(["cycle-1", "cycle-2"]);
    expect(client.getQueryData(nextOsKeys.ciclos())).toHaveLength(1);
    expect(client.getQueryData(nextOsKeys.ciclosAll())).toHaveLength(2);
    await readOperationalResource(client, "CicloMensal", { includeArchived: true });
    expect(mocks.listResource).toHaveBeenCalledTimes(2);
  });

  it("nao transforma entregaveis arquivados nem compromissos cancelados em ativos", async () => {
    mocks.listResource.mockResolvedValueOnce([{ id: "a", arquivado: true }, { id: "b" }]);
    expect(await readOperationalResource(client, "PecaConteudo")).toHaveLength(1);
    mocks.listResource.mockResolvedValueOnce([{ id: "c", status: "cancelado" }, { id: "d", status: "agendado" }]);
    expect(await readOperationalResource(client, "Agenda")).toEqual([{ id: "d", status: "agendado" }]);
  });
});
