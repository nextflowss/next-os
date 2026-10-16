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
    // Outra requisicao terminando nao pode vazar uma gravacao otimista.
    await client.fetchQuery({ queryKey: nextOsKeys.ciclos(), queryFn: async () => [{ id: "cycle" }] });
    await sleep(430);
    const afterOtherRead = JSON.parse(sessionStorage.getItem(KEY));
    expect(afterOtherRead.entries.some((row) => row.name === "tarefas")).toBe(false);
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

  it("restaura apos reload somente apos validar o mesmo perfil", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "persistida", status: "pendente" }] });
    await sleep(430);
    const saved = sessionStorage.getItem(KEY);
    expect(saved).toContain("persistida");

    // Simula o novo carregamento do bundle: estado de modulo e cache limpos,
    // mas o sessionStorage permanece dentro da mesma aba.
    vi.resetModules();
    const fresh = await import("./operational-cache.js");
    const reloadedClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    expect(reloadedClient.getQueryData(nextOsKeys.tarefas())).toBeUndefined();
    fresh.resetOperationalCacheForAccess(PROFILE_A, reloadedClient);
    expect(reloadedClient.getQueryData(nextOsKeys.tarefas())).toEqual([{ id: "persistida", status: "pendente" }]);
    fresh.resetOperationalCacheForAccess(null, reloadedClient);
  });

  it("restaura historico completo sem misturar ciclos arquivados com ativos", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({
      queryKey: nextOsKeys.ciclosAll(),
      queryFn: async () => [{ id: "cycle-active" }, { id: "cycle-archived", arquivado: true }],
    });
    await sleep(430);
    const old = JSON.parse(sessionStorage.getItem(KEY));
    expect(old.entries[0].variant).toBe("todos");
    vi.resetModules();
    const fresh = await import("./operational-cache.js");
    const newClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fresh.resetOperationalCacheForAccess(PROFILE_A, newClient);
    expect(newClient.getQueryData(nextOsKeys.ciclosAll())).toHaveLength(2);
    expect(newClient.getQueryData(nextOsKeys.ciclos())).toBeUndefined();
    fresh.resetOperationalCacheForAccess(null, newClient);
  });

  it("nao restaura snapshot invalidado por gravacao confirmada", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "task", status: "pendente" }] });
    await sleep(430);
    await client.invalidateQueries({ queryKey: nextOsKeys.tarefas(), refetchType: "none" });
    await sleep(430);
    const saved = JSON.parse(sessionStorage.getItem(KEY));
    expect(saved.entries.find((item) => item.name === "tarefas").invalidated).toBe(true);

    vi.resetModules();
    const fresh = await import("./operational-cache.js");
    const newClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fresh.resetOperationalCacheForAccess(PROFILE_A, newClient);
    expect(newClient.getQueryData(nextOsKeys.tarefas())).toBeUndefined();
    fresh.resetOperationalCacheForAccess(null, newClient);
  });

  it("nao restaura dados de outro usuario do mesmo tenant", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "task" }] });
    await sleep(430);
    resetOperationalCacheForAccess({ ...PROFILE_A, id: "outro-usuario" }, client);
    expect(client.getQueryData(nextOsKeys.tarefas())).toBeUndefined();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("guarda tarefas confirmadas mesmo quando galeria excede o limite de 2 MB", async () => {
    resetOperationalCacheForAccess(PROFILE_A, client);
    await client.fetchQuery({ queryKey: nextOsKeys.tarefas(), queryFn: async () => [{ id: "task-safe", status: "pendente" }] });
    await client.fetchQuery({ queryKey: nextOsKeys.pecas(), queryFn: async () => [{ id: "piece-large", descricao: "A".repeat(2_050_000) }] });
    await sleep(430);
    const snapshot = JSON.parse(sessionStorage.getItem(KEY));
    expect(snapshot.entries.find((row) => row.name === "tarefas")?.rows[0].id).toBe("task-safe");
    expect(snapshot.entries.some((row) => row.name === "pecas")).toBe(false);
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
