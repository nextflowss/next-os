// @ts-nocheck
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Quiz from "./Quiz";

const mocks = vi.hoisted(() => ({ capture: vi.fn() }));

vi.mock("@/services/clientes/public-lead.service", () => ({
  publicLeadService: { capture: mocks.capture },
}));

async function completeQuiz() {
  fireEvent.click(screen.getByRole("button", { name: "Iniciar análise" }));

  fireEvent.click(screen.getByRole("button", { name: "Marketing digital e tráfego pago" }));
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.change(await screen.findByPlaceholderText("Seu nome completo"), { target: { value: "Maria Silva" } });
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.change(await screen.findByPlaceholderText("seu@email.com"), { target: { value: "maria@example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.change(await screen.findByPlaceholderText("(99) 99999-9999"), { target: { value: "98999999999" } });
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.change(await screen.findByPlaceholderText("@suamarca"), { target: { value: "@maria" } });
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.change(await screen.findByPlaceholderText(/www\.suamarca/), { target: { value: "https://maria.example.com" } });
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.click(await screen.findByRole("button", { name: "Ainda não" }));
  fireEvent.click(screen.getByRole("button", { name: "Próxima" }));

  fireEvent.click(await screen.findByRole("button", { name: "Até R$10.000" }));
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
}

describe("Quiz", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("envia os dados para o CRM e só confirma quando o backend aceita", async () => {
    mocks.capture.mockResolvedValue({ accepted: true });
    render(<MemoryRouter><Quiz /></MemoryRouter>);

    await completeQuiz();

    expect(await screen.findByText("Parabéns!")).toBeTruthy();
    expect(mocks.capture).toHaveBeenCalledWith({
      necessidade_principal: "Marketing digital e tráfego pago",
      nome: "Maria Silva",
      email: "maria@example.com",
      telefone_whatsapp: "98999999999",
      instagram: "@maria",
      site: "https://maria.example.com",
      investe_em_marketing: "Ainda não",
      faturamento_mensal: "Até R$10.000",
    });
  });

  it("mostra o erro, libera o botão e permite tentar novamente sem perder respostas", async () => {
    mocks.capture
      .mockRejectedValueOnce(new Error("CRM temporariamente indisponível."))
      .mockResolvedValueOnce({ accepted: true });
    render(<MemoryRouter><Quiz /></MemoryRouter>);

    await completeQuiz();

    expect((await screen.findByRole("alert")).textContent).toContain("CRM temporariamente indisponível.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" }).disabled).toBe(false));

    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    expect(await screen.findByText("Parabéns!")).toBeTruthy();
    expect(mocks.capture).toHaveBeenCalledTimes(2);
  });
});
