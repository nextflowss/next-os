import {
  handleRequest,
  type TranscribeAudioDependencies,
} from "../../base44/functions/transcribeAudio/handler.ts";
import { withAccessEntities } from "./access-fixtures.ts";

const MAX_BYTES = 12 * 1024 * 1024;

function assert(condition: unknown, message = "Assertion failed"): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message?: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(message || `Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
  }
}

function client(options: { user?: unknown; cleanup?: () => void } = {}) {
  const user = options.user === undefined
    ? { id: "user-1", email: "user@next.test", role: "admin" }
    : options.user;
  return {
    auth: { me: async () => user },
    asServiceRole: { entities: withAccessEntities({}, user) },
    cleanup: options.cleanup || (() => undefined),
  };
}

function dependencies(overrides: Partial<TranscribeAudioDependencies> = {}): TranscribeAudioDependencies {
  return {
    createClient: () => client(),
    envGet: (name) => name === "OPENAI_API_KEY" ? "test-secret" : undefined,
    fetch: async () => new Response(JSON.stringify({ text: "transcrição mockada" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
    log: () => undefined,
    ...overrides,
  };
}

function audioRequest(type: string, content: BlobPart = "áudio", name = "audio") {
  const form = new FormData();
  form.append("audio", new File([content], name, { type }));
  return new Request("http://nextos.test/transcribeAudio", { method: "POST", body: form });
}

async function result(response: Response) {
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

Deno.test("rejeita usuário não autenticado", async () => {
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({ createClient: () => client({ user: null }) }),
  ));

  assertEquals(response.status, 401);
  assertEquals(response.body.error, "Sua sessão expirou. Entre novamente.");
});

Deno.test("rejeita ausência de arquivo", async () => {
  const form = new FormData();
  form.append("campo", "sem áudio");
  const response = await result(await handleRequest(
    new Request("http://nextos.test/transcribeAudio", { method: "POST", body: form }),
    dependencies(),
  ));

  assertEquals(response.status, 400);
  assertEquals(response.body.error, "Arquivo de áudio inválido ou maior que o limite permitido.");
});

Deno.test("aceita audio/mp4", async () => {
  const response = await result(await handleRequest(audioRequest("audio/mp4", "m4a", "gravacao.m4a"), dependencies()));

  assertEquals(response.status, 200);
  assertEquals(response.body.text, "transcrição mockada");
});

Deno.test("aceita audio/webm", async () => {
  const response = await result(await handleRequest(audioRequest("audio/webm", "webm", "gravacao.webm"), dependencies()));

  assertEquals(response.status, 200);
});

Deno.test("aceita audio/ogg", async () => {
  const response = await result(await handleRequest(audioRequest("audio/ogg", "ogg", "gravacao.ogg"), dependencies()));

  assertEquals(response.status, 200);
});

Deno.test("aceita audio/ogg do WhatsApp com codecs=opus", async () => {
  let submitted: FormData | undefined;
  const response = await result(await handleRequest(
    audioRequest("audio/ogg; codecs=opus", "ogg-opus", "whatsapp.ogg"),
    dependencies({
      fetch: async (_input, init) => {
        submitted = init?.body as FormData;
        return new Response(JSON.stringify({ text: "Nex, teste de áudio." }));
      },
    }),
  ));

  assertEquals(response.status, 200);
  const sentFile = submitted?.get("file");
  if (!(sentFile instanceof File)) throw new Error("arquivo normalizado não enviado");
  assertEquals(sentFile.type, "audio/ogg");
});

Deno.test("aceita os demais MIME já permitidos", async () => {
  const mimeTypes = ["audio/mpeg", "audio/mp3", "audio/wav", "audio/flac", "audio/x-m4a", "audio/m4a"];

  for (const mimeType of mimeTypes) {
    const response = await result(await handleRequest(audioRequest(mimeType, "audio", `gravacao-${mimeType.split("/")[1]}`), dependencies()));
    assertEquals(response.status, 200, `MIME permitido rejeitado: ${mimeType}`);
  }
});

Deno.test("rejeita MIME inválido", async () => {
  let fetchCalls = 0;
  const response = await result(await handleRequest(
    audioRequest("video/mp4", "vídeo", "video.mp4"),
    dependencies({ fetch: async () => {
      fetchCalls += 1;
      return new Response();
    } }),
  ));

  assertEquals(response.status, 400);
  assertEquals(response.body.error, "Arquivo de áudio inválido ou maior que o limite permitido.");
  assertEquals(fetchCalls, 0);
});

Deno.test("rejeita arquivo vazio", async () => {
  const response = await result(await handleRequest(audioRequest("audio/webm", ""), dependencies()));

  assertEquals(response.status, 400);
  assertEquals(response.body.error, "Arquivo de áudio inválido ou maior que o limite permitido.");
});

Deno.test("rejeita arquivo acima de 12 MB", async () => {
  const content = new Uint8Array(MAX_BYTES + 1);
  const response = await result(await handleRequest(audioRequest("audio/mp4", content), dependencies()));

  assertEquals(response.status, 400);
  assertEquals(response.body.error, "Arquivo de áudio inválido ou maior que o limite permitido.");
});

Deno.test("informa OPENAI_API_KEY ausente", async () => {
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({ envGet: () => undefined }),
  ));

  assertEquals(response.status, 503);
  assertEquals(response.body.error, "A chave da OpenAI ainda não foi configurada para transcrição.");
  assertEquals(response.body.code, "OPENAI_NOT_CONFIGURED");
});

Deno.test("envia transcrição mockada com modelo controlado pelo backend", async () => {
  let endpoint = "";
  let authorization = "";
  let submitted: FormData | undefined;
  const response = await result(await handleRequest(
    audioRequest("audio/mpeg", "mp3", "gravacao.mp3"),
    dependencies({
      envGet: (name) => name === "OPENAI_API_KEY" ? "test-secret" :
        name === "OPENAI_TRANSCRIPTION_MODEL" ? "modelo-transcricao-backend" : undefined,
      fetch: async (input, init) => {
        endpoint = String(input);
        authorization = new Headers(init?.headers).get("authorization") || "";
        submitted = init?.body as FormData;
        return new Response(JSON.stringify({ text: "texto final" }));
      },
    }),
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.text, "texto final");
  assertEquals(endpoint, "https://api.openai.com/v1/audio/transcriptions");
  assertEquals(authorization, "Bearer test-secret");
  assertEquals(submitted?.get("model"), "modelo-transcricao-backend");
  const submittedFile = submitted?.get("file");
  assert(submittedFile instanceof File);
  assertEquals(submittedFile.name, "gravacao.mp3");
});

Deno.test("sanitiza timeout", async () => {
  let configuredTimeout = 0;
  let clearedTimer: unknown;
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({
      setTimeout: (callback, milliseconds) => {
        configuredTimeout = milliseconds;
        queueMicrotask(callback);
        return 9;
      },
      clearTimeout: (timer) => { clearedTimer = timer; },
      fetch: async (_input, init) => await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal as AbortSignal;
        signal.addEventListener("abort", () =>
          reject(new DOMException("detalhe interno", "AbortError")), { once: true });
      }),
    }),
  ));

  assertEquals(response.status, 503);
  assertEquals(response.body.error, "A solicitação demorou mais que o esperado.");
  assert(!JSON.stringify(response.body).includes("detalhe interno"));
  assertEquals(configuredTimeout, 25_000);
  assertEquals(clearedTimer, 9);
});

Deno.test("sanitiza erro do provedor", async () => {
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({ fetch: async () => new Response("chave-interna", { status: 500 }) }),
  ));

  assertEquals(response.status, 503);
  assertEquals(response.body.error, "Não foi possível transcrever este áudio.");
  assert(!JSON.stringify(response.body).includes("chave-interna"));
  assert(!JSON.stringify(response.body).includes("test-secret"));
});

Deno.test("distingue 429 por saldo ou faturamento sem expor o corpo da OpenAI", async () => {
  const logs: Array<Record<string, unknown>> = [];
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({
      log: (event) => logs.push(event),
      fetch: async () => new Response(JSON.stringify({
        error: { code: "insufficient_quota", message: "billing detalhe-interno" },
      }), { status: 429, headers: { "x-request-id": "req_audio_quota" } }),
    }),
  ));

  assertEquals(response.status, 429);
  assertEquals(response.body.error, "A conta da API OpenAI está sem saldo ou limite de faturamento.");
  assertEquals(response.body.code, "OPENAI_INSUFFICIENT_QUOTA");
  assertEquals(logs, [{ function: "transcribeAudio", status: 429, code: "OPENAI_INSUFFICIENT_QUOTA", request_id: "req_audio_quota" }]);
  assert(!JSON.stringify(response.body).includes("detalhe-interno"));
});

Deno.test("distingue 429 por excesso de solicitações", async () => {
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({ fetch: async () => new Response(JSON.stringify({
      error: { code: "rate_limit_exceeded", message: "limite interno" },
    }), { status: 429 }) }),
  ));

  assertEquals(response.status, 429);
  assertEquals(response.body.error, "Muitas solicitações foram enviadas. Aguarde e tente novamente.");
  assertEquals(response.body.code, "OPENAI_RATE_LIMIT_EXCEEDED");
});

Deno.test("distingue modelo de transcrição indisponível", async () => {
  const response = await result(await handleRequest(
    audioRequest("audio/mp4"),
    dependencies({ fetch: async () => new Response(JSON.stringify({
      error: { code: "model_not_found", message: "projeto sem acesso ao modelo interno" },
    }), { status: 404 }) }),
  ));

  assertEquals(response.status, 403);
  assertEquals(response.body.error, "O modelo de transcrição não está disponível para este projeto.");
  assertEquals(response.body.code, "OPENAI_TRANSCRIPTION_MODEL_UNAVAILABLE");
  assert(!JSON.stringify(response.body).includes("modelo interno"));
});

Deno.test("não persiste áudio nem cria EventoSistema", async () => {
  let entityAccesses = 0;
  let cleanupCalls = 0;
  const base44 = {
    auth: { me: async () => ({ id: "user-1", email: "user@next.test", role: "admin" }) },
    asServiceRole: { entities: withAccessEntities({}, { id: "user-1", email: "user@next.test", role: "admin" }) },
    entities: new Proxy({}, { get: () => {
      entityAccesses += 1;
      throw new Error("persistência não permitida");
    } }),
    cleanup: () => { cleanupCalls += 1; },
  };
  const response = await result(await handleRequest(
    audioRequest("audio/ogg"),
    dependencies({ createClient: () => base44 }),
  ));

  assertEquals(response.status, 200);
  assertEquals(entityAccesses, 0);
  assertEquals(cleanupCalls, 1);
});

Deno.test("permite transcrição interna apenas para perfil ativo do tenant informado", async () => {
  const delegatedUser = { id: "automation-admin", email: "system@next.test", role: "admin" };
  const entities = withAccessEntities({}, delegatedUser, "admin", {
    id: "access-delegated",
    empresa_id: "empresa-teste",
    user_id: "user-target",
    email_normalizado: "target@next.test",
    status: "ativo",
    papel: "admin",
  });
  const form = new FormData();
  form.append("audio", new File(["audio"], "comando.ogg", { type: "audio/ogg" }));
  form.append("internal_profile_id", "access-delegated");
  form.append("internal_empresa_id", "empresa-teste");
  const response = await result(await handleRequest(
    new Request("http://nextos.test/transcribeAudio", { method: "POST", body: form }),
    dependencies({
      createClient: () => ({
        auth: { me: async () => delegatedUser },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
    }),
  ));

  assertEquals(response.status, 200);
  assertEquals(response.body.text, "transcrição mockada");
});

Deno.test("bloqueia delegação interna quando empresa não corresponde ao perfil", async () => {
  const delegatedUser = { id: "automation-admin", email: "system@next.test", role: "admin" };
  const entities = withAccessEntities({}, delegatedUser, "admin", {
    id: "access-delegated",
    empresa_id: "empresa-teste",
    user_id: "user-target",
    email_normalizado: "target@next.test",
    status: "ativo",
    papel: "admin",
  });
  const form = new FormData();
  form.append("audio", new File(["audio"], "comando.ogg", { type: "audio/ogg" }));
  form.append("internal_profile_id", "access-delegated");
  form.append("internal_empresa_id", "empresa-outra");
  const response = await result(await handleRequest(
    new Request("http://nextos.test/transcribeAudio", { method: "POST", body: form }),
    dependencies({
      createClient: () => ({
        auth: { me: async () => delegatedUser },
        asServiceRole: { entities },
        cleanup: () => undefined,
      }),
    }),
  ));

  assertEquals(response.status, 403);
  assertEquals(response.body.code, "FORBIDDEN");
});
