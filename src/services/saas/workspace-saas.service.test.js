import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: (...args) => mocks.invoke(...args),
}));

import { buildWorkspaceExport } from "./workspace-saas.service";

describe("workspace SaaS export", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
  });

  it("pagina um recurso ate o cursor terminar e nunca solicita credenciais", async () => {
    const calls = [];
    mocks.invoke.mockImplementation(async (_fn, payload) => {
      calls.push(payload);
      if (payload.operation !== "export_workspace_page") return {};
      if (payload.resource === "Tarefa" && !payload.cursor) {
        return { items: [{ id: "t1" }], hasMore: true, nextCursor: "cursor-2", legacyTruncated: false };
      }
      if (payload.resource === "Tarefa" && payload.cursor === "cursor-2") {
        return { items: [{ id: "t2" }], hasMore: false, nextCursor: "", legacyTruncated: false };
      }
      return { items: [], hasMore: false, nextCursor: "", legacyTruncated: false };
    });

    const result = await buildWorkspaceExport({ empresaId: "empresa-1", empresaNome: "Empresa A" });
    expect(result.scope.complete).toBe(true);
    expect(result.resources.Tarefa.map((item) => item.id)).toEqual(["t1", "t2"]);
    expect(result.security.credentialsExcluded).toContain("GoogleConnection");
    expect(calls.some((call) => call.resource === "GoogleConnection")).toBe(false);
    expect(calls.filter((call) => call.resource === "Tarefa")).toHaveLength(2);
  });

  it("marca exportacao incompleta quando o backend legado atinge o limite", async () => {
    mocks.invoke.mockImplementation(async (_fn, payload) => {
      if (payload.resource === "Financeiro") return { items: [{ id: "f1" }], hasMore: false, nextCursor: "", legacyTruncated: true };
      return { items: [], hasMore: false, nextCursor: "", legacyTruncated: false };
    });
    const result = await buildWorkspaceExport({ empresaId: "empresa-1", empresaNome: "Empresa A" });
    expect(result.scope.complete).toBe(false);
    expect(result.scope.potentiallyTruncated).toContain("Financeiro");
  });
});
