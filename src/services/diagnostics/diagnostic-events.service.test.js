import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { functions: { invoke } } }));

import {
  captureOperationalError, flushDiagnosticEvents, reportDiagnosticEvent, setDiagnosticTenantScope,
} from "./diagnostic-events.service.js";

describe("telemetria de erros do Next OS", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    invoke.mockReset().mockResolvedValue({ data: { ok: true, eventId: "event-1" } });
    window.history.replaceState({}, "", "/os/tarefas");
    setDiagnosticTenantScope("tenant-1");
  });

  afterEach(() => {
    setDiagnosticTenantScope("");
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("registra apenas contexto permitido e nunca persiste segredos ou nomes de arquivo", async () => {
    reportDiagnosticEvent({
      modulo: "drive", operacao: "upload_file_secret_1", codigo: "DRIVE_UPLOAD_FAILED",
      mensagem: "Falha https://host.test?token=SECRETO com email pessoa@dominio.test",
      contexto: { fileCount: 1, fileName: "contrato_cliente.pdf", token: "segredo", phase: "processing" },
    });
    await flushDiagnosticEvents();
    expect(invoke).toHaveBeenCalledWith("manageDiagnosticEvents", expect.objectContaining({
      operation: "report",
      event: expect.objectContaining({ modulo: "drive", operacao: "upload_file_secret_1" }),
    }));
    const serialized = JSON.stringify(invoke.mock.calls);
    expect(serialized).not.toContain("SECRETO");
    expect(serialized).not.toContain("pessoa@");
    expect(serialized).not.toContain("contrato_cliente.pdf");
  });

  it("retorna o mesmo identificador para duplicatas da mesma tentativa", async () => {
    const first = reportDiagnosticEvent({
      modulo: "drive", operacao: "dedup_serie_5", etapa: "init",
      codigo: "DRIVE_FAILED", correlation_id: "upload-id-5",
    });
    const second = reportDiagnosticEvent({
      modulo: "drive", operacao: "dedup_serie_5", etapa: "init",
      codigo: "DRIVE_FAILED",
    });
    expect(second).toBe(first);
    await flushDiagnosticEvents();
    const calls = invoke.mock.calls.filter((args) => args[1]?.event?.operacao === "dedup_serie_5");
    expect(calls).toHaveLength(1);
  });

  it("mantem eventos sanitizados offline e reenvia quando a conexao retorna", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const correlationId = captureOperationalError(new Error("Network Error"), {
      modulo: "drive", operacao: "upload_offline_2", etapa: "transferencia",
      referencia_tipo: "PecaConteudo", referencia_id: "peca-1",
    });
    expect(correlationId).toBeTruthy();
    expect(localStorage.getItem("nextos:diagnostic-events:pending:v1")).toContain("upload_offline_2");
    expect(invoke).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    await flushDiagnosticEvents();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("nextos:diagnostic-events:pending:v1")).toBeNull();
  });

  it("nao envia eventos de um workspace usando a identidade de outro", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    reportDiagnosticEvent({ modulo: "drive", operacao: "upload_tenant_a_3", codigo: "TEST" });
    setDiagnosticTenantScope("tenant-2");
    expect(localStorage.getItem("nextos:diagnostic-events:pending:v1")).toBeNull();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    await flushDiagnosticEvents();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("nao envia eventos de paginas publicas ou antes da identidade confirmada", async () => {
    setDiagnosticTenantScope("");
    expect(reportDiagnosticEvent({ modulo: "drive", operacao: "nao_autenticado_4" })).toBe("");
    setDiagnosticTenantScope("tenant-1");
    window.history.replaceState({}, "", "/");
    expect(reportDiagnosticEvent({ modulo: "site", operacao: "erro_publico_4" })).toBe("");
    expect(invoke).not.toHaveBeenCalled();
  });
});
