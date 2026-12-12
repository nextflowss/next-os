// Geracao idempotente de entregaveis no servidor; nunca depende de o Safari
// continuar aberto durante o handoff da gravacao para a edicao.
import { findApprovedRoteiroForDeliverable, loadApprovedCycleRoteiroPackage } from "./approved-roteiro-captions.ts";
import { buildWeeklyDeliverySchedule } from "./cycle-delivery-deadlines.ts";
const FORMAT_PREFIX: Record<string, string> = {
  video_curto: "Vídeo", reels: "Reel", storytelling: "Storytelling",
  criativo_campanha: "Criativo", video_institucional: "Vídeo institucional",
  carrossel: "Carrossel", arte_estatica: "Arte", stories: "Story",
  capa: "Capa", thumbnail: "Thumbnail", foto: "Foto", outro: "Entregável",
};
const MAX_PIECES = 120;
const BATCH_SIZE = 4;

function text(value: unknown) { return String(value ?? "").trim(); }

function validQuantity(value: unknown) {
  const number = Number(value || 0);
  return Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
}

export function cyclePieceBlueprints(product: any) {
  if (!product) return [];
  const explicit = Array.isArray(product.entregaveis) && product.entregaveis.length > 0;
  const definitions = explicit ? product.entregaveis : [
    { quantidade: product.qtd_videos, nome: validQuantity(product.qtd_videos) === 1 ? "Vídeo" : "Reel",
      tipo: validQuantity(product.qtd_videos) === 1 ? "video_curto" : "reels", duracao_max_segundos: product.duracao_max_segundos },
    { quantidade: product.qtd_cards, nome: "Card", tipo: "carrossel" },
    { quantidade: product.qtd_stories, nome: "Story", tipo: "stories" },
    { quantidade: product.qtd_pecas_extras, nome: "Entregável extra", tipo: "outro" },
  ];
  const blueprints: Array<{ name: string; type: string; duration: number }> = [];
  for (const definition of definitions) {
    const quantity = validQuantity(definition?.quantidade);
    if (quantity + blueprints.length > MAX_PIECES) {
      throw new Error("Quantidade de entregáveis excede o limite seguro de geração.");
    }
    const type = text(definition?.tipo) || "outro";
    const prefix = text(definition?.nome) || (explicit ? "Entregável" : FORMAT_PREFIX[type] || "Entregável");
    for (let index = 1; index <= quantity; index += 1) {
      blueprints.push({
        name: quantity === 1 ? prefix : `${prefix} ${String(index).padStart(2, "0")}`,
        type,
        duration: Math.max(0, Number(definition?.duracao_max_segundos || 0) || 0),
      });
    }
  }
  return blueprints;
}

export function isRecordingHandoffTask(task: any) {
  return Boolean(text(task?.ciclo_mensal_id)) && text(task?.tipo) === "gravacao"
    && !text(task?.peca_conteudo_id)
    && !/agendar|agenda|data\/hora|lista de takes/i.test(text(task?.titulo));
}

export function isCycleEditingHandoffTask(task: any) {
  return Boolean(text(task?.ciclo_mensal_id)) && text(task?.tipo) === "edicao"
    && !text(task?.peca_conteudo_id);
}

