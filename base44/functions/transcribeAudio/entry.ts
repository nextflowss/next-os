import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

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
};

const defaultDependencies: TranscribeAudioDependencies = {
  createClient: createClientFromRequest,
};

function error(status: number, message: string) {
  return Response.json({ error: message }, { status });
}

export async function handleRequest(
  request: Request,
  dependencies: TranscribeAudioDependencies = defaultDependencies,
): Promise<Response> {
  const base44 = dependencies.createClient(request);
  const envGet = dependencies.envGet || Deno.env.get;

  try {
    const user = await base44.auth.me();
    if (!user) return error(401, "Sua sessão expirou. Entre novamente.");

    const form = await request.formData();
    const audio = form.get("audio");
    if (
      !(audio instanceof File) ||
      !ALLOWED.has(audio.type) ||
      audio.size === 0 ||
      audio.size > MAX_BYTES
    ) {
      return error(400, "Arquivo de áudio inválido ou maior que o limite permitido.");
    }

    const key = envGet("OPENAI_API_KEY");
    if (!key) {
      return error(503, "A chave da OpenAI ainda não foi configurada para roteiros.");
    }

    const body = new FormData();
    body.append("file", audio, audio.name || "audio.webm");
    body.append("model", envGet("OPENAI_TRANSCRIPTION_MODEL") || "gpt-4o-mini-transcribe");

    const controller = new AbortController();
    const timer = (dependencies.setTimeout || setTimeout)(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await (dependencies.fetch || fetch)(
        "https://api.openai.com/v1/audio/transcriptions",
        {
          method: "POST",
          headers: { authorization: `Bearer ${key}` },
          body,
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        return error(
          response.status === 429 ? 429 : 503,
          response.status === 429
            ? "O limite da API da OpenAI foi atingido."
            : "Não foi possível transcrever este áudio.",
        );
      }

      const data = await response.json();
      return Response.json({ text: typeof data?.text === "string" ? data.text : "" });
    } finally {
      if (dependencies.clearTimeout) dependencies.clearTimeout(timer);
      else clearTimeout(timer as ReturnType<typeof setTimeout>);
    }
  } catch (caught) {
    return error(
      503,
      (caught as Error)?.name === "AbortError"
        ? "A solicitação demorou mais que o esperado."
        : "Não foi possível transcrever este áudio.",
    );
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request): Promise<Response> {
  return handleRequest(request);
}
