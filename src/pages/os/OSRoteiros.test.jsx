import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createNewConversa: vi.fn(),
  getConversaById: vi.fn(),
  getOrCreateConversa: vi.fn(),
  findPendingPortalScriptInCycle: vi.fn(),
}));

vi.mock("@/features/os/roteiros/roteiroGenerationHistory", () => ({
  findPendingPortalScriptInCycle: mocks.findPendingPortalScriptInCycle,
}));
vi.mock("@/features/os/roteiros/conversaIAService", () => ({
  createNewConversa: mocks.createNewConversa,
  getConversaById: mocks.getConversaById,
  getOrCreateConversa: mocks.getOrCreateConversa,
}));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useClientes: () => ({ data: [{ id: "cliente-1", nome: "Cliente" }] }),
  useCiclosMensais: () => ({ data: [{ id: "ciclo-1", nome_ciclo: "Março", cliente_id: "cliente-1" }] }),
  usePecas: () => ({ data: [{ id: "peca-1", cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", nome_peca: "Reel 06" }] }),
}));
vi.mock("@/features/os/roteiros/RoteiroIAChat", () => ({
  RoteiroIAChat: ({ activeConversaId, clienteId, cicloId, pecaId }) => (
    <div data-testid="roteiro-chat">{[activeConversaId, clienteId, cicloId, pecaId].map((value) => value || "vazio").join("|")}</div>
  ),
}));
vi.mock("@/features/os/roteiros/ConversasSidebar", () => ({
  ConversasSidebar: ({ onNewChat, onSelect }) => (
    <div>
      <button type="button" onClick={onNewChat}>Novo chat lateral</button>
      <button type="button" onClick={() => onSelect("conversa-avulsa")}>Abrir conversa avulsa</button>
    </div>
  ),
}));
vi.mock("@/components/os/MobileChatDrawer", () => ({ MobileChatDrawer: () => null }));
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual("react-router-dom");
  return {
    ...actual,
    useSearchParams: () => [new URLSearchParams(window.location.search), vi.fn()],
  };
});

import OSRoteiros from "./OSRoteiros";

describe("OSRoteiros", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findPendingPortalScriptInCycle.mockResolvedValue(null);
    window.history.replaceState({}, "", "/os/roteiros");
    window.localStorage.clear();
    mocks.createNewConversa.mockResolvedValue({
      id: "conversa-nova",
      cliente_id: "",
      ciclo_mensal_id: "",
      peca_conteudo_id: "",
    });
    mocks.getConversaById.mockResolvedValue({
      id: "conversa-avulsa",
      cliente_id: "",
      ciclo_mensal_id: "",
      peca_conteudo_id: "",
    });
    mocks.getOrCreateConversa.mockImplementation(async (context = {}) => ({
      id: context.pecaId ? "conversa-peca" : "conversa-ciclo",
      cliente_id: context.clienteId || "",
      ciclo_mensal_id: context.cicloId || "",
      peca_conteudo_id: context.pecaId || "",
    }));
  });

  it("Novo chat cria e abre imediatamente uma conversa sem seletor", async () => {
    render(<OSRoteiros />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Novo chat lateral" })); });

    expect(mocks.createNewConversa).toHaveBeenCalledWith("roteiro");
    expect(screen.queryByText(/Cliente obrigatório/i)).toBeNull();
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-nova|vazio|vazio|vazio");
  });

  it("abre conversa avulsa existente sem solicitar associação", async () => {
    render(<OSRoteiros />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Abrir conversa avulsa" })); });

    expect(mocks.getConversaById).toHaveBeenCalledWith("conversa-avulsa");
    expect(mocks.createNewConversa).not.toHaveBeenCalled();
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-avulsa|vazio|vazio|vazio");
  });

  it("abre diretamente a conversa informada na URL do ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?conversa=conversa-ciclo");
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ciclo",
      cliente_id: "cliente-1",
      ciclo_mensal_id: "ciclo-1",
      peca_conteudo_id: "",
    });

    render(<OSRoteiros />);

    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|vazio|vazio|vazio");
  });

  it("abre roteiro individual pela URL somente como exceção do pacote", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1&peca=peca-1");

    render(<OSRoteiros />);

    await act(async () => { await Promise.resolve(); });
    expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      pecaId: "peca-1",
    });
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-peca|cliente-1|ciclo-1|peca-1");
  });

  it("abre a conversa que recebeu o pedido de ajuste do portal no mesmo ciclo", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.findPendingPortalScriptInCycle.mockResolvedValueOnce({ conversa_id: "conversa-ajuste" });
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-ajuste", tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "ciclo-1", peca_conteudo_id: "",
    });

    render(<OSRoteiros />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(mocks.findPendingPortalScriptInCycle).toHaveBeenCalledWith("ciclo-1", "");
    expect(mocks.getOrCreateConversa).not.toHaveBeenCalled();
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ajuste|cliente-1|ciclo-1|vazio");
  });

  it("não abre uma conversa de outro ciclo mesmo que a geração sugira esse id", async () => {
    window.history.replaceState({}, "", "/os/roteiros?cliente=cliente-1&ciclo=ciclo-1");
    mocks.findPendingPortalScriptInCycle.mockResolvedValueOnce({ conversa_id: "conversa-errada" });
    mocks.getConversaById.mockResolvedValueOnce({
      id: "conversa-errada", tipo: "roteiro", status: "ativa",
      cliente_id: "cliente-1", ciclo_mensal_id: "outro-ciclo", peca_conteudo_id: "",
    });

    render(<OSRoteiros />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    expect(mocks.getOrCreateConversa).toHaveBeenCalledWith({
      clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "",
    });
    expect(screen.getByTestId("roteiro-chat").textContent).toBe("conversa-ciclo|cliente-1|ciclo-1|vazio");
  });

  it("recarrega o histórico ao clicar novamente na conversa já ativa", async () => {
    render(<OSRoteiros />);
    const button = screen.getByRole("button", { name: "Abrir conversa avulsa" });

    await act(async () => { fireEvent.click(button); });
    await act(async () => { fireEvent.click(button); });

    expect(mocks.getConversaById).toHaveBeenCalledTimes(2);
    expect(mocks.getConversaById).toHaveBeenNthCalledWith(2, "conversa-avulsa");
  });
});
