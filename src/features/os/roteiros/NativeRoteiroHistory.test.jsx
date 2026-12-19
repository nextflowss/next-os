import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import NativeRoteiroHistory from "./NativeRoteiroHistory";

const mock = vi.hoisted(() => ({ list: vi.fn(), auth: {}, scope: "" }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => mock.auth }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: { listNativeRoteiroHistory: mock.list } }));
vi.mock("@/services/access/operational-cache", () => ({ getOperationalAccessScope: () => mock.scope }));
const screenFor = (route = "/os/roteiros") => <MemoryRouter initialEntries={[route]} future={{v7_startTransition:true,v7_relativeSplatPath:true}}><NativeRoteiroHistory /></MemoryRouter>;

describe("NativeRoteiroHistory", () => {
  beforeEach(() => {
    mock.scope = "tenant-a:owner-a";
    mock.auth = { empresaId: "tenant-a", user: { id:"owner-a" }, accessResolutionStatus: "allowed", canPerform: () => true };
  });
  afterEach(() => mock.list.mockReset());

  it("carrega o ciclo, sem criar chat, escrever ou publicar qualquer arquivo", async () => {
    mock.list.mockResolvedValue([{ id:"r1", ciclo_mensal_id:"c1", titulos:["Campanha A"], drive_pdf_url:"https://private.example" }]);
    render(screenFor("/os/roteiros?ciclo=c1"));
    expect(await screen.findByText("Campanha A")).toBeTruthy();
    expect(mock.list.mock.calls).toEqual([[{ empresaId:"tenant-a", accessScope:"tenant-a:owner-a", cycleId:"c1" }]]);
    expect(screen.queryByRole("button", { name:/gerar|novo|publicar/i })).toBeNull();
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/os/roteiros"]);
  });

  it("retenta depois de falha transitória sem anunciar lista vazia", async () => {
    mock.list.mockRejectedValueOnce({status:503}).mockResolvedValueOnce([{id:"r1",titulos:["Roteiro confirmado"]}]);
    render(screenFor());
    expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível carregar");
    expect(screen.queryByText(/Nenhuma geração/)).toBeNull();
    fireEvent.click(screen.getByRole("button", {name:"Tentar novamente"}));
    expect(await screen.findByText("Roteiro confirmado")).toBeTruthy();
  });

  it("não exibe resposta antiga após trocar de empresa", async () => {
    let finish;
    mock.list.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([{ id:"r2", titulos:["Histórico B"] }]);
    const { rerender } = render(screenFor());
    mock.scope = "tenant-b:owner-a";
    mock.auth = { ...mock.auth, empresaId:"tenant-b" };
    rerender(screenFor());
    expect(await screen.findByText("Histórico B")).toBeTruthy();
    await act(() => finish([{ id:"r1", titulos:["Histórico A"] }]));
    expect(screen.queryByText("Histórico A")).toBeNull();
    expect(screen.getByText("Histórico B")).toBeTruthy();
  });

  it("não consulta se a permissão ou o contexto ainda não for válido", () => {
    mock.auth.canPerform = () => false;
    const { unmount } = render(screenFor());
    expect(screen.getByRole("alert").textContent).toContain("confirmar seu acesso");
    unmount();
    mock.auth.canPerform = () => true;
    render(screenFor("/os/roteiros?ciclo=c1&ciclo=c2"));
    expect(screen.getByRole("alert").textContent).toContain("link não identifica");
    expect(mock.list).not.toHaveBeenCalled();
  });
});

