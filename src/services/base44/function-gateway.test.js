import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.useRealTimers());
import {
  invokeNextOSBackendFunction,
  invokeNextOSCompatibilityFunction,
} from "@/services/base44/function-gateway";
import { clearPerformanceMetrics, getPerformanceMetrics, setPerformanceScope } from "@/services/diagnostics/performance-metrics.service";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  fetch: vi.fn(),
  captureDiagnostic: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    functions: {
      invoke: (...args) => mocks.invoke(...args),
      fetch: (...args) => mocks.fetch(...args),
    },
  },
}));

vi.mock("@/services/diagnostics/diagnostic-events.service", () => ({
  captureOperationalError: (...args) => mocks.captureDiagnostic(...args),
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
  mocks.invoke.mockReset();
  mocks.fetch.mockReset();
});

describe("gateway de Functions do Next OS", () => {
  it("mede 429 e retentativas sem criar uma chamada adicional", async () => {
    window.history.replaceState({}, "", "/os/tarefas");
    setPerformanceScope("tenant-gateway", "user-gateway");
    clearPerformanceMetrics();
    vi.useFakeTimers();
    mocks.invoke.mockRejectedValueOnce(Object.assign(new Error("limite temporario"), { status: 429 }))
      .mockResolvedValueOnce({ data: { resources: { Tarefa: [] }, errors: {} } });
    const pending = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources", resources: ["Tarefa"], allow_partial: true });
    await vi.runAllTimersAsync();
    await expect(pending).resolves.toMatchObject({ resources: { Tarefa: [] } });
    const metric = getPerformanceMetrics().rows.find((row) => row.operation === "nextosAuthorizedData.list_resources");
    expect(metric).toMatchObject({ count: 1, retries: 1, rateLimits: 1, errors: 0 });
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    setPerformanceScope("");
    vi.useRealTimers();
  });

  it("recupera leitura transitória da ponte dentro do mesmo orçamento", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockRejectedValue(missingFunction("nextosAuthorizedData"));
    mocks.fetch.mockResolvedValueOnce(Response.json({ code: "RESOURCE_READ_FAILED" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ records: [{ id: "task-1" }] }));
    const response = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_related_records", resource: "Tarefa" });
    await vi.runAllTimersAsync();
    await expect(response).resolves.toEqual({ records: [{ id: "task-1" }] });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("repete apenas recursos transitórios e preserva os resultados confirmados", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValueOnce({ data: { resources: { Cliente: [{ id: "client-1" }] }, errors: {
      Tarefa: { status: 503, code: "RESOURCE_READ_FAILED", message: "Indisponível" },
      Financeiro: { status: 403, code: "FORBIDDEN", message: "Acesso negado" },
    } } }).mockResolvedValueOnce({ data: { resources: { Tarefa: [{ id: "task-1" }] }, errors: {} } });
    const response = invokeNextOSBackendFunction("nextosAuthorizedData", {
      operation: "list_resources", resources: ["Cliente", "Tarefa", "Financeiro"], sort: { Tarefa: "ordem" }, allow_partial: true,
    });
    await vi.runAllTimersAsync();
    const result = await response;
    expect(result.resources).toEqual({ Cliente: [{ id: "client-1" }], Tarefa: [{ id: "task-1" }] });
    expect(result.errors.Financeiro.status).toBe(403);
    expect(result.errors.Tarefa).toBeUndefined();
    expect(mocks.invoke).toHaveBeenNthCalledWith(2, "nextosAuthorizedData", expect.objectContaining({ resources: ["Tarefa"], sort: { Tarefa: "ordem" } }));
    vi.useRealTimers();
  });

  it("preserva recursos confirmados quando a retentativa de outro recurso falha no transporte", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValueOnce({ data: {
      resources: { Cliente: [{ id: "client-1" }] },
      errors: { Tarefa: { status: 503, code: "RESOURCE_READ_FAILED", message: "Indisponível" } },
    } }).mockRejectedValue(Object.assign(new Error("Rede indisponível"), { status: 503 }));
    const pending = invokeNextOSBackendFunction("nextosAuthorizedData", {
      operation: "list_resources", resources: ["Cliente", "Tarefa"], allow_partial: true,
    });
    await vi.runAllTimersAsync();
    const result = await pending;
    expect(result.resources).toEqual({ Cliente: [{ id: "client-1" }] });
    expect(result.errors.Tarefa).toMatchObject({ status: 503, retryHandled: true });
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    expect(mocks.invoke).toHaveBeenNthCalledWith(3, "nextosAuthorizedData", expect.objectContaining({ resources: ["Tarefa"] }));
  });

  it.each([401, 403])("não entrega resultados parciais após erro de autorização %s", async (status) => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValueOnce({ data: {
      resources: { Cliente: [{ id: "client-1" }] },
      errors: { Tarefa: { status: 503, code: "RESOURCE_READ_FAILED" } },
    } }).mockRejectedValue(Object.assign(new Error("Acesso negado"), { status }));
    const pending = invokeNextOSBackendFunction("nextosAuthorizedData", {
      operation: "list_resources", resources: ["Cliente", "Tarefa"], allow_partial: true,
    }).catch((error) => error);
    await vi.runAllTimersAsync();
    expect(await pending).toMatchObject({ status, retryHandled: true });
  });

  it("esgota o orçamento parcial sem transformar falha em lista vazia", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValue({ data: { resources: {}, errors: { Tarefa: { status: 503, code: "RESOURCE_READ_FAILED" } } } });
    const response = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources", resources: ["Tarefa"], allow_partial: true });
    await vi.runAllTimersAsync();
    const result = await response;
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    expect(result.resources.Tarefa).toBeUndefined();
    expect(result.errors.Tarefa).toMatchObject({ status: 503, retryHandled: true });
    vi.useRealTimers();
  });
  it("encerra o orçamento de retentativas sem multiplicá-lo no consumidor", async () => {
    vi.useFakeTimers();
    mocks.invoke.mockRejectedValue(Object.assign(new Error("indisponível"), { status: 503 }));
    const failure = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources" }).catch((error) => error);
    await vi.runAllTimersAsync();
    expect(await failure).toMatchObject({ status: 503, retryHandled: true });
    expect(mocks.invoke).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("não repete uma leitura proibida por permissão", async () => {
    mocks.invoke.mockRejectedValueOnce(Object.assign(new Error("Acesso negado."), { status: 403 }));
    await expect(invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources" }))
      .rejects.toMatchObject({ status: 403, retryHandled: true });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it("limita o número de leituras em paralelo sem atrasar gravações confirmadas", async () => {
    const releases = [];
    mocks.invoke.mockImplementation((_name, payload) => payload.operation === "list_related_records"
      ? new Promise((resolve) => { releases.push(resolve); })
      : Promise.resolve({ data: { record: { id: "tarefa-confirmada" } } }));
    const read = { operation: "list_related_records", resource: "Tarefa", field: "ciclo_mensal_id", value: "ciclo-1" };
    const requests = [
      invokeNextOSBackendFunction("nextosAuthorizedData", { ...read, value: "ciclo-1" }),
      invokeNextOSBackendFunction("nextosAuthorizedData", { ...read, value: "ciclo-2" }),
      invokeNextOSBackendFunction("nextosAuthorizedData", { ...read, value: "ciclo-3" }),
      invokeNextOSBackendFunction("nextosAuthorizedData", { ...read, value: "ciclo-4" }),
    ];
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    await expect(invokeNextOSBackendFunction("nextosAuthorizedData", {
      operation: "command", resource: "Tarefa", action: "update", id: "tarefa-1",
    })).resolves.toEqual({ record: { id: "tarefa-confirmada" } });
    expect(releases).toHaveLength(1);
    releases[0]({ data: { records: [{ id: "ciclo-1" }] } });
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]({ data: { records: [{ id: "ciclo-2" }] } });
    await vi.waitFor(() => expect(releases).toHaveLength(3));
    releases[2]({ data: { records: [{ id: "ciclo-3" }] } });
    await vi.waitFor(() => expect(releases).toHaveLength(4));
    releases[3]({ data: { records: [{ id: "ciclo-4" }] } });
    await expect(Promise.all(requests)).resolves.toEqual([
      { records: [{ id: "ciclo-1" }] }, { records: [{ id: "ciclo-2" }] },
      { records: [{ id: "ciclo-3" }] }, { records: [{ id: "ciclo-4" }] },
    ]);
  });

  it("serializa leituras de configuração de IA, Google, Meta e WhatsApp", async () => {
    const releases = [];
    mocks.invoke.mockImplementation((name, payload) => new Promise((resolve) => {
      releases.push({ name, operation: payload.operation, resolve });
    }));

    const requests = [
      invokeNextOSBackendFunction("nextosAI", { operation: "usage_summary" }),
      invokeNextOSBackendFunction("manageGoogleWorkspace", { operation: "status" }),
      invokeNextOSBackendFunction("manageSocialPublishing", { operation: "status" }),
      invokeNextOSBackendFunction("manageWhatsAppConnection", { operation: "status" }),
    ];

    await vi.waitFor(() => expect(releases).toHaveLength(1));
    expect(releases[0]).toMatchObject({ name: "nextosAI", operation: "usage_summary" });
    releases[0].resolve({ data: { ok: "ai" } });

    await vi.waitFor(() => expect(releases).toHaveLength(2));
    expect(releases[1]).toMatchObject({ name: "manageGoogleWorkspace", operation: "status" });
    releases[1].resolve({ data: { ok: "google" } });

    await vi.waitFor(() => expect(releases).toHaveLength(3));
    expect(releases[2]).toMatchObject({ name: "manageSocialPublishing", operation: "status" });
    releases[2].resolve({ data: { ok: "meta" } });

    await vi.waitFor(() => expect(releases).toHaveLength(4));
    expect(releases[3]).toMatchObject({ name: "manageWhatsAppConnection", operation: "status" });
    releases[3].resolve({ data: { ok: "whatsapp" } });

    await expect(Promise.all(requests)).resolves.toEqual([
      { ok: "ai" }, { ok: "google" }, { ok: "meta" }, { ok: "whatsapp" },
    ]);
  });

  it("mantém a invocação nominal para Functions fora da ponte", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true } });

    await expect(invokeNextOSBackendFunction("transcribeAudio", { audio: "teste" }))
      .resolves.toEqual({ ok: true });
    expect(mocks.invoke).toHaveBeenCalledWith("transcribeAudio", { audio: "teste" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it.each(["manageNextOSAccess", "nextosAuthorizedData"])(
    "tenta %s nominalmente e usa o host somente quando a Function não está registrada",
    async (functionName) => {
      const payload = { operation: "test_operation" };
      mocks.invoke.mockRejectedValueOnce(missingFunction(functionName));
      mocks.fetch.mockResolvedValueOnce(Response.json({ ok: true, functionName }));

      await expect(invokeNextOSBackendFunction(functionName, payload))
        .resolves.toEqual({ ok: true, functionName });
      expect(mocks.invoke).toHaveBeenCalledWith(functionName, payload);
      expect(mocks.fetch).toHaveBeenCalledWith(
        "createClientDriveFolder",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...payload, __nextos_function: functionName }),
        },
      );
    },
  );

  it("coalesce validações simultâneas do acesso atual", async () => {
    mocks.invoke.mockRejectedValueOnce(missingFunction("manageNextOSAccess"));
    mocks.fetch.mockResolvedValueOnce(Response.json({ allowed: true }));

    const first = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access" });
    const second = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access" });

    expect(first).toBe(second);
    await expect(Promise.all([first, second])).resolves.toEqual([{ allowed: true }, { allowed: true }]);
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("não coalesce validações de empresas diferentes", async () => {
    mocks.invoke.mockImplementation((_name, payload) => Promise.resolve({ data: { allowed: true, empresaId: payload.empresaId } }));

    const first = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access", empresaId: "empresa-a" });
    const second = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "resolve_current_access", empresaId: "empresa-b" });

    expect(first).not.toBe(second);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { allowed: true, empresaId: "empresa-a" },
      { allowed: true, empresaId: "empresa-b" },
    ]);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
  });

  it("serializa leituras concorrentes no host de compatibilidade para prevenir 429", async () => {
    let releaseFirst;
    const firstResponse = new Promise((resolve) => { releaseFirst = resolve; });
    mocks.fetch
      .mockImplementationOnce(() => firstResponse)
      .mockResolvedValueOnce(Response.json({ second: true }));
    mocks.invoke
      .mockRejectedValueOnce(missingFunction("manageNextOSAccess"))
      .mockRejectedValueOnce(missingFunction("nextosAuthorizedData"));

    const first = invokeNextOSBackendFunction("manageNextOSAccess", { operation: "list_access_profiles" });
    const second = invokeNextOSBackendFunction("nextosAuthorizedData", { operation: "list_resources" });

    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    releaseFirst(Response.json({ first: true }));
    await vi.waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(2));
    await expect(Promise.all([first, second])).resolves.toEqual([{ first: true }, { second: true }]);
  });

  it.each([403, 500])("não usa a ponte para erro HTTP %s de Function arbitrária", async (status) => {
    const error = Object.assign(new Error("backend failure"), { status });
    mocks.invoke.mockRejectedValue(error);

    await expect(invokeNextOSBackendFunction("nextosAI", {})).rejects.toMatchObject({ status, message: "backend failure" });
    expect(mocks.fetch).not.toHaveBeenCalled();
    if (status >= 500) expect(mocks.captureDiagnostic).toHaveBeenCalledTimes(1);
    else expect(mocks.captureDiagnostic).not.toHaveBeenCalled();
  });

  it("não permite a ponte direta para uma Function fora da allowlist", async () => {
    await expect(invokeNextOSCompatibilityFunction("transcribeAudio", {})).rejects.toMatchObject({
      status: 400,
      code: "INVALID_COMPATIBILITY_ROUTE",
    });
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("permite executar nextosAI diretamente pelo host compatível autenticado", async () => {
    const payload = { operation: "gerar_roteiro", messages: [{ role: "user", content: "Olá" }] };
    mocks.fetch.mockResolvedValueOnce(Response.json({ content: "Resposta atual" }));

    await expect(invokeNextOSCompatibilityFunction("nextosAI", payload)).resolves.toBe("Resposta atual");
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledWith(
      "createClientDriveFolder",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ ...payload, __nextos_function: "nextosAI" }),
      }),
    );
  });

  it("preserva mensagem segura de timeout da IA mesmo em erro 5xx", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({
      error: "A solicitação demorou mais que o esperado.",
      code: "OPENAI_TIMEOUT",
    }, { status: 504 }));

    await expect(invokeNextOSCompatibilityFunction("nextosAI", { operation: "gerar_roteiro" }))
      .rejects.toMatchObject({
        status: 504,
        code: "OPENAI_TIMEOUT",
        message: "A solicitação demorou mais que o esperado.",
      });
  });

  it.each([403, 500])("propaga erro %s da ponte sem nova tentativa", async (status) => {
    mocks.invoke.mockRejectedValueOnce(missingFunction("manageNextOSAccess"));
    mocks.fetch.mockResolvedValueOnce(Response.json({
      error: status === 500 ? "detalhe-interno" : "Acesso negado.",
      code: status === 500 ? "INTERNAL" : "FORBIDDEN",
      details: status === 500 ? { private: "stack-interna" } : undefined,
    }, { status }));

    const promise = invokeNextOSBackendFunction("manageNextOSAccess", {});
    await expect(promise).rejects.toMatchObject({
      status,
      code: status === 500 ? "INTERNAL" : "FORBIDDEN",
      message: status === 500 ? "Não foi possível concluir a solicitação." : "Acesso negado.",
      details: undefined,
    });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it("mantém manageContractDocument nominal quando a Function responde 200", async () => {
    const payload = { operation: "preview", contractId: "contract-1" };
    mocks.invoke.mockResolvedValueOnce({ data: { snapshot: { document_hash: "hash-nominal" } } });

    await expect(invokeNextOSBackendFunction("manageContractDocument", payload))
      .resolves.toEqual({ snapshot: { document_hash: "hash-nominal" } });
    expect(mocks.invoke).toHaveBeenCalledWith("manageContractDocument", payload);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("usa a bridge para manageContractDocument somente após 404 comprovado de registry", async () => {
    const payload = { operation: "preview", contractId: "contract-1" };
    mocks.invoke.mockRejectedValueOnce(missingFunction("manageContractDocument"));
    mocks.fetch.mockResolvedValueOnce(Response.json({ snapshot: { document_hash: "hash-bridge" } }));

    await expect(invokeNextOSBackendFunction("manageContractDocument", payload))
      .resolves.toEqual({ snapshot: { document_hash: "hash-bridge" } });
    expect(mocks.fetch).toHaveBeenCalledWith(
      "createClientDriveFolder",
      expect.objectContaining({
        body: JSON.stringify({ ...payload, __nextos_function: "manageContractDocument" }),
      }),
    );
  });

  it.each([403, 500])("não usa a bridge para manageContractDocument nominal em HTTP %s", async (status) => {
    const error = Object.assign(new Error("contract backend failure"), { status });
    mocks.invoke.mockRejectedValueOnce(error);

    await expect(invokeNextOSBackendFunction("manageContractDocument", {})).rejects.toMatchObject({ status, message: "contract backend failure" });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("não confunde 404 de contrato inexistente com falha de registry", async () => {
    const error = Object.assign(new Error("Contrato não encontrado."), {
      response: { status: 404, data: { error: "Contrato não encontrado.", code: "CONTRACT_NOT_FOUND" } },
    });
    mocks.invoke.mockRejectedValueOnce(error);

    await expect(invokeNextOSBackendFunction("manageContractDocument", {
      operation: "preview", contractId: "missing-contract",
    })).rejects.toMatchObject({ status: 404, code: "CONTRACT_NOT_FOUND", message: "Contrato não encontrado." });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("preserva validações estruturadas devolvidas pela bridge", async () => {
    mocks.invoke.mockRejectedValueOnce(missingFunction("manageContractDocument"));
    mocks.fetch.mockResolvedValueOnce(Response.json({
      error: "Não é possível gerar o contrato ainda.",
      code: "CONTRACT_DATA_INCOMPLETE",
      details: { missingFields: ["Contrato: forma de pagamento não definida"] },
    }, { status: 422 }));

    await expect(invokeNextOSBackendFunction("manageContractDocument", {})).rejects.toMatchObject({
      status: 422,
      code: "CONTRACT_DATA_INCOMPLETE",
      details: { missingFields: ["Contrato: forma de pagamento não definida"] },
    });
  });
});