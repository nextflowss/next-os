import { describe, expect, it } from "vitest";
import { getTaskDriveShortcuts, getCycleDriveFolder, resolveDriveFolderForPiece, resolveDriveFolderForTask } from "./driveFolders";

const cycle = {
  mes_referencia: "2027-03",
  driveFolderId: "month",
  pasta_drive: "https://drive.test/month",
  driveRoteirosFolderId: "scripts",
  driveVideoFolderId: "video",
  driveFotosFolderId: "photos",
  driveProjetosFolderId: "projects",
  driveEntregaveisFolderId: "deliverables",
  driveEntregaveisFlyerFolderId: "deliverables-flyer",
  driveEntregaveisVideoFolderId: "deliverables-video",
};

describe("resolução de pastas do Drive", () => {
  it.each([
    ["roteiro", "scripts"],
    ["gravacao", "video"],
    ["material_fotografico", "photos"],
    ["edicao", "projects"],
    ["producao", "projects"],
    ["revisao", "deliverables"],
    ["aprovacao", "deliverables"],
    ["publicacao", "deliverables"],
    ["outro", "month"],
  ])("tarefa %s usa o destino correto", (tipo, folderId) => {
    expect(resolveDriveFolderForTask({ tipo }, cycle, {}).folderId).toBe(folderId);
  });

  it("material fotográfico também é reconhecido por título", () => {
    expect(resolveDriveFolderForTask({ tipo: "outro", titulo: "Separar fotos do produto" }, cycle, {}).folderId).toBe("photos");
  });

  it("peça usa destino de produção e mantém a pasta mensal separada", () => {
    expect(resolveDriveFolderForPiece({ status_da_peca: "producao", tipo_de_peca: "reels" }, cycle)).toEqual({
      folderId: "projects",
      url: "https://drive.google.com/drive/folders/projects",
      label: "03_PROJETOS · Seleção para edição",
    });
    expect(getCycleDriveFolder(cycle).url).toBe("https://drive.test/month");
  });

  it("entregável segue o status e não usa BRUTOS apenas por ser vídeo", () => {
    expect(resolveDriveFolderForPiece({ status_da_peca: "briefing", tipo_de_peca: "reels" }, cycle).folderId).toBe("month");
    expect(resolveDriveFolderForPiece({ status_da_peca: "roteiro", tipo_de_peca: "reels" }, cycle).folderId).toBe("scripts");
    expect(resolveDriveFolderForPiece({ status_da_peca: "aguardando_aprovacao", tipo_de_peca: "reels" }, cycle).folderId).toBe("deliverables");
    expect(resolveDriveFolderForPiece({ status_da_peca: "aprovado", tipo_de_peca: "arte_estatica" }, cycle).folderId).toBe("deliverables");
  });

  it("cada etapa mostra somente os materiais necessários para executar o trabalho", () => {
    const client = { driveAtivosFixosFolderId: "fixed" };
    expect(getTaskDriveShortcuts({ tipo: "gravacao", titulo: "Executar gravação e enviar brutos" }, cycle, client).map((item) => item.key)).toEqual(["brutos", "roteiros"]);
    expect(getTaskDriveShortcuts({ tipo: "gravacao", titulo: "Selecionar material para edição" }, cycle, client).map((item) => item.key)).toEqual(["selecao"]);
    expect(getTaskDriveShortcuts({ tipo: "edicao", titulo: "Editar conteúdos do mês" }, cycle, client).map((item) => item.key)).toEqual(["selecao", "roteiros", "entregaveis"]);
  });

  it("não repete a mesma pasta quando referências de papéis diferentes coincidem", () => {
    const client = { driveAtivosFixosFolderId: "fixed" };
    const inconsistentCycle = { ...cycle, driveEntregaveisFolderId: "projects" };
    const shortcuts = getTaskDriveShortcuts({ tipo: "edicao", titulo: "Editar conteúdos do mês" }, inconsistentCycle, client);
    expect(shortcuts.map((item) => item.folderId)).toEqual(["projects", "scripts"]);
  });
});
