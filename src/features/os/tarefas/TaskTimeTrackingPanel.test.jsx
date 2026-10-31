import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskTimeTrackingPanel } from "./TaskTimeTrackingPanel";

const mocks = vi.hoisted(() => ({
  listTimeEntries: vi.fn(),
  saveTimeEntry: vi.fn(),
  archiveTimeEntry: vi.fn(),
  canPerform: vi.fn(() => true),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ canPerform: mocks.canPerform, isAdmin: true }),
}));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    listTimeEntries: (...args) => mocks.listTimeEntries(...args),
    saveTimeEntry: (...args) => mocks.saveTimeEntry(...args),
    archiveTimeEntry: (...args) => mocks.archiveTimeEntry(...args),
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args) => mocks.toastSuccess(...args),
    error: (...args) => mocks.toastError(...args),
  },
}));

function renderPanel(task = { id: "task-1", titulo: "Editar vídeo", estimativa_horas: 2 }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TaskTimeTrackingPanel task={task} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.canPerform.mockReturnValue(true);
  mocks.listTimeEntries.mockResolvedValue({
    records: [{
      id: "time-1",
      tarefa_id: "task-1",
      usuario_nome_snapshot: "Julio",
      data_referencia: "2026-10-30",
      inicio_em: "2026-10-30T12:00:00.000Z",
      fim_em: "2026-10-30T13:30:00.000Z",
      duracao_minutos: 90,
      observacao: "Edição principal",
    }],
    scope: { limit: 1000, potentiallyTruncated: false },
  });
  mocks.saveTimeEntry.mockResolvedValue({ id: "time-2", duracao_minutos: 60 });
  mocks.archiveTimeEntry.mockResolvedValue({ id: "time-1", arquivado: true });
  vi.spyOn(window, "confirm").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TaskTimeTrackingPanel", () => {
  it("mostra realizado e estimativa sem misturar os dois valores", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByText("1h 30min")).toBeTruthy());
    expect(screen.getByText(/2h estimado/)).toBeTruthy();
    expect(screen.getByText(/Julio/)).toBeTruthy();
    expect(mocks.listTimeEntries).toHaveBeenCalledWith({ taskId: "task-1" });
  });

  it("envia somente período e observação; duração fica para o backend", async () => {
    mocks.listTimeEntries
      .mockResolvedValueOnce({ records: [], scope: { limit: 1000, potentiallyTruncated: false } })
      .mockResolvedValueOnce({ records: [{ id: "time-2", tarefa_id: "task-1", duracao_minutos: 60 }], scope: { limit: 1000, potentiallyTruncated: false } });
    renderPanel();
    await waitFor(() => expect(screen.getByText("Nenhuma hora registrada nesta tarefa.")).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Data"), { target: { value: "2026-10-31" } });
    fireEvent.change(screen.getByLabelText("Início"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "10:00" } });
    fireEvent.change(screen.getByLabelText("Observação"), { target: { value: "Ajustes finais" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar" }));

    await waitFor(() => expect(mocks.saveTimeEntry).toHaveBeenCalledTimes(1));
    const payload = mocks.saveTimeEntry.mock.calls[0][0];
    expect(payload.data).toMatchObject({
      tarefa_id: "task-1",
      data_referencia: "2026-10-31",
      observacao: "Ajustes finais",
    });
    expect(payload.data.inicio_em).toMatch(/^2026-10-31T/);
    expect(payload.data.fim_em).toMatch(/^2026-10-31T/);
    expect(payload.data).not.toHaveProperty("duracao_minutos");
    await waitFor(() => expect(mocks.listTimeEntries).toHaveBeenCalledTimes(2));
    expect(mocks.toastSuccess).toHaveBeenCalledWith("Horas registradas.");
  });

  it("remove apontamento somente após confirmação", async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByRole("button", { name: "Remover apontamento" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Remover apontamento" }));
    await waitFor(() => expect(mocks.archiveTimeEntry).toHaveBeenCalledWith("time-1"));
    expect(window.confirm).toHaveBeenCalled();
  });

  it("não expõe painel quando o perfil não pode ler apontamentos", () => {
    mocks.canPerform.mockImplementation((action, resource) => !(action === "read" && resource === "ApontamentoHora"));
    const { container } = renderPanel();
    expect(container.textContent).toBe("");
    expect(mocks.listTimeEntries).not.toHaveBeenCalled();
  });
});
