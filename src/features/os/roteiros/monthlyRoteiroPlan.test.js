import { describe, expect, it } from "vitest";
import { buildMonthlyRoteiroRequest, countMonthlyPautas, getMonthlyRoteiroPlan } from "./monthlyRoteiroPlan";

const cycleId = "ciclo-outubro";
const cicloId = cycleId;
const item = (id, status = "roteiro", extra = {}) => ({
  id, ciclo_mensal_id: cycleId, nome_peca: "Reel " + id,
  tipo_de_peca: "reels", status_da_peca: status, ordem_da_peca: Number(id), ...extra,
});

describe("planejamento seguro dos roteiros do mês", () => {
  it("não confunde seis pautas com a quantidade de vídeos contratados", () => {
    expect(countMonthlyPautas([
      "1. Pauta um", "2. Pauta dois", "3. Pauta três",
      "4. Pauta quatro", "5. Pauta cinco", "6. Pauta seis",
    ].join("\n"))).toBe(6);
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      tarefas: [{ ciclo_mensal_id: cycleId, tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos no Roteiros IA" }],
      geracoes: [],
    });
    expect(plan).toMatchObject({ mode: "task", total: 4, generated: 0, pendingCount: 4, canGenerate: true });
    expect(buildMonthlyRoteiroRequest(plan)).toContain("exatamente 4 roteiros");
  });

  it("não duplica os quatro roteiros já registrados no ciclo de outubro", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      tarefas: [{ ciclo_mensal_id: cycleId, tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos no Roteiros IA" }],
      geracoes: [{ id: "g1", ciclo_mensal_id: cycleId, quantidade_roteiros: 4 }],
    });
    expect(plan).toMatchObject({ mode: "task", total: 4, generated: 4, pendingCount: 0, canGenerate: false });
    expect(buildMonthlyRoteiroRequest(plan)).toBe("");
  });

  it("gera só os entregáveis que ainda estão sem roteiro, preservando a ordem", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      pecas: [
        item("4", "roteiro", { status_roteiro: "gerado" }),
        item("2", "producao"),
        item("1", "publicado", { publicado: true }),
        item("3", "roteiro"),
        item("5", "cancelado"),
        item("6", "roteiro", { arquivado: true }),
      ],
      tarefas: [{ ciclo_mensal_id: cycleId, tipo: "roteiro", titulo: "Criar roteiros dos 6 vídeos" }],
      geracoes: [],
    });
    expect(plan).toMatchObject({ mode: "pieces", total: 4, generated: 2, pendingCount: 2, canGenerate: true });
    expect(plan.pendingPieces.map(piece => piece.id)).toEqual(["2", "3"]);
    const prompt = buildMonthlyRoteiroRequest(plan, { clientName: "Top Fit", monthName: "Outubro" });
    expect(prompt).toContain("exatamente 2 roteiros");
    expect(prompt).toContain("Reel 2");
    expect(prompt).toContain("Reel 3");
    expect(prompt).not.toContain("Reel 4");
    expect(prompt).toContain("referência inicial de planejamento");
    expect(prompt).toContain("Instruções mais recentes e explícitas do usuário têm prioridade");
    expect(prompt).toContain("não"); // proteção contra invenção e duplicação
  });

  it("bloqueia geração quando roteiros antigos não foram associados aos entregáveis", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      pecas: [item("1"), item("2"), item("3")],
      geracoes: [{ ciclo_mensal_id: cycleId, quantidade_roteiros: 2, peca_conteudo_id: "" }],
    });
    expect(plan).toMatchObject({ mode: "pieces", pendingCount: 3, unlinkedCount: 2, needsReconciliation: true, canGenerate: false });
    expect(buildMonthlyRoteiroRequest(plan)).toBe("");
  });

  it("desconta gerações individuais associadas ao entregável", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      pecas: [item("1"), item("2")],
      geracoes: [{ ciclo_mensal_id: cycleId, peca_conteudo_id: "1", quantidade_roteiros: 1 }],
    });
    expect(plan).toMatchObject({ total: 2, generated: 1, pendingCount: 1, canGenerate: true });
    expect(plan.pendingPieces[0].id).toBe("2");
  });

  it("reconhece sobras de um pacote de quatro sem gerar novamente as anteriores", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      tarefas: [{ ciclo_mensal_id: cycleId, tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos" }],
      geracoes: [{ ciclo_mensal_id: cycleId, quantidade_roteiros: 3, peca_conteudo_id: "" }],
    });
    expect(plan).toMatchObject({ total: 4, generated: 3, pendingCount: 1, canGenerate: true });
    expect(buildMonthlyRoteiroRequest(plan)).toContain("exatamente 1 roteiro");
  });

  it("considera o histórico completo quando não há entregáveis individuais no ciclo", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      tarefas: [{ ciclo_mensal_id: cycleId, tipo: "roteiro", titulo: "Criar roteiros dos 4 vídeos" }],
      geracoes: [
        { ciclo_mensal_id: cycleId, peca_conteudo_id: "peca-antiga", quantidade_roteiros: 2 },
        { ciclo_mensal_id: cycleId, peca_conteudo_id: "", quantidade_roteiros: 1 },
      ],
    });
    expect(plan).toMatchObject({ total: 4, generated: 3, pendingCount: 1, canGenerate: true });
  });

  it("não inventa quantidade quando não há tarefa ou entregáveis vinculados", () => {
    const plan = getMonthlyRoteiroPlan({ cicloId, tarefas: [], geracoes: [] });
    expect(plan).toMatchObject({ mode: "unknown", total: 0, pendingCount: 0, canGenerate: false });
    expect(buildMonthlyRoteiroRequest(plan)).toBe("");
  });

  it("não mistura gerações de ciclos diferentes ou peças não roteirizáveis", () => {
    const plan = getMonthlyRoteiroPlan({
      cicloId,
      pecas: [
        item("1", "roteiro"),
        item("2", "roteiro", { tipo_de_peca: "imagem_estatica" }),
        item("3", "roteiro", { ciclo_mensal_id: "outro-ciclo" }),
      ],
      geracoes: [{ ciclo_mensal_id: "outro-ciclo", quantidade_roteiros: 99 }],
    });
    expect(plan).toMatchObject({ mode: "pieces", total: 1, pendingCount: 1, canGenerate: true });
  });
});
