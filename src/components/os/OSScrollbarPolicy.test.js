import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../../index.css", import.meta.url), "utf8");
const start = css.indexOf("/* Next OS only, including portaled modals");
const end = css.indexOf(".os-main-content { scroll-behavior: smooth; }", start);
const policy = css.slice(start, end);

describe("politica global de scroll do Next OS", () => {
  it("atua somente quando o Next OS esta montado e inclui modais em portal", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(policy).toContain("body:has(.os-app-shell)");
    for (const selector of [".os-modal-panel", ".os-modal-overlay", ".os-modal-scroll", "[data-radix-select-viewport]"]) {
      expect(policy).toContain(selector);
    }
    expect(policy).not.toMatch(/(^|\n)\s*\*\s*\{/);
  });

  it("cobre rolagem horizontal, vertical e componentes Radix", () => {
    for (const selector of ['[class*="overflow-y-auto"]', '[class*="overflow-x-auto"]', '[class*="overflow-auto"]',
      "[data-radix-scroll-area-viewport]", "[data-radix-scroll-area-scrollbar]"]) {
      expect(policy).toContain(selector);
    }
    expect(policy).toContain("width: 3px");
    expect(policy).toContain("height: 3px");
    expect(policy).toContain("scrollbar-color: rgba(148, 163, 184, .23) transparent");
    expect(policy).toContain("::-webkit-scrollbar-thumb");
  });

  it("oculta barra em mobile e tablet mantendo o conteudo rolavel", () => {
    expect(policy).toContain("@media (max-width: 1279px)");
    expect(policy).toContain("scrollbar-width: none !important");
    expect(policy).toContain("display: none !important");
    expect(policy).not.toMatch(/overflow\s*:\s*hidden/);
    expect(policy).not.toMatch(/overflow-[xy]\s*:\s*hidden/);
    expect(policy).not.toMatch(/touch-action\s*:\s*none/);
    expect(policy).not.toMatch(/pointer-events\s*:\s*none/);
  });

  it("preserva as areas que ja ocultavam completamente a scrollbar", () => {
    for (const exception of [".os-ai-action-strip", ".os-ai-current-version", ".os-segment-strip", 'scrollbar-width:none']) {
      expect(policy).toContain(exception);
    }
  });
});
