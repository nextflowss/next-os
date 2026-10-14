import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";
import { resetOperationalCacheForAccess } from "./operational-cache";

const PROFILE_A = { id: "usuario-1", empresa_id: "empresa-A", status: "ativo", papel: "producao", effectiveModules: ["tarefas"] };
const KEY = "nextos:operational-session:v1";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let client;

beforeEach(() => {
  sessionStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  resetOperationalCacheForAccess(null, client);
});
afterEach(() => {
  resetOperationalCacheForAccess(null, client);
  client.clear();
});

describe("snapshot de sessao, escopo e persistencia", () => {
  it("salva apenas leituras confirmadas, nao o estado otimista", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({
      queryKey: nextOsKeys.tarefas(),
      queryFn: async () => [{ id: "task", status: "pendente" }],
    });
    await sleep(430);
    expect(JSON.parse(sessionStorage.getItem(KEY)).entries[0].rows[0].status).toBe("pendente");
    client.setQueryData(nextOsKeys.tarefas(), [{ id: "task", status: "concluida" }]);
    await sleep(430);
    expect(JSON.parse(sessionStorage.getItem(KEY)).entries[0].rows[0].status).toBe("pendente");
  });

  it("trocar empresa ou revogar acesso limpa cache e snapshot da empresa anterior", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "task-a" }] });
    await sleep(430);
    expect(sessionStorage.getItem(KEY)).toBeTruthy();
    resetOperationalCacheForAccess({ ...PROFILE_A, empresa_id: "empresa-B" }, client);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(client.getQueryData(nextOsKeys.tarefas())).toBeUndefined();
    resetOperationalCacheForAccess(null, client);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("nao guarda conversas, contratos e financeiro no armazenamento de sessao", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await Promise.all([
      client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "task" }] }),
      client.fetchQuery({ queryKey: nextOsKeys.financeiro(), queryFn: async () => [{ id: "conta-secreta" }] }),
      client.fetchQuery({ queryKey: nextOsKeys.conversas("todas"), queryFn: async () => [{ id: "conversa-secreta" }] }),
    ]);
    await sleep(430);
    const persisted = sessionStorage.getItem(KEY);
    expect(persisted).toContain("task");
    expect(persisted).not.toContain("conta-secreta");
    expect(persisted).not.toContain("conversa-secreta");
  });
});
