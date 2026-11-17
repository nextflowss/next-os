import { createClientFromRequest } from "npm:@base44/sdk@0.8.25";
import { canAccessModule, normalizeRole, resolveAccessProfile } from "../../shared/nextos-access.ts";
import { buildWeeklyScriptPlan } from "../../shared/weekly-script-milestones.ts";

type Dependencies = {
  createClient?: (request: Request) => any;
  resolveProfile?: typeof resolveAccessProfile;
  now?: () => Date;
};
const text = (value: unknown, max = 1000) => String(value ?? "").trim().slice(0, max);
const parseIndex = (value: unknown) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 1 && number <= 50 ? number : 0;
};
const active = (record: any) => record?.arquivado !== true && record?.status !== "cancelada";
const ownerIds = (record: any) => [...new Set([
  record?.responsavel_id,
  ...(Array.isArray(record?.responsaveis_ids) ? record.responsaveis_ids : []),
].map((id) => text(id, 160)).filter(Boolean))];

async function contextFor(entities: any, cycle: any, empresaId: string) {
  const [product, tasks, pieces, generations, manual, company] = await Promise.all([
    cycle.produto_id ? entities.Catalogo.get(cycle.produto_id).catch(() => null) : Promise.resolve(null),
    entities.Tarefa.filter({ empresa_id: empresaId, ciclo_mensal_id: cycle.id }, "ordem", 150),
    entities.PecaConteudo.filter({ empresa_id: empresaId, ciclo_mensal_id: cycle.id }, "ordem_da_peca", 150),
    entities.RoteiroGeracao.filter({ empresa_id: empresaId, ciclo_mensal_id: cycle.id }, "gerado_em", 150),
    entities.RoteiroControle.filter({ empresa_id: empresaId, ciclo_mensal_id: cycle.id }, "indice_video", 150),
    entities.Empresa.get(empresaId),
  ]);
  if (product && text(product.empresa_id) !== empresaId) throw new Error("CATALOG_TENANT_MISMATCH");
  const safeTasks = (Array.isArray(tasks) ? tasks : []).filter((item: any) => text(item.empresa_id) === empresaId);
  const safePieces = (Array.isArray(pieces) ? pieces : []).filter((item: any) => text(item.empresa_id) === empresaId);
  const safeGenerations = (Array.isArray(generations) ? generations : []).filter((item: any) => text(item.empresa_id) === empresaId);
  const safeManual = (Array.isArray(manual) ? manual : []).filter((item: any) => text(item.empresa_id) === empresaId && item.arquivado !== true);
  const plan = buildWeeklyScriptPlan({
    cycle, product, tasks: safeTasks, pieces: safePieces, generations: safeGenerations, manual: safeManual,
    holidays: Array.isArray(company?.feriados_cobranca) ? company.feriados_cobranca : [],
    agencyHours: company?.horarios_funcionamento,
  });
  return { tasks: safeTasks, manual: safeManual, plan };
}
function response(error: string, code: string, status: number) {
  return Response.json({ ok: false, error, code }, { status });
}

