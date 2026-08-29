import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exportPDFCliente: vi.fn(),
  exportPDFVideomaker: vi.fn(),
}));

vi.mock("./exportRoteirosPDF", () => ({
  exportPDFCliente: mocks.exportPDFCliente,
  exportPDFVideomaker: mocks.exportPDFVideomaker,
}));

import MessageActions from "./MessageActions";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ações das mensagens do Assistente de Roteiros", () => {
  it("resposta comum do assistente também possui botão Copiar", () => {
    const onCopy = vi.fn();
    render(<MessageActions content="Posso ajudar a organizar o briefing." msgId="m1" onCopy={onCopy} />);

    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));

    expect(onCopy).toHaveBeenCalledWith("Posso ajudar a organizar o briefing.", "m1");
    expect(screen.queryByRole("button", { name: /PDF Cliente/ })).toBeNull();
  });

  it("copiar usa o conteúdo legado completo já normalizado", () => {
    const onCopy = vi.fn();
    render(<MessageActions content={JSON.stringify({ content: "linha 1\nlinha 2" })} msgId="m2" onCopy={onCopy} />);

    fireEvent.click(screen.getByRole("button", { name: "Copiar" }));

    expect(onCopy).toHaveBeenCalledWith("linha 1\nlinha 2", "m2");
  });

  it("roteiro sem CTA continua sendo reconhecido como roteiro final para PDF", () => {
    const onCopy = vi.fn();
    const content = "**Vídeo 1**\n\n**Tipo de vídeo:** Institucional\n\n**Necessidade de CTA:** Não\n\n**Take 1:** Cena real\n\n**Take 2:** Fechamento natural\n\n**CTA final:** N/A\n\n**Legenda para publicação:**\nBastidores que mostram o cuidado por trás do trabalho.";
    render(<MessageActions content={content} msgId="sem-cta" onCopy={onCopy} />);

    expect(screen.getByRole("button", { name: /PDF Cliente/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /PDF Produção/ })).toBeTruthy();
  });

  it("roteiro final mantém PDFs separados e legenda copiável", () => {
    const onCopy = vi.fn();
    const content = "**Vídeo 1**\n\n**Take 1:** Cena real\n\n**CTA final:** Chame no WhatsApp\n\n**Legenda para publicação:**\nUma legenda pronta para publicar ✨\n\n**Versão resumida para enviar ao cliente:** Vídeo direto.";
    render(<MessageActions content={content} msgId="m3" onCopy={onCopy} />);

    expect(screen.getAllByRole("button", { name: "Copiar" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: /PDF Cliente/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /PDF Produção/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Copiar legenda V1/ }));
    expect(onCopy).toHaveBeenCalledWith("Uma legenda pronta para publicar ✨", "m3_legenda_1", false);
  });
});
