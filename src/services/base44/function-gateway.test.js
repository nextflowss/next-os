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
  it("mantém a invocação nominal para Functions fora da ponte", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true } });

    await expect(invokeNextOSBackendFunction("nextosAI", { prompt: "teste" }))
      .resolves.toEqual({ ok: true });
    expect(mocks.invoke).toHaveBeenCalledWith("nextosAI", { prompt: "teste" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["manageNextOSAccess", "nextosAuthorizedData"])(
    "usa diretamente o host registrado para %s",
    async (functionName) => {
      const payload = { operation: "test_operation" };
      mocks.fetch.mockResolvedValueOnce(Response.json({ ok: true, functionName }));

      await expect(invokeNextOSBackendFunction(functionName, payload))
        .resolves.toEqual({ ok: true, functionName });
      expect(mocks.invoke).not.toHaveBeenCalled();
      expect(mocks.fetch).toHaveBeenCalledWith(
        `createClientDriveFolder?__nextos_function=${functionName}`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...payload, __nextos_function: functionName }),
        },
      );
    },
  );

  it("coalesce validações simultâneas do acesso atual", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ allowed: true }));

    const first = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access" });
    const second = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access" });

    expect(first).toBe(second);
    await expect(Promise.all([first, second])).resolves.toEqual([{ allowed: true }, { allowed: true }]);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("serializa chamadas concorrentes ao host de compatibilidade", async () => {
    let releaseFirst;
    const firstResponse = new Promise((resolve) => { releaseFirst = resolve; });
    mocks.fetch
      .mockImplementationOnce(() => firstResponse)
      .mockResolvedValueOnce(Response.json({ second: true }));

    const first = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "list_access_profiles" });
    const second = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources" });

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    releaseFirst(Response.json({ first: true }));
    await expect(first).resolves.toEqual({ first: true });
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
    await expect(second).resolves.toEqual({ second: true });
  });

  it.each([403, 500])("não usa a ponte para erro HTTP %s de Function arbitrária", async (status) => {
    const error = Object.assign(new Error("backend failure"), { status });
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("nextosAI", {})).rejects.toBe(error);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("não permite a ponte para uma Function arbitrária", async () => {
    const error = missingFunction("nextosAI");
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("nextosAI", {})).rejects.toBe(error);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each([403, 500])("propaga erro %s da ponte sem nova tentativa", async (status) => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      error: status === 500 ? "detalhe-interno" : "Acesso negado.",
      code: status === 500 ? "INTERNAL" : "FORBIDDEN",
    }, { status }));

    const promise = invokeNextOSBackendFunction("manageNextOSAccess", {});
    await expect(promise).rejects.toMatchObject({
      status,
      code: status === 500 ? "INTERNAL" : "FORBIDDEN",
      message: status === 500 ? "Não foi possível concluir a solicitação." : "Acesso negado.",
    });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});
