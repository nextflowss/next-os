import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const READ_LIMIT = 500;
const CASCADE_ORIGIN = "CicloMensal";
const OPERATIONS = new Set(["preview", "archive", "restore", "purge"]);
const DRIVE_REFERENCE_FIELDS = [
  "pasta_drive",
  "driveFolderId",
  "driveYearFolderId",
  "driveRoteirosFolderId",
  "driveBrutosFolderId",
  "driveVideoFolderId",
  "driveFotosFolderId",
  "driveProjetosFolderId",
  "driveEntregaveisFolderId",
  "driveEntregaveisFlyerFolderId",
  "driveEntregaveisVideoFolderId",
  "roteiro_drive_file_id",
  "roteiro_drive_url",
  "drive_pdf_file_id",
  "drive_pdf_url",
];

export type CycleCascadeDependencies = {
  createClient: (request: Request) => any;
  now?: () => Date;
  uuid?: () => string;
  log?: (event: Record<string, unknown>) => void;
};

const defaultDependencies: CycleCascadeDependencies = {
  createClient: createClientFromRequest,
};

class SafeFunctionError extends Error {
  status: number;
  code: string;
  partial: boolean;
  details: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code: string,
    options: { partial?: boolean; details?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.partial = options.partial === true;
    this.details = options.details || {};
  }
}

type CascadeContext = {
  entities: any;
  user: any;
  now: () => Date;
  uuid: () => string;
};

type ChildGraph = {
  tarefas: any[];
  pecas: any[];
  agenda: any[];
};

type PreservedGraph = {
  financeiro: any[];
  conversas: any[];
  mensagens: any[];
  registrosIA: any[];
  eventosSistema: any[];
  driveReferences: number;
  total: number;
};

function isAdmin(user: any) {
  return normalizeRole(user?.nextos_profile?.papel) === "admin";
}

function canUpdateCycle(user: any, ciclo: any) {
  void ciclo;
  return canPerform(user?.nextos_profile, "update", "CicloMensal");
}

function userIdentifier(user: any) {
  if (user?.id) return String(user.id);
  const email = String(user?.email || "");
  const [local, domain] = email.split("@");
  return domain ? `${local.slice(0, 1)}***@${domain}` : "usuario-autenticado";
}

function uniqueId(context: CascadeContext) {
  return context.uuid();
}

function safeCode(error: unknown, fallback = "CASCADE_WRITE_FAILED") {
  if (error instanceof SafeFunctionError) return error.code;
  const candidate = String((error as any)?.code || "");
  return /^[A-Z0-9_]{3,80}$/.test(candidate) ? candidate : fallback;
}

function safeLog(dependencies: CycleCascadeDependencies, event: Record<string, unknown>) {
  if (dependencies.log) dependencies.log(event);
  else console.error("[cycleCascade]", event);
}

function errorResponse(error: SafeFunctionError) {
  return Response.json({
    error: error.message,
    code: error.code,
    partial: error.partial,
    ...error.details,
  }, { status: error.status });
}

function countDriveReferences(records: any[]) {
  return records.reduce((total, record) => (
    total + DRIVE_REFERENCE_FIELDS.filter((field) => Boolean(record?.[field])).length
  ), 0);
}

async function safeFilter(entity: any, filter: Record<string, unknown>, order = "-created_date") {
  const rows = await entity.filter(filter, order, READ_LIMIT);
  if (!Array.isArray(rows)) return [];
  if (rows.length >= READ_LIMIT) {
    throw new SafeFunctionError(
      409,
      "A operação foi bloqueada porque o conjunto relacionado atingiu o limite seguro de leitura.",
      "CASCADE_SCOPE_LIMIT",
    );
  }
  return rows;
}

function dedupe(records: any[]) {
  return [...new Map(records.filter((record) => record?.id).map((record) => [record.id, record])).values()];
}

function restoredFinancialState(record: any, referenceDate: string) {
  const dueDate = String(record?.data_vencimento || "");
  const due = /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? Date.parse(`${dueDate}T12:00:00Z`) : NaN;
  const reference = Date.parse(`${referenceDate}T12:00:00Z`);
  const days = Number.isFinite(due) && Number.isFinite(reference)
    ? Math.ceil((due - reference) / 86400000)
    : 0;
  const status = days < 0 ? "atrasado" : "pendente";
  const health = days < -15 ? "inadimplente" : days < 0 ? "atrasado" : days <= 5 ? "atencao" : "em_dia";
  return { status, health, days };
}

function appendRestoreNote(observations: unknown, cycleId: string, referenceDate: string) {
  const current = String(observations || "");
  const marker = `[RESTAURADO_COM_CICLO:${cycleId}]`;
  if (current.includes(marker)) return current;
  return `${current}${current ? "\n" : ""}${marker} Restaurado com o ciclo em ${referenceDate}.`;
}

