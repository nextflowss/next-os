import { toSafeError } from "./errors.mjs";
import { toolDefinitions, runTool } from "./tools/index.mjs";

function result(id, value) {
  return { jsonrpc: "2.0", id, result: value };
}

function failure(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** @param {unknown} request @param {ReturnType<import("./runtime.mjs").makeRuntime>} runtime */
export async function handleRequest(request, runtime) {
  if (!request || typeof request !== "object" || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return failure(null, -32600, "Requisição inválida.");
  }

  const id = request.id ?? null;
  if (request.method === "initialize") {
    return result(id, { protocolVersion: "2024-11-05", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "next-os-mcp", version: "0.1.0" } });
  }
  if (request.method === "notifications/initialized") return null;
  if (request.method === "tools/list") return result(id, { tools: toolDefinitions });
  if (request.method !== "tools/call") return failure(id, -32601, "Método não encontrado.");

  try {
    const params = request.params && typeof request.params === "object" ? request.params : {};
    const data = await runTool(params.name, params.arguments && typeof params.arguments === "object" ? params.arguments : {}, runtime);
    return result(id, { content: [{ type: "text", text: JSON.stringify({ ok: true, data }) }], structuredContent: { ok: true, data }, isError: false });
  } catch (error) {
    const safe = toSafeError(error);
    return result(id, { content: [{ type: "text", text: JSON.stringify({ ok: false, error: safe }) }], structuredContent: { ok: false, error: safe }, isError: true });
  }
}
