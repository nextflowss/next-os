import assert from "node:assert/strict";
import test from "node:test";
import { executeGateway, openAiCompletion } from "./handler.js";

const env = {
  OPENAI_API_KEY: "test-key", NEXTOS_BASE44_APP_ID: "app-test", NEXTOS_ALLOWED_ORIGINS: "https://next.example",
};
const headers = { origin: "https://next.example", authorization: "Bearer valid-token" };
const validUser = async (token) => token === "valid-token" ? { id: "user-test" } : null;
const textCompletion = async (request) => {
  assert.equal(request.model, "gpt-5.5");
  return "Resposta textual";
};

test("health não executa IA", async () => {
  const result = await executeGateway({ method: "GET", env, validateUser: validUser, complete: textCompletion });
  assert.equal(result.status, 200);
  assert.equal(result.payload.status, "ok");
});

test("rejeita autenticação ausente, inválida e origem não autorizada", async () => {
  const absent = await executeGateway({ method: "POST", headers: { origin: headers.origin }, body: { operation: "central-ia", prompt: "oi" }, env, validateUser: validUser, complete: textCompletion });
  const invalid = await executeGateway({ method: "POST", headers: { ...headers, authorization: "Bearer invalid" }, body: { operation: "central-ia", prompt: "oi" }, env, validateUser: validUser, complete: textCompletion });
  const badOrigin = await executeGateway({ method: "POST", headers: { ...headers, origin: "https://evil.example" }, body: { operation: "central-ia", prompt: "oi" }, env, validateUser: validUser, complete: textCompletion });
  assert.equal(absent.status, 401);
  assert.equal(invalid.status, 401);
  assert.equal(badOrigin.status, 403);
});

test("rejeita operação não permitida e payload excessivo", async () => {
  const forbidden = await executeGateway({ method: "POST", headers, body: { operation: "admin", prompt: "oi" }, env, validateUser: validUser, complete: textCompletion });
  const oversized = await executeGateway({ method: "POST", headers, body: { operation: "central-ia", prompt: "x".repeat(100_000) }, env, validateUser: validUser, complete: textCompletion });
  assert.equal(forbidden.status, 400);
  assert.equal(oversized.status, 413);
});

test("retorna texto, três contratos estruturados e geração/reescrita de roteiro", async () => {
  const structured = {
    "organizar-briefing": JSON.stringify({ tipo_demanda: "", objetivo: "", mensagem_principal: "", publico_alvo: "", oferta: "", prazo: "", formato_peca: "", materiais: "", referencias: "", cta_sugerido: "", observacoes: "", tarefas_sugeridas: "" }),
    "revisar-tarefa": JSON.stringify({ resumo: "ok", pontos_claros: [], pontos_faltando: [], descricao_melhorada: "ok", checklist_execucao: "ok", prioridade_sugerida: "normal", nota_clareza: 8 }),
    "gerar-conteudo-peca": JSON.stringify({ ideia_central: "", gancho: "", roteiro_takes: "", texto_na_tela: "", legenda: "", cta: "", hashtags: "", sugestao_capa: "", direcao_visual: "", checklist_producao: "" }),
  };
  for (const operation of ["central-ia", "organizar-briefing", "revisar-tarefa", "gerar-conteudo-peca", "roteiros"]) {
    const body = operation === "roteiros" ? { operation, messages: [{ role: "user", content: "Gere um roteiro" }] } : { operation, prompt: "teste" };
    const result = await executeGateway({ method: "POST", headers, body, env, validateUser: validUser, complete: async () => structured[operation] || "texto" });
    assert.equal(result.status, 200);
    if (structured[operation]) assert.ok(result.payload.data);
  }
  const rewrite = await executeGateway({
    method: "POST", headers, env, validateUser: validUser, complete: async (request) => {
      assert.equal(request.messages.at(-1).role, "user");
      assert.match(request.messages.at(-1).content, /REPROVADO/);
      return "Roteiro reescrito";
    },
    body: { operation: "roteiros", messages: [{ role: "user", content: "Gere um roteiro" }, { role: "assistant", content: "Roteiro fraco" }, { role: "user", content: "REPROVADO. Reescreva." }] },
  });
  assert.equal(rewrite.status, 200);
  assert.equal(rewrite.payload.content, "Roteiro reescrito");
});

test("sanitiza timeout e erro da OpenAI", async () => {
  const timeout = await executeGateway({ method: "POST", headers, body: { operation: "central-ia", prompt: "teste" }, env, validateUser: validUser, complete: async () => { throw new DOMException("timeout", "AbortError"); } });
  assert.equal(timeout.status, 502);
  assert.equal(timeout.payload.error, "Serviço de IA indisponível. Tente novamente.");
  const content = await openAiCompletion({ model: "gpt-5.5", messages: [] }, env, async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: "mock OpenAI" } }] }) }));
  assert.equal(content, "mock OpenAI");
});
