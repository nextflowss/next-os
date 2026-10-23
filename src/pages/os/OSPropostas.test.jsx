import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClientInstance } from "@/lib/query-client";

const mocks = vi.hoisted(() => ({
  profile: { id: "profile-a", user_id: "user-a", empresa_id: "company-a", status: "ativo" },
  getOrCreate: vi.fn(), getById: vi.fn(), loadMessages: vi.fn(), invokeAI: vi.fn(),
  listResources: vi.fn(), getCompany: vi.fn(), saveMessage: vi.fn(),
}));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => mocks.profile }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: {
  listResources: mocks.listResources, getProposalCompanyIdentity: mocks.getCompany, listResource: vi.fn(),
} }));
vi.mock("@/services/ai/nextosAIClient", () => ({ invokeNextosAI: mocks.invokeAI }));
vi.mock("@/features/os/roteiros/conversaIAService", () => ({
  getOrCreateConversa: mocks.getOrCreate, getConversaById: mocks.getById, loadMessages: mocks.loadMessages,
  ensureProposalCode: (record) => record, createNewConversa: vi.fn(), downloadConversationText: vi.fn(),
  makeConversationTitle: (text) => text, saveMessage: mocks.saveMessage, updateConversa: vi.fn(),
}));
vi.mock("@/features/os/propostas/exportPropostaPDF", () => ({
  exportPropostaPDF: vi.fn(), formatProposalCompanyLabel: () => "Empresa teste",
  hasCompleteProposalCompanyIdentity: (data) => Boolean(data?.cpf_cnpj),
  isProposalContent: () => false,
}));
vi.mock("@/features/os/roteiros/ConversasSidebar", () => ({ ConversasSidebar: () => <div data-testid="sidebar" /> }));
vi.mock("@/features/os/roteiros/useRoteiroDesktopViewport", () => ({ default: () => false }));
vi.mock("@/components/os/MobileChatDrawer", () => ({ MobileChatDrawer: () => null }));
vi.mock("@/components/os/AudioTranscriptionButton", () => ({ AudioTranscriptionButton: () => <span>Áudio</span> }));
vi.mock("@/components/os/AIMessageContent", () => ({ AIMessageContent: ({ content }) => <span>{content}</span> }));
vi.mock("@/hooks/useAutoResizeChatTextarea", () => ({ useAutoResizeChatTextarea: () => ({ current: null }) }));

import OSPropostas from "./OSPropostas";
import { clearAIHistorySession } from "@/features/os/roteiros/aiHistoryCache";

function mountPage() {
  return render(<QueryClientProvider client={queryClientInstance}><OSPropostas /></QueryClientProvider>);
}
beforeEach(() => {
  clearAIHistorySession();
  queryClientInstance.clear();
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  mocks.profile = { id: "profile-a", user_id: "user-a", empresa_id: "company-a", status: "ativo" };
  mocks.listResources.mockResolvedValue({ Cliente: [], Catalogo: [] });
  mocks.getCompany.mockResolvedValue({ razao_social: "Empresa teste", cpf_cnpj: "documento-teste" });
  mocks.getOrCreate.mockResolvedValue({ id: "proposal-a", tipo: "proposta", codigo_proposta: "PROP-A" });
  mocks.getById.mockResolvedValue({ id: "proposal-a", tipo: "proposta", codigo_proposta: "PROP-A" });
  mocks.loadMessages.mockResolvedValue([{ id: "m1", role: "assistant", conteudo: "Histórico comercial confirmado", ordem: 1 }]);
});
afterEach(cleanup);

describe("Propostas IA - retorno sem recarga e isolamento", () => {
  it("reutiliza historico, contexto e metadados ao sair e voltar", async () => {
    const first = mountPage();
    await screen.findByText("Histórico comercial confirmado");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));
    expect(mocks.loadMessages).toHaveBeenCalledTimes(1);
    expect(mocks.listResources).toHaveBeenCalledTimes(1);
    first.unmount();
    mountPage();
    expect(screen.getByText("Histórico comercial confirmado")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).getAttribute("placeholder")).toBe("Mensagem...");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));
    expect(mocks.getOrCreate).toHaveBeenCalledTimes(1);
    expect(mocks.getById).not.toHaveBeenCalled();
    expect(mocks.loadMessages).toHaveBeenCalledTimes(1);
    expect(mocks.listResources).toHaveBeenCalledTimes(1);
    expect(mocks.getCompany).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("sidebar")).toBeNull();
  });

  it("nao mostra proposta ou contexto da empresa anterior", async () => {
    const first = mountPage();
    await screen.findByText("Histórico comercial confirmado");
    first.unmount();
    mocks.profile = { id: "profile-b", user_id: "user-b", empresa_id: "company-b", status: "ativo" };
    mocks.getOrCreate.mockResolvedValue({ id: "proposal-b", tipo: "proposta", codigo_proposta: "PROP-B" });
    mocks.loadMessages.mockResolvedValue([{ id: "m2", role: "assistant", conteudo: "Proposta da outra empresa", ordem: 1 }]);
    mountPage();
    expect(screen.queryByText("Histórico comercial confirmado")).toBeNull();
    await screen.findByText("Proposta da outra empresa");
    expect(mocks.loadMessages).toHaveBeenCalledTimes(2);
    expect(mocks.listResources).toHaveBeenCalledTimes(2);
  });

  it("falha de historico nao habilita envio nem cria uma segunda conversa", async () => {
    mocks.loadMessages.mockRejectedValue(new Error("Histórico indisponível"));
    mountPage();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(true);
    expect(mocks.getOrCreate).toHaveBeenCalledTimes(1);
    expect(mocks.saveMessage).not.toHaveBeenCalled();
    expect(mocks.invokeAI).not.toHaveBeenCalled();
  });
});
