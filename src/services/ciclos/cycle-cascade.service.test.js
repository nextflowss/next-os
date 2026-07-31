import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/api/base44Client", () => ({ base44: { functions: { invoke: mocks.invoke } } }));

import { cycleCascadeService, normalizeCycleCascadeError } from "./cycle-cascade.service";

describe("cycleCascadeService", () => {
  beforeEach(() => mocks.invoke.mockReset());

  it("centraliza as quatro operaÃ§Ãµes na Function backend", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true } });
    await cycleCascadeService.preview("cycle-1");
    await cycleCascadeService.archive("cycle-1", "motivo");
    await cycleCascadeService.restore("cycle-1");
    await cycleCascadeService.purge("cycle-1", { confirmation: "EXCLUIR", previewToken: "preview-1" });

    expect(mocks.invoke.mock.calls).toEqual([
      ["cycleCascade", { operation: "preview", cycleId: "cycle-1" }],
      ["cycleCascade", { operation: "archive", cycleId: "cycle-1", reason: "motivo" }],
      ["cycleCascade", { operation: "restore", cycleId: "cycle-1" }],
      ["cycleCascade", { operation: "purge", cycleId: "cycle-1", confirmation: "EXCLUIR", previewToken: "preview-1" }],
    ]);
  });

  it("preserva detalhes sanitizados de falha parcial para a interface", async () => {
    const backendError = Object.assign(new Error("backend failure"), { response: { data: {
      error: "OperaÃ§Ã£o interrompida.",
      code: "CASCADE_PARTIAL_FAILURE",
      partial: true,
      completedStages: ["tasks_archived"],
      failedStage: "tasks_archived",
      errorCode: "MOCK_WRITE_FAILED",
      cascadeBatchId: "batch-1",
    } } });
    const caught = normalizeCycleCascadeError(backendError, "archive");
    const snapshot = {
      code: caught?.code,
      partial: caught?.partial,
      completedStages: caught?.details?.completedStages,
      errorCode: caught?.details?.errorCode,
      cascadeBatchId: caught?.details?.cascadeBatchId,
    };
    expect(snapshot).toEqual({
      code: "CASCADE_PARTIAL_FAILURE",
      partial: true,
      completedStages: ["tasks_archived"],
      errorCode: "MOCK_WRITE_FAILED",
      cascadeBatchId: "batch-1",
    });
  });
});
