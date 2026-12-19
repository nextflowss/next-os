import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  nativeSession: false,
  scope: "qa-scope",
  canArchive: true,
  ensure: { mutateAsync: vi.fn(), isPending: false },
  save: { mutateAsync: vi.fn(), isPending: false },
  remove: { mutateAsync: vi.fn(), isPending: false },
  resetForm: vi.fn(),
  setFormValue: vi.fn(),
}));

vi.mock("react-hook-form", () => ({
  Controller: ({ render }) => render({ field: { value: "", onChange: () => undefined } }),
  useForm: () => ({
    control: {},
    register: (name) => ({ name }),
    handleSubmit: (callback) => (event) => { event?.preventDefault?.(); return callback({}); },
    reset: mocks.resetForm,
    watch: (name) => name === "tipo_pessoa" ? "pf" : "",
    setValue: mocks.setFormValue,
    formState: { errors: {} },
  }),
}));
vi.mock("@/components/os/ResponsibleUserSelect", () => ({ ResponsibleUserSelect: () => <div>Responsible select</div> }));
vi.mock("@hookform/resolvers/zod", () => ({ zodResolver: () => undefined }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ canPerform: action => action !== "archive" || mocks.canArchive, empresaId: "qa-company", user: { id: "qa-staff" } }) }));
vi.mock("@/lib/app-params", () => ({ appParams: { get nativeSession() { return mocks.nativeSession; } } }));
vi.mock("@/services/access/operational-cache", () => ({ getOperationalAccessScope: () => mocks.scope }));
vi.mock("@/hooks/next-os/useNextOS", () => ({
  useEnsureDriveStructureMutation: () => mocks.ensure,
  useSaveClienteMutation: () => mocks.save,
  useDeleteClienteMutation: () => mocks.remove,
}));
vi.mock("@/components/shared/BaseModal", () => ({
  BaseModal: ({ open, title, children }) => open ? <div data-testid="base-modal"><h1>{title}</h1>{children}</div> : null,
}));
vi.mock("@/components/shared/FormField", () => ({
  FormField: ({ label, children }) => <label>{label}{children}</label>,
  formControlClassName: "input",
}));
vi.mock("@/components/ui/alert-dialog", () => ({
  AlertDialog: ({ open, children }) => open ? <>{children}</> : null,
  AlertDialogAction: ({ children, onClick, disabled }) => <button onClick={onClick} disabled={disabled}>{children}</button>,
  AlertDialogCancel: ({ children, disabled }) => <button disabled={disabled}>{children}</button>,
  AlertDialogContent: ({ children }) => <div role="alertdialog">{children}</div>,
  AlertDialogDescription: ({ children }) => <p>{children}</p>, AlertDialogFooter: ({ children }) => <div>{children}</div>,
  AlertDialogHeader: ({ children }) => <div>{children}</div>, AlertDialogTitle: ({ children }) => <h2>{children}</h2>,
}));

import { ClienteModal } from "./ClienteModal";

const cliente = { id: "cliente-1", nome: "Cliente Atual", tipo_pessoa: "pf", driveStructureVersion: 0 };