async function loadChildren(entities: any, cycleId: string, empresaId: string): Promise<ChildGraph> {
  const pecas = await safeFilter(entities.PecaConteudo, { ciclo_mensal_id: cycleId, empresa_id: empresaId }, "ordem_da_peca");
  const tarefas = [...await safeFilter(entities.Tarefa, { ciclo_mensal_id: cycleId, empresa_id: empresaId }, "ordem")];
  const agenda = [...await safeFilter(entities.Agenda, { ciclo_mensal_id: cycleId, empresa_id: empresaId }, "data")];

  for (const peca of pecas) {
    const linked = await safeFilter(entities.Tarefa, { peca_conteudo_id: peca.id, empresa_id: empresaId }, "ordem");
    for (const tarefa of linked) {
      if (tarefa.ciclo_mensal_id && tarefa.ciclo_mensal_id !== cycleId) {
        throw new SafeFunctionError(
          409,
          "Existe uma tarefa ligada à peça e a outro ciclo. Corrija o vínculo antes de continuar.",
          "INVALID_TASK_RELATIONSHIP",
        );
      }
      tarefas.push(tarefa);
    }
  }

  const uniqueTasks = dedupe(tarefas);
  for (const tarefa of uniqueTasks) {
    const linkedAgenda = await safeFilter(entities.Agenda, { tarefa_id: tarefa.id, empresa_id: empresaId }, "data");
    for (const compromisso of linkedAgenda) {
      if (compromisso.ciclo_mensal_id && compromisso.ciclo_mensal_id !== cycleId) {
        throw new SafeFunctionError(
          409,
          "Existe um compromisso ligado a uma tarefa deste ciclo, mas vinculado a outro ciclo. Corrija o vínculo antes de continuar.",
          "INVALID_AGENDA_RELATIONSHIP",
        );
      }
      agenda.push(compromisso);
    }
  }

  return { tarefas: uniqueTasks, pecas: dedupe(pecas), agenda: dedupe(agenda) };
}

async function loadPreserved(entities: any, ciclo: any, graph: ChildGraph): Promise<PreservedGraph> {
  const empresaId = String(ciclo.empresa_id || "");
  const pieceIds = new Set(graph.pecas.map((peca) => peca.id));
  const financeiro = await safeFilter(entities.Financeiro, { ciclo_mensal_id: ciclo.id, empresa_id: empresaId });
  const conversas = [...await safeFilter(entities.ConversaIA, { ciclo_mensal_id: ciclo.id, empresa_id: empresaId })];
  const registrosIA = [...await safeFilter(entities.RegistroIA, {
    entidade_afetada: "CicloMensal",
    registro_id: ciclo.id,
    empresa_id: empresaId,
  })];
  const eventosSistema = [...await safeFilter(entities.EventoSistema, {
    entidade: "CicloMensal",
    registro_id: ciclo.id,
    empresa_id: empresaId,
  })];

  for (const pieceId of pieceIds) {
    conversas.push(...await safeFilter(entities.ConversaIA, { peca_conteudo_id: pieceId, empresa_id: empresaId }));
    registrosIA.push(...await safeFilter(entities.RegistroIA, {
      entidade_afetada: "PecaConteudo",
      registro_id: pieceId,
      empresa_id: empresaId,
    }));
    eventosSistema.push(...await safeFilter(entities.EventoSistema, {
      entidade: "PecaConteudo",
      registro_id: pieceId,
      empresa_id: empresaId,
    }));
  }

  const uniqueConversas = dedupe(conversas);
  const mensagens: any[] = [];
  for (const conversa of uniqueConversas) {
    mensagens.push(...await safeFilter(entities.MensagemIA, { conversa_id: conversa.id, empresa_id: empresaId }, "ordem"));
  }

  const uniqueMensagens = dedupe(mensagens);
  const uniqueRegistros = dedupe(registrosIA);
  const uniqueEventos = dedupe(eventosSistema);
  const driveReferences = countDriveReferences([ciclo, ...graph.pecas, ...uniqueConversas]);
  const total = financeiro.length + uniqueConversas.length + uniqueMensagens.length
    + uniqueRegistros.length + uniqueEventos.length + driveReferences;

  return {
    financeiro,
    conversas: uniqueConversas,
    mensagens: uniqueMensagens,
    registrosIA: uniqueRegistros,
    eventosSistema: uniqueEventos,
    driveReferences,
    total,
  };
}

function operationName(operation: string) {
  return `cycle_cascade_${operation}`;
}

