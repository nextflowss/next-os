import { loadConfig } from "./config.mjs";
import { makeDataClient } from "./data/data-client.mjs";

/** @param {NodeJS.ProcessEnv} [environment] */
export function makeRuntime(environment = process.env) {
  const config = loadConfig(environment);
  return { config, dataClient: makeDataClient(config) };
}
