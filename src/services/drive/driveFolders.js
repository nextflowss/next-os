export function buildDriveFolderUrl(folderId) {
  return folderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}` : "";
}

function folder(folderId, label) {
  return {
    folderId: folderId || "",
    url: buildDriveFolderUrl(folderId),
    label,
  };
}

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function resolveDriveFolderForTask(task = {}, cycle = {}, piece = {}) {
  const type = normalize(task.tipo);
  const searchable = normalize([task.titulo, task.produto, piece.nome_peca, piece.tipo_de_peca].filter(Boolean).join(" "));

  if (type === "roteiro") return folder(cycle.driveRoteirosFolderId, "01_ROTEIROS");

  const photographic = type === "material_fotografico"
    || /\b(foto|fotos|fotograf|imagem|imagens)\b/.test(searchable);
  if (photographic) return folder(cycle.driveFotosFolderId, "02_BRUTOS/FOTOS");

  if (type === "gravacao") return folder(cycle.driveVideoFolderId, "02_BRUTOS/VIDEO");
  if (["edicao", "producao"].includes(type)) return folder(cycle.driveProjetosFolderId, "03_PROJETOS");
  if (["revisao", "aprovacao", "publicacao"].includes(type)) {
    return folder(cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS");
  }
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}

export function resolveDriveFolderForPiece(piece = {}, cycle = {}) {
  const status = normalize(piece.status_da_peca);
  const type = normalize(piece.tipo_de_peca);
  if (status === "roteiro") return folder(cycle.driveRoteirosFolderId, "01_ROTEIROS");
  if (["revisao_interna", "aguardando_aprovacao", "aprovado", "publicado"].includes(status)) {
    return folder(cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS");
  }
  if (status === "producao") return folder(cycle.driveProjetosFolderId, "03_PROJETOS");
  if (["video_curto", "reels"].includes(type)) return folder(cycle.driveVideoFolderId, "02_BRUTOS/VIDEO");
  if (["carrossel", "arte_estatica", "stories", "capa", "thumbnail"].includes(type)) {
    return folder(cycle.driveFotosFolderId, "02_BRUTOS/FOTOS");
  }
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}

export function getCycleDriveFolder(cycle = {}) {
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}
