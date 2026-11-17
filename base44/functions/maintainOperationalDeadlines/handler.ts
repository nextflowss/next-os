import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { contractPeriodForDate } from "../../shared/contract-period.ts";
import { buildWeeklyDeliverySchedule, initialTaskDeadline, nextTaskDeadline } from "../../shared/cycle-delivery-deadlines.ts";
import { buildWeeklyScriptPlan } from "../../shared/weekly-script-milestones.ts";

export type MaintainOperationalDeadlinesDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
};

const defaultDependencies: MaintainOperationalDeadlinesDependencies = {
  createClient: createClientFromRequest,
};

const LIMIT = 500;
const CLOSED_TASKS = new Set(["concluida", "cancelada"]);
const CLOSED_PIECES = new Set(["publicado", "cancelado"]);
const CLOSED_CYCLES = new Set(["concluido", "cancelado"]);
const CLOSED_PROJECTS = new Set(["concluido", "cancelado"]);
const RECURRING_PRODUCT_TYPES = new Set(["recorrencia", "assinatura"]);

function brazilToday(now: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isRecurringContract(contract: any, product: any) {
  if (product) {
    return product?.categoria_produto === "recorrente"
      || RECURRING_PRODUCT_TYPES.has(String(product?.tipo_contrato || ""));
  }
  return String(contract?.tipo_valor || "") === "mensal";
}

function contractCoversMonth(contract: any, firstDate: string, lastDate: string) {
  const start = String(contract?.data_inicio || "").slice(0, 10);
  if (start && start > lastDate) return false;
  const end = String(contract?.data_fim || "").slice(0, 10);
  if (end && end < firstDate) return false;
  return true;
}

function responsibleIdsFromCycle(cycle: any) {
  const ids = Array.isArray(cycle?.responsaveis_ids) && cycle.responsaveis_ids.length
    ? cycle.responsaveis_ids
    : [cycle?.responsavel_id].filter(Boolean);
  return [...new Set(ids.map((id: unknown) => String(id || "").trim()).filter(Boolean))];
}

function dueDate(value: unknown) {
  if (!value) return null;
  const parsed = new Date(`${String(value)}T23:59:59`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function taskStatus(task: any) {
  return String(task?.status || (task?.concluida === true ? "concluida" : "pendente"));
}

function pieceStatus(piece: any) {
  return String(piece?.status_da_peca || (piece?.publicado === true ? "publicado" : "briefing"));
}

function isBlocked(task: any, tasksById: Map<string, any>) {
  if (taskStatus(task) === "bloqueada") return true;
  const dependencies = Array.isArray(task?.dependencias) ? task.dependencias.filter(Boolean) : [];
  return dependencies.some((id: string) => {
    const dependency = tasksById.get(id);
    return !dependency || dependency.arquivado === true || taskStatus(dependency) !== "concluida";
  });
}

function legacyHealth(value: string) {
  if (value === "concluido") return "otimo";
  if (value === "saudavel") return "bom";
  if (value === "atencao") return "atencao";
  return "critico";
}

function deriveCycle(cycle: any, tasks: any[], pieces: any[], agenda: any[], now: Date) {
  const activeTasks = tasks.filter((task) => task.arquivado !== true);
  const activePieces = pieces.filter((piece) => piece.arquivado !== true);
  const activeAgenda = agenda.filter((item) => item.arquivado !== true && String(item.status || "agendado") !== "cancelado");
  const openTasks = activeTasks.filter((task) => !CLOSED_TASKS.has(taskStatus(task)));
  const openPieces = activePieces.filter((piece) => !CLOSED_PIECES.has(pieceStatus(piece)));
  const tasksById = new Map(activeTasks.map((task) => [String(task.id), task]));
  const blocked = openTasks.filter((task) => isBlocked(task, tasksById)).length;
  const overdueTasks = openTasks.filter((task) => {
    const due = dueDate(task.prazo);
    return Boolean(due && due < now);
  }).length;
  const overduePieces = openPieces.filter((piece) => {
    const due = dueDate(piece.prazo);
    return Boolean(due && due < now);
  }).length;
  const cycleDue = dueDate(cycle.prazo_do_mes);
  const cycleOverdue = Boolean(cycleDue && cycleDue < now);
  const attentionLimit = new Date(now);
  attentionLimit.setDate(attentionLimit.getDate() + 3);
  const attention = Boolean(cycleDue && cycleDue >= now && cycleDue <= attentionLimit)
    || openTasks.some((task) => {
      const due = dueDate(task.prazo);
      return Boolean(due && due >= now && due <= attentionLimit);
    })
    || openPieces.some((piece) => {
      const due = dueDate(piece.prazo);
      return Boolean(due && due >= now && due <= attentionLimit);
    });
  const currentStatus = String(cycle.status_do_ciclo || "planejamento");
  const completedTasks = activeTasks.filter((task) => taskStatus(task) === "concluida").length;
  const hasTrackedWork = activeTasks.length + activePieces.length + activeAgenda.length > 0;
  const allTasksComplete = activeTasks.every((task) => taskStatus(task) === "concluida");
  const allPiecesClosed = activePieces.every((piece) => CLOSED_PIECES.has(pieceStatus(piece)));
  const allAgendaClosed = activeAgenda.every((item) => String(item.status || "agendado") === "realizado");
  const hasStarted = activeTasks.some((task) => !["pendente", "cancelada"].includes(taskStatus(task)))
    || activePieces.some((piece) => !["briefing", "cancelado"].includes(pieceStatus(piece)))
    || activeAgenda.length > 0;

  let automaticStatus = currentStatus;
  if (currentStatus === "concluido" || currentStatus === "cancelado") {
    automaticStatus = currentStatus;
  } else if (hasTrackedWork && allTasksComplete && allPiecesClosed && allAgendaClosed) {
    automaticStatus = "concluido";
  } else if (hasStarted || activeTasks.some((task) => taskStatus(task) === "cancelada")) {
    automaticStatus = "em_andamento";
  } else {
    automaticStatus = "planejamento";
  }

  const resultingStatus = cycle.status_override_ativo === true ? currentStatus : automaticStatus;
  const health = resultingStatus === "concluido"
    ? "concluido"
    : blocked > 0
      ? "bloqueado"
      : (cycleOverdue || overdueTasks + overduePieces > 0)
        ? "atrasado"
        : attention
          ? "atencao"
          : "saudavel";
  return {
    status: resultingStatus,
    automaticStatus,
    health,
    persistedHealth: legacyHealth(health),
    totalTasks: activeTasks.length,
    completedTasks,
    percentual: activeTasks.length ? Math.round((completedTasks / activeTasks.length) * 100) : 0,
  };
}

function deriveProjectStatus(project: any, tasks: any[], pieces: any[], agenda: any[]) {
  const current = String(project.status || "planejamento");
  if (CLOSED_PROJECTS.has(current)) return current;
  const activeTasks = tasks.filter((task) => task.arquivado !== true);
  const activePieces = pieces.filter((piece) => piece.arquivado !== true);
  const activeAgenda = agenda.filter((item) => item.arquivado !== true && String(item.status || "agendado") !== "cancelado");
  const tracked = activeTasks.length + activePieces.length + activeAgenda.length;
  if (!tracked) return current;

  const allTasksClosed = activeTasks.every((task) => CLOSED_TASKS.has(taskStatus(task)));
  const allPiecesClosed = activePieces.every((piece) => CLOSED_PIECES.has(pieceStatus(piece)));
  const allAgendaClosed = activeAgenda.every((item) => String(item.status || "agendado") === "realizado");
  if (allTasksClosed && allPiecesClosed && allAgendaClosed) return "concluido";

  const hasActivity = activeTasks.some((task) => !["pendente", "cancelada"].includes(taskStatus(task)))
    || activePieces.some((piece) => !["briefing", "cancelado"].includes(pieceStatus(piece)))
    || activeAgenda.length > 0;
  if (hasActivity && ["planejamento", "agendado"].includes(current)) return "em_andamento";
  return current;
}

function changed(record: any, patch: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => record?.[key] !== value));
}

function activeCyclePieces(pieces: any[]) {
  return (Array.isArray(pieces) ? pieces : [])
    .filter((piece) => piece?.arquivado !== true && String(piece?.status_da_peca || "") !== "cancelado")
    .sort((a, b) => Number(a?.ordem_da_peca || 0) - Number(b?.ordem_da_peca || 0));
}

async function maintainCycleOperationalDeadlines(entities: any, cycle: any, tasks: any[], pieces: any[], now: Date, scriptPlan: any = null) {
  const activePieces = activeCyclePieces(pieces);
  const schedule = buildWeeklyDeliverySchedule(cycle, activePieces.length);
  let pieceUpdates = 0;
  let taskUpdates = 0;

  const normalizedPieces = [...activePieces];
  for (let index = 0; index < normalizedPieces.length; index += 1) {
    const piece = normalizedPieces[index];
    const milestone = schedule[index];
    if (!milestone) continue;

    const legacyMilestones = !Number(piece?.semana_entrega)
      && !String(piece?.prazo_gravacao || "").trim()
      && !String(piece?.prazo_edicao || "").trim();
    const plannedPublication = String(piece?.data_publicacao_prevista || "").slice(0, 10);
    const currentDeadline = String(piece?.prazo || "").slice(0, 10);

    const patch = changed(piece, {
      semana_entrega: Number(piece?.semana_entrega || 0) || milestone.week,
      prazo_gravacao: String(piece?.prazo_gravacao || "").slice(0, 10) || milestone.recordingDue,
      prazo_edicao: String(piece?.prazo_edicao || "").slice(0, 10) || milestone.editingDue,
      // Registros sem os novos marcos são do modelo legado, em que o prazo
      // geral do ciclo era copiado para cada entregável. Ao migrar, a data de
      // publicação planejada tem precedência; sem ela, aplica-se a onda semanal.
      prazo: legacyMilestones
        ? (plannedPublication || milestone.deliveryDue)
        : (currentDeadline || plannedPublication || milestone.deliveryDue),
    });
    if (!Object.keys(patch).length || !entities.PecaConteudo?.update) continue;
    const updated = await entities.PecaConteudo.update(piece.id, patch);
    normalizedPieces[index] = { ...piece, ...patch, ...(updated || {}) };
    pieceUpdates += 1;
  }

  const videoTypes = new Set(["reels", "video_curto", "video_institucional", "storytelling", "criativo_campanha"]);
  const videoPieces = normalizedPieces.filter((piece: any) => videoTypes.has(String(piece?.tipo_de_peca || "")));
  const videoCount = Math.max(1, videoPieces.length || normalizedPieces.length);
  const normalizedTasks = [...(Array.isArray(tasks) ? tasks : [])];
  let taskStateUpdates = 0;

  const taskByOrder = (order: number) => normalizedTasks.find((task: any) => Number(task?.ordem || 0) === order && task?.arquivado !== true);
  const recordingTask = taskByOrder(5);
  const schedulingTask = taskByOrder(4);
  const editingTask = taskByOrder(6);
  const publishingTask = taskByOrder(7);
  const isClosedTask = (task: any) => !task || CLOSED_TASKS.has(taskStatus(task));
  const recordingStarted = recordingTask && ["em_andamento", "revisao", "concluida"].includes(taskStatus(recordingTask));
  const allVideosRecorded = videoPieces.length > 0 && videoPieces.every((piece: any) =>
    Boolean(String(piece?.link_brutos || piece?.link_do_arquivo || "").trim())
    || ["aguardando_aprovacao", "aprovado", "publicado"].includes(String(piece?.status_da_peca || "")));
  const allVideosEdited = videoPieces.length > 0 && videoPieces.every((piece: any) =>
    Boolean(String(piece?.link_do_arquivo || "").trim())
    || ["aguardando_aprovacao", "aprovado", "publicado"].includes(String(piece?.status_da_peca || "")));
  const allPublished = normalizedPieces.length > 0 && normalizedPieces.every((piece: any) =>
    piece?.publicado === true || String(piece?.status_da_peca || "") === "publicado");

  const roteiroTask = taskByOrder(3);
  // A primeira leva aprovada não encerra o mês. Reabrir apenas ciclos em
  // andamento que possuam evidência individual de geração parcial.
  if (cycle.status_do_ciclo === "em_andamento"
    && roteiroTask?.tipo === "roteiro"
    && taskStatus(roteiroTask) === "concluida"
    && scriptPlan?.total > 0 && scriptPlan?.generatedCount > 0 && !scriptPlan.ready
    && entities.Tarefa?.update) {
    const patch = { status: "em_andamento", concluida: false, data_conclusao: "" };
    const updated = await entities.Tarefa.update(roteiroTask.id, patch);
    const at = normalizedTasks.findIndex((task: any) => task.id === roteiroTask.id);
    if (at >= 0) normalizedTasks[at] = { ...roteiroTask, ...patch, ...(updated || {}) };
    taskStateUpdates += 1;
  }
  const inferredCompletions = [
    { task: taskByOrder(3), ready: Boolean(scriptPlan?.ready) },
    { task: schedulingTask, ready: Boolean(recordingStarted || allVideosRecorded) },
    { task: recordingTask, ready: allVideosRecorded },
    { task: editingTask, ready: allVideosEdited },
    { task: publishingTask, ready: allPublished },
  ];
  for (const item of inferredCompletions) {
    if (!item.ready || isClosedTask(item.task) || !entities.Tarefa?.update) continue;
    const patch = {
      status: "concluida",
      concluida: true,
      data_conclusao: String(item.task?.data_conclusao || recordingTask?.data_inicio || now.toISOString()).slice(0, 10),
    };
    const updated = await entities.Tarefa.update(item.task.id, patch);
    const at = normalizedTasks.findIndex((task: any) => task.id === item.task.id);
    if (at >= 0) normalizedTasks[at] = { ...item.task, ...patch, ...(updated || {}) };
    taskStateUpdates += 1;
  }

  for (let index = 0; index < normalizedTasks.length; index += 1) {
    const task = normalizedTasks[index];
    if (task?.arquivado === true || CLOSED_TASKS.has(taskStatus(task))) continue;
    const order = Number(task?.ordem || 0);
    const currentDeadline = String(task?.prazo || "").slice(0, 10);
    let deadline = "";

    if ([5, 6, 7].includes(order)) {
      deadline = nextTaskDeadline(task, cycle, normalizedPieces);
    } else if (order >= 1 && order <= 4) {
      const cycleDeadline = String(cycle?.prazo_do_mes || "").slice(0, 10);
      const legacy = initialTaskDeadline(cycle, order, videoCount);
      const controlledRoteiroDue = scriptPlan?.items
        ?.find((item: any) => !item.released)?.due || "";
      const systemDates = new Set([
        cycleDeadline, legacy, scriptPlan?.briefingDue,
        ...(scriptPlan?.items || []).map((item: any) => item.due),
      ].filter(Boolean));
      const target = order <= 2 ? scriptPlan?.briefingDue
        : order === 3 ? controlledRoteiroDue
          : legacy;
      // Respeitar prazos personalizados pelo usuario; migrar somente os
      // defaults do ciclo ou os prazos que o sistema calculou anteriormente.
      deadline = target && (!currentDeadline || systemDates.has(currentDeadline)) ? target : currentDeadline;
    } else {
      deadline = currentDeadline;
    }

    if (deadline === currentDeadline || !entities.Tarefa?.update) continue;
    const updated = await entities.Tarefa.update(task.id, { prazo: deadline });
    normalizedTasks[index] = { ...task, prazo: deadline, ...(updated || {}) };
    taskUpdates += 1;
  }

  const pieceById = new Map(normalizedPieces.map((piece: any) => [String(piece.id), piece]));
  const mergedPieces = (Array.isArray(pieces) ? pieces : []).map((piece: any) => pieceById.get(String(piece.id)) || piece);
  return { tasks: normalizedTasks, pieces: mergedPieces, taskUpdates, pieceUpdates, taskStateUpdates };
}

async function appendAutomaticCycleCreatedEvent(entities: any, cycle: any, now: Date) {
  const timestamp = now.toISOString();
  try {
    await entities.EventoSistema?.create?.({
      empresa_id: String(cycle.empresa_id || ""),
      entidade: "CicloMensal",
      registro_id: String(cycle.id),
      acao: "create",
      dados_anteriores: JSON.stringify(null),
      dados_posteriores: JSON.stringify({
        id: cycle.id,
        contrato_id: cycle.contrato_id,
        cliente_id: cycle.cliente_id,
        mes_referencia: cycle.mes_referencia,
        origem: "renovacao_mensal_automatica",
      }),
      usuario_id: "automacao:ciclos",
      origem: "automacao",
      comando: "create_monthly_cycle_from_active_contract",
      correlation_id: `monthly-cycle:${cycle.mes_referencia}:${cycle.contrato_id}`,
      causation_id: "scheduled_deadline_maintenance",
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: timestamp,
    });
  } catch {
    // O ciclo já foi criado; falha de auditoria não repete a mutação.
  }
}

async function appendEvent(entities: any, record: any, entity: string, command: string, beforeStatus: string, newStatus: string, now: Date) {
  const timestamp = now.toISOString();
  const correlation = `deadline-maintenance:${now.toISOString().slice(0, 10)}:${entity}:${record.id}`;
  await entities.EventoSistema.create({
    empresa_id: String(record.empresa_id || ""),
    entidade: entity,
    registro_id: String(record.id),
    acao: "update",
    dados_anteriores: JSON.stringify({ entidade: entity, id: record.id, status: beforeStatus }),
    dados_posteriores: JSON.stringify({ entidade: entity, id: record.id, status_anterior: beforeStatus, status_novo: newStatus, origem_status: "automatico", motivo: command, timestamp }),
    usuario_id: "automacao:prazos",
    origem: "automacao",
    comando: command,
    correlation_id: correlation,
    causation_id: "scheduled_deadline_maintenance",
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: timestamp,
  }).catch(() => undefined);
}

async function filterAll(entity: any, query: Record<string, unknown>, sort?: string) {
  const rows = await entity.filter(query, sort, LIMIT);
  return Array.isArray(rows) ? rows : [];
}

async function ensureMonthlyContractCycles(base44: any, entities: any, allCycles: any[], now: Date) {
  const today = brazilToday(now);
  const [contracts, clients, catalog] = await Promise.all([
    filterAll(entities.Contrato, { status_contrato: "ativo" }, "-updated_date"),
    filterAll(entities.Cliente, {}, "-updated_date"),
    filterAll(entities.Catalogo, {}, "-updated_date"),
  ]);
  const clientById = new Map(clients.map((item: any) => [String(item.id), item]));
  const productById = new Map(catalog.map((item: any) => [String(item.id), item]));
  let created = 0;
  let alreadyExists = 0;
  let skippedNotRecurring = 0;
  let skippedOutsideTerm = 0;
  let manualResponsibleRequired = 0;
  let failed = 0;
  let drivePrepared = 0;
  let driveWarnings = 0;
  const driveQueue: Array<() => Promise<void>> = [];

  for (const contract of contracts) {
    if (contract?.arquivado === true || String(contract?.status_contrato || "") !== "ativo") continue;
    const product = productById.get(String(contract.produto_catalogo_id || ""));
    if (!isRecurringContract(contract, product)) {
      skippedNotRecurring += 1;
      continue;
    }
    const period = contractPeriodForDate(contract, today);
    if (!period) {
      skippedOutsideTerm += 1;
      continue;
    }
    const monthRef = period.monthRef;
    const matchingCycle = allCycles.find((cycle) => String(cycle.contrato_id || "") === String(contract.id) && String(cycle.mes_referencia || "") === monthRef);
    if (matchingCycle) {
      alreadyExists += 1;
      continue;
    }
    const previousCycle = allCycles
      .filter((cycle) => String(cycle.contrato_id || "") === String(contract.id) && String(cycle.mes_referencia || "") < monthRef)
      .sort((a, b) => String(b.mes_referencia || "").localeCompare(String(a.mes_referencia || "")))[0];
    const responsibleIds = responsibleIdsFromCycle(previousCycle);
    const needsResponsible = responsibleIds.length === 0;
    if (needsResponsible) manualResponsibleRequired += 1;
    const client = clientById.get(String(contract.cliente_id || ""));
    if (!client) {
      failed += 1;
      continue;
    }

    try {
      const raceCheck = await filterAll(entities.CicloMensal, { contrato_id: contract.id, mes_referencia: monthRef }, "-created_date");
      if (raceCheck.length) {
        alreadyExists += 1;
        continue;
      }
      const cycle = await entities.CicloMensal.create({
        empresa_id: String(contract.empresa_id || client.empresa_id || ""),
        nome_ciclo: `Ciclo ${period.label} - ${String(client.nome_fantasia || client.nome || contract.nome_contrato || "Cliente")}`,
        cliente_id: String(contract.cliente_id || ""),
        contrato_id: String(contract.id || ""),
        produto_id: String(contract.produto_catalogo_id || ""),
        mes_referencia: monthRef,
        periodo_inicio: period.startDate,
        periodo_fim: period.endDate,
        prazo_do_mes: period.endDate,
        status_do_ciclo: "planejamento",
        saude_do_ciclo: "bom",
        percentual_do_ciclo: 0,
        total_tarefas: 0,
        tarefas_concluidas: 0,
        observacoes_pendencias: [
          String(contract.observacoes || "").trim(),
          needsResponsible ? "Defina os responsáveis antes de iniciar a produção." : "",
        ].filter(Boolean).join("\n"),
        responsavel_id: responsibleIds[0] || "",
        responsaveis_ids: responsibleIds,
        responsavel_nome_snapshot: needsResponsible ? "" : String(previousCycle?.responsavel_nome_snapshot || ""),
        status_source: "automatico",
        status_override_ativo: false,
        arquivado: false,
      });
      created += 1;
      allCycles.push(cycle);
      await appendAutomaticCycleCreatedEvent(entities, cycle, now);
      if (base44.functions?.invoke) {
        driveQueue.push(async () => {
          try {
            await base44.functions.invoke("createClientDriveFolder", {
              empresaId: String(cycle.empresa_id || ""),
              clienteId: String(cycle.cliente_id || ""),
              cicloId: String(cycle.id || ""),
              mesReferencia: monthRef,
            });
            drivePrepared += 1;
          } catch {
            driveWarnings += 1;
          }
        });
      }
    } catch {
      failed += 1;
    }
  }

  for (let index = 0; index < driveQueue.length; index += 3) {
    await Promise.allSettled(driveQueue.slice(index, index + 3).map((task) => task()));
  }

  return {
    referenceDate: today,
    checkedContracts: contracts.length,
    created,
    alreadyExists,
    skippedNotRecurring,
    skippedOutsideTerm,
    manualResponsibleRequired,
    failed,
    drivePrepared,
    driveWarnings,
  };
}

export async function handleRequest(
  request: Request,
  dependencies: MaintainOperationalDeadlinesDependencies = defaultDependencies,
) {
  const base44 = dependencies.createClient(request);
  try {
    let user: any;
    try {
      user = await base44.auth.me();
    } catch {
      return Response.json({ error: "Authentication required.", code: "UNAUTHENTICATED" }, { status: 401 });
    }
    if (!user) {
      return Response.json({ error: "Authentication required.", code: "UNAUTHENTICATED" }, { status: 401 });
    }
    if (String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    if (body?.mode !== "scheduled_deadline_maintenance") {
      return Response.json({ error: "Invalid maintenance mode." }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const now = dependencies.now?.() || new Date();
    const [allCycles, projects] = await Promise.all([
      filterAll(entities.CicloMensal, {}, "-updated_date"),
      filterAll(entities.Projeto, { arquivado: false }, "-updated_date"),
    ]);
    const automaticCycles = await ensureMonthlyContractCycles(base44, entities, allCycles, now);
    const cycles = allCycles.filter((cycle) => cycle.arquivado !== true);
    let cycleUpdates = 0;
    let projectUpdates = 0;
    let taskDeadlineUpdates = 0;
    let pieceDeadlineUpdates = 0;
    let taskStateUpdates = 0;

    for (const cycle of cycles) {
      if (CLOSED_CYCLES.has(String(cycle.status_do_ciclo || "")) && cycle.status_do_ciclo !== "concluido") continue;
      const [tasks, pieces, agenda, product, company, generations, manual] = await Promise.all([
        filterAll(entities.Tarefa, { ciclo_mensal_id: cycle.id }, "ordem"),
        filterAll(entities.PecaConteudo, { ciclo_mensal_id: cycle.id }, "ordem_da_peca"),
        entities.Agenda?.filter
          ? filterAll(entities.Agenda, { ciclo_mensal_id: cycle.id }, "data")
          : Promise.resolve([]),
        cycle.produto_id && entities.Catalogo?.get ? entities.Catalogo.get(cycle.produto_id).catch(() => null) : Promise.resolve(null),
        cycle.empresa_id && entities.Empresa?.get ? entities.Empresa.get(cycle.empresa_id).catch(() => null) : Promise.resolve(null),
        entities.RoteiroGeracao?.filter
          ? filterAll(entities.RoteiroGeracao, { ciclo_mensal_id: cycle.id, empresa_id: cycle.empresa_id }, "gerado_em") : Promise.resolve([]),
        entities.RoteiroControle?.filter
          ? filterAll(entities.RoteiroControle, { ciclo_mensal_id: cycle.id, empresa_id: cycle.empresa_id }, "indice_video") : Promise.resolve([]),
      ]);
      const scriptPlan = buildWeeklyScriptPlan({
        cycle, product: product?.empresa_id === cycle.empresa_id ? product : null,
        tasks: Array.isArray(tasks) ? tasks : [], pieces: Array.isArray(pieces) ? pieces : [],
        generations: Array.isArray(generations) ? generations : [], manual: Array.isArray(manual) ? manual : [],
        holidays: Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [],
        agencyHours: company?.horarios_funcionamento,
      });
      const deadlineMaintenance = await maintainCycleOperationalDeadlines(entities, cycle, tasks, pieces, now, scriptPlan);
      taskDeadlineUpdates += deadlineMaintenance.taskUpdates;
      pieceDeadlineUpdates += deadlineMaintenance.pieceUpdates;
      taskStateUpdates += deadlineMaintenance.taskStateUpdates;
      const derived = deriveCycle(cycle, deadlineMaintenance.tasks, deadlineMaintenance.pieces, agenda, now);
      const currentStatus = String(cycle.status_do_ciclo || "planejamento");
      const statusChanged = cycle.status_override_ativo !== true && derived.status !== currentStatus;
      const patch = changed(cycle, {
        saude_do_ciclo: derived.persistedHealth,
        total_tarefas: derived.totalTasks,
        tarefas_concluidas: derived.completedTasks,
        percentual_do_ciclo: derived.percentual,
        ...(statusChanged ? {
          status_do_ciclo: derived.status,
          status_source: derived.status === "cancelado" ? "manual" : "automatico",
        } : {}),
      });
      if (!Object.keys(patch).length) continue;
      const beforeStatus = String(cycle.status_do_ciclo || "planejamento");
      const updated = await entities.CicloMensal.update(cycle.id, patch);
      cycleUpdates += 1;
      if (derived.status !== beforeStatus) {
        await appendEvent(entities, cycle, "CicloMensal", "cycle_status_recalculated", beforeStatus, derived.status, now);
      } else if (derived.persistedHealth !== String(cycle.saude_do_ciclo || "")) {
        await appendEvent(entities, cycle, "CicloMensal", "deadline_health_recalculated", String(cycle.saude_do_ciclo || ""), derived.persistedHealth, now);
      }
    }

    for (const project of projects) {
      if (CLOSED_PROJECTS.has(String(project.status || ""))) continue;
      const [tasks, pieces, agenda] = await Promise.all([
        filterAll(entities.Tarefa, { projeto_id: project.id }, "ordem"),
        filterAll(entities.PecaConteudo, { projeto_id: project.id }, "ordem_da_peca"),
        filterAll(entities.Agenda, { projeto_id: project.id }, "data"),
      ]);
      const nextStatus = deriveProjectStatus(project, tasks, pieces, agenda);
      if (nextStatus === project.status) continue;
      await entities.Projeto.update(project.id, { status: nextStatus });
      projectUpdates += 1;
      await appendEvent(entities, project, "Projeto", "project_status_advanced_by_evidence", String(project.status || "planejamento"), nextStatus, now);
    }

    return Response.json({
      ok: true,
      cycleUpdates,
      projectUpdates,
      taskDeadlineUpdates,
      pieceDeadlineUpdates,
      taskStateUpdates,
      checkedCycles: cycles.length,
      checkedProjects: projects.length,
      automaticCycles,
      at: now.toISOString(),
    });
  } catch (error) {
    console.error("[maintainOperationalDeadlines]", { code: String((error as any)?.code || "MAINTENANCE_FAILED") });
    return Response.json({ error: "Operational deadline maintenance failed." }, { status: 500 });
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
