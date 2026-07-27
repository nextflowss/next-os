import { describe, expect, it, vi } from "vitest";
vi.mock("@/services/producao/tarefa.service", () => ({ tarefaService: { listByCycle: vi.fn() } }));
import { getPieceTaskGenerationState, getTaskTemplatesForPiece } from "./peca-task.service";

const piece = { id: "peca-1", tipo_de_peca: "stories" };

describe("estado de geração de tarefas por peça", () => {
  it("nenhuma tarefa exibe geração completa a fazer", () => {
    expect(getPieceTaskGenerationState(piece, []).status).toBe("none");
  });

  it("tarefas de outra peça ou só com mesmo título não contam como duplicata", () => {
    const template = getTaskTemplatesForPiece(piece)[0];
    const state = getPieceTaskGenerationState(piece, [
      { peca_conteudo_id: "outra-peca", tipo: template.tipo, template_tarefa_id: template.id, titulo: template.titulo },
      { peca_conteudo_id: "peca-1", tipo: "outro", titulo: template.titulo },
    ]);
    expect(state.status).toBe("none");
  });

  it("parte existente resulta em Completar tarefas e somente templates ausentes", () => {
    const templates = getTaskTemplatesForPiece(piece);
    const state = getPieceTaskGenerationState(piece, [{
      peca_conteudo_id: piece.id,
      tipo: templates[0].tipo,
      template_tarefa_id: templates[0].id,
      titulo: templates[0].titulo,
    }]);
    expect(state.status).toBe("partial");
    expect(state.existingCount).toBe(1);
    expect(state.missingTemplates).toHaveLength(templates.length - 1);
  });

  it("todos os templates vinculados removem a ação de geração", () => {
    const tasks = getTaskTemplatesForPiece(piece).map((template) => ({
      peca_conteudo_id: piece.id,
      tipo: template.tipo,
      template_tarefa_id: template.id,
      titulo: template.titulo,
    }));
    expect(getPieceTaskGenerationState(piece, tasks).status).toBe("complete");
  });
});
