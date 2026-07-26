import { loadConfig } from "./config.mjs";
import { makeDataClient } from "./data/data-client.mjs";

/** @param {NodeJS.ProcessEnv} [environment] @param {{ sdkCreateClient?: import("@base44/sdk").createClient }} [dependencies] */
export function makeRuntime(environment = process.env, dependencies = {}) {
  const config = loadConfig(environment);
  return { config, dataClient: makeDataClient(config, dependencies) };
}
