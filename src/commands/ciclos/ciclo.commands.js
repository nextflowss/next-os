import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { cicloService } from "@/services/ciclos/ciclo.service";
import { cycleCascadeService } from "@/services/ciclos/cycle-cascade.service";
import { commandFailure, commandSuccess } from "@/services/core/command-result";
import { ServiceError } from "@/services/core/service-error";
import { attachProductionRecalculation } from "@/services/producao/production-state.service";

const CYCLE_STATUSES = new Set(["planejamento", "em_andamento", "revisao", "aprovacao", "concluido", "atrasado", "cancelado"]);

function workflowCycleStatus(status) {
  const value = String(status || "planejamento");
  if (["revisao", "aprovacao", "atrasado"].includes(value)) return "em_andamento";
  return value;
}

function executeCicloCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "CicloMensal", operation, recordId: id || "", auditContext }, execute, audit);
}

function cycleError(code, message) {
  return new ServiceError({ code, message, entity: "CicloMensal", operation: "update", cause: undefined });
}

async function normalizeCyclePatch(before, payload, auditOptions = {}, creating = false) {
  const patch = { ...payload };
  const currentStatus = workflowCycleStatus(before?.status_do_ciclo);
  const nextStatus = workflowCycleStatus(patch.status_do_ciclo ?? currentStatus);
  if (!CYCLE_STATUSES.has(nextStatus)) throw cycleError("INVALID_CYCLE_STATUS", "Status de ciclo inválido.");
  if (auditOptions.origem === "central_ia" && nextStatus === "cancelado" && currentStatus !== "cancelado") {
    throw cycleError("HUMAN_CONFIRMATION_REQUIRED", "O cancelamento do ciclo exige confirmação humana explícita.");
  }
  patch.status_do_ciclo = nextStatus;
  if (nextStatus !== currentStatus && (!creating || nextStatus !== "planejamento")) {
    patch.status_source = "manual";
    patch.status_override_ativo = true;
    patch.status_override_por = await getAvailableUserIdentifier();
    patch.status_override_em = new Date().toISOString();
  } else if (creating) {
    patch.status_source = "automatico";
    patch.status_override_ativo = false;
  }
  const merged = { ...before, ...patch };
  const responsaveisFonte = Array.isArray(merged.responsaveis_ids) && merged.responsaveis_ids.length ? merged.responsaveis_ids : [merged.responsavel_id];
  const responsaveis = [...new Set(responsaveisFonte.filter(Boolean))];
  patch.responsaveis_ids = responsaveis;
  patch.responsavel_id = responsaveis[0] || "";
  if (!String(merged.mes_referencia || "").trim()) throw cycleError("CYCLE_REQUIRED_FIELD", "Informe a competência do ciclo.");
  if (!String(merged.cliente_id || merged.contrato_id || "").trim()) throw cycleError("CYCLE_REQUIRED_FIELD", "Informe o cliente ou contrato do ciclo.");
  if (!responsaveis.length) throw cycleError("RESPONSIBLE_REQUIRED", "Selecione pelo menos um responsável operacional do ciclo.");
  return patch;
}

export async function criarCiclo(payload, auditOptions = {}) {
  const normalized = await normalizeCyclePatch({}, payload, auditOptions, true);
  const result = await executeCicloCommand("CriarCiclo", "create", "", auditOptions, () => cicloService.create(normalized), async (created, context) => auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "create", before: null, after: await cicloService.getById(created.id), command: context.command, context: context.auditContext }));
  if (auditOptions.deferProductionSync === true) return result;
  return attachProductionRecalculation(result, { cycleId: result?.data?.id, reason: "cycle_created" });
}

export async function atualizarCiclo(id, payload, auditOptions = {}) {
  let before;
  const result = await executeCicloCommand("AtualizarCiclo", "update", id, auditOptions, async () => {
    before = await cicloService.getById(id);
    return cicloService.update(id, await normalizeCyclePatch(before, payload, auditOptions));
  }, async (_, context) => {
    const after = await cicloService.getById(id);
    const auditCommand = before?.status_override_ativo !== true && after?.status_override_ativo === true
      ? "production_status_override_enabled"
      : context.command;
    return auditoriaService.appendEntityEvent({ entity: "CicloMensal", action: "update", before, after, command: auditCommand, context: context.auditContext });
  });
  if (auditOptions.deferProductionSync === true) return result;
  return attachProductionRecalculation(result, { cycleId: id, reason: "cycle_updated" });
}

async function executeCycleCascadeCommand(command, operation, id, execute, recalculateAfter = false) {
  try {
    const result = commandSuccess(await execute());
    return recalculateAfter
      ? attachProductionRecalculation(result, { cycleGraphId: id, reason: "cycle_restored" })
      : result;
  } catch (error) {
    return commandFailure(error, { command, entity: "CicloMensal", operation, recordId: id });
  }
}

export function previewCycleCascade(id) {
  return executeCycleCascadeCommand("PreviewCycleCascade", "preview", id, () => cycleCascadeService.preview(id));
}

export function archiveCycleCascade(id, motivo = "") {
  return executeCycleCascadeCommand("ArchiveCycleCascade", "archive", id, () => cycleCascadeService.archive(id, motivo));
}

export function restoreCycleCascade(id) {
  return executeCycleCascadeCommand("RestoreCycleCascade", "restore", id, () => cycleCascadeService.restore(id), true);
}

export function purgeCycleCascade(id, confirmation) {
  return executeCycleCascadeCommand("PurgeCycleCascade", "purge", id, () => cycleCascadeService.purge(id, confirmation));
}

export function arquivarCiclo(id, motivo = "") { return archiveCycleCascade(id, motivo); }
export function restaurarCiclo(id) { return restoreCycleCascade(id); }
