import { ROTEIRO_SYSTEM_PROMPT } from "./roteiro-system-prompt.js";

const MAX_PAYLOAD_BYTES = 96 * 1024;
const REQUEST_TIMEOUT_MS = 25_000;

const STRUCTURED_SCHEMAS = {
  "organizar-briefing": {
    type: "object",
    additionalProperties: false,
    properties: {
      tipo_demanda: { type: "string" }, objetivo: { type: "string" }, mensagem_principal: { type: "string" },
      publico_alvo: { type: "string" }, oferta: { type: "string" }, prazo: { type: "string" },
      formato_peca: { type: "string" }, materiais: { type: "string" }, referencias: { type: "string" },
      cta_sugerido: { type: "string" }, observacoes: { type: "string" }, tarefas_sugeridas: { type: "string" },
    },
    required: ["tipo_demanda", "objetivo", "mensagem_principal", "publico_alvo", "oferta", "prazo", "formato_peca", "materiais", "referencias", "cta_sugerido", "observacoes", "tarefas_sugeridas"],
  },
  "revisar-tarefa": {
    type: "object",
    additionalProperties: false,
    properties: {
      resumo: { type: "string" }, pontos_claros: { type: "array", items: { type: "string" } },
      pontos_faltando: { type: "array", items: { type: "string" } }, descricao_melhorada: { type: "string" },
      checklist_execucao: { type: "string" }, prioridade_sugerida: { type: "string", enum: ["baixa", "normal", "alta", "urgente"] },
      nota_clareza: { type: "number" },
    },
    required: ["resumo", "pontos_claros", "pontos_faltando", "descricao_melhorada", "checklist_execucao", "prioridade_sugerida", "nota_clareza"],
  },
  "gerar-conteudo-peca": {
    type: "object",
    additionalProperties: false,
    properties: {
      ideia_central: { type: "string" }, gancho: { type: "string" }, roteiro_takes: { type: "string" },
      texto_na_tela: { type: "string" }, legenda: { type: "string" }, cta: { type: "string" },
      hashtags: { type: "string" }, sugestao_capa: { type: "string" }, direcao_visual: { type: "string" },
      checklist_producao: { type: "string" },
    },
    required: ["ideia_central", "gancho", "roteiro_takes", "texto_na_tela", "legenda", "cta", "hashtags", "sugestao_capa", "direcao_visual", "checklist_producao"],
  },
};

const TEXT_OPERATIONS = new Set(["central-ia", "propostas-ia", "resumo-dia", "roteiros"]);
export const ALLOWED_OPERATIONS = new Set([...TEXT_OPERATIONS, ...Object.keys(STRUCTURED_SCHEMAS)]);

function json(status, payload, headers = {}) {
  return { status, headers: { "content-type": "application/json; charset=utf-8", ...headers }, payload };
}

function originHeaders(origin, env) {
  const allowed = String(env.NEXTOS_ALLOWED_ORIGINS || "").split(",").map((value) => value.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return null;
  return { "access-control-allow-origin": origin, "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "POST, OPTIONS", vary: "Origin" };
}

function parseBearerToken(headers) {
  const value = headers.authorization || headers.Authorization;
  const match = typeof value === "string" && /^Bearer ([^\s]+)$/.exec(value);
  return match?.[1] || null;
}

function operationMessages(operation, payload) {
  if (operation === "roteiros") {
    if (!Array.isArray(payload.messages) || payload.messages.length === 0 || payload.messages.length > 50) return null;
    const valid = payload.messages.every((message) => (
      message && ["user", "assistant"].includes(message.role) && typeof message.content === "string" && message.content.length <= 16_000
    ));
    return valid ? [{ role: "system", content: ROTEIRO_SYSTEM_PROMPT }, ...payload.messages] : null;
  }
  return typeof payload.prompt === "string" && payload.prompt.trim() && payload.prompt.length <= 80_000
    ? [{ role: "user", content: payload.prompt }]
    : null;
}

function completionRequest(operation, messages, env) {
  const schema = STRUCTURED_SCHEMAS[operation];
  const body = {
    model: env.NEXTOS_OPENAI_MODEL || "gpt-5.5",
    messages,
    max_tokens: operation === "roteiros" ? 16_000 : 4_000,
  };
  if (schema) {
    body.response_format = {
      type: "json_schema",
      json_schema: { name: operation.replaceAll("-", "_"), strict: true, schema },
    };
  }
  return body;
}

function safeLog(event, details = {}) {
  console.info("nextos-ai-gateway", { event, ...details });
}

export async function executeGateway({ method, headers = {}, body, env = process.env, validateUser, complete }) {
  if (method === "GET") {
    return json(200, { status: "ok", ready: Boolean(env.OPENAI_API_KEY && env.NEXTOS_BASE44_APP_ID && env.NEXTOS_ALLOWED_ORIGINS) });
  }

  const cors = originHeaders(headers.origin || headers.Origin, env);
  if (method === "OPTIONS") return cors ? json(204, {}, cors) : json(403, { error: "Origem não autorizada." });
  if (method !== "POST") return json(405, { error: "Método não permitido." });
  if (!cors) return json(403, { error: "Origem não autorizada." });

  const serialized = JSON.stringify(body ?? {});
  if (Buffer.byteLength(serialized, "utf8") > MAX_PAYLOAD_BYTES) return json(413, { error: "Payload excede o limite permitido." }, cors);

  const token = parseBearerToken(headers);
  if (!token) return json(401, { error: "Autenticação obrigatória." }, cors);
  if (!env.OPENAI_API_KEY || !env.NEXTOS_BASE44_APP_ID) return json(503, { error: "Serviço de IA indisponível." }, cors);

  let user;
  try {
    user = await validateUser(token);
  } catch {
    return json(401, { error: "Autenticação inválida." }, cors);
  }
  if (!user) return json(401, { error: "Autenticação inválida." }, cors);

  const operation = body?.operation;
  if (!ALLOWED_OPERATIONS.has(operation)) return json(400, { error: "Operação não permitida." }, cors);
  const messages = operationMessages(operation, body);
  if (!messages) return json(400, { error: "Payload inválido para esta operação." }, cors);

  try {
    const content = await complete(completionRequest(operation, messages, env));
    if (typeof content !== "string" || !content.trim()) throw new Error("empty completion");
    if (content.length > 120_000) throw new Error("output limit");
    if (STRUCTURED_SCHEMAS[operation]) {
      let data;
      try { data = JSON.parse(content); } catch { throw new Error("invalid structured completion"); }
      safeLog("completed", { operation, structured: true });
      return json(200, { content, data }, cors);
    }
    safeLog("completed", { operation, structured: false });
    return json(200, { content }, cors);
  } catch (error) {
    safeLog("failed", { operation, timeout: error?.name === "AbortError" });
    return json(502, { error: "Serviço de IA indisponível. Tente novamente." }, cors);
  }
}

export async function openAiCompletion(request, env = process.env, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body: JSON.stringify(request), signal: controller.signal,
    });
    if (!response.ok) throw new Error("OpenAI request failed");
    const data = await response.json();
    return data?.choices?.[0]?.message?.content || "";
  } finally {
    clearTimeout(timer);
  }
}
