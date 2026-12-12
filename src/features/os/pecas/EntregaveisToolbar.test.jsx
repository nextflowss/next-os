import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntregaveisToolbar } from "./EntregaveisToolbar";

afterEach(cleanup);

function mount(props = {}) {
  const onSearchChange = vi.fn();
  const onRefresh = vi.fn();
  const onCreate = vi.fn();
  const onClearFilters = vi.fn();
  const onMonthChange = vi.fn();
  const defaultProps = {
    search: "", onSearchChange, onRefresh,
    onCreate, onClearFilters, canCreate: true,
    activeFilters: 0, isFetching: false,
    month: "30d", onMonthChange,
  };
  const all = { ...defaultProps, ...props };
  const rendered = render(
    <EntregaveisToolbar {...all}>
      <label htmlFor="status-entregaveis">Status</label>
      <select id="status-entregaveis" defaultValue="ativos">
        <option value="ativos">Ativos</option>
        <option value="cancelado">Cancelados</option>
      </select>
    </EntregaveisToolbar>
  );
  return { ...rendered, ...all };
}

describe("cabecalho piloto de Entregaveis", () => {
  it("mostra titulo, busca, filtros recolhidos e acoes na mesma area", () => {
    const { container } = mount();
    const header = container.querySelector("header.os-deliverables-toolbar");
    expect(header).toBeTruthy();
    expect(within(header).getByRole("heading", { name: "Entregáveis" })).toBeTruthy();
    expect(within(header).getByRole("searchbox", { name: "Buscar entregáveis" })).toBeTruthy();
    const period = within(header).getByRole("combobox", { name: "Período dos entregáveis" });
    expect(period.value).toBe("30d");
    expect(within(period).getByRole("option", { name: "Últimos 30 dias" })).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Atualizar entregáveis" })).toBeTruthy();
    expect(within(header).getByRole("button", { name: "Novo entregável" })).toBeTruthy();
    const trigger = within(header).getByRole("button", { name: "Filtros" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog", { name: "Filtros" })).toBeNull();
    expect(within(header).queryByText("Entregáveis do ciclo · produção, aprovação e publicação")).toBeNull();
    fireEvent.click(trigger);
    const filters = screen.getByRole("dialog", { name: "Filtros" });
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(header.contains(filters)).toBe(false);
    expect(within(filters).getByRole("combobox", { name: "Status" })).toBeTruthy();
  });

  it("preserva handlers de pesquisa, atualizacao, novo e limpar filtros", () => {
    const ui = mount({ activeFilters: 2 });
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar entregáveis" }), { target: { value: "reel" } });
    expect(ui.onSearchChange).toHaveBeenCalledWith("reel");
    fireEvent.change(screen.getByRole("combobox", { name: "Período dos entregáveis" }), { target: { value: "15d" } });
    expect(ui.onMonthChange).toHaveBeenCalledWith("15d");
    fireEvent.click(screen.getByRole("button", { name: "Atualizar entregáveis" }));
    expect(ui.onRefresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Novo entregável" }));
    expect(ui.onCreate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Filtros"));
    fireEvent.click(screen.getByRole("button", { name: /Limpar filtros/i }));
    expect(ui.onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("compartilha o cabeçalho e permite limpar a pesquisa sem redefinir o período", () => {
    const ui=mount({search:"reel"});
    expect(ui.container.querySelector("header.os-list-toolbar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button",{name:"Limpar busca"}));
    expect(ui.onSearchChange).toHaveBeenCalledWith("");
    expect(ui.onMonthChange).not.toHaveBeenCalled();
  });
  it("permite informar inicio e fim de periodo personalizado", () => {
    const onDateFromChange = vi.fn();
    const onDateToChange = vi.fn();
    mount({ month: "custom", dateFrom: "2026-11-01", dateTo: "2026-11-18", onDateFromChange, onDateToChange });
    fireEvent.change(screen.getByLabelText("Início do período personalizado"), { target: { value: "2026-11-04" } });
    fireEvent.change(screen.getByLabelText("Fim do período personalizado"), { target: { value: "2026-11-20" } });
    expect(onDateFromChange).toHaveBeenCalledWith("2026-11-04");
    expect(onDateToChange).toHaveBeenCalledWith("2026-11-20");
  });
  
  it("preserva contexto de deep-link e bloqueia filtro de periodo dentro dele", () => {
    mount({ month: "todos", monthLocked: true });
    expect(screen.getByRole("combobox", { name: "Período dos entregáveis" }).disabled).toBe(true);
  });

  it("respeita a permissao de criar e bloqueia atualizar enquanto sincroniza", () => {
    mount({ canCreate: false, isFetching: true });
    expect(screen.queryByRole("button", { name: "Novo entregável" })).toBeNull();
    const refresh = screen.getByRole("button", { name: "Atualizar entregáveis" });
    expect(refresh.disabled).toBe(true);
    fireEvent.click(refresh);
  });
});
