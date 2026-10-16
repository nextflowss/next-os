import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ getRecord: vi.fn(), listRelatedRecords: vi.fn(), ensure: vi.fn() }));
vi.mock("@/services/access/access.service", () => ({ authorizedDataService: mocks }));
vi.mock("@/services/producao/cycle-piece-generation.service", () => ({ ensurePiecesForCycle: mocks.ensure }));
import { ensureRecordingPiecesForTask } from "./recording-handoff.service";
const recording = { id: "r", ciclo_mensal_id: "c", tipo: "gravacao", titulo: "Gravar materiais", status: "concluida", responsavel_id: "videomaker" };
describe("entregáveis após gravação", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getRecord.mockImplementation(async (resource) => resource === "CicloMensal" ? { id: "c", produto_id: "p", responsavel_id: "owner" } : { id: "p" });
    mocks.listRelatedRecords.mockResolvedValue([recording, { tipo: "edicao", responsavel_id: "editor", status: "pendente" }]);
    mocks.ensure.mockResolvedValue({ created: [{ id: "piece" }], skipped: 0, warning: "" });
  });
  it("cria em produção com o responsável da edição após a última gravação", async () => {
    expect((await ensureRecordingPiecesForTask(recording)).created).toHaveLength(1);
    expect(mocks.ensure).toHaveBeenCalledWith(expect.objectContaining({ responsibleId: "editor", initialStatus: "producao" }));
  });
  it.each([{ titulo: "Agendar gravação" }, { tipo: "roteiro" }, { status: "pendente" }, { peca_conteudo_id: "piece" }])("não gera antes do início da gravação: %j", async (patch) => {
    await ensureRecordingPiecesForTask({ ...recording, ...patch });
    expect(mocks.ensure).not.toHaveBeenCalled();
  });
  it("libera na primeira gravação em andamento, sem esperar a segunda", async () => {
    mocks.listRelatedRecords.mockResolvedValue([recording, { ...recording, id: "r2", status: "pendente" }]);
    const result = await ensureRecordingPiecesForTask({ ...recording, status: "em_andamento" });
    expect(result.created).toHaveLength(1);
    expect(mocks.ensure).toHaveBeenCalledTimes(1);
  });
  it("informa falha para permitir retomada, sem fingir geração", async () => {
    mocks.ensure.mockRejectedValue(new Error("Indisponível"));
    await expect(ensureRecordingPiecesForTask(recording)).rejects.toThrow("Indisponível");
  });
});