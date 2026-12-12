import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CompactFilterSelect, ListToolbar } from "./ListToolbar";

afterEach(cleanup);
describe("Cabecalhos compactos", () => {
  it("busca e seletor compartilham a linha sem reduzir o nome Inadimplentes", () => {
    const change = vi.fn();
    const search = vi.fn();
    const { container } = render(<ListToolbar title="Contratos" search="" onSearchChange={search} searchLabel="Buscar contratos"
      controls={<CompactFilterSelect label="Status dos contratos" value="ativo" onChange={change}
        options={[{ id: "ativo", label: "Ativos" }, { id: "inadimplente", label: "Inadimplentes" }]} />} />);
    const row = container.querySelector(".os-list-toolbar-controls");
    const input = screen.getByRole("searchbox", { name: "Buscar contratos" });
    const select = screen.getByRole("combobox", { name: "Status dos contratos" });
    expect(row.contains(input)).toBe(true);
    expect(row.contains(select)).toBe(true);
    expect(select.style.width).toBe("17ch");
    expect(input.getAttribute("placeholder")).toBe("Buscar...");
    fireEvent.change(input, { target: { value: "Loja" } });
    expect(search).toHaveBeenCalledWith("Loja");
    fireEvent.change(select, { target: { value: "inadimplente" } });
    expect(change).toHaveBeenCalledWith("inadimplente");
  });
  it("oferece limpar busca ativa sem duplicar a lógica de cada página", () => {
    const change = vi.fn();
    render(<ListToolbar title="Projetos" search="Site" onSearchChange={change} />);
    fireEvent.click(screen.getByRole("button",{name:"Limpar busca"}));
    expect(change).toHaveBeenCalledWith("");
  });
  it("mantem a acao acessivel de limpar a busca financeira", () => {
    const clear = vi.fn();
    render(<ListToolbar title="Contas a receber" search="cliente" onSearchChange={() => {}} onClearSearch={clear}
      clearSearchLabel="Limpar busca de cliente" />);
    fireEvent.click(screen.getByRole("button", { name: "Limpar busca de cliente" }));
    expect(clear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("searchbox").className).toContain("pr-9");
  });
});
