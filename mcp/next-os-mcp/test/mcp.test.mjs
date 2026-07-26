import assert from "node:assert/strict";
import test from "node:test";
import { makeRuntime } from "../src/runtime.mjs";
import { handleRequest } from "../src/protocol.mjs";
import { runTool, toolDefinitions } from "../src/tools/index.mjs";
import { Base44DataClient, FixtureDataClient } from "../src/data/data-client.mjs";

const environment = { NEXTOS_MCP_ACCESS_TOKEN: "x".repeat(32) };
const runtime = makeRuntime(environment);

test("expõe as onze ferramentas de leitura previstas", () => {
  assert.equal(toolDefinitions.length, 11);
  assert.deepEqual(toolDefinitions.map((tool) => tool.name), [
    "nextos_get_system_health", "nextos_get_company_summary", "nextos_list_clients", "nextos_get_client", "nextos_list_contracts", "nextos_get_contract", "nextos_list_cycles", "nextos_list_overdue_tasks", "nextos_list_pending_content", "nextos_get_financial_summary", "nextos_get_recent_events",
  ]);
});

test("as ferramentas limitam páginas e entregam somente campos sanitizados", async () => {
  const result = await runTool("nextos_list_clients", { limit: 1 }, runtime);
  assert.equal(result.length, 1);
  assert.deepEqual(Object.keys(result[0]).sort(), ["cidade", "estado", "id", "nome_fantasia", "origem", "status", "tipo_pessoa"]);
});

test("consultas individuais não expõem registros arquivados", async () => {
  const isolated = { Cliente: [{ id: "old", nome: "Oculto", arquivado: true }] };
  const isolatedRuntime = { ...runtime, dataClient: new FixtureDataClient(isolated) };
  await assert.rejects(() => runTool("nextos_get_client", { id: "old" }, isolatedRuntime), { code: "NOT_FOUND" });
});

test("resumo financeiro é agregado", async () => {
  const result = await runTool("nextos_get_financial_summary", {}, runtime);
  assert.deepEqual(result, { record_count: 2, pending_amount: 2400, paid_amount: 0, overdue_amount: 2400, delinquent_amount: 0 });
});

test("protocolo MCP responde lista e chamada sem stack trace", async () => {
  const list = await handleRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" }, runtime);
  assert.equal(list.result.tools.length, 11);
  const call = await handleRequest({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "nextos_get_client", arguments: { id: "inexistente" } } }, runtime);
  assert.equal(call.result.isError, true);
  assert.deepEqual(call.result.structuredContent.error, { code: "NOT_FOUND", message: "Registro não encontrado." });
});

test("a configuração exige token local", () => {
  assert.throws(() => makeRuntime({}), { code: "AUTH_NOT_CONFIGURED" });
});

test("o adaptador Base44 usa token de usuário, RLS, filtro de arquivamento e paginação", async () => {
  const calls = [];
  const mockSdk = (config) => {
    calls.push({ type: "client", config });
    return { entities: {
      Cliente: {
        async filter(query, sort, limit, skip) { calls.push({ type: "filter", query, sort, limit, skip }); return [{ id: "cli_001", arquivado: false }]; },
        async get(id) { calls.push({ type: "get", id }); return id === "cli_001" ? { id, arquivado: false } : null; },
      },
    } };
  };
  const client = new Base44DataClient({ base44AppId: "app_mock", base44UserToken: "user-token-mock" }, mockSdk);
  assert.deepEqual(await client.list("Cliente", { limit: 1, offset: 2 }), [{ id: "cli_001", arquivado: false }]);
  assert.deepEqual(await client.get("Cliente", "cli_001"), { id: "cli_001", arquivado: false });
  assert.deepEqual(calls, [
    { type: "client", config: { appId: "app_mock", token: "user-token-mock", requiresAuth: false } },
    { type: "filter", query: { arquivado: false }, sort: "-created_date", limit: 1, skip: 2 },
    { type: "get", id: "cli_001" },
  ]);
});

test("modo Base44 falha fechado para configuração incompleta e respostas inválidas", async () => {
  assert.throws(() => makeRuntime({ NEXTOS_MCP_ACCESS_TOKEN: "x".repeat(32), NEXTOS_DATA_SOURCE: "base44" }), { code: "AUTH_NOT_CONFIGURED" });
  assert.throws(() => makeRuntime({ NEXTOS_MCP_ACCESS_TOKEN: "x".repeat(32), NEXTOS_DATA_SOURCE: "fixture" }), { code: "CONFIG_INVALID" });
  const client = new Base44DataClient({ base44AppId: "app_mock", base44UserToken: "user-token-mock" }, () => ({ entities: { Cliente: { async filter() { return { id: "not-an-array" }; }, async get() { return null; } } } }));
  await assert.rejects(() => client.list("Cliente", { limit: 1 }), { code: "DATA_SOURCE_UNAVAILABLE" });
});

test("timeout do adaptador Base44 falha fechado", async () => {
  const client = new Base44DataClient({ base44AppId: "app_mock", base44UserToken: "user-token-mock" }, () => ({ entities: { Cliente: { filter() { return new Promise(() => {}); }, async get() { return null; } } } }), { timeoutMs: 1 });
  await assert.rejects(() => client.list("Cliente", { limit: 1 }), { code: "DATA_SOURCE_UNAVAILABLE" });
});
