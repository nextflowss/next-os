import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ user: { full_name: "Pessoa Teste", role: "admin" } }),
}));
vi.mock("@/api/base44Client", () => ({
  base44: { auth: { logout: vi.fn() } },
}));
vi.mock("../NextLogo", () => ({ default: () => <span>Next OS</span> }));
vi.mock("../ThemeToggle", () => ({ default: () => <button type="button">Tema</button> }));

import OSLayout, { PRIMARY_FLOW_NAV_ITEMS, PRODUCTION_NAV_ITEMS } from "./OSLayout";

const productionRoutes = ["/os/ciclos", "/os/tarefas", "/os/pecas"];
const productionLabels = ["Ciclos", "Tarefas", "Entregáveis"];
const primaryFlowRoutes = ["/os/clientes", "/os/propostas", "/os/contratos", "/os/financeiro", "/os/ciclos", "/os/tarefas", "/os/pecas"];
const primaryFlowLabels = ["CRM", "Propostas", "Contratos", "Cobranças", "Ciclos", "Tarefas", "Entregáveis"];

function LocationProbe() {
  const { pathname } = useLocation();
  return <output data-testid="pathname">{pathname}</output>;
}

function renderLayout(pathname = "/os/tarefas") {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <LocationProbe />
      <OSLayout />
    </MemoryRouter>,
  );
}

function productionLinks(container) {
  return within(container).getAllByRole("link").filter((link) => productionRoutes.includes(link.getAttribute("href")));
}

afterEach(cleanup);

describe("navegação de Produção do OSLayout", () => {
  it("mantém ordem, labels, URLs e itens únicos na configuração canônica", () => {
    expect(PRODUCTION_NAV_ITEMS.map(({ label }) => label)).toEqual(productionLabels);
    expect(PRODUCTION_NAV_ITEMS.map(({ to }) => to)).toEqual(productionRoutes);
    expect(new Set(PRODUCTION_NAV_ITEMS.map(({ to }) => to))).toHaveProperty("size", productionRoutes.length);
    expect(PRODUCTION_NAV_ITEMS.map(({ section }) => section || null)).toEqual([
      null,
      null,
      "Planejamento",
      "Execução",
      "Entregável",
      "Entregável",
    ]);
  });

  it("renderiza a ordem correta no desktop e destaca somente a rota ativa", () => {
    const { container } = renderLayout();
    const desktopSidebar = container.querySelector("aside");
    const links = productionLinks(desktopSidebar);

    expect(links.map((link) => link.textContent.trim())).toEqual(productionLabels);
    expect(links).toHaveLength(productionRoutes.length);
    expect(links.find((link) => link.getAttribute("href") === "/os/tarefas")?.getAttribute("aria-current")).toBe("page");
    expect(links.find((link) => link.getAttribute("href") === "/os")?.getAttribute("aria-current")).toBeNull();
    expect(links[4].className).toContain("hover:bg-foreground/5");
    expect(links[3].className).toContain("focus-visible:ring-2");
  });

  it("repete a mesma ordem no mobile e navega pelas URLs preservadas", () => {
    const { container } = renderLayout("/os/ciclos");

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const sidebars = container.querySelectorAll("aside");
    const mobileLinks = productionLinks(sidebars[1]);

    expect(mobileLinks.map((link) => link.textContent.trim())).toEqual(productionLabels);
    fireEvent.click(mobileLinks.find((link) => link.getAttribute("href") === "/os/pecas"));
    expect(screen.getByTestId("pathname").textContent).toBe("/os/pecas");
  });

  it("preserva labels acessíveis quando o menu desktop está recolhido", () => {
    const { container } = renderLayout();
    const desktopSidebar = container.querySelector("aside");

    fireEvent.click(within(desktopSidebar).getByRole("button", { name: "Recolher menu lateral" }));
    const links = productionLinks(desktopSidebar);

    expect(desktopSidebar.className).toContain("w-16");
    expect(links.map((link) => link.getAttribute("title"))).toEqual(productionLabels);

    fireEvent.click(screen.getByRole("button", { name: "Abrir menu" }));
    const mobileSidebar = container.querySelectorAll("aside")[1];
    expect(productionLinks(mobileSidebar).map((link) => link.textContent.trim())).toEqual(productionLabels);
  });
});
