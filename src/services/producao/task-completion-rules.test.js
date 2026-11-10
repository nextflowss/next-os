import { describe, expect, it } from "vitest";
import {
  areTaskCompletionReferencesReady,
  getTaskCompletionRequirements,
  isAutoCompletableOperationalTask,
  requiredCompletionResources,
} from "./task-completion-rules";

describe("task completion rules", () => {
  it("automatiza somente etapas com evidência objetiva no ciclo", () => {
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "briefing" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "roteiro" })).toBe(false);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Agendar gravação" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "edicao" })).toBe(true);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "publicacao", titulo: "Agendar publicações" })).toBe(true);

    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "planejamento" })).toBe(false);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Gravar materiais" })).toBe(false);
    expect(isAutoCompletableOperationalTask({ ciclo_mensal_id: "c1", peca_conteudo_id: "p1", tipo: "roteiro" })).toBe(false);
  });

  it("permite conclusão manual do roteiro quando nenhum PDF foi criado no Next OS", () => {
    const task = { id: "t1", ciclo_mensal_id: "c1", tipo: "roteiro", ordem: 3 };
    expect(getTaskCompletionRequirements({ task, generations: [], pieces: [] }).ready).toBe(true);
    expect(getTaskCompletionRequirements({
      task,
      generations: [],
      pieces: [{ ciclo_mensal_id: "c1", tipo_de_peca: "reels", status_roteiro: "gerado" }],
    }).ready).toBe(true);
  });

  it("exige somente as referencias que participam da conclusao de cada tarefa", () => {
    const roteiro = { ciclo_mensal_id: "c1", tipo: "roteiro" };
    expect(requiredCompletionResources(roteiro)).toEqual(["Tarefa", "CicloMensal"]);
    expect(areTaskCompletionReferencesReady(roteiro, {
      Tarefa: true,
      CicloMensal: true,
      RoteiroGeracao: false,
      Projeto: false,
      Contrato: false,
      Agenda: false,
      PecaConteudo: false,
    })).toBe(true);

    expect(requiredCompletionResources({ ciclo_mensal_id: "c1", tipo: "gravacao", titulo: "Agendar gravação" }))
      .toContain("Agenda");
    expect(requiredCompletionResources({ ciclo_mensal_id: "c1", tipo: "edicao" }))
      .toContain("PecaConteudo");
  });

  it("PDF e aprovação do roteiro são opcionais para conclusão manual", () => {
    const task = { id: "t1", ciclo_mensal_id: "c1", tipo: "roteiro", ordem: 3 };
    const variants = [
      [],
      [{ ciclo_mensal_id: "c1", drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "aguardando_cliente" }],
      [{ ciclo_mensal_id: "c1", drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "ajuste_solicitado" }],
      [{ ciclo_mensal_id: "c1", drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "" }],
      [{
        ciclo_mensal_id: "c1",
        drive_cliente_pdf_url: "pdf",
        aprovacao_cliente_status: "aprovado",
        aprovacao_cliente_em: "2026-10-01",
        ultima_revisao_em: "2026-10-02",
      }],
    ];
    for (const generations of variants) {
      expect(getTaskCompletionRequirements({ task, generations, pieces: [] }).ready).toBe(true);
    }
  });

  it("preserva etapas anteriores e não conclui edição vazia", () => {
    const task = { ciclo_mensal_id: "c1", tipo: "roteiro", ordem: 3 };
    const generations = [{ ciclo_mensal_id: "c1", drive_cliente_pdf_url: "pdf", aprovacao_cliente_status: "aprovado" }];
    expect(getTaskCompletionRequirements({ task, generations, tasks: [{ ciclo_mensal_id: "c1", ordem: 2, status: "pendente" }] }).ready).toBe(false);
    expect(getTaskCompletionRequirements({ task: { ...task, tipo: "edicao" }, pieces: [] }).ready).toBe(false);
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