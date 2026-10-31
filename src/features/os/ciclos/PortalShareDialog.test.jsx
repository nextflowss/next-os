import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  copy: vi.fn(),
  close: vi.fn(),
}));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));
vi.mock("@/lib/clipboard", () => ({
  copyTextToClipboard: mocks.copy,
}));

import { PortalShareDialog } from "./PortalShareDialog";

const existing = {
  phone: "5598999999999",
  cliente: { id: "cliente-1", nome: "Cliente Exemplo" },
  clientId: "cliente-1",
  token: "token-sem-exposicao",
  url: "https://nextflowss.com/acompanhar/portal-teste",
  initialPin: "",
};

describe("Compartilhamento seguro do Portal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.copy.mockResolvedValue(true);
  });

  it("preserva o PIN existente e permite enviar o link imediatamente sem informar senha", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => {
      throw new Error("Não deveria abrir janela vazia.");
    });
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);

    expect(screen.getByText(/já tem PIN cadastrado/)).toBeTruthy();
    expect(screen.getByText(/Não é necessário criar uma nova senha/)).toBeTruthy();
    const withoutPin = screen.getByRole("link", { name: /WhatsApp sem PIN/i });
    const decoded = decodeURIComponent(withoutPin.getAttribute("href"));
    expect(decoded).toContain("https://nextflowss.com/acompanhar/portal-teste");
    expect(decoded).toContain("use o código já enviado pela Next");
    expect(withoutPin.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("button", { name: "Compartilhar com PIN" }).disabled).toBe(true);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("confere o PIN atual e habilita compartilhamento direto quando válido", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true, valid: true } });
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);

    fireEvent.change(screen.getByLabelText("PIN atual do Portal"), { target: { value: "1234" } });
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith("cycleShare", {
      operation: "verify_share_pin",
      clientId: "cliente-1",
      pin: "1234",
    }));
    const withPin = await screen.findByRole("link", { name: /Compartilhar com PIN/i });
    expect(decodeURIComponent(withPin.getAttribute("href"))).toContain("*PIN:* 1234");
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.copy).not.toHaveBeenCalled();
    expect(screen.getByText(/PIN conferido/)).toBeTruthy();
  });

  it("avisa PIN divergente sem HTTP 401, sem bloquear o envio sem senha ou trocar o PIN", async () => {
    mocks.invoke.mockResolvedValue({ data: { ok: true, valid: false } });
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);

    fireEvent.change(screen.getByLabelText("PIN atual do Portal"), { target: { value: "1111" } });
    expect(await screen.findByText(/PIN informado não confere com o já cadastrado/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /WhatsApp sem PIN/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Compartilhar com PIN" }).disabled).toBe(true);
    expect(mocks.invoke.mock.calls.every(call => call[1].operation === "verify_share_pin")).toBe(true);
  });

  it("mostra mensagem de login expirado e não abre WhatsApp automaticamente após erro 401", async () => {
    mocks.invoke.mockRejectedValue({
      response: { status: 401, data: { error: "Request failed with status code 401", code: "NOT_AUTHENTICATED" } },
    });
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.change(screen.getByLabelText("PIN atual do Portal"), { target: { value: "4321" } });

    expect(await screen.findByText(/Sua sessão administrativa expirou/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Compartilhar com PIN" }).disabled).toBe(true);
    expect(screen.getByRole("link", { name: /WhatsApp sem PIN/i })).toBeTruthy();
  });

  it("PIN inicial criado uma única vez permite compartilhar sem nova validação", () => {
    render(<PortalShareDialog share={{ ...existing, initialPin: "5678" }} onClose={mocks.close} />);
    expect(screen.getByText(/Primeiro acesso: o PIN foi configurado/)).toBeTruthy();
    expect(screen.queryByLabelText("PIN atual do Portal")).toBeNull();
    expect(decodeURIComponent(screen.getByRole("link", { name: /Compartilhar com PIN/i }).getAttribute("href")))
      .toContain("*PIN:* 5678");
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("oferece cópia manual se o navegador bloquear o clipboard", async () => {
    mocks.copy.mockResolvedValue(false);
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.click(screen.getByRole("button", { name: /Copiar mensagem sem PIN/i }));
    const message = await screen.findByLabelText("Mensagem do portal para copiar manualmente");
    expect(message.value).toContain("https://nextflowss.com/acompanhar/portal-teste");
  });

  it("fecha modal sem redefinir senha", () => {
    render(<PortalShareDialog share={existing} onClose={mocks.close} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar compartilhamento" }));
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
