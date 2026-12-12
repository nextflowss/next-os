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
  // Compatibilidade legada. Novos fluxos não criam nem exibem pasta de brutos.
  return folder(cycle.driveVideoFolderId, "LEGADO · Brutos");
}

export function getCycleSelectionFolder(cycle = {}) {
  return folder(cycle.driveProjetosFolderId, "03_SELECIONADOS · Para edição");
}

export function getCycleDeliverablesFolder(cycle = {}) {
  return folder(cycle.driveEntregaveisFolderId, "04_ENTREGAVEIS · Finais");
}

export function getCycleDeliverablesFlyerFolder(cycle = {}) {
  return getCycleDeliverablesFolder(cycle);
}

export function getCycleDeliverablesVideoFolder(cycle = {}) {
  return getCycleDeliverablesFolder(cycle);
}

export function getProjectMaterialsFolder(project = {}) {
  return folder(project.driveMateriaisFolderId, "01_MATERIAIS · Trabalho");
}

export function getProjectRawVideoFolder(project = {}) {
  return folder(project.driveBrutosVideosFolderId, "Brutos vídeos");
}

export function getProjectRawImagesFolder(project = {}) {
  return folder(project.driveBrutosImagensFolderId, "Brutos imagens");
}

export function getProjectDeliverablesFolder(project = {}) {
  return folder(project.driveEntregaveisFolderId, "02_ENTREGAVEIS · Finais");
}

export function getProjectDriveFolder(project = {}) {
  return {
    folderId: project.driveFolderId || "",
    url: project.pasta_drive || buildDriveFolderUrl(project.driveFolderId),
    label: project.nome_projeto || "Pasta do projeto",
  };
}

export function isFlyerDeliverable(piece = {}) {
  return new Set(["arte_estatica", "carrossel", "capa", "thumbnail", "foto"]).has(normalize(piece.tipo_de_peca));
}

export function getCycleDeliverableDestinationFolder(piece = {}, cycle = {}) {
  void piece;
  return getCycleDeliverablesFolder(cycle);
}

export function resolveDriveUploadTarget(folderId, cycle = {}, client = {}, project = {}) {
  const id = String(folderId || "");
  if (!id) return "";
  if (id === String(project.driveBrutosVideosFolderId || "")) return "raw_video";
  if (id === String(project.driveBrutosImagensFolderId || "")) return "raw_photos";
  if (id === String(project.driveMateriaisFolderId || "")) return "project_materials";
  if (id === String(project.driveEntregaveisFolderId || "")) return "project_deliverables";
  if (id === String(cycle.driveRoteirosFolderId || "")) return "scripts";
  if (id === String(cycle.driveVideoFolderId || "")) return "raw_video";
  if (id === String(cycle.driveFotosFolderId || "")) return "raw_photos";
  if (id === String(cycle.driveProjetosFolderId || "")) return "projects";
  if (id === String(cycle.driveEntregaveisFolderId || "")) return "deliverables";
  if (id === String(cycle.driveEntregaveisFlyerFolderId || "")) return "deliverables";
  if (id === String(cycle.driveEntregaveisVideoFolderId || "")) return "deliverables";
  if (id === String(client.driveAtivosFixosFolderId || "")) return "assets";
  return "";
}

