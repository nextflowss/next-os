import { describe, expect, it, vi } from "vitest";

const cascade = vi.hoisted(() => ({
  preview: vi.fn(),
  archive: vi.fn(),
  restore: vi.fn(),
  purge: vi.fn(),
}));

vi.mock("@/services/ciclos/cycle-cascade.service", () => ({ cycleCascadeService: cascade }));
vi.mock("@/services/ciclos/ciclo.service", () => ({ cicloService: {} }));
vi.mock("@/commands/core/audited-entity-command", () => ({ executeAuditedEntityCommand: vi.fn() }));
vi.mock("@/services/auditoria/auditoria.service", () => ({ auditoriaService: {}, createAuditContext: vi.fn() }));
vi.mock("@/services/producao/production-state.service", () => ({ attachProductionRecalculation: vi.fn(async (result) => result) }));

import { archiveCycleCascade, previewCycleCascade, purgeCycleCascade, restoreCycleCascade } from "./ciclo.commands";

describe("commands de cascata do ciclo", () => {
  it("retorna CommandResult e encaminha argumentos sem executar mutaÃ§Ãµes locais", async () => {
    cascade.preview.mockResolvedValue({ operation: "preview" });
    cascade.archive.mockResolvedValue({ operation: "archive" });
    cascade.restore.mockResolvedValue({ operation: "restore" });
    cascade.purge.mockResolvedValue({ operation: "purge" });

    expect(await previewCycleCascade("cycle-1")).toMatchObject({ success: true, data: { operation: "preview" } });
    expect(await archiveCycleCascade("cycle-1", "motivo")).toMatchObject({ success: true, data: { operation: "archive" } });
    expect(await restoreCycleCascade("cycle-1")).toMatchObject({ success: true, data: { operation: "restore" } });
    expect(await purgeCycleCascade("cycle-1", { confirmation: "EXCLUIR", previewToken: "token" })).toMatchObject({ success: true, data: { operation: "purge" } });
    expect(cascade.purge).toHaveBeenCalledWith("cycle-1", { confirmation: "EXCLUIR", previewToken: "token" });
  });
});
