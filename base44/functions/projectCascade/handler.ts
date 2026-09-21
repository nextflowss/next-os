import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";

const LIMIT = 500;
const OPERATIONS = new Set(["preview", "archive", "restore", "purge"]);
const ORIGIN = "Projeto";

class SafeError extends Error {
  constructor(public status: number, message: string, public code: string, public details: Record<string, unknown> = {}) {
    super(message);
  }
}

function errorResponse(error: SafeError) {
  return Response.json({ error: error.message, code: error.code, ...error.details }, { status: error.status });
}

function actor(user: any) {
  return String(user?.id || user?.email || "usuario-autenticado");
}

async function safeFilter(entity: any, filter: Record<string, unknown>, sort = "-created_date") {
  const rows = await entity.filter(filter, sort, LIMIT);
  if (!Array.isArray(rows)) return [];
  if (rows.length >= LIMIT) throw new SafeError(409, "A operação excedeu o limite seguro de registros relacionados.", "PROJECT_SCOPE_LIMIT");
  return rows;
}

function dedupe(rows: any[]) {
  return [...new Map(rows.filter((row) => row?.id).map((row) => [String(row.id), row])).values()];
}

async function loadGraph(entities: any, project: any) {
  const empresaId = String(project.empresa_id || "");
  const pieces = await safeFilter(entities.PecaConteudo, { projeto_id: project.id, empresa_id: empresaId }, "ordem_da_peca");
  const tasks = [...await safeFilter(entities.Tarefa, { projeto_id: project.id, empresa_id: empresaId }, "ordem")];
  const agenda = [...await safeFilter(entities.Agenda, { projeto_id: project.id, empresa_id: empresaId }, "data")];

  for (const piece of pieces) {
    tasks.push(...await safeFilter(entities.Tarefa, { peca_conteudo_id: piece.id, empresa_id: empresaId }, "ordem"));
  }
  for (const task of dedupe(tasks)) {
    agenda.push(...await safeFilter(entities.Agenda, { tarefa_id: task.id, empresa_id: empresaId }, "data"));
  }

  const finance = await safeFilter(entities.Financeiro, { projeto_id: project.id, empresa_id: empresaId });
  return { pieces: dedupe(pieces), tasks: dedupe(tasks), agenda: dedupe(agenda), finance: dedupe(finance) };
}

async function appendEvent(entities: any, user: any, empresaId: string, projectId: string, operation: string, metadata: any) {
  try {
    await entities.EventoSistema.create({
      empresa_id: empresaId,
      entidade: "Projeto",
      registro_id: projectId,
      acao: operation === "purge" ? "delete" : "update",
      dados_anteriores: "null",
      dados_posteriores: JSON.stringify(metadata),
      usuario_id: actor(user),
      origem: "funcao_backend",
      comando: `project_cascade_${operation}`,
      correlation_id: String(metadata.batchId || globalThis.crypto.randomUUID()),
      causation_id: "",
      status_processamento: "nao_aplicavel",
      processado_pelo_agente: false,
      erro_processamento: "",
      data_evento: new Date().toISOString(),
    });
    return [];
  } catch {
    return ["A operação foi concluída, mas o evento de auditoria não pôde ser registrado."];
  }
}

async function getProject(entities: any, user: any, projectId: string) {
  const project = await entities.Projeto.get(projectId).catch(() => null);
  const empresaId = String(user?.nextos_profile?.empresa_id || "");
  if (!project || !empresaId || String(project.empresa_id || "") !== empresaId) {
    throw new SafeError(404, "Projeto não encontrado.", "PROJECT_NOT_FOUND");
  }
  return project;
}

function assertUpdate(user: any) {
  if (!canPerform(user?.nextos_profile, "update", "Projeto")) throw new SafeError(403, "Você não tem permissão para alterar este projeto.", "FORBIDDEN");
}

function assertAdmin(user: any) {
  if (normalizeRole(user?.nextos_profile?.papel) !== "admin") throw new SafeError(403, "Somente administradores podem excluir projetos permanentemente.", "FORBIDDEN");
}

