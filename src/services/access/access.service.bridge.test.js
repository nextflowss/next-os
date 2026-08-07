import { beforeEach, describe, expect, it, vi } from "vitest";
import { authorizedDataService } from "@/services/access/access.service";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    functions: {
      invoke: (...args) => mocks.invoke(...args),
      fetch: (...args) => mocks.fetch(...args),
    },
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("dados autorizados pela ponte de compatibilidade", () => {
  it("entrega list_resources ao dashboard pelo host registrado", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      resources: { Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] },
    }));

    await expect(authorizedDataService.listResources(["Cliente"]))
      .resolves.toEqual({ Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledWith(
      "createClientDriveFolder?__nextos_function=nextosAuthorizedData",
      expect.objectContaining({
        body: JSON.stringify({
          operation: "list_resources",
          resources: ["Cliente"],
          sort: {},
          __nextos_function: "nextosAuthorizedData",
        }),
      }),
    );
  });
});
