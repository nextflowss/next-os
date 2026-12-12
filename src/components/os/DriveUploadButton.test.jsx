import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveUploadButton } from "./DriveUploadButton";
import { dismissTrackedUpload, getUploadSnapshot } from "@/services/drive/upload-registry";

const mocks = vi.hoisted(() => ({
  recover: vi.fn(),
  reconcile: vi.fn(),
  upload: vi.fn(),
  uploadFiles: vi.fn(),
  recoverResumable: vi.fn(),
  toastWarning: vi.fn(),
  toastError: vi.fn(),
  activeEmpresaId: "test-empresa",
}));

vi.mock("sonner", () => ({
  toast: {
    warning: mocks.toastWarning, error: mocks.toastError,
    info: vi.fn(), success: vi.fn(),
  },
}));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ user: { id: "test-user" }, empresaId: "test-empresa" }) }));
vi.mock("@/security/access-session", () => ({ getCurrentAccessProfile: () => ({ empresa_id: mocks.activeEmpresaId }) }));
vi.mock("@/services/drive/drive.service", () => ({
  driveService: {
    recoverPieceFinal: mocks.recover,
    reconcileLinkedFile: mocks.reconcile,
    uploadFile: mocks.upload,
    uploadFiles: mocks.uploadFiles,
    recoverResumableUpload: mocks.recoverResumable,
    removeLinkedFile: vi.fn(),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.activeEmpresaId = "test-empresa";
  for (const job of getUploadSnapshot()) dismissTrackedUpload(job.key);
});
afterEach(() => cleanup());

describe("envio de álbum fotográfico", () => {
  it("acrescenta dois lotes ao mesmo álbum e confirma o progresso de 7/15 a 15/15", async () => {
    const url = "https://drive.google.com/drive/folders/album-teste";
    const photos = Array.from({ length: 15 }, (_, index) =>
      new File(["photo"], "foto-" + (index + 1) + ".jpg", { type: "image/jpeg" }));
    const firstBatch = photos.slice(0, 7);
    const secondBatch = photos.slice(7);
    mocks.uploadFiles
      .mockResolvedValueOnce({ fileName: "Galeria fotográfica", webViewLink: url, fileCount: 7, itemKind: "folder", completedCount: 7, plannedCount: 15 })
      .mockResolvedValueOnce({ fileName: "Galeria fotográfica", webViewLink: url, fileCount: 15, itemKind: "folder", completedCount: 15, plannedCount: 15 });
    const saved = vi.fn();
    const { container } = render(<DriveUploadButton clienteId="cliente-1" projetoId="projeto-1" pecaId="album-1" target="project_deliverables" multiple album label="Selecionar e enviar fotos" onUploaded={saved} />);
    const picker = container.querySelector('input[type="file"]');
    expect(picker.multiple).toBe(true);
    expect(picker.accept).toBe("image/*");
    fireEvent.change(picker, { target: { files: firstBatch } });
    await waitFor(() => expect(mocks.uploadFiles).toHaveBeenCalledTimes(1));
    expect(mocks.uploadFiles).toHaveBeenCalledWith(expect.objectContaining({ files: firstBatch, bundle: true, pecaId: "album-1", projetoId: "projeto-1" }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Abrir álbum" }).getAttribute("href")).toBe(url);
    expect(screen.getByText("7/15 fotos concluídas · 47%")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Adicionar fotos" })).toBeTruthy();
    fireEvent.change(picker, { target: { files: secondBatch } });
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(mocks.uploadFiles).toHaveBeenNthCalledWith(2, expect.objectContaining({ files: secondBatch, bundle: true, pecaId: "album-1", projetoId: "projeto-1" }));
    expect(screen.getByRole("link", { name: "Abrir álbum" }).getAttribute("href")).toBe(url);
    expect(screen.getByText("15/15 fotos concluídas · 100%")).toBeTruthy();
  });

  it("mantém o seletor de vídeos individual e a ação de abertura existente", () => {
    const { container } = render(<DriveUploadButton clienteId="cliente-1" cicloId="ciclo-1" pecaId="video-1" target="deliverables_video" existingUrl="https://drive.google.com/file/d/video/view" />);
    expect(container.querySelector('input[type="file"]').multiple).toBe(false);
    expect(screen.getByRole("link", { name: "Abrir entregável" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Abrir álbum" })).toBeNull();
  });
});

describe("recuperação passiva de arquivo do Drive", () => {
  it("segue concluindo upload após desmontar o modal e impede envio duplicado", async () => {
    mocks.recover.mockRejectedValue(new Error("Nenhum arquivo anterior"));
    let confirmUpload;
    mocks.upload.mockImplementation(({ onProgress }) => {
      onProgress({ phase: "uploading", percent: 43 });
      return new Promise((resolve) => { confirmUpload = resolve; });
    });
    const saved = vi.fn();
    const props = {
      clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "peca-modal-fechado",
      target: "deliverables", onUploaded: saved,
    };
    const modal = render(<DriveUploadButton {...props} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    fireEvent.change(modal.container.querySelector('input[type="file"]'), {
      target: { files: [new File(["video"], "reel-final.mp4", { type: "video/mp4" })] },
    });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getUploadSnapshot().some((job) => job.pecaId === "peca-modal-fechado" && job.percent === 43)).toBe(true));

    // Simula fechamento do modal: o XHR/promise deve continuar independente da UI.
    modal.unmount();
    const reopened = render(<DriveUploadButton {...props} />);
    await waitFor(() => expect(screen.getByText("Enviando arquivo")).toBeTruthy());
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    await act(async () => {
      confirmUpload({ fileName: "reel-final.mp4", webViewLink: "https://drive.google.com/file/d/test/view" });
    });
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getUploadSnapshot().some((job) => job.pecaId === "peca-modal-fechado" && job.phase === "done")).toBe(true));
    reopened.unmount();
  });

  it("não altera a tela de outra empresa quando o upload antigo termina", async () => {
    mocks.recover.mockRejectedValue(new Error("Sem upload anterior"));
    let confirmUpload;
    mocks.upload.mockImplementation(() => new Promise((resolve) => { confirmUpload = resolve; }));
    const saved = vi.fn();
    const modal = render(<DriveUploadButton clienteId="cliente-1" cicloId="ciclo-1" pecaId="peca-outra-empresa" target="deliverables" onUploaded={saved} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    fireEvent.change(modal.container.querySelector('input[type="file"]'), {
      target: { files: [new File(["video"], "reel.mp4", { type: "video/mp4" })] },
    });
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    mocks.activeEmpresaId = "empresa-diferente";
    await act(async () => confirmUpload({ fileName: "reel.mp4", webViewLink: "https://drive.google.com/file/d/ok/view" }));
    await waitFor(() => expect(getUploadSnapshot().some((job) => job.pecaId === "peca-outra-empresa" && job.phase === "done")).toBe(true));
    expect(saved).not.toHaveBeenCalled();
    modal.unmount();
  });

  it("na segunda tentativa recupera o arquivo confirmado sem duplicar upload", async () => {
    mocks.recover.mockRejectedValue(new Error("Nenhum arquivo gerenciado encontrado"));
    mocks.upload.mockRejectedValueOnce(Object.assign(new Error("Network Error"), {
      status: 0, nextosUploadStage: "finalize_resumable", nextosUploadId: "upload-primeira-tentativa",
    }));
    mocks.recoverResumable.mockResolvedValue({
      ok: true,
      fileId: "drive-f1",
      fileName: "Reel 01.mp4",
      webViewLink: "https://drive.google.com/file/d/drive-f1/view",
    });
    const saved = vi.fn();
    const { container } = render(<DriveUploadButton
      clienteId="cliente-1" cicloId="ciclo-1" pecaId="peca-1"
      target="deliverables" onUploaded={saved}
    />);
    const input = container.querySelector('input[type="file"]');
    const file = new File(["mp4 data"], "reel.mp4", { type: "video/mp4", lastModified: 123 });
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(mocks.recoverResumable).toHaveBeenCalledWith(expect.objectContaining({
      uploadId: "upload-primeira-tentativa", pecaId: "peca-1",
    }));
    expect(mocks.upload).toHaveBeenCalledTimes(1);
  });

  it("permite verificar upload interrompido sem reenviar o arquivo", async () => {
    mocks.recover.mockRejectedValue(new Error("Nenhum arquivo gerenciado encontrado"));
    mocks.upload.mockRejectedValueOnce(Object.assign(new Error("Conexão interrompida"), {
      status: 0, nextosUploadStage: "transferencia", nextosUploadId: "upload-a-verificar",
    }));
    mocks.recoverResumable.mockResolvedValueOnce({
      ok: true, recovered: true, fileId: "drive-reel02", fileName: "Reel 02.mp4",
      webViewLink: "https://drive.google.com/file/d/drive-reel02/view",
    });
    const saved = vi.fn().mockResolvedValue(undefined);
    const { container } = render(<DriveUploadButton
      clienteId="cliente-1" cicloId="ciclo-1" pecaId="reel-02"
      target="deliverables_video" onUploaded={saved}
    />);
    const file = new File(["video"], "reel02.mp4", { type: "video/mp4" });
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Verificar envio anterior no Drive" }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(mocks.recoverResumable).toHaveBeenCalledWith(expect.objectContaining({
      pecaId: "reel-02", uploadId: "upload-a-verificar",
    }));
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Verificar envio anterior no Drive" })).toBeNull();
  });

  it("mantém a tentativa recuperável quando Google ainda não confirmou o arquivo", async () => {
    mocks.recover.mockRejectedValue(new Error("Nada encontrado"));
    mocks.upload.mockRejectedValue(Object.assign(new Error("Conexão interrompida"), {
      status: 0, nextosUploadStage: "finalize_resumable", nextosUploadId: "upload-pendente",
    }));
    mocks.recoverResumable.mockRejectedValue(Object.assign(new Error("Pendente"), {
      code: "DRIVE_UPLOAD_RECOVERY_PENDING",
    }));
    const saved = vi.fn();
    const { container } = render(<DriveUploadButton
      clienteId="cliente-1" cicloId="ciclo-1" pecaId="reel-02"
      target="deliverables_video" onUploaded={saved}
    />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    fireEvent.change(container.querySelector('input[type="file"]'), {
      target: { files: [new File(["video"], "reel02.mp4", { type: "video/mp4" })] },
    });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Verificar envio anterior no Drive" }));
    await waitFor(() => expect(mocks.toastWarning).toHaveBeenCalledTimes(1));
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(saved).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Verificar envio anterior no Drive" })).toBeTruthy();
  });

  it("não consulta o Google Drive só por abrir um entregável sem arquivo", async () => {
    const props = { clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "peca-1", target: "deliverables" };
    const { rerender } = render(<DriveUploadButton {...props} />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    rerender(<DriveUploadButton {...props} />);

    expect(mocks.recover).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("mostra arquivo já vinculado imediatamente sem validar no Google ao abrir", async () => {
    render(<DriveUploadButton
      clienteId="cliente-1"
      cicloId="ciclo-1"
      pecaId="peca-1"
      target="deliverables_video"
      existingUrl="https://drive.google.com/file/d/arquivo-existente/view"
      existingLabel="Reel 07"
    />);

    await waitFor(() => expect(screen.getByText("Entregável vinculado")).toBeTruthy());
    expect(screen.getByRole("link", { name: "Abrir entregável" })).toBeTruthy();
    expect(mocks.recover).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });
});
