import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canPerform, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { initializeCycleTasks } from "../../shared/cycle-task-initialization.ts";
import { appendDiagnosticEvent } from "../../shared/diagnostic-events.ts";

export type CycleStartDependencies = {
  createClient: (request: Request) => any;
  log?: (data: Record<string, unknown>) => void;
};
const defaults: CycleStartDependencies = { createClient: createClientFromRequest };

class CycleStartError extends Error {
  constructor(public status: number, message: string, public code: string) { super(message); }
}

export async function handleRequest(request: Request, deps: CycleStartDependencies = defaults): Promise<Response> {
  const base44 = deps.createClient(request);
  let empresaId = "";
  let cycleId = "";
  let stage = "access";
  try {
    const user = await base44.auth.me();
    if (!user) throw new CycleStartError(401, "Faça login novamente.", "UNAUTHORIZED");
    const access = await resolveAccessProfile(user, base44.asServiceRole.entities, {
      allowBootstrap: false, touchLastAccess: false,
    });
    const profile = access.rawProfile;
    empresaId = String(profile?.empresa_id || "").trim();
    if (!access.allowed || !empresaId || !canPerform(profile, "update", "CicloMensal")
      || !canPerform(profile, "create", "Tarefa")) {
      throw new CycleStartError(403, "Sem permissão para iniciar o ciclo.", "FORBIDDEN");
    }
    const body = await request.json().catch(() => null);
    if (!body || body.operation !== "start_cycle") {
      throw new CycleStartError(400, "Operação inválida.", "INVALID_OPERATION");
    }
    cycleId = String(body.cycleId || "").trim();
    const planningId = String(body.planningId || "").trim();
    const recordingIds = Array.isArray(body.recordingIds) ? body.recordingIds.slice(0, 1).map(String) : [];
    const editingId = String(body.editingId || "").trim();
    const publishingId = String(body.publishingId || "").trim();
    if (!cycleId || cycleId.length > 130 || !recordingIds.length || !editingId || editingId.length > 130
      || planningId.length > 130 || publishingId.length > 130) {
      throw new CycleStartError(400, "Defina os responsáveis de Planejamento, Gravação, Edição e Publicação.", "ASSIGNMENTS_REQUIRED");
    }
    const entities = base44.asServiceRole.entities;
    const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
    if (!cycle || String(cycle.empresa_id || "") !== empresaId || cycle.arquivado === true) {
      throw new CycleStartError(404, "Ciclo não encontrado.", "CYCLE_NOT_FOUND");
    }
    stage = "load_product";
    const productId = String(cycle.produto_id || "").trim();
    const product = productId ? await entities.Catalogo.get(productId).catch(() => null) : null;
    if (!product || String(product.empresa_id || "") !== empresaId) {
      throw new CycleStartError(409, "Associe um produto válido ao ciclo antes de iniciar.", "CYCLE_PRODUCT_REQUIRED");
    }
    stage = "create_tasks";
    const result = await initializeCycleTasks({
      entities, cycle, product, empresaId, planningId, recordingIds, editingId, publishingId,
    });
    return Response.json({
      ok: true,
      cycleId,
      created: result.created,
      reused: result.reused,
      cycle: result.cycle ? {
        id: result.cycle.id,
        cliente_id: result.cycle.cliente_id,
        responsavel_id: result.cycle.responsavel_id,
        responsaveis_ids: result.cycle.responsaveis_ids,
        responsavel_nome_snapshot: result.cycle.responsavel_nome_snapshot,
        total_tarefas: result.cycle.total_tarefas,
        tarefas_concluidas: result.cycle.tarefas_concluidas,
      } : null,
      tasks: result.tasks.map((task: any) => ({
        id: task.id,
        titulo: task.titulo,
        tipo: task.tipo,
        ordem: task.ordem,
        status: task.status,
        concluida: task.concluida === true,
        prazo: task.prazo,
        prioridade: task.prioridade,
        ciclo_mensal_id: task.ciclo_mensal_id,
        cliente_id: task.cliente_id,
        produto: task.produto,
        responsavel_id: task.responsavel_id,
        responsaveis_ids: task.responsaveis_ids,
        responsavel_nome_snapshot: task.responsavel_nome_snapshot,
        arquivado: task.arquivado === true,
      })),
    });
  } catch (caught) {
    const failure = caught instanceof CycleStartError ? caught
      : new CycleStartError(503,
        "O ciclo não foi concluído. Tente novamente: as tarefas já salvas serão preservadas.",
        "CYCLE_INITIALIZATION_INCOMPLETE");
    if (empresaId && cycleId && failure.status >= 500) {
      await appendDiagnosticEvent({
        entities: base44.asServiceRole.entities, empresaId,
        data: { modulo: "ciclos", operacao: "iniciar_ciclo", codigo: failure.code,
          mensagem: failure.message, etapa: stage, origem: "backend",
          referencia_tipo: "CicloMensal", referencia_id: cycleId },
      }).catch(() => undefined);
    }
    deps.log?.({ function: "initializeCycleTasks", stage, code: failure.code, cycleId });
    return Response.json({ error: failure.message, code: failure.code, stage }, { status: failure.status });
  } finally { base44.cleanup?.(); }
}
export default async function handler(request: Request) { return handleRequest(request); }