async function appendCascadeEvent(context: CascadeContext, options: {
  operation: string;
  cycleId: string;
  batchId: string;
  tasks: number;
  pieces: number;
  preserved: number;
  stages: string[];
  result: string;
  errorCode?: string;
}) {
  const timestamp = context.now().toISOString();
  const command = operationName(options.operation);
  const metadata = {
    operation: command,
    cycle_id: options.cycleId,
    cascade_batch_id: options.batchId,
    quantidade_tarefas: options.tasks,
    quantidade_pecas: options.pieces,
    quantidade_preservada: options.preserved,
    etapas_concluidas: options.stages,
    resultado: options.result,
    codigo_erro: options.errorCode || "",
    timestamp,
  };

  return context.entities.EventoSistema.create({
    empresa_id: String(context.user?.nextos_profile?.empresa_id || ""),
    entidade: "CicloMensal",
    registro_id: options.cycleId,
    acao: options.operation === "purge" ? "delete" : "update",
    dados_anteriores: "null",
    dados_posteriores: JSON.stringify(metadata),
    usuario_id: userIdentifier(context.user),
    origem: "funcao_backend",
    comando: command,
    correlation_id: options.batchId,
    causation_id: "",
    status_processamento: "nao_aplicavel",
    processado_pelo_agente: false,
    erro_processamento: "",
    data_evento: timestamp,
  });
}

async function auditWithWarning(context: CascadeContext, options: Parameters<typeof appendCascadeEvent>[1]) {
  try {
    const event = await appendCascadeEvent(context, options);
    return { audit_status: "recorded", event_id: event?.id || null, warnings: [] };
  } catch {
    return {
      audit_status: "failed",
      event_id: null,
      warnings: ["A operação foi concluída, mas o EventoSistema não pôde ser registrado."],
    };
  }
}

async function getCycle(context: CascadeContext, cycleId: string) {
  const ciclo = await context.entities.CicloMensal.get(cycleId).catch(() => null);
  const empresaId = String(context.user?.nextos_profile?.empresa_id || "");
  if (!ciclo || !empresaId || String(ciclo.empresa_id || "") !== empresaId) throw new SafeFunctionError(404, "Ciclo mensal não encontrado.", "CYCLE_NOT_FOUND");
  return ciclo;
}

function assertUpdatePermission(user: any, ciclo: any) {
  if (!canUpdateCycle(user, ciclo)) {
    throw new SafeFunctionError(403, "Você não tem permissão para alterar este ciclo.", "FORBIDDEN");
  }
}

function assertAdmin(user: any) {
  if (!isAdmin(user)) {
    throw new SafeFunctionError(403, "Somente administradores podem excluir um ciclo permanentemente.", "FORBIDDEN");
  }
}

function assertNoConflictingOperation(ciclo: any, desired: string) {
  if (
    ciclo.cascade_status === "in_progress"
    && ciclo.cascade_operation
    && ciclo.cascade_operation !== desired
  ) {
    throw new SafeFunctionError(
      409,
      "Existe outra operação de cascata em andamento para este ciclo.",
      "CASCADE_OPERATION_CONFLICT",
    );
  }
}

function cascadeState(operation: string, batchId: string, status: string, stage: string, now: string, errorCode = "") {
  return {
    cascade_batch_id: batchId,
    cascade_operation: operation,
    cascade_status: status,
    cascade_stage: stage,
    cascade_error_code: errorCode,
    cascade_updated_at: now,
  };
}

async function markPartialFailure(context: CascadeContext, options: {
  cycleId: string;
  operation: string;
  batchId: string;
  stage: string;
  code: string;
  tasks: number;
  pieces: number;
  preserved?: number;
  stages: string[];
}) {
  const now = context.now().toISOString();
  await context.entities.CicloMensal.update(options.cycleId, cascadeState(
    options.operation,
    options.batchId,
    "failed",
    options.stage,
    now,
    options.code,
  )).catch(() => undefined);
  await appendCascadeEvent(context, {
    operation: "partial_failure",
    cycleId: options.cycleId,
    batchId: options.batchId,
    tasks: options.tasks,
    pieces: options.pieces,
    preserved: options.preserved || 0,
    stages: options.stages,
    result: "partial_failure",
    errorCode: options.code,
  }).catch(() => undefined);
}

async function previewCycle(context: CascadeContext, cycleId: string) {
  const ciclo = await getCycle(context, cycleId);
  assertAdmin(context.user);
  assertNoConflictingOperation(ciclo, "purge");
  const graph = await loadChildren(context.entities, cycleId, String(ciclo.empresa_id || ""));
  const preserved = await loadPreserved(context.entities, ciclo, graph);
  const token = uniqueId(context);
  const timestamp = context.now().toISOString();

  await context.entities.CicloMensal.update(cycleId, {
    cascade_preview_token: token,
    cascade_preview_at: timestamp,
    cascade_preview_tarefas: graph.tarefas.length,
    cascade_preview_pecas: graph.pecas.length,
    cascade_preview_preservados: preserved.total,
  });

  const audit = await auditWithWarning(context, {
    operation: "preview",
    cycleId,
    batchId: token,
    tasks: graph.tarefas.length,
    pieces: graph.pecas.length,
    preserved: preserved.total,
    stages: ["preview_created"],
    result: "success",
  });

  return {
    ok: true,
    operation: operationName("preview"),
    previewToken: token,
    ciclo: { id: ciclo.id, nome_ciclo: ciclo.nome_ciclo, mes_referencia: ciclo.mes_referencia },
    tarefas: graph.tarefas.length,
    pecas: graph.pecas.length,
    preservados: {
      financeiro: preserved.financeiro.length,
      conversasIA: preserved.conversas.length,
      mensagensIA: preserved.mensagens.length,
      registrosIA: preserved.registrosIA.length,
      eventosSistema: preserved.eventosSistema.length,
      driveReferences: preserved.driveReferences,
      total: preserved.total,
    },
    ...audit,
  };
}

