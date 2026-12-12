import { describe, expect, it } from "vitest";
import { getLatestProductionScriptLink, getTaskDriveShortcuts, getCycleDriveFolder, resolveDriveFolderForPiece, resolveDriveFolderForTask, resolveDriveUploadTarget } from "./driveFolders";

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
    ["gravacao", "projects"],
    ["material_fotografico", "projects"],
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
    expect(resolveDriveFolderForTask({ tipo: "outro", titulo: "Separar fotos do produto" }, cycle, {}).folderId).toBe("projects");
  });

  it("peça usa destino de produção e mantém a pasta mensal separada", () => {
    expect(resolveDriveFolderForPiece({ status_da_peca: "producao", tipo_de_peca: "reels" }, cycle)).toEqual({
      folderId: "projects",
      url: "https://drive.google.com/drive/folders/projects",
      label: "03_SELECIONADOS · Para edição",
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
    expect(getTaskDriveShortcuts({ tipo: "gravacao", titulo: "Gravar, selecionar e enviar materiais para edição" }, cycle, client).map((item) => item.key)).toEqual(["selecao"]);
    expect(getTaskDriveShortcuts({ tipo: "edicao", titulo: "Editar conteúdos do mês" }, cycle, client).map((item) => item.key)).toEqual(["selecao"]);
  });

  it("não repete a mesma pasta quando referências de papéis diferentes coincidem", () => {
    const client = { driveAtivosFixosFolderId: "fixed" };
    const inconsistentCycle = { ...cycle, driveEntregaveisFolderId: "projects" };
    const shortcuts = getTaskDriveShortcuts({ tipo: "edicao", titulo: "Editar conteúdos do mês" }, inconsistentCycle, client);
    expect(shortcuts.map((item) => item.folderId)).toEqual(["projects"]);
  });

  it("separa os brutos do projeto sem alterar o destino dos finais", () => {
    const project = { id: "project-1", driveMateriaisFolderId: "materials", driveBrutosVideosFolderId: "raw-videos", driveBrutosImagensFolderId: "raw-images", driveEntregaveisFolderId: "final" };
    expect(resolveDriveFolderForTask({ tipo: "gravacao" }, {}, {}, project).folderId).toBe("raw-videos");
    expect(resolveDriveFolderForTask({ tipo: "material_fotografico" }, {}, {}, project).folderId).toBe("raw-images");
    expect(resolveDriveFolderForTask({ tipo: "aprovacao" }, {}, {}, project).folderId).toBe("final");
    expect(resolveDriveUploadTarget("raw-videos", {}, {}, project)).toBe("raw_video");
    expect(resolveDriveUploadTarget("raw-images", {}, {}, project)).toBe("raw_photos");
    expect(resolveDriveUploadTarget("final", {}, {}, project)).toBe("project_deliverables");
    expect(getTaskDriveShortcuts({ tipo: "gravacao" }, {}, {}, {}, project).map((item) => item.folderId)).toEqual(["raw-videos", "raw-images"]);
  });

  it("abre o PDF de produção mais recente do ciclo", () => {
    const generations = [
      {
        id: "old",
        ciclo_mensal_id: "cycle-1",
        drive_producao_pdf_url: "https://drive.google.com/file/d/old/view",
        drive_producao_pdf_saved_at: "2026-09-20T10:00:00.000Z",
      },
      {
        id: "new",
        ciclo_mensal_id: "cycle-1",
        drive_producao_pdf_url: "https://drive.google.com/file/d/new/view",
        drive_producao_pdf_saved_at: "2026-10-02T10:00:00.000Z",
      },
      {
        id: "other-cycle",
        ciclo_mensal_id: "cycle-2",
        drive_producao_pdf_url: "https://drive.google.com/file/d/other/view",
        drive_producao_pdf_saved_at: "2026-10-03T10:00:00.000Z",
      },
    ];

    expect(getLatestProductionScriptLink(generations, "cycle-1")).toEqual(expect.objectContaining({
      generationId: "new",
      url: "https://drive.google.com/file/d/new/view",
      label: "Roteiro de produção",
    }));
    expect(getLatestProductionScriptLink(generations, "missing")).toBeNull();
  });
});