async function preview(context: any, projectId: string) {
  assertAdmin(context.user);
  const project = await getProject(context.entities, context.user, projectId);
  const graph = await loadGraph(context.entities, project);
  return {
    ok: true,
    operation: "project_cascade_preview",
    previewToken: globalThis.crypto.randomUUID(),
    projeto: { id: project.id, nome_projeto: project.nome_projeto },
    tarefas: graph.tasks.length,
    pecas: graph.pieces.length,
    agenda: graph.agenda.length,
    preservados: { financeiro: graph.finance.length, drive: Boolean(project.driveFolderId || project.pasta_drive) ? 1 : 0 },
  };
}

async function archive(context: any, projectId: string, reason = "") {
  assertUpdate(context.user);
  const project = await getProject(context.entities, context.user, projectId);
  if (project.arquivado === true) return { ok: true, operation: "project_cascade_archive", alreadyCompleted: true };
  const graph = await loadGraph(context.entities, project);
  const timestamp = new Date().toISOString();
  const batchId = `${projectId}:archive:${timestamp}`;
  const archivedBy = actor(context.user);

  for (const task of graph.tasks) {
    if (task.arquivado === true) continue;
    await context.entities.Tarefa.update(task.id, {
      arquivado: true, arquivado_em: timestamp, arquivado_por: archivedBy,
      motivo_arquivamento: reason || "Arquivada com o projeto.",
      cascade_batch_id: batchId, cascade_origin: ORIGIN, cascade_cycle_id: projectId, cascade_archived_at: timestamp,
    });
  }
  for (const piece of graph.pieces) {
    if (piece.arquivado === true) continue;
    await context.entities.PecaConteudo.update(piece.id, {
      arquivado: true, arquivado_em: timestamp, arquivado_por: archivedBy,
      motivo_arquivamento: reason || "Arquivado com o projeto.",
      cascade_batch_id: batchId, cascade_origin: ORIGIN, cascade_cycle_id: projectId, cascade_archived_at: timestamp,
    });
  }
  for (const event of graph.agenda) {
    if (event.arquivado === true) continue;
    await context.entities.Agenda.update(event.id, {
      arquivado: true, arquivado_em: timestamp, arquivado_por: archivedBy,
      motivo_arquivamento: reason || "Arquivado com o projeto.",
      cascade_batch_id: batchId, cascade_origin: ORIGIN, cascade_cycle_id: projectId, cascade_archived_at: timestamp,
    });
  }
  await context.entities.Projeto.update(projectId, {
    arquivado: true, arquivado_em: timestamp, arquivado_por: archivedBy,
    motivo_arquivamento: reason || "Arquivado em cascata.",
  });
  const warnings = await appendEvent(context.entities, context.user, String(project.empresa_id || ""), projectId, "archive", { batchId, tarefas: graph.tasks.length, pecas: graph.pieces.length });
  return { ok: true, operation: "project_cascade_archive", batchId, warnings };
}

async function restore(context: any, projectId: string) {
  assertUpdate(context.user);
  const project = await getProject(context.entities, context.user, projectId);
  if (project.arquivado !== true) return { ok: true, operation: "project_cascade_restore", alreadyCompleted: true };
  const graph = await loadGraph(context.entities, project);

  for (const task of graph.tasks) {
    if (task.arquivado === true && task.cascade_origin === ORIGIN && task.cascade_cycle_id === projectId) {
      await context.entities.Tarefa.update(task.id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "", cascade_batch_id: "", cascade_origin: "", cascade_cycle_id: "", cascade_archived_at: "" });
    }
  }
  for (const piece of graph.pieces) {
    if (piece.arquivado === true && piece.cascade_origin === ORIGIN && piece.cascade_cycle_id === projectId) {
      await context.entities.PecaConteudo.update(piece.id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "", cascade_batch_id: "", cascade_origin: "", cascade_cycle_id: "", cascade_archived_at: "" });
    }
  }
  for (const event of graph.agenda) {
    if (event.arquivado === true && event.cascade_origin === ORIGIN && event.cascade_cycle_id === projectId) {
      await context.entities.Agenda.update(event.id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "", cascade_batch_id: "", cascade_origin: "", cascade_cycle_id: "", cascade_archived_at: "" });
    }
  }
  await context.entities.Projeto.update(projectId, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" });
  const warnings = await appendEvent(context.entities, context.user, String(project.empresa_id || ""), projectId, "restore", { batchId: globalThis.crypto.randomUUID() });
  return { ok: true, operation: "project_cascade_restore", warnings };
}

