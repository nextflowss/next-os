import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ state: {} }));

vi.mock("@/hooks/next-os/useNextOS", () => ({
  usePecasPageData: () => mocks.state,
  useResponsibleDirectory: () => ({ data: [] }),
  useResumePieceAutomaticStatusMutation: () => ({ isPending: false, variables: null, mutate: vi.fn() }),
}));
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: () => false }),
}));
vi.mock("@/features/os/pecas/PecaModal", () => ({
  PecaModal: () => null,
}));
vi.mock("@/features/os/pecas/EntregaveisToolbar", () => ({
  EntregaveisToolbar: ({ children }) => <div>{children}</div>,
}));
vi.mock("@/features/os/pecas/EditorialCalendar", () => ({
  EditorialCalendar: () => null,
}));

import OSPecas from "./OSPecas";

const today = new Date();
const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

function buildState() {
  const cliente = { id: "cliente-1", nome: "Claudio Veiculos" };
  const ciclo = { id: "ciclo-1", cliente_id: cliente.id, mes_referencia: dateKey.slice(0, 7), periodo_inicio: dateKey, periodo_fim: dateKey };
  return {
    pecas: [{ id: "peca-1", nome_peca: "Reel de teste", tipo_de_peca: "reels", cliente_id: cliente.id, ciclo_mensal_id: ciclo.id, status_da_peca: "producao", prazo: dateKey, data_publicacao_prevista: dateKey }],
    ciclos: [ciclo],
    clientes: [cliente],
    projetos: [],
    tarefas: [],
    isLoading: false,
    isFetching: false,
    error: null,
    partialErrors: [],
    usingCachedPecas: false,
    refetchAll: vi.fn(async () => []),
    getClienteById: (id) => id === cliente.id ? cliente : null,
    getCicloById: (id) => id === ciclo.id ? ciclo : null,
    getContratoById: () => null,
    getProjetoById: () => null,
  };
}

beforeEach(() => { mocks.state = buildState(); });
afterEach(cleanup);

function renderBoard() {
  render(<MemoryRouter><OSPecas /></MemoryRouter>);
  return screen.getByRole("button", { name: /Claudio Veiculos/i });
}

describe("links de entrega por formato", () => {
  it("mostra Abrir álbum para fotos e Assistir para vídeos", () => {
    const video = mocks.state.pecas[0];
    video.link_do_arquivo = "https://drive.google.com/file/d/video/view";
    mocks.state.pecas.push({ ...video, id: "fotos-1", nome_peca: "Galeria fotográfica", tipo_de_peca: "foto", link_do_arquivo: "https://drive.google.com/drive/folders/album" });
    fireEvent.click(renderBoard(), { detail: 0 });
    expect(screen.getByRole("link", { name: "Abrir álbum" }).getAttribute("href")).toBe("https://drive.google.com/drive/folders/album");
    expect(screen.getByRole("link", { name: "Assistir" }).getAttribute("href")).toBe("https://drive.google.com/file/d/video/view");
  });
});

describe("Board de entregaveis: toque e rolagem", () => {
  it("nao abre o grupo quando o dedo desliza na tela, mesmo que ocorra click sintetico", () => {
    const card = renderBoard();
    fireEvent.pointerDown(card, { pointerType: "touch", pointerId: 1, clientX: 24, clientY: 100 });
    fireEvent.pointerMove(card, { pointerType: "touch", pointerId: 1, clientX: 26, clientY: 180 });
    fireEvent.pointerUp(card, { pointerType: "touch", pointerId: 1, clientX: 26, clientY: 180 });
    expect(screen.queryByRole("button", { name: "Fechar grupo de entregáveis" })).toBeNull();
    fireEvent.click(card, { detail: 1 });
    expect(screen.queryByRole("button", { name: "Fechar grupo de entregáveis" })).toBeNull();
  });

  it("abre com toque intencional sem arrastar e permite fechar o modal", () => {
    const card = renderBoard();
    fireEvent.pointerDown(card, { pointerType: "touch", pointerId: 2, clientX: 30, clientY: 100 });
    fireEvent.pointerUp(card, { pointerType: "touch", pointerId: 2, clientX: 31, clientY: 102 });
    fireEvent.click(card, { detail: 1 });
    const close = screen.getByRole("button", { name: "Fechar grupo de entregáveis" });
    expect(close).toBeTruthy();
    fireEvent.click(close);
    expect(screen.queryByRole("button", { name: "Fechar grupo de entregáveis" })).toBeNull();
  });

  it("ignora toque cancelado pelo navegador durante a rolagem", () => {
    const card = renderBoard();
    fireEvent.pointerDown(card, { pointerType: "touch", pointerId: 3, clientX: 30, clientY: 100 });
    fireEvent.pointerCancel(card, { pointerType: "touch", pointerId: 3 });
    fireEvent.click(card, { detail: 1 });
    expect(screen.queryByRole("button", { name: "Fechar grupo de entregáveis" })).toBeNull();
  });

  it("permite tocar normalmente depois de uma rolagem anterior", () => {
    const card = renderBoard();
    fireEvent.pointerDown(card, { pointerType: "touch", pointerId: 4, clientX: 30, clientY: 100 });
    fireEvent.pointerMove(card, { pointerType: "touch", pointerId: 4, clientX: 30, clientY: 160 });
    fireEvent.pointerUp(card, { pointerType: "touch", pointerId: 4, clientX: 30, clientY: 160 });
    fireEvent.click(card, { detail: 1 });
    expect(screen.queryByRole("button", { name: "Fechar grupo de entregáveis" })).toBeNull();

    fireEvent.pointerDown(card, { pointerType: "touch", pointerId: 5, clientX: 30, clientY: 100 });
    fireEvent.pointerUp(card, { pointerType: "touch", pointerId: 5, clientX: 30, clientY: 101 });
    fireEvent.click(card, { detail: 1 });
    expect(screen.getByRole("button", { name: "Fechar grupo de entregáveis" })).toBeTruthy();
  });

  it("continua acessivel por clique de mouse e teclado", () => {
    const card = renderBoard();
    fireEvent.click(card, { detail: 1 });
    expect(screen.getByRole("button", { name: "Fechar grupo de entregáveis" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar grupo de entregáveis" }));
    fireEvent.click(card, { detail: 0 });
    expect(screen.getByRole("button", { name: "Fechar grupo de entregáveis" })).toBeTruthy();
  });
});
