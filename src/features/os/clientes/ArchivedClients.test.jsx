import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ArchivedClients } from "./ArchivedClients";
import { nextOsKeys } from "@/hooks/next-os/queryKeys";

const m = vi.hoisted(() => ({
  list: vi.fn(),
  restore: vi.fn(),
  notify: vi.fn(),
  accessScope: "company-a/admin",
}));
vi.mock("sonner", () => ({ toast: { success: m.notify } }));
vi.mock("@/commands/clientes/cliente.commands", () => ({ restaurarCliente: m.restore }));
vi.mock("@/services/clientes/cliente.service", () => ({ clienteService: { listNativeArchived: m.list } }));
vi.mock("@/services/access/operational-cache", () => ({ getOperationalAccessScope: () => m.accessScope }));

const scope = "company-a/admin";
const cliente = { id: "client-archived", nome: "Cliente arquivado" };
const restored = { success: true, data: { id: cliente.id, arquivado: false }, meta: { audit_status: "recorded_by_backend" } };
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const renderArchive = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><ArchivedClients empresaId="company-a" accessScope={scope} search="" /></QueryClientProvider>);
  return qc;
};
const openRestore = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Restaurar cliente Cliente arquivado" }));
  return within(await screen.findByRole("alertdialog"));
};
beforeEach(() => {
  vi.resetAllMocks();
  m.accessScope = scope;
  m.list.mockResolvedValue([cliente]);
  m.restore.mockResolvedValue(restored);
});
afterEach(cleanup);

describe("Restauração de clientes nativa", () => {
  it("não devolve o cliente restaurado quando uma consulta antiga termina depois da confirmação", async () => {
    const qc = renderArchive();
    const dialog = await openRestore();
    const old = deferred();
    m.list.mockImplementationOnce(() => old.promise).mockResolvedValue([]);
    let oldRefetch;
    await act(async () => { oldRefetch = qc.refetchQueries(); });
    expect(m.list).toHaveBeenCalledTimes(2);
    fireEvent.click(dialog.getByRole("button", { name: "Confirmar restauração" }));
    await waitFor(() => expect(m.notify).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "Restaurar cliente Cliente arquivado" })).toBeNull();
    await act(async () => { old.resolve([cliente]); await oldRefetch; });
    expect(qc.getQueryData([...nextOsKeys.all, "clientes-arquivados", "company-a", scope])).toEqual([]);
    expect(screen.queryByRole("button", { name: "Restaurar cliente Cliente arquivado" })).toBeNull();
    expect(m.restore).toHaveBeenCalledTimes(1);
  });

  it("mantém a mesma intenção após erro e bloqueia cliques repetidos em trânsito", async () => {
    let rejectRestore;
    const first = new Promise((_, reject) => { rejectRestore = reject; });
    m.restore.mockImplementationOnce(() => first);
    renderArchive();
    const dialog = await openRestore();
    const confirm = dialog.getByRole("button", { name: "Confirmar restauração" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(m.restore).toHaveBeenCalledTimes(1));
    await act(async () => { rejectRestore(new Error("Rede instável")); });
    expect((await dialog.findByRole("alert")).textContent).toContain("Rede instável");
    expect(m.notify).not.toHaveBeenCalled();
    m.list.mockResolvedValue([]);
    fireEvent.click(dialog.getByRole("button", { name: "Confirmar restauração" }));
    await waitFor(() => expect(m.notify).toHaveBeenCalledTimes(1));
    expect(m.restore).toHaveBeenCalledTimes(2);
    expect(m.restore.mock.calls[0][2].commandId).toEqual(m.restore.mock.calls[1][2].commandId);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