async function archiveCycle(context: CascadeContext, cycleId: string, reason: string) {
  const ciclo = await getCycle(context, cycleId);
  assertUpdatePermission(context.user, ciclo);
  assertNoConflictingOperation(ciclo, "archive");

  if (ciclo.arquivado === true) {
    if (ciclo.cascade_operation === "archive" && ciclo.cascade_batch_id) {
      return {
        ok: true,
        operation: operationName("archive"),
        cascadeBatchId: ciclo.cascade_batch_id,
        alreadyCompleted: true,
        stage: ciclo.cascade_stage || "cycle_archived",
      };
    }
    throw new SafeFunctionError(
      409,
      "Este ciclo foi arquivado sem um lote recuperável. Nenhum filho foi alterado.",
      "LEGACY_ARCHIVE_WITHOUT_BATCH",
    );
  }

  const graph = await loadChildren(context.entities, cycleId, String(ciclo.empresa_id || ""));
  const financeItems = ciclo.contrato_id
    ? await safeFilter(context.entities.Financeiro, { contrato_id: ciclo.contrato_id, empresa_id: String(ciclo.empresa_id || "") }, "data_vencimento")
    : [];
  const cycleFinanceItems = financeItems.filter((item) => item.natureza === "conta_receber" && String(item.data_vencimento || "").slice(0, 7) === String(ciclo.mes_referencia || ""));
  const archiveSnapshot = {
    historico_tarefas_total: graph.tarefas.length,
    historico_tarefas_concluidas: graph.tarefas.filter((item) => item.status === "concluida").length,
    historico_pecas_total: graph.pecas.length,
    historico_pecas_concluidas: graph.pecas.filter((item) => ["publicado", "cancelado"].includes(item.status_da_peca)).length,
    historico_financeiro_total: cycleFinanceItems.reduce((sum, item) => sum + Number(item.total_previsto || 0), 0),
    historico_financeiro_itens: cycleFinanceItems.length,
  };
  const resumable = ciclo.cascade_operation === "archive"
    && ["in_progress", "failed"].includes(ciclo.cascade_status)
    && ciclo.cascade_batch_id;
  const sequence = resumable ? Number(ciclo.cascade_sequence || 1) : Number(ciclo.cascade_sequence || 0) + 1;
  const batchId = resumable ? ciclo.cascade_batch_id : `${cycleId}:archive:${sequence}`;
  const timestamp = context.now().toISOString();
  const archivedBy = userIdentifier(context.user);
  const stages: string[] = [];
  let stage = "initialized";
  let archivedTasks = graph.tarefas.filter((item) => item.cascade_batch_id === batchId && item.cascade_cycle_id === cycleId).length;
  let archivedPieces = graph.pecas.filter((item) => item.cascade_batch_id === batchId && item.cascade_cycle_id === cycleId).length;

  await context.entities.CicloMensal.update(cycleId, {
    ...cascadeState("archive", batchId, "in_progress", stage, timestamp),
    cascade_sequence: sequence,
  });

  try {
    for (const tarefa of graph.tarefas) {
      if (tarefa.arquivado === true) continue;
      await context.entities.Tarefa.update(tarefa.id, {
        arquivado: true,
        arquivado_em: timestamp,
        arquivado_por: archivedBy,
        motivo_arquivamento: reason || "Arquivada com o ciclo mensal.",
        cascade_batch_id: batchId,
        cascade_origin: CASCADE_ORIGIN,
        cascade_cycle_id: cycleId,
        cascade_archived_at: timestamp,
      });
      archivedTasks += 1;
    }
    stage = "tasks_archived";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("archive", batchId, "in_progress", stage, context.now().toISOString()));

    for (const peca of graph.pecas) {
      if (peca.arquivado === true) continue;
      await context.entities.PecaConteudo.update(peca.id, {
        arquivado: true,
        arquivado_em: timestamp,
        arquivado_por: archivedBy,
        motivo_arquivamento: reason || "Arquivada com o ciclo mensal.",
        cascade_batch_id: batchId,
        cascade_origin: CASCADE_ORIGIN,
        cascade_cycle_id: cycleId,
        cascade_archived_at: timestamp,
      });
      archivedPieces += 1;
    }
    stage = "pieces_archived";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("archive", batchId, "in_progress", stage, context.now().toISOString()));

    for (const compromisso of graph.agenda) {
      if (compromisso.arquivado === true) continue;
      await context.entities.Agenda.update(compromisso.id, {
        arquivado: true,
        arquivado_em: timestamp,
        arquivado_por: archivedBy,
        motivo_arquivamento: reason || "Arquivado com o ciclo mensal.",
        cascade_batch_id: batchId,
        cascade_origin: CASCADE_ORIGIN,
        cascade_cycle_id: cycleId,
        cascade_archived_at: timestamp,
      });
    }
    stage = "agenda_archived";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("archive", batchId, "in_progress", stage, context.now().toISOString()));

    for (const registro of cycleFinanceItems) {
      if (!["conta_receber", "conta_pagar"].includes(registro.natureza)) continue;
      if (["pago", "cancelado"].includes(registro.status_pagamento)) continue;
      await context.entities.Financeiro.update(registro.id, {
        ciclo_mensal_id: cycleId,
        status_pagamento: "cancelado",
        data_pagamento: "",
        cancelamento_origem: "arquivamento_ciclo",
        cancelamento_operacao_id: batchId,
        cancelamento_reversivel: true,
        status_antes_cancelamento: registro.status_pagamento === "atrasado" ? "atrasado" : "pendente",
        cancelado_em: timestamp,
        restaurado_em: "",
        observacoes: `${String(registro.observacoes || "")}${registro.observacoes ? "\n" : ""}[CANCELADO_COM_CICLO:${cycleId}] Cancelado pelo arquivamento do ciclo.`,
      });
    }
    stage = "finance_cancelled";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("archive", batchId, "in_progress", stage, context.now().toISOString()));

    stage = "cycle_archived";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, {
      arquivado: true,
      arquivado_em: timestamp,
      arquivado_por: archivedBy,
      motivo_arquivamento: reason || "Arquivado em cascata.",
      ...archiveSnapshot,
      ...cascadeState("archive", batchId, "completed", stage, context.now().toISOString()),
    });

    const audit = await auditWithWarning(context, {
      operation: "archive",
      cycleId,
      batchId,
      tasks: archivedTasks,
      pieces: archivedPieces,
      preserved: 0,
      stages,
      result: "success",
    });
    return {
      ok: true,
      operation: operationName("archive"),
      cascadeBatchId: batchId,
      tarefasArquivadas: archivedTasks,
      pecasArquivadas: archivedPieces,
      stage,
      ...audit,
    };
  } catch (caught) {
    const code = safeCode(caught);
    await markPartialFailure(context, {
      cycleId, operation: "archive", batchId, stage, code,
      tasks: archivedTasks, pieces: archivedPieces, stages,
    });
    throw new SafeFunctionError(
      409,
      "O arquivamento foi interrompido e pode ser retomado com segurança.",
      "CASCADE_PARTIAL_FAILURE",
      { partial: true, details: { completedStages: stages, failedStage: stage, errorCode: code, cascadeBatchId: batchId } },
    );
  }
}

