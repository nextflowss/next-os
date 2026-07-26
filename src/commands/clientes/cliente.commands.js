import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { clienteService } from "@/services/clientes/cliente.service";

function executeClienteCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  return executeAuditedEntityCommand({ command, entity: "Cliente", operation, recordId: id || "", auditContext }, execute, audit);
}

export function criarCliente(payload, auditOptions = {}) {
  return executeClienteCommand("CriarCliente", "create", "", auditOptions, () => clienteService.create(payload), async (created, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "create", before: null, after: await clienteService.getById(created.id), command: context.command, context: context.auditContext }));
}

export function atualizarCliente(id, payload, auditOptions = {}) {
  let before;
  return executeClienteCommand("AtualizarCliente", "update", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.update(id, payload); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "update", before, after: clienteService.getById(id), command: context.command, context: context.auditContext }));
}

export function excluirCliente(id, auditOptions = {}) {
  let before;
  return executeClienteCommand("ExcluirCliente", "delete", id, auditOptions, async () => { before = await clienteService.getById(id); return clienteService.delete(id); }, (_, context) => auditoriaService.appendEntityEvent({ entity: "Cliente", action: "delete", before, after: null, command: context.command, context: context.auditContext }));
}
