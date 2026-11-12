// @ts-nocheck
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/index.css", "utf8");
const chat = readFileSync("src/features/os/roteiros/RoteiroIAChat.jsx", "utf8");

describe("Roteiros IA compacto e com scroll interno", () => {
  it("mantem a pagina fixa no mobile e deixa a conversa como scroller principal", () => {
    expect(css).toContain(".os-roteiros-page.os-ai-page {\n    overflow: hidden;");
    expect(css).toContain(".os-roteiros-page .os-roteiros-workspace {\n    flex: 1 1 auto;");
    expect(css).toContain(".os-roteiros-page .os-ai-chat-shell {\n    height: 100%;");
    expect(css).toContain("touch-action: pan-y;");
    expect(css).not.toContain("height: clamp(22rem, 57dvh, 38rem)");
  });

  it("recolhe PDF e lotes sem remover as informacoes", () => {
    expect(chat).toContain('className="os-roteiros-pdf-details');
    expect(chat).toContain(">Arquivos PDF<");
    expect(chat).toContain('className="os-roteiros-history');
    expect(chat).toContain('packageMode ? "Lotes do ciclo" : "Histórico"');
    expect(chat).toContain("RoteiroDriveStatus");
    expect(chat).toContain("PDF Cliente");
    expect(chat).toContain("PDF Produção");
  });
});
