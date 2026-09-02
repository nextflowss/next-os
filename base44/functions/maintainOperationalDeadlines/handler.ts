import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";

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

function deriveCycle(cycle: any, tasks: any[], pieces: any[], now: Date) {
  const activeTasks = tasks.filter((task) => task.arquivado !== true);
  const activePieces = pieces.filter((piece) => piece.arquivado !== true);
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
  const status = String(cycle.status_do_ciclo || "planejamento");
  const health = status === "concluido"
    ? "concluido"
    : blocked > 0
      ? "bloqueado"
      : (cycleOverdue || overdueTasks + overduePieces > 0)
        ? "atrasado"
        : attention
          ? "atencao"
          : "saudavel";
  const completedTasks = activeTasks.filter((task) => taskStatus(task) === "concluida").length;
  return {
    health,
    persistedHealth: legacyHealth(health),
    totalTasks: activeTasks.length,
    completedTasks,
    percentual: activeTasks.length ? Math.round((completedTasks / activeTasks.length) * 100) : 0,
  };
}

function deriveProjectStatus(project: any, tasks: any[], pieces: any[]) {
  const current = String(project.status || "planejamento");
  if (CLOSED_PROJECTS.has(current)) return current;
  const activeTasks = tasks.filter((task) => task.arquivado !== true);
  const activePieces = pieces.filter((piece) => piece.arquivado !== true);
  const tracked = activeTasks.length + activePieces.length;
  if (!tracked) return current;

  const allTasksClosed = activeTasks.every((task) => CLOSED_TASKS.has(taskStatus(task)));
  const allPiecesClosed = activePieces.every((piece) => CLOSED_PIECES.has(pieceStatus(piece)));
  if (allTasksClosed && allPiecesClosed) return "concluido";

  const hasActivity = activeTasks.some((task) => !["pendente", "cancelada"].includes(taskStatus(task)))
    || activePieces.some((piece) => !["briefing", "cancelado"].includes(pieceStatus(piece)));
  if (hasActivity && ["planejamento", "agendado"].includes(current)) return "em_andamento";
  return current;
}

function changed(record: any, patch: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(patch).filter(([key, value]) => record?.[key] !== value));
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
    if (String(user.role || "").toLowerCase() !== "admin") {
      return Response.json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    if (body?.mode !== "scheduled_deadline_maintenance") {
      return Response.json({ error: "Invalid maintenance mode." }, { status: 400 });
    }

    const entities = base44.asServiceRole.entities;
    const now = dependencies.now?.() || new Date();
    const [cycles, projects] = await Promise.all([
      filterAll(entities.CicloMensal, { arquivado: false }, "-updated_date"),
      filterAll(entities.Projeto, { arquivado: false }, "-updated_date"),
    ]);
    let cycleUpdates = 0;
    let projectUpdates = 0;

    for (const cycle of cycles) {
      if (CLOSED_CYCLES.has(String(cycle.status_do_ciclo || "")) && cycle.status_do_ciclo !== "concluido") continue;
      const [tasks, pieces] = await Promise.all([
        filterAll(entities.Tarefa, { ciclo_mensal_id: cycle.id }, "ordem"),
        filterAll(entities.PecaConteudo, { ciclo_mensal_id: cycle.id }, "ordem_da_peca"),
      ]);
      const derived = deriveCycle(cycle, tasks, pieces, now);
      const patch = changed(cycle, {
        saude_do_ciclo: derived.persistedHealth,
        total_tarefas: derived.totalTasks,
        tarefas_concluidas: derived.completedTasks,
        percentual_do_ciclo: derived.percentual,
      });
      if (!Object.keys(patch).length) continue;
      await entities.CicloMensal.update(cycle.id, patch);
      cycleUpdates += 1;
      await appendEvent(entities, cycle, "CicloMensal", "deadline_health_recalculated", String(cycle.saude_do_ciclo || ""), derived.persistedHealth, now);
    }

    for (const project of projects) {
      if (CLOSED_PROJECTS.has(String(project.status || ""))) continue;
      const [tasks, pieces] = await Promise.all([
        filterAll(entities.Tarefa, { projeto_id: project.id }, "ordem"),
        filterAll(entities.PecaConteudo, { projeto_id: project.id }, "ordem_da_peca"),
      ]);
      const nextStatus = deriveProjectStatus(project, tasks, pieces);
      if (nextStatus === project.status) continue;
      await entities.Projeto.update(project.id, { status: nextStatus });
      projectUpdates += 1;
      await appendEvent(entities, project, "Projeto", "project_status_advanced_by_evidence", String(project.status || "planejamento"), nextStatus, now);
    }

    return Response.json({ ok: true, cycleUpdates, projectUpdates, checkedCycles: cycles.length, checkedProjects: projects.length, at: now.toISOString() });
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
