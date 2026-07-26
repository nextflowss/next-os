import { makeRuntime } from "../../next-os-mcp/src/runtime.mjs";
import { ReadOnlyOperationalDataProvider } from "./provider.mjs";

/** Cria o agente com o mesmo adaptador estritamente de leitura do MCP. */
export function makeAgentRuntime(environment = process.env, dependencies = {}) {
  const mcpRuntime = makeRuntime(environment, dependencies);
  return { ...mcpRuntime, provider: new ReadOnlyOperationalDataProvider(mcpRuntime.dataClient) };
}
