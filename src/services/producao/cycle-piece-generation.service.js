import { criarPeca } from "@/commands/producao/peca.commands";
import { authorizedDataService } from "@/services/access/access.service";
import { unwrapCommandResult } from "@/services/core/command-result";

export function buildCyclePieceBlueprints(product) {
  if (!product) return [];
  const pieces = [];
  const addDeliverable = (quantity, prefix, type, duration = 0, control = "lote") => {
    const total = Number(quantity || 0);
    if (total <= 0) return;
    if (control !== "individual") {
      pieces.push({
        nome_peca: prefix,
        tipo_de_peca: type,
        duracao_max_segundos: Number(duration || 0),
        controle_entregavel: "lote",
        quantidade_total: total,
        quantidade_concluida: 0,
      });
      return;
    }
    for (let index = 1; index <= total; index += 1) {
      pieces.push({
        nome_peca: total === 1 ? prefix : `${prefix} ${String(index).padStart(2, "0")}`,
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
      addDeliverable(item?.quantidade, item?.nome || "Entregável", item?.tipo || "outro", item?.duracao_max_segundos, item?.controle || "lote");
    }
    return pieces;
  }

  // Compatibilidade somente para produtos legados já vinculados a ciclos/projetos antigos.
  addDeliverable(product.qtd_videos, "Vídeo", Number(product.qtd_videos || 0) === 1 ? "video_curto" : "reels", product.duracao_max_segundos, "individual");
  addDeliverable(product.qtd_cards, "Card", "carrossel", 0, "individual");
  addDeliverable(product.qtd_stories, "Story", "stories", 0, "individual");
  addDeliverable(product.qtd_pecas_extras, "Peça extra", "outro", 0, "individual");
  return pieces;
}

async function ensurePiecesForContext({ context, contextField, product, responsibleId = "", initialStatus = "producao" }) {
  if (!context?.id) throw new Error("Contexto operacional não informado para gerar os entregáveis.");
  const blueprints = buildCyclePieceBlueprints(product);
  if (blueprints.length === 0) {
    return { created: [], skipped: 0, warning: "O produto do ciclo não possui entregáveis configurados para gerar peças." };
  }

  const existing = await authorizedDataService.listRelatedRecords("PecaConteudo", contextField, context.id, "ordem_da_peca");
  const active = existing.filter((piece) => piece.arquivado !== true);
  const existingNames = new Set(active.map((piece) => String(piece.nome_peca || "").trim().toLowerCase()));
  const nextOrder = active.reduce((maximum, piece) => Math.max(maximum, Number(piece.ordem_da_peca || 0)), 0) + 1;
  const owner = String(responsibleId || context.responsavel_id || "").trim();
  if (!owner) throw new Error("Defina o responsável operacional antes de iniciar a edição.");

  const created = [];
  let skipped = 0;
  for (let index = 0; index < blueprints.length; index += 1) {
    const blueprint = blueprints[index];
    const key = blueprint.nome_peca.trim().toLowerCase();
    if (existingNames.has(key)) {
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
    existingNames.add(key);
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
  if (task?.tipo !== "edicao" || task?.status !== "em_andamento" || task?.peca_conteudo_id) {
    return { created: [], skipped: 0, warning: "" };
  }
  if (task.ciclo_mensal_id) {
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
