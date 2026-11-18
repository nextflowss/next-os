import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ openCycle: vi.fn(), prepareDrive: vi.fn() }));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useOpenContractCycleMutation: () => ({ mutateAsync: mocks.openCycle, isPending: false }),
  useEnsureDriveStructureMutation: () => ({ mutateAsync: mocks.prepareDrive, isPending: false }),
}));
vi.mock("@/components/os/CycleResponsibilityFields", () => ({
  CycleResponsibilityFields: () => <span>Responsável configurado</span>,
}));

import { GerarCicloDialog } from "./GerarCicloDialog";

describe("Gerar ciclo por periodo real", () => {
  beforeEach(() => {
    mocks.openCycle.mockReset();
    mocks.prepareDrive.mockReset();
    mocks.openCycle.mockResolvedValue({
      existed: false,
      cycle: { id: "cycle-1", cliente_id: "client-1", mes_referencia: "2026-11",
        periodo_inicio: "2026-11-03", periodo_fim: "2026-12-02", prazo_do_mes: "2026-12-06" },
    });
    mocks.prepareDrive.mockResolvedValue({ message: "Drive pronto", ciclo: {} });
  });

  const props = {
    contrato: { id: "contract-1", nome_contrato: "Serviços Digitais",
      data_inicio: "2026-11-01", data_fim: "2027-04-30",
      duracao_minima_meses: 6, produto_catalogo_id: "product-1" },
    cliente: { nome: "Cliente Teste" },
    produto: null,
    cicloExistente: { responsaveis_ids: ["editor-1"] },
    onClose: vi.fn(),
  };

  it("nao pede mes de referencia e salva inicio, fim e limite separadamente", async () => {
    render(<GerarCicloDialog {...props} />);
    expect(screen.queryByLabelText(/Período de referência/i)).toBeNull();
    fireEvent.change(screen.getByLabelText("Início do ciclo"), { target: { value: "2026-11-03" } });
    fireEvent.change(screen.getByLabelText("Fim do período"), { target: { value: "2026-12-02" } });
    fireEvent.change(screen.getByLabelText("Data limite do ciclo"), { target: { value: "2026-12-06" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e gerar ciclo" }));
    await waitFor(() => expect(mocks.openCycle).toHaveBeenCalledWith(expect.objectContaining({
      contractId: "contract-1",
      monthRef: "2026-11",
      startDate: "2026-11-03", endDate: "2026-12-02", dueDate: "2026-12-06",
      responsaveisIds: ["editor-1"],
      prepareDrive: false,
    })));
    await waitFor(() => expect(screen.getByText(/Ciclo criado com sucesso/)).toBeTruthy());
  });

  it("bloqueia data fim anterior ao inicio sem gravar", () => {
    render(<GerarCicloDialog {...props} />);
    fireEvent.change(screen.getByLabelText("Início do ciclo"), { target: { value: "2026-12-15" } });
    fireEvent.change(screen.getByLabelText("Fim do período"), { target: { value: "2026-12-01" } });
    const button = screen.getByRole("button", { name: "Confirmar e gerar ciclo" });
    expect(button.disabled).toBe(true);
    expect(mocks.openCycle).not.toHaveBeenCalled();
  });
});
