import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { functions: { invoke } } }));
vi.mock("@/services/diagnostics/diagnostic-events.service", () => ({
  captureOperationalError: vi.fn(),
  flushDiagnosticEvents: vi.fn(async () => undefined),
}));

import DiagnosticEventsPanel from "./DiagnosticEventsPanel";

const sample = {
  id: "diag-1", modulo: "drive", operacao: "upload_arquivo",
  codigo: "DRIVE_RESUMABLE_INIT_FAILED", mensagem: "Falha ao iniciar sessão",
  etapa: "init_resumable", status: "aberto", severidade: "erro",
  ultima_ocorrencia: new Date().toISOString(), primeira_ocorrencia: new Date().toISOString(),
  ocorrencias: 2, google_status: 403, google_motivo: "insufficientPermissions",
  correlation_id: "upload-xyz", referencia_tipo: "PecaConteudo", referencia_id: "piece-1",
  contexto: JSON.stringify({ fileCount: 1, online: true }), observacao_admin: "",
};
describe("Central de Eventos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockImplementation(async (_name, data) => {
      if (data.operation === "list") return { data: { ok: true, events: [sample], truncated: false } };
      if (data.operation === "set_status") return { data: { ok: true, event: { ...sample, status: data.status, observacao_admin: data.observacao_admin } } };
      throw new Error("Operation not allowed");
    });
  });
  it("exibe eventos, detalhes do Google e permite marcar resolvido", async () => {
    render(<MemoryRouter><DiagnosticEventsPanel /></MemoryRouter>);
    expect(await screen.findByText("DRIVE_RESUMABLE_INIT_FAILED")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /drive.*upload_arquivo/i }));
    expect(screen.getByText("insufficientPermissions")).toBeTruthy();
    expect(screen.getByText(/upload-xyz/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Marcar resolvido/i }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("manageDiagnosticEvents", expect.objectContaining({ operation: "set_status", id: "diag-1", status: "resolvido" })));
  });

  it("filtro por texto restringe registros e permite restaurar", async () => {
    render(<MemoryRouter><DiagnosticEventsPanel /></MemoryRouter>);
    await screen.findByText("DRIVE_RESUMABLE_INIT_FAILED");
    const input = screen.getByRole("textbox", { name: "Buscar eventos" });
    fireEvent.change(input, { target: { value: "nao-existe" } });
    expect(screen.getByText(/Nenhum evento encontrado/)).toBeTruthy();
    fireEvent.change(input, { target: { value: "DRIVE_RESUMABLE_INIT_FAILED" } });
    expect(screen.getByText("DRIVE_RESUMABLE_INIT_FAILED")).toBeTruthy();
  });
});
