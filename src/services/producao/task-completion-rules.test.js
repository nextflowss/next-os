import { describe, expect, it } from "vitest";
import {
  getTaskCompletionRequirements,
  isAutoCompletableOperationalTask,
} from "./task-completion-rules";

describe("task completion rules", () => {
  it("automatiza somente etapas com evidência objetiva no ciclo", () => {
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "briefing" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "roteiro" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Agendar gravação" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "edicao" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "publicacao", titulo: "Agendar publicações" })).toBe(true);

    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "planejamento" })).toBe(false);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Gravar materiais" })).toBe(false);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", peca_conteudo_id: "p1", tipo: "roteiro" })).toBe(false);
  });

  it("só libera a tarefa de roteiro quando todos os entregáveis roteirizáveis estão vinculados", () => {
    const task = { id: "t1", ciclo_mensal_id: "c1", tipo: "roteiro", ordem: 3 };
    const pieces = [
      { id: "p1", ciclo_mensal_id: "c1", tipo_de_peca: "reels", status_roteiro: "gerado" },
      { id: "p2", ciclo_mensal_id: "c1", tipo_de_peca: "stories", status_roteiro: "" },
    ];

    const pending = getTaskCompletionRequirements({ task, tasks: [], pieces, agenda: [], cycle: {} });
    expect(pending.ready).toBe(false);
    expect(pending.missing).toContain("Vincular roteiros aos entregáveis (1/2)");

    const ready = getTaskCompletionRequirements({
      task,
      tasks: [],
      pieces: pieces.map((piece) => ({ ...piece, status_roteiro: "gerado" })),
      agenda: [],
      cycle: {},
    });
    expect(ready.ready).toBe(true);
  });

  it("considera publicado e PDF externo como roteiro já resolvido", () => {
    const task = { id: "t1", ciclo_mensal_id: "c1", tipo: "roteiro", ordem: 3 };
    const pieces = [
      { id: "p1", ciclo_mensal_id: "c1", tipo_de_peca: "reels", status_da_peca: "publicado", publicado: true },
      { id: "p2", ciclo_mensal_id: "c1", tipo_de_peca: "reels", roteiro_drive_url: "https://drive.google.com/file/d/x/view" },
    ];

    const ready = getTaskCompletionRequirements({ task, tasks: [], pieces, agenda: [], cycle: {} });
    expect(ready.ready).toBe(true);
  });

  it("considera o agendamento de gravação uma evidência suficiente para a etapa", () => {
    const task = { id: "t4", ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Agendar gravação", ordem: 4 };
    const pending = getTaskCompletionRequirements({ task, tasks: [], pieces: [], agenda: [], cycle: {} });
    expect(pending.ready).toBe(false);

    const ready = getTaskCompletionRequirements({
      task,
      tasks: [],
      pieces: [],
      agenda: [{ id: "a1", tarefa_id: "t4", ciclo_mensal_id: "c1", tipo: "gravacao", status: "agendado" }],
      cycle: {},
    });
    expect(ready.ready).toBe(true);
  });
});
