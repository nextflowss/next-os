import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import OSSimuladorDivisao from "./OSSimuladorDivisao";

const mocks = vi.hoisted(() => ({
  listResources: vi.fn(),
  getRecord: vi.fn(),
  save: vi.fn(),
  commit: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: () => true }) }));
vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: { listResources: mocks.listResources, getRecord: mocks.getRecord },
}));
vi.mock("@/commands/financeiro/divisao.commands", () => ({
  salvarDivisaoFinanceira: mocks.save, lancarDivisaoFinanceira: mocks.commit,
}));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const dataset = {
  SimulacaoDivisao: [],
  Catalogo: [{ id: "prod-drone", nome_produto: "Skyline Capture", preco: 1000, status: "ativo" }],
  Cliente: [{ id: "cliente-01", nome: "Cliente" }],
  Contrato: [{ id: "contrato-01", nome_contrato: "Contrato Teste", cliente_id: "cliente-01", status_contrato: "ativo" }],
  CicloMensal: [{ id: "ciclo-01", nome_ciclo: "Outubro - Cliente", cliente_id: "cliente-01", contrato_id: "contrato-01", produto_id: "prod-drone", mes_referencia: "2026-10" }],
  Projeto: [],
};

describe("Simulador de Divisão — tela financeira", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listResources.mockResolvedValue(dataset);
    mocks.save.mockResolvedValue({ success: true, data: { id: "sim-01", status: "rascunho" } });
    mocks.commit.mockResolvedValue({ simulation: { status: "lancada" }, ids: ["conta-1", "conta-2", "conta-3", "conta-4"] });
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("vincula um ciclo, sugere funções do drone e gera quatro contas a pagar ao confirmar", async () => {
    render(<MemoryRouter><OSSimuladorDivisao /></MemoryRouter>);
    expect(screen.getByRole("heading", { name: "Simulador de divisão" })).toBeTruthy();
    const context = await screen.findByLabelText(/Vincular a ciclo ou projeto/);
    fireEvent.change(context, { target: { value: "ciclo:ciclo-01" } });
    await waitFor(() => expect(screen.getByDisplayValue("Skyline Capture")).toBeTruthy());
    expect(screen.getByDisplayValue("Piloto de drone")).toBeTruthy();

    // O preset de drone soma 80%. Com a reserva e imposto originais,
    // ultrapassaria 100%; os lançamentos devem rejeitar essa configuração.
    fireEvent.change(screen.getByLabelText("Reserva (%)"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Imposto (%)"), { target: { value: "10" } });
    const payees = screen.getAllByPlaceholderText("Nome de quem receberá");
    expect(payees).toHaveLength(4);
    payees.forEach((input, index) => fireEvent.change(input, { target: { value: `Pessoa ${index + 1}` } }));

    fireEvent.click(screen.getByRole("button", { name: "Salvar e gerar contas a pagar" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      ciclo_mensal_id: "ciclo-01",
      cliente_id: "cliente-01",
      contrato_id: "contrato-01",
      produto_catalogo_id: "prod-drone",
    });
    await waitFor(() => expect(mocks.commit).toHaveBeenCalledWith("sim-01"));
    await waitFor(() => expect(screen.getByText(/Despesas já geradas/)).toBeTruthy());
  });

  it("salvar rascunho não lança nenhuma conta", async () => {
    render(<MemoryRouter><OSSimuladorDivisao /></MemoryRouter>);
    await screen.findByLabelText("Nome da simulação");
    fireEvent.click(screen.getByRole("button", { name: "Salvar simulação" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.commit).not.toHaveBeenCalled();
  });
});
