import { beforeEach, describe, expect, it, vi } from "vitest";
import { queryClientInstance } from "@/lib/query-client";
import {
  aiHistoryKey, appendConfirmedAIMessage, cacheAIConversation, clearAIHistorySession, fetchAICached,
  getAISessionScope, getCachedAIMessages, getCachedAIConversations,
  getRememberedAIConversation, rememberAIConversation, removeCachedAIConversation,
  invalidateAICache,
} from "./aiHistoryCache";

const mockSession = vi.hoisted(() => ({ profile: { id: "user-1", user_id: "user-1", empresa_id: "empresa-1", status: "ativo" } }));
vi.mock("@/security/access-session", () => ({
  getCurrentAccessProfile: () => mockSession.profile,
}));

beforeEach(() => {
  queryClientInstance.clear();
  mockSession.profile = { id: "user-1", user_id: "user-1", empresa_id: "empresa-1", status: "ativo" };
  rememberAIConversation("central_ia", null);
});

describe("cache IA com isolamento e reconciliacao", () => {
  it("carrega uma vez ao navegar varias vezes e consulta novamente quando invalidado", async () => {
    const fetcher = vi.fn(async () => [{ id: "msg-1", ordem: 1, role: "user", conteudo: "Ola" }]);
    const first = await fetchAICached("messages", "chat-a", fetcher);
    const second = await fetchAICached("messages", "chat-a", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
    expect(getCachedAIMessages("chat-a")).toEqual(first);
    await invalidateAICache("messages", "chat-a");
    await fetchAICached("messages", "chat-a", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("mensagens confirmadas aparecem incrementalmente, sem duplicar registros", async () => {
    await fetchAICached("messages", "chat-a", async () => [{ id: "msg-1", ordem: 1, conteudo: "Oi" }]);
    appendConfirmedAIMessage("chat-a", { id: "msg-2" }, { ordem: 2, role: "assistant", conteudo: "Resposta" });
    appendConfirmedAIMessage("chat-a", { id: "msg-2" }, { ordem: 2, role: "assistant", conteudo: "Resposta" });
    expect(getCachedAIMessages("chat-a")).toHaveLength(2);
    expect(getCachedAIMessages("chat-a")[1]).toMatchObject({ id: "msg-2", conteudo: "Resposta" });
  });

  it("listas separadas por tipo recebem edicoes parciais somente no tipo correto", async () => {
    await fetchAICached("list", "roteiro", async () => [{ id: "r1", tipo: "roteiro", titulo: "Original", data_ultima_interacao: "2026-01-01" }]);
    await fetchAICached("list", "central_ia", async () => [{ id: "c1", tipo: "central_ia", titulo: "Central", data_ultima_interacao: "2026-01-01" }]);
    cacheAIConversation({ id: "r1", titulo: "Atualizado" });
    expect(getCachedAIConversations("roteiro")[0].titulo).toBe("Atualizado");
    expect(getCachedAIConversations("central_ia")).toHaveLength(1);
    cacheAIConversation({ id: "r2", tipo: "roteiro", titulo: "Novo" });
    expect(getCachedAIConversations("roteiro").some((r) => r.id === "r2")).toBe(true);
    removeCachedAIConversation("r1", "roteiro");
    expect(getCachedAIConversations("roteiro").some((r) => r.id === "r1")).toBe(false);
  });

  it("logout limpa o cache de IA e a ultima conversa lembrada", async () => {
    await fetchAICached("messages", "chat-a", async () => [{ id: "m1" }]);
    rememberAIConversation("central_ia", "chat-a");
    expect(getCachedAIMessages("chat-a")).toHaveLength(1);
    clearAIHistorySession();
    expect(getCachedAIMessages("chat-a")).toBeUndefined();
    expect(getRememberedAIConversation("central_ia")).toBeNull();
  });

  it("empresa e usuario nunca compartilham cache nem conversa ativa", async () => {
    await fetchAICached("messages", "chat-a", async () => [{ id: "private-1" }]);
    rememberAIConversation("central_ia", "chat-a");
    expect(getRememberedAIConversation("central_ia")).toBe("chat-a");
    const original = getAISessionScope();
    mockSession.profile = { id: "user-2", user_id: "user-2", empresa_id: "empresa-1", status: "ativo" };
    expect(getAISessionScope()).not.toBe(original);
    expect(getCachedAIMessages("chat-a")).toBeUndefined();
    expect(getRememberedAIConversation("central_ia")).toBeNull();
    mockSession.profile = { id: "user-1", user_id: "user-1", empresa_id: "empresa-2", status: "ativo" };
    expect(getCachedAIMessages("chat-a")).toBeUndefined();
    expect(aiHistoryKey("messages", "chat-a")).toEqual(["nextos-ai-history", "empresa-2:user-1", "messages", "chat-a"]);
    mockSession.profile = null;
    expect(getAISessionScope()).toBe("");
    expect(aiHistoryKey("messages", "chat-a")).toBeNull();
  });
});
