import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRecord: vi.fn(),
  listRelatedRecords: vi.fn(),
  criarPeca: vi.fn(),
}));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    getRecord: (...args) => mocks.getRecord(...args),
    listRelatedRecords: (...args) => mocks.listRelatedRecords(...args),
  },
}));

vi.mock("@/commands/producao/peca.commands", () => ({
  criarPeca: (...args) => mocks.criarPeca(...args),
}));

import { buildProjectPieceBlueprints, buildCyclePieceBlueprints, ensureEditingPiecesForTask, ensurePiecesForCycle } from "./cycle-piece-generation.service";

const cycle = {
  id: "cycle-1",
  cliente_id: "client-1",
  produto_id: "product-1",
  responsavel_id: "owner-cycle",
  prazo_do_mes: "2027-05-31",
};
const project = {
  id: "project-1",
  cliente_id: "client-1",
  produto_catalogo_id: "product-1",
  responsavel_id: "owner-project",
  prazo: "2027-05-20",
};
const product = {
  id: "product-1",
  nome_produto: "Plano Conteúdo",
  qtd_videos: 2,
  qtd_cards: 1,
  qtd_stories: 1,
};

describe("geração de peças no handoff de edição", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listRelatedRecords.mockResolvedValue([]);
    mocks.criarPeca.mockImplementation(async (payload) => ({ success: true, data: { id: `piece-${payload.ordem_da_peca}`, ...payload } }));
    mocks.getRecord.mockImplementation(async (resource) => ({ CicloMensal: cycle, Projeto: project, Catalogo: product })[resource] || null);
  });

  it("não duplica entregáveis renomeados após a gravação", async () => {
    mocks.listRelatedRecords.mockResolvedValue([
      { id: "p1", nome_peca: "Vídeo aprovado A", tipo_de_peca: "reels" },
      { id: "p2", nome_peca: "Vídeo aprovado B", tipo_de_peca: "reels" },
    ]);
    const result = await ensurePiecesForCycle({ cycle, product, responsibleId: "editor" });
    expect(result.created).toHaveLength(2);
    expect(result.skipped).toBe(2);
    expect(mocks.criarPeca.mock.calls.map(([item]) => item.tipo_de_peca)).toEqual(["carrossel", "stories"]);
  });

  it("não antecipa entregáveis se a gravação ainda estiver pendente", async () => {
    mocks.listRelatedRecords.mockResolvedValue([{ tipo: "gravacao", titulo: "Gravar materiais", status: "pendente" }]);
    const result = await ensureEditingPiecesForTask({ tipo: "edicao", ciclo_mensal_id: "cycle-1", status: "em_andamento" });
    expect(result.created).toHaveLength(0);
    expect(result.warning).toContain("Inicie a gravação");
    expect(mocks.criarPeca).not.toHaveBeenCalled();
  });

  it("permite a edição com gravação em andamento mesmo havendo outras tarefas pendentes", async () => {
    mocks.listRelatedRecords.mockResolvedValueOnce([
      { tipo: "gravacao", titulo: "Gravar materiais", status: "em_andamento" },
      { tipo: "gravacao", titulo: "Gravar em outra data", status: "pendente" },
    ]).mockResolvedValueOnce([]);
    const result = await ensureEditingPiecesForTask({ tipo: "edicao", ciclo_mensal_id: "cycle-1", status: "em_andamento" });
    expect(result.created).toHaveLength(4);
  });

  it("expande os entregáveis do produto em peças individuais", () => {
    expect(buildCyclePieceBlueprints(product).map((item) => item.nome_peca)).toEqual([
      "Reel 01", "Reel 02", "Card", "Story",
    ]);
  });

  it("expande também entregáveis configurados como lote para permitir controle individual de cada criativo", () => {
    const authority = {
      entregaveis: [
        { tipo: "reels", nome: "Reel", quantidade: 4, duracao_max_segundos: 50 },
        { tipo: "storytelling", nome: "Storytelling", quantidade: 8, duracao_max_segundos: 0 },
      ],
    };
    const blueprints = buildCyclePieceBlueprints(authority);
    expect(blueprints).toHaveLength(12);
    expect(blueprints.slice(0, 4).map((item) => item.nome_peca)).toEqual(["Reel 01", "Reel 02", "Reel 03", "Reel 04"]);
    expect(blueprints.slice(4).map((item) => item.nome_peca)).toEqual(["Storytelling 01", "Storytelling 02", "Storytelling 03", "Storytelling 04", "Storytelling 05", "Storytelling 06", "Storytelling 07", "Storytelling 08"]);
    expect(blueprints.every((item) => item.controle_entregavel === "individual" && item.quantidade_total === 1)).toBe(true);
  });

  it("mantém controle individual quando explicitamente configurado", () => {
    const productIndividual = {
      entregaveis: [{ tipo: "reels", nome: "Reel", quantidade: 2, duracao_max_segundos: 30, controle: "individual" }],
    };
    const blueprints = buildCyclePieceBlueprints(productIndividual);
    expect(blueprints).toHaveLength(2);
    expect(blueprints.map((item) => item.nome_peca)).toEqual(["Reel 01", "Reel 02"]);
    expect(blueprints.every((item) => item.controle_entregavel === "individual" && item.quantidade_total === 1)).toBe(true);
  });

  it("cria peças já em edição e não duplica nomes existentes", async () => {
    mocks.listRelatedRecords.mockResolvedValue([{ id: "existing", nome_peca: "Reel 01", ordem_da_peca: 1 }]);
    const result = await ensurePiecesForCycle({ cycle, product, responsibleId: "owner-edit" });

    expect(result.created).toHaveLength(3);
    expect(result.skipped).toBe(1);
    expect(mocks.criarPeca).toHaveBeenCalledTimes(3);
    expect(mocks.criarPeca).toHaveBeenCalledWith(expect.objectContaining({
      ciclo_mensal_id: "cycle-1",
      responsavel_id: "owner-edit",
      status_da_peca: "producao",
    }), { deferProductionSync: true });
  });

  it("ao iniciar tarefa de edição usa ciclo e produto para abrir as peças", async () => {
    const result = await ensureEditingPiecesForTask({
      id: "task-edit",
      tipo: "edicao",
      status: "em_andamento",
      ciclo_mensal_id: "cycle-1",
      responsavel_id: "owner-edit",
    });

    expect(mocks.getRecord).toHaveBeenCalledWith("CicloMensal", "cycle-1");
    expect(mocks.getRecord).toHaveBeenCalledWith("Catalogo", "product-1");
    expect(result.created).toHaveLength(4);
  });

  it("também garante os entregáveis quando a tarefa de edição é concluída direto", async () => {
    const result = await ensureEditingPiecesForTask({
      id: "task-edit-done",
      tipo: "edicao",
      status: "concluida",
      ciclo_mensal_id: "cycle-1",
      responsavel_id: "owner-edit",
    });

    expect(mocks.getRecord).toHaveBeenCalledWith("CicloMensal", "cycle-1");
    expect(result.created).toHaveLength(4);
  });

  it("ao iniciar edição em projeto avulso gera entregáveis vinculados ao projeto", async () => {
    const result = await ensureEditingPiecesForTask({
      id: "task-project-edit",
      tipo: "edicao",
      status: "em_andamento",
      projeto_id: "project-1",
      responsavel_id: "owner-edit",
    });

    expect(mocks.getRecord).toHaveBeenCalledWith("Projeto", "project-1");
    expect(mocks.getRecord).toHaveBeenCalledWith("Catalogo", "product-1");
    expect(mocks.listRelatedRecords).toHaveBeenCalledWith("PecaConteudo", "projeto_id", "project-1", "ordem_da_peca");
    expect(mocks.criarPeca).toHaveBeenCalledWith(expect.objectContaining({
      projeto_id: "project-1",
      ciclo_mensal_id: "",
      responsavel_id: "owner-edit",
      status_da_peca: "producao",
    }), { deferProductionSync: true });
    expect(result.created).toHaveLength(4);
  });

  it("ao iniciar produção em projeto também garante os entregáveis", async () => {
    const result = await ensureEditingPiecesForTask({
      id: "task-project-production",
      tipo: "producao",
      status: "em_andamento",
      projeto_id: "project-1",
      responsavel_id: "owner-project",
    });

    expect(result.created).toHaveLength(4);
    expect(mocks.listRelatedRecords).toHaveBeenCalledWith("PecaConteudo", "projeto_id", "project-1", "ordem_da_peca");
  });
});
it("mantém as 15 fotos do projeto em um único lote sem agrupar ciclos ou vídeos", () => {
  const productWithPhotos = { entregaveis: [
    { nome: "Vídeo principal", tipo: "video_institucional", quantidade: 1, duracao_max_segundos: 90 },
    { nome: "Galeria fotográfica", tipo: "foto", quantidade: 15 },
  ] };
  const blueprints = buildProjectPieceBlueprints(productWithPhotos);
  expect(blueprints).toHaveLength(2);
  expect(blueprints[0]).toMatchObject({ nome_peca: "Vídeo principal", controle_entregavel: "individual", duracao_max_segundos: 90 });
  expect(blueprints[1]).toMatchObject({ nome_peca: "Galeria fotográfica", controle_entregavel: "lote", quantidade_total: 15 });
  expect(buildCyclePieceBlueprints(productWithPhotos)).toHaveLength(16);
});
