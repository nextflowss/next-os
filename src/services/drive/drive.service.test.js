import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));

import { driveService } from "./drive.service";

describe("driveService", () => {
  beforeEach(() => vi.clearAllMocks());

  it("envia o PDF como File para o SDK montar multipart/form-data", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true, fileId: "file-1" } });
    const blob = new Blob(["%PDF-mock"], { type: "application/pdf" });

    await expect(driveService.saveRoteiroPdf({
      blob,
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      conversaId: "conversa-1",
    })).resolves.toEqual({ ok: true, fileId: "file-1" });

    expect(mocks.invoke).toHaveBeenCalledWith("saveRoteiroPdfToDrive", expect.objectContaining({
      pdf: expect.any(File),
      clienteId: "cliente-1",
      cicloId: "ciclo-1",
      conversaId: "conversa-1",
    }));
  });

  it("preserva mensagem, code e status sanitizados de uma Function", async () => {
    mocks.invoke.mockRejectedValue({
      response: {
        status: 409,
        data: { error: "Crie a estrutura do Drive para este ciclo antes de salvar.", code: "DRIVE_STRUCTURE_REQUIRED" },
      },
    });

    await expect(driveService.ensureClientStructure({ clienteId: "cliente-1" })).rejects.toMatchObject({
      message: "Crie a estrutura do Drive para este ciclo antes de salvar.",
      code: "DRIVE_STRUCTURE_REQUIRED",
      status: 409,
    });
  });
});
