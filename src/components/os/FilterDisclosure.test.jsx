import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterDisclosure } from "./FilterDisclosure";

afterEach(cleanup);
function Harness({ clear = () => {} }) {
  const [status, setStatus] = useState("ativos");
  return <div data-testid="toolbar">
    <input aria-label="Buscar" placeholder="Buscar..." />
    <FilterDisclosure activeCount={status === "ativos" ? 0 : 1} onClear={() => { clear(); setStatus("ativos"); }}>
      <label>Status<select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="ativos">Ativos</option><option value="encerrados">Encerrados</option>
      </select></label>
    </FilterDisclosure>
  </div>;
}

describe("Filtro flutuante compartilhado", () => {
  it("abre fora do fluxo do cabecalho e mantem selecao depois de fechar", () => {
    render(<Harness />);
    const toolbar = screen.getByTestId("toolbar");
    expect(screen.queryByRole("combobox", { name: "Status" })).toBeNull();
    const trigger = screen.getByRole("button", { name: "Filtros" });
    fireEvent.click(trigger);
    const panel = screen.getByRole("dialog", { name: "Filtros" });
    expect(toolbar.contains(panel)).toBe(false);
    fireEvent.change(within(panel).getByRole("combobox", { name: "Status" }), { target: { value: "encerrados" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog", { name: "Filtros" })).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trigger);
    expect(screen.getByRole("combobox", { name: "Status" }).value).toBe("encerrados");
  });

  it("Escape fecha, devolve foco e Limpar mantem os callbacks", async () => {
    const clear = vi.fn();
    render(<Harness clear={clear} />);
    const trigger = screen.getByRole("button", { name: "Filtros" });
    fireEvent.click(trigger);
    fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "encerrados" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(clear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("combobox", { name: "Status" }).value).toBe("ativos");
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Status" }), { key: "Escape", code: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Filtros" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
