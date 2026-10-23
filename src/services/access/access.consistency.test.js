import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), reconcile: vi.fn() }));
vi.mock("@/services/base44/function-gateway", () => ({ invokeNextOSBackendFunction: mocks.invoke }));
vi.mock("./operational-cache", () => ({ reconcileOperationalCache: mocks.reconcile, getOperationalAccessScope: () => "tenant-test:user-test" }));
import { authorizedDataService } from "./access.service";
import { createBase44ServiceError } from "@/services/core/service-error";

beforeEach(() => { vi.clearAllMocks(); mocks.reconcile.mockResolvedValue(undefined); });

describe("contrato de leitura e confirmacao de gravacao", () => {
  it("nao converte recurso ausente na resposta em lista vazia", async () => {
    mocks.invoke.mockResolvedValue({ resources: {} });
    await expect(authorizedDataService.listResource("Tarefa")).rejects.toMatchObject({ code: "INVALID_DATA_RESPONSE" });
    await expect(authorizedDataService.listResources(["Tarefa"])).rejects.toMatchObject({ code: "INVALID_DATA_RESPONSE" });
  });
  it("aceita uma lista vazia efetivamente confirmada", async () => {
    mocks.invoke.mockResolvedValue({ resources: { Tarefa: [] } });
    await expect(authorizedDataService.listResource("Tarefa")).resolves.toEqual([]);
  });
  it("nao trata uma leitura relacionada invalida como ausencia de historico", async () => {
    mocks.invoke.mockResolvedValue({ ok: true });
    await expect(authorizedDataService.listRelatedRecords("RoteiroGeracao", "ciclo_mensal_id", "c"))
      .rejects.toMatchObject({ code: "INVALID_DATA_RESPONSE" });
  });
  it("nao informa sucesso de escrita sem registro confirmado", async () => {
    mocks.invoke.mockResolvedValue({ ok: true });
    await expect(authorizedDataService.command("Agenda", "create", { data: {} }))
      .rejects.toMatchObject({ code: "MUTATION_UNCONFIRMED" });
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
  it("encaminha chave de idempotencia e confirma o registro antes de atualizar cache", async () => {
    mocks.invoke.mockResolvedValue({ record: { id: "agenda", status: "agendado" }, auditRecorded: true });
    const record = await authorizedDataService.command("Agenda", "update", {
      id: "agenda", data: { status: "agendado" }, commandId: "agenda:stable-key",
    });
    expect(record.id).toBe("agenda");
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAuthorizedData", expect.objectContaining({ commandId: "agenda:stable-key" }));
    expect(mocks.reconcile).toHaveBeenCalledWith("Agenda", record, undefined, "tenant-test:user-test");
  });
  it("falha de cache nao transforma gravacao confirmada em falha", async () => {
    mocks.invoke.mockResolvedValue({ record: { id: "agenda" } });
    mocks.reconcile.mockRejectedValue(new Error("cache unavailable"));
    await expect(authorizedDataService.command("Agenda", "update", { id: "agenda", data: {} }))
      .resolves.toEqual({ id: "agenda" });
  });
  it("mantem o codigo, status e limite de tentativas do erro original", () => {
    const cause = Object.assign(new Error("Acesso negado"), { status: 403, code: "FORBIDDEN", retryHandled: true });
    expect(createBase44ServiceError(cause, { entity: "Tarefa", operation: "update" }))
      .toMatchObject({ status: 403, code: "FORBIDDEN", retryHandled: true, cause });
  });
});
