import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { mergeConfirmedRecord, reconcileOperationalCache, resetOperationalCacheForAccess } from "./operational-cache";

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

  it("nao duplica um novo registro com placeholders de uma mutation", () => {
    const rows = [{ id: "optimistic-new" }];
    expect(mergeConfirmedRecord(rows, { id: "server-new" })).toEqual(rows);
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
