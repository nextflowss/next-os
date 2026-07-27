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

export async function loadPieceTaskGenerationState(piece) {
  const tasks = piece?.ciclo_mensal_id
    ? await tarefaService.listByCycle(piece.ciclo_mensal_id)
    : [];
  return getPieceTaskGenerationState(piece, tasks);
}
