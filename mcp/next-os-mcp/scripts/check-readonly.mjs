import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const toolsDirectory = fileURLToPath(new URL("../src/tools/", import.meta.url));
const fragments = [["cre", "ate"], ["up", "date"], ["del", "ete"], ["arch", "ive"], ["rest", "ore"]];
const names = await readdir(toolsDirectory);
const findings = [];

for (const name of names.filter((item) => item.endsWith(".mjs"))) {
  const file = join(toolsDirectory, name);
  const content = await readFile(file, "utf8");
  for (const parts of fragments) {
    const term = parts.join("");
    if (new RegExp(`\\b${term}\\b`, "i").test(content)) findings.push(`${name}: ${term}`);
  }
}

if (findings.length) {
  process.stderr.write(`Operações não permitidas encontradas: ${findings.join(", ")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Verificação somente leitura aprovada.\n");
}
