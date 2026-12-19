import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const mocks = vi.hoisted(() => ({ state: {}, auth: {}, legacy: vi.fn(), discovery: vi.fn(), resume: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: {} }));
vi.mock("@/lib/app-params", () => ({ appParams: { nativeSession: true } }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/features/os/pecas/PecaModal", () => ({
  PecaModal: (props) => { mocks.legacy(props); return null; },
}));
vi.mock("@/features/os/pecas/PhotoAlbumLink", () => ({
  PhotoAlbumLink: (props) => { mocks.discovery(props); return null; },
}));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  usePecasPageData: () => mocks.state,
  useResponsibleDirectory: () => ({ data: [] }),
  useResumePieceAutomaticStatusMutation: () => ({ isPending: false, variables: null, mutate: mocks.resume }),
}));

import OSPecas from "./OSPecas";
const dateKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const view = (path = "/os/pecas") => <MemoryRouter initialEntries={[path]} future={{v7_startTransition:true,v7_relativeSplatPath:true}}><OSPecas /></MemoryRouter>;

beforeEach(() => {
  const today = dateKey();
  const cycle = { id: "ciclo-1", nome_ciclo: "Campanha do ciclo", cliente_id: "cliente-1", mes_referencia: today.slice(0, 7), periodo_inicio: today, periodo_fim: today,
    driveRoteirosFolderId: "https://drive.google.com/drive/folders/private-scripts" };
  const client = { id: "cliente-1", nome: "Cliente autorizado" };
  mocks.state = {
    pecas: [{ id: "peca-1", cliente_id: client.id, ciclo_mensal_id: cycle.id, nome_peca: "Álbum comercial",
      tipo_de_peca: "foto", empresa_id: "tenant-a", status_da_peca: "aprovado", status_override_ativo: true,
      quantidade_total: 15, quantidade_concluida: 5, prazo: today, data_publicacao_prevista: today,
      link_do_arquivo: "https://drive.google.com/drive/folders/private-album" }],
    ciclos: [cycle], clientes: [client], projetos: [], tarefas: [], isLoading: false, isFetching: false, error: null,
    partialErrors: [], usingCachedPecas: false, refetchAll: vi.fn(async () => []),
    getCicloById: (id) => id === cycle.id ? cycle : null,
    getClienteById: (id) => id === client.id ? client : null,
    getContratoById: () => null, getProjetoById: () => null,
  };
  mocks.auth = { empresaId: "tenant-a", user: { id: "user-a" }, canPerform: () => true };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("Entregáveis nativos", () => {
  it("abre o detalhe de um álbum real da consulta sem montar editor legado nem seguir links privados", async () => {
    render(view());
    fireEvent.click(screen.getByRole("button", {name:/Cliente autorizado/i}));
    expect(screen.queryByRole("button", {name:"Novo entregável"})).toBeNull();
    expect(screen.queryByRole("button", {name:"Marcar publicado"})).toBeNull();
    expect(screen.queryByRole("button", {name:"Retomar automático"})).toBeNull();
    expect(screen.queryByRole("link", {name:"Abrir álbum"})).toBeNull();
    expect(screen.queryByRole("link", {name:"Abrir roteiros"})).toBeNull();
    fireEvent.click(screen.getByRole("button", {name:"Ver detalhes de Álbum comercial"}));
    const dialog = await screen.findByRole("dialog", {name:"Álbum comercial"});
    expect(within(dialog).getByText("Campanha do ciclo")).toBeTruthy();
    expect(within(dialog).getByText("15 fotos · 5 concluídas")).toBeTruthy();
    expect(within(dialog).getByText(/disponibilidade do arquivo não foi verificada/)).toBeTruthy();
    expect(within(dialog).getByRole("link", {name:"Ver histórico de roteiros do ciclo"}).getAttribute("href")).toBe("/os/roteiros?ciclo=ciclo-1");
    expect(dialog.innerHTML).not.toContain("private-album");
    expect(mocks.discovery).not.toHaveBeenCalled();
    expect(mocks.legacy).not.toHaveBeenCalled();
  });

  it("honra a leitura de roteiros e não reaproveita detalhe aberto ao trocar de empresa", async () => {
    mocks.auth.canPerform = (_action, resource) => resource !== "RoteiroGeracao";
    const path = "/os/pecas?peca=peca-1&ciclo=ciclo-1";
    const { rerender } = render(view(path));
    const dialog = await screen.findByRole("dialog", {name:"Álbum comercial"});
    expect(within(dialog).queryByRole("link")).toBeNull();
    mocks.auth = { ...mocks.auth, empresaId: "tenant-b" };
    rerender(view(path));
    expect(screen.queryByRole("dialog", {name:"Álbum comercial"})).toBeNull();
  });

  it("não abre atalho pertencente a outro ciclo e consulta o mesmo detalhe pelo calendário", async () => {
    const rendered = render(view("/os/pecas?peca=peca-1&ciclo=outro-ciclo"));
    expect(screen.queryByRole("dialog", {name:"Álbum comercial"})).toBeNull();
    rendered.unmount();
    render(view());
    fireEvent.click(screen.getByRole("button", {name:"Calendário"}));
    fireEvent.click(screen.getAllByRole("button", {name:/Álbum comercial/})[0]);
    expect(await screen.findByRole("dialog", {name:"Álbum comercial"})).toBeTruthy();
    expect(screen.queryByRole("button", {name:/reagendar/i})).toBeNull();
  });
});

