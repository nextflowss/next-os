import { executeAuditedEntityCommand } from "@/commands/core/audited-entity-command";
import { auditoriaService, createAuditContext } from "@/services/auditoria/auditoria.service";
import { catalogoService } from "@/services/catalogo/catalogo.service";

function executeCatalogoCommand(command, operation, id, auditOptions, execute, audit) {
  const auditContext = createAuditContext(auditOptions);
  const context = { command, entity: "Catalogo", operation, recordId: id || "", auditContext };
  return executeAuditedEntityCommand(context, execute, audit);
}

export function criarProdutoOferta(payload, auditOptions = {}) {
  return executeCatalogoCommand(
    "CriarProdutoOferta", "create", "", auditOptions,
    () => catalogoService.create(payload),
    async (created, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "create", before: null, after: await catalogoService.getById(created.id), command: context.command, context: context.auditContext }),
  );
}

export function atualizarProdutoOferta(id, payload, auditOptions = {}) {
  let before;
  return executeCatalogoCommand(
    "AtualizarProdutoOferta", "update", id, auditOptions,
    async () => { before = await catalogoService.getById(id); return catalogoService.update(id, payload); },
    (_, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "update", before, after: catalogoService.getById(id), command: context.command, context: context.auditContext }),
  );
}

export function excluirProdutoOferta(id, auditOptions = {}) {
  let before;
  return executeCatalogoCommand(
    "ExcluirProdutoOferta", "delete", id, auditOptions,
    async () => { before = await catalogoService.getById(id); return catalogoService.delete(id); },
    (_, context) => auditoriaService.appendEntityEvent({ entity: "Catalogo", action: "delete", before, after: null, command: context.command, context: context.auditContext }),
  );
}
