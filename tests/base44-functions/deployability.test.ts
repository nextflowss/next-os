const FUNCTIONS_ROOT = new URL("../../base44/functions/", import.meta.url);
const SHARED_ROOT = new URL("../../base44/shared/", import.meta.url);
const EXPECTED_FUNCTIONS = [
  "capturePublicLead",
  "createClientDriveFolder",
  "cycleCascade",
  "manageContractDocument",
  "manageNextOSAccess",
  "nextosAI",
  "nextosAuthorizedData",
  "saveRoteiroPdfToDrive",
  "syncProductionState",
  "transcribeAudio",
];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function functionDirectories() {
  const names: string[] = [];
  for await (const item of Deno.readDir(FUNCTIONS_ROOT)) {
    assert(item.isDirectory, `Utilitário solto em base44/functions: ${item.name}`);
    names.push(item.name);
  }
  return names.sort();
}

async function exists(url: URL) {
  try {
    await Deno.stat(url);
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return false;
    throw error;
  }
}

async function typescriptSources(directory: URL, prefix = ""): Promise<Array<{ path: string; source: string }>> {
  const sources: Array<{ path: string; source: string }> = [];
  for await (const item of Deno.readDir(directory)) {
    const path = `${prefix}${item.name}`;
    const url = new URL(`./${item.name}${item.isDirectory ? "/" : ""}`, directory);
    if (item.isDirectory) sources.push(...await typescriptSources(url, `${path}/`));
    else if (item.isFile && item.name.endsWith(".ts")) sources.push({ path, source: await Deno.readTextFile(url) });
  }
  return sources;
}

Deno.test("as Functions possuem estrutura e entrypoints implantáveis", async () => {
  const names = await functionDirectories();
  assert(JSON.stringify(names) === JSON.stringify(EXPECTED_FUNCTIONS), `Conjunto inesperado de Functions: ${names.join(", ")}`);

  for (const name of names) {
    const directory = new URL(`./${name}/`, FUNCTIONS_ROOT);
    const entryUrl = new URL("./entry.ts", directory);
    const handlerUrl = new URL("./handler.ts", directory);
    const configUrl = new URL("./function.jsonc", directory);
    assert(await exists(entryUrl), `${name} não possui entry.ts`);
    assert(await exists(handlerUrl), `${name} não possui handler.ts testável`);
    assert(await exists(configUrl), `${name} não possui function.jsonc`);

    const entry = await Deno.readTextFile(entryUrl);
    const handler = await Deno.readTextFile(handlerUrl);
    const config = JSON.parse(await Deno.readTextFile(configUrl));
    assert(config.name === name, `${name}/function.jsonc declara name=${String(config.name)}`);
    assert(config.entry === "entry.ts", `${name}/function.jsonc não aponta para entry.ts`);
    assert(/\bDeno\.serve\s*\(/.test(entry), `${name}/entry.ts não possui Deno.serve`);
    assert(!/\bimport\.meta\.main\b/.test(entry), `${name}/entry.ts condiciona Deno.serve a import.meta.main`);
    assert(!/export\s+default/.test(entry), `${name}/entry.ts ainda depende de export default`);
    assert(/\bcreateClientFromRequest\b/.test(handler), `${name}/handler.ts não usa createClientFromRequest`);

    const forbiddenPatterns: Array<[RegExp, string]> = [
      [/\bprocess\s*[.[]/, "process"],
      [/\bBuffer\s*[.(]/, "Buffer"],
      [/\bwindow\s*[.[]/, "window"],
      [/\bdocument\s*\.\s*(?:body|cookie|createElement|getElementById|querySelector|title)\b/, "document"],
      [/\blocalStorage\b/, "localStorage"],
      [/["']node:/, "node:"],
      [/from\s+["'](?:fs|path)["']/, "fs/path"],
      [/(?:src\/|base44\/shared|\.\.\/functions\/)/, "dependência externa"],
    ];
    for (const file of await typescriptSources(directory)) {
      const imports = [...file.source.matchAll(/(?:from\s+|import\s*)["']([^"']+)["']/g)].map((match) => match[1]);
      for (const specifier of imports) {
        if (specifier.startsWith("npm:")) continue;
        assert(specifier.startsWith("./"), `${name}/${file.path} possui import local externo: ${specifier}`);
        assert(!specifier.includes("../"), `${name}/${file.path} escapa da própria pasta: ${specifier}`);
      }
      for (const [pattern, label] of forbiddenPatterns) {
        assert(!pattern.test(file.source), `${name}/${file.path} usa API/import proibido: ${label}`);
      }
    }
  }
});

Deno.test("helpers locais permanecem em paridade com as fontes canônicas", async () => {
  const normalizedSource = (source: string) => source.replace(/\r\n/g, "\n").trimEnd();
  const canonicalAccess = normalizedSource(await Deno.readTextFile(new URL("./nextos-access.ts", SHARED_ROOT)));
  const canonicalResponsible = normalizedSource(await Deno.readTextFile(new URL("./responsible-users.ts", SHARED_ROOT)));
  const canonicalRegistry = normalizedSource(await Deno.readTextFile(new URL("./contract-template-registry.ts", SHARED_ROOT)));

  for (const name of EXPECTED_FUNCTIONS.filter((item) => item !== "capturePublicLead")) {
    const local = normalizedSource(await Deno.readTextFile(new URL(`./${name}/lib/nextos-access.ts`, FUNCTIONS_ROOT)));
    assert(local === canonicalAccess, `${name}/lib/nextos-access.ts divergiu da fonte canônica`);
  }
  for (const name of ["manageNextOSAccess", "nextosAuthorizedData"]) {
    const local = normalizedSource(await Deno.readTextFile(new URL(`./${name}/lib/responsible-users.ts`, FUNCTIONS_ROOT)));
    assert(local === canonicalResponsible, `${name}/lib/responsible-users.ts divergiu da fonte canônica`);
  }
  const localRegistry = normalizedSource(await Deno.readTextFile(new URL("./manageContractDocument/lib/contract-template-registry.ts", FUNCTIONS_ROOT)));
  assert(localRegistry === canonicalRegistry, "manageContractDocument/lib/contract-template-registry.ts divergiu da fonte canônica");
});

Deno.test("não existe probe temporário na raiz", async () => {
  assert(!await exists(new URL("../../functions/runtimeProbe.ts", import.meta.url)), "functions/runtimeProbe.ts ainda existe");
});
