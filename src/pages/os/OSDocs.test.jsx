import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";
import OSDocs, { PRODUCTION_SHORTCUTS } from "./OSDocs";

const expectedLabels = ["Tarefas", "Ciclos Mensais", "Peças de Conteúdo", "Roteiros IA"];
const expectedRoutes = ["/os/tarefas", "/os/ciclos", "/os/pecas", "/os/roteiros"];

afterEach(cleanup);

describe("atalhos de Produção da Documentação", () => {
  it("prioriza Tarefas e preserva labels e URLs canônicas", () => {
    expect(PRODUCTION_SHORTCUTS.map(({ label }) => label)).toEqual(expectedLabels);
    expect(PRODUCTION_SHORTCUTS.map(({ to }) => to)).toEqual(expectedRoutes);

    render(
      <MemoryRouter>
        <OSDocs />
      </MemoryRouter>,
    );

    const renderedLinks = screen.getAllByRole("link").filter((link) => expectedRoutes.includes(link.getAttribute("href")));
    expect(renderedLinks.map((link) => link.getAttribute("href"))).toEqual(expectedRoutes);
    expect(renderedLinks.map((link) => link.querySelector("p")?.textContent)).toEqual(expectedLabels);
  });
});
