import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  ConversasSidebar: ({ onSelect }) => <button type="button" onClick={() => onSelect("chat-1")}>Abrir histórico Nex</button>,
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

describe("Nex abre sempre em um novo chat", () => {
  it("entra limpo e só carrega uma conversa quando o usuário escolhe o histórico", async () => {
    mountCentral();

    expect(screen.getByRole("heading", { name: "Nex" })).toBeTruthy();
    expect(screen.queryByText("Resposta anterior")).toBeNull();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.loadMessages).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Mensagem para Nex" }).hasAttribute("disabled")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Abrir histórico Nex" }));
    await waitFor(() => expect(mocks.loadMessages).toHaveBeenCalledWith("chat-1"));
    expect(await screen.findByText("Resposta anterior")).toBeTruthy();
  });

  it("voltar à tela ou trocar de tenant não reabre a conversa anterior", () => {
    const first = mountCentral();
    expect(screen.queryByText("Resposta anterior")).toBeNull();
    first.unmount();

    mocks.profile = { id: "perfil-2", user_id: "user-2", empresa_id: "empresa-2", status: "ativo" };
    mountCentral();

    expect(screen.queryByText("Resposta anterior")).toBeNull();
    expect(screen.queryByText("Historico da outra empresa")).toBeNull();
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(mocks.loadMessages).not.toHaveBeenCalled();
  });
});
