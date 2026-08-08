import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import OSDocs, { OPERATION_GUIDES, PRODUCTION_SHORTCUTS } from "./OSDocs";

const expectedLabels = ["Tarefas", "Ciclos Mensais", "Peças de Conteúdo", "Roteiros IA"];
const expectedRoutes = ["/os/tarefas", "/os/ciclos", "/os/pecas", "/os/roteiros"];

afterEach(cleanup);

function renderDocs() {
  return render(
    <MemoryRouter>
      <OSDocs />
    </MemoryRouter>,
  );
}

describe("Manual de Operação do Next OS", () => {
  it("preserva os atalhos canônicos de Produção", () => {
    expect(PRODUCTION_SHORTCUTS.map(({ label }) => label)).toEqual(expectedLabels);
    expect(PRODUCTION_SHORTCUTS.map(({ to }) => to)).toEqual(expectedRoutes);

    renderDocs();

    for (const route of expectedRoutes) {
      expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === route)).toBe(true);
    }
  });

  it("troca a documentação arquitetural por treinamento passo a passo", () => {
    renderDocs();
    expect(screen.getByRole("heading", { name: "Manual de Operação do Next OS" })).toBeTruthy();
    expect(screen.getByText("Comece nesta ordem")).toBeTruthy();
    expect(screen.getAllByText("Passo a passo").length).toBeGreaterThan(1);
    expect(screen.queryByText("Mapa do fluxo")).toBeNull();
    expect(OPERATION_GUIDES.some((guide) => guide.id === "pecas" && guide.steps.some((step) => step.includes("Publicação prevista")))).toBe(true);
    expect(OPERATION_GUIDES.some((guide) => guide.id === "usuarios")).toBe(true);
  });

  it("permite buscar um procedimento específico", () => {
    renderDocs();
    fireEvent.change(screen.getByPlaceholderText("Buscar: calendário, contrato, Drive..."), { target: { value: "Drive" } });
    expect(screen.getByText("Usar a estrutura do Google Drive")).toBeTruthy();
    expect(screen.queryByText("Executar tarefas da produção")).toBeNull();
  });

  it("filtra os guias por categoria", () => {
    renderDocs();
    fireEvent.click(screen.getByRole("button", { name: "IA e conteúdo" }));
    expect(screen.getByText("Criar e recuperar Roteiros IA")).toBeTruthy();
    expect(screen.queryByText("Criar, revisar e emitir contrato")).toBeNull();
  });
});
