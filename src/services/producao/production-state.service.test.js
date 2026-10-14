import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/api/base44Client", () => ({ base44: { functions: { invoke } } }));

import { attachProductionRecalculation, productionStateService, resumePendingProductionTaskSync } from "./production-state.service";

describe("productionStateService", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    invoke.mockReset();
  });

  it("encaminha operação e identificador para a Function", async () => {
    invoke.mockResolvedValue({ data: { ok: true, affected: { taskId: "task-1" } } });
    await productionStateService.recalculateFromTask("task-1", { correlationId: "correlation-1" });
    expect(invoke).toHaveBeenCalledWith("syncProductionState", expect.objectContaining({ operation: "recalculate_from_task", taskId: "task-1", correlationId: "correlation-1" }));
  });

  it("normaliza falha retornada pela Function", async () => {
    invoke.mockRejectedValue({ response: { data: { code: "PRODUCTION_SCOPE_LIMIT", error: "limit" } } });
    await expect(productionStateService.recalculatePiece("piece-1")).rejects.toMatchObject({ code: "PRODUCTION_SCOPE_LIMIT", message: "limit" });
  });

  it("retoma recálculo pendente quando o Safari volta, sem repetir após sucesso", async () => {
    invoke.mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValue({ data: { ok: true, affected: { taskId: "task-retry" } } });
    await expect(productionStateService.recalculateFromTask("task-retry")).rejects.toThrow("Network Error");
    expect(sessionStorage.getItem("nextos:production-task-retry:v1")).toContain("task-retry");
    await resumePendingProductionTaskSync();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(sessionStorage.getItem("nextos:production-task-retry:v1")).toBeNull();
    await resumePendingProductionTaskSync();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("nao retoma status com a pagina suspensa no iPhone", async () => {
    invoke.mockRejectedValueOnce(new Error("Network Error"))
      .mockResolvedValue({ data: { ok: true } });
    await expect(productionStateService.recalculateFromTask("task-hidden")).rejects.toThrow();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await resumePendingProductionTaskSync();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("nextos:production-task-retry:v1")).toContain("task-hidden");
  });

  it("preserva sucesso da mutação principal quando o recálculo falha", async () => {
    vi.spyOn(productionStateService, "recalculateFromTask").mockRejectedValue(Object.assign(new Error("limit"), { code: "PRODUCTION_SCOPE_LIMIT" }));
    const result = await attachProductionRecalculation({ success: true, data: { id: "task-1" }, meta: { correlation_id: "correlation-1", warnings: [] } }, { taskId: "task-1" });
    expect(result.success).toBe(true);
    expect(result.meta.production_status).toBe("failed");
    expect(result.meta.warnings).toHaveLength(1);
  });
});
