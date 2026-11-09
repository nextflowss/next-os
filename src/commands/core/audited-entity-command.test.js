import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ captureOperationalError: vi.fn() }));

vi.mock("@/services/access/access.service", () => ({
  wasAuditedByBackend: (record) => record?.backendAudited === true,
}));

vi.mock("@/services/diagnostics/diagnostic-events.service", () => ({
  captureOperationalError: (...args) => mocks.captureOperationalError(...args),
}));

import { executeAuditedEntityCommand } from "./audited-entity-command";

function context() {
  return {
    entity: "Cliente", operation: "create", command: "create_cliente", recordId: "",
    auditContext: { correlationId: "correlation-1" },
  };
}

describe("executeAuditedEntityCommand", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not duplicate an audit already recorded by the backend", async () => {
    const audit = vi.fn();
    const result = await executeAuditedEntityCommand(context(), async () => ({ id: "client-1", backendAudited: true }), audit);
    expect(audit).not.toHaveBeenCalled();
    expect(result.meta.audit_status).toBe("recorded_by_backend");
  });

  it("keeps the existing frontend audit fallback when backend audit failed", async () => {
    const audit = vi.fn(async () => ({ id: "event-1" }));
    const result = await executeAuditedEntityCommand(context(), async () => ({ id: "client-1" }), audit);
    expect(audit).toHaveBeenCalledTimes(1);
    expect(result.meta.audit_status).toBe("recorded");
  });

  it("registra conflito esperado de regra de negócio como aviso", async () => {
    const failure = Object.assign(new Error("Aprovação obrigatória."), {
      status: 409,
      code: "TASK_SCRIPT_APPROVAL_REQUIRED",
    });
    await executeAuditedEntityCommand(context(), async () => { throw failure; }, vi.fn());
    expect(mocks.captureOperationalError).toHaveBeenCalledWith(failure, expect.objectContaining({
      severidade: "aviso",
      origem: "comando",
      etapa: "persistencia",
    }));
  });

  it("mantém falha técnica como erro", async () => {
    const failure = Object.assign(new Error("Backend indisponível."), { status: 503 });
    await executeAuditedEntityCommand(context(), async () => { throw failure; }, vi.fn());
    expect(mocks.captureOperationalError).toHaveBeenCalledWith(failure, expect.objectContaining({
      severidade: "erro",
    }));
  });
});
