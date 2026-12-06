import { criarPeca } from "@/commands/producao/peca.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";
import { pieceFormatPrefix } from "@/services/producao/piece-format.service";
import { isRecordingScheduleTask } from "@/services/producao/task-completion-rules";

export function buildCyclePieceBlueprints(product, { groupProjectPhotos = false } = {}) {
  if (!product) return [];
  const pieces = [];
  const addDeliverable = (quantity, prefix, type, duration = 0) => {
    const total = Number(quantity || 0);
    if (total <= 0) return;
    const itemPrefix = String(prefix || "").trim() || pieceFormatPrefix(type);
    if (groupProjectPhotos && type === "foto" && Number.isInteger(total) && total > 1) {
      pieces.push({
        nome_peca: itemPrefix,
        tipo_de_peca: type,
        duracao_max_segundos: 0,
        controle_entregavel: "lote",
        quantidade_total: total,
        quantidade_concluida: 0,
      });
      return;
    }
    for (let index = 1; index <= total; index += 1) {
      pieces.push({
        nome_peca: total === 1 ? itemPrefix : `${itemPrefix} ${String(index).padStart(2, "0")}`,
        tipo_de_peca: type,
        duracao_max_segundos: Number(duration || 0),
        controle_entregavel: "individual",
        quantidade_total: 1,
        quantidade_concluida: 0,
      });
    }
  };

  if (Array.isArray(product.entregaveis) && product.entregaveis.length > 0) {
    for (const item of product.entregaveis) {
      addDeliverable(item?.quantidade, item?.nome || "Entregável", item?.tipo || "outro", item?.duracao_max_segundos);
    }
    return pieces;
  }

  // Compatibilidade somente para produtos legados já vinculados a ciclos/projetos antigos.
  addDeliverable(product.qtd_videos, Number(product.qtd_videos || 0) === 1 ? "Vídeo" : "Reel", Number(product.qtd_videos || 0) === 1 ? "video_curto" : "reels", product.duracao_max_segundos);
  addDeliverable(product.qtd_cards, "Card", "carrossel", 0);
  addDeliverable(product.qtd_stories, "Story", "stories", 0);
  addDeliverable(product.qtd_pecas_extras, "Entregável extra", "outro", 0);
  return pieces;
}

export function buildProjectPieceBlueprints(product) {
  return buildCyclePieceBlueprints(product, { groupProjectPhotos: true });
}

async function ensurePiecesForContext({ context, contextField, product, responsibleId = "", initialStatus = "producao" }) {
  if (!context?.id) throw new Error("Contexto operacional não informado para gerar os entregáveis.");
  const blueprints = contextField === "projeto_id" ? buildProjectPieceBlueprints(product) : buildCyclePieceBlueprints(product);
  if (blueprints.length === 0) {
    return { created: [], skipped: 0, warning: "O produto do ciclo não possui entregáveis configurados para gerar entregáveis." };
  }

  const existing = await authorizedDataService.listRelatedRecords("PecaConteudo", contextField, context.id, "ordem_da_peca");
  const active = existing.filter((piece) => piece.arquivado !== true && piece.status_da_peca !== "cancelado");
  // Reserve cada peça uma vez, inclusive se o título foi alterado após a geração.
  const unmatched = [...active];
  const nextOrder = active.reduce((maximum, piece) => Math.max(maximum, Number(piece.ordem_da_peca || 0)), 0) + 1;
  const owner = String(responsibleId || context.responsavel_id || "").trim();
  if (!owner) throw new Error("Defina o responsável operacional antes de iniciar a edição.");

  const created = [];
  let skipped = 0;
  const unresolved = [];
  // Primeiro reservar por titulo + formato em todo o lote; so depois usar
  // fallback por formato para entregaveis renomeados manualmente.
  for (let index = 0; index < blueprints.length; index += 1) {
    const blueprint = blueprints[index];
    const key = blueprint.nome_peca.trim().toLocaleLowerCase("pt-BR");
    const match = unmatched.findIndex((piece) =>
      (!piece.tipo_de_peca || piece.tipo_de_peca === blueprint.tipo_de_peca)
      && String(piece.nome_peca || "").trim().toLocaleLowerCase("pt-BR") === key);
    if (match >= 0) {
      unmatched.splice(match, 1);
      skipped += 1;
    } else unresolved.push({ blueprint, index });
  }
  for (const { blueprint, index } of unresolved) {
    const match = unmatched.findIndex((piece) => piece.tipo_de_peca === blueprint.tipo_de_peca);
    if (match >= 0) {
      unmatched.splice(match, 1);
      skipped += 1;
      continue;
    }
    const result = await criarPeca({
      nome_peca: blueprint.nome_peca,
      tipo_de_peca: blueprint.tipo_de_peca,
      status_da_peca: initialStatus,
      ciclo_mensal_id: contextField === "ciclo_mensal_id" ? context.id : "",
      projeto_id: contextField === "projeto_id" ? context.id : "",
      cliente_id: context.cliente_id,
      prazo: context.prazo_do_mes || context.prazo || "",
      produto: product?.nome_produto || "",
      responsavel_id: owner,
      publicado: false,
      ordem_da_peca: nextOrder + index,
      canal: "Instagram",
      tema_titulo: "",
      duracao_max_segundos: blueprint.duracao_max_segundos || 0,
      controle_entregavel: blueprint.controle_entregavel || "individual",
      quantidade_total: Number(blueprint.quantidade_total || 1),
      quantidade_concluida: Number(blueprint.quantidade_concluida || 0),
      link_brutos: "",
      legenda_pronta: "",
      link_do_arquivo: "",
    }, { deferProductionSync: true });
    created.push(unwrapCommandResult(result));
  }

  return { created, skipped, warning: "" };
}