async function purge(context: any, projectId: string, confirmation: string) {
  assertAdmin(context.user);
  if (confirmation !== "EXCLUIR") throw new SafeError(400, "Digite EXCLUIR para confirmar a exclusão permanente.", "PURGE_CONFIRMATION_REQUIRED");
  const project = await getProject(context.entities, context.user, projectId);
  const graph = await loadGraph(context.entities, project);
  const warnings: string[] = [];

  for (const finance of graph.finance) {
    await context.entities.Financeiro.update(finance.id, { projeto_id: "" }).catch(() => {
      warnings.push(`Financeiro ${finance.id} manteve referência histórica ao projeto.`);
    });
  }
  for (const event of graph.agenda) await context.entities.Agenda.delete(event.id).catch(() => warnings.push(`Agenda ${event.id} não pôde ser removida.`));
  for (const task of graph.tasks) await context.entities.Tarefa.delete(task.id);
  for (const piece of graph.pieces) await context.entities.PecaConteudo.delete(piece.id);
  await context.entities.Projeto.delete(projectId);

  warnings.push(...await appendEvent(context.entities, context.user, String(project.empresa_id || ""), projectId, "purge", {
    batchId: globalThis.crypto.randomUUID(),
    tarefas: graph.tasks.length,
    pecas: graph.pieces.length,
    agenda: graph.agenda.length,
    financeiroPreservado: graph.finance.length,
  }));
  return { ok: true, operation: "project_cascade_purge", tarefasExcluidas: graph.tasks.length, pecasExcluidas: graph.pieces.length, financeiroPreservado: graph.finance.length, warnings };
}

export async function handleRequest(request: Request) {
  const base44 = createClientFromRequest(request);
  try {
    const nativeUser = await base44.auth.me();
    if (!nativeUser) throw new SafeError(401, "Sua sessão expirou. Entre novamente.", "UNAUTHORIZED");
    const body = await request.json().catch(() => ({}));
    const operation = String(body?.operation || "");
    const projectId = String(body?.projectId || "");
    if (!OPERATIONS.has(operation)) throw new SafeError(400, "Operação inválida.", "INVALID_OPERATION");
    if (!projectId) throw new SafeError(400, "projectId é obrigatório.", "INVALID_PROJECT");

    const access = await resolveAccessProfile(nativeUser, base44.asServiceRole.entities, { allowBootstrap: true, touchLastAccess: false, empresaId: String(body?.empresaId || "") });
    if (!access?.rawProfile) throw new SafeError(403, "Acesso negado.", "FORBIDDEN");
    const context = { entities: base44.asServiceRole.entities, user: { ...nativeUser, nextos_profile: access.rawProfile } };

    let result;
    if (operation === "preview") result = await preview(context, projectId);
    else if (operation === "archive") result = await archive(context, projectId, String(body?.reason || ""));
    else if (operation === "restore") result = await restore(context, projectId);
    else result = await purge(context, projectId, String(body?.confirmation || ""));
    return Response.json(result);
  } catch (caught) {
    const error = caught instanceof SafeError ? caught : new SafeError(500, "Não foi possível concluir a operação do projeto.", "PROJECT_CASCADE_FAILED");
    console.error("[projectCascade]", { status: error.status, code: error.code });
    return errorResponse(error);
  } finally {
    base44.cleanup?.();
  }
}

export default async function handler(request: Request) {
  return handleRequest(request);
}