async function restoreCycle(context: CascadeContext, cycleId: string) {
  const ciclo = await getCycle(context, cycleId);
  assertUpdatePermission(context.user, ciclo);
  assertNoConflictingOperation(ciclo, "restore");

  if (ciclo.arquivado !== true && ciclo.cascade_operation === "restore" && ciclo.cascade_status === "completed") {
    return { ok: true, operation: operationName("restore"), alreadyCompleted: true, stage: ciclo.cascade_stage };
  }
  if (ciclo.contrato_id && context.entities.Contrato) {
    const parentContract = await context.entities.Contrato.get(ciclo.contrato_id).catch(() => null);
    if (!parentContract || parentContract.arquivado === true || parentContract.status_contrato === "encerrado") {
      throw new SafeFunctionError(
        409,
        "Este ciclo pertence a um contrato encerrado ou arquivado. Desfaça o encerramento do contrato antes de restaurar a operação.",
        "PARENT_CONTRACT_INACTIVE",
      );
    }
  }
  const graph = await loadChildren(context.entities, cycleId, String(ciclo.empresa_id || ""));
  const financeByCycle = await safeFilter(context.entities.Financeiro, { ciclo_mensal_id: cycleId, empresa_id: String(ciclo.empresa_id || "") }, "data_vencimento");
  const financeByContract = ciclo.contrato_id
    ? await safeFilter(context.entities.Financeiro, { contrato_id: ciclo.contrato_id, empresa_id: String(ciclo.empresa_id || "") }, "data_vencimento")
    : [];
  const cycleFinanceItems = dedupe([...financeByCycle, ...financeByContract.filter((item) => (
    ["conta_receber", "conta_pagar"].includes(item.natureza)
    && String(item.data_vencimento || "").slice(0, 7) === String(ciclo.mes_referencia || "")
  ))]);
  // Ciclos antigos podem ter sido arquivados antes da criação dos lotes de cascata.
  // A restauração é deliberadamente total dentro do escopo do ciclo: todo registro
  // filho ainda arquivado e vinculado ao ciclo deve voltar, mesmo sem batch legado.
  const batchId = ciclo.cascade_batch_id || `${cycleId}:restore-legacy:${Number(ciclo.cascade_sequence || 0) + 1}`;
  const stages: string[] = [];
  let stage = "initialized";
  const restoredTasks = graph.tarefas.filter((item) => item.arquivado === true).length;
  const restoredPieces = graph.pecas.filter((item) => item.arquivado === true).length;
  const restoredAgenda = graph.agenda.filter((item) => item.arquivado === true).length;
  const restoredFinance = cycleFinanceItems.filter((item) => item.arquivado === true || (
    item.status_pagamento === "cancelado"
    && item.cancelamento_reversivel === true
    && item.cancelamento_origem === "arquivamento_ciclo"
    && item.cancelamento_operacao_id === batchId
  )).length;
  const linkedFinance = cycleFinanceItems.filter((item) => item.ciclo_mensal_id !== cycleId).length;
  const timestamp = context.now().toISOString();
  const referenceDate = timestamp.slice(0, 10);

  try {
    stage = "cycle_restored";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, {
      arquivado: false,
      arquivado_em: "",
      arquivado_por: "",
      motivo_arquivamento: "",
      ...cascadeState("restore", batchId, "in_progress", stage, timestamp),
    });

    for (const peca of graph.pecas) {
      if (peca.arquivado !== true) continue;
      await context.entities.PecaConteudo.update(peca.id, {
        arquivado: false,
        arquivado_em: "",
        arquivado_por: "",
        motivo_arquivamento: "",
      });
    }
    stage = "pieces_restored";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("restore", batchId, "in_progress", stage, context.now().toISOString()));

    for (const compromisso of graph.agenda) {
      if (compromisso.arquivado !== true) continue;
      await context.entities.Agenda.update(compromisso.id, {
        arquivado: false,
        arquivado_em: "",
        arquivado_por: "",
        motivo_arquivamento: "",
      });
    }
    stage = "agenda_restored";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("restore", batchId, "in_progress", stage, context.now().toISOString()));

    for (const tarefa of graph.tarefas) {
      if (tarefa.arquivado !== true) continue;
      await context.entities.Tarefa.update(tarefa.id, {
        arquivado: false,
        arquivado_em: "",
        arquivado_por: "",
        motivo_arquivamento: "",
      });
    }
    stage = "tasks_restored";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, {
      ...cascadeState("restore", batchId, "in_progress", stage, context.now().toISOString()),
    });

    for (const registro of cycleFinanceItems) {
      const patch: Record<string, unknown> = {};
      if (registro.ciclo_mensal_id !== cycleId) patch.ciclo_mensal_id = cycleId;
      if (registro.arquivado === true) {
        patch.arquivado = false;
        patch.arquivado_em = "";
        patch.arquivado_por = "";
        patch.motivo_arquivamento = "";
      }
      const cancelledByThisCycle = registro.status_pagamento === "cancelado"
        && registro.cancelamento_reversivel === true
        && registro.cancelamento_origem === "arquivamento_ciclo"
        && registro.cancelamento_operacao_id === batchId;
      if (cancelledByThisCycle && ["conta_receber", "conta_pagar"].includes(registro.natureza)) {
        const restored = restoredFinancialState(registro, referenceDate);
        patch.status_pagamento = restored.status;
        patch.saude_financeira = restored.health;
        patch.dias_para_vencer = restored.days;
        patch.data_pagamento = "";
        // Mantém a proveniência do cancelamento para auditoria; apenas marca que
        // aquela reversão já foi consumida pela restauração do ciclo.
        patch.cancelamento_reversivel = false;
        patch.restaurado_em = timestamp;
        patch.observacoes = appendRestoreNote(registro.observacoes, cycleId, referenceDate);
      }
      if (Object.keys(patch).length) await context.entities.Financeiro.update(registro.id, patch);
    }
    stage = "finance_restored";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("restore", batchId, "in_progress", stage, context.now().toISOString()));

    for (const peca of graph.pecas) {
      if (!peca.cascade_batch_id && !peca.cascade_cycle_id && !peca.cascade_origin && !peca.cascade_archived_at) continue;
      await context.entities.PecaConteudo.update(peca.id, {
        cascade_batch_id: "",
        cascade_origin: "",
        cascade_cycle_id: "",
        cascade_archived_at: "",
      });
    }
    for (const tarefa of graph.tarefas) {
      if (!tarefa.cascade_batch_id && !tarefa.cascade_cycle_id && !tarefa.cascade_origin && !tarefa.cascade_archived_at) continue;
      await context.entities.Tarefa.update(tarefa.id, {
        cascade_batch_id: "",
        cascade_origin: "",
        cascade_cycle_id: "",
        cascade_archived_at: "",
      });
    }
    for (const compromisso of graph.agenda) {
      if (!compromisso.cascade_batch_id && !compromisso.cascade_cycle_id && !compromisso.cascade_origin && !compromisso.cascade_archived_at) continue;
      await context.entities.Agenda.update(compromisso.id, {
        cascade_batch_id: "",
        cascade_origin: "",
        cascade_cycle_id: "",
        cascade_archived_at: "",
      });
    }
    stage = "cascade_metadata_finalized";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, {
      ...cascadeState("restore", "", "completed", stage, context.now().toISOString()),
    });

    const audit = await auditWithWarning(context, {
      operation: "restore",
      cycleId,
      batchId,
      tasks: restoredTasks,
      pieces: restoredPieces,
      preserved: 0,
      stages,
      result: "success",
    });
    return {
      ok: true,
      operation: operationName("restore"),
      cascadeBatchId: batchId,
      tarefasRestauradas: restoredTasks,
      pecasRestauradas: restoredPieces,
      agendaRestaurada: restoredAgenda,
      financeiroRestaurado: restoredFinance,
      financeiroVinculado: linkedFinance,
      stage,
      ...audit,
    };
  } catch (caught) {
    const code = safeCode(caught);
    await markPartialFailure(context, {
      cycleId, operation: "restore", batchId, stage, code,
      tasks: restoredTasks, pieces: restoredPieces, stages,
    });
    throw new SafeFunctionError(
      409,
      "A restauração foi interrompida e pode ser retomada com segurança.",
      "CASCADE_PARTIAL_FAILURE",
      { partial: true, details: { completedStages: stages, failedStage: stage, errorCode: code, cascadeBatchId: batchId } },
    );
  }
}

