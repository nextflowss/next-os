/* global process */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/index.css"), "utf8");
const root = postcss.parse(css);
const lightOnlyRules = [];
root.walkRules((rule) => {
  if (rule.selector.startsWith("html.light body:has(.os-app-shell)")) {
    lightOnlyRules.push(rule);
  }
});

function ruleForClass(token, property = "color") {
  const selector = `[class~="${token}"]`;
  return lightOnlyRules.find((rule) =>
    rule.selector.includes(selector) &&
    rule.nodes.some((node) => node.prop === property)
  );
}

function valueFor(token, property = "color") {
  const rule = ruleForClass(token, property);
  return rule?.nodes.find((node) => node.prop === property)?.value || "";
}

function luminance(hex) {
  const values = hex.match(/[0-9a-f]{2}/gi).map((value) => Number.parseInt(value, 16) / 255);
  const [r, g, b] = values.map((value) => value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4);
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

function contrastWithWhite(hex) {
  return 1.05 / (luminance(hex) + 0.05);
}

function listSourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(filePath);
    return /\.(jsx|tsx|js|ts)$/.test(entry.name) && !entry.name.includes(".test.")
      ? [filePath]
      : [];
  });
}

describe("Next OS: contraste apenas no tema claro", () => {
  it("escurece os destaques de texto e icone realmente usados nos modulos", () => {
    const directories = ["src/features/os", "src/pages/os", "src/components/os"];
    const source = directories.flatMap(listSourceFiles)
      .map((filePath) => readFileSync(filePath, "utf8"))
      .join("\n");
    const tonalities = [...source.matchAll(/(?<![:\w-])text-(?:amber|yellow|orange|green|emerald|lime|cyan|sky|blue|teal|red|rose|purple|violet|indigo)-(?:100|200|300|400|500)(?:\/\d+)?/g)]
      .map(([value]) => value);
    const brand = [...source.matchAll(/(?<![:\w-])text-next-(?:cyan|purple)(?!\/)/g)]
      .map(([value]) => value);
    const classes = [...new Set([...tonalities, ...brand])];

    expect(classes.length).toBeGreaterThan(20);
    for (const token of classes) {
      const value = valueFor(token);
      expect(value, `Contraste faltante em ${token}`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrastWithWhite(value), `Baixo contraste em ${token}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("mantem as regras restritas ao Next OS no tema claro, incluindo portais", () => {
    expect(lightOnlyRules.length).toBeGreaterThan(10);
    for (const rule of lightOnlyRules) {
      expect(rule.selector).toContain("html.light body:has(.os-app-shell)");
      expect(rule.selector).not.toContain("html.dark");
    }
    expect(ruleForClass("text-amber-100")).toBeTruthy();
    expect(valueFor("text-amber-100/70")).toBe("#92400e");
    expect(valueFor("text-next-cyan")).toBe("#0e7490");
    expect(valueFor("text-green-400")).toBe("#166534");
    expect(valueFor("text-red-500")).toBe("#b91c1c");
    expect(contrastWithWhite(valueFor("text-red-500"))).toBeGreaterThanOrEqual(4.5);
  });

  it("mantem o rosa original identico nos temas claro e escuro", () => {
    const brandPinkDeclarations = [];
    root.walkDecls("--next-pink", (decl) => {
      brandPinkDeclarations.push({ selector: decl.parent.selector, value: decl.value });
    });
    const originalPink = brandPinkDeclarations.find(({ selector }) => selector === ":root")?.value;

    expect(originalPink).toBeTruthy();
    for (const declaration of brandPinkDeclarations) {
      expect(declaration.value).toBe(originalPink);
    }
    for (const token of [
      "text-next-pink", "text-pink-300", "text-fuchsia-300",
      "bg-next-pink", "border-next-pink/30", "hover:text-next-pink/80",
    ]) {
      expect(lightOnlyRules.some((rule) => rule.selector.includes(`[class~="${token}"]`)),
        `O rosa ${token} nao deve ser escurecido no tema claro`).toBe(false);
    }
  });

  it("usa fundos escuros para botoes preenchidos com texto branco", () => {
    for (const token of [
      "bg-next-purple", "bg-next-cyan",
      "bg-green-500", "bg-red-500", "bg-amber-500",
    ]) {
      const rule = ruleForClass(token, "background-color");
      expect(rule, `Sem adaptacao do botao ${token}`).toBeTruthy();
      expect(rule.selector).toContain('[class~="text-white"]');
      expect(contrastWithWhite(valueFor(token, "background-color"))).toBeGreaterThanOrEqual(4.5);
    }
    expect(lightOnlyRules.some((rule) =>
      rule.selector.includes('[class~="text-white"]') &&
      rule.nodes.some((node) => node.prop === "color")
    )).toBe(false);
  });

  it("reforca bordas de botoes com estados transparentes", () => {
    for (const token of [
      "border-amber-500/20", "border-green-500/20",
      "border-red-500/20", "border-next-cyan/20",
    ]) {
      const rule = ruleForClass(token, "border-color");
      expect(rule, `Borda de botao pouco visivel: ${token}`).toBeTruthy();
      expect(rule.selector).toContain(':is(button, a, [role="button"])');
    }
  });

  it("nao aplica texto branco em fundo branco nos dialogos de arquivamento", () => {
    const modal = readFileSync(path.join(process.cwd(), "src/features/os/catalogo/CatalogoModal.jsx"), "utf8");
    expect(modal).toContain('AlertDialogContent className="border-border bg-card text-foreground dark:text-white"');
    expect(modal).toContain('AlertDialogDescription className="text-muted-foreground dark:text-white/40"');
    expect(modal).toContain('AlertDialogCancel className="border-border bg-secondary text-foreground dark:text-white"');
  });
});