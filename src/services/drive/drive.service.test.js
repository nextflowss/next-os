import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));

vi.mock("@/lib/app-params", () => ({
  appParams: { appId: "app-test-1", token: "test-token", functionsVersion: "version-test" },
}));

import { driveService } from "./drive.service";

describe("driveService", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("usa o SDK como alternativa quando não há XMLHttpRequest", async () => {
    vi.stubGlobal("XMLHttpRequest", undefined);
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

  it.each(["cliente", "producao"])("envia PDF %s em multipart nativo para o endpoint autenticado", async (fileRole) => {
    let request = null;
    class MultipartXHR {
      headers = {};
      open(method, url) { this.method = method; this.url = url; }
      setRequestHeader(name, value) { this.headers[name] = value; }
      send(form) {
        request = { method: this.method, url: this.url, headers: this.headers, form };
        this.status = 200;
        this.responseText = JSON.stringify({
          ok: true, fileId: "pdf-id", webViewLink: "https://drive.google.com/file/d/pdf-id/view",
          fileRole, savedAt: "2026-10-13T17:15:00Z",
        });
        this.onload();
      }
    }
    vi.stubGlobal("XMLHttpRequest", MultipartXHR);

    const result = await driveService.saveRoteiroPdf({
      blob: new Blob(["%PDF-1.7 test"], { type: "application/pdf" }),
      clienteId: "cliente-1", cicloId: "ciclo-1", conversaId: "conversa-1",
      generationId: "geracao-1", fileRole, fileName: "roteiro.pdf",
    });

    expect(result.fileId).toBe("pdf-id");
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/api/apps/app-test-1/functions/saveRoteiroPdfToDrive");
    expect(request.headers.Authorization).toBe("Bearer test-token");
    expect(request.headers["X-App-Id"]).toBe("app-test-1");
    expect(request.headers["Base44-Functions-Version"]).toBe("version-test");
    expect(request.headers["Content-Type"]).toBeUndefined();
    expect(request.form.get("pdf")).toBeInstanceOf(File);
    expect(request.form.get("clienteId")).toBe("cliente-1");
    expect(request.form.get("cicloId")).toBe("ciclo-1");
    expect(request.form.get("conversaId")).toBe("conversa-1");
    expect(request.form.get("generationId")).toBe("geracao-1");
    expect(request.form.get("fileRole")).toBe(fileRole);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("mostra o codigo de erro real da Function sem considerar sucesso nao confirmado", async () => {
    class FailedXHR {
      open() {}
      setRequestHeader() {}
      send() {
        this.status = 503;
        this.responseText = JSON.stringify({ error: "Não foi possível salvar o PDF no Google Drive.", code: "DRIVE_UPLOAD_FAILED" });
        this.onload();
      }
    }
    vi.stubGlobal("XMLHttpRequest", FailedXHR);
    await expect(driveService.saveRoteiroPdf({
      blob: new Blob(["%PDF-1.7 test"], { type: "application/pdf" }),
      clienteId: "cliente-1", cicloId: "ciclo-1", conversaId: "conversa-1",
    })).rejects.toMatchObject({
      message: "Não foi possível salvar o PDF no Google Drive.",
      code: "DRIVE_UPLOAD_FAILED",
      status: 503,
    });
  });
});
