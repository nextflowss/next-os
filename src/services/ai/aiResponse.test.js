import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), backendInvoke: vi.fn() }));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));
vi.mock("@/services/base44/function-gateway", () => ({
  invokeNextOSBackendFunction: mocks.backendInvoke,
}));

import {
  Base44FunctionError,
  normalizeAIContent,
  unwrapBase44FunctionResponse,
} from "./aiResponse";
import {
  getNextosAIHealth,
  getNextosAIUsageSummary,
  invokeNextosAI,
  transcribeAudioFile,
} from "./nextosAIClient";

describe("unwrapBase44FunctionResponse", () => {
  it("desempacota conteúdo textual do envelope Base44", () => {
    expect(unwrapBase44FunctionResponse({ data: { content: "ok" } })).toBe("ok");
  });

  it("desempacota resposta estruturada em data.data", () => {
    const structured = { resumo: "feito" };
    expect(unwrapBase44FunctionResponse({ data: { data: structured } })).toEqual(structured);
  });

  it("aceita retorno direto sem envelope", () => {
    expect(unwrapBase44FunctionResponse("direto")).toBe("direto");
  });

  it("transforma response.data.error em Base44FunctionError seguro", () => {
    expect(() => unwrapBase44FunctionResponse({
      data: { error: "Muitas solicitações foram enviadas. Aguarde e tente novamente.", code: "OPENAI_RATE_LIMIT" },
    })).toThrowError(expect.objectContaining({
      name: "Base44FunctionError",
      code: "OPENAI_RATE_LIMIT",
    }));
  });
});

describe("normalizeAIContent", () => {
  it("mantém string Markdown normal sem alteração", () => {
    expect(normalizeAIContent("## Título\n\n**texto**")).toBe("## Título\n\n**texto**");
  });

  it("desempacota objetos reconhecidos", () => {
    expect(normalizeAIContent({ content: "texto" })).toBe("texto");
    expect(normalizeAIContent({ data: { content: "texto 2" } })).toBe("texto 2");
  });

  it("normaliza conteúdo legado salvo como JSON", () => {
    expect(normalizeAIContent('{"content":"texto\\ntexto"}')).toBe("texto\ntexto");
  });

  it("não destrói JSON legítimo sem wrapper reconhecido", () => {
    const json = '{"produto":"site","itens":[1,2,3]}';
    expect(normalizeAIContent(json)).toBe(json);
  });

  it("preserva o contrato estruturado da Central IA ao remover envelopes", () => {
    const central = { content: "Resposta", actions: [] };
    expect(unwrapBase44FunctionResponse({ data: central })).toEqual(central);
  });
});