async function purgeCycle(context: CascadeContext, cycleId: string, confirmation: string, previewToken: string) {
  assertAdmin(context.user);
  if (confirmation !== "EXCLUIR") {
    throw new SafeFunctionError(400, "Digite EXCLUIR para confirmar a exclusão permanente.", "PURGE_CONFIRMATION_REQUIRED");
  }
  if (!previewToken) {
    throw new SafeFunctionError(400, "Gere uma nova prévia antes de excluir permanentemente.", "PURGE_PREVIEW_REQUIRED");
  }

  const ciclo = await context.entities.CicloMensal.get(cycleId).catch(() => null);
  if (!ciclo) {
    const prior = await safeFilter(context.entities.EventoSistema, {
      correlation_id: previewToken,
      comando: operationName("purge"),
    });
    if (prior.length > 0) return { ok: true, operation: operationName("purge"), alreadyCompleted: true };
    throw new SafeFunctionError(404, "Ciclo mensal não encontrado.", "CYCLE_NOT_FOUND");
  }
  assertNoConflictingOperation(ciclo, "purge");

  const resuming = ciclo.cascade_operation === "purge"
    && ["in_progress", "failed"].includes(ciclo.cascade_status)
    && ciclo.cascade_batch_id === previewToken;
  if (!resuming && ciclo.cascade_preview_token !== previewToken) {
    throw new SafeFunctionError(409, "A prévia expirou ou não pertence a este ciclo.", "PURGE_PREVIEW_STALE");
  }

  const graph = await loadChildren(context.entities, cycleId, String(ciclo.empresa_id || ""));
  if (!resuming && (
    graph.tarefas.length !== Number(ciclo.cascade_preview_tarefas || 0)
    || graph.pecas.length !== Number(ciclo.cascade_preview_pecas || 0)
  )) {
    throw new SafeFunctionError(409, "Os dependentes mudaram desde a prévia. Revise as contagens novamente.", "PURGE_PREVIEW_STALE");
  }

  const originalTasks = resuming ? Number(ciclo.cascade_preview_tarefas || graph.tarefas.length) : graph.tarefas.length;
  const originalPieces = resuming ? Number(ciclo.cascade_preview_pecas || graph.pecas.length) : graph.pecas.length;
  const preserved = await loadPreserved(context.entities, ciclo, graph);
  const batchId = previewToken;
  const stages: string[] = [];
  const warnings: string[] = [];
  let stage = "initialized";
  let preservedTotal = preserved.total;
  await context.entities.CicloMensal.update(cycleId, cascadeState("purge", batchId, "in_progress", stage, context.now().toISOString()));

  try {
    for (const compromisso of graph.agenda) {
      await context.entities.Agenda.delete(compromisso.id).catch(() => {
        warnings.push(`Agenda ${compromisso.id} não pôde ser excluída automaticamente.`);
      });
    }
    stage = "agenda_deleted";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("purge", batchId, "in_progress", stage, context.now().toISOString()));

    for (const tarefa of graph.tarefas) await context.entities.Tarefa.delete(tarefa.id);
    stage = "tasks_deleted";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("purge", batchId, "in_progress", stage, context.now().toISOString()));

    const pieceIds = new Set(graph.pecas.map((peca) => peca.id));
    for (const conversa of preserved.conversas) {
      const patch: Record<string, string> = {};
      if (conversa.ciclo_mensal_id === cycleId) patch.ciclo_mensal_id = "";
      if (pieceIds.has(conversa.peca_conteudo_id)) patch.peca_conteudo_id = "";
      if (Object.keys(patch).length > 0) {
        await context.entities.ConversaIA.update(conversa.id, patch).catch(() => {
          warnings.push(`Conversa IA ${conversa.id} manteve uma referência histórica.`);
        });
      }
    }
    for (const registro of preserved.financeiro) {
      await context.entities.Financeiro.update(registro.id, { ciclo_mensal_id: "" }).catch(() => {
        warnings.push(`Registro financeiro ${registro.id} manteve uma referência histórica.`);
      });
    }
    for (const registro of preserved.registrosIA) {
      await context.entities.RegistroIA.update(registro.id, { registro_id: "" }).catch(() => {
        warnings.push(`Registro IA ${registro.id} manteve uma referência histórica.`);
      });
    }
    stage = "preserved_references_detached";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("purge", batchId, "in_progress", stage, context.now().toISOString()));

    for (const peca of graph.pecas) await context.entities.PecaConteudo.delete(peca.id);
    stage = "pieces_deleted";
    stages.push(stage);
    await context.entities.CicloMensal.update(cycleId, cascadeState("purge", batchId, "in_progress", stage, context.now().toISOString()));

    await context.entities.CicloMensal.delete(cycleId);
    stage = "cycle_deleted";
    stages.push(stage);

    const audit = await auditWithWarning(context, {
      operation: "purge",
      cycleId,
      batchId,
      tasks: originalTasks,
      pieces: originalPieces,
      preserved: preservedTotal,
      stages,
      result: "success",
    });
    return {
      ok: true,
      operation: operationName("purge"),
      cascadeBatchId: batchId,
      tarefasExcluidas: originalTasks,
      pecasExcluidas: originalPieces,
      preservados: preservedTotal,
      stage,
      warnings: [...warnings, ...(audit.warnings || [])],
      audit_status: audit.audit_status,
      event_id: audit.event_id,
    };
  } catch (caught) {
    const code = safeCode(caught);
    await markPartialFailure(context, {
      cycleId, operation: "purge", batchId, stage, code,
      tasks: originalTasks, pieces: originalPieces, preserved: preservedTotal, stages,
    });
    throw new SafeFunctionError(
      409,
      "A exclusão permanente foi interrompida. O ciclo não será removido antes das etapas anteriores.",
      "CASCADE_PARTIAL_FAILURE",
      { partial: true, details: { completedStages: stages, failedStage: stage, errorCode: code, cascadeBatchId: batchId } },
    );
  }
}

