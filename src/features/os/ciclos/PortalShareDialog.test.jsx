import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  copy: vi.fn(),
  close: vi.fn(),
}));

vi.mock("@/lib/clipboard", () => ({
  copyTextToClipboard: mocks.copy,
}));

import { PortalShareDialog } from "./PortalShareDialog";

const existing = {
  phone: "5598999999999",
  cliente: { id: "cliente-1", nome: "Cliente Exemplo", nome_fantasia: "Cliente" },
  clientId: "cliente-1",
  token: "token-sem-exposicao",
  url: "https://nextflowss.com/portal?c=cycle-1",
  initialPin: "",
};

describe("Compartilhamento do Portal global", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.copy.mockResolvedValue(true);
  });

  it("recompartilha apenas o link sem pedir ou expor PIN", () => {
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);

    expect(screen.getByText(/cliente já possui acesso/i)).toBeTruthy();
    expect(screen.queryByLabelText(/PIN atual/i)).toBeNull();
    const link = screen.getByRole("link", { name: /Enviar pelo WhatsApp/i });
    const decoded = decodeURIComponent(link.getAttribute("href"));
    expect(decoded).toContain("https://nextflowss.com/portal?c=cycle-1");
    expect(decoded).toContain("use o seu PIN cadastrado");
    expect(decoded).not.toMatch(/PIN[^\n]*\d{4}/);
  });

  it("inclui o PIN somente quando acabou de ser criado no primeiro acesso", () => {
    render(<PortalShareDialog share={{ ...existing, initialPin: "5678" }} onClose={mocks.close} />);
    expect(screen.getByText(/Primeiro acesso/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Enviar pelo WhatsApp/i });
    expect(decodeURIComponent(link.getAttribute("href"))).toContain("5678");
  });

  it("confirma envio automático em verde e mantém reenvio manual e cópia", () => {
    render(<PortalShareDialog share={{ ...existing, automaticWhatsAppStatus: "sent" }} onClose={mocks.close} />);
    expect(screen.getByText("Mensagem enviada")).toBeTruthy();
    expect(screen.getByText(/enviado automaticamente/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Enviar pelo WhatsApp/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Copiar mensagem/i })).toBeTruthy();
  });

  it("mantém ações manuais quando o envio automático falha", () => {
    render(<PortalShareDialog share={{ ...existing, automaticWhatsAppStatus: "failed" }} onClose={mocks.close} />);
    expect(screen.getByText(/Envio automático não concluído/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Enviar pelo WhatsApp/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Copiar mensagem/i })).toBeTruthy();
  });

  it("copia a mensagem preparada", async () => {
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.click(screen.getByRole("button", { name: /Copiar mensagem/i }));
    expect(mocks.copy).toHaveBeenCalledTimes(1);
    expect(String(mocks.copy.mock.calls[0][0])).toContain("https://nextflowss.com/portal?c=cycle-1");
  });

  it("oferece cópia manual se o navegador bloquear o clipboard", async () => {
    mocks.copy.mockResolvedValue(false);
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.click(screen.getByRole("button", { name: /Copiar mensagem/i }));
    const message = await screen.findByLabelText("Mensagem do portal para copiar manualmente");
    expect(message.value).toContain("https://nextflowss.com/portal?c=cycle-1");
  });

  it("fecha sem alterar credenciais", () => {
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar compartilhamento" }));
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
});