describe("nextosAIClient", () => {
  beforeEach(() => {
    mocks.invoke.mockReset();
    mocks.backendInvoke.mockReset();
  });

  it("retorna o contrato estruturado da Central IA", async () => {
    const centralResponse = { content: "resposta", actions: [] };
    mocks.backendInvoke.mockResolvedValue(centralResponse);
    await expect(invokeNextosAI("central-ia", { prompt: "teste" })).resolves.toEqual(centralResponse);
    expect(mocks.backendInvoke).toHaveBeenCalledWith("nextosAI", expect.objectContaining({
      operation: "central_operacional",
      prompt: "teste",
      jobId: expect.stringMatching(/^central_operacional:/),
      clientLocalDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    }));
  });

  it("mantém Propostas e Roteiros na Function autorizada", async () => {
    mocks.backendInvoke.mockResolvedValue({ content: "resposta" });

    await invokeNextosAI("propostas-ia", { prompt: "proposta" });
    await invokeNextosAI("roteiros", { messages: [{ role: "user", content: "roteiro" }] });

    expect(mocks.backendInvoke).toHaveBeenNthCalledWith(1, "nextosAI", expect.objectContaining({
      operation: "gerar_proposta",
      prompt: "proposta",
      jobId: expect.stringMatching(/^gerar_proposta:/),
    }));
    expect(mocks.backendInvoke).toHaveBeenNthCalledWith(2, "nextosAI", expect.objectContaining({
      operation: "gerar_roteiro",
      messages: [{ role: "user", content: "roteiro" }],
      jobId: expect.stringMatching(/^gerar_roteiro:/),
    }));
  });

  it("retorna objeto para operação estruturada", async () => {
    const object = { resumo: "ok" };
    mocks.backendInvoke.mockResolvedValue({ data: object });
    await expect(invokeNextosAI("revisar-tarefa", { prompt: "teste" })).resolves.toEqual(object);
  });

  it("retorna health direto e com contrato explícito", async () => {
    mocks.backendInvoke.mockResolvedValue({
      openai_configured: true,
    });

    await expect(getNextosAIHealth()).resolves.toEqual({
      openai_configured: true,
    });
  });

  it("coalesce consultas simultâneas do resumo de uso de IA", async () => {
    let release;
    mocks.backendInvoke.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));

    const first = getNextosAIUsageSummary("2099-12", { force: true });
    const second = getNextosAIUsageSummary("2099-12", { force: true });
    await vi.waitFor(() => expect(mocks.backendInvoke).toHaveBeenCalledTimes(1));

    release({ calls: 7, estimatedAICreditsUsed: 12 });
    await expect(Promise.all([first, second])).resolves.toEqual([
      { calls: 7, estimatedAICreditsUsed: 12 },
      { calls: 7, estimatedAICreditsUsed: 12 },
    ]);
    expect(mocks.backendInvoke).toHaveBeenCalledTimes(1);
  });

  it("não multiplica retry do resumo de IA fora do gateway", async () => {
    mocks.backendInvoke.mockRejectedValue(Object.assign(new Error("limite"), { status: 429 }));
    await expect(getNextosAIUsageSummary("2099-11", { force: true })).rejects.toMatchObject({ status: 429 });
    expect(mocks.backendInvoke).toHaveBeenCalledTimes(1);
  });

  it("retorna somente data.text na transcrição", async () => {
    mocks.backendInvoke.mockResolvedValue({ data: { text: "transcrição" } });
    await expect(transcribeAudioFile(new File(["audio"], "audio.m4a"))).resolves.toBe("transcrição");
    expect(mocks.backendInvoke).toHaveBeenCalledWith("transcribeAudio", {
      audio: expect.any(File),
    });
  });

  it("preserva mensagem, status, code e detalhes seguros do erro Base44", async () => {
    const base44Error = Object.assign(new Error("Request failed"), {
      response: {
        status: 429,
        data: {
          error: "A conta da API OpenAI está sem saldo ou limite de faturamento.",
          code: "OPENAI_INSUFFICIENT_QUOTA",
          details: { retryable: false },
        },
      },
    });
    mocks.backendInvoke.mockRejectedValue(base44Error);

    await expect(invokeNextosAI("roteiros", { messages: [] })).rejects.toEqual(expect.objectContaining({
      name: "Base44FunctionError",
      message: "A conta da API OpenAI está sem saldo ou limite de faturamento.",
      status: 429,
      code: "OPENAI_INSUFFICIENT_QUOTA",
      details: { retryable: false },
    }));
  });

  it("não repete chamada quando o saldo de créditos não pode ser confirmado", async () => {
    const quotaError = Object.assign(new Error("Request failed"), {
      response: {
        status: 503,
        data: {
          error: "Não foi possível confirmar todo o consumo de IA deste mês.",
          code: "AI_CREDIT_USAGE_UNCONFIRMED",
        },
      },
    });
    mocks.backendInvoke.mockRejectedValue(quotaError);

    await expect(invokeNextosAI("roteiros", { messages: [] })).rejects.toEqual(expect.objectContaining({
      status: 503,
      code: "AI_CREDIT_USAGE_UNCONFIRMED",
    }));
    expect(mocks.backendInvoke).toHaveBeenCalledTimes(1);
  });

  it("usa a classe nominal para respostas textuais inválidas", async () => {
    mocks.backendInvoke.mockResolvedValue({ inesperado: true });
    await expect(invokeNextosAI("central-ia", { prompt: "teste" })).rejects.toBeInstanceOf(Base44FunctionError);
  });
});