export async function handleRequest(
  request: Request,
  dependencies: CycleCascadeDependencies = defaultDependencies,
) {
  const base44 = dependencies.createClient(request);
  const now = dependencies.now || (() => new Date());
  const uuid = dependencies.uuid || (() => globalThis.crypto.randomUUID());

  try {
    const user = await base44.auth.me();
    if (!user) throw new SafeFunctionError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const body = await request.json().catch(() => ({}));
    const operation = String(body?.operation || "").trim();
    const cycleId = String(body?.cycleId || "").trim();
    if (!OPERATIONS.has(operation)) throw new SafeFunctionError(400, "Operação de cascata inválida.", "INVALID_OPERATION");
    if (!cycleId) throw new SafeFunctionError(400, "cycleId é obrigatório.", "INVALID_CYCLE");

    const context: CascadeContext = {
      entities: base44.asServiceRole.entities,
      user: {
        ...user,
        nextos_profile: (await resolveAccessProfile(user, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") })).rawProfile,
      },
      now,
      uuid,
    };
    if (!context.user.nextos_profile) throw new SafeFunctionError(403, "Acesso negado.", "FORBIDDEN");
    let result;
    if (operation === "preview") result = await previewCycle(context, cycleId);
    else if (operation === "archive") result = await archiveCycle(context, cycleId, String(body?.reason || "").trim());
    else if (operation === "restore") result = await restoreCycle(context, cycleId);
    else result = await purgeCycle(
      context,
      cycleId,
      String(body?.confirmation || ""),
      String(body?.previewToken || ""),
    );
    return Response.json(result);
  } catch (caught) {
    const failure = caught instanceof SafeFunctionError
      ? caught
      : new SafeFunctionError(500, "Não foi possível concluir a operação de cascata.", "CYCLE_CASCADE_FAILED");
    safeLog(dependencies, {
      function: "cycleCascade",
      status: failure.status,
      code: failure.code,
      partial: failure.partial,
    });
    return errorResponse(failure);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
