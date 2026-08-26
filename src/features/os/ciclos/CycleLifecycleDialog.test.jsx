import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const commands = vi.hoisted(() => ({
  archive: vi.fn(),
  preview: vi.fn(),
  purge: vi.fn(),
  restore: vi.fn(),
}));

vi.mock("@/commands/ciclos/ciclo.commands", () => ({
  archiveCycleCascade: commands.archive,
  previewCycleCascade: commands.preview,
  purgeCycleCascade: commands.purge,
  restoreCycleCascade: commands.restore,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), warning: vi.fn() } }));

import { CycleLifecycleDialog } from "./CycleLifecycleDialog";

const ciclo = { id: "cycle-1", nome_ciclo: "Ciclo 2027-04", mes_referencia: "2027-04" };
const success = (data) => ({ success: true, data, error: null });

describe("CycleLifecycleDialog", () => {
  beforeEach(() => {
    Object.values(commands).forEach((mock) => mock.mockReset());
  });

  it("confirma arquivamento sem window.confirm e impede clique repetido durante loading", async () => {
    let resolveArchive;
    commands.archive.mockReturnValue(new Promise((resolve) => { resolveArchive = resolve; }));
    const onSuccess = vi.fn();
    render(<CycleLifecycleDialog action="archive" ciclo={ciclo} open onOpenChange={vi.fn()} onSuccess={onSuccess} />);

    expect(screen.getByText("Este ciclo, suas tarefas e seus entregáveis serão arquivados.")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Arquivar ciclo" });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(commands.archive).toHaveBeenCalledTimes(1);
    resolveArchive(success({ operation: "cycle_cascade_archive" }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("mostra prévia de purge e exige a digitação exata de EXCLUIR", async () => {
    commands.preview.mockResolvedValue(success({
      previewToken: "preview-1",
      tarefas: 8,
      pecas: 4,
      preservados: { financeiro: 2, conversasIA: 1, mensagensIA: 3, registrosIA: 1, eventosSistema: 5, driveReferences: 2 },
    }));
    commands.purge.mockResolvedValue(success({ operation: "cycle_cascade_purge" }));
    render(<CycleLifecycleDialog action="purge" ciclo={ciclo} open onOpenChange={vi.fn()} onSuccess={vi.fn()} />);

    await waitFor(() => expect(screen.getByText((_, element) => element?.tagName === "P" && element.textContent === "8 tarefas serão excluídas.")).toBeTruthy());
    expect(screen.getByText((_, element) => element?.tagName === "P" && element.textContent === "4 entregáveis serão excluídos.")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Excluir permanentemente" });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Digite EXCLUIR para confirmar"), { target: { value: "excluir" } });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Digite EXCLUIR para confirmar"), { target: { value: "EXCLUIR" } });
    fireEvent.click(button);

    await waitFor(() => expect(commands.purge).toHaveBeenCalledWith("cycle-1", {
      confirmation: "EXCLUIR",
      previewToken: "preview-1",
    }));
  });

  it("exibe falha parcial e etapas concluídas sem fechar o dialog", async () => {
    const error = Object.assign(new Error("Arquivamento interrompido."), {
      partial: true,
      details: { completedStages: ["tasks_archived"], errorCode: "MOCK_WRITE_FAILED" },
    });
    commands.archive.mockResolvedValue({ success: false, data: null, error: { cause: error } });
    const onOpenChange = vi.fn();
    render(<CycleLifecycleDialog action="archive" ciclo={ciclo} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar ciclo" }));

    expect(await screen.findByText("Operação parcialmente concluída")).toBeTruthy();
    expect(screen.getByText("Etapas concluídas: tasks_archived")).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("informa que o ciclo será restaurado por completo", () => {
    render(<CycleLifecycleDialog action="restore" ciclo={ciclo} open onOpenChange={vi.fn()} />);
    expect(screen.getByText("O ciclo será restaurado por completo, incluindo tarefas, entregáveis, agenda e lançamentos financeiros da competência vinculada ao ciclo.")).toBeTruthy();
  });
});
