import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NextOSLanding from "./NextOSLanding";

const plans = [
  ["Start", 3, 2, 127],
  ["Business", 10, 5, 297],
  ["Pro", 20, 15, 597],
  ["Pro Max", 40, 30, 997],
];

function view(sales) {
  return render(<MemoryRouter><NextOSLanding sales={sales} /></MemoryRouter>);
}

function plan(name) {
  const article = screen.getByRole("heading", { name: (accessibleName) => accessibleName === name }).closest("article");
  if (!(article instanceof HTMLElement)) throw new Error("Cartão do plano não encontrado");
  return within(article);
}

beforeEach(() => vi.spyOn(window, "scrollTo").mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("catálogo comercial do Next OS", () => {
  it("apresenta a divisão nativa sem transformar a homologação em compra", () => {
    const start = vi.fn();
    view({ native: true, start });

    for (const [name, internalUsers, , amount] of plans) {
      const card = plan(name);
      expect(card.getByText(`Até ${internalUsers} usuários internos`)).toBeTruthy();
      expect(card.getByText("Portal do Cliente sem ocupar vaga interna")).toBeTruthy();
      expect(card.getByText("Cobranças recorrentes de contratos ativos")).toBeTruthy();
      expect(card.getByText(new RegExp(`^R\\$\\s*${amount}$`))).toBeTruthy();
      expect(card.getByRole("button", { name: "Testar 7 dias grátis" })).toBeTruthy();
    }
    expect(plan("Business").getByText("Recomendado")).toBeTruthy();
    expect(plan("Pro").getByText(/Em homologação/)).toBeTruthy();
    expect(plan("Pro Max").getByText(/Em homologação/)).toBeTruthy();
    expect(screen.getByText("Catálogo em homologação. O checkout depende da liberação do ambiente.")).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
  });

  it("mantém os limites e o destaque do catálogo legado até o cutover", () => {
    view({ start: vi.fn() });

    for (const [name, , legacyUsers] of plans) {
      expect(plan(name).getByText(`Até ${legacyUsers} usuários`)).toBeTruthy();
      expect(plan(name).queryByText("Cobranças recorrentes de contratos ativos")).toBeNull();
    }
    expect(plan("Pro").getByText("Mais escolhido")).toBeTruthy();
    expect(screen.queryByText(/Catálogo em homologação/)).toBeNull();
  });

  it("preserva a escolha, os termos do Stripe e o erro de liberação do backend", async () => {
    const start = vi.fn().mockRejectedValue(new Error("Checkout ainda não liberado."));
    view({ native: true, start, resetStartIntent: vi.fn() });

    fireEvent.click(plan("Business").getByRole("button", { name: "Testar 7 dias grátis" }));
    expect(start).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Plano Business" })).toBeTruthy();
    expect(screen.getByText(/primeira cobrança acontece somente após o fim do teste/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Nome da empresa"), { target: { value: "Agência de teste" } });
    fireEvent.change(screen.getByLabelText("Seu nome"), { target: { value: "Equipe de teste" } });
    const email = screen.getByLabelText("E-mail do administrador");
    fireEvent.change(email, { target: { value: "qa@example.invalid" } });
    fireEvent.submit(email.closest("form"));

    expect(await screen.findByText("Checkout ainda não liberado.")).toBeTruthy();
    expect(start).toHaveBeenCalledExactlyOnceWith({
      plano: "business",
      empresaNome: "Agência de teste",
      adminNome: "Equipe de teste",
      adminEmail: "qa@example.invalid",
    });
  });
});
