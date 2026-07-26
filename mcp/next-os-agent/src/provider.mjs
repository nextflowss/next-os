import { ENTITIES } from "./contracts.mjs";
import { MAX_READ_LIMIT } from "../../next-os-mcp/src/data/data-client.mjs";

/** Carrega exclusivamente cópias retornadas pela interface de leitura do MCP. */
export class ReadOnlyOperationalDataProvider {
  /** @param {{ list(entity: string, options: { limit: number }): Promise<Array<Record<string, unknown>>> }} dataClient */
  constructor(dataClient) { this.dataClient = dataClient; }

  async load() {
    const pairs = await Promise.all(ENTITIES.map(async (entity) => [entity, await this.dataClient.list(entity, { limit: MAX_READ_LIMIT })]));
    return Object.fromEntries(pairs.map(([entity, records]) => [entity, records.map((record) => ({ ...record }))]));
  }
}
