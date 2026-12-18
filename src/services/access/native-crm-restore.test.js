import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ invoke: vi.fn(), reconcile: vi.fn(), scope: "company-a/admin", native: true }));
vi.mock("@/lib/app-params", () => ({ appParams: { get nativeSession() { return m.native; } } }));
vi.mock("@/services/base44/function-gateway", () => ({ invokeNextOSBackendFunction: m.invoke }));
vi.mock("@/services/access/operational-cache", () => ({ getOperationalAccessScope: () => m.scope, reconcileOperationalCache: m.reconcile }));
import { authorizedDataService, wasAuditedByBackend } from "./access.service";
import { restaurarCliente } from "@/commands/clientes/cliente.commands";
const scope = { empresaId: "company-a", accessScope: "company-a/admin" };
const intent = { ...scope, id: "client-a", commandId: "crm-restore:reference-0001" };
const record = { id: intent.id, empresa_id: scope.empresaId, arquivado: false, nome: "Pessoa teste", status: "lead" };
beforeEach(() => {
  vi.resetAllMocks();
  m.scope = scope.accessScope;
  m.native = true;
  m.reconcile.mockResolvedValue(undefined);
});
describe("Native archived CRM is owned by the authorized workspace", () => {
  it("selects only archived rows and does not cache their contact and document fields", async () => {
    m.invoke.mockResolvedValue({ resources: { Cliente: [record, {
      ...record, id: "client-b", arquivado: true, cpf: "private-fixture", email: "private@example.invalid",
    }] } });
    const rows = await authorizedDataService.listNativeArchivedClients(scope);
    expect(rows).toEqual([{ id: "client-b", nome: record.nome }]);
    expect(m.invoke).toHaveBeenCalledExactlyOnceWith("nextosAuthorizedData", expect.objectContaining({ empresaId: scope.empresaId, operation: "list_resources" }));
  });
  it("rejects rows belonging to another tenant", async () => {
    m.invoke.mockResolvedValue({ resources: { Cliente: [{ ...record, empresa_id: "other-company", arquivado: true }] } });
    await expect(authorizedDataService.listNativeArchivedClients(scope)).rejects.toMatchObject({ code: "CRM_ARCHIVE_SCOPE_MISMATCH" });
  });
  it("does not show a previously loaded list after the profile changes in flight", async () => {
    m.invoke.mockImplementation(async () => {
      m.scope = "company-b/admin";
      return { resources: { Cliente: [{ ...record, arquivado: true }] } };
    });
    await expect(authorizedDataService.listNativeArchivedClients(scope)).rejects.toMatchObject({ code: "CRM_ARCHIVE_SCOPE_CHANGED" });
  });
  it("rejects a stale scope or non-native session before any request", async () => {
    m.scope = "company-b/admin";
    await expect(authorizedDataService.restoreNativeClient(intent)).rejects.toMatchObject({ code: "CRM_ARCHIVE_SCOPE_CHANGED" });
    m.scope = scope.accessScope;
    m.native = false;
    await expect(authorizedDataService.restoreNativeClient(intent)).rejects.toMatchObject({ code: "CRM_ARCHIVE_SCOPE_CHANGED" });
    expect(m.invoke).not.toHaveBeenCalled();
  });
  it("relies on the existing audited mutation with fixed company, client and idempotency key", async () => {
    m.invoke.mockResolvedValue({ record, auditRecorded: true });
    const result = await restaurarCliente(intent.id, {}, intent);
    expect(result).toMatchObject({ success: true, data: record, meta: { audit_status: "recorded_by_backend" } });
    expect(wasAuditedByBackend(result.data)).toBe(true);
    expect(m.invoke).toHaveBeenCalledExactlyOnceWith("nextosAuthorizedData", {
      operation: "command", resource: "Cliente", action: "restore", id: intent.id,
      empresaId: scope.empresaId, commandId: intent.commandId, data: { arquivado: false },
    });
    expect(m.reconcile).toHaveBeenCalledExactlyOnceWith("Cliente", record, undefined, scope.accessScope);
  });
  it.each([
    { record, auditRecorded: false },
    { record: { ...record, empresa_id: "company-b" }, auditRecorded: true },
    { record: { ...record, id: "different-client" }, auditRecorded: true },
    { record: { ...record, arquivado: true }, auditRecorded: true },
  ])("does not show confirmation or invalidate data after an unconfirmed write", async response => {
    m.invoke.mockResolvedValue(response);
    await expect(authorizedDataService.restoreNativeClient(intent)).rejects.toMatchObject({ code: "MUTATION_UNCONFIRMED" });
    expect(m.reconcile).not.toHaveBeenCalled();
  });
});
