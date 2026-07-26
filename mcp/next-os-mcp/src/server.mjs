import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { makeRuntime } from "./runtime.mjs";
import { handleRequest } from "./protocol.mjs";
import { toSafeError } from "./errors.mjs";

export async function startServer() {
  let runtime;
  try {
    runtime = makeRuntime();
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, error: toSafeError(error) })}\n`);
    process.exitCode = 1;
    return;
  }

  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    let response;
    try {
      response = await handleRequest(JSON.parse(line), runtime);
    } catch {
      response = { jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido." } };
    }
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) startServer();
