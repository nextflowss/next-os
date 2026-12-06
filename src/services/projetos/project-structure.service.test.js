import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listRelatedRecords: vi.fn(),
  criarTarefa: vi.fn(),
}));

vi.mock("@/services/access/access.service", () => ({
  authorizedDataService: {
    listRelatedRecords: (...args) => mocks.listRelatedRecords(...args),
  },
}));

vi.mock("@/commands/producao/tarefa.commands", () => ({
  criarTarefa: (...args) => mocks.criarTarefa(...args),
}));

import {
  buildProjectStructurePreview,
  buildProjectTaskTemplates,
  createProjectStructure,
} from "./project-structure.service";

describe("project structure service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listRelatedRecords.mockResolvedValue([]);
    mocks.criarTarefa.mockImplementation(async (payload) => ({ success: true, data: { id: "task-" + payload.ordem, ...payload } }));
  });

  it("usa tarefas configuradas no catálogo e preserva tipos explícitos", () => {
    const templates = buildProjectTaskTemplates({
      tarefas_padrao: "Briefing|onboarding\nDesenvolver|producao\nEntregar|publicacao",
    });
    expect(templates.map((item) => [item.titulo, item.tipo])).toEqual([
      ["Briefing", "onboarding"],
      ["Desenvolver", "producao"],
      ["Entregar", "publicacao"],
    ]);
  });

  it("sugere fluxo de sistema quando não há tarefas configuradas", () => {
    const templates = buildProjectTaskTemplates({ nome_produto: "Sistema/App Personalizado" });
    expect(templates.some((item) => item.tipo === "producao")).toBe(true);
    expect(templates.some((item) => item.tipo === "revisao")).toBe(true);
    expect(templates.at(-1)?.tipo).toBe("publicacao");
  });

  it("usa captação para Drone Capture sem confundir fotografia ou contato de WhatsApp com sistemas", () => {
    const preview = buildProjectStructurePreview({
      project: { id: "p1" },
      product: { nome_produto: "Drone Capture", descricao_operacional: "Vídeo e fotografia, cadastro via WhatsApp", entregaveis: [
        { nome: "Galeria fotográfica", tipo: "foto", quantidade: 15 },
      ] },
    });
    expect(preview.model).toBe("drone");
    expect(preview.templates.map((item) => item.tipo)).toEqual([
      "onboarding", "planejamento", "gravacao", "outro", "edicao", "aprovacao", "publicacao",
    ]);
    expect(preview.templates[4].titulo).toContain("galeria de fotos");
    expect(preview.deliverables).toHaveLength(1);
    expect(preview.deliverables[0].quantidade_total).toBe(15);
  });

  it("separa vídeo institucional de automação e mantém roteiro só no modelo de vídeo", () => {
    const video = buildProjectStructurePreview({ project: {}, product: { nome_produto: "Vídeo institucional", descricao_operacional: "Fotografia do evento" } });
    const system = buildProjectStructurePreview({ project: {}, product: { nome_produto: "Implantação de automação WhatsApp" } });
    expect(video.model).toBe("audiovisual");
    expect(video.templates.map((item) => item.tipo)).toContain("roteiro");
    expect(video.templates.at(-1)?.titulo).toBe("Entregar o vídeo final");
    expect(system.model).toBe("systems");
    expect(system.templates.some((item) => item.tipo === "gravacao")).toBe(false);
  });

  it("não escolhe sozinho quando o nome combina modelos ou não há sinal suficiente", () => {
    for (const product of [{ nome_produto: "Sistema com vídeo institucional" }, { nome_produto: "Projeto especial" }]) {
      const options = { project: { id: "p1" }, product };
      const preview = buildProjectStructurePreview(options);
      expect(preview.requiresModelSelection).toBe(true);
      expect(preview.pendingTemplates).toHaveLength(0);
      expect(buildProjectStructurePreview({ ...options, selectedModel: "audiovisual" }).model).toBe("audiovisual");
    }
  });

  it("bloqueia gravação de tarefas sem modelo definido", async () => {
    const project = { id: "p1", cliente_id: "c1", responsavel_id: "owner", prazo: "2026-12-10" };
    await expect(createProjectStructure({ project, product: { nome_produto: "Projeto especial" } })).rejects.toThrow("Escolha o modelo");
    expect(mocks.criarTarefa).not.toHaveBeenCalled();
  });

  it("a prévia não duplica tarefa já existente", () => {
    const project = { id: "p1" };
    const product = { tarefas_padrao: "Briefing|onboarding\nExecutar|producao" };
    const preview = buildProjectStructurePreview({
      project,
      product,
      existingTasks: [{ id: "t1", titulo: "Briefing", tipo: "onboarding", arquivado: false }],
    });
    expect(preview.pendingTemplates.map((item) => item.titulo)).toEqual(["Executar"]);
  });

  it("cria tarefas vinculadas ao projeto com prazo distribuído", async () => {
    const project = {
      id: "p1",
      cliente_id: "c1",
      responsavel_id: "owner",
      data_inicio: "2026-09-01",
      prazo: "2026-09-30",
      nome_projeto: "Implantação",
    };
    const product = { nome_produto: "Sistema", tarefas_padrao: "Briefing|onboarding\nExecutar|producao\nEntregar|publicacao" };
    const result = await createProjectStructure({ project, product, assignmentsByType: { producao: "dev" } });

    expect(result.created).toHaveLength(3);
    expect(mocks.criarTarefa).toHaveBeenCalledWith(expect.objectContaining({
      projeto_id: "p1",
      ciclo_mensal_id: "",
      cliente_id: "c1",
      tipo: "producao",
      responsavel_id: "dev",
    }), { deferProductionSync: true });
  });
});
