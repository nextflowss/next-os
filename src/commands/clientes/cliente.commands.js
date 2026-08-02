import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext, getAvailableUserIdentifier } from "@/services/auditoria/auditoria.service";
import { clienteService } from "@/services/clientes/cliente.service";
import { ServiceError } from "@/services/core/service-error";

function executeClienteCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Cliente", operation, recordId: id || "", auditContext }, execute, audit);
}

export function criarCliente(payload, auditOptions = {}) {
  return executeClienteCommand("CriarCliente", "create", "", auditOptions, async () => {
    if (!String(payload?.responsavel_interno_id || "").trim()) {
      throw new ServiceError({ code: "RESPONSIBLE_REQUIRED", message: "Selecione o responsável interno.", entity: "Cliente", operation: "create", cause: undefined });
    }
    return clienteService.create(payload);
  }, async (created, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "create", before: null, after: await clienteService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarCliente(id, payload, auditOptions = {}) {
  let before;
  return executeClienteCommand("AtualizarCliente", "update", id, auditOptions, async () => {
    before = await clienteService.getById(id);
    const merged = { ...before, ...payload };
    if (merged.status !== "lead" && !String(merged.responsavel_interno_id || "").trim()) {
      throw new ServiceError({ code: "RESPONSIBLE_REQUIRED", message: "Selecione o responsável interno antes de converter o lead.", entity: "Cliente", operation: "update", cause: undefined });
    }
    return clienteService.update(id, payload);
  }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext }));
}

export function arquivarCliente(id, motivo = "", auditOptions = {}) {
  let before;
  return executeClienteCommand("ArquivarCliente", "update", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.update(id, { arquivado: true, arquivado_em: new Date().toISOString(), arquivado_por: await getAvailableUserIdentifier(), motivo_arquivamento: String(motivo || "").trim() }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext }));
}
export function restaurarCliente(id, auditOptions = {}) { let before; return executeClienteCommand("RestaurarCliente", "update", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.update(id, { arquivado: false, arquivado_em: "", arquivado_por: "", motivo_arquivamento: "" }); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext })); }
