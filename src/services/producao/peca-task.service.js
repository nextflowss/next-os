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
  if (["reels", "video_curto", "video_institucional", "criativo_campanha", "outro"].includes(type)) return TEMPLATES.video;
  if (["carrossel", "arte_estatica", "capa", "thumbnail", "foto"].includes(type)) return TEMPLATES.card;
  if (["stories", "storytelling"].includes(type)) return TEMPLATES.story;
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
  const targetTemplates = getTaskTemplatesForPiece(afterPiece);
  const targetByKey = new Map(targetTemplates.map((template) => [`${template.id}:${template.tipo}`, template]));
  const oldKeys = new Set(oldTemplates.map((template) => `${template.id}:${template.tipo}`));
  // Peças legadas podem trazer tarefas de vídeo mesmo após terem sido
  // classificadas como storytelling. Reconhecer templates antigos conhecidos
  // permite arquivar apenas pendências incompatíveis na troca de formato.
  const recognizedKeys = new Set(Object.values(TEMPLATES).flatMap((templates) => templates.map((template) => `${template.id}:${template.tipo}`)));
  const formatChanged = String(beforePiece?.tipo_de_peca || "") !== String(afterPiece?.tipo_de_peca || "");
  const activeTasks = tasks.filter((task) => task?.arquivado !== true && task?.peca_conteudo_id === afterPiece?.id);
  const completed = activeTasks.filter((task) => task.status === "concluida");
  const mutableTasks = activeTasks.filter((task) => ["pendente", "em_andamento"].includes(String(task.status || "")));
  const keep = [];
  const archive = [];

  for (const task of mutableTasks) {
    const key = task.template_tarefa_id ? `${task.template_tarefa_id}:${task.tipo}` : "";
    const targetTemplate = key ? targetByKey.get(key) : null;
    if (targetTemplate) {
      keep.push({ task, template: targetTemplate, titleChanged: task.titulo !== targetTemplate.titulo });
      continue;
    }
    if (key && (oldKeys.has(key) || (formatChanged && recognizedKeys.has(key)))) archive.push(task);
  }

  const preservedKeys = new Set([
    ...completed.map((task) => task.template_tarefa_id ? `${task.template_tarefa_id}:${task.tipo}` : "").filter(Boolean),
    ...keep.map(({ task }) => `${task.template_tarefa_id}:${task.tipo}`),
  ]);
  const create = targetTemplates.filter((template) => !preservedKeys.has(`${template.id}:${template.tipo}`));

  const responsibleByType = {};
  for (const task of [...activeTasks].sort((a, b) => Number(a.ordem || 0) - Number(b.ordem || 0))) {
    const responsibleId = String(task?.responsavel_id || task?.responsaveis_ids?.[0] || "").trim();
    if (responsibleId && task?.tipo && !responsibleByType[task.tipo]) responsibleByType[task.tipo] = responsibleId;
  }
  const fallbackResponsibleId = String(afterPiece?.responsavel_id || beforePiece?.responsavel_id || "").trim();
  const assignmentsByType = Object.fromEntries(create.map((template) => [
    template.tipo,
    responsibleByType[template.tipo] || fallbackResponsibleId,
  ]));

  return { targetTemplates, keep, archive, create, completed, assignmentsByType };
}

export async function loadPieceTaskGenerationState(piece) {
  const tasks = piece?.ciclo_mensal_id
    ? await tarefaService.listByCycle(piece.ciclo_mensal_id)
    : [];
  return getPieceTaskGenerationState(piece, tasks);
}
