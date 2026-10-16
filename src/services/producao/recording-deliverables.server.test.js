import { describe, it, expect, vi } from "vitest";
import {
  cyclePieceBlueprints, ensureCycleDeliverablesOnServer,
  isRecordingHandoffTask, isCycleEditingHandoffTask,
} from "../../../base44/shared/recording-deliverables.ts";

function fixture({
  product = { nome_produto: "Plano Essentials", qtd_videos: 4 },
  existing = [], otherTasks = [],
} = {}) {
  const cycle = {
    id: "cycle-1", empresa_id: "company-1", produto_id: "product-1",
    cliente_id: "client-1", responsavel_id: "owner-cycle", prazo_do_mes: "2026-10-31",
  };
  const recording = {
    id: "recording-1", empresa_id: "company-1", ciclo_mensal_id: "cycle-1",
    tipo: "gravacao", titulo: "Gravar materiais para edicao", status: "concluida",
  };
  const editing = { id: "editing-1", tipo: "edicao", status: "pendente", responsavel_id: "owner-editor" };
  const pieces = [...existing];
  let nextId = 1;
  const entities = {
    CicloMensal: { get: vi.fn(async () => cycle) },
    Catalogo: { get: vi.fn(async () => ({ ...product, id: "product-1", empresa_id: "company-1" })) },
    // O handoff também consulta pacotes aprovados; aqui não existe nenhum.
    // Simular uma consulta vazia é diferente de simular uma falha de rede.
    RoteiroGeracao: { filter: vi.fn(async () => []) },
    Tarefa: { filter: vi.fn(async () => [recording, editing, ...otherTasks]) },
    PecaConteudo: {
      filter: vi.fn(async () => [...pieces]),
      create: vi.fn(async (data) => {
        const piece = { ...data, id: `new-${nextId++}` };
        pieces.push(piece);
        return piece;
      }),
    },
  };
  return { entities, cycle, recording, pieces };
}

const ensure = (fixture, task = fixture.recording, afterCreate) =>
  ensureCycleDeliverablesOnServer({ entities: fixture.entities, task, empresaId: "company-1", afterCreate });

describe("geracao duravel de entregaveis apos gravacao", () => {
  it("preserva os formatos e quantidades do produto atual e dos pacotes legados", () => {
    expect(cyclePieceBlueprints({ qtd_videos: 4 }).map((piece) => piece.name))
      .toEqual(["Reel 01", "Reel 02", "Reel 03", "Reel 04"]);
    expect(cyclePieceBlueprints({ entregaveis: [
      { nome: "Storytelling", tipo: "storytelling", quantidade: 2 },
      { nome: "Card", tipo: "carrossel", quantidade: 1 },
    ] }).map((piece) => piece.name))
      .toEqual(["Storytelling 01", "Storytelling 02", "Card"]);
    expect(() => cyclePieceBlueprints({ qtd_videos: 121 })).toThrow(/limite/);
  });

  it("distingue gravacao efetiva de agendamento e de tarefas de edicao", () => {
    const task = { tipo: "gravacao", ciclo_mensal_id: "cycle-1", titulo: "Gravar materiais" };
    expect(isRecordingHandoffTask(task)).toBe(true);
    expect(isRecordingHandoffTask({ ...task, titulo: "Agendar gravação" })).toBe(false);
    expect(isRecordingHandoffTask({ ...task, titulo: "Definir data/hora da gravação" })).toBe(false);
    expect(isCycleEditingHandoffTask({ ...task, tipo: "edicao" })).toBe(true);
  });

  it("cria apenas as pecas faltantes e reutiliza as existentes ao repetir", async () => {
    const state = fixture({ existing: [{
      id: "already-1", nome_peca: "Reel 01", tipo_de_peca: "reels",
      status_da_peca: "producao", ordem_da_peca: 1,
    }] });
    const audit = vi.fn(async () => undefined);
    const first = await ensure(state, state.recording, audit);
    expect(first.created).toHaveLength(3);
    expect(first.skipped).toBe(1);
    expect(first.warning).toBe("");
    expect(state.entities.PecaConteudo.create).toHaveBeenCalledTimes(3);
    expect(audit).toHaveBeenCalledTimes(3);
    expect(state.pieces.map((piece) => piece.nome_peca).sort())
      .toEqual(["Reel 01", "Reel 02", "Reel 03", "Reel 04"]);
    expect(first.created.every((piece) => piece.responsavel_id === "owner-editor")).toBe(true);
    const again = await ensure(state);
    expect(again.created).toHaveLength(0);
    expect(again.skipped).toBe(4);
    expect(state.entities.PecaConteudo.create).toHaveBeenCalledTimes(3);
  });

  it("libera o lote na primeira gravação em andamento, mesmo com outra gravação pendente", async () => {
    const state = fixture({ otherTasks: [{
      id: "recording-2", ciclo_mensal_id: "cycle-1", tipo: "gravacao", titulo: "Gravar segunda equipe", status: "pendente",
    }] });
    const started = { ...state.recording, status: "em_andamento" };
    expect((await ensure(state, started)).created).toHaveLength(4);
    expect(state.pieces.every((piece) => piece.status_da_peca === "producao")).toBe(true);
    const retry = await ensure(state, started);
    expect(retry.created).toHaveLength(0);
    expect(retry.skipped).toBe(4);
  });

  it("não libera a partir do agendamento ou gravação ainda pendente", async () => {
    const state = fixture();
    expect((await ensure(state, { ...state.recording, status: "pendente" })).created).toHaveLength(0);
    expect((await ensure(state, { ...state.recording, titulo: "Agendar gravação", status: "em_andamento" })).created).toHaveLength(0);
    expect(state.entities.PecaConteudo.create).not.toHaveBeenCalled();
  });

  it("retoma a criacao parcial sem duplicar entregaveis", async () => {
    const state = fixture();
    let failOnce = true;
    const create = state.entities.PecaConteudo.create.getMockImplementation();
    state.entities.PecaConteudo.create.mockImplementation(async (piece) => {
      if (piece.nome_peca === "Reel 02" && failOnce) {
        failOnce = false;
        throw new Error("conexao perdida");
      }
      return create(piece);
    });
    const first = await ensure(state);
    expect(first.created).toHaveLength(3);
    expect(first.warning).toMatch(/pendentes/);
    const second = await ensure(state);
    expect(second.created).toHaveLength(1);
    expect(second.warning).toBe("");
    expect(new Set(state.pieces.map((piece) => piece.nome_peca)).size).toBe(4);
    expect(state.pieces).toHaveLength(4);
  });

  it("falhas de auditoria nao transformam criacoes confirmadas em erro", async () => {
    const state = fixture({ product: { qtd_videos: 1 } });
    const result = await ensure(state, state.recording, async () => {
      throw new Error("auditoria temporariamente indisponivel");
    });
    expect(result.created).toHaveLength(1);
    expect(result.warning).toBe("");
  });
});
