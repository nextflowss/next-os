import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveUploadButton } from "./DriveUploadButton";

const mocks = vi.hoisted(() => ({
  recover: vi.fn(),
  reconcile: vi.fn(),
  upload: vi.fn(),
  recoverResumable: vi.fn(),
  toastWarning: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    warning: mocks.toastWarning, error: mocks.toastError,
    info: vi.fn(), success: vi.fn(),
  },
}));
vi.mock("@/services/drive/drive.service", () => ({
  driveService: {
    recoverPieceFinal: mocks.recover,
    reconcileLinkedFile: mocks.reconcile,
    uploadFile: mocks.upload,
    uploadFiles: vi.fn(),
    recoverResumableUpload: mocks.recoverResumable,
    removeLinkedFile: vi.fn(),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => cleanup());

describe("recuperação passiva de arquivo do Drive", () => {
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

  it("não dispara notificações repetidas quando o Workspace está expirado", async () => {
    mocks.recover.mockRejectedValue(Object.assign(new Error("A conexão com o Google Workspace expirou"), {
      code: "GOOGLE_NOT_CONNECTED",
    }));

    const props = { clienteId: "cliente-1", cicloId: "ciclo-1", pecaId: "peca-1", target: "deliverables" };
    const { rerender } = render(<DriveUploadButton {...props} />);

    await waitFor(() => expect(mocks.recover).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar arquivo para o Drive" }).disabled).toBe(false));
    rerender(<DriveUploadButton {...props} />);
    expect(mocks.recover).toHaveBeenCalledTimes(1);
    expect(mocks.toastWarning).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });
});