export async function ensureCycleDeliverablesOnServer(options: {
  entities: any;
  task: any;
  empresaId: string;
  afterCreate?: (piece: any) => Promise<void>;
}) {
  const { entities, task, empresaId, afterCreate } = options;
  const cycleId = text(task?.ciclo_mensal_id);
  if (!cycleId || ![isRecordingHandoffTask(task), isCycleEditingHandoffTask(task)].some(Boolean)) {
    return { created: [], skipped: 0, warning: "" };
  }
  const [cycle, tasks, existing] = await Promise.all([
    entities.CicloMensal.get(cycleId),
    entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem", 200),
    entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "ordem_da_peca", 200),
  ]);
  if (!cycle || text(cycle.empresa_id) !== empresaId || cycle.arquivado === true) {
    throw new Error("Ciclo de gravacao indisponivel.");
  }
  if (!Array.isArray(tasks) || tasks.length >= 200) {
    throw new Error("Conjunto de tarefas do ciclo excede o limite seguro.");
  }
  const active = tasks.filter((row: any) => row?.arquivado !== true && row?.status !== "cancelada");
  // A gravacao pode acontecer em varias datas: basta comecar a captacao
  // de materiais para liberar cada entregavel para a producao individual.
  // Agendar a gravacao nao conta como inicio da captacao.
  const recordingStarted = isRecordingHandoffTask(task)
    ? ["em_andamento", "concluida"].includes(text(task.status))
    : active.some((row: any) => isRecordingHandoffTask(row)
      && ["em_andamento", "concluida"].includes(text(row.status)));
  if (!recordingStarted) {
    return { created: [], skipped: 0, warning: "Inicie a gravação para liberar os entregáveis." };
  }
  if (!text(cycle.produto_id)) {
    return { created: [], skipped: 0, warning: "Vincule um produto ao ciclo para gerar os entregáveis." };
  }
  const product = await entities.Catalogo.get(text(cycle.produto_id));
  if (!product || text(product.empresa_id) !== empresaId) {
    return { created: [], skipped: 0, warning: "Produto do ciclo indisponível para a geração automática." };
  }
  const blueprints = cyclePieceBlueprints(product);
  const weeklySchedule = buildWeeklyDeliverySchedule(cycle, blueprints.length);
  const scheduledBlueprints = blueprints.map((blueprint, index) => ({
    ...blueprint,
    milestone: weeklySchedule[index] || null,
  }));
  if (!scheduledBlueprints.length) {
    return { created: [], skipped: 0, warning: "O produto não possui entregáveis configurados." };
  }
  if (!Array.isArray(existing) || existing.length >= 200) {
    throw new Error("Conjunto de entregáveis do ciclo excede o limite seguro.");
  }
  const unmatched = existing.filter((row: any) => row?.arquivado !== true && row?.status_da_peca !== "cancelado");
  const editor = active.find((row: any) => row?.tipo === "edicao" && !text(row?.peca_conteudo_id));
  const owner = text(editor?.responsavel_id || cycle?.responsavel_id || task?.responsavel_id);
  const missing: Array<{ name: string; type: string; duration: number; milestone: any; order: number }> = [];
  const matched: Array<{ row: any; blueprint: { name: string; type: string; duration: number; milestone: any }; exact: boolean }> = [];
  let skipped = 0;
  let nextOrder = unmatched.reduce((max: number, row: any) => Math.max(max, Number(row.ordem_da_peca || 0)), 0) + 1;
  // Primeira passada: reservar TODOS os titulos exatos antes de conciliar
  // por formato. Um Reel 03 existente nao pode ocupar a vaga do Reel 02.
  const withoutExactMatch: typeof scheduledBlueprints = [];
  for (const blueprint of scheduledBlueprints) {
    const normalized = blueprint.name.trim().toLocaleLowerCase("pt-BR");
    const at = unmatched.findIndex((row: any) =>
      (!text(row.tipo_de_peca) || row.tipo_de_peca === blueprint.type)
      && text(row.nome_peca).toLocaleLowerCase("pt-BR") === normalized);
    if (at >= 0) {
      const [row] = unmatched.splice(at, 1);
      matched.push({ row, blueprint, exact: true });
      skipped += 1;
    } else withoutExactMatch.push(blueprint);
  }
  // Segunda passada: preservar titulos editados manualmente, usando somente
  // pecas que nao foram reservadas na primeira passada.
  for (const blueprint of withoutExactMatch) {
    const at = unmatched.findIndex((row: any) => row.tipo_de_peca === blueprint.type);
    if (at >= 0) {
      const [row] = unmatched.splice(at, 1);
      // Peças com título renomeado são preservadas, sem associação de
      // roteiro por posição/semelhança que poderia trocar as legendas.
      matched.push({ row, blueprint, exact: false });
      skipped += 1;
    } else missing.push({ ...blueprint, order: nextOrder++ });
  }
  const canAutoBackfill = (row: any) => row.publicado !== true
    && !text(row.link_do_arquivo) && !text(row.link_brutos)
    && !["revisao_interna", "aguardando_aprovacao", "aprovado", "publicado", "cancelado"].includes(text(row.status_da_peca));
  const manualReleases = entities.RoteiroControle?.filter
    ? await entities.RoteiroControle.filter({ empresa_id: empresaId, ciclo_mensal_id: cycleId }, "indice_video", 100).catch(() => [])
    : [];
  const releasedIndexes = new Set((Array.isArray(manualReleases) ? manualReleases : [])
    .filter((row: any) => row?.arquivado !== true && row?.status === "liberado"
      && text(row.empresa_id) === empresaId && text(row.cliente_id) === text(cycle.cliente_id))
    .map((row: any) => Number(row.indice_video)));
  const needsScriptBackfill = matched.some(({ row, exact, blueprint }) => exact && canAutoBackfill(row)
    && ((!text(row.tema_titulo) || !text(row.legenda_pronta) || !text(row.roteiro_conversa_id))
      || (releasedIndexes.has(Number(blueprint.order)) && !text(row.status_roteiro))));
  const needsDeadlineBackfill = matched.some(({ row, blueprint }) => blueprint.milestone
    && (!Number(row.semana_entrega) || !text(row.prazo_gravacao) || !text(row.prazo_edicao) || !text(row.prazo)));
  if (!missing.length && !needsScriptBackfill && !needsDeadlineBackfill) return { created: [], skipped, updated: 0, warning: "" };
  if (missing.length && !owner) throw new Error("Defina o responsável pela edição antes de gerar os entregáveis.");

  // O pacote de roteiros pode ter sido aprovado ANTES de a gravação gerar
  // os entregáveis. Buscar somente a versão aprovada deste mesmo tenant/ciclo.
  // Falhas dessa consulta não cancelam a criação da peça já confirmada.
  let approvedScripts: Awaited<ReturnType<typeof loadApprovedCycleRoteiroPackage>> = null;
  let captionWarning = "";
  try {
    approvedScripts = await loadApprovedCycleRoteiroPackage({
      entities, empresaId, cycleId, clientId: text(cycle.cliente_id),
    });
  } catch {
    captionWarning = "Os entregáveis foram gerados, mas a vinculação de suas legendas precisa ser retomada no Roteiros IA.";
  }

  // Roteiros aprovados podem ter chegado antes ou depois dos entregáveis.
  // Completar somente campos vazios; nunca substituir legenda, titulo, arquivo
  // ou revisão que a equipe já editou em um entregável existente.
  let updated = 0;
  let failedUpdates = 0;
  if (needsScriptBackfill || needsDeadlineBackfill) {
    const patches = matched.map(({ exact, row, blueprint }) => {
        const data: Record<string, unknown> = {};
        const milestone = blueprint.milestone;
        const legacyMilestones = !Number(row.semana_entrega) && !text(row.prazo_gravacao) && !text(row.prazo_edicao);
        if (milestone) {
          if (!Number(row.semana_entrega)) data.semana_entrega = milestone.week;
          if (!text(row.prazo_gravacao)) data.prazo_gravacao = milestone.recordingDue;
          if (!text(row.prazo_edicao)) data.prazo_edicao = milestone.editingDue;
          if (legacyMilestones) data.prazo = text(row.data_publicacao_prevista) || milestone.deliveryDue;
          else if (!text(row.prazo)) data.prazo = milestone.deliveryDue;
        }
        if (exact && canAutoBackfill(row) && releasedIndexes.has(Number(blueprint.order))
          && !text(row.status_roteiro) && !text(row.roteiro_conversa_id)) {
          data.status_roteiro = "liberado_manual";
        }
        if (approvedScripts && exact && canAutoBackfill(row)) {
          const approved = findApprovedRoteiroForDeliverable(approvedScripts, blueprint);
          if (approved && (!text(row.roteiro_conversa_id) || text(row.roteiro_conversa_id) === approved.conversationId)) {
            if (!text(row.tema_titulo)) data.tema_titulo = approved.title;
            if (!text(row.legenda_pronta)) data.legenda_pronta = approved.caption;
            if (!text(row.roteiro_conversa_id) && !text(row.status_roteiro) && !text(row.roteiros_ia)) {
              data.roteiro_conversa_id = approved.conversationId;
              data.status_roteiro = "gerado";
              data.roteiros_ia = JSON.stringify({ status: "roteiros_gerados", ideias: [approved.script] });
            }
          }
        }
        return Object.keys(data).length ? { id: row.id, data } : null;
      }).filter(Boolean) as Array<{ id: string; data: Record<string, unknown> }>;
    for (let offset = 0; offset < patches.length; offset += BATCH_SIZE) {
      const outcomes = await Promise.allSettled(patches.slice(offset, offset + BATCH_SIZE)
        .map(({ id, data }) => entities.PecaConteudo.update(id, data)));
      updated += outcomes.filter((outcome) => outcome.status === "fulfilled").length;
      failedUpdates += outcomes.filter((outcome) => outcome.status === "rejected").length;
    }
  }

  const created: any[] = [];
  let failed = 0;
  for (let offset = 0; offset < missing.length; offset += BATCH_SIZE) {
    const chunk = missing.slice(offset, offset + BATCH_SIZE);
    const outcomes = await Promise.allSettled(chunk.map((piece) => {
      const approved = findApprovedRoteiroForDeliverable(approvedScripts, piece);
      return entities.PecaConteudo.create({
      empresa_id: empresaId,
      nome_peca: piece.name,
      tipo_de_peca: piece.type,
      status_da_peca: "producao",
      ciclo_mensal_id: cycleId,
      projeto_id: "",
      cliente_id: cycle.cliente_id,
      semana_entrega: piece.milestone?.week || 0,
      prazo_gravacao: piece.milestone?.recordingDue || "",
      prazo_edicao: piece.milestone?.editingDue || "",
      prazo: piece.milestone?.deliveryDue || cycle.prazo_do_mes || "",
      produto: product.nome_produto || "",
      responsavel_id: owner,
      publicado: false,
      ordem_da_peca: piece.order,
      canal: "Instagram",
      tema_titulo: approved?.title || "",
      ...(approved ? {
        roteiro_conversa_id: approved.conversationId,
        status_roteiro: "gerado",
        roteiros_ia: JSON.stringify({ status: "roteiros_gerados", ideias: [approved.script] }),
      } : releasedIndexes.has(Number(piece.order)) ? {
        status_roteiro: "liberado_manual",
      } : {}),
      duracao_max_segundos: piece.duration,
      controle_entregavel: "individual",
      quantidade_total: 1,
      quantidade_concluida: 0,
      link_brutos: "",
      legenda_pronta: approved?.caption || "",
      link_do_arquivo: "",
    });
    }));
    for (const outcome of outcomes) {
      if (outcome.status === "fulfilled") created.push(outcome.value);
      else failed += 1;
    }
  }
  if (afterCreate && created.length) {
    // Registrar auditoria sem transformar um entregavel ja criado em falha.
    await Promise.allSettled(created.map((piece) => afterCreate(piece)));
  }
  return {
    created,
    skipped,
    updated,
    warning: [
      failed ? `Foram criados ${created.length} entregáveis; ${failed} ficaram pendentes para retomada.` : "",
      failedUpdates ? `A sincronização de ${failedUpdates} entregável(is) precisa ser retomada.` : "",
      captionWarning,
    ].filter(Boolean).join(" "),
  };
}
