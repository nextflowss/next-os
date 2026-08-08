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
const renderedFlowLabels = ["CRM", "Propostas", "Contratos", "Financeiro", "Ciclos", "Tarefas", "Entregáveis"];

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

function primaryFlowLinks(container) {
  return within(container).getAllByRole("link").filter((link) => primaryFlowRoutes.includes(link.getAttribute("href")));
}

afterEach(cleanup);

describe("navegação principal do OSLayout", () => {
  it("mantém a espinha dorsal CRM → Propostas → Contratos → Cobranças → Ciclos → Tarefas → Entregáveis", () => {
    expect(PRIMARY_FLOW_NAV_ITEMS.map(({ label }) => label)).toEqual(primaryFlowLabels);
    expect(PRIMARY_FLOW_NAV_ITEMS.map(({ to }) => to)).toEqual(primaryFlowRoutes);
    expect(new Set(PRIMARY_FLOW_NAV_ITEMS.map(({ to }) => to))).toHaveProperty("size", primaryFlowRoutes.length);
    expect(PRODUCTION_NAV_ITEMS.map(({ label }) => label)).toEqual(productionLabels);
    expect(PRODUCTION_NAV_ITEMS.map(({ to }) => to)).toEqual(productionRoutes);
  });

  it("renderiza a ordem correta no desktop e destaca somente a rota ativa", () => {
    const { container } = renderLayout();
    const desktopSidebar = container.querySelector("aside");
    const links = productionLinks(desktopSidebar);
    const flowLinks = primaryFlowLinks(desktopSidebar);

    expect(flowLinks.map((link) => link.textContent.trim())).toEqual(renderedFlowLabels);
    expect(within(desktopSidebar).getByRole("button", { name: "Dashboard" })).toBeTruthy();
    expect(within(desktopSidebar).queryByText("Histórico IA")).toBeNull();
    expect(links.map((link) => link.textContent.trim())).toEqual(productionLabels);
    expect(links).toHaveLength(productionRoutes.length);
    expect(links.find((link) => link.getAttribute("href") === "/os/tarefas")?.getAttribute("aria-current")).toBe("page");
    expect(flowLinks.find((link) => link.getAttribute("href") === "/os/clientes")?.getAttribute("aria-current")).toBeNull();
    expect(links[2].className).toContain("hover:bg-foreground/5");
    expect(links[1].className).toContain("focus-visible:ring-2");
    fireEvent.click(within(desktopSidebar).getByRole("button", { name: "Inteligência" }));
    expect(within(desktopSidebar).getByRole("link", { name: "Roteiros IA" }).getAttribute("href")).toBe("/os/roteiros");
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
