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

  it.each([1, 15])("mantém %i fotos em um álbum multipart", async (count) => {
    let request;
    class AlbumXHR {
      upload = {};
      open() {}
      setRequestHeader() {}
      send(form) {
        request = form;
        this.status = 200;
        this.responseText = JSON.stringify({ ok: true, itemKind: "folder", fileCount: count, webViewLink: "https://drive.google.com/drive/folders/album" });
        this.onload();
      }
    }
    vi.stubGlobal("XMLHttpRequest", AlbumXHR);
    const photos = Array.from({ length: count }, (_, index) => new File(["photo"], "foto-" + index + ".jpg", { type: "image/jpeg" }));
    const result = await driveService.uploadFiles({ files: photos, bundle: true, clienteId: "cliente-1", projetoId: "projeto-1", pecaId: "album-1", target: "project_deliverables" });
    expect(request.getAll("file")).toHaveLength(count);
    expect(request.get("bundle")).toBe("true");
    expect(request.get("target")).toBe("project_deliverables");
    expect(result.itemKind).toBe("folder");
    expect(result.fileCount).toBe(count);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("divide upload de vídeo em blocos de 8 MB no Safari do iPhone sem perder a confirmação do Drive", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", onLine: true });
    const chunks = [];
    class GoogleChunkXHR {
      upload = {};
      open(method, url) { this.method = method; this.url = url; }
      setRequestHeader(name, value) { this[name] = value; }
      send(blob) {
        chunks.push(blob.size);
        this.status = chunks.length === 1 ? 308 : 200;
        this.responseText = chunks.length === 1 ? "" : JSON.stringify({ id: "final-file-id" });
        this.onload();
      }
    }
    vi.stubGlobal("XMLHttpRequest", GoogleChunkXHR);
    mocks.invoke.mockImplementation(async (fn, body) => {
      expect(fn).toBe("uploadDriveFile");
      if (body.action === "init_resumable") {
        expect(body.empresa_id).toBeUndefined();
        expect(body.clienteId).toBe("cliente-1");
        return { data: { ok: true, sessionUrl: "https://www.googleapis.com/upload/drive/v3/files?upload_id=example" } };
      }
      if (body.action === "finalize_resumable") {
        expect(body.fileId).toBe("final-file-id");
        return { data: { ok: true, fileId: "final-file-id", webViewLink: "https://drive.google.com/file/d/final-file-id/view" } };
      }
      throw new Error("Ação inesperada");
    });
    const file = new File([new Uint8Array(9 * 1024 * 1024)], "Reel 02.mp4", { type: "video/mp4" });
    const saved = await driveService.uploadFile({
      file, clienteId: "cliente-1", cicloId: "cycle-1",
      pecaId: "reel02", target: "deliverables_video",
    });
    expect(saved.fileId).toBe("final-file-id");
    expect(chunks).toEqual([8 * 1024 * 1024, 1 * 1024 * 1024]);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
  });

  it("repete a preparacao resumivel apos 503 sem duplicar a transferencia", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", onLine: true });
    const chunks = [];
    class GoogleChunkXHR {
      upload = {};
      open(method, url) { this.method = method; this.url = url; }
      setRequestHeader(name, value) { this[name] = value; }
      send(blob) {
        chunks.push(blob.size);
        this.status = 200;
        this.responseText = JSON.stringify({ id: "reel-07-final" });
        this.onload();
      }
    }
    vi.stubGlobal("XMLHttpRequest", GoogleChunkXHR);

    const initBodies = [];
    mocks.invoke.mockImplementation(async (fn, body) => {
      expect(fn).toBe("uploadDriveFile");
      if (body.action === "init_resumable") {
        initBodies.push(body);
        if (initBodies.length === 1) {
          throw {
            response: {
              status: 503,
              data: { error: "Falha temporária ao preparar upload.", code: "DRIVE_UPLOAD_FAILED" },
            },
          };
        }
        return { data: { ok: true, sessionUrl: "https://www.googleapis.com/upload/drive/v3/files?upload_id=reel07" } };
      }
      if (body.action === "finalize_resumable") {
        return { data: { ok: true, fileId: "reel-07-final", webViewLink: "https://drive.google.com/file/d/reel-07-final/view" } };
      }
      throw new Error("Ação inesperada");
    });

    const file = new File([new Uint8Array(1024)], "Reel 07.mp4", { type: "video/mp4" });
    const saved = await driveService.uploadFile({
      file,
      clienteId: "cliente-1",
      cicloId: "cycle-1",
      pecaId: "reel07",
      target: "deliverables_video",
    });

    expect(saved.fileId).toBe("reel-07-final");
    expect(initBodies).toHaveLength(2);
    expect(initBodies[0].uploadId).toBeTruthy();
    expect(initBodies[1].uploadId).toBe(initBodies[0].uploadId);
    expect(chunks).toEqual([1024]);
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
  });

  it("repete a recuperacao passiva do arquivo final apos falha transitoria", async () => {
    mocks.invoke
      .mockRejectedValueOnce({
        response: {
          status: 503,
          data: { error: "Backend temporariamente indisponível.", code: "DRIVE_UPLOAD_FAILED" },
        },
      })
      .mockResolvedValueOnce({
        data: {
          ok: true,
          recovered: true,
          fileId: "reel-07-recuperado",
          webViewLink: "https://drive.google.com/file/d/reel-07-recuperado/view",
        },
      });

    await expect(driveService.recoverPieceFinal({
      clienteId: "cliente-1",
      cicloId: "cycle-1",
      pecaId: "reel07",
      target: "deliverables_video",
    })).resolves.toMatchObject({
      recovered: true,
      fileId: "reel-07-recuperado",
    });

    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.invoke).toHaveBeenNthCalledWith(1, "uploadDriveFile", expect.objectContaining({
      action: "recover_piece_final",
      pecaId: "reel07",
    }));
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, "uploadDriveFile", expect.objectContaining({
      action: "recover_piece_final",
      pecaId: "reel07",
    }));
  });

  it("não repete upload quando a conexão Google foi revogada", async () => {
    mocks.invoke.mockRejectedValue(Object.assign(new Error("A conexão com o Google Workspace foi revogada."), {
      code: "GOOGLE_REFRESH_REVOKED",
    }));

    const file = new File([new Uint8Array(1024)], "reel.mp4", { type: "video/mp4" });

    await expect(driveService.uploadFile({
      file,
      clienteId: "cliente-1",
      cicloId: "cycle-1",
      pecaId: "reel-1",
      target: "deliverables_video",
    })).rejects.toMatchObject({
      code: "GOOGLE_REFRESH_REVOKED",
    });

    expect(mocks.invoke).toHaveBeenCalledTimes(1);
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
