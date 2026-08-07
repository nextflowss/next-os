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
  it("entrega list_resources ao dashboard quando a Function nominal não está registrada", async () => {
    mocks.invoke
      .mockRejectedValueOnce(Object.assign(new Error("Function nextosAuthorizedData not found"), {
        response: {
          status: 404,
          data: { error: "Function nextosAuthorizedData not found", code: "FUNCTION_NOT_FOUND" },
        },
      }))
      .mockResolvedValueOnce({
        data: { resources: { Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] } },
      });

    await expect(authorizedDataService.listResources(["Cliente"]))
      .resolves.toEqual({ Cliente: [{ id: "cliente-1", nome: "Cliente Exato" }] });
    expect(mocks.invoke).toHaveBeenNthCalledWith(
      2,
      "createClientDriveFolder",
      {
        operation: "list_resources",
        resources: ["Cliente"],
        sort: {},
        __nextos_function: "nextosAuthorizedData",
      },
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
