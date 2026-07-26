import { readdir, readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../src/", import.meta.url));
const findings = [];
for (const name of await readdir(directory)) {
  if (!name.endsWith(".mjs")) continue;
  const content = await readFile(join(directory, name), "utf8");
  if (/\.(?:create|update|delete|archive|restore)\s*\(/i.test(content)) findings.push(name);
}
if (findings.length) { process.stderr.write(`Operações de escrita encontradas: ${findings.join(", ")}\n`); process.exitCode = 1; } else process.stdout.write("Verificação somente leitura aprovada.\n");