export function ensurePiecesForCycle({ cycle, product, responsibleId = "", initialStatus = "producao" }) {
  return ensurePiecesForContext({ context: cycle, contextField: "ciclo_mensal_id", product, responsibleId, initialStatus });
}

export function ensurePiecesForProject({ project, product, responsibleId = "", initialStatus = "producao" }) {
  return ensurePiecesForContext({ context: project, contextField: "projeto_id", product, responsibleId, initialStatus });
}

export async function ensureEditingPiecesForTask(task) {
  const activeStatus = ["em_andamento", "concluida"].includes(String(task?.status || ""));
  const cycleHandoff = Boolean(task?.ciclo_mensal_id) && task?.tipo === "edicao";
  const projectHandoff = Boolean(task?.projeto_id) && ["producao", "edicao"].includes(String(task?.tipo || ""));
  if (!activeStatus || (!cycleHandoff && !projectHandoff) || task?.peca_conteudo_id) {
    return { created: [], skipped: 0, warning: "" };
  }
  if (task.ciclo_mensal_id) {
    const tasks = await authorizedDataService.listRelatedRecords("Tarefa", "ciclo_mensal_id", task.ciclo_mensal_id, "ordem");
    const recordingTasks = tasks.filter((item) => item.arquivado !== true && item.tipo === "gravacao" && !item.peca_conteudo_id && !isRecordingScheduleTask(item) && item.status !== "cancelada");
    if (recordingTasks.length && !recordingTasks.some((item) => ["em_andamento", "concluida"].includes(item.status))) {
      return { created: [], skipped: 0, warning: "Inicie a gravação para liberar os entregáveis da edição." };
    }
    const cycle = await authorizedDataService.getRecord("CicloMensal", task.ciclo_mensal_id);
    if (!cycle) throw new Error("Ciclo da tarefa de edição não encontrado.");
    const product = cycle.produto_id ? await authorizedDataService.getRecord("Catalogo", cycle.produto_id) : null;
    if (!product) return { created: [], skipped: 0, warning: "A edição foi iniciada, mas o ciclo não possui produto configurado para gerar entregáveis automaticamente." };
    return ensurePiecesForCycle({ cycle, product, responsibleId: task.responsavel_id || cycle.responsavel_id, initialStatus: "producao" });
  }
  if (task.projeto_id) {
    const project = await authorizedDataService.getRecord("Projeto", task.projeto_id);
    if (!project) throw new Error("Projeto da tarefa de edição não encontrado.");
    const product = project.produto_catalogo_id ? await authorizedDataService.getRecord("Catalogo", project.produto_catalogo_id) : null;
    if (!product) return { created: [], skipped: 0, warning: "A edição foi iniciada, mas o projeto não possui serviço configurado para gerar entregáveis automaticamente." };
    return ensurePiecesForProject({ project, product, responsibleId: task.responsavel_id || project.responsavel_id, initialStatus: "producao" });
  }
  throw new Error("A tarefa de edição não está vinculada a ciclo ou projeto.");
}