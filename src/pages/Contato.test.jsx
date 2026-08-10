// @ts-nocheck
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Contato from "./Contato";

const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@/api/base44Client", () => ({
  base44: { functions: { invoke: mocks.invoke } },
}));

describe("Contato", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("só confirma a mensagem depois do envio real", async () => {
    mocks.invoke.mockResolvedValue({ data: { sent: true, confirmationSent: true } });
    render(<MemoryRouter><Contato /></MemoryRouter>);

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "Jacob Moraes" } });
    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), { target: { value: "jacob@example.com" } });
    fireEvent.change(screen.getByPlaceholderText(/Conta um pouco/), { target: { value: "Quero conversar sobre um projeto." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    expect(await screen.findByText("Mensagem enviada!")).toBeTruthy();
    expect(mocks.invoke).toHaveBeenCalledWith("capturePublicLead", {
      operation: "contact",
      nome: "Jacob Moraes",
      email: "jacob@example.com",
      mensagem: "Quero conversar sobre um projeto.",
      website: "",
    });
  });

  it("mostra o erro e mantém o formulário quando o envio falha", async () => {
    mocks.invoke.mockRejectedValue({ response: { data: { error: "Falha ao enviar." } } });
    render(<MemoryRouter><Contato /></MemoryRouter>);

    fireEvent.change(screen.getByPlaceholderText("Seu nome completo"), { target: { value: "Jacob Moraes" } });
    fireEvent.change(screen.getByPlaceholderText("seu@email.com"), { target: { value: "jacob@example.com" } });
    fireEvent.change(screen.getByPlaceholderText(/Conta um pouco/), { target: { value: "Mensagem válida." } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Falha ao enviar."));
    expect(screen.queryByText("Mensagem enviada!")).toBeNull();
  });
});
