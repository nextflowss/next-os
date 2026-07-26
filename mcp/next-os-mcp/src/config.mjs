import { NextOsMcpError } from "./errors.mjs";

export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;

/** @param {string | undefined} value */
function readPageSize(value) {
  if (!value) return DEFAULT_PAGE_SIZE;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PAGE_SIZE) {
    throw new NextOsMcpError("CONFIG_INVALID", `NEXTOS_MCP_MAX_PAGE_SIZE deve estar entre 1 e ${MAX_PAGE_SIZE}.`);
  }
  return parsed;
}

/** @param {NodeJS.ProcessEnv} environment */
export function loadConfig(environment = process.env) {
  const accessToken = environment.NEXTOS_MCP_ACCESS_TOKEN;
  if (!accessToken || accessToken.trim().length < 16) {
    throw new NextOsMcpError("AUTH_NOT_CONFIGURED", "A autenticação local do MCP não está configurada.");
  }

  const dataSource = environment.NEXTOS_MCP_DATA_SOURCE ?? "fixture";
  if (dataSource !== "fixture") {
    throw new NextOsMcpError("DATA_SOURCE_UNAVAILABLE", "A fonte de dados solicitada não está disponível localmente.");
  }

  return Object.freeze({
    accessToken,
    dataSource,
    maxPageSize: readPageSize(environment.NEXTOS_MCP_MAX_PAGE_SIZE),
  });
}
