import { beforeEach, describe, expect, it, vi } from "vitest";
import { invokeNextOSBackendFunction } from "@/services/base44/function-gateway";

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

function missingFunction(name) {
  return Object.assign(new Error(`Function ${name} not found in SDK. Make sure the function is deployed.`), {
    response: {
      status: 404,
      data: { error: `Function ${name} not found in SDK.`, code: "FUNCTION_NOT_FOUND" },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("gateway de Functions do Next OS", () => {
  it("mantém a invocação nominal quando ela funciona", async () => {
    mocks.invoke.mockResolvedValue({ data: { allowed: true } });

    await expect(invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access" }))
      .resolves.toEqual({ allowed: true });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["manageNextOSAccess", "nextosAuthorizedData"])(
    "usa a ponte somente após 404 de registro para %s",
    async (functionName) => {
      const payload = { operation: "test_operation" };
      mocks.invoke
        .mockRejectedValueOnce(missingFunction(functionName))
        .mockResolvedValueOnce({ data: { ok: true, functionName } });

      await expect(invokeNextOSBackendFunction(functionName, payload))
        .resolves.toEqual({ ok: true, functionName });
      expect(mocks.invoke).toHaveBeenNthCalledWith(
        2,
        "createClientDriveFolder",
        { ...payload, __nextos_function: functionName },
      );
      expect(mocks.fetch).not.toHaveBeenCalled();
    },
  );

  it.each([403, 500])("não usa a ponte após erro HTTP %s", async (status) => {
    const error = Object.assign(new Error("backend failure"), { status });
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("manageNextOSAccess", {})).rejects.toBe(error);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("não confunde um 404 de regra de negócio com Function não registrada", async () => {
    const error = Object.assign(new Error("Perfil não encontrado."), {
      response: { status: 404, data: { error: "Perfil não encontrado.", code: "PROFILE_NOT_FOUND" } },
    });
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("manageNextOSAccess", {})).rejects.toBe(error);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("não permite a ponte para uma Function arbitrária", async () => {
    const error = missingFunction("nextosAI");
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("nextosAI", {})).rejects.toBe(error);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([403, 500])("propaga erro %s da ponte sem nova tentativa", async (status) => {
    mocks.invoke
      .mockRejectedValueOnce(missingFunction("manageNextOSAccess"))
      .mockRejectedValueOnce(Object.assign(new Error("bridge failure"), {
        response: {
          status,
          data: {
            error: status === 500 ? "detalhe-interno" : "Acesso negado.",
            code: status === 500 ? "INTERNAL" : "FORBIDDEN",
          },
        },
      }));

    const promise = invokeNextOSBackendFunction("manageNextOSAccess", {});
    await expect(promise).rejects.toMatchObject({
      status,
      code: status === 500 ? "INTERNAL" : "FORBIDDEN",
      message: status === 500 ? "Não foi possível concluir a solicitação." : "Acesso negado.",
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});
