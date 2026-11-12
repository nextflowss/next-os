import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { mergeConfirmedRecord, upsertConfirmedRecords, reconcileConfirmedBatch, reconcileOperationalCache, resetOperationalCacheForAccess, invalidateProductionCaches, getOperationalAccessScope } from "./operational-cache";

let client;
beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
afterEach(() => { resetOperationalCacheForAccess(null, client); client.clear(); });

describe("cache de alteracoes confirmadas", () => {
  it("atualiza somente o registro confirmado e invalida telas dependentes", async () => {
    client.setQueryData(["next-os", "tarefas"], [{ id: "t", status: "pendente" }, { id: "other" }]);
    client.setQueryData(["next-os", "ciclos"], [{ id: "c" }]);
    await reconcileOperationalCache("Tarefa", { id: "t", status: "concluida" }, client);
    expect(client.getQueryData(["next-os", "tarefas"])).toEqual([{ id: "t", status: "concluida" }, { id: "other" }]);
    expect(client.getQueryState(["next-os", "ciclos"]).isInvalidated).toBe(true);
  });
  it("uma resposta antiga em voo nao restaura o valor anterior", async () => {
    const key = ["next-os", "tarefas"];
    client.setQueryData(key, [{ id: "t", status: "pendente" }]);
    let resolveRead;
    const read = client.fetchQuery({ queryKey: key, queryFn: () => new Promise((resolve) => { resolveRead = resolve; }) }).catch(() => null);
    await reconcileOperationalCache("Tarefa", { id: "t", status: "concluida" }, client);
    resolveRead([{ id: "t", status: "pendente" }]);
    await read;
    expect(client.getQueryData(key)[0].status).toBe("concluida");
  });
  it("invalida o cache de um ciclo apos uma alteracao confirmada na tarefa", async () => {
    const scoped = ["next-os", "cycle-scope", "cycle-1", "Tarefa"];
    client.setQueryData(scoped, [{ id: "t", status: "pendente" }]);
    await reconcileOperationalCache("Tarefa", { id: "t", status: "concluida" }, client);
    expect(client.getQueryState(scoped).isInvalidated).toBe(true);
    expect(client.getQueryData(scoped)).toEqual([{ id: "t", status: "pendente" }]);
    // Confirmacao nao inventa rows de um escopo parcialmente carregado.
  });

  it("invalida somente o ciclo alterado, sem descartar outros ciclos", async () => {
    client.setQueryData(["next-os", "tarefas"], [{ id: "task-a", ciclo_mensal_id: "c1", status: "pendente" }]);
    for (const id of ["c1", "c2", "c3"]) {
      client.setQueryData(["next-os", "cycle-scope", id, "Tarefa"], [{ id }]);
    }
    await reconcileOperationalCache("Tarefa", { id: "task-a", ciclo_mensal_id: "c1", status: "concluida" }, client);
    expect(client.getQueryState(["next-os", "cycle-scope", "c1", "Tarefa"]).isInvalidated).toBe(true);
    expect(client.getQueryState(["next-os", "cycle-scope", "c2", "Tarefa"]).isInvalidated).toBe(false);
    expect(client.getQueryState(["next-os", "cycle-scope", "c3", "Tarefa"]).isInvalidated).toBe(false);
  });

  it("invalida ciclos de origem e destino se a tarefa for movida", async () => {
    client.setQueryData(["next-os", "tarefas"], [{ id: "task-moved", ciclo_mensal_id: "c1" }]);
    for (const id of ["c1", "c2", "c3"]) {
      client.setQueryData(["next-os", "cycle-scope", id, "Tarefa"], [{ id }]);
    }
    await reconcileOperationalCache("Tarefa", { id: "task-moved", ciclo_mensal_id: "c2" }, client);
    expect(client.getQueryState(["next-os", "cycle-scope", "c1", "Tarefa"]).isInvalidated).toBe(true);
    expect(client.getQueryState(["next-os", "cycle-scope", "c2", "Tarefa"]).isInvalidated).toBe(true);
    expect(client.getQueryState(["next-os", "cycle-scope", "c3", "Tarefa"]).isInvalidated).toBe(false);
  });

  it("recálculo invalida apenas o ciclo afetado e nao faz GET automatico", async () => {
    const queryKey = ["next-os", "tarefas"];
    let reads = 0;
    await client.fetchQuery({ queryKey, queryFn: async () => { reads++; return [{ id: "task-a", ciclo_mensal_id: "c1" }]; } });
    client.setQueryData(["next-os", "cycle-scope", "c1", "PecaConteudo"], [{ id: "p1" }]);
    client.setQueryData(["next-os", "cycle-scope", "c2", "PecaConteudo"], [{ id: "p2" }]);
    await invalidateProductionCaches(client, { taskId: "task-a", cycleId: "c1" });
    expect(reads).toBe(1);
    expect(client.getQueryState(queryKey).isInvalidated).toBe(true);
    expect(client.getQueryState(["next-os", "cycle-scope", "c1", "PecaConteudo"]).isInvalidated).toBe(true);
    expect(client.getQueryState(["next-os", "cycle-scope", "c2", "PecaConteudo"]).isInvalidated).toBe(false);
  });

  it("mantem dashboards observados sincronizados sem consultar telas inativas", async () => {
    let cycleReads = 0;
    let taskReads = 0;
    const cyclesKey = ["next-os", "ciclos"];
    const tasksKey = ["next-os", "tarefas"];
    const cyclesFn = async () => { cycleReads += 1; return [{ id: "c1" }]; };
    await client.fetchQuery({ queryKey: cyclesKey, queryFn: cyclesFn });
    await client.fetchQuery({ queryKey: tasksKey, queryFn: async () => { taskReads += 1; return []; } });
    const observer = new QueryObserver(client, { queryKey: cyclesKey, queryFn: cyclesFn, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => undefined);
    try {
      await invalidateProductionCaches(client, { cycleId: "c1" });
      expect(cycleReads).toBe(2);
      expect(taskReads).toBe(1);
    } finally { unsubscribe(); }
  });

  it("nao reconcilia resposta da empresa anterior apos trocar acesso", async () => {
    const profile = { id: "user-a", empresa_id: "tenant-a", status: "ativo", papel: "admin", effectiveModules: ["tarefas"] };
    resetOperationalCacheForAccess(profile, client);
    const formerScope = getOperationalAccessScope();
    resetOperationalCacheForAccess({ ...profile, empresa_id: "tenant-b" }, client);
    client.setQueryData(["next-os", "tarefas"], [{ id: "task", status: "pendente" }]);
    await reconcileOperationalCache("Tarefa", { id: "task", status: "concluida" }, client, formerScope);
    expect(client.getQueryData(["next-os", "tarefas"])[0].status).toBe("pendente");
  });

  it("atualiza roteiro confirmado sem reler toda a coleção", async () => {
    client.setQueryData(["next-os", "roteiro-geracoes"], [{ id: "script", aprovacao_cliente_status: "pendente" }]);
    await reconcileOperationalCache("RoteiroGeracao", { id: "script", aprovacao_cliente_status: "aprovado", ciclo_mensal_id: "c1" }, client);
    expect(client.getQueryData(["next-os", "roteiro-geracoes"])[0].aprovacao_cliente_status).toBe("aprovado");
  });

  it("nao duplica um novo registro com placeholders de uma mutation", () => {
    const rows = [{ id: "optimistic-new" }];
    expect(mergeConfirmedRecord(rows, { id: "server-new" })).toEqual(rows);
  });

  it("lote confirmado insere registros novos e atualiza existentes sem esperar o staleTime", async () => {
    client.setQueryData(["next-os", "tarefas"], [
      { id: "old", status: "pendente", ciclo_mensal_id: "c1" },
    ]);
    client.setQueryData(["next-os", "ciclos"], [{ id: "c1", total_tarefas: 0 }]);

    await reconcileConfirmedBatch("Tarefa", [
      { id: "old", status: "concluida", ciclo_mensal_id: "c1" },
      { id: "new", status: "pendente", ciclo_mensal_id: "c1" },
    ], client);

    expect(client.getQueryData(["next-os", "tarefas"])).toEqual([
      { id: "old", status: "concluida", ciclo_mensal_id: "c1" },
      { id: "new", status: "pendente", ciclo_mensal_id: "c1" },
    ]);
    expect(client.getQueryState(["next-os", "ciclos"]).isInvalidated).toBe(true);
  });

  it("upsert de lote remove arquivado da lista ativa e preserva na lista todos", () => {
    expect(upsertConfirmedRecords([{ id: "x" }], [{ id: "x", arquivado: true }], false)).toEqual([]);
    expect(upsertConfirmedRecords([{ id: "x" }], [{ id: "x", arquivado: true }], true)).toEqual([{ id: "x", arquivado: true }]);
  });
  it("remove arquivados das listas ativas mas preserva historico todos", async () => {
    client.setQueryData(["next-os", "contratos", "ativos"], [{ id: "c" }]);
    client.setQueryData(["next-os", "contratos", "todos"], [{ id: "c" }]);
    await reconcileOperationalCache("Contrato", { id: "c", arquivado: true }, client);
    expect(client.getQueryData(["next-os", "contratos", "ativos"])).toEqual([]);
    expect(client.getQueryData(["next-os", "contratos", "todos"])).toEqual([{ id: "c", arquivado: true }]);
  });
  it("trocar empresa limpa dados da empresa anterior", () => {
    const profile = { id: "user", empresa_id: "a", status: "ativo", effectiveModules: ["tarefas"] };
    resetOperationalCacheForAccess(profile, client);
    client.setQueryData(["next-os", "tarefas"], [{ id: "private-a" }]);
    resetOperationalCacheForAccess({ ...profile, empresa_id: "b" }, client);
    expect(client.getQueryData(["next-os", "tarefas"])).toBeUndefined();
  });
  it("mantem o cache na revalidacao da mesma sessao e limpa ao revogar modulos", () => {
    const profile = { id: "user", empresa_id: "a", status: "ativo", effectiveModules: ["tarefas"] };
    resetOperationalCacheForAccess(profile, client);
    client.setQueryData(["next-os", "tarefas"], [{ id: "t" }]);
    resetOperationalCacheForAccess({ ...profile }, client);
    expect(client.getQueryData(["next-os", "tarefas"])).toEqual([{ id: "t" }]);
    resetOperationalCacheForAccess({ ...profile, effectiveModules: [] }, client);
    expect(client.getQueryData(["next-os", "tarefas"])).toBeUndefined();
  });
});