describe("ClienteModal e estrutura do Drive", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.ensure.isPending = false;
    mocks.nativeSession = false;
    mocks.scope = "qa-scope";
    mocks.canArchive = true;
  });

  it("mantém o modal de edição aberto e troca o botão imediatamente", async () => {
    const onOpenChange = vi.fn();
    const onClienteUpdated = vi.fn();
    mocks.ensure.mutateAsync.mockResolvedValue({
      alreadyExisted: false,
      cliente: { driveFolderId: "folder-1", driveFolderUrl: "https://drive.test/folder-1", driveStructureVersion: 2 },
    });
    render(<ClienteModal open onOpenChange={onOpenChange} cliente={cliente} onClienteUpdated={onClienteUpdated} />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar estrutura do Drive" })); });

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByTestId("base-modal").textContent).toContain("Editar cliente");
    expect(screen.getByRole("link", { name: "Abrir no Drive" }).getAttribute("href")).toBe("https://drive.test/folder-1");
    expect(onClienteUpdated).toHaveBeenCalledWith(expect.objectContaining({ driveFolderId: "folder-1" }));
  });

  it("alreadyExisted também atualiza a interface sem abrir Novo cliente", async () => {
    const onOpenChange = vi.fn();
    mocks.ensure.mutateAsync.mockResolvedValue({
      alreadyExisted: true,
      cliente: { driveFolderId: "folder-existing", driveFolderUrl: "https://drive.test/existing", driveStructureVersion: 2 },
    });
    render(<ClienteModal open onOpenChange={onOpenChange} cliente={cliente} />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar estrutura do Drive" })); });

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Novo cliente")).toBeNull();
    expect(screen.getByText("Estrutura do Drive atualizada (v2).")).toBeTruthy();
  });

  it("erro mantém a prévia do cliente e permite tentar novamente", async () => {
    mocks.ensure.mutateAsync.mockRejectedValueOnce(new Error("falha controlada")).mockResolvedValueOnce({
      cliente: { driveFolderId: "folder-retry", driveFolderUrl: "https://drive.test/retry", driveStructureVersion: 2 },
    });
    render(<ClienteModal open onOpenChange={vi.fn()} cliente={cliente} />);

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar estrutura do Drive" })); });
    expect(screen.getByText("falha controlada")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" })); });
    expect(screen.getByRole("link", { name: "Abrir no Drive" }).getAttribute("href")).toBe("https://drive.test/retry");
  });
  it("preserva a versão do formulário aberto mesmo se uma releitura atualizar o mesmo cliente", async () => {
    mocks.nativeSession = true;
    mocks.save.mutateAsync.mockRejectedValueOnce(Object.assign(new Error("Conflito"), { code: "CRM_VERSION_CONFLICT" }));
    const onOpenChange = vi.fn();
    const original = { ...cliente, native_revision: "12" };
    const { rerender } = render(<ClienteModal open onOpenChange={onOpenChange} cliente={original} />);
    rerender(<ClienteModal open onOpenChange={onOpenChange} cliente={{ ...original, native_revision: "13" }} />);
    await act(async () => { fireEvent.submit(screen.getByRole("button", { name: "Salvar" }).closest("form")); });
    expect(mocks.save.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ expectedRevision: "12" }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Reabra o cadastro");
  });

  it("CRM nativo não fecha antes da confirmação e repete o mesmo comando", async () => {
    mocks.nativeSession = true;
    let rejectAttempt;
    mocks.save.mutateAsync
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectAttempt = reject; }))
      .mockResolvedValueOnce({ id: "qa-created" });
    const onOpenChange = vi.fn();
    render(<ClienteModal open onOpenChange={onOpenChange} />);
    const form = screen.getByRole("button", { name: "Salvar" }).closest("form");

    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(mocks.save.mutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    const submitted = mocks.save.mutateAsync.mock.calls[0][0];
    expect(submitted.commandId).toMatch(/^[a-f0-9-]{36}$/i);
    await act(async () => { rejectAttempt(new Error("Resposta perdida")); });
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => { fireEvent.submit(form); });
    expect(mocks.save.mutateAsync).toHaveBeenNthCalledWith(2, submitted);
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });
  it("aguarda confirmação auditada de arquivamento, bloqueia duplo clique e repete a mesma intenção", async () => {
    mocks.nativeSession = true;
    let rejectAttempt;
    let confirmAttempt;
    mocks.remove.mutateAsync
      .mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectAttempt = reject; }))
      .mockImplementationOnce(() => new Promise(resolve => { confirmAttempt = resolve; }));
    const onOpenChange = vi.fn();
    render(<ClienteModal open onOpenChange={onOpenChange} cliente={{ ...cliente, empresa_id: "qa-company" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar cliente" }));
    const confirmation = screen.getByRole("button", { name: "Arquivar" });
    expect(fireEvent.click(confirmation)).toBe(false);
    fireEvent.click(confirmation);
    expect(mocks.remove.mutateAsync).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Arquivando..." }).disabled).toBe(true);
    const intent = mocks.remove.mutateAsync.mock.calls[0][0];
    expect(intent).toEqual({ id: cliente.id, nativeIntent: {
      empresaId: "qa-company", accessScope: "qa-scope", commandId: expect.stringMatching(/^crm-archive:[a-f0-9-]{36}$/i),
    } });
    await act(async () => { rejectAttempt(new Error("Resposta perdida")); });
    expect(screen.getByRole("alertdialog").textContent).toContain("Resposta perdida");
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(mocks.remove.mutateAsync).toHaveBeenNthCalledWith(2, intent);
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => { confirmAttempt({ id: cliente.id, arquivado: true }); });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("não envia intenção iniciada em outra sessão e respeita permissão de arquivar", () => {
    mocks.nativeSession = true;
    const client = { ...cliente, empresa_id: "qa-company" };
    const onOpenChange = vi.fn();
    const { rerender } = render(<ClienteModal open onOpenChange={onOpenChange} cliente={client} />);
    fireEvent.click(screen.getByRole("button", { name: "Arquivar cliente" }));
    mocks.scope = "changed";
    fireEvent.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("O acesso mudou");
    expect(mocks.remove.mutateAsync).not.toHaveBeenCalled();
    mocks.canArchive = false;
    rerender(<ClienteModal open onOpenChange={onOpenChange} cliente={client} />);
    expect(screen.queryByRole("button", { name: "Arquivar cliente" })).toBeNull();
    expect(screen.getByRole("button", { name: "Arquivar" }).disabled).toBe(true);
  });
});
