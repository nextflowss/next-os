import { fixtureData } from "./fixture-data.mjs";
import { NextOsMcpError } from "../errors.mjs";

/**
 * Contrato de leitura para adaptadores de dados. Cada método entrega cópias
 * rasas para que ferramentas nunca modifiquem as coleções originais.
 */
export class ReadOnlyDataClient {
  /** @param {string} _entity @param {{ limit: number, sort?: string }} _options */
  async list(_entity, _options) {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta não está disponível.");
  }

  /** @param {string} _entity @param {string} _id */
  async get(_entity, _id) {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta não está disponível.");
  }
}

export class FixtureDataClient extends ReadOnlyDataClient {
  /** @param {Record<string, Array<Record<string, unknown>>>} [collections] */
  constructor(collections = fixtureData) {
    super();
    this.collections = collections;
  }

  async list(entity, options) {
    const records = this.collections[entity];
    if (!records) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
    return records.slice(0, options.limit).map((record) => ({ ...record }));
  }

  async get(entity, id) {
    const records = this.collections[entity];
    if (!records) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
    const record = records.find((item) => item.id === id);
    return record ? { ...record } : null;
  }
}

/** @param {{ dataSource: string }} config */
export function makeDataClient(config) {
  if (config.dataSource === "fixture") return new FixtureDataClient();
  throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A fonte de dados solicitada não está disponível localmente.");
}