export function resolveDriveFolderForTask(task = {}, cycle = {}, piece = {}, project = {}) {
  const type = normalize(task.tipo);
  const searchable = normalize([task.titulo, task.produto, piece.nome_peca, piece.tipo_de_peca].filter(Boolean).join(" "));
  const projectContext = Boolean(project?.id || task?.projeto_id) && !Boolean(cycle?.id || task?.ciclo_mensal_id);

  if (projectContext) {
    if (["revisao", "aprovacao", "publicacao"].includes(type)) return getProjectDeliverablesFolder(project);
    if (type === "material_fotografico" || (type === "gravacao" && piece?.tipo_de_peca === "foto")) {
      const raw = getProjectRawImagesFolder(project);
      if (raw.folderId) return raw;
    }
    if (type === "gravacao") {
      const raw = getProjectRawVideoFolder(project);
      if (raw.folderId) return raw;
    }
    if (["roteiro", "gravacao", "material_fotografico", "edicao", "producao", "planejamento", "briefing"].includes(type)) return getProjectMaterialsFolder(project);
    return getProjectDriveFolder(project);
  }

  if (type === "roteiro") return folder(cycle.driveRoteirosFolderId, "01_ROTEIROS");

  const photographic = type === "material_fotografico"
    || /\b(foto|fotos|fotograf|imagem|imagens)\b/.test(searchable);
  if (photographic) return getCycleSelectionFolder(cycle);

  if (type === "gravacao") return getCycleSelectionFolder(cycle);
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

export function resolveDriveFolderForPiece(piece = {}, cycle = {}, project = {}) {
  const status = normalize(piece.status_da_peca);
  const projectContext = Boolean(project?.id || piece?.projeto_id) && !Boolean(cycle?.id || piece?.ciclo_mensal_id);
  if (projectContext) {
    if (["revisao_interna", "aguardando_aprovacao", "aprovado", "publicado"].includes(status)) return getProjectDeliverablesFolder(project);
    if (["roteiro", "producao"].includes(status)) return getProjectMaterialsFolder(project);
    return getProjectDriveFolder(project);
  }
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

export function getTaskDriveShortcuts(task = {}, cycle = {}, client = {}, piece = {}, project = {}) {
  const type = normalize(task.tipo);
  const title = normalize(task.titulo);
  const shortcuts = [];
  const projectContext = Boolean(project?.id || task?.projeto_id) && !Boolean(cycle?.id || task?.ciclo_mensal_id);
  const add = (key, item, label) => {
    if (!item?.folderId && !item?.url) return;
    const identity = folderIdentity(item);
    if (shortcuts.some((shortcut) => shortcut.key === key || folderIdentity(shortcut) === identity)) return;
    shortcuts.push({ key, ...item, label: label || item.label });
  };

  if (projectContext) {
    if (["revisao", "aprovacao", "publicacao"].includes(type)) add("entregaveis", getProjectDeliverablesFolder(project), "Entregáveis finalizados");
    else if (["gravacao", "material_fotografico", "edicao", "producao"].includes(type) && (project.driveBrutosVideosFolderId || project.driveBrutosImagensFolderId)) {
      if (type !== "material_fotografico" && piece?.tipo_de_peca !== "foto") add("brutos_video", getProjectRawVideoFolder(project));
      add("brutos_imagens", getProjectRawImagesFolder(project));
    } else add("materiais", getProjectMaterialsFolder(project), "Materiais do projeto");
    return shortcuts;
  }

  if (type === "gravacao" && !/agendar|agenda|data\/hora/.test(title)) {
    add("selecao", getCycleSelectionFolder(cycle), "Selecionados para edição");
  }

  if (["edicao", "producao"].includes(type)) {
    add("selecao", getCycleSelectionFolder(cycle), "Selecionados para edição");
  }

  if (["revisao", "aprovacao", "publicacao"].includes(type)) {
    add("entregaveis", getCycleDeliverablesFolder(cycle), "Entregáveis finalizados");
  }

  if (type === "roteiro") add("roteiros", folder(cycle.driveRoteirosFolderId, "01_ROTEIROS"), "Roteiros do ciclo");
  if (type === "material_fotografico") add("selecao", getCycleSelectionFolder(cycle), "Selecionados para edição");

  if (shortcuts.length === 0) {
    const primary = resolveDriveFolderForTask(task, cycle, piece, project);
    add("principal", primary, primary.label);
  }

  return shortcuts;
}

export function getLatestProductionScriptLink(generations = [], cycleId = "") {
  const normalizedCycleId = String(cycleId || "");
  const candidates = (Array.isArray(generations) ? generations : [])
    .filter((item) => {
      const url = String(item?.drive_producao_pdf_url || "").trim();
      if (!url) return false;
      if (!normalizedCycleId) return true;
      return String(item?.ciclo_mensal_id || "") === normalizedCycleId;
    })
    .sort((a, b) => {
      const bDate = String(b?.drive_producao_pdf_saved_at || b?.ultima_revisao_em || b?.gerado_em || b?.updated_date || b?.created_date || "");
      const aDate = String(a?.drive_producao_pdf_saved_at || a?.ultima_revisao_em || a?.gerado_em || a?.updated_date || a?.created_date || "");
      return bDate.localeCompare(aDate);
    });

  const latest = candidates[0];
  if (!latest) return null;
  return {
    key: "roteiro_producao",
    url: String(latest.drive_producao_pdf_url || "").trim(),
    fileId: String(latest.drive_producao_pdf_file_id || "").trim(),
    label: "Roteiro de produção",
    generationId: latest.id || "",
  };
}

export function getCycleDriveFolder(cycle = {}) {
  return {
    folderId: cycle.driveFolderId || "",
    url: cycle.pasta_drive || buildDriveFolderUrl(cycle.driveFolderId),
    label: cycle.mes_referencia || "Pasta mensal",
  };
}
