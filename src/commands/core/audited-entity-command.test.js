import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/access/access.service", () => ({
  wasAuditedByBackend: (record) => record?.backendAudited === true,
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
});
