import { describe, expect, it, vi } from "vitest";
vi.mock("@/services/producao/tarefa.service", () => ({ tarefaService: { listByCycle: vi.fn() } }));
import { getPieceTaskGenerationState, getTaskTemplatesForPiece, planPieceTaskFormatReconciliation } from "./peca-task.service";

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

  it("ao trocar vídeo por carrossel arquiva somente pendências incompatíveis e preserva concluídas", () => {
    const beforePiece = { id: "peca-1", tipo_de_peca: "storytelling", responsavel_id: "owner-default" };
    const afterPiece = { ...beforePiece, tipo_de_peca: "carrossel" };
    const tasks = [
      { id: "tema", peca_conteudo_id: "peca-1", template_tarefa_id: "definir-tema", tipo: "planejamento", titulo: "Definir tema", status: "concluida", responsavel_id: "planner" },
      { id: "gravar", peca_conteudo_id: "peca-1", template_tarefa_id: "gravar-material", tipo: "gravacao", titulo: "Gravar ou separar material", status: "pendente", responsavel_id: "video" },
      { id: "editar", peca_conteudo_id: "peca-1", template_tarefa_id: "editar-video", tipo: "edicao", titulo: "Editar vídeo", status: "pendente", responsavel_id: "editor" },
      { id: "publicar", peca_conteudo_id: "peca-1", template_tarefa_id: "publicacao", tipo: "publicacao", titulo: "Publicar ou finalizar", status: "pendente", responsavel_id: "publisher" },
    ];
    const plan = planPieceTaskFormatReconciliation(beforePiece, afterPiece, tasks);

    expect(plan.archive.map((task) => task.id)).toEqual(["gravar", "editar"]);
    expect(plan.keep.map(({ task }) => task.id)).toEqual(["publicar"]);
    expect(plan.completed.map((task) => task.id)).toEqual(["tema"]);
    expect(plan.create.map((template) => template.id)).toEqual(["criar-texto", "criar-design", "revisar-arte", "aprovacao"]);
    expect(plan.assignmentsByType.publicacao).toBeUndefined();
    expect(plan.assignmentsByType.producao).toBe("owner-default");
  });

  it("arquiva também tarefa incompatível em andamento e preserva concluídas", () => {
    const beforePiece = { id: "peca-1", tipo_de_peca: "reels", responsavel_id: "owner" };
    const afterPiece = { ...beforePiece, tipo_de_peca: "carrossel" };
    const plan = planPieceTaskFormatReconciliation(beforePiece, afterPiece, [{
      id: "editing",
      peca_conteudo_id: "peca-1",
      template_tarefa_id: "editar-video",
      tipo: "edicao",
      titulo: "Editar vídeo",
      status: "em_andamento",
      responsavel_id: "editor",
    }, {
      id: "done",
      peca_conteudo_id: "peca-1",
      template_tarefa_id: "criar-roteiro",
      tipo: "roteiro",
      titulo: "Criar roteiro",
      status: "concluida",
      responsavel_id: "writer",
    }]);

    expect(plan.archive.map((task) => task.id)).toEqual(["editing"]);
    expect(plan.completed.map((task) => task.id)).toEqual(["done"]);
    expect(plan.create.some((template) => template.id === "criar-design")).toBe(true);
  });
});
