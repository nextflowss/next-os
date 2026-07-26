import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

const ALLOWED = new Set(["audio/webm", "audio/mp4", "audio/mpeg", "audio/mp3", "audio/wav", "audio/ogg", "audio/flac", "audio/x-m4a", "audio/m4a"]);
const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 25_000;

Deno.serve(async (req) => {
  const base44 = createClientFromRequest(req);
  try {
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: "Sua sessão expirou. Entre novamente." }, { status: 401 });
    const form = await req.formData(); const audio = form.get("audio");
    if (!(audio instanceof File) || !ALLOWED.has(audio.type) || audio.size === 0 || audio.size > MAX_BYTES) return Response.json({ error: "Arquivo de áudio inválido ou maior que o limite permitido." }, { status: 400 });
    const key = Deno.env.get("OPENAI_API_KEY");
    if (!key) return Response.json({ error: "A chave da OpenAI ainda não foi configurada para roteiros." }, { status: 503 });
    const body = new FormData(); body.append("file", audio, audio.name || "audio.webm"); body.append("model", Deno.env.get("OPENAI_TRANSCRIPTION_MODEL") || "gpt-4o-mini-transcribe");
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { authorization: `Bearer ${key}` }, body, signal: controller.signal });
      if (!response.ok) return Response.json({ error: response.status === 429 ? "O limite da API da OpenAI foi atingido." : "Não foi possível transcrever este áudio." }, { status: response.status === 429 ? 429 : 503 });
      const data = await response.json(); return Response.json({ text: typeof data?.text === "string" ? data.text : "" });
    } finally { clearTimeout(timer); }
  } catch (error) {
    return Response.json({ error: (error as Error)?.name === "AbortError" ? "A solicitação demorou mais que o esperado." : "Não foi possível transcrever este áudio." }, { status: 503 });
  } finally { base44.cleanup?.(); }
});
