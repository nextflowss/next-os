import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DriveUploadButton } from "./DriveUploadButton";

const mocks = vi.hoisted(() => ({
  recover: vi.fn(),
  reconcile: vi.fn(),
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
    uploadFile: vi.fn(),
    uploadFiles: vi.fn(),
    removeLinkedFile: vi.fn(),
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(() => cleanup());

describe("recuperação passiva de arquivo do Drive", () => {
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
