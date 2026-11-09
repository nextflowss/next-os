import { getCycleScriptApproval } from "@/services/producao/cycle-script-approval";
/** @typedef {{id?:string, tipo?:string, titulo?:string, ciclo_mensal_id?:string, peca_conteudo_id?:string, ordem?:number, descricao?:string, checklist?:string, cliente_id?:string, empresa_id?:string, status?:string, arquivado?:boolean}} OperationalTask */
/** @typedef {{task?: OperationalTask, tasks?: OperationalTask[], agenda?: any[], pieces?: any[], cycle?: any, generations?: any[]}} CompletionInputs */
const PUBLISHABLE_TYPES = new Set(["reels", "video_curto", "storytelling", "criativo_campanha", "video_institucional", "stories", "carrossel", "arte_estatica", "foto"]);

function text(value) {
  return String(value || "").trim();
}

export function isRecordingScheduleTask(task = {}) {
  return task?.tipo === "gravacao" && /agendar|agenda|data\/hora|lista de takes/i.test(text(task?.titulo));
}

export function isMonthlyPublicationTask(task = {}) {
  return task?.tipo === "publicacao" && !text(task?.peca_conteudo_id) && /agendar|agenda|publica/i.test(text(task?.titulo));
}

export function isAutoCompletableOperationalTask(task = {}) {
  if (!text(task?.ciclo_mensal_id) || text(task?.peca_conteudo_id)) return false;
  return task?.tipo === "briefing"
    || isRecordingScheduleTask(task)
    || task?.tipo === "edicao"
    || isMonthlyPublicationTask(task);
}

// Conclusoes manuais devem esperar apenas as referencias que realmente
// participam da regra daquela tarefa. Uma falha em Projeto/Contrato, por
// exemplo, nao pode bloquear um roteiro cujo ciclo e historico de PDF ja
// foram confirmados pelo servidor.
export function requiredCompletionResources(task = {}) {
  const resources = new Set(["Tarefa"]);
  const cycleId = text(task?.ciclo_mensal_id);
  const cycleLevelTask = cycleId && !text(task?.peca_conteudo_id);

  if (cycleId) resources.add("CicloMensal");
  if (cycleLevelTask && task?.tipo === "roteiro") resources.add("RoteiroGeracao");
  if (isRecordingScheduleTask(task)) resources.add("Agenda");
  if (cycleLevelTask && (task?.tipo === "edicao" || isMonthlyPublicationTask(task))) resources.add("PecaConteudo");

  return [...resources];
}

export function areTaskCompletionReferencesReady(task = {}, readiness = {}) {
  return requiredCompletionResources(task).every((resource) => readiness?.[resource] === true);
}

export function activeCyclePieces(pieces = [], cycleId = "") {
  return pieces.filter((piece) => piece?.arquivado !== true && piece?.ciclo_mensal_id === cycleId && piece?.status_da_peca !== "cancelado");
}

export function hasPieceScript(piece = {}) {
  const status = text(piece?.status_da_peca).toLowerCase();
  return piece?.publicado === true
    || ["aguardando_aprovacao", "aprovado", "publicado"].includes(status)
    || Boolean(text(piece?.link_do_arquivo))
    || text(piece?.status_roteiro).toLowerCase() === "gerado"
    || Boolean(text(piece?.roteiro_conversa_id))
    || Boolean(text(piece?.roteiros_ia))
    || Boolean(text(piece?.roteiro_drive_url));
}

/** @param {CompletionInputs} [options] */
export function getTaskCompletionRequirements({ task = {}, tasks = [], agenda = [], pieces = [], cycle = null, generations = [] } = {}) {
  const missing = [];
  const cycleId = text(task?.ciclo_mensal_id);
  const order = Number(task?.ordem || 0);

  if (cycleId && !text(task?.peca_conteudo_id) && order > 1) {
    const previous = tasks
      .filter((candidate) => candidate?.arquivado !== true
        && candidate?.ciclo_mensal_id === cycleId
        && !text(candidate?.peca_conteudo_id)
        && Number(candidate?.ordem || 0) > 0
        && Number(candidate?.ordem || 0) < order
        && !["concluida", "cancelada"].includes(text(candidate?.status)))
      .sort((a, b) => Number(a?.ordem || 0) - Number(b?.ordem || 0));
    if (previous.length) missing.push(`Concluir primeiro: ${previous[0].titulo || "etapa anterior"}`);
  }

  if (task?.tipo === "briefing") {
    const briefing = text(cycle?.briefing_mensal) || text(task?.descricao);
    if (briefing.length < 20) missing.push("Salvar o briefing mensal organizado");
  }

  if (task?.tipo === "planejamento" && !text(task?.peca_conteudo_id)) {
    const planning = text(cycle?.pautas_mes) || text(task?.descricao) || text(task?.checklist);
    if (planning.length < 10) missing.push("Registrar ou revisar as pautas do período");
  }

  if (task?.tipo === "roteiro" && cycleId && !text(task?.peca_conteudo_id)) {
    const scriptApproval = getCycleScriptApproval(
      generations,
      cycleId,
      text(cycle?.cliente_id || task?.cliente_id),
      text(cycle?.empresa_id || task?.empresa_id),
    );
    // Se nenhum PDF foi criado no Next OS, o roteiro pode ter sido preparado
    // diretamente na gravação/fora do app. Nesse caso a conclusão manual é válida.
    // Se existe PDF no fluxo, preservamos a aprovação do cliente como requisito.
    if (scriptApproval.scripts.length > 0) missing.push(...scriptApproval.missing);
  }

  if (isRecordingScheduleTask(task)) {
    const events = agenda.filter((event) => event?.arquivado !== true
      && event?.status !== "cancelado"
      && event?.tipo === "gravacao"
      && (event?.tarefa_id === task?.id || (!text(event?.tarefa_id) && event?.ciclo_mensal_id === cycleId)));
    if (!events.length) missing.push("Agendar uma data e horário de gravação");
  }

  if (task?.tipo === "edicao" && cycleId && !text(task?.peca_conteudo_id)) {
    const targets = activeCyclePieces(pieces, cycleId).filter((piece) => PUBLISHABLE_TYPES.has(text(piece?.tipo_de_peca)));
    const ready = targets.filter((piece) => Boolean(text(piece?.link_do_arquivo)) || ["aprovado", "publicado"].includes(text(piece?.status_da_peca)));
    if (!targets.length) missing.push("Gerar os entregáveis após iniciar a gravação antes de concluir a edição");
    else if (ready.length < targets.length) missing.push(`Finalizar os arquivos dos entregáveis (${ready.length}/${targets.length})`);
  }

  if (isMonthlyPublicationTask(task) && cycleId) {
    const targets = activeCyclePieces(pieces, cycleId).filter((piece) => PUBLISHABLE_TYPES.has(text(piece?.tipo_de_peca)));
    const ready = targets.filter((piece) => piece?.publicado === true
      || text(piece?.status_da_peca) === "publicado"
      || Boolean(text(piece?.data_publicacao_prevista)));
    if (!targets.length) missing.push("Gerar os entregáveis do ciclo");
    else if (ready.length < targets.length) missing.push(`Programar as publicações dos entregáveis (${ready.length}/${targets.length})`);
  }

  return {
    ready: missing.length === 0,
    missing,
  };
}