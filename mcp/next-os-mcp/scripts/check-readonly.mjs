import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const sourceDirectory = fileURLToPath(new URL("../src/", import.meta.url));
const forbiddenOperation = /\.(?:create|update|delete|archive|restore|bulkCreate|bulkUpdate|deleteMany|updateMany|importEntities)\s*\(/i;
const findings = [];

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await visit(file);
    else if (entry.name.endsWith(".mjs")) await check(file);
  }
}

async function check(file) {
  const content = await readFile(file, "utf8");
  if (forbiddenOperation.test(content) || /\.asServiceRole\b|\.functions\b|serviceToken\b/.test(content)) findings.push(file);
}

await visit(sourceDirectory);
if (findings.length) {
  process.stderr.write(`Operações não permitidas encontradas: ${findings.join(", ")}\n`);
  process.exitCode = 1;
} else process.stdout.write("Verificação somente leitura aprovada.\n");
