import { ROTEIRO_SYSTEM_PROMPT } from "./roteiro-system-prompt.js";

const MAX_PROMPT = 80_000;
const MAX_MESSAGES = 50;
const TIMEOUT_MS = 25_000;
const STRUCTURED_SCHEMAS: Record<string, object> = {
  organizar_briefing: { type: "object", additionalProperties: false, properties: { tipo_demanda: { type: "string" }, objetivo: { type: "string" }, mensagem_principal: { type: "string" }, publico_alvo: { type: "string" }, oferta: { type: "string" }, prazo: { type: "string" }, formato_peca: { type: "string" }, materiais: { type: "string" }, referencias: { type: "string" }, cta_sugerido: { type: "string" }, observacoes: { type: "string" }, tarefas_sugeridas: { type: "string" } }, required: ["tipo_demanda", "objetivo", "mensagem_principal", "publico_alvo", "oferta", "prazo", "formato_peca", "materiais", "referencias", "cta_sugerido", "observacoes", "tarefas_sugeridas"] },
  revisar_tarefa: { type: "object", additionalProperties: false, properties: { resumo: { type: "string" }, pontos_claros: { type: "array", items: { type: "string" } }, pontos_faltando: { type: "array", items: { type: "string" } }, descricao_melhorada: { type: "string" }, checklist_execucao: { type: "string" }, prioridade_sugerida: { type: "string", enum: ["baixa", "normal", "alta", "urgente"] }, nota_clareza: { type: "number" } }, required: ["resumo", "pontos_claros", "pontos_faltando", "descricao_melhorada", "checklist_execucao", "prioridade_sugerida", "nota_clareza"] },
  gerar_conteudo: { type: "object", additionalProperties: false, properties: { ideia_central: { type: "string" }, gancho: { type: "string" }, roteiro_takes: { type: "string" }, texto_na_tela: { type: "string" }, legenda: { type: "string" }, cta: { type: "string" }, hashtags: { type: "string" }, sugestao_capa: { type: "string" }, direcao_visual: { type: "string" }, checklist_producao: { type: "string" } }, required: ["ideia_central", "gancho", "roteiro_takes", "texto_na_tela", "legenda", "cta", "hashtags", "sugestao_capa", "direcao_visual", "checklist_producao"] },
};
const BASE44_OPS = new Set(["central_operacional", "gerar_proposta", "organizar_briefing", "revisar_tarefa", "gerar_conteudo", "resumo_dia"]);
const OPENAI_OPS = new Set(["gerar_roteiro", "reescrever_roteiro"]);

function error(status: number, message: string) { return Response.json({ error: message }, { status }); }
function sanitizedError(error: unknown) {
  const status = (error as { status?: number })?.status;
  if (status === 401) return [401, "Sua sessão expirou. Entre novamente."] as const;
  if (status === 429) return [429, "O limite da API da OpenAI foi atingido."] as const;
  if (status === 504 || (error as Error)?.name === "AbortError") return [504, "A solicitação demorou mais que o esperado."] as const;
  return [503, "A IA da Base44 está temporariamente indisponível."] as const;
}
export type NextosAIDependencies = {
  createClient: (request: Request) => any;
  fetch?: typeof fetch;
  envGet?: (name: string) => string | undefined;
  setTimeout?: (callback: () => void, milliseconds: number) => unknown;
  clearTimeout?: (timer: unknown) => void;
};
async function openAI(messages: unknown[], deps: NextosAIDependencies) {
  const envGet = deps.envGet || Deno.env.get;
  const key = envGet("OPENAI_API_KEY");
  if (!key) throw Object.assign(new Error("missing key"), { code: "MISSING_KEY" });
  const controller = new AbortController();
  const timer = (deps.setTimeout || setTimeout)(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await (deps.fetch || fetch)("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, signal: controller.signal, body: JSON.stringify({ model: envGet("OPENAI_ROTEIRO_MODEL") || "gpt-5.5", messages, max_tokens: 16_000 }) });
    if (!response.ok) throw Object.assign(new Error("OpenAI failed"), { status: response.status });
    const data = await response.json(); return data?.choices?.[0]?.message?.content;
  } finally {
    if (deps.clearTimeout) deps.clearTimeout(timer);
    else clearTimeout(timer as ReturnType<typeof setTimeout>);
  }
}

export async function handleRequest(req: Request, deps: NextosAIDependencies): Promise<Response> {
  const base44 = deps.createClient(req);
  const envGet = deps.envGet || Deno.env.get;
  try {
    const user = await base44.auth.me(); if (!user) return error(401, "Sua sessão expirou. Entre novamente.");
    const body = await req.json().catch(() => null); const operation = body?.operation;
    if (operation === "health") return Response.json({ function_available: true, base44_ai_available: true, openai_configured: Boolean(envGet("OPENAI_API_KEY")), transcription_configured: Boolean(envGet("OPENAI_API_KEY")), authenticated: true });
    if (!BASE44_OPS.has(operation) && !OPENAI_OPS.has(operation)) return error(400, "Operação não permitida.");
    if (OPENAI_OPS.has(operation)) {
      const messages = body?.messages;
      if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES || !messages.every((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string" && m.content.length <= 16_000)) return error(400, "Payload inválido para roteiros.");
      if (!envGet("OPENAI_API_KEY")) return error(503, "A chave da OpenAI ainda não foi configurada para roteiros.");
      const content = await openAI([{ role: "system", content: ROTEIRO_SYSTEM_PROMPT }, ...messages], deps);
      if (!content || typeof content !== "string") return error(503, "A IA da Base44 está temporariamente indisponível.");
      return Response.json({ content });
    }
    if (typeof body?.prompt !== "string" || !body.prompt.trim() || body.prompt.length > MAX_PROMPT) return error(400, "Payload inválido para esta operação.");
    const schema = STRUCTURED_SCHEMAS[operation];
    const result = await base44.integrations.Core.InvokeLLM({ prompt: body.prompt, ...(schema ? { response_json_schema: schema } : {}) });
    return Response.json(schema ? { data: result } : { content: result });
  } catch (caught) {
    if ((caught as { code?: string })?.code === "MISSING_KEY") return error(503, "A chave da OpenAI ainda não foi configurada para roteiros.");
    const [status, message] = sanitizedError(caught); return error(status, message);
  } finally { base44.cleanup?.(); }
}
