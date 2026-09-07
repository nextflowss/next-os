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

function folderIdentity(item = {}) {
  if (item.folderId) return `id:${String(item.folderId)}`;
  if (item.url) return `url:${String(item.url).replace(/\/$/, "")}`;
  return "";
}

export function sameDriveFolder(a = {}, b = {}) {
  const aIdentity = folderIdentity(a);
  const bIdentity = folderIdentity(b);
  return Boolean(aIdentity && bIdentity && aIdentity === bIdentity);
}

export function dedupeDriveFolders(items = []) {
  const seen = new Set();
  return items.filter((item) => {
    const identity = folderIdentity(item);
    if (!identity || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function normalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function getClientFixedAssetsFolder(client = {}) {
  return folder(client.driveAtivosFixosFolderId, "01_ATIVOS_FIXOS");
}

export function getCycleRawVideoFolder(cycle = {}) {
  return folder(cycle.driveVideoFolderId, "02_BRUTOS/VIDEO");
}

export function getCycleSelectionFolder(cycle = {}) {
  return folder(cycle.driveProjetosFolderId, "03_PROJETOS · Seleção para edição");
}

export function getCycleDeliverablesFolder(cycle = {}) {
  return folder(cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS · Finais");
}

export function getCycleDeliverablesFlyerFolder(cycle = {}) {
  return folder(cycle.driveEntregaveisFlyerFolderId || cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS/FLYER");
}

export function getCycleDeliverablesVideoFolder(cycle = {}) {
  return folder(cycle.driveEntregaveisVideoFolderId || cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS/VIDEO");
}

export function isFlyerDeliverable(piece = {}) {
  return new Set(["arte_estatica", "carrossel", "capa", "thumbnail", "foto"]).has(normalize(piece.tipo_de_peca));
}

export function getCycleDeliverableDestinationFolder(piece = {}, cycle = {}) {
  return isFlyerDeliverable(piece) ? getCycleDeliverablesFlyerFolder(cycle) : getCycleDeliverablesVideoFolder(cycle);
}

export function resolveDriveUploadTarget(folderId, cycle = {}, client = {}) {
  const id = String(folderId || "");
  if (!id) return "";
  if (id === String(cycle.driveRoteirosFolderId || "")) return "scripts";
  if (id === String(cycle.driveVideoFolderId || "")) return "raw_video";
  if (id === String(cycle.driveFotosFolderId || "")) return "raw_photos";
  if (id === String(cycle.driveProjetosFolderId || "")) return "projects";
  if (id === String(cycle.driveEntregaveisFlyerFolderId || "")) return "deliverables_flyer";
  if (id === String(cycle.driveEntregaveisVideoFolderId || "")) return "deliverables_video";
  if (id === String(cycle.driveEntregaveisFolderId || "")) return "deliverables";
  if (id === String(client.driveAtivosFixosFolderId || "")) return "assets";
  return "";
}

export function resolveDriveFolderForTask(task = {}, cycle = {}, piece = {}) {
  const type = normalize(task.tipo);
  const searchable = normalize([task.titulo, task.produto, piece.nome_peca, piece.tipo_de_peca].filter(Boolean).join(" "));

  if (type === "roteiro") return folder(cycle.driveRoteirosFolderId, "01_ROTEIROS");

  const photographic = type === "material_fotografico"
    || /\b(foto|fotos|fotograf|imagem|imagens)\b/.test(searchable);
  if (photographic) return folder(cycle.driveFotosFolderId, "02_BRUTOS/FOTOS");

  if (type === "gravacao" && /selecion|selecao|seleção|separar.*edicao|separar.*edição/.test(searchable)) return getCycleSelectionFolder(cycle);
  if (type === "gravacao") return getCycleRawVideoFolder(cycle);
  if (["edicao", "producao"].includes(type)) return getCycleSelectionFolder(cycle);
  if (["revisao", "aprovacao", "publicacao"].includes(type)) {
    return getCycleDeliverablesFolder(cycle);
  }
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}

export function resolveDriveFolderForPiece(piece = {}, cycle = {}) {
  const status = normalize(piece.status_da_peca);
  if (status === "roteiro") return folder(cycle.driveRoteirosFolderId, "01_ROTEIROS");
  if (status === "producao") return getCycleSelectionFolder(cycle);
  if (["revisao_interna", "aguardando_aprovacao", "aprovado", "publicado"].includes(status)) {
    return getCycleDeliverableDestinationFolder(piece, cycle);
  }

  // Briefing/cancelado não têm pasta operacional própria. Nesses estados o
  // entregável permanece no contexto mensal; BRUTOS pertence às tarefas de
  // captação e material fotográfico, não ao registro do entregável em si.
  return getCycleDriveFolder(cycle);
}

export function getTaskDriveShortcuts(task = {}, cycle = {}, client = {}, piece = {}) {
  const type = normalize(task.tipo);
  const title = normalize(task.titulo);
  const shortcuts = [];
  const add = (key, item, label) => {
    if (!item?.folderId && !item?.url) return;
    const identity = folderIdentity(item);
    if (shortcuts.some((shortcut) => shortcut.key === key || folderIdentity(shortcut) === identity)) return;
    shortcuts.push({ key, ...item, label: label || item.label });
  };

  if (type === "gravacao") {
    add("brutos", getCycleRawVideoFolder(cycle), "Brutos da gravação");
    if (/realizar|organizar brutos|selecion|selecao|seleção|captar|filmagem/.test(title)) {
      add("selecao", getCycleSelectionFolder(cycle), "Seleção para edição");
    }
  }

  if (["edicao", "producao"].includes(type)) {
    add("selecao", getCycleSelectionFolder(cycle), "Material selecionado para edição");
    add("fixos", getClientFixedAssetsFolder(client), "Ativos fixos do cliente");
    add("entregaveis", getCycleDeliverablesFolder(cycle), "Enviar arquivos finalizados");
  }

  if (["revisao", "aprovacao", "publicacao"].includes(type)) {
    add("entregaveis", getCycleDeliverablesFolder(cycle), "Entregáveis finalizados");
  }

  if (type === "roteiro") add("roteiros", folder(cycle.driveRoteirosFolderId, "01_ROTEIROS"), "Roteiros do ciclo");
  if (type === "material_fotografico") add("fotos", folder(cycle.driveFotosFolderId, "02_BRUTOS/FOTOS"), "Brutos de fotos");

  if (shortcuts.length === 0) {
    const primary = resolveDriveFolderForTask(task, cycle, piece);
    add("principal", primary, primary.label);
  }

  return shortcuts;
}

export function getCycleDriveFolder(cycle = {}) {
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}
