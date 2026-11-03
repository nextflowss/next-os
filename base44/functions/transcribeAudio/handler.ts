import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";

const ALLOWED = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
  "audio/flac",
  "audio/x-m4a",
  "audio/m4a",
]);
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 25_000;

export type TranscribeAudioDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  setTimeout?: (callback: () => void, milliseconds: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: TranscribeAudioDependencies = {
  createClient: createClientFromRequest,
};

function error(status: number, message: string, code?: string) {
  return Response.json({ error: message, ...(code ? { code } : {}) }, { status });
}

type SafeOpenAIError = {
  status: number;
  message: string;
  code: string;
  requestId?: string;
};

function classifyOpenAIError(response: Response, body: unknown): SafeOpenAIError {
  const providerError = body && typeof body === "object"
    ? (body as { error?: { code?: unknown; type?: unknown; message?: unknown } }).error
    : undefined;
  const providerCode = String(providerError?.code || providerError?.type || "").toLowerCase();
  const providerMessage = String(providerError?.message || "").toLowerCase();
  const requestId = response.headers.get("x-request-id") || undefined;

  if (providerCode === "insufficient_quota" || providerMessage.includes("insufficient_quota")) {
    return {
      status: 429,
      message: "A conta da API OpenAI está sem saldo ou limite de faturamento.",
      code: "OPENAI_INSUFFICIENT_QUOTA",
      requestId,
    };
  }

  if (providerCode === "rate_limit_exceeded" || response.status === 429) {
    return {
      status: 429,
      message: "Muitas solicitações foram enviadas. Aguarde e tente novamente.",
      code: "OPENAI_RATE_LIMIT_EXCEEDED",
      requestId,
    };
  }

  const modelUnavailable = ["model_not_found", "model_not_available", "permission_denied"].includes(providerCode)
    || (providerMessage.includes("model") && ["access", "permission", "not found", "does not exist", "not available"].some((signal) => providerMessage.includes(signal)));
  if (modelUnavailable) {
    return {
      status: 403,
      message: "O modelo de transcrição não está disponível para este projeto.",
      code: "OPENAI_TRANSCRIPTION_MODEL_UNAVAILABLE",
      requestId,
    };
  }

  return {
    status: 503,
    message: "Não foi possível transcrever este áudio.",
    code: "OPENAI_TRANSCRIPTION_FAILED",
    requestId,
  };
}

async function readResponseBody(response: Response): Promise<unknown> {
  const raw = await response.text().catch(() => "");
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function logOpenAIError(dependencies: TranscribeAudioDependencies, failure: SafeOpenAIError) {
  const event = {
    function: "transcribeAudio",
    status: failure.status,
    code: failure.code,
    ...(failure.requestId ? { request_id: failure.requestId } : {}),
  };
  if (dependencies.log) dependencies.log(event);
  else console.error("[transcribeAudio] OpenAI request failed", event);
}

export async function handleRequest(
  request: Request,
  dependencies: TranscribeAudioDependencies = defaultDependencies,
): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const envGet = dependencies.envGet || Deno.env.get;
  let openAIStarted = false;

  try {
    const user = await base44.auth.me();
    if (!user) return error(401, "Sua sessão expirou. Entre novamente.");

    const form = await request.formData();
    const internalProfileId = String(form.get("internal_profile_id") || "").trim();
    const internalEmpresaId = String(form.get("internal_empresa_id") || "").trim();
    let profile: any = null;

    if (internalProfileId || internalEmpresaId) {
      if (String(user.role || "").toLowerCase() !== "admin" || !internalProfileId || !internalEmpresaId) {
        return error(403, "Acesso negado.", "FORBIDDEN");
      }
      const delegated = await base44.asServiceRole.entities.UsuarioAcesso.get(internalProfileId).catch(() => null);
      if (
        !delegated
        || delegated.arquivado === true
        || delegated.status !== "ativo"
        || String(delegated.empresa_id || "") !== internalEmpresaId
      ) {
        return error(403, "Acesso negado.", "FORBIDDEN");
      }
      profile = delegated;
    } else {
      const access = await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(form.get("empresaId") || "") });
      if (!access.allowed || !access.rawProfile) return error(403, "Acesso negado.", "FORBIDDEN");
      profile = access.rawProfile;
    }

    if (!canPerform(profile, "use_ai", "CentralIA") && !canPerform(profile, "use_ai", "PecaConteudo")) {
      return error(403, "Acesso negado.", "FORBIDDEN");
    }

    const audio = form.get("audio");
    const audioMime = audio instanceof File ? String(audio.type || "").split(";")[0].trim().toLowerCase() : "";
    if (
      !(audio instanceof File) ||
      !ALLOWED.has(audioMime) ||
      audio.size === 0 ||
      audio.size > MAX_BYTES
    ) {
      return error(400, "Arquivo de áudio inválido ou maior que o limite permitido.");
    }

    const key = envGet("OPENAI_API_KEY");
    if (!key) {
      return error(503, "A chave da OpenAI ainda não foi configurada para transcrição.", "OPENAI_NOT_CONFIGURED");
    }

    const normalizedAudio = audio.type === audioMime
      ? audio
      : new File([await audio.arrayBuffer()], audio.name || "audio.ogg", { type: audioMime });
    const body = new FormData();
    body.append("file", normalizedAudio, normalizedAudio.name || "audio.webm");
    body.append("model", envGet("OPENAI_TRANSCRIPTION_MODEL") || "gpt-4o-mini-transcribe");

    const controller = new AbortController();
    const timer = (dependencies.setTimeout || setTimeout)(() => controller.abort(), TIMEOUT_MS);
    try {
      openAIStarted = true;
      const response = await (dependencies.fetch || fetch)(
        "https://api.openai.com/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { authorization: `Bearer ${key}` },
          body,
          signal: controller.signal,
        },
      );
      const data = await readResponseBody(response);
      if (!response.ok) {
        const failure = classifyOpenAIError(response, data);
        logOpenAIError(dependencies, failure);
        return error(failure.status, failure.message, failure.code);
      }

      const text = data && typeof data === "object" ? (data as { text?: unknown }).text : "";
      return Response.json({ text: typeof text === "string" ? text : "" });
    } finally {
      if (dependencies.clearTimeout) dependencies.clearTimeout(timer);
      else clearTimeout(timer as ReturnType<typeof setTimeout>);
    }
  } catch (caught) {
    const timedOut = (caught as Error)?.name === "AbortError";
    const failure: SafeOpenAIError = timedOut
      ? { status: 503, message: "A solicitação demorou mais que o esperado.", code: "OPENAI_TIMEOUT" }
      : { status: 503, message: "Não foi possível transcrever este áudio.", code: "OPENAI_TRANSCRIPTION_FAILED" };
    if (openAIStarted) logOpenAIError(dependencies, failure);
    return error(failure.status, failure.message, failure.code);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request): Promise<Response> {
  return handleRequest(request);
}
