import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => true }) }));
import { queryClientInstance } from "@/lib/query-client";

const mocks = vi.hoisted(() => ({
  profile: { id: "profile-a", user_id: "user-a", empresa_id: "company-a", status: "ativo" },
  getOrCreate: vi.fn(), getById: vi.fn(), loadMessages: vi.fn(), invokeAI: vi.fn(), associate: vi.fn(), createNew: vi.fn(), isProposal: false,
  listResources: vi.fn(), getCompany: vi.fn(), saveMessage: vi.fn(),
}));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => mocks.profile }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: {
  listResources: mocks.listResources, getProposalCompanyIdentity: mocks.getCompany, listResource: vi.fn(),
} }));
vi.mock("@/services/ai/nextosAIClient", () => ({ invokeNextosAI: mocks.invokeAI }));
vi.mock("@/features/os/roteiros/conversaIAService", () => ({
  associateConversaContext: mocks.associate, getOrCreateConversa: mocks.getOrCreate, getConversaById: mocks.getById, loadMessages: mocks.loadMessages,
  ensureProposalCode: (record) => record, createNewConversa: mocks.createNew, downloadConversationText: vi.fn(),
  makeConversationTitle: (text) => text, saveMessage: mocks.saveMessage, updateConversa: vi.fn(),
}));
vi.mock("@/features/os/propostas/exportPropostaPDF", () => ({
  exportPropostaPDF: vi.fn(), formatProposalCompanyLabel: () => "Empresa teste",
  hasCompleteProposalCompanyIdentity: (data) => Boolean(data?.cpf_cnpj),
  isProposalContent: (content) => mocks.isProposal && String(content).includes("Histórico comercial confirmado"),
}));
vi.mock("@/features/os/roteiros/ConversasSidebar", () => ({ ConversasSidebar: ({ onSelect }) => <button type="button" onClick={() => onSelect("proposal-a")}>Abrir proposta do histórico</button> }));
vi.mock("@/features/os/roteiros/useRoteiroDesktopViewport", () => ({ default: () => true }));
vi.mock("@/components/os/MobileChatDrawer", () => ({ MobileChatDrawer: () => null }));
vi.mock("@/components/os/AudioTranscriptionButton", () => ({ AudioTranscriptionButton: () => <span>Áudio</span> }));
vi.mock("@/components/os/AIMessageContent", () => ({ AIMessageContent: ({ content }) => <span>{content}</span> }));
vi.mock("@/hooks/useAutoResizeChatTextarea", () => ({ useAutoResizeChatTextarea: () => ({ current: null }) }));

import OSPropostas from "./OSPropostas";
import { clearAIHistorySession } from "@/features/os/roteiros/aiHistoryCache";

function LocationProbe(){const location=useLocation();return <output aria-label="Rota atual">{location.pathname+location.search}</output>}
function mountPage(path="/os/propostas") {
  return render(<QueryClientProvider client={queryClientInstance}><MemoryRouter initialEntries={[path]}><OSPropostas /><LocationProbe /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  clearAIHistorySession();
  queryClientInstance.clear();
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  mocks.profile = { id: "profile-a", user_id: "user-a", empresa_id: "company-a", status: "ativo" };
  mocks.isProposal = false;
  mocks.listResources.mockResolvedValue({ Cliente: [], Catalogo: [] });
  mocks.getCompany.mockResolvedValue({ razao_social: "Empresa teste", cpf_cnpj: "documento-teste" });
  mocks.getOrCreate.mockResolvedValue({ id: "proposal-a", tipo: "proposta", codigo_proposta: "PROP-A" });
  mocks.getById.mockResolvedValue({ id: "proposal-a", tipo: "proposta", codigo_proposta: "PROP-A" });
  mocks.loadMessages.mockResolvedValue([{ id: "m1", role: "assistant", conteudo: "Histórico comercial confirmado", ordem: 1 }]);
});
afterEach(cleanup);

describe("Propostas abre sempre em um novo chat", () => {
  it("entra limpa e só carrega a proposta quando o usuário escolhe o histórico", async () => {
    mountPage();

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));
    expect(screen.queryByText("Histórico comercial confirmado")).toBeNull();
    expect(mocks.getOrCreate).not.toHaveBeenCalled();
    expect(mocks.getById).not.toHaveBeenCalled();
    expect(mocks.loadMessages).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Abrir proposta do histórico" }));
    await waitFor(() => expect(mocks.getById).toHaveBeenCalledWith("proposal-a"));
    expect(await screen.findByText("Histórico comercial confirmado")).toBeTruthy();
    expect(mocks.loadMessages).toHaveBeenCalledWith("proposal-a");
  });

  it("abre proposta pelo CRM com cliente pré-selecionado, sem gravar por navegação", async () => {
    mocks.listResources.mockResolvedValue({Cliente:[{id:"client-a",nome:"Cliente A"}],Catalogo:[]});
    mountPage("/os/propostas?cliente=client-a");
    await waitFor(()=>expect(screen.getByRole("combobox",{name:"Cliente da proposta"})).toHaveProperty("value","client-a"));
    expect(mocks.createNew).not.toHaveBeenCalled();
    expect(mocks.associate).not.toHaveBeenCalled();
  });
  it("exige escolha do cliente e prepara contrato somente após confirmação do servidor", async () => {
    mocks.isProposal = true;
    mocks.listResources.mockResolvedValue({Cliente:[{id:"client-a",nome:"Cliente A"}],Catalogo:[]});
    mocks.associate.mockResolvedValue({id:"proposal-a",cliente_id:"client-a",codigo_proposta:"PROP-A",tipo:"proposta",status:"ativa",possui_relatorio:true});
    mountPage();
    fireEvent.click(screen.getByRole("button",{name:"Abrir proposta do histórico"}));
    const button=await screen.findByRole("button",{name:"Preparar contrato"});
    expect(button.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByRole("combobox",{name:"Cliente da proposta"}),{target:{value:"client-a"}});
    fireEvent.click(button);
    await waitFor(()=>expect(mocks.associate).toHaveBeenCalledWith("proposal-a",{clienteId:"client-a"}));
    await waitFor(()=>expect(screen.getByLabelText("Rota atual").textContent).toBe("/os/contratos?novo=1&cliente=client-a&proposta=proposal-a"));
    expect(mocks.invokeAI).not.toHaveBeenCalled();
  });
  it("voltar à tela ou trocar de tenant continua em um chat limpo", async () => {
    const first = mountPage();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));
    first.unmount();

    mocks.profile = { id: "profile-b", user_id: "user-b", empresa_id: "company-b", status: "ativo" };
    mountPage();

    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));
    expect(screen.queryByText("Histórico comercial confirmado")).toBeNull();
    expect(screen.queryByText("Proposta da outra empresa")).toBeNull();
    expect(mocks.getOrCreate).not.toHaveBeenCalled();
    expect(mocks.loadMessages).not.toHaveBeenCalled();
  });

  it("falha ao abrir uma conversa do histórico mantém o novo chat protegido", async () => {
    mocks.loadMessages.mockRejectedValue(new Error("Histórico indisponível"));
    mountPage();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "Abrir proposta do histórico" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Mensagem para Propostas IA" }).hasAttribute("disabled")).toBe(true);
    expect(mocks.getOrCreate).not.toHaveBeenCalled();
    expect(mocks.saveMessage).not.toHaveBeenCalled();
    expect(mocks.invokeAI).not.toHaveBeenCalled();
  });
});
