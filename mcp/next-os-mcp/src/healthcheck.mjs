import { makeRuntime } from "./runtime.mjs";
import { toSafeError } from "./errors.mjs";

try {
  const runtime = makeRuntime();
  process.stdout.write(`${JSON.stringify({ status: "ok", data_source: runtime.config.dataSource, max_page_size: runtime.config.maxPageSize })}\n`);
} catch (error) {
  process.stdout.write(`${JSON.stringify({ status: "not_ready", error: toSafeError(error) })}\n`);
  process.exitCode = 1;
}
