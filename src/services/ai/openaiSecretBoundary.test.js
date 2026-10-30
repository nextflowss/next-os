import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = resolve(import.meta.dirname, "../../..");
const sourceExtensions = new Set([".js", ".jsx", ".ts", ".json", ".jsonc", ".mjs"]);
const reviewExtensions = new Set([...sourceExtensions, ".md", ".ps1", ".yml", ".yaml"]);
const ignoredDirectories = new Set([".git", ".vite", "dist", "node_modules"]);

function projectFiles(root, { includeTests = true, extensions = reviewExtensions } = {}) {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return ignoredDirectories.has(entry.name) ? [] : projectFiles(path, { includeTests, extensions });
    if (!extensions.has(extname(entry.name)) || (!includeTests && /\.(test|spec)\.[^.]+$/.test(entry.name))) return [];
    return [path];
  });
}

function occurrences(files, pattern) {
  return files.flatMap((path) => {
    const source = readFileSync(path, "utf8");
    return pattern.test(source) ? [relative(projectRoot, path).replaceAll("\\", "/")] : [];
  });
}

describe("fronteira do Secret OpenAI", () => {
  const frontendFiles = projectFiles(join(projectRoot, "src"), { includeTests: false, extensions: sourceExtensions });
  const backendFiles = projectFiles(join(projectRoot, "base44"), { includeTests: false, extensions: sourceExtensions });
  const integrationFiles = projectFiles(join(projectRoot, "mcp"), { includeTests: false, extensions: sourceExtensions });

  it("mantém AppConfig sem Secret OpenAI e inacessível por RLS", () => {
    const schema = JSON.parse(readFileSync(join(projectRoot, "base44/entities/AppConfig.jsonc"), "utf8"));

    expect(schema.properties).not.toHaveProperty("openai_key");
    expect(schema.properties).toHaveProperty("config_key");
    expect(schema.properties).toHaveProperty("razao_social");
    expect(schema.rls).toEqual({ create: false, read: false, update: false, delete: false });
  });

  it("bloqueia qualquer uso operacional do campo legado", () => {
    const files = [...frontendFiles, ...backendFiles, ...integrationFiles];
    expect(occurrences(files, /openai_key/i)).toEqual([]);
  });

  it("permite o nome legado somente em auditorias históricas e neste teste de ausência", () => {
    expect(occurrences(projectFiles(projectRoot), /openai_key/i).sort()).toEqual([
      "docs/DIAGNOSTICO_INICIAL.md",
      "docs/PLANO_EVENTOS_AUDITORIA.md",
      "src/services/ai/openaiSecretBoundary.test.js",
    ]);
  });

  it("impede Secret, endpoint e cliente OpenAI no frontend", () => {
    expect(occurrences(frontendFiles, /OPENAI_API_KEY|api\.openai\.com|new\s+OpenAI\s*\(|base44\.entities\.AppConfig/)).toEqual([]);
  });

  it("restringe a leitura do Secret aos runtimes autorizados de IA e à transcrição", () => {
    expect(occurrences(backendFiles, /OPENAI_API_KEY/).sort()).toEqual([
      "base44/functions/createClientDriveFolder/compat/nextosAI.ts",
      "base44/functions/transcribeAudio/handler.ts",
      "base44/shared/function-handlers/nextosAI.ts",
    ]);
  });

  it("mantém a configuração visível somente como status booleano", () => {
    const configPage = readFileSync(join(projectRoot, "src/pages/os/OSConfig.jsx"), "utf8");

    expect(configPage).toContain("OpenAI configurada no ambiente");
    expect(configPage).not.toMatch(/type=["']password["']|localStorage|sessionStorage|api[_ -]?key/i);
  });
});