export async function handleRequest(request: Request, dependencies: Dependencies = {}) {
  const base44 = (dependencies.createClient || createClientFromRequest)(request);
  try {
    const user = await base44.auth.me().catch(() => null);
    if (!user) return response("Faça login para acessar os roteiros.", "UNAUTHENTICATED", 401);
    const body = await request.json().catch(() => ({})) as Record<string, any>;
    const operation = text(body?.operation, 80);
    if (!["list", "confirm_generated", "release"].includes(operation)) {
      return response("Operação inválida.", "INVALID_OPERATION", 400);
    }
    const cycleId = text(body.cycleId, 160);
    if (!cycleId) return response("Informe o ciclo de produção.", "CYCLE_REQUIRED", 400);
    const entities = base44.asServiceRole.entities;
    const access = await (dependencies.resolveProfile || resolveAccessProfile)(user, entities, {
      allowBootstrap: false, touchLastAccess: false, empresaId: text(body.empresaId, 160),
    });
    if (!access?.allowed || !access.rawProfile || !canAccessModule(access.rawProfile, "tarefas")) {
      return response("Acesso não autorizado às tarefas.", "FORBIDDEN", 403);
    }
    const profile = access.rawProfile;
    const empresaId = text(profile.empresa_id, 160);
    const cycle = await entities.CicloMensal.get(cycleId).catch(() => null);
    if (!cycle || text(cycle.empresa_id) !== empresaId || cycle.arquivado === true || cycle.status_do_ciclo === "cancelado") {
      return response("Ciclo indisponível para esta empresa.", "CYCLE_NOT_FOUND", 404);
    }
    const { tasks, manual, plan } = await contextFor(entities, cycle, empresaId);
    if (operation === "list") {
      const manualReleases = plan.items.filter((item) => item.released && item.source === "manual");
      if (!manualReleases.length) return Response.json({ ok: true, ...plan });
      const releaseEvents = await entities.EventoSistema.filter({
        empresa_id: empresaId, comando: "roteiro_individual_liberado",
      }, "-data_evento", 500).catch(() => []);
      const recorded = new Set((Array.isArray(releaseEvents) ? releaseEvents : [])
        .map((event: any) => text(event.correlation_id, 260)));
      return Response.json({
        ok: true, ...plan,
        items: plan.items.map((item) => ({
          ...item,
          handoffEventPending: item.released && item.source === "manual"
            && !recorded.has(`script-ready:${empresaId}:${cycleId}:${item.index}`),
        })),
      });
    }

    if (cycle.status_do_ciclo === "concluido") {
      return response("Ciclo concluído. Não é possível liberar novos roteiros.", "CYCLE_CLOSED", 409);
    }
    const planning = tasks.find((task: any) => active(task) && task.tipo === "roteiro" && !text(task.peca_conteudo_id));
    const plannerIds = ownerIds(planning);
    const actorId = text(profile.id, 160);
    const actorUserId = text(profile.user_id, 160);
    const canManage = normalizeRole(profile.papel) === "admin"
      || plannerIds.includes(actorId) || (actorUserId && plannerIds.includes(actorUserId));
    if (!canManage) {
      return response("Somente o responsável pelo roteiro ou administrador pode confirmar a liberação.", "RELEASE_FORBIDDEN", 403);
    }
    const index = parseIndex(body.index);
    const target = plan.items.find((item) => item.index === index);
    if (!target) return response("Vídeo não encontrado neste ciclo.", "SCRIPT_NOT_FOUND", 404);
    if (!plan.briefingDue || !target.due) {
      return response("O período de início deste ciclo precisa estar definido.", "MISSING_CYCLE_DATES", 409);
    }
    const existing = manual.filter((record: any) => Number(record.indice_video) === index)
      .sort((a: any, b: any) => text(b.created_date || b.confirmado_em).localeCompare(text(a.created_date || a.confirmado_em)))[0] || null;
    // Uma falha entre a gravacao da liberacao e o evento auditado nao pode
    // perder para sempre a notificacao. Release repetido reconcilia o evento
    // idempotentemente; o roteiro aprovado pelo Portal nao sofre alteracoes.
    if (target.released) {
      if (operation !== "release" || existing?.status !== "liberado") {
        return Response.json({ ok: true, idempotent: true, ...plan });
      }
      const correlation = `script-ready:${empresaId}:${cycleId}:${index}`;
      const eventRows = await entities.EventoSistema.filter({
        empresa_id: empresaId, correlation_id: correlation,
      }, "-data_evento", 5);
      if (Array.isArray(eventRows) && eventRows.length) {
        return Response.json({ ok: true, idempotent: true, notificationQueued: true, ...plan });
      }
    }
    const recording = tasks.find((item: any) => active(item) && item.tipo === "gravacao" && Number(item.ordem) === 4)
      || tasks.find((item: any) => active(item) && item.tipo === "gravacao" && Number(item.ordem) === 5);
    const recordingOwners = ownerIds(recording);
    if (operation === "release" && !recordingOwners.length) {
      return response("Defina o videomaker responsável antes de liberar este roteiro.", "RECORDING_OWNER_REQUIRED", 409);
    }
    const now = dependencies.now?.() || new Date();
    const timestamp = now.toISOString();
    const note = text(body.note, 500);
    const link = text(body.link, 1000);
    const patch: Record<string, unknown> = {
      empresa_id: empresaId, ciclo_mensal_id: cycleId, cliente_id: text(cycle.cliente_id, 160),
      indice_video: index,
      status: operation === "release" ? "liberado" : "gerado",
      confirmado_em: existing?.confirmado_em || timestamp,
      confirmado_por: existing?.confirmado_por || actorId,
      ...(note ? { observacao: note } : {}),
      ...(link ? { link_roteiro: link } : {}),
      ...(operation === "release" ? { liberado_em: timestamp, liberado_por: actorId } : {}),
    };
    if (operation === "release" && !target.generated && !existing?.confirmado_em) {
      return response("Confirme primeiro que o roteiro deste vídeo já foi criado.", "GENERATION_NOT_CONFIRMED", 409);
    }
    const saved = existing
      ? await entities.RoteiroControle.update(existing.id, patch)
      : await entities.RoteiroControle.create(patch);

    let handoffRecorded = true;
    if (operation === "release") {
      const correlation = `script-ready:${empresaId}:${cycleId}:${index}`;
      try {
        const previous = await entities.EventoSistema.filter({ empresa_id: empresaId, correlation_id: correlation }, "-data_evento", 5);
        if (!Array.isArray(previous) || !previous.length) {
          await entities.EventoSistema.create({
            empresa_id: empresaId, entidade: "RoteiroControle", registro_id: text(saved?.id || existing?.id, 160),
            acao: "update", comando: "roteiro_individual_liberado", correlation_id: correlation,
            causation_id: "", origem: "usuario", usuario_id: actorId, status_processamento: "nao_aplicavel",
            processado_pelo_agente: false, erro_processamento: "", data_evento: timestamp,
            dados_anteriores: JSON.stringify({ status: existing?.status || "pendente" }),
            dados_posteriores: JSON.stringify({
              cliente_id: text(cycle.cliente_id, 160), ciclo_mensal_id: cycleId,
              indice_video: index, titulo: target.title, prazo_gravacao: target.recordingDue,
              prazo_roteiro: target.due, link_roteiro: link || target.link,
              responsaveis_gravacao_ids: recordingOwners, tarefa_gravacao_id: text(recording?.id, 160),
            }),
          });
        }
      } catch {
        handoffRecorded = false;
      }
    }
    const refreshed = await contextFor(entities, cycle, empresaId);
    if (refreshed.plan.ready && planning?.id && planning?.status !== "concluida") {
      await entities.Tarefa.update(planning.id, {
        status: "concluida", concluida: true, data_conclusao: timestamp.slice(0, 10),
      }).catch(() => undefined);
    }
    return Response.json({ ok: true, idempotent: false, notificationQueued: operation === "release" && handoffRecorded, ...refreshed.plan });
  } catch (error) {
    console.error("[manageWeeklyScripts]", text((error as Error)?.message, 100));
    return response("Não foi possível atualizar os roteiros agora.", "WEEKLY_SCRIPTS_FAILED", 503);
  } finally {
    base44.cleanup?.();
  }
}
export default async function handler(request: Request) { return handleRequest(request); }
