import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClientInstance } from "@/lib/query-client";

const mocks = vi.hoisted(() => ({
  profile: { id: "perfil-1", user_id: "user-1", empresa_id: "empresa-1", status: "ativo" },
  getOrCreateConversa: vi.fn(),
  loadMessages: vi.fn(),
  getCompanyBranding: vi.fn(),
}));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => mocks.profile }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ papel: "admin" }) }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { getCompanyBranding: mocks.getCompanyBranding } }));
vi.mock("@/features/os/roteiros/conversaIAService", () => ({
  getOrCreateConversa: mocks.getOrCreateConversa,
  loadMessages: mocks.loadMessages,
  createNewConversa: vi.fn(),
  downloadConversationText: vi.fn(),
  makeConversationTitle: (str) => str,
  saveMessage: vi.fn(),
  updateConversa: vi.fn(),
}));
vi.mock("@/features/os/roteiros/ConversasSidebar", () => ({
  ConversasSidebar: () => <div data-testid="historico-lateral" />,
}));
vi.mock("@/components/os/MobileChatDrawer", () => ({
  MobileChatDrawer: () => null,
}));
vi.mock("@/components/os/AudioTranscriptionButton", () => ({
  AudioTranscriptionButton: () => <button type="button">Áudio</button>,
}));
vi.mock("@/components/os/AIAssistantAvatar", () => ({
  AIAssistantAvatar: () => <span>Avatar</span>,
}));
vi.mock("@/hooks/useAutoResizeChatTextarea", () => ({
  useAutoResizeChatTextarea: () => ({ current: null }),
}));
vi.mock("@/components/os/AIMessageContent", () => ({
  AIMessageContent: ({ content }) => <span>{content}</span>,
}));
vi.mock("@/services/ai/aiResponse", () => ({
  normalizeAIContent: (value) => String(value || ""),
}));

import OSCentralIA from "./OSCentralIA";
import { clearAIHistorySession } from "@/features/os/roteiros/aiHistoryCache";

function mountCentral() {
  return render(<QueryClientProvider client={queryClientInstance}><OSCentralIA /></QueryClientProvider>);
}
beforeEach(() => {
  clearAIHistorySession();
  queryClientInstance.clear();
  vi.clearAllMocks();
  mocks.profile = { id: "perfil-1", user_id: "user-1", empresa_id: "empresa-1", status: "ativo" };
  mocks.getOrCreateConversa.mockResolvedValue({ id: "chat-1", tipo: "central_ia" });
  mocks.getCompanyBranding.mockResolvedValue({ nome_fantasia: "Empresa Teste", logo_url: "https://cdn.test/logo.png" });
  mocks.loadMessages.mockResolvedValue([
    { id: "m1", role: "user", conteudo: "Pergunta anterior", ordem: 1 },
    { id: "m2", role: "assistant", conteudo: "Resposta anterior", ordem: 2 },
  ]);
});
afterEach(cleanup);

describe("Central IA sem recarregar historico a cada navegacao", () => {
  it("primeira entrada consulta servidor, retorno mostra mensagens do cache sem nova consulta", async () => {
    const first = mountCentral();
    await waitFor(() => expect(screen.getByText("Resposta anterior")).toBeTruthy());
    expect(mocks.getOrCreateConversa).toHaveBeenCalledTimes(1);
    expect(mocks.loadMessages).toHaveBeenCalledTimes(1);
    first.unmount();
    mountCentral();
    expect(screen.getByText("Resposta anterior")).toBeTruthy();
    expect(screen.queryByText("Carregando histórico...")).toBeNull();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Central IA" }).hasAttribute("disabled")).toBe(false));
    expect(mocks.getOrCreateConversa).toHaveBeenCalledTimes(1);
    expect(mocks.loadMessages).toHaveBeenCalledTimes(1);
  });

  it("troca de tenant nao reaproveita mensagens de outro usuario/empresa", async () => {
    const first = mountCentral();
    await waitFor(() => expect(screen.getByText("Resposta anterior")).toBeTruthy());
    first.unmount();
    mocks.profile = { id: "perfil-2", user_id: "user-2", empresa_id: "empresa-2", status: "ativo" };
    mocks.getOrCreateConversa.mockResolvedValue({ id: "chat-empresa-2", tipo: "central_ia" });
    mocks.loadMessages.mockResolvedValue([{ id: "n1", role: "assistant", conteudo: "Historico da outra empresa", ordem: 1 }]);
    mountCentral();
    expect(screen.queryByText("Resposta anterior")).toBeNull();
    await waitFor(() => expect(screen.getByText("Historico da outra empresa")).toBeTruthy());
    expect(mocks.getOrCreateConversa).toHaveBeenCalledTimes(2);
    expect(mocks.loadMessages).toHaveBeenCalledTimes(2);
  });
});
