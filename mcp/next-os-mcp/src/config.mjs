import { NextOsMcpError } from "./errors.mjs";

export const MAX_PAGE_SIZE = 50;
export const DEFAULT_PAGE_SIZE = 20;

/** @param {string | undefined} value @param {string} name */
function requiredValue(value, name) {
  if (!value || !value.trim()) {
    throw new NextOsMcpError("AUTH_NOT_CONFIGURED", `${name} deve estar configurada no ambiente do processo.`);
  }
  return value.trim();
}

/** @param {NodeJS.ProcessEnv} environment */
export function loadConfig(environment = process.env) {
  const accessToken = requiredValue(environment.NEXTOS_MCP_ACCESS_TOKEN, "NEXTOS_MCP_ACCESS_TOKEN");
  if (accessToken.length < 16) {
    throw new NextOsMcpError("AUTH_NOT_CONFIGURED", "A autenticação local do MCP não está configurada.");
  }

  const dataSource = environment.NEXTOS_DATA_SOURCE ?? "fixtures";
  if (dataSource !== "fixtures" && dataSource !== "base44") {
    throw new NextOsMcpError("CONFIG_INVALID", "NEXTOS_DATA_SOURCE deve ser base44 ou fixtures.");
  }

  const config = { accessToken, dataSource, maxPageSize: DEFAULT_PAGE_SIZE };
  if (dataSource === "base44") {
    config.base44AppId = requiredValue(environment.NEXTOS_BASE44_APP_ID, "NEXTOS_BASE44_APP_ID");
    config.base44UserToken = requiredValue(environment.NEXTOS_BASE44_USER_TOKEN, "NEXTOS_BASE44_USER_TOKEN");
  }
  return Object.freeze(config);
}
