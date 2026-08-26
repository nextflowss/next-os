import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorialCalendar } from "./EditorialCalendar";
import { getPecaDefaultValues, pecaFormSchema } from "./peca.schema";

const clientes = [{ id: "client-1", nome: "Cliente Um" }];
const ciclos = [{ id: "cycle-1", cliente_id: "client-1", nome_ciclo: "Agosto" }];

function piece(overrides = {}) {
  return {
    id: "piece-1",
    nome_peca: "Reel institucional",
    cliente_id: "client-1",
    ciclo_mensal_id: "cycle-1",
    status_da_peca: "producao",
    data_publicacao_prevista: "2026-08-12",
    ordem_da_peca: 1,
    ...overrides,
  };
}

function renderCalendar(pecas, props = {}) {
  return render(
    <EditorialCalendar
      pecas={pecas}
      getClienteById={(id) => clientes.find((item) => item.id === id)}
      getCicloById={(id) => ciclos.find((item) => item.id === id)}
      responsibleDirectory={[]}
      onEdit={props.onEdit || vi.fn()}
      onCreateAtDate={props.onCreateAtDate || vi.fn()}
      canCreate={props.canCreate ?? true}
      initialMonth={new Date(2026, 7, 1, 12)}
    />
  );
}

afterEach(() => cleanup());

describe("EditorialCalendar", () => {
  it("preserva publicação prevista no contrato do formulário sem confundir com prazo", () => {
    const defaults = getPecaDefaultValues(piece({ prazo: "2026-08-10" }));
    expect(defaults.prazo).toBe("2026-08-10");
    expect(defaults.data_publicacao_prevista).toBe("2026-08-12");
    expect(pecaFormSchema.parse({
      ...defaults,
      canal: "Instagram",
      tipo_de_peca: "reels",
      responsavel_id: "responsavel-1",
    }).data_publicacao_prevista).toBe("2026-08-12");
  });

  it("separa publicação prevista do prazo operacional e lista entregáveis sem data", () => {
    renderCalendar([
      piece(),
      piece({ id: "piece-2", nome_peca: "Carrossel sem agenda", data_publicacao_prevista: "", prazo: "2026-08-20" }),
    ]);

    expect(screen.getAllByText("Reel institucional").length).toBeGreaterThan(0);
    expect(screen.getByText("Sem data de publicação")).toBeTruthy();
    expect(screen.getByText("Carrossel sem agenda")).toBeTruthy();
    expect(screen.getByText("Publicação prevista é independente do prazo operacional do entregável.")).toBeTruthy();
  });

  it("abre entregável existente ao clicar no evento", () => {
    const onEdit = vi.fn();
    renderCalendar([piece()], { onEdit });
    fireEvent.click(screen.getAllByText("Reel institucional")[0]);
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: "piece-1" }));
  });

  it("permite iniciar novo entregável já com a data do calendário", () => {
    const onCreateAtDate = vi.fn();
    renderCalendar([], { onCreateAtDate });
    fireEvent.click(screen.getByLabelText("Criar entregável em 2026-08-12"));
    expect(onCreateAtDate).toHaveBeenCalledWith("2026-08-12");
  });

  it("não oferece criação quando o perfil não pode criar entregáveis", () => {
    renderCalendar([], { canCreate: false });
    expect(screen.queryByLabelText("Criar entregável em 2026-08-12")).toBeNull();
  });
});
