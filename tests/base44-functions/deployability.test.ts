const FUNCTIONS_ROOT = new URL("../../base44/functions/", import.meta.url);
const SHARED_ROOT = new URL("../../base44/shared/", import.meta.url);
const REQUIRED_FUNCTIONS = [
  "createClientDriveFolder",
  "manageContractDocument",
  "manageNextOSAccess",
  "manageNextOSBilling",
  "manageNextOSOnboarding",
  "nextosAI",
  "nextosAuthorizedData",
  "processSaaSBillingDunning",
  "stripeNextOSWebhook",
];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function functionDirectories() {
  const names: string[] = [];
  for await (const item of Deno.readDir(FUNCTIONS_ROOT)) {
    assert(item.isDirectory, `Loose utility in base44/functions: ${item.name}`);
    names.push(item.name);
  }
  return names.sort();
}

async function registeredFunctionDirectories() {
  const names: string[] = [];
  for (const name of await functionDirectories()) {
    if (await exists(new URL(`./${name}/function.jsonc`, FUNCTIONS_ROOT))) names.push(name);
  }
  return names;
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

async function typescriptSources(
  directory: URL,
  prefix = "",
): Promise<Array<{ path: string; source: string; url: URL }>> {
  const sources: Array<{ path: string; source: string; url: URL }> = [];
  for await (const item of Deno.readDir(directory)) {
    const path = `${prefix}${item.name}`;
    const url = new URL(`./${item.name}${item.isDirectory ? "/" : ""}`, directory);
    if (item.isDirectory) sources.push(...await typescriptSources(url, `${path}/`));
    else if (item.isFile && item.name.endsWith(".ts")) {
      sources.push({ path, source: await Deno.readTextFile(url), url });
    }
  }
  return sources;
}

Deno.test("registered Functions have deployable structure and default entrypoints", async () => {
  const names = await registeredFunctionDirectories();
  for (const required of REQUIRED_FUNCTIONS) {
    assert(names.includes(required), `Required Function missing: ${required}`);
  }

  for (const name of names) {
    const directory = new URL(`./${name}/`, FUNCTIONS_ROOT);
    const entryUrl = new URL("./entry.ts", directory);
    const handlerUrl = new URL("./handler.ts", directory);
    const configUrl = new URL("./function.jsonc", directory);
    assert(await exists(entryUrl), `${name} has no entry.ts`);
    assert(await exists(handlerUrl), `${name} has no testable handler.ts`);
    assert(await exists(configUrl), `${name} has no function.jsonc`);

    const entry = await Deno.readTextFile(entryUrl);
    const handler = await Deno.readTextFile(handlerUrl);
    const canonicalHandlerUrl = new URL(`./function-handlers/${name}.ts`, SHARED_ROOT);
    const handlerImplementation = await exists(canonicalHandlerUrl)
      ? await Deno.readTextFile(canonicalHandlerUrl)
      : handler;
    const config = JSON.parse(await Deno.readTextFile(configUrl));
    assert(config.name === name, `${name}/function.jsonc declares name=${String(config.name)}`);
    assert(config.entry === "entry.ts", `${name}/function.jsonc does not point to entry.ts`);
    assert(
      /export\s+default\b/.test(entry) || /export\s*\{[^}]*\bdefault\b[^}]*\}\s*from\b/.test(entry),
      `${name}/entry.ts does not export a default handler`,
    );
    const forbiddenPatterns: Array<[RegExp, string]> = [
      [/\bprocess\s*[.[]/, "process"],
      [/\bBuffer\s*[.(]/, "Buffer"],
      [/\bwindow\s*[.[]/, "window"],
      [/\bdocument\s*\.\s*(?:body|cookie|createElement|getElementById|querySelector|title)\b/, "document"],
      [/\blocalStorage\b/, "localStorage"],
      [/["']node:/, "node:"],
      [/from\s+["'](?:fs|path)["']/, "fs/path"],
      [/(?:src\/|\.\.\/functions\/)/, "external dependency"],
      [/\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{20,})\b|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/, "literal credential"],
    ];

    for (const file of await typescriptSources(directory)) {
      const imports = [...file.source.matchAll(/(?:from\s+|import\s*)["']([^"']+)["']/g)]
        .map((match) => match[1]);
      for (const specifier of imports) {
        if (/^(?:npm:|jsr:|base44:)/.test(specifier)) continue;
        assert(specifier.startsWith("."), `${name}/${file.path} has unsupported import: ${specifier}`);
        const resolved = new URL(specifier, file.url);
        const withinFunction = resolved.pathname.startsWith(directory.pathname);
        const withinShared = resolved.pathname.startsWith(SHARED_ROOT.pathname);
        assert(
          withinFunction || withinShared,
          `${name}/${file.path} imports outside its Function or base44/shared: ${specifier}`,
        );
        assert(await exists(resolved), `${name}/${file.path} imports missing file: ${specifier}`);
      }
      for (const [pattern, label] of forbiddenPatterns) {
        assert(!pattern.test(file.source), `${name}/${file.path} uses forbidden API/import: ${label}`);
      }
    }
  }
});

Deno.test("shared helpers remain canonical and the registered host copies stay synchronized", async () => {
  for (const helper of ["nextos-access.ts", "responsible-users.ts", "contract-template-registry.ts"]) {
    assert(await exists(new URL(`./${helper}`, SHARED_ROOT)), `base44/shared/${helper} does not exist`);
  }
  for (const handler of ["manageNextOSAccess.ts", "nextosAuthorizedData.ts", "manageContractDocument.ts", "nextosAI.ts"]) {
    assert(
      await exists(new URL(`./function-handlers/${handler}`, SHARED_ROOT)),
      `base44/shared/function-handlers/${handler} does not exist`,
    );
  }
  for (const name of await registeredFunctionDirectories()) {
    const sources = await typescriptSources(new URL(`./${name}/`, FUNCTIONS_ROOT));
    for (const file of sources) {
      if (
        name === "createClientDriveFolder" &&
        ["lib/nextos-access.ts", "lib/responsible-users.ts", "lib/contract-template-registry.ts"].includes(file.path)
      ) continue;
      assert(
        !/(?:^|\/)(?:nextos-access|responsible-users|contract-template-registry)\.ts$/.test(file.path),
        `${name}/${file.path} duplicates a canonical shared helper`,
      );
    }
  }

  const hostRoot = new URL("./createClientDriveFolder/", FUNCTIONS_ROOT);
  const synchronizedCopies = [
    ["lib/nextos-access.ts", "nextos-access.ts"],
    ["lib/responsible-users.ts", "responsible-users.ts"],
    ["lib/contract-template-registry.ts", "contract-template-registry.ts"],
    ["lib/ai-credit-quota.ts", "ai-credit-quota.ts"],
    ["lib/approved-roteiro-captions.ts", "approved-roteiro-captions.ts"],
    ["lib/authorized-read-control.ts", "authorized-read-control.ts"],
    ["lib/cycle-delivery-deadlines.ts", "cycle-delivery-deadlines.ts"],
    ["lib/cycle-task-initialization.ts", "cycle-task-initialization.ts"],
    ["lib/diagnostic-events.ts", "diagnostic-events.ts"],
    ["lib/financial-split.ts", "financial-split.ts"],
    ["lib/google-workspace.ts", "google-workspace.ts"],
    ["lib/project-portal-media.ts", "project-portal-media.ts"],
    ["lib/recording-deliverables.ts", "recording-deliverables.ts"],
    ["lib/script-approval.ts", "script-approval.ts"],
    ["lib/weekly-script-milestones.ts", "weekly-script-milestones.ts"],
    ["lib/agency-hours.ts", "agency-hours.ts"],
    ["compat/manageContractDocument.ts", "function-handlers/manageContractDocument.ts"],
    ["compat/manageNextOSAccess.ts", "function-handlers/manageNextOSAccess.ts"],
    ["compat/nextosAuthorizedData.ts", "function-handlers/nextosAuthorizedData.ts"],
    ["compat/nextosAuthorizedDataCore.ts", "function-handlers/nextosAuthorizedDataCore.ts"],
    ["compat/nextosAI.ts", "function-handlers/nextosAI.ts"],
  ] as const;
  for (const [localPath, canonicalPath] of synchronizedCopies) {
    const local = (await Deno.readTextFile(new URL(localPath, hostRoot)))
      .replaceAll("../lib/", "../")
      .replaceAll("\r\n", "\n")
      .trimEnd();
    const canonical = (await Deno.readTextFile(new URL(canonicalPath, SHARED_ROOT)))
      .replaceAll("\r\n", "\n")
      .trimEnd();
    assert(local === canonical, `createClientDriveFolder/${localPath} diverged from base44/shared/${canonicalPath}`);
  }
});

Deno.test("registered legacy host is closed under the Base44 CLI bundle boundary", async () => {
  const directory = new URL("./createClientDriveFolder/", FUNCTIONS_ROOT);
  for (const file of await typescriptSources(directory)) {
    const imports = [...file.source.matchAll(/(?:from\s+|import\s*)["']([^"']+)["']/g)]
      .map((match) => match[1]);
    for (const specifier of imports) {
      if (/^(?:npm:|jsr:|base44:)/.test(specifier)) continue;
      assert(specifier.startsWith("."), `createClientDriveFolder/${file.path} has unsupported import: ${specifier}`);
      const resolved = new URL(specifier, file.url);
      assert(
        resolved.pathname.startsWith(directory.pathname),
        `createClientDriveFolder/${file.path} escapes its deploy bundle: ${specifier}`,
      );
      assert(await exists(resolved), `createClientDriveFolder/${file.path} imports missing file: ${specifier}`);
    }
  }
});

Deno.test("registered legacy host keeps the dual Base44 entrypoint", async () => {
  const entry = await Deno.readTextFile(
    new URL("../../base44/functions/createClientDriveFolder/entry.ts", import.meta.url),
  );
  assert(
    /^\s*Deno\.serve\(/m.test(entry),
    "createClientDriveFolder must preserve its unconditional legacy Deno.serve bootstrap",
  );
  assert(!/import\.meta\.main/.test(entry), "legacy host bootstrap cannot depend on import.meta.main");
  assert(
    /export\s+default\s+async\s+function\b/.test(entry),
    "createClientDriveFolder must preserve the current default export",
  );
});

Deno.test("temporary root probe does not exist", async () => {
  assert(!await exists(new URL("../../functions/runtimeProbe.ts", import.meta.url)), "functions/runtimeProbe.ts still exists");
});

Deno.test("standalone compatibility handlers remain synchronized", async () => {
  for (const name of ["initializeCycleTasks", "syncInstagramPortfolio"]) {
    const canonical = (await Deno.readTextFile(new URL(`./${name}/handler.ts`, FUNCTIONS_ROOT)))
      .replaceAll("../../shared/", "../lib/").replaceAll("\r\n", "\n").trimEnd();
    const compatibility = (await Deno.readTextFile(new URL(`./createClientDriveFolder/compat/${name}.ts`, FUNCTIONS_ROOT)))
      .replaceAll("\r\n", "\n").trimEnd();
    assert(compatibility === canonical, `Compatibility handler diverged: ${name}`);
  }
});
