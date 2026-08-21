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

  it("videomaker vê brutos e seleção; editor vê seleção, ativos fixos e entregáveis", () => {
    const client = { driveAtivosFixosFolderId: "fixed" };
    expect(getTaskDriveShortcuts({ tipo: "gravacao", titulo: "Selecionar takes e separar material para edição" }, cycle, client).map((item) => item.key)).toEqual(["brutos", "selecao"]);
    expect(getTaskDriveShortcuts({ tipo: "edicao", titulo: "Iniciar edição" }, cycle, client).map((item) => item.key)).toEqual(["selecao", "fixos", "entregaveis"]);
  });
});
