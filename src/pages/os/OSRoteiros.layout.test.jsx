// @ts-nocheck
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/index.css", "utf8");
const chat = readFileSync("src/features/os/roteiros/RoteiroIAChat.jsx", "utf8");
const sidebar = readFileSync("src/features/os/roteiros/ConversasSidebar.jsx", "utf8");

describe("Roteiros IA compacto e com scroll interno", () => {
  it("mantem a pagina fixa no mobile e deixa a conversa como scroller principal", () => {
    expect(css).toContain(".os-roteiros-page.os-ai-page {\n    overflow: hidden;");
    expect(css).toContain(".os-roteiros-page .os-roteiros-workspace {\n    flex: 1 1 auto;");
    expect(css).toContain(".os-roteiros-page .os-ai-chat-shell {\n    height: 100%;");
    expect(css).toContain("touch-action: pan-y;");
    expect(css).not.toContain("height: clamp(22rem, 57dvh, 38rem)");
  });

  it("mantem PDF em popover e move lotes do pacote para a sidebar", () => {
    expect(chat).toContain('className="os-roteiros-pdf-details relative"');
    expect(chat).toContain("PDFs");
    expect(chat).toContain("RoteiroDriveStatus");
    expect(chat).toContain("generationHistory.length > 0 && !packageMode");
    expect(sidebar).toContain("Lotes do ciclo");
    expect(sidebar).toContain("totalRoteirosFromGenerations");
    expect(sidebar).toContain("Lote {generation.numero_geracao}");
    expect(sidebar).toContain("Produção");
  });
});
