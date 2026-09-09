import { tarefaService } from "@/services/producao/tarefa.service";

const TEMPLATES = {
  video: [
    { id: "definir-tema", titulo: "Definir tema", tipo: "planejamento" },
    { id: "criar-roteiro", titulo: "Criar roteiro", tipo: "roteiro" },
    { id: "gravar-material", titulo: "Gravar ou separar material", tipo: "gravacao" },
    { id: "editar-video", titulo: "Editar vídeo", tipo: "edicao" },
    { id: "criar-capa", titulo: "Criar capa", tipo: "producao" },
    { id: "criar-legenda", titulo: "Criar legenda", tipo: "producao" },
    { id: "revisao", titulo: "Enviar para revisão", tipo: "revisao" },
    { id: "aprovacao", titulo: "Enviar para aprovação", tipo: "aprovacao" },
    { id: "publicacao", titulo: "Publicar ou finalizar", tipo: "publicacao" },
  ],
  card: [
    { id: "definir-tema", titulo: "Definir tema", tipo: "planejamento" },
    { id: "criar-texto", titulo: "Criar texto principal", tipo: "roteiro" },
    { id: "criar-design", titulo: "Criar design", tipo: "producao" },
    { id: "revisar-arte", titulo: "Revisar arte", tipo: "revisao" },
    { id: "aprovacao", titulo: "Enviar para aprovação", tipo: "aprovacao" },
    { id: "publicacao", titulo: "Publicar ou finalizar", tipo: "publicacao" },
  ],
  story: [
    { id: "definir-mensagem", titulo: "Definir mensagem", tipo: "planejamento" },
    { id: "criar-layout", titulo: "Criar layout", tipo: "producao" },
    { id: "revisao", titulo: "Revisar", tipo: "revisao" },
    { id: "publicacao", titulo: "Publicar", tipo: "publicacao" },
  ],
};

export function getTaskTemplatesForPiece(piece = {}) {
  const type = piece.tipo_de_peca || "";
  if (["reels", "video_curto"].includes(type)) return TEMPLATES.video;
  if (["carrossel", "arte_estatica", "capa", "thumbnail"].includes(type)) return TEMPLATES.card;
  if (type === "stories") return TEMPLATES.story;
  return TEMPLATES.video;
}

export function taskMatchesTemplate(task, piece, template) {
  if (!task || task.arquivado === true || task.peca_conteudo_id !== piece.id) return false;
  if (task.template_tarefa_id) {
    return task.template_tarefa_id === template.id && task.tipo === template.tipo;
  }
  return task.tipo === template.tipo && task.titulo === template.titulo;
}

export function getPieceTaskGenerationState(piece, tasks = []) {
  const templates = getTaskTemplatesForPiece(piece);
  const missingTemplates = templates.filter((template) => !tasks.some((task) => taskMatchesTemplate(task, piece, template)));
  const existingCount = templates.length - missingTemplates.length;
  return {
    templates,
    missingTemplates,
    existingCount,
    total: templates.length,
    status: existingCount === 0 ? "none" : missingTemplates.length === 0 ? "complete" : "partial",
  };
}

export function planPieceTaskFormatReconciliation(beforePiece = {}, afterPiece = {}, tasks = []) {
  const oldTemplates = getTaskTemplatesForPiece(beforePiece);
  const nextTemplates = getTaskTemplatesForPiece(afterPiece);
  const nextByKey = new Map(nextTemplates.map((template) => [`${template.id}:${template.tipo}`, template]));
  const activeTasks = tasks.filter((task) => task?.arquivado !== true && task?.peca_conteudo_id === afterPiece.id);
  const mutableTasks = activeTasks.filter((task) => ["pendente", "em_andamento"].includes(String(task.status || "")));
  const completedTasks = activeTasks.filter((task) => task.status === "concluida");

  const oldKeys = new Set(oldTemplates.map((template) => `${template.id}:${template.tipo}`));
  const keep = [];
  const archive = [];

  for (const task of mutableTasks) {
    const key = task.template_tarefa_id ? `${task.template_tarefa_id}:${task.tipo}` : "";
    const nextTemplate = key ? nextByKey.get(key) : null;
    if (nextTemplate) {
      keep.push({ task, template: nextTemplate, titleChanged: task.titulo !== nextTemplate.titulo });
      continue;
    }
    if (key && oldKeys.has(key)) archive.push(task);
  }

  const preservedKeys = new Set([
    ...completedTasks.map((task) => task.template_tarefa_id ? `${task.template_tarefa_id}:${task.tipo}` : "").filter(Boolean),
    ...keep.map(({ task }) => `${task.template_tarefa_id}:${task.tipo}`),
  ]);
  const create = nextTemplates.filter((template) => !preservedKeys.has(`${template.id}:${template.tipo}`));

  return { keep, archive, create, completed: completedTasks };
}

export function planPieceTaskFormatReconciliation(beforePiece, afterPiece, tasks = []) {
  const activeTasks = tasks.filter((task) => task?.arquivado !== true && task?.peca_conteudo_id === afterPiece?.id);
  const targetTemplates = getTaskTemplatesForPiece(afterPiece);
  const targetKeys = new Set(targetTemplates.map((template) => `${template.id}:${template.tipo}`));
  const kept = [];
  const archive = [];
  const preservedInProgress = [];

  for (const task of activeTasks) {
    const key = `${task.template_tarefa_id || ""}:${task.tipo || ""}`;
    const matchesTarget = task.template_tarefa_id
      ? targetKeys.has(key)
      : targetTemplates.some((template) => taskMatchesTemplate(task, afterPiece, template));
    if (matchesTarget || task.status === "concluida") {
      kept.push(task);
      continue;
    }
    if (task.status === "em_andamento") {
      kept.push(task);
      preservedInProgress.push(task);
      continue;
    }
    if (task.status === "pendente") {
      archive.push(task);
      continue;
    }
    kept.push(task);
  }

  const missingTemplates = targetTemplates.filter((template) => !kept.some((task) => taskMatchesTemplate(task, afterPiece, template)));
  const responsibleByType = {};
  for (const task of [...kept, ...archive]) {
    const responsibleId = String(task?.responsavel_id || task?.responsaveis_ids?.[0] || "").trim();
    if (responsibleId && task?.tipo && !responsibleByType[task.tipo]) responsibleByType[task.tipo] = responsibleId;
  }
  const fallbackResponsibleId = String(afterPiece?.responsavel_id || beforePiece?.responsavel_id || "").trim();
  const assignmentsByType = Object.fromEntries(missingTemplates.map((template) => [
    template.tipo,
    responsibleByType[template.tipo] || fallbackResponsibleId,
  ]));

  return { targetTemplates, kept, archive, preservedInProgress, missingTemplates, assignmentsByType };
}

export async function loadPieceTaskGenerationState(piece) {
  const tasks = piece?.ciclo_mensal_id
    ? await tarefaService.listByCycle(piece.ciclo_mensal_id)
    : [];
  return getPieceTaskGenerationState(piece, tasks);
}
