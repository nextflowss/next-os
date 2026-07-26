import { createClient } from "@base44/sdk";
import { fixtureData } from "./fixture-data.mjs";
import { NextOsMcpError } from "../errors.mjs";

export const MAX_READ_LIMIT = 50;
const REQUEST_TIMEOUT_MS = 5_000;
const READ_ENTITIES = new Set(["Cliente", "Contrato", "CicloMensal", "Tarefa", "PecaConteudo", "Financeiro", "EventoSistema"]);

/** Contrato compatível para adaptadores que nunca mutam dados. */
export class ReadOnlyDataClient {
  /** @param {string} _entity @param {{ limit: number, sort?: string, offset?: number }} _options */
  async list(_entity, _options) { throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta não está disponível."); }
  /** @param {string} _entity @param {string} _id */
  async get(_entity, _id) { throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta não está disponível."); }
}

export class FixtureDataClient extends ReadOnlyDataClient {
  /** @param {Record<string, Array<Record<string, unknown>>>} [collections] */
  constructor(collections = fixtureData) { super(); this.collections = collections; }

  async list(entity, options) {
    const records = this.collections[entity];
    if (!records) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
    const { limit, offset } = readPage(options);
    return records.slice(offset, offset + limit).map((record) => ({ ...record }));
  }

  async get(entity, id) {
    const records = this.collections[entity];
    if (!records) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
    const record = records.find((item) => item.id === id);
    return record ? { ...record } : null;
  }
}

/** Adaptador Base44 restrito ao cliente de usuário e a leituras submetidas à RLS. */
export class Base44DataClient extends ReadOnlyDataClient {
  /** @param {{ base44AppId: string, base44UserToken: string }} config @param {(config: { appId: string, token: string, requiresAuth: boolean }) => { entities: Record<string, { filter(query: Record<string, unknown>, sort: string, limit: number, skip: number): Promise<unknown>, get(id: string): Promise<unknown> }> }} [sdkCreateClient] @param {{ timeoutMs?: number }} [options] */
  constructor(config, sdkCreateClient = createClient, options = {}) {
    super();
    const client = sdkCreateClient({ appId: config.base44AppId, token: config.base44UserToken, requiresAuth: false });
    if (!client || !client.entities) throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "O cliente Base44 de leitura não está disponível.");
    this.entities = client.entities;
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async list(entity, options) {
    const { limit, offset } = readPage(options);
    const response = await withTimeout(entityHandler(this.entities, entity).filter({ arquivado: false }, "-created_date", limit, offset), this.timeoutMs);
    return readRecords(response);
  }

  async get(entity, id) {
    if (!READ_ENTITIES.has(entity)) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
    if (typeof id !== "string" || !id || id.length > 128) throw new NextOsMcpError("INVALID_INPUT", "id é obrigatório e deve ser válido.");
    return readRecord(await withTimeout(entityHandler(this.entities, entity).get(id), this.timeoutMs));
  }
}

/** @param {{ limit: number, offset?: number } | undefined} options */
function readPage(options) {
  const limit = options?.limit;
  const offset = options?.offset ?? 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_READ_LIMIT || !Number.isInteger(offset) || offset < 0) {
    throw new NextOsMcpError("INVALID_INPUT", "A paginação solicitada não é válida.");
  }
  return { limit, offset };
}

/** @param {Record<string, unknown>} entities @param {string} entity */
function entityHandler(entities, entity) {
  if (!READ_ENTITIES.has(entity)) throw new NextOsMcpError("UNKNOWN_ENTITY", "A consulta solicitada não é reconhecida.");
  const handler = entities[entity];
  if (!handler || typeof handler.filter !== "function" || typeof handler.get !== "function") {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A entidade de leitura não está disponível.");
  }
  return handler;
}

/** @param {Promise<unknown>} operation @param {number} timeoutMs */
async function withTimeout(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      operation,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta excedeu o tempo limite.")), timeoutMs); }),
    ]);
  } catch (error) {
    if (error instanceof NextOsMcpError) throw error;
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A consulta na fonte de dados falhou.");
  } finally { clearTimeout(timer); }
}

/** @param {unknown} value */
function readRecords(value) {
  if (!Array.isArray(value) || value.some((record) => !record || typeof record !== "object" || Array.isArray(record))) {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A resposta da fonte de dados é inválida.");
  }
  return value.map((record) => ({ ...record }));
}

/** @param {unknown} value */
function readRecord(value) {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A resposta da fonte de dados é inválida.");
  }
  return { ...value };
}

/** @param {{ dataSource: string, base44AppId?: string, base44UserToken?: string }} config @param {{ sdkCreateClient?: typeof createClient }} [dependencies] */
export function makeDataClient(config, dependencies = {}) {
  if (config.dataSource === "fixtures") return new FixtureDataClient();
  if (config.dataSource === "base44" && config.base44AppId && config.base44UserToken) return new Base44DataClient(config, dependencies.sdkCreateClient);
  throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A fonte de dados solicitada não está disponível.");
}
